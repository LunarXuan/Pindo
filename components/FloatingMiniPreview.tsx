'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { GripHorizontal, MoveDiagonal2, X } from 'lucide-react';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';

interface Props {
  pattern: BeadPattern;
  colorMap: Map<string, CompiledBeadColor>;
  containerRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}

const MIN_WIDTH = 112;
const MAX_WIDTH = 300;
const MAX_CANVAS_HEIGHT = 250;

export default function FloatingMiniPreview({
  pattern,
  colorMap,
  containerRef,
  onClose,
}: Props) {
  const miniCanvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const [pos, setPos] = useState({ x: 10, y: 10 });
  const [boxWidth, setBoxWidth] = useState(156);
  const [bgMode, setBgMode] = useState<'white' | 'checker'>('white');
  const [beadStyle, setBeadStyle] = useState<'pixel' | 'bead'>('pixel');

  const dragRef = useRef<{
    mode: 'none' | 'move' | 'resize';
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    originW: number;
  }>({ mode: 'none', startX: 0, startY: 0, originX: 10, originY: 10, originW: 156 });

  const { width, height } = pattern.metadata;
  const aspect = height > 0 && width > 0 ? height / width : 1;

  // Render crisp full-pattern overview (no grid lines or codes — pure finished-look preview)
  useEffect(() => {
    const canvas = miniCanvasRef.current;
    if (!canvas) return;
    const scale = beadStyle === 'bead' ? 6 : 4;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (bgMode === 'white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    } else {
      const half = Math.max(2, scale / 2);
      ctx.fillStyle = '#F3F4F6';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#E5E7EB';
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const px = x * scale;
          const py = y * scale;
          ctx.fillRect(px + half, py, half, half);
          ctx.fillRect(px, py + half, half, half);
        }
      }
    }

    for (let y = 0; y < height; y++) {
      const row = pattern.cells[y];
      for (let x = 0; x < width; x++) {
        const cell = row[x];
        if (cell.isEmpty || !cell.colorId) continue;
        const color = colorMap.get(cell.colorId);
        const hex = color?.hex ?? '#E5E7EB';
        const px = x * scale;
        const py = y * scale;

        if (beadStyle === 'pixel') {
          ctx.fillStyle = hex;
          ctx.fillRect(px, py, scale, scale);
        } else {
          const cx = px + scale / 2;
          const cy = py + scale / 2;
          const r = scale * 0.45;
          ctx.fillStyle = hex;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          // Subtle inner fuse-bead hole hint
          ctx.fillStyle = bgMode === 'white' ? 'rgba(255,255,255,0.42)' : 'rgba(241,245,249,0.5)';
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }, [pattern, colorMap, width, height, bgMode, beadStyle]);

  // Clamp position inside container bounds when resizing or dragging
  const clampPosition = (nextX: number, nextY: number, currentW: number) => {
    const container = containerRef.current;
    const card = cardRef.current;
    if (!container) return { x: Math.max(4, nextX), y: Math.max(4, nextY) };
    const cardH = card?.offsetHeight ?? Math.min(MAX_CANVAS_HEIGHT, currentW * aspect) + 34;
    const maxX = Math.max(4, container.clientWidth - currentW - 6);
    const maxY = Math.max(4, container.clientHeight - cardH - 6);
    return {
      x: Math.max(4, Math.min(maxX, nextX)),
      y: Math.max(4, Math.min(maxY, nextY)),
    };
  };

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const onHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'move',
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      originW: boxWidth,
    };
  };

  const onHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.mode !== 'move') return;
    e.stopPropagation();
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPos(clampPosition(dragRef.current.originX + dx, dragRef.current.originY + dy, boxWidth));
  };

  const onResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      originW: boxWidth,
    };
  };

  const onResizePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current.mode !== 'resize') return;
    e.stopPropagation();
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
    const containerMax = containerRef.current
      ? Math.max(MIN_WIDTH, containerRef.current.clientWidth - pos.x - 10)
      : MAX_WIDTH;
    const nextW = Math.round(
      Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, containerMax, dragRef.current.originW + delta)),
    );
    setBoxWidth(nextW);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (dragRef.current.mode !== 'none') {
      e.stopPropagation();
      dragRef.current.mode = 'none';
    }
  };

  const innerW = Math.max(80, boxWidth - 12);
  const rawCanvasH = innerW * aspect;
  const displayH = Math.min(MAX_CANVAS_HEIGHT, rawCanvasH);
  const displayW = rawCanvasH > MAX_CANVAS_HEIGHT ? displayH / aspect : innerW;

  return (
    <div
      ref={cardRef}
      data-testid="floating-mini-preview"
      onMouseDown={stopBubble}
      onTouchStart={stopBubble}
      onPointerDown={stopBubble}
      onWheel={stopBubble}
      style={{ left: pos.x, top: pos.y, width: boxWidth }}
      className="absolute z-30 select-none overflow-hidden rounded-xl border border-gray-200/90 bg-white/95 shadow-[0_8px_24px_rgba(15,23,42,0.16)] backdrop-blur-sm"
    >
      {/* Draggable mini header */}
      <div
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ touchAction: 'none' }}
        className="flex cursor-move items-center justify-between gap-1 border-b border-gray-100 bg-gray-50/90 px-1.5 py-1"
      >
        <div className="flex items-center gap-1 min-w-0">
          <GripHorizontal className="h-3 w-3 shrink-0 text-gray-400" />
          <span className="truncate text-[10px] font-semibold text-gray-700">预览小窗</span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setBgMode(m => (m === 'white' ? 'checker' : 'white'))}
            title="切换纯白底或透明棋盘格底"
            className={`rounded px-1 py-0.5 text-[10px] font-medium transition ${
              bgMode === 'white'
                ? 'bg-emerald-500 text-white'
                : 'bg-gray-200/80 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {bgMode === 'white' ? '白底' : '透底'}
          </button>
          <button
            type="button"
            onClick={() => setBeadStyle(s => (s === 'pixel' ? 'bead' : 'pixel'))}
            title="切换方格像素或圆豆颗粒效果"
            className={`rounded px-1 py-0.5 text-[10px] font-medium transition ${
              beadStyle === 'bead'
                ? 'bg-pink-500 text-white'
                : 'bg-gray-200/80 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {beadStyle === 'bead' ? '圆豆' : '方格'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭预览小窗"
            className="inline-flex h-4 w-4 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Live miniature canvas */}
      <div className="relative flex items-center justify-center p-1.5">
        <canvas
          ref={miniCanvasRef}
          style={{
            width: Math.round(displayW),
            height: Math.round(displayH),
            imageRendering: beadStyle === 'pixel' ? 'pixelated' : 'auto',
          }}
          className="block rounded border border-gray-100"
        />

        {/* Bottom-right resize handle */}
        <button
          type="button"
          aria-label="拖动调整预览小窗大小"
          title="拖动调整预览小窗大小"
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ touchAction: 'none' }}
          className="absolute bottom-1 right-1 inline-flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-md bg-gray-700/75 text-white shadow-sm hover:bg-gray-900"
        >
          <MoveDiagonal2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
