'use client';
import { useEffect, useState } from 'react';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { renderPatternToCanvas, canvasToBlob, downloadBlob } from '@/lib/export/png-exporter';
import { formatBatchHighlightEntryName, sanitizeFilenameSegment } from '@/lib/export/grid-guide';
import { buildZipBlob, type ZipEntryInput } from '@/lib/export/zip-packer';
import { Button } from '@/components/ui/button';
import { Capacitor } from '@capacitor/core';
import { GallerySaver } from '@/lib/native/gallery-saver';
import { reportPatternExport } from '@/lib/native/usage-stats';

interface BatchColorItem {
  color: CompiledBeadColor;
  count: number;
}

interface Props {
  pattern: BeadPattern | null;
  palette: CompiledBeadColor[];
  /** When non-empty, single export renders & saves the highlighted view instead of full color. */
  highlightedColorIds?: ReadonlySet<string>;
  /** When provided in highlight mode, enables one-click batch export of 01..N per-color highlight sheets. */
  batchColors?: BatchColorItem[];
}

function pickBatchCellSize(width: number, height: number): number {
  const maxDim = Math.max(width, height);
  if (maxDim <= 55) return 48;
  if (maxDim <= 100) return 36;
  return 28;
}

export default function ExportPanel({
  pattern,
  palette,
  highlightedColorIds,
  batchColors,
}: Props) {
  const [title, setTitle] = useState('');
  const [exporting, setExporting] = useState(false);
  const [batchExporting, setBatchExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [batchProgressText, setBatchProgressText] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setMessage('');
  }, [pattern]);

  if (!pattern) return null;

  const busy = exporting || batchExporting;
  const hasActiveHighlight = Boolean(highlightedColorIds && highlightedColorIds.size > 0);
  const safeTitle = sanitizeFilenameSegment(title);

  const singleHighlightTag = (() => {
    if (!hasActiveHighlight) return '';
    if (highlightedColorIds!.size === 1) {
      const onlyId = [...highlightedColorIds!][0];
      const found = palette.find(c => c.id === onlyId);
      return found ? `高亮${sanitizeFilenameSegment(found.code)}` : '高亮';
    }
    return `高亮${highlightedColorIds!.size}色`;
  })();

  const fname = hasActiveHighlight
    ? (safeTitle
      ? `${safeTitle}-${singleHighlightTag}.png`
      : `pindo-${singleHighlightTag}-${pattern.metadata.width}x${pattern.metadata.height}.png`)
    : (safeTitle
      ? `${safeTitle}-${pattern.metadata.width}x${pattern.metadata.height}.png`
      : `pindo-${pattern.metadata.brand}-${pattern.metadata.width}x${pattern.metadata.height}.png`);

  const handleExport = async () => {
    if (busy) return;
    setExporting(true);
    setProgress(0);
    setMessage('');
    try {
      const canvas = await renderPatternToCanvas(
        pattern,
        palette,
        60,
        true,
        true,
        setProgress,
        true,
        title,
        hasActiveHighlight ? highlightedColorIds : undefined,
      );
      if (Capacitor.isNativePlatform()) {
        const dataUrl = canvas.toDataURL('image/png');
        const base64 = dataUrl.split(',')[1];
        await GallerySaver.savePng({
          fileName: fname,
          data: base64,
        });
        setMessage(hasActiveHighlight ? '高亮图已保存到相册' : '已保存到手机相册');
        void reportPatternExport();
      } else {
        const blob = await canvasToBlob(canvas);
        downloadBlob(blob, fname);
        setMessage(hasActiveHighlight ? '当前高亮图已导出' : '图纸已导出');
        void reportPatternExport();
      }
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      setMessage('保存失败，请重试');
    } finally {
      setExporting(false);
    }
  };

  const handleBatchExport = async () => {
    if (busy || !batchColors || batchColors.length === 0) return;
    setBatchExporting(true);
    setMessage('');
    const total = batchColors.length;
    const cellSize = pickBatchCellSize(pattern.metadata.width, pattern.metadata.height);
    const isNative = Capacitor.isNativePlatform();
    const firstEntry = formatBatchHighlightEntryName(0, total, title);
    const lastEntry = formatBatchHighlightEntryName(total - 1, total, title);

    try {
      if (isNative) {
        for (let i = 0; i < total; i++) {
          const item = batchColors[i];
          const entry = formatBatchHighlightEntryName(i, total, title);
          setBatchProgressText(`保存中 ${i + 1}/${total}`);
          const canvas = await renderPatternToCanvas(
            pattern,
            palette,
            cellSize,
            true,
            true,
            undefined,
            true,
            entry.displayTitle,
            new Set([item.color.id]),
          );
          const dataUrl = canvas.toDataURL('image/png');
          const base64 = dataUrl.split(',')[1];
          canvas.width = 0;
          canvas.height = 0;
          await GallerySaver.savePng({
            fileName: entry.fileName,
            data: base64,
          });
        }
        setMessage(`已按 ${firstEntry.displayTitle} ~ ${lastEntry.displayTitle} 保存 ${total} 张高亮图到相册`);
        void reportPatternExport();
      } else if (total === 1) {
        setBatchProgressText('导出中 1/1');
        const item = batchColors[0];
        const entry = formatBatchHighlightEntryName(0, 1, title);
        const canvas = await renderPatternToCanvas(
          pattern,
          palette,
          cellSize,
          true,
          true,
          undefined,
          true,
          entry.displayTitle,
          new Set([item.color.id]),
        );
        const blob = await canvasToBlob(canvas);
        canvas.width = 0;
        canvas.height = 0;
        downloadBlob(blob, entry.fileName);
        setMessage(`已导出 ${entry.fileName}`);
        void reportPatternExport();
      } else {
        const zipEntries: ZipEntryInput[] = [];
        for (let i = 0; i < total; i++) {
          const item = batchColors[i];
          const entry = formatBatchHighlightEntryName(i, total, title);
          setBatchProgressText(`打包中 ${i + 1}/${total}`);
          const canvas = await renderPatternToCanvas(
            pattern,
            palette,
            cellSize,
            true,
            true,
            undefined,
            true,
            entry.displayTitle,
            new Set([item.color.id]),
          );
          const blob = await canvasToBlob(canvas);
          canvas.width = 0;
          canvas.height = 0;
          const bytes = new Uint8Array(await blob.arrayBuffer());
          zipEntries.push({ name: entry.fileName, data: bytes });
        }
        const zipBlob = buildZipBlob(zipEntries);
        const zipName = safeTitle
          ? `${safeTitle}-${firstEntry.seq}至${lastEntry.seq}.zip`
          : `pindo-分色高亮-${firstEntry.seq}至${lastEntry.seq}.zip`;
        downloadBlob(zipBlob, zipName);
        setMessage(`已打包导出 ${total} 张高亮图（${firstEntry.displayTitle} ~ ${lastEntry.displayTitle}）`);
        void reportPatternExport();
      }
    } catch {
      setMessage('批量保存失败，请重试');
    } finally {
      setBatchExporting(false);
      setBatchProgressText('');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        type="text"
        value={title}
        onChange={e => setTitle(e.target.value)}
        maxLength={40}
        placeholder="输入图纸标题（可选）"
        aria-label="图纸标题"
        className="h-9 w-36 sm:w-44 rounded-lg border border-gray-200 bg-white px-2.5 text-xs sm:text-sm text-gray-800 placeholder:text-gray-400 outline-none transition focus:border-pink-400 focus:ring-2 focus:ring-pink-100"
      />
      <Button
        onClick={handleExport}
        disabled={busy}
        className="bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
      >
        {exporting
          ? `正在导出 ${progress}%`
          : hasActiveHighlight
            ? '保存当前高亮'
            : '保存图纸'}
      </Button>
      {batchColors && batchColors.length > 0 && (
        <Button
          onClick={handleBatchExport}
          disabled={busy}
          title="按色号顺序自动生成并保存每一种颜色的高亮施工图（01~N 或 标题-01~标题-N）"
          className="bg-pink-600 text-white hover:bg-pink-700 disabled:opacity-60"
        >
          {batchExporting
            ? batchProgressText || '批量保存中…'
            : `分色批量保存 (${batchColors.length}张)`}
        </Button>
      )}
      {message && <span className="text-xs text-emerald-600">{message}</span>}
    </div>
  );
}
