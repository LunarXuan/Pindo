'use client';
import { useState } from 'react';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { renderPatternToCanvas, canvasToBlob, downloadBlob } from '@/lib/export/png-exporter';
import { sanitizeFilenameSegment } from '@/lib/export/grid-guide';
import { Button } from '@/components/ui/button';
import { Capacitor } from '@capacitor/core';
import { GallerySaver } from '@/lib/native/gallery-saver';
import { reportPatternExport } from '@/lib/native/usage-stats';

interface Props {
  pattern: BeadPattern | null;
  palette: CompiledBeadColor[];
}

export default function ExportPanel({ pattern, palette }: Props) {
  const [title, setTitle] = useState('');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  if (!pattern) return null;

  const safeTitle = sanitizeFilenameSegment(title);
  const fname = safeTitle
    ? `${safeTitle}-${pattern.metadata.width}x${pattern.metadata.height}.png`
    : `pindo-${pattern.metadata.brand}-${pattern.metadata.width}x${pattern.metadata.height}.png`;

  const handleExport = async () => {
    if (exporting) return;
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
      );
      if (Capacitor.isNativePlatform()) {
        const dataUrl = canvas.toDataURL('image/png');
        const base64 = dataUrl.split(',')[1];
        await GallerySaver.savePng({
          fileName: fname,
          data: base64,
        });
        setMessage('已保存到手机相册');
        void reportPatternExport();
      } else {
        const blob = await canvasToBlob(canvas);
        downloadBlob(blob, fname);
        setMessage('图纸已导出');
        void reportPatternExport();
      }
    } catch {
      setMessage('保存失败，请重试');
    } finally {
      setExporting(false);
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
      <Button onClick={handleExport} disabled={exporting} className="bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60">
        {exporting ? `正在导出 ${progress}%` : '保存图纸'}
      </Button>
      {message && <span className="text-xs text-emerald-600">{message}</span>}
    </div>
  );
}
