'use client';
import type { BeadUsageItem } from '@/lib/types/bead';
import { usageToCsv, totalBeads } from '@/lib/utils/usage-calculator';
import { Button } from '@/components/ui/button';

interface Props {
  usage: BeadUsageItem[];
  width?: number;
  height?: number;
  modeLabel?: string;
  highlightedColorIds?: Set<string>;
  selectedColorId?: string;
  isEditing?: boolean;
  onColorTagClick?: (colorId: string) => void;
  onClearHighlight?: () => void;
}

function textColor(rgb: [number, number, number]) {
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luma < 145 ? '#fff' : '#111827';
}

export default function BeadUsageList({
  usage,
  width,
  height,
  modeLabel,
  highlightedColorIds,
  selectedColorId,
  isEditing,
  onColorTagClick,
  onClearHighlight,
}: Props) {
  const handleExportCsv = () => {
    const csv = usageToCsv(usage);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bead-usage.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const countTotal = totalBeads(usage);
  const hasHighlight = Boolean(highlightedColorIds && highlightedColorIds.size > 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-sm text-gray-700">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {width && height && <span>尺寸：<b>{width}×{height}</b></span>}
          {modeLabel && <span>模式：<b>{modeLabel}</b></span>}
          <span>色号种类：<b>{usage.length}</b> 种</span>
          <span>有效颗数：<b>{countTotal.toLocaleString()}</b> 颗</span>
          {onColorTagClick && usage.length > 0 && (
            <span className="text-xs text-gray-400">
              {isEditing ? '点击下方色号可直接选为画笔颜色' : '点击下方色号可在画布高亮定位'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {hasHighlight && onClearHighlight && (
            <Button variant="ghost" size="sm" onClick={onClearHighlight} className="h-8 text-xs text-pink-600 hover:text-pink-700">
              显示全部色号
            </Button>
          )}
          {usage.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportCsv} className="text-xs">
              导出用量 CSV
            </Button>
          )}
        </div>
      </div>

      {usage.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-3 text-center text-xs text-gray-500">
          当前画布所有格子均为空豆，暂无色号消耗。可使用上方「画笔」添加豆子或「还原」图纸。
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {usage.map(u => {
            const isHighlighted = highlightedColorIds?.has(u.colorId);
            const isSelectedBrush = isEditing && selectedColorId === u.colorId;
            const interactive = Boolean(onColorTagClick);
            return (
              <button
                key={u.colorId}
                type="button"
                onClick={interactive ? () => onColorTagClick?.(u.colorId) : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-left shadow-sm transition ${
                  interactive ? 'cursor-pointer' : 'cursor-default'
                } ${
                  isSelectedBrush || isHighlighted
                    ? 'border-pink-500 bg-pink-50 ring-1 ring-pink-300'
                    : 'border-gray-200 bg-white hover:border-pink-300'
                }`}
                title={`${u.color.code} ${u.color.name}`}
              >
                <span
                  className="inline-flex min-w-7 items-center justify-center rounded px-1.5 py-0.5 text-xs font-semibold border border-black/10"
                  style={{ backgroundColor: u.color.hex, color: textColor(u.color.rgb) }}
                >
                  {u.color.code}
                </span>
                <span className="pr-0.5 text-xs font-medium text-gray-700">×{u.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
