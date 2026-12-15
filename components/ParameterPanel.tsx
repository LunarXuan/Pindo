'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { PenTool, Search, Sparkles } from 'lucide-react';
import type { BeadBrand, CompiledBeadColor, DitheringMode } from '@/lib/types/bead';
import type { BackgroundMode } from '@/lib/engine/image-loader';
import type { CreativeMode } from '@/lib/engine/creative-mode';
import type { OutlineColorStrategy, OutlinePositionMode } from '@/lib/engine/pattern-outline';
import { CREATIVE_MODE_SETTINGS } from '@/lib/engine/creative-mode';
import { getAvailableBrands } from '@/lib/data/palettes/loader';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

export type FilterMode = 'none' | 'include' | 'exclude';

interface Props {
  brand: BeadBrand;
  recognitionMode?: boolean;
  width: number;
  height: number;
  dithering: DitheringMode;
  background: BackgroundMode;
  removeSolidBg: boolean;
  bgTolerance: number;
  outlineEnabled: boolean;
  outlineMode: OutlinePositionMode;
  outlineColorMode: OutlineColorStrategy;
  outlineCustomColorId: string;
  activeBeadCount?: number | null;
  maxColors: number;
  lockRatio: boolean;
  aspectRatio: number;
  creativeMode: CreativeMode;
  fullPalette: CompiledBeadColor[];
  seriesMode: FilterMode;
  selectedSeries: Set<string>;
  colorMode: FilterMode;
  selectedColorCodes: Set<string>;
  onBrandChange: (b: BeadBrand) => void;
  onWidthChange: (w: number) => void;
  onHeightChange: (h: number) => void;
  onDitheringChange: (d: DitheringMode) => void;
  onBackgroundChange: (bg: BackgroundMode) => void;
  onRemoveSolidBgChange: (v: boolean) => void;
  onBgToleranceChange: (v: number) => void;
  onOutlineEnabledChange: (v: boolean) => void;
  onOutlineModeChange: (v: OutlinePositionMode) => void;
  onOutlineColorModeChange: (v: OutlineColorStrategy) => void;
  onOutlineCustomColorIdChange: (id: string) => void;
  onMaxColorsChange: (v: number) => void;
  onLockRatioChange: (v: boolean) => void;
  onCreativeModeChange: (v: CreativeMode) => void;
  onSeriesModeChange: (v: FilterMode) => void;
  onSelectedSeriesChange: (v: Set<string>) => void;
  onColorModeChange: (v: FilterMode) => void;
  onSelectedColorCodesChange: (v: Set<string>) => void;
}

function codeSeries(code: string) {
  return (code.trim().match(/^[^\d]+/)?.[0] || code.trim().charAt(0) || '').toUpperCase();
}

function brandLabel(brand: BeadBrand) {
  const map: Partial<Record<BeadBrand, string>> = {
    'artkal-s': 'Artkal S',
    coco: 'COCO',
    hama: 'Hama',
    manman: '漫漫',
    mard: 'MARD',
    mixiaowo: '咪小窝',
    panpan: '盼盼',
    perler: 'Perler',
  };
  return map[brand] ?? brand;
}

function FilterModeSelect({ value, onChange }: { value: FilterMode; onChange: (v: FilterMode) => void }) {
  return (
    <Select value={value} onValueChange={v => onChange(v as FilterMode)}>
      <SelectTrigger className="h-11 w-full bg-white">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="include">有</SelectItem>
        <SelectItem value="exclude">没有</SelectItem>
      </SelectContent>
    </Select>
  );
}

function Chip({ children, active, onClick }: { children: ReactNode; active?: boolean; onClick?: () => void }) {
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

export default function ParameterPanel(props: Props) {
  const brands = getAvailableBrands();
  const [showSeries, setShowSeries] = useState(false);
  const [colorInput, setColorInput] = useState('');
  const [outlineSearch, setOutlineSearch] = useState('');

  const customOutlineCandidates = useMemo(() => {
    const q = outlineSearch.trim().toUpperCase();
    const sorted = [...props.fullPalette].sort((a, b) =>
      a.code.localeCompare(b.code, 'zh-Hans-CN', { numeric: true })
    );
    if (!q) return sorted.slice(0, 36);
    return sorted.filter(c => c.code.toUpperCase().includes(q) || c.name.toUpperCase().includes(q)).slice(0, 36);
  }, [props.fullPalette, outlineSearch]);

  const selectedCustomOutlineColor = useMemo(
    () => props.fullPalette.find(c => c.id === props.outlineCustomColorId) ?? props.fullPalette[0] ?? null,
    [props.fullPalette, props.outlineCustomColorId]
  );

  const gridTotal = props.width * props.height;
  const effectiveBeads = typeof props.activeBeadCount === 'number' ? props.activeBeadCount : gridTotal;
  const savedBeads = Math.max(0, gridTotal - effectiveBeads);

  const seriesList = useMemo(() => {
    return [...new Set(props.fullPalette.map(c => codeSeries(c.code)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  }, [props.fullPalette]);

  const handleWidthChange = (w: number) => {
    props.onWidthChange(w);
    if (props.lockRatio && props.aspectRatio > 0) {
      props.onHeightChange(Math.max(1, Math.min(200, Math.round(w / props.aspectRatio))));
    }
  };

  const handleHeightChange = (h: number) => {
    props.onHeightChange(h);
    if (props.lockRatio && props.aspectRatio > 0) {
      props.onWidthChange(Math.max(1, Math.min(200, Math.round(h * props.aspectRatio))));
    }
  };

  const clampSize = (value: number) => Math.max(1, Math.min(200, Math.round(value)));

  const toggleSeries = (series: string) => {
    const next = new Set(props.selectedSeries);
    if (next.has(series)) next.delete(series);
    else next.add(series);
    props.onSelectedSeriesChange(next);
  };

  const addColorCode = () => {
    const code = colorInput.trim().toUpperCase();
    if (!code) return;
    const next = new Set(props.selectedColorCodes);
    next.add(code);
    props.onSelectedColorCodesChange(next);
    setColorInput('');
  };

  const removeColorCode = (code: string) => {
    const next = new Set(props.selectedColorCodes);
    next.delete(code);
    props.onSelectedColorCodesChange(next);
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3.5 sm:p-5 shadow-sm">
      <div className="grid gap-4 sm:gap-5">
        <div className={`grid gap-4 ${props.recognitionMode ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
          <div className="space-y-2">
            <Label>品牌</Label>
            <Select value={props.brand} onValueChange={v => props.onBrandChange(v as BeadBrand)}>
              <SelectTrigger className="h-11 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {brands.map(b => <SelectItem key={b} value={b}>{brandLabel(b)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {!props.recognitionMode && (
            <div className="space-y-2">
              <Label>创作模式</Label>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(CREATIVE_MODE_SETTINGS) as CreativeMode[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => props.onCreativeModeChange(mode)}
                    className={`h-11 rounded-lg border text-sm font-medium transition ${
                      props.creativeMode === mode
                        ? 'border-pink-500 bg-pink-50 text-pink-700'
                        : 'border-gray-200 bg-white hover:border-pink-300'
                    }`}
                  >
                    {CREATIVE_MODE_SETTINGS[mode].label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!props.recognitionMode && (
            <div className="space-y-2">
              <Label>透明底填充</Label>
              <Select
                value={props.background}
                onValueChange={v => props.onBackgroundChange(v as BackgroundMode)}
                disabled={props.removeSolidBg}
              >
                <SelectTrigger className="h-11 bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="white">白色</SelectItem>
                  <SelectItem value="black">黑色</SelectItem>
                  <SelectItem value="transparent">保留透明</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* User-controlled solid background removal card */}
        <div
          className={`rounded-xl border px-3.5 py-3 transition ${
            props.removeSolidBg
              ? 'border-emerald-200 bg-emerald-50/50'
              : 'border-gray-200 bg-gray-50/70'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-800">
                <Sparkles className={`h-4 w-4 shrink-0 ${props.removeSolidBg ? 'text-emerald-600' : 'text-pink-500'}`} />
                <span>去除纯色背景</span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
                自动识别四边主色，将外围连通背景转为空豆（保留主体内部同色区域）
              </p>
            </div>
            <Switch
              checked={props.removeSolidBg}
              onCheckedChange={props.onRemoveSolidBgChange}
              aria-label="去除纯色背景"
            />
          </div>

          {props.removeSolidBg && (
            <div className="mt-3 space-y-2 border-t border-emerald-200/70 pt-3">
              <div className="flex items-center justify-between text-xs text-gray-700">
                <span className="font-medium">边缘色差容差：<b className="text-emerald-700">{props.bgTolerance}</b></span>
                {props.bgTolerance !== 22 && (
                  <button
                    type="button"
                    onClick={() => props.onBgToleranceChange(22)}
                    className="rounded px-1.5 py-0.5 text-emerald-700 hover:bg-emerald-100"
                  >
                    恢复默认 (22)
                  </button>
                )}
              </div>
              <Slider
                min={5}
                max={65}
                step={1}
                value={[props.bgTolerance]}
                onValueChange={([v]) => props.onBgToleranceChange(v)}
              />
              <p className="text-[11px] leading-4 text-gray-500">
                调大可清掉 JPG 压缩杂边；封闭在轮廓内部的纯色块可在右侧预览用「橡皮 → 区域连擦」一键点除。
              </p>
            </div>
          )}
        </div>

        {/* User-controlled Subject Contour Outline card */}
        <div
          className={`rounded-xl border px-3.5 py-3 transition ${
            props.outlineEnabled
              ? 'border-pink-200 bg-pink-50/45'
              : 'border-gray-200 bg-gray-50/70'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-800">
                <PenTool className={`h-4 w-4 shrink-0 ${props.outlineEnabled ? 'text-pink-600' : 'text-gray-500'}`} />
                <span>主体轮廓描边</span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
                将主体边缘零碎过渡杂色收敛为统一勾边，或添加贴纸包边
              </p>
            </div>
            <Switch
              checked={props.outlineEnabled}
              onCheckedChange={props.onOutlineEnabledChange}
              aria-label="主体轮廓描边"
            />
          </div>

          {props.outlineEnabled && (
            <div className="mt-3 space-y-3 border-t border-pink-200/70 pt-3">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-gray-700">描边方式</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        mode: 'inset',
                        label: '收敛边缘杂色',
                        desc: '统一主体最外圈豆色，不增加尺寸',
                      },
                      {
                        mode: 'outset',
                        label: '外扩贴纸包边',
                        desc: '在外侧包 1 圈边框，保留内部细节',
                      },
                    ] as const
                  ).map(item => (
                    <button
                      key={item.mode}
                      type="button"
                      title={item.desc}
                      onClick={() => props.onOutlineModeChange(item.mode)}
                      className={`rounded-lg border px-2.5 py-2 text-left transition ${
                        props.outlineMode === item.mode
                          ? 'border-pink-500 bg-white text-pink-700 shadow-sm'
                          : 'border-gray-200 bg-white/70 text-gray-700 hover:border-pink-300'
                      }`}
                    >
                      <div className="text-xs font-semibold">{item.label}</div>
                      <div className="mt-0.5 text-[11px] text-gray-500">{item.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-gray-700">描边颜色</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'black', label: '黑色', dot: '#111827' },
                      { id: 'white', label: '白色', dot: '#FFFFFF' },
                      { id: 'auto', label: '智能深色', dot: 'linear-gradient(135deg,#7c2d12,#1e3a8a)' },
                      { id: 'custom', label: '自选色号', dot: selectedCustomOutlineColor?.hex ?? '#EC4899' },
                    ] as const
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        props.onOutlineColorModeChange(opt.id);
                        if (opt.id === 'custom' && !props.outlineCustomColorId && props.fullPalette[0]) {
                          props.onOutlineCustomColorIdChange(props.fullPalette[0].id);
                        }
                      }}
                      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition ${
                        props.outlineColorMode === opt.id
                          ? 'border-pink-500 bg-white text-pink-700 shadow-sm'
                          : 'border-gray-200 bg-white/75 text-gray-700 hover:border-pink-300'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/20"
                        style={{ background: opt.dot }}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {props.outlineColorMode === 'custom' && (
                <div className="space-y-2 rounded-lg border border-pink-100 bg-white p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                      <input
                        value={outlineSearch}
                        onChange={e => setOutlineSearch(e.target.value)}
                        placeholder="搜索描边色号 (如 H07 / F11)..."
                        className="h-8 w-full rounded-md border border-gray-200 pl-7 pr-2 text-xs outline-none focus:border-pink-400"
                      />
                    </div>
                    {selectedCustomOutlineColor && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-pink-50 px-2 py-1 text-xs font-semibold text-pink-700">
                        <span
                          className="h-3.5 w-3.5 rounded border border-black/15"
                          style={{ backgroundColor: selectedCustomOutlineColor.hex }}
                        />
                        {selectedCustomOutlineColor.code}
                      </span>
                    )}
                  </div>
                  <div className="grid max-h-24 grid-cols-6 gap-1 overflow-y-auto sm:grid-cols-9">
                    {customOutlineCandidates.map(c => {
                      const luma = 0.2126 * c.rgb[0] + 0.7152 * c.rgb[1] + 0.0722 * c.rgb[2];
                      const active = selectedCustomOutlineColor?.id === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => props.onOutlineCustomColorIdChange(c.id)}
                          style={{ backgroundColor: c.hex, color: luma < 145 ? '#FFF' : '#111827' }}
                          className={`flex h-7 items-center justify-center rounded border text-[11px] font-bold ${
                            active ? 'border-pink-500 ring-2 ring-pink-400' : 'border-black/15'
                          }`}
                        >
                          {c.code}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {!props.recognitionMode && (
          <div className="grid gap-4 md:grid-cols-[9rem_1fr] md:items-center">
            <Label className="text-base">抖动优化</Label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { mode: 'none', label: '关闭', title: '直接色号匹配，色块干净' },
                  { mode: 'floyd-steinberg', label: '平滑', title: '线性光 Floyd-Steinberg 误差扩散，适合照片渐变' },
                  { mode: 'atkinson', label: '清晰', title: '线性光 Atkinson 抖动，适合二次元/插画且不易脏色' },
                  { mode: 'ordered', label: '网点', title: '4×4 Bayer 有序网点抖动，复古像素质感' },
                ] as const
              ).map(({ mode, label, title }) => (
                <button
                  key={mode}
                  type="button"
                  title={title}
                  aria-pressed={props.dithering === mode}
                  onClick={() => props.onDitheringChange(mode)}
                  className={`h-10 rounded-lg border text-sm font-medium transition ${
                    props.dithering === mode
                      ? 'border-pink-500 bg-pink-50 text-pink-700'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-pink-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!props.recognitionMode ? (
          <div className="grid gap-4 md:grid-cols-[9rem_1fr] md:items-center">
            <Label className="text-base">颜色数量</Label>
            <div className="space-y-2">
              <Slider min={1} max={50} step={1} value={[props.maxColors]} onValueChange={([v]) => props.onMaxColorsChange(v)} />
              <div className="text-sm text-gray-700">目标颜色： <span className="font-semibold">{props.maxColors}</span></div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            识别模式会按原图实际识别出的颜色数量生成图纸，不再限制颜色数。
          </div>
        )}

        <div className="grid gap-2 md:grid-cols-[9rem_8rem_1fr] md:items-center md:gap-4">
          <Label className="text-sm sm:text-base">色系筛选</Label>
          <div className="grid grid-cols-[5.5rem_1fr] gap-2 md:contents">
            <FilterModeSelect value={props.seriesMode} onChange={props.onSeriesModeChange} />
            <button
              type="button"
              onClick={() => setShowSeries(v => !v)}
              className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-left text-sm text-gray-700"
            >
              {props.selectedSeries.size ? [...props.selectedSeries].join('、') : '点击选择色系'}
            </button>
          </div>
        </div>

        {showSeries && (
          <div className="ml-0 flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 md:ml-36">
            {seriesList.map(series => (
              <Chip key={series} active={props.selectedSeries.has(series)} onClick={() => toggleSeries(series)}>
                {series}
              </Chip>
            ))}
          </div>
        )}

        <div className="grid gap-2 md:grid-cols-[9rem_8rem_1fr] md:items-center md:gap-4">
          <Label className="text-sm sm:text-base">单色筛选</Label>
          <div className="grid grid-cols-[5.5rem_1fr] items-start gap-2 md:contents">
            <FilterModeSelect value={props.colorMode} onChange={props.onColorModeChange} />
            <div className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2.5">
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
              {props.selectedColorCodes.size > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {[...props.selectedColorCodes].map(code => (
                    <Chip key={code} active onClick={() => removeColorCode(code)}>{code} ×</Chip>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[9rem_1fr] md:items-center">
          <Label className="text-base">宽度</Label>
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Slider className="flex-1" min={1} max={200} step={1} value={[props.width]} onValueChange={([v]) => handleWidthChange(v)} />
              {!props.recognitionMode && <label className="flex shrink-0 items-center gap-1 text-sm text-gray-500"><input type="number" min={1} max={200} value={props.width} onChange={e => handleWidthChange(clampSize(Number(e.target.value) || 1))} className="h-9 w-16 rounded-lg border border-pink-200 bg-white px-2 text-center font-semibold text-gray-800 outline-none focus:border-pink-500" /><span>颗</span></label>}
            </div>
            <div className="text-sm text-gray-700">宽度： <span className="font-semibold">{props.width}</span> 颗</div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[9rem_1fr] md:items-center">
          <Label className="text-base">高度</Label>
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Slider className="flex-1" min={1} max={200} step={1} value={[props.height]} onValueChange={([v]) => handleHeightChange(v)} />
              {!props.recognitionMode && <label className="flex shrink-0 items-center gap-1 text-sm text-gray-500"><input type="number" min={1} max={200} value={props.height} onChange={e => handleHeightChange(clampSize(Number(e.target.value) || 1))} className="h-9 w-16 rounded-lg border border-pink-200 bg-white px-2 text-center font-semibold text-gray-800 outline-none focus:border-pink-500" /><span>颗</span></label>}
            </div>
            <div className="text-sm text-gray-700">高度： <span className="font-semibold">{props.height}</span> 颗</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
          <label className="flex cursor-pointer items-center gap-2">
            <Switch checked={props.lockRatio} onCheckedChange={props.onLockRatioChange} />
            锁定比例
          </label>
          <span>网格尺寸：<b>{props.width}×{props.height}</b></span>
          <span>
            有效颗数：<b>{effectiveBeads.toLocaleString()}</b> 颗
            {savedBeads > 0 && (
              <span className="ml-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                已省去空豆 {savedBeads.toLocaleString()} 颗
              </span>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
