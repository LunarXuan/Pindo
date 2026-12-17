'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Lock, RefreshCw, Unlock, Upload } from 'lucide-react';
import type { BeadBrand, BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import { loadPalette } from '@/lib/data/palettes/loader';
import { recognizePatternFromImage } from '@/lib/engine/pattern-recognition';
import {
  extractCodeSeries,
  filterPaletteByRules,
  remapPatternToPalette,
  type PaletteFilterMode,
} from '@/lib/engine/pattern-editor';
import { calculateUsage } from '@/lib/utils/usage-calculator';
import PatternPreview from '@/components/PatternPreview';
import ExportPanel from '@/components/ExportPanel';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props {
  currentPattern: BeadPattern | null;
  currentPalette: CompiledBeadColor[];
  modeSelector?: ReactNode;
}

interface SourcePreviewState {
  kind: 'upload' | 'imported';
  url: string;
  isObjectUrl: boolean;
  name: string;
  metaText: string;
}

const BRAND_OPTIONS: Array<{ value: BeadBrand; label: string }> = [
  { value: 'mard', label: 'MARD' },
  { value: 'perler', label: 'Perler' },
  { value: 'hama', label: 'Hama' },
  { value: 'artkal-s', label: 'Artkal S' },
  { value: 'coco', label: 'COCO' },
  { value: 'manman', label: '漫漫' },
  { value: 'panpan', label: '盼盼' },
  { value: 'mixiaowo', label: '咪小窝' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/**
 * Render a crisp miniature thumbnail data URL directly from an imported BeadPattern
 * so the left preview card accurately reflects the imported pattern (including manual edits).
 */
function renderPatternThumbnailDataUrl(
  pattern: BeadPattern,
  palette: CompiledBeadColor[],
): string {
  if (typeof document === 'undefined') return '';
  const { width, height } = pattern.metadata;
  if (width <= 0 || height <= 0) return '';
  const colorMap = new Map(palette.map(c => [c.id, c]));
  const scale = Math.max(2, Math.min(8, Math.floor(240 / Math.max(width, height))));
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < height; y++) {
    const row = pattern.cells[y];
    for (let x = 0; x < width; x++) {
      const cell = row[x];
      if (cell.isEmpty || !cell.colorId) continue;
      const color = colorMap.get(cell.colorId);
      ctx.fillStyle = color?.hex ?? '#E5E7EB';
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return canvas.toDataURL('image/png');
}

function FilterModeSelect({
  value,
  onChange,
}: {
  value: PaletteFilterMode;
  onChange: (v: PaletteFilterMode) => void;
}) {
  return (
    <Select value={value} onValueChange={v => onChange(v as PaletteFilterMode)}>
      <SelectTrigger className="h-10 w-full bg-white">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="include">有</SelectItem>
        <SelectItem value="exclude">没有</SelectItem>
      </SelectContent>
    </Select>
  );
}

function Chip({
  children,
  active,
  onClick,
}: {
  children: ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded border px-2.5 py-1 text-xs transition ${
        active
          ? 'border-pink-500 bg-pink-50 text-pink-700'
          : 'border-gray-200 bg-white text-gray-700 hover:border-pink-300'
      }`}
    >
      {children}
    </button>
  );
}

export default function ColorCodeHighlight({
  currentPattern,
  currentPalette,
  modeSelector,
}: Props) {
  const [brand, setBrand] = useState<BeadBrand>('mard');
  const [width, setWidth] = useState(35);
  const [height, setHeight] = useState(35);
  const [dimensionLocked, setDimensionLocked] = useState(false);
  const [basePattern, setBasePattern] = useState<BeadPattern | null>(null);
  const [basePalette, setBasePalette] = useState<CompiledBeadColor[]>([]);
  const [fullPalette, setFullPalette] = useState<CompiledBeadColor[]>([]);
  const [activeIds, setActiveIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [sourcePreview, setSourcePreview] = useState<SourcePreviewState | null>(null);
  const [message, setMessage] = useState(
    '上传带色号或无色号的拼豆图纸，系统会读取网格颜色并列出可高亮的色号；也可通过下方色系/单色筛选自动替换缺货豆子。'
  );

  // Palette filter controls (shared UX with ParameterPanel)
  const [seriesMode, setSeriesMode] = useState<PaletteFilterMode>('exclude');
  const [selectedSeries, setSelectedSeries] = useState<Set<string>>(new Set());
  const [showSeries, setShowSeries] = useState(false);
  const [colorMode, setColorMode] = useState<PaletteFilterMode>('exclude');
  const [selectedColorCodes, setSelectedColorCodes] = useState<Set<string>>(new Set());
  const [colorInput, setColorInput] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const replaceSourcePreview = useCallback((next: SourcePreviewState | null) => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (next?.isObjectUrl) {
      objectUrlRef.current = next.url;
    }
    setSourcePreview(next);
  }, []);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPalette(brand).then(colors => {
      if (cancelled) return;
      setFullPalette(colors);
    });
    return () => {
      cancelled = true;
    };
  }, [brand]);

  useEffect(() => {
    setSelectedSeries(new Set());
    setSelectedColorCodes(new Set());
  }, [brand]);

  const activeFullPalette = useMemo(
    () => (fullPalette.length > 0 ? fullPalette : basePalette),
    [fullPalette, basePalette]
  );

  const seriesList = useMemo(() => {
    return [...new Set(activeFullPalette.map(c => extractCodeSeries(c.code)).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'zh-Hans-CN')
    );
  }, [activeFullPalette]);

  const allowedPalette = useMemo(
    () =>
      filterPaletteByRules(
        activeFullPalette,
        seriesMode,
        selectedSeries,
        colorMode,
        selectedColorCodes
      ),
    [activeFullPalette, seriesMode, selectedSeries, colorMode, selectedColorCodes]
  );

  // Dynamically remap excluded colors on the loaded pattern to the nearest available bead colors
  const { pattern, replacedColorCount } = useMemo(() => {
    if (!basePattern) return { pattern: null, replacedColorCount: 0 };
    const sourceLookup = basePalette.length > 0 ? basePalette : activeFullPalette;
    return remapPatternToPalette(basePattern, sourceLookup, allowedPalette);
  }, [basePattern, basePalette, activeFullPalette, allowedPalette]);

  const displayPalette = useMemo(() => {
    if (activeFullPalette.length === 0) return basePalette;
    // Merge basePalette + activeFullPalette so any color ID resolves cleanly
    const byId = new Map<string, CompiledBeadColor>();
    for (const c of basePalette) byId.set(c.id, c);
    for (const c of activeFullPalette) byId.set(c.id, c);
    return [...byId.values()];
  }, [basePalette, activeFullPalette]);

  const usage = useMemo(
    () => (pattern && displayPalette.length ? calculateUsage(pattern, displayPalette) : []),
    [pattern, displayPalette]
  );

  const currentPatternColorCount = useMemo(() => {
    if (!currentPattern) return 0;
    const ids = new Set<string>();
    for (const row of currentPattern.cells) {
      for (const cell of row) {
        if (!cell.isEmpty && cell.colorId) ids.add(cell.colorId);
      }
    }
    return ids.size;
  }, [currentPattern]);

  // Drop active highlight IDs that were remapped away
  useEffect(() => {
    if (activeIds.size === 0) return;
    const presentIds = new Set(usage.map(u => u.colorId));
    const pruned = new Set([...activeIds].filter(id => presentIds.has(id)));
    if (pruned.size !== activeIds.size) setActiveIds(pruned);
  }, [usage, activeIds]);

  const patternSummary = useMemo(() => {
    if (!pattern) return null;
    const filled = usage.reduce((sum, item) => sum + item.count, 0);
    return {
      filled,
      colors: usage.length,
      size: `${pattern.metadata.width}×${pattern.metadata.height}`,
    };
  }, [pattern, usage]);

  const applyLoadedPattern = useCallback(
    (nextPattern: BeadPattern, nextPalette: CompiledBeadColor[], note: string) => {
      setBasePattern(nextPattern);
      setBasePalette(nextPalette);
      if (nextPattern.metadata.brand && nextPattern.metadata.brand !== brand) {
        setBrand(nextPattern.metadata.brand);
      }
      // Lock width & height to the recognized / imported pattern's actual dimensions by default
      setWidth(nextPattern.metadata.width);
      setHeight(nextPattern.metadata.height);
      setDimensionLocked(true);
      setActiveIds(new Set());
      setMessage(note);
    },
    [brand]
  );

  const readFile = useCallback(
    async (
      file: File,
      opts?: { preferAutoGrid?: boolean; targetWidth?: number; targetHeight?: number },
    ) => {
      const targetW = opts?.targetWidth ?? width;
      const targetH = opts?.targetHeight ?? height;
      const preferAutoGrid = opts?.preferAutoGrid ?? true;

      setUploadedFile(file);
      const previewUrl = URL.createObjectURL(file);
      replaceSourcePreview({
        kind: 'upload',
        url: previewUrl,
        isObjectUrl: true,
        name: file.name,
        metaText: `文件大小：${formatFileSize(file.size)}`,
      });

      // Read natural image resolution asynchronously for display in left preview card
      const probeImg = new Image();
      probeImg.onload = () => {
        setSourcePreview(prev =>
          prev && prev.url === previewUrl
            ? {
                ...prev,
                metaText: `原图：${probeImg.naturalWidth}×${probeImg.naturalHeight}px · ${formatFileSize(file.size)}`,
              }
            : prev
        );
      };
      probeImg.src = previewUrl;

      setLoading(true);
      setMessage('正在读取图纸网格与色号…');
      try {
        const loadedFull = await loadPalette(brand);
        setFullPalette(loadedFull);
        // Recognize against the full brand palette first so subsequent interactive filter edits can dynamically remap without re-uploading!
        const result = await recognizePatternFromImage(file, {
          brand,
          width: targetW,
          height: targetH,
          palette: loadedFull,
          preferAutoGrid,
        });
        const distinctColors = new Set(
          result.pattern.cells
            .flat()
            .filter(cell => !cell.isEmpty && cell.colorId)
            .map(cell => cell.colorId)
        ).size;
        const autoDetected = result.gridSource === 'auto' || result.gridSource === 'auto-cropped';
        applyLoadedPattern(
          result.pattern,
          loadedFull,
          `已读取 ${distinctColors} 种原始色号（${autoDetected ? '自动识别网格' : '按设定宽高切分'} ${result.pattern.metadata.width}×${result.pattern.metadata.height}，宽高已锁定）。点击下方色号即可高亮，或一键分色批量保存。`
        );
      } catch {
        setMessage('暂时无法稳定读取网格。请确认图片清晰，并在解锁宽高后设置正确的行列颗数重试。');
      } finally {
        setLoading(false);
      }
    },
    [applyLoadedPattern, brand, height, replaceSourcePreview, width]
  );

  const handleImportGeneratedPattern = useCallback(() => {
    if (!currentPattern || currentPalette.length === 0) return;
    setUploadedFile(null);
    const thumbUrl = renderPatternThumbnailDataUrl(currentPattern, currentPalette);
    replaceSourcePreview({
      kind: 'imported',
      url: thumbUrl,
      isObjectUrl: false,
      name: '工作台已生成图纸',
      metaText: `规格：${currentPattern.metadata.width}×${currentPattern.metadata.height} 颗 · ${currentPatternColorCount} 种色号`,
    });
    applyLoadedPattern(
      currentPattern,
      currentPalette,
      `已导入工作台图纸（${currentPattern.metadata.width}×${currentPattern.metadata.height}，宽高已锁定）。点击下方色号即可高亮，或一键分色批量保存。`
    );
  }, [applyLoadedPattern, currentPalette, currentPattern, currentPatternColorCount, replaceSourcePreview]);

  const handleReRecognizeWithManualSize = useCallback(() => {
    if (!uploadedFile) return;
    const safeW = Math.max(1, Math.min(200, Math.round(width) || 1));
    const safeH = Math.max(1, Math.min(200, Math.round(height) || 1));
    void readFile(uploadedFile, {
      preferAutoGrid: false,
      targetWidth: safeW,
      targetHeight: safeH,
    });
  }, [height, readFile, uploadedFile, width]);

  const toggleCode = useCallback(
    (id: string) =>
      setActiveIds(previous => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    []
  );

  const toggleSeries = (series: string) => {
    const next = new Set(selectedSeries);
    if (next.has(series)) next.delete(series);
    else next.add(series);
    setSelectedSeries(next);
  };

  const addColorCode = () => {
    const code = colorInput.trim().toUpperCase();
    if (!code) return;
    const next = new Set(selectedColorCodes);
    next.add(code);
    setSelectedColorCodes(next);
    setColorInput('');
  };

  const removeColorCode = (code: string) => {
    const next = new Set(selectedColorCodes);
    next.delete(code);
    setSelectedColorCodes(next);
  };

  const seqPadLen = Math.max(2, String(Math.max(1, usage.length)).length);
  const canUnlockManualSize = Boolean(uploadedFile && sourcePreview?.kind === 'upload');

  return (
    <div className="grid gap-4 sm:gap-5 xl:grid-cols-[500px_1fr]">
      <aside className="space-y-3.5 sm:space-y-5">
        {modeSelector}

        {/* Left Upload / Preview Card */}
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) void readFile(file);
          }}
          className="rounded-2xl border-2 border-dashed border-pink-300 bg-pink-50/40 p-4 sm:p-5 transition hover:bg-pink-50/70"
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) void readFile(file);
              e.currentTarget.value = '';
            }}
          />

          {sourcePreview ? (
            <div className="flex items-center gap-3.5 sm:gap-4">
              <div className="flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-pink-200/80 bg-white p-1.5 shadow-sm">
                {sourcePreview.url ? (
                  <img
                    src={sourcePreview.url}
                    alt={sourcePreview.name}
                    style={{
                      imageRendering: sourcePreview.kind === 'imported' ? 'pixelated' : 'auto',
                    }}
                    className="max-h-full max-w-full rounded-md object-contain"
                  />
                ) : (
                  <span className="text-xs text-gray-400">图纸预览</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      sourcePreview.kind === 'imported'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-pink-100 text-pink-700'
                    }`}
                  >
                    {sourcePreview.kind === 'imported' ? '已导入生成图纸' : '已上传图纸'}
                  </span>
                </div>
                <div className="truncate text-sm font-semibold text-gray-800" title={sourcePreview.name}>
                  {sourcePreview.name}
                </div>
                <div className="text-xs text-gray-500">{sourcePreview.metaText}</div>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-pink-200 bg-white px-2.5 text-xs font-medium text-pink-600 shadow-xs transition hover:bg-pink-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>更换图片</span>
                  </button>
                  <span className="hidden sm:inline text-[11px] text-gray-400">支持拖拽新图替换</span>
                </div>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              className="cursor-pointer py-3 sm:py-5 text-center"
            >
              <div className="text-3xl sm:text-4xl">🔎</div>
              <div className="mt-2 font-semibold text-sm sm:text-base text-pink-600">
                <span className="sm:hidden">点击上传图纸图片</span>
                <span className="hidden sm:inline">拖拽图纸图片到此处，或点击上传</span>
              </div>
              <div className="mt-1 text-xs text-pink-400">支持 PNG / JPG / WebP，最大 10MB</div>
            </div>
          )}

          {currentPattern && currentPalette.length > 0 && (
            <div className="mt-3.5 border-t border-pink-200/70 pt-3">
              <button
                type="button"
                onClick={handleImportGeneratedPattern}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
              >
                <span>导入生成的图纸</span>
                <span className="text-xs font-normal text-emerald-600">
                  （{currentPattern.metadata.width}×{currentPattern.metadata.height} · {currentPatternColorCount}色）
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Settings + Series / Color Code Filter & Auto-Replacement Card */}
        <div className="rounded-xl border border-gray-200 bg-white p-3.5 sm:p-5 shadow-sm space-y-4">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-gray-700">图纸与替色筛选设置</span>
              {pattern && dimensionLocked && (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <Lock className="h-3 w-3" />
                    <span>
                      已锁定为{sourcePreview?.kind === 'imported' ? '导入' : '识别'}尺寸 {width}×{height}
                    </span>
                  </span>
                  {canUnlockManualSize && (
                    <button
                      type="button"
                      onClick={() => setDimensionLocked(false)}
                      className="inline-flex items-center gap-0.5 text-xs font-medium text-pink-600 hover:underline"
                    >
                      <Unlock className="h-3 w-3" />
                      <span>解锁修改</span>
                    </button>
                  )}
                </div>
              )}
              {pattern && !dimensionLocked && canUnlockManualSize && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleReRecognizeWithManualSize}
                    disabled={loading}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>按新尺寸重识</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWidth(pattern.metadata.width);
                      setHeight(pattern.metadata.height);
                      setDimensionLocked(true);
                    }}
                    className="rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3 text-sm">
              <label className="text-gray-700">
                品牌
                <select
                  value={brand}
                  onChange={e => setBrand(e.target.value as BeadBrand)}
                  className="mt-1 h-10 w-full rounded-lg border border-pink-200 bg-white px-2"
                >
                  {BRAND_OPTIONS.map(item => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-gray-700">
                <span className="inline-flex items-center gap-1">
                  宽度
                  {dimensionLocked && <Lock className="h-3 w-3 text-gray-400" />}
                </span>
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={width}
                  disabled={dimensionLocked}
                  readOnly={dimensionLocked}
                  onChange={e => setWidth(Number(e.target.value) || 1)}
                  className={`mt-1 h-10 w-full rounded-lg border px-2 transition ${
                    dimensionLocked
                      ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-600'
                      : 'border-pink-200 bg-white text-gray-900'
                  }`}
                />
              </label>
              <label className="text-gray-700">
                <span className="inline-flex items-center gap-1">
                  高度
                  {dimensionLocked && <Lock className="h-3 w-3 text-gray-400" />}
                </span>
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={height}
                  disabled={dimensionLocked}
                  readOnly={dimensionLocked}
                  onChange={e => setHeight(Number(e.target.value) || 1)}
                  className={`mt-1 h-10 w-full rounded-lg border px-2 transition ${
                    dimensionLocked
                      ? 'cursor-not-allowed border-gray-200 bg-gray-100 text-gray-600'
                      : 'border-pink-200 bg-white text-gray-900'
                  }`}
                />
              </label>
            </div>
            <p className="mt-2 text-xs leading-5 text-gray-500">
              {dimensionLocked
                ? '宽高已自动锁定为当前图纸实际颗数，方便对照拼豆；如无网格图切分偏差，可点击上方“解锁修改”重新指定行列。'
                : '宽高用于无网格图纸的均匀切分；上传带网格图纸或导入生成图纸后会自动锁定实际尺寸。'}
            </p>
          </div>

          <div className="border-t border-gray-100 pt-3.5 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-600">
                缺豆替色筛选（被排除的色系/色号会自动替换为最接近的可用色）
              </span>
              {(selectedSeries.size > 0 || selectedColorCodes.size > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSeries(new Set());
                    setSelectedColorCodes(new Set());
                  }}
                  className="shrink-0 text-xs text-pink-600 hover:underline"
                >
                  清空筛选
                </button>
              )}
            </div>

            <div className="grid gap-2 md:grid-cols-[5.5rem_6.5rem_1fr] md:items-center md:gap-3">
              <Label className="text-sm">色系筛选</Label>
              <div className="grid grid-cols-[5.5rem_1fr] gap-2 md:contents">
                <FilterModeSelect value={seriesMode} onChange={setSeriesMode} />
                <button
                  type="button"
                  onClick={() => setShowSeries(v => !v)}
                  className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-left text-sm text-gray-700"
                >
                  {selectedSeries.size ? [...selectedSeries].join('、') : '点击选择色系'}
                </button>
              </div>
            </div>

            {showSeries && (
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-gray-200 bg-gray-50 p-2.5">
                {seriesList.map(series => (
                  <Chip
                    key={series}
                    active={selectedSeries.has(series)}
                    onClick={() => toggleSeries(series)}
                  >
                    {series}
                  </Chip>
                ))}
              </div>
            )}

            <div className="grid gap-2 md:grid-cols-[5.5rem_6.5rem_1fr] md:items-center md:gap-3">
              <Label className="text-sm">单色筛选</Label>
              <div className="grid grid-cols-[5.5rem_1fr] items-start gap-2 md:contents">
                <FilterModeSelect value={colorMode} onChange={setColorMode} />
                <div className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 py-2">
                  <input
                    value={colorInput}
                    onChange={e => setColorInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addColorCode();
                      }
                    }}
                    placeholder="输入色号后回车添加"
                    className="w-full bg-transparent text-sm outline-none"
                  />
                  {selectedColorCodes.size > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[...selectedColorCodes].map(code => (
                        <Chip key={code} active onClick={() => removeColorCode(code)}>
                          {code} ×
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {patternSummary && (
          <div className="rounded-xl border border-gray-200 bg-white p-3.5 sm:p-4 text-sm text-gray-700 shadow-sm">
            <div className="font-semibold">图纸信息</div>
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2">
              <span>
                图纸尺寸：<b>{patternSummary.size}</b> 颗
              </span>
              <span>
                色号种类：<b>{patternSummary.colors}</b> 种
              </span>
              <span>
                有效颗数：<b>{patternSummary.filled.toLocaleString()}</b> 颗
              </span>
            </div>
            {replacedColorCount > 0 && (
              <p className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700">
                已根据筛选条件将 {replacedColorCount} 种排除色号自动替换为相近可用色号。
              </p>
            )}
          </div>
        )}
      </aside>

      <section className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 sm:p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="text-base sm:text-lg font-semibold">图纸色号高亮</h2>
          <div className="flex items-center gap-3">
            {loading && <span className="text-sm text-pink-600">正在识别…</span>}
            {pattern && (
              <ExportPanel
                pattern={pattern}
                palette={displayPalette}
                highlightedColorIds={activeIds}
                batchColors={usage}
              />
            )}
          </div>
        </div>
        <div className="mb-3 rounded-lg bg-gray-50 px-3 py-2 text-xs sm:text-sm text-gray-600">
          {message}
        </div>
        <PatternPreview pattern={pattern} palette={displayPalette} highlightedColorIds={activeIds} />
        {pattern && (
          <div className="mt-4 border-t border-gray-200 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="text-sm sm:text-base font-semibold">当前色号清单（点击高亮）</h3>
                <span className="text-xs text-gray-400">
                  编号 01～{String(usage.length).padStart(seqPadLen, '0')} 与分色批量保存一一对应
                </span>
              </div>
              {activeIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveIds(new Set())}
                  className="min-h-8 px-2 text-sm text-pink-600"
                >
                  显示全部
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {usage.map((item, idx) => {
                const seq = String(idx + 1).padStart(seqPadLen, '0');
                return (
                  <button
                    key={item.color.id}
                    type="button"
                    onClick={() => toggleCode(item.color.id)}
                    className={`flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm shadow-sm transition ${
                      activeIds.has(item.color.id)
                        ? 'border-pink-500 bg-pink-50 ring-1 ring-pink-300'
                        : 'border-gray-200 bg-white hover:border-pink-300'
                    }`}
                  >
                    <span className="font-mono text-[11px] font-semibold text-gray-400">{seq}</span>
                    <span
                      className="h-5 w-5 rounded border border-black/10"
                      style={{ background: item.color.hex }}
                    />
                    <b>{item.color.code}</b>
                    <span className="text-gray-500">×{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
