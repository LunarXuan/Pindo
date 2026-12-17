'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eraser,
  Eye,
  Grid3X3,
  Hand,
  Maximize2,
  Minimize2,
  PaintBucket,
  Paintbrush,
  PictureInPicture2,
  Pipette,
  Redo2,
  RotateCcw,
  Search,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { BeadPattern, CompiledBeadColor } from '@/lib/types/bead';
import {
  eraseCell,
  filterPixelPerfectPath,
  findNearestColors,
  floodEraseRegion,
  floodFillRegion,
  paintCell,
  paintCellsBatch,
  replaceColorById,
  replaceColorGlobally,
  resolveEditorShortcutTool,
} from '@/lib/engine/pattern-editor';
import {
  computeRulerSize,
  drawCoordinateRulers,
  drawMajorSubGridLines,
  getGridLineMetrics,
} from '@/lib/export/grid-guide';
import FloatingMiniPreview from '@/components/FloatingMiniPreview';

export type EditorTool = 'pan' | 'brush' | 'fill' | 'eraser' | 'eyedropper';

interface Props {
  pattern: BeadPattern | null;
  palette: CompiledBeadColor[];
  onCellClick?: (row: number, col: number, shiftKey: boolean) => void;
  highlightedColorIds?: Set<string>;
  editable?: boolean;
  fullPalette?: CompiledBeadColor[];
  activeTool?: EditorTool;
  onActiveToolChange?: (tool: EditorTool) => void;
  selectedColorId?: string;
  onSelectedColorIdChange?: (colorId: string) => void;
  onPatternChange?: (next: BeadPattern, commitHistory?: boolean) => void;
  onStrokeStart?: () => void;
  onStrokeEnd?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  canResetEdits?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onResetEdits?: () => void;
}

const CELL_SIZE = 20;

function codeSeries(code: string) {
  return (code.trim().match(/^[^\d]+/)?.[0] || code.trim().charAt(0) || '').toUpperCase();
}

function rgbToHueKey(rgb: [number, number, number]): number {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (d < 0.04) {
    // Group achromatic grays/whites/blacks together sorted by lightness
    return 1000 + (1 - l) * 100;
  }
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return h + (1 - l) * 0.25;
}

function contrastText(rgb: [number, number, number]): string {
  const luma = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luma < 145 ? '#FFFFFF' : '#111827';
}

function bresenhamCells(r0: number, c0: number, r1: number, c1: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let x0 = c0;
  let y0 = r0;
  const x1 = c1;
  const y1 = r1;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    pts.push([y0, x0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return pts;
}

export default function PatternPreview({
  pattern,
  palette,
  onCellClick,
  highlightedColorIds,
  editable = false,
  fullPalette,
  activeTool = 'pan',
  onActiveToolChange,
  selectedColorId = '',
  onSelectedColorIdChange,
  onPatternChange,
  onStrokeStart,
  onStrokeEnd,
  canUndo = false,
  canRedo = false,
  canResetEdits = false,
  onUndo,
  onRedo,
  onResetEdits,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapElRef = useRef<HTMLDivElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [showCodes, setShowCodes] = useState(true);
  const [hoverCell, setHoverCell] = useState<[number, number] | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMiniPreview, setShowMiniPreview] = useState(false);
  const [canvasInView, setCanvasInView] = useState(false);

  // Editor sub-options & color picker drawer state
  const [pixelPerfect, setPixelPerfect] = useState(true);
  const [contiguousErase, setContiguousErase] = useState(false);
  const [globalReplace, setGlobalReplace] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerScope, setPickerScope] = useState<'used' | 'all'>('used');
  const [pickerSort, setPickerSort] = useState<'code' | 'hue'>('code');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerSeries, setPickerSeries] = useState<string>('ALL');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceFromId, setReplaceFromId] = useState('');
  const [replaceToId, setReplaceToId] = useState('');
  const [replaceToEmpty, setReplaceToEmpty] = useState(false);
  const [replaceFromSort, setReplaceFromSort] = useState<'desc' | 'asc'>('desc');
  const [replaceTargetScope, setReplaceTargetScope] = useState<'near' | 'used' | 'all'>('near');
  const [replaceTargetSearch, setReplaceTargetSearch] = useState('');
  const [replaceLocate, setReplaceLocate] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [toastTip, setToastTip] = useState<string>('');

  const availableColors = useMemo(
    () => (fullPalette && fullPalette.length > 0 ? fullPalette : palette),
    [fullPalette, palette]
  );

  const colorMap = useMemo(
    () => new Map(availableColors.map(c => [c.id, c])),
    [availableColors]
  );

  const usedColorItems = useMemo(() => {
    if (!pattern) return [];
    const counts = new Map<string, number>();
    for (const row of pattern.cells) {
      for (const cell of row) {
        if (cell.isEmpty || !cell.colorId) continue;
        counts.set(cell.colorId, (counts.get(cell.colorId) ?? 0) + 1);
      }
    }
    const items: Array<{ color: CompiledBeadColor; count: number }> = [];
    for (const [id, count] of counts) {
      const c = colorMap.get(id);
      if (c) items.push({ color: c, count });
    }
    return items.sort((a, b) => b.count - a.count);
  }, [pattern, colorMap]);

  const activeColor = useMemo(
    () => colorMap.get(selectedColorId) ?? usedColorItems[0]?.color ?? availableColors[0] ?? null,
    [colorMap, selectedColorId, usedColorItems, availableColors]
  );

  // Ensure selectedColorId always points to a valid color when palette loads
  useEffect(() => {
    if (!editable || !onSelectedColorIdChange) return;
    if (selectedColorId && colorMap.has(selectedColorId)) return;
    const fallback = usedColorItems[0]?.color.id ?? availableColors[0]?.id;
    if (fallback) onSelectedColorIdChange(fallback);
  }, [editable, selectedColorId, colorMap, usedColorItems, availableColors, onSelectedColorIdChange]);

  const seriesTabs = useMemo(() => {
    const s = new Set<string>();
    for (const c of availableColors) {
      const ser = codeSeries(c.code);
      if (ser) s.add(ser);
    }
    return ['ALL', ...[...s].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))];
  }, [availableColors]);

  const displayedPickerColors = useMemo(() => {
    const query = pickerSearch.trim().toUpperCase();
    const base =
      pickerScope === 'used'
        ? usedColorItems.map(item => item.color)
        : availableColors.filter(c => pickerSeries === 'ALL' || codeSeries(c.code) === pickerSeries);

    const filtered = query
      ? base.filter(c => c.code.toUpperCase().includes(query) || c.name.toUpperCase().includes(query))
      : base;

    const sorted = [...filtered];
    if (pickerSort === 'hue') {
      sorted.sort((a, b) => rgbToHueKey(a.rgb) - rgbToHueKey(b.rgb));
    } else if (pickerScope === 'all') {
      sorted.sort((a, b) => a.code.localeCompare(b.code, 'zh-Hans-CN', { numeric: true }));
    }
    return sorted;
  }, [pickerScope, pickerSearch, pickerSeries, pickerSort, usedColorItems, availableColors]);

  // Derived batch-replace selections (always stay valid as pattern updates, zero effect sync needed)
  const sortedReplaceFromItems = useMemo(() => {
    const items = [...usedColorItems];
    if (replaceFromSort === 'asc') {
      items.sort((a, b) => a.count - b.count || a.color.code.localeCompare(b.color.code, 'zh-Hans-CN', { numeric: true }));
    }
    return items;
  }, [usedColorItems, replaceFromSort]);

  const effectiveReplaceFromItem = useMemo(() => {
    if (sortedReplaceFromItems.length === 0) return null;
    const found = sortedReplaceFromItems.find(item => item.color.id === replaceFromId);
    return found ?? sortedReplaceFromItems[0];
  }, [sortedReplaceFromItems, replaceFromId]);

  const replaceFromColor = effectiveReplaceFromItem?.color ?? null;

  const nearestUsedTargets = useMemo(() => {
    if (!replaceFromColor) return [];
    const usedPool = usedColorItems.map(item => item.color);
    return findNearestColors(replaceFromColor, usedPool, 6);
  }, [replaceFromColor, usedColorItems]);

  const nearestAllTargets = useMemo(() => {
    if (!replaceFromColor) return [];
    const usedIds = new Set(nearestUsedTargets.map(c => c.id));
    const others = availableColors.filter(c => !usedIds.has(c.id));
    return findNearestColors(replaceFromColor, others, 6);
  }, [replaceFromColor, nearestUsedTargets, availableColors]);

  const effectiveReplaceToColor = useMemo(() => {
    if (replaceToEmpty || !replaceFromColor) return null;
    const picked = colorMap.get(replaceToId);
    if (picked && picked.id !== replaceFromColor.id) return picked;
    return nearestUsedTargets[0] ?? nearestAllTargets[0] ?? null;
  }, [replaceToEmpty, replaceFromColor, colorMap, replaceToId, nearestUsedTargets, nearestAllTargets]);

  const displayedReplaceTargets = useMemo(() => {
    if (!replaceFromColor) return [];
    const query = replaceTargetSearch.trim().toUpperCase();
    const base =
      replaceTargetScope === 'used'
        ? usedColorItems.map(item => item.color).filter(c => c.id !== replaceFromColor.id)
        : availableColors.filter(c => c.id !== replaceFromColor.id);
    const filtered = query
      ? base.filter(c => c.code.toUpperCase().includes(query) || c.name.toUpperCase().includes(query))
      : base;
    if (replaceTargetScope === 'all') {
      return [...filtered].sort((a, b) => a.code.localeCompare(b.code, 'zh-Hans-CN', { numeric: true }));
    }
    return filtered;
  }, [replaceFromColor, replaceTargetScope, replaceTargetSearch, usedColorItems, availableColors]);

  const effectiveHighlightIds = useMemo(() => {
    if (editable && replaceOpen && replaceLocate && replaceFromColor) {
      return new Set([replaceFromColor.id]);
    }
    return highlightedColorIds;
  }, [editable, replaceOpen, replaceLocate, replaceFromColor, highlightedColorIds]);

  const showQuickTip = useCallback((msg: string) => {
    setToastTip(msg);
  }, []);

  useEffect(() => {
    if (!toastTip) return;
    const timer = window.setTimeout(() => setToastTip(''), 2000);
    return () => window.clearTimeout(timer);
  }, [toastTip]);

  // Keep fresh state in a ref so native pointer/touch/keyboard handlers never suffer stale closures or lag behind rapid key+mouse actions
  const latestRef = useRef({
    pattern,
    editable,
    activeTool,
    activeColorId: activeColor?.id ?? '',
    pixelPerfect,
    contiguousErase,
    globalReplace,
    spaceHeld,
    altHeld,
    zoom,
    colorMap,
    onPatternChange,
    onStrokeStart,
    onStrokeEnd,
    onSelectedColorIdChange,
    onActiveToolChange,
    onCellClick,
    showQuickTip,
  });

  // Desktop keyboard shortcuts:
  // - Escape: exit fullscreen
  // - Ctrl/Cmd+Z, Ctrl/Cmd+Y / Ctrl+Shift+Z: undo / redo
  // - Hold Space: synchronous temporary pan (prevents page scroll & accidental button activation)
  // - Hold Alt: temporary eyedropper without leaving current tool
  // - H/1 (pan), B/2 (brush), G/3 (fill), E/4 (eraser), I/5 (eyedropper)
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const resetModifierHolds = () => {
      if (latestRef.current.spaceHeld) {
        latestRef.current.spaceHeld = false;
        setSpaceHeld(false);
      }
      if (latestRef.current.altHeld) {
        latestRef.current.altHeld = false;
        setAltHeld(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
        return;
      }
      if (!editable || isTypingTarget(e.target)) return;

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Prevent browser page-down scroll and prevent Space from re-clicking focused toolbar buttons (e.g. Pixel-Perfect toggle)
        e.preventDefault();
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
        if (!latestRef.current.spaceHeld) {
          latestRef.current.spaceHeld = true;
          setSpaceHeld(true);
        }
        return;
      }

      if ((e.code === 'AltLeft' || e.code === 'AltRight') && !e.ctrlKey && !e.metaKey) {
        if (!latestRef.current.altHeld) {
          latestRef.current.altHeld = true;
          setAltHeld(true);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo?.();
        else onUndo?.();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        onRedo?.();
        return;
      }

      // Desktop-only single-key tool shortcuts (ignored on mobile viewports <1024px)
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        const nextTool = resolveEditorShortcutTool(e);
        if (nextTool) {
          e.preventDefault();
          if (document.activeElement instanceof HTMLButtonElement) {
            document.activeElement.blur();
          }
          latestRef.current.onActiveToolChange?.(nextTool);
          setReplaceOpen(false);
          if (nextTool === 'brush' || nextTool === 'fill') {
            setPickerOpen(true);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        if (latestRef.current.spaceHeld) {
          e.preventDefault();
          latestRef.current.spaceHeld = false;
          setSpaceHeld(false);
        }
      } else if (e.code === 'AltLeft' || e.code === 'AltRight') {
        if (latestRef.current.altHeld) {
          latestRef.current.altHeld = false;
          setAltHeld(false);
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) resetModifierHolds();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetModifierHolds);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetModifierHolds);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [editable, isFullscreen, onUndo, onRedo]);

  // When entering fullscreen, ensure the pattern comfortably fills the viewport width
  useEffect(() => {
    if (!isFullscreen || !pattern) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = wrapElRef.current;
      if (!el) return;
      const availW = Math.max(160, el.clientWidth - 8);
      const ruler = computeRulerSize(CELL_SIZE, Math.max(pattern.metadata.width, pattern.metadata.height));
      const canvasW = pattern.metadata.width * CELL_SIZE + ruler * 2;
      const fitted = Math.max(0.25, Math.min(1, +(availW / canvasW).toFixed(2)));
      setZoom(prev => (prev < fitted ? fitted : prev));
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isFullscreen, pattern]);
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Track whether the canvas section is visible so the mobile bottom dock appears only when editing/viewing canvas
  useEffect(() => {
    if (!editable || !pattern) return;
    const target = canvasBoxRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (entry) setCanvasInView(entry.isIntersecting);
      },
      { threshold: 0.04, rootMargin: '0px 0px -32px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [editable, pattern]);

  const previewRulerSize = pattern
    ? computeRulerSize(CELL_SIZE, Math.max(pattern.metadata.width, pattern.metadata.height))
    : 0;

  const fitToContainer = useCallback(() => {
    const el = wrapElRef.current;
    if (!el || !pattern) return;
    const availW = Math.max(160, Math.min(el.clientWidth, window.innerWidth - 36) - 4);
    const ruler = computeRulerSize(CELL_SIZE, Math.max(pattern.metadata.width, pattern.metadata.height));
    const canvasW = pattern.metadata.width * CELL_SIZE + ruler * 2;
    const fitted = Math.max(0.25, Math.min(1, +(availW / canvasW).toFixed(2)));
    setZoom(fitted);
    el.scrollLeft = 0;
    el.scrollTop = 0;
  }, [pattern]);

  const lastFitKey = useRef<string>('');
  useEffect(() => {
    if (!pattern) return;
    const key = `${pattern.metadata.width}x${pattern.metadata.height}-${pattern.metadata.createdAt}`;
    if (lastFitKey.current === key) return;
    lastFitKey.current = key;
    requestAnimationFrame(() => {
      const el = wrapElRef.current;
      if (!el) return;
      const availW = Math.max(160, Math.min(el.clientWidth, window.innerWidth - 36) - 4);
      const ruler = computeRulerSize(CELL_SIZE, Math.max(pattern.metadata.width, pattern.metadata.height));
      const canvasW = pattern.metadata.width * CELL_SIZE + ruler * 2;
      if (availW > 0 && canvasW > availW) {
        setZoom(Math.max(0.25, Math.min(1, +(availW / canvasW).toFixed(2))));
      } else {
        setZoom(1);
      }
      el.scrollLeft = 0;
      el.scrollTop = 0;
    });
  }, [pattern]);

  // Sync latestRef immediately after render while preserving synchronous spaceHeld/altHeld flags
  useEffect(() => {
    latestRef.current.pattern = pattern;
    latestRef.current.editable = editable;
    latestRef.current.activeTool = activeTool;
    latestRef.current.activeColorId = activeColor?.id ?? '';
    latestRef.current.pixelPerfect = pixelPerfect;
    latestRef.current.contiguousErase = contiguousErase;
    latestRef.current.globalReplace = globalReplace;
    latestRef.current.zoom = zoom;
    latestRef.current.colorMap = colorMap;
    latestRef.current.onPatternChange = onPatternChange;
    latestRef.current.onStrokeStart = onStrokeStart;
    latestRef.current.onStrokeEnd = onStrokeEnd;
    latestRef.current.onSelectedColorIdChange = onSelectedColorIdChange;
    latestRef.current.onActiveToolChange = onActiveToolChange;
    latestRef.current.onCellClick = onCellClick;
    latestRef.current.showQuickTip = showQuickTip;
  });

  const clientToCell = useCallback((clientX: number, clientY: number): [number, number] | null => {
    const canvas = canvasRef.current;
    const pat = latestRef.current.pattern;
    if (!canvas || !pat) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ruler = computeRulerSize(CELL_SIZE, Math.max(pat.metadata.width, pat.metadata.height));
    const canvasX = ((clientX - rect.left) / rect.width) * canvas.width;
    const canvasY = ((clientY - rect.top) / rect.height) * canvas.height;
    const col = Math.floor((canvasX - ruler) / CELL_SIZE);
    const row = Math.floor((canvasY - ruler) / CELL_SIZE);
    if (row < 0 || row >= pat.metadata.height || col < 0 || col >= pat.metadata.width) {
      return null;
    }
    return [row, col];
  }, []);

  const applySingleTapTool = useCallback((row: number, col: number) => {
    const st = latestRef.current;
    const pat = st.pattern;
    if (!pat || !st.editable || !st.onPatternChange) return;

    if (st.activeTool === 'eyedropper') {
      const cell = pat.cells[row][col];
      if (cell.isEmpty || !cell.colorId) {
        st.onActiveToolChange?.('eraser');
        st.showQuickTip('当前为空豆格，已切换为橡皮');
      } else {
        const picked = st.colorMap.get(cell.colorId);
        st.onSelectedColorIdChange?.(cell.colorId);
        st.onActiveToolChange?.('brush');
        st.showQuickTip(`已拾取色号 ${picked?.code ?? cell.colorId}，可立即涂色`);
      }
      return;
    }

    if (st.activeTool === 'fill') {
      if (!st.activeColorId) return;
      const next = st.globalReplace
        ? replaceColorGlobally(pat, row, col, st.activeColorId)
        : floodFillRegion(pat, row, col, { colorId: st.activeColorId });
      if (next !== pat) st.onPatternChange(next, true);
      return;
    }

    if (st.activeTool === 'eraser' && st.contiguousErase) {
      const next = floodEraseRegion(pat, row, col);
      if (next !== pat) st.onPatternChange(next, true);
    }
  }, []);

  // Tracks pre-stroke snapshot and raw cell path for Pixel-Perfect brush strokes
  const strokeSessionRef = useRef<{
    base: BeadPattern;
    path: Array<[number, number]>;
  } | null>(null);

  const beginStrokeAt = useCallback((row: number, col: number) => {
    const st = latestRef.current;
    const cur = st.pattern;
    if (!cur || !st.editable || !st.onPatternChange) return;

    if (st.activeTool === 'brush' && st.pixelPerfect) {
      strokeSessionRef.current = { base: cur, path: [[row, col]] };
      const next = paintCellsBatch(cur, [[row, col]], st.activeColorId);
      if (next !== cur) {
        latestRef.current.pattern = next;
        st.onPatternChange(next, false);
      }
      return;
    }

    strokeSessionRef.current = null;
    const next =
      st.activeTool === 'eraser'
        ? eraseCell(cur, row, col)
        : paintCell(cur, row, col, st.activeColorId);
    if (next !== cur) {
      latestRef.current.pattern = next;
      st.onPatternChange(next, false);
    }
  }, []);

  const applyStrokeSegment = useCallback((r0: number, c0: number, r1: number, c1: number) => {
    const st = latestRef.current;
    let cur = st.pattern;
    if (!cur || !st.editable || !st.onPatternChange) return;
    const coords = bresenhamCells(r0, c0, r1, c1);

    if (st.activeTool === 'brush' && st.pixelPerfect && strokeSessionRef.current) {
      const session = strokeSessionRef.current;
      for (const [r, c] of coords) {
        const last = session.path[session.path.length - 1];
        if (!last || last[0] !== r || last[1] !== c) {
          session.path.push([r, c]);
        }
      }
      const cleanPath = filterPixelPerfectPath(session.path);
      const next = paintCellsBatch(session.base, cleanPath, st.activeColorId);
      if (next !== cur) {
        latestRef.current.pattern = next;
        st.onPatternChange(next, false);
      }
      return;
    }

    for (const [r, c] of coords) {
      cur =
        st.activeTool === 'eraser'
          ? eraseCell(cur, r, c)
          : paintCell(cur, r, c, st.activeColorId);
    }
    if (cur !== st.pattern) {
      latestRef.current.pattern = cur;
      st.onPatternChange(cur, false);
    }
  }, []);

  const dragState = useRef<{
    mode: 'idle' | 'pan' | 'stroke';
    startX: number;
    startY: number;
    scrollX: number;
    scrollY: number;
    moved: boolean;
    lastRow: number;
    lastCol: number;
  }>({ mode: 'idle', startX: 0, startY: 0, scrollX: 0, scrollY: 0, moved: false, lastRow: -1, lastCol: -1 });

  const touchState = useRef<{
    mode: 'none' | 'pan' | 'pinch' | 'stroke' | 'tap-tool';
    startX: number;
    startY: number;
    scrollX: number;
    scrollY: number;
    distance: number;
    zoom: number;
    centerX: number;
    centerY: number;
    lastRow: number;
    lastCol: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    scrollX: 0,
    scrollY: 0,
    distance: 0,
    zoom: 1,
    centerX: 0,
    centerY: 0,
    lastRow: -1,
    lastCol: -1,
  });

  const listenerCleanup = useRef<(() => void) | null>(null);
  const wrapRefCb = useCallback(
    (el: HTMLDivElement | null) => {
      wrapElRef.current = el;
      if (listenerCleanup.current) {
        listenerCleanup.current();
        listenerCleanup.current = null;
      }
      if (!el) return;

      const isContinuousStrokeTool = () => {
        const st = latestRef.current;
        if (!st.editable || st.spaceHeld) return false;
        if (st.activeTool === 'brush') return true;
        if (st.activeTool === 'eraser' && !st.contiguousErase) return true;
        return false;
      };

      const isTapEditTool = () => {
        const st = latestRef.current;
        if (!st.editable || st.spaceHeld) return false;
        return (
          st.activeTool === 'eyedropper' ||
          st.activeTool === 'fill' ||
          (st.activeTool === 'eraser' && st.contiguousErase)
        );
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setZoom(z => {
          const step = e.deltaY < 0 ? 0.15 : -0.15;
          return Math.round(Math.max(0.1, Math.min(5, z + step)) * 100) / 100;
        });
      };

      const onMouseDown = (e: MouseEvent) => {
        // Middle mouse or Spacebar always pans immediately (preventDefault stops native text/image selection drag)
        if (e.button === 1 || (e.button === 0 && (!latestRef.current.editable || latestRef.current.activeTool === 'pan' || latestRef.current.spaceHeld))) {
          if (e.button === 1 || latestRef.current.spaceHeld) {
            e.preventDefault();
          }
          dragState.current = {
            mode: 'pan',
            startX: e.clientX,
            startY: e.clientY,
            scrollX: el.scrollLeft,
            scrollY: el.scrollTop,
            moved: false,
            lastRow: -1,
            lastCol: -1,
          };
          return;
        }

        if (e.button !== 0) return;

        // Hold Alt on desktop for instant temporary eyedropper without switching away from the active tool
        if (latestRef.current.editable && (e.altKey || latestRef.current.altHeld)) {
          const cell = clientToCell(e.clientX, e.clientY);
          if (cell) {
            e.preventDefault();
            const pat = latestRef.current.pattern;
            const target = pat?.cells[cell[0]]?.[cell[1]];
            if (target && !target.isEmpty && target.colorId) {
              const picked = latestRef.current.colorMap.get(target.colorId);
              latestRef.current.onSelectedColorIdChange?.(target.colorId);
              latestRef.current.showQuickTip(`已吸取色号 ${picked?.code ?? target.colorId}`);
            } else {
              latestRef.current.showQuickTip('当前为空豆格');
            }
          }
          return;
        }

        if (isContinuousStrokeTool()) {
          const cell = clientToCell(e.clientX, e.clientY);
          if (!cell) return;
          e.preventDefault();
          latestRef.current.onStrokeStart?.();
          dragState.current = {
            mode: 'stroke',
            startX: e.clientX,
            startY: e.clientY,
            scrollX: el.scrollLeft,
            scrollY: el.scrollTop,
            moved: true,
            lastRow: cell[0],
            lastCol: cell[1],
          };
          beginStrokeAt(cell[0], cell[1]);
          return;
        }

        if (isTapEditTool()) {
          const cell = clientToCell(e.clientX, e.clientY);
          if (cell) {
            e.preventDefault();
            applySingleTapTool(cell[0], cell[1]);
          }
        }
      };

      const onMouseMove = (e: MouseEvent) => {
        const cell = clientToCell(e.clientX, e.clientY);
        setHoverCell(prev => {
          if (!cell) return prev === null ? null : null;
          if (prev && prev[0] === cell[0] && prev[1] === cell[1]) return prev;
          return cell;
        });

        const ds = dragState.current;
        if (ds.mode === 'pan') {
          const dx = e.clientX - ds.startX;
          const dy = e.clientY - ds.startY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) ds.moved = true;
          el.scrollLeft = ds.scrollX - dx;
          el.scrollTop = ds.scrollY - dy;
          return;
        }

        if (ds.mode === 'stroke' && cell) {
          if (cell[0] !== ds.lastRow || cell[1] !== ds.lastCol) {
            applyStrokeSegment(ds.lastRow, ds.lastCol, cell[0], cell[1]);
            ds.lastRow = cell[0];
            ds.lastCol = cell[1];
          }
        }
      };

      const onMouseUp = () => {
        if (dragState.current.mode === 'stroke') {
          strokeSessionRef.current = null;
          latestRef.current.onStrokeEnd?.();
        }
        dragState.current.mode = 'idle';
      };

      const distanceBetween = (a: Touch, b: Touch) =>
        Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const midpoint = (a: Touch, b: Touch) => ({
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
      });

      const onTouchStart = (e: TouchEvent) => {
        if (e.touches.length >= 2) {
          e.preventDefault();
          if (touchState.current.mode === 'stroke') {
            strokeSessionRef.current = null;
            latestRef.current.onStrokeEnd?.();
          }
          const center = midpoint(e.touches[0], e.touches[1]);
          touchState.current = {
            mode: 'pinch',
            startX: center.x,
            startY: center.y,
            scrollX: el.scrollLeft,
            scrollY: el.scrollTop,
            distance: distanceBetween(e.touches[0], e.touches[1]),
            zoom: latestRef.current.zoom,
            centerX: center.x,
            centerY: center.y,
            lastRow: -1,
            lastCol: -1,
          };
          return;
        }

        if (e.touches.length === 1) {
          const touch = e.touches[0];
          if (isContinuousStrokeTool()) {
            const cell = clientToCell(touch.clientX, touch.clientY);
            if (!cell) return;
            e.preventDefault();
            latestRef.current.onStrokeStart?.();
            touchState.current = {
              mode: 'stroke',
              startX: touch.clientX,
              startY: touch.clientY,
              scrollX: el.scrollLeft,
              scrollY: el.scrollTop,
              distance: 0,
              zoom: latestRef.current.zoom,
              centerX: touch.clientX,
              centerY: touch.clientY,
              lastRow: cell[0],
              lastCol: cell[1],
            };
            beginStrokeAt(cell[0], cell[1]);
            return;
          }

          if (isTapEditTool()) {
            const cell = clientToCell(touch.clientX, touch.clientY);
            touchState.current = {
              mode: 'tap-tool',
              startX: touch.clientX,
              startY: touch.clientY,
              scrollX: el.scrollLeft,
              scrollY: el.scrollTop,
              distance: 0,
              zoom: latestRef.current.zoom,
              centerX: touch.clientX,
              centerY: touch.clientY,
              lastRow: cell ? cell[0] : -1,
              lastCol: cell ? cell[1] : -1,
            };
            return;
          }

          touchState.current = {
            mode: 'pan',
            startX: touch.clientX,
            startY: touch.clientY,
            scrollX: el.scrollLeft,
            scrollY: el.scrollTop,
            distance: 0,
            zoom: latestRef.current.zoom,
            centerX: touch.clientX,
            centerY: touch.clientY,
            lastRow: -1,
            lastCol: -1,
          };
        }
      };

      const onTouchMove = (e: TouchEvent) => {
        const ts = touchState.current;
        if (ts.mode === 'none') return;
        e.preventDefault();
        e.stopPropagation();

        if (ts.mode === 'stroke' && e.touches.length === 1) {
          const touch = e.touches[0];
          const cell = clientToCell(touch.clientX, touch.clientY);
          if (cell && (cell[0] !== ts.lastRow || cell[1] !== ts.lastCol)) {
            applyStrokeSegment(ts.lastRow, ts.lastCol, cell[0], cell[1]);
            ts.lastRow = cell[0];
            ts.lastCol = cell[1];
          }
          return;
        }

        if (ts.mode === 'pan' && e.touches.length === 1) {
          const touch = e.touches[0];
          const dx = touch.clientX - ts.startX;
          const dy = touch.clientY - ts.startY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragState.current.moved = true;
          el.scrollLeft = ts.scrollX - dx;
          el.scrollTop = ts.scrollY - dy;
          return;
        }

        if (e.touches.length >= 2 && ts.distance > 0) {
          const nextDistance = distanceBetween(e.touches[0], e.touches[1]);
          const nextZoom = Math.round(
            Math.max(0.1, Math.min(5, ts.zoom * (nextDistance / ts.distance))) * 100
          ) / 100;
          const rect = el.getBoundingClientRect();
          const focusX = ts.centerX - rect.left + ts.scrollX;
          const focusY = ts.centerY - rect.top + ts.scrollY;
          const ratio = nextZoom / ts.zoom;
          setZoom(nextZoom);
          requestAnimationFrame(() => {
            el.scrollLeft = focusX * ratio - (ts.centerX - rect.left);
            el.scrollTop = focusY * ratio - (ts.centerY - rect.top);
          });
        }
      };

      const onTouchEnd = (e: TouchEvent) => {
        const ts = touchState.current;
        if (ts.mode === 'stroke' && e.touches.length === 0) {
          strokeSessionRef.current = null;
          latestRef.current.onStrokeEnd?.();
          touchState.current.mode = 'none';
          return;
        }
        if (ts.mode === 'tap-tool' && e.touches.length === 0) {
          if (ts.lastRow >= 0 && ts.lastCol >= 0) {
            applySingleTapTool(ts.lastRow, ts.lastCol);
          }
          touchState.current.mode = 'none';
          return;
        }
        if (e.touches.length === 0) {
          touchState.current.mode = 'none';
        }
      };

      const onMouseLeave = () => setHoverCell(null);

      el.addEventListener('wheel', onWheel, { passive: false });
      el.addEventListener('mousedown', onMouseDown);
      el.addEventListener('mouseleave', onMouseLeave);
      el.addEventListener('touchstart', onTouchStart, { passive: false });
      el.addEventListener('touchmove', onTouchMove, { passive: false });
      el.addEventListener('touchend', onTouchEnd);
      el.addEventListener('touchcancel', onTouchEnd);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);

      listenerCleanup.current = () => {
        el.removeEventListener('wheel', onWheel);
        el.removeEventListener('mousedown', onMouseDown);
        el.removeEventListener('mouseleave', onMouseLeave);
        el.removeEventListener('touchstart', onTouchStart);
        el.removeEventListener('touchmove', onTouchMove);
        el.removeEventListener('touchend', onTouchEnd);
        el.removeEventListener('touchcancel', onTouchEnd);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };
    },
    [clientToCell, applySingleTapTool, beginStrokeAt, applyStrokeSegment]
  );

  // Render coordinate rulers + bead pattern + checkerboard empty cells + 5/10 grid lines + optional hover reticle
  useEffect(() => {
    if (!pattern || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const { width, height } = pattern.metadata;
    const rulerSize = computeRulerSize(CELL_SIZE, Math.max(width, height));
    const gridMetrics = getGridLineMetrics(CELL_SIZE);
    const totalW = width * CELL_SIZE + rulerSize * 2;
    const totalH = height * CELL_SIZE + rulerSize * 2;
    canvas.width = totalW;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d')!;
    const hasHighlightFilter = Boolean(effectiveHighlightIds && effectiveHighlightIds.size > 0);
    const half = CELL_SIZE / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, totalW, totalH);

    // Four-sided coordinate rulers (always on; highlights hovered row/col on desktop)
    drawCoordinateRulers(ctx, {
      ox: rulerSize,
      oy: rulerSize,
      width,
      height,
      cellSize: CELL_SIZE,
      rulerSize,
      highlightCell: hoverCell,
    });

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cell = pattern.cells[y][x];
        const px = rulerSize + x * CELL_SIZE;
        const py = rulerSize + y * CELL_SIZE;

        if (cell.isEmpty) {
          // Crisp 2x2 light checkerboard for empty bead slots
          ctx.fillStyle = '#F3F4F6';
          ctx.fillRect(px, py, CELL_SIZE, CELL_SIZE);
          ctx.fillStyle = '#E5E7EB';
          ctx.fillRect(px + half, py, half, half);
          ctx.fillRect(px, py + half, half, half);
          if (hasHighlightFilter) {
            ctx.fillStyle = 'rgba(10, 14, 22, 0.35)';
            ctx.fillRect(px, py, CELL_SIZE, CELL_SIZE);
          }
          if (showGrid) {
            ctx.strokeStyle = 'rgba(15,23,42,0.09)';
            ctx.lineWidth = gridMetrics.cellLineWidth;
            ctx.strokeRect(px, py, CELL_SIZE, CELL_SIZE);
          }
          continue;
        }

        const color = colorMap.get(cell.colorId);
        const isHighlighted = !hasHighlightFilter || effectiveHighlightIds!.has(cell.colorId);
        ctx.fillStyle = color?.hex ?? '#E5E7EB';
        ctx.fillRect(px, py, CELL_SIZE, CELL_SIZE);
        if (!isHighlighted) {
          ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
          ctx.fillRect(px, py, CELL_SIZE, CELL_SIZE);
        }
        if (showGrid) {
          ctx.strokeStyle = 'rgba(15,23,42,0.18)';
          ctx.lineWidth = gridMetrics.cellLineWidth;
          ctx.strokeRect(px, py, CELL_SIZE, CELL_SIZE);
        }
        if (showCodes && color) {
          const luma = 0.2126 * color.rgb[0] + 0.7152 * color.rgb[1] + 0.0722 * color.rgb[2];
          ctx.fillStyle = isHighlighted
            ? luma < 145
              ? '#fff'
              : '#111827'
            : luma < 145
              ? 'rgba(255,255,255,0.5)'
              : 'rgba(10,15,24,0.62)';
          ctx.font = '10px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(color.code, px + half, py + half);
        }
      }
    }

    // Tiered 5-cell & 10-cell divider lines matching exported PNG
    if (showGrid) {
      drawMajorSubGridLines(ctx, {
        ox: rulerSize,
        oy: rulerSize,
        width,
        height,
        cellSize: CELL_SIZE,
      });
    } else {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rulerSize, rulerSize, width * CELL_SIZE, height * CELL_SIZE);
    }

    // Draw crisp hover crosshair reticle when an edit tool is active on desktop
    if (editable && activeTool !== 'pan' && !spaceHeld && hoverCell) {
      const [hr, hc] = hoverCell;
      if (hr >= 0 && hr < height && hc >= 0 && hc < width) {
        const px = rulerSize + hc * CELL_SIZE;
        const py = rulerSize + hr * CELL_SIZE;
        ctx.strokeStyle = '#EC4899';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 1, py + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      }
    }
  }, [pattern, colorMap, showGrid, showCodes, effectiveHighlightIds, editable, activeTool, spaceHeld, hoverCell]);

  const handleLegacyClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragState.current.moved) {
      dragState.current.moved = false;
      return;
    }
    if (!pattern || !onCellClick || (editable && activeTool !== 'pan')) return;
    const cell = clientToCell(e.clientX, e.clientY);
    if (cell) onCellClick(cell[0], cell[1], e.shiftKey);
  };

  const toggleReplacePanel = () => {
    setReplaceOpen(prev => {
      const next = !prev;
      if (next) {
        setPickerOpen(false);
      }
      return next;
    });
  };

  const handleApplyBatchReplace = () => {
    if (!pattern || !onPatternChange || !replaceFromColor) return;
    if (!replaceToEmpty && !effectiveReplaceToColor) return;
    const replacement = replaceToEmpty
      ? { colorId: '', isEmpty: true }
      : { colorId: effectiveReplaceToColor!.id };
    const { pattern: next, replacedCount } = replaceColorById(pattern, replaceFromColor.id, replacement);
    if (replacedCount === 0 || next === pattern) return;
    onPatternChange(next, true);
    showQuickTip(
      replaceToEmpty
        ? `已将 ${replacedCount} 颗 ${replaceFromColor.code} 批量清空为空豆`
        : `已将 ${replacedCount} 颗 ${replaceFromColor.code} 批量替换为 ${effectiveReplaceToColor!.code}`,
    );
  };

  const selectTool = (tool: EditorTool) => {
    onActiveToolChange?.(tool);
    setReplaceOpen(false);
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    if (isDesktop && (tool === 'brush' || tool === 'fill')) {
      setPickerOpen(true);
    } else if (!isDesktop && tool !== 'brush' && tool !== 'fill') {
      setPickerOpen(false);
    }
  };

  const handlePickSwatch = (colorId: string) => {
    onSelectedColorIdChange?.(colorId);
    if (activeTool === 'pan' || activeTool === 'eraser' || activeTool === 'eyedropper') {
      onActiveToolChange?.('brush');
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setPickerOpen(false);
    }
  };

  if (!pattern) {
    return (
      <div className="flex min-h-[260px] sm:min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 text-center">
        <div className="text-4xl sm:text-5xl">🧩</div>
        <p className="mt-3 text-sm text-gray-500">图纸预览区域</p>
        <p className="mt-1 text-xs text-gray-400">请先上传图片并设置参数</p>
      </div>
    );
  }

  const btn =
    'inline-flex items-center justify-center gap-1 min-h-9 min-w-9 px-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors';

  const canvasCursor =
    !editable || activeTool === 'pan' || spaceHeld
      ? 'cursor-grab active:cursor-grabbing'
      : altHeld
        ? 'cursor-copy'
        : 'cursor-crosshair';

  const toolHint =
    activeTool === 'brush'
      ? pixelPerfect
        ? `像素完美画笔（${activeColor?.code ?? '未选色'}）：滑动斜线自动消除多余拐角豆，轻松补 1 格细描边 · 按住空格临时平移 · 按住 Alt 临时吸色`
        : `自由画笔（${activeColor?.code ?? '未选色'}）：点击或按住拖动涂改格子颜色 · 按住空格临时平移 · 按住 Alt 临时吸色`
      : activeTool === 'fill'
        ? globalReplace
          ? `整图替色：点击画布上任意颜色，将全图该色号一键替换为 ${activeColor?.code ?? ''} · 按住 Alt 临时吸色`
          : `区域填充：点击画布将相连同色区域（或相连空白区）填充为 ${activeColor?.code ?? ''} · 按住 Alt 临时吸色`
        : activeTool === 'eraser'
          ? contiguousErase
            ? '橡皮（区域连擦）：点击画布一键擦除整块相连的同色豆（适合清除轮廓内封闭纯色底）'
            : '橡皮（单格）：点击或按住拖动将多余豆子擦为空豆'
          : activeTool === 'eyedropper'
            ? '取色吸管：点击画布上任意格子拾取它的色号，拾取后自动切回画笔'
            : '';

  const editorTools = [
    { id: 'pan', label: '拖拽', keyHint: 'H', digitHint: '1', icon: Hand, title: '拖拽移动画布 (快捷键 H / 1，或按住空格临时平移)' },
    { id: 'brush', label: '画笔', keyHint: 'B', digitHint: '2', icon: Paintbrush, title: '点击或按住连续涂抹改色 (快捷键 B / 2)' },
    { id: 'fill', label: '填充', keyHint: 'G', digitHint: '3', icon: PaintBucket, title: '同色连通填充或整图批量替色 (快捷键 G / 3)' },
    { id: 'eraser', label: '橡皮', keyHint: 'E', digitHint: '4', icon: Eraser, title: '擦除为空豆，支持区域连擦 (快捷键 E / 4)' },
    { id: 'eyedropper', label: '取色', keyHint: 'I', digitHint: '5', icon: Pipette, title: '吸取画布上格子的颜色 (快捷键 I / 5，或按住 Alt 临时吸色)' },
  ] as const;

  const showMobileDock = editable && (isFullscreen || canvasInView || replaceOpen);

  const renderBatchReplaceContent = (compact: boolean) => {
    const fromCount = effectiveReplaceFromItem?.count ?? 0;
    const canApply = Boolean(replaceFromColor && fromCount > 0 && (replaceToEmpty || effectiveReplaceToColor));

    return (
      <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
        {/* Header bar: Source -> Target preview + Locate toggle + Execute button */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-gray-800">批量替换</span>
            {replaceFromColor ? (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-black/15 px-2 py-0.5 font-bold"
                style={{ backgroundColor: replaceFromColor.hex, color: contrastText(replaceFromColor.rgb) }}
              >
                {replaceFromColor.code}
                <span className="font-normal opacity-85">×{fromCount}</span>
              </span>
            ) : (
              <span className="text-gray-400">无可替换颜色</span>
            )}
            <ArrowRight className="h-3.5 w-3.5 text-gray-400" />
            {replaceToEmpty ? (
              <span className="inline-flex items-center rounded-md border border-dashed border-gray-400 bg-white px-2 py-0.5 font-semibold text-gray-600">
                空豆(透明)
              </span>
            ) : effectiveReplaceToColor ? (
              <span
                className="inline-flex items-center rounded-md border border-black/15 px-2 py-0.5 font-bold"
                style={{ backgroundColor: effectiveReplaceToColor.hex, color: contrastText(effectiveReplaceToColor.rgb) }}
              >
                {effectiveReplaceToColor.code}
              </span>
            ) : (
              <span className="text-gray-400">选目标色</span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {replaceFromColor && (
              <button
                type="button"
                onClick={() => setReplaceLocate(v => !v)}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition ${
                  replaceLocate
                    ? 'border-pink-400 bg-pink-50 text-pink-700'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-pink-300'
                }`}
                title="高亮画布上所有该原色的位置，方便确认再替换"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>定位原色</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleApplyBatchReplace}
              disabled={!canApply}
              className="inline-flex h-8 items-center justify-center rounded-lg bg-pink-500 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-pink-600 disabled:cursor-not-allowed disabled:opacity-45"
            >
              确认替换{fromCount > 0 ? ` (${fromCount}颗)` : ''}
            </button>
            <button
              type="button"
              onClick={() => setReplaceOpen(false)}
              aria-label="关闭批量替换"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:text-gray-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {sortedReplaceFromItems.length === 0 ? (
          <p className="py-3 text-center text-xs text-gray-400">当前图纸没有可替换的有色豆子</p>
        ) : (
          <div className="grid gap-2.5 lg:grid-cols-2">
            {/* Step 1: Pick source color from current pattern */}
            <div className="rounded-lg border border-gray-200 bg-white p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-gray-600">
                  1. 选择原色（当前 {sortedReplaceFromItems.length} 色）
                </span>
                <button
                  type="button"
                  onClick={() => setReplaceFromSort(s => (s === 'desc' ? 'asc' : 'desc'))}
                  className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-600 hover:border-pink-300"
                >
                  {replaceFromSort === 'desc' ? '按颗数多→少' : '杂色优先(少→多)'}
                </button>
              </div>
              <div className={`${compact ? 'max-h-24' : 'max-h-32'} overflow-y-auto pr-0.5`}>
                <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
                  {sortedReplaceFromItems.map(({ color, count }) => {
                    const active = replaceFromColor?.id === color.id;
                    return (
                      <button
                        key={color.id}
                        type="button"
                        onClick={() => setReplaceFromId(color.id)}
                        title={`原色 ${color.code}（${count} 颗）`}
                        style={{ backgroundColor: color.hex, color: contrastText(color.rgb) }}
                        className={`flex h-8 items-center justify-center gap-0.5 rounded-md border px-1 text-[11px] font-bold transition ${
                          active
                            ? 'border-pink-500 ring-2 ring-pink-400 ring-offset-1'
                            : 'border-black/15 hover:opacity-90'
                        }`}
                      >
                        <span>{color.code}</span>
                        <span className="text-[10px] font-normal opacity-80">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Step 2: Pick target color (nearest suggestions / used / full palette / empty) */}
            <div className="rounded-lg border border-gray-200 bg-white p-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="inline-flex rounded-md bg-gray-100 p-0.5 text-[11px] font-medium">
                  {(
                    [
                      { id: 'near', label: '推荐相近色' },
                      { id: 'used', label: '当前用色' },
                      { id: 'all', label: '全部色板' },
                    ] as const
                  ).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setReplaceTargetScope(tab.id)}
                      className={`rounded px-2 py-0.5 transition ${
                        replaceTargetScope === tab.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setReplaceToEmpty(v => !v)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                    replaceToEmpty
                      ? 'border-pink-500 bg-pink-50 text-pink-700'
                      : 'border-dashed border-gray-300 bg-white text-gray-600 hover:border-pink-300'
                  }`}
                >
                  替换为空豆
                </button>
              </div>

              {replaceTargetScope === 'all' && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <input
                    value={replaceTargetSearch}
                    onChange={e => setReplaceTargetSearch(e.target.value)}
                    placeholder="搜目标色号 (如 H07、E21)..."
                    className="h-7 w-full rounded-md border border-gray-200 bg-gray-50 pl-7 pr-2 text-xs outline-none focus:border-pink-400 focus:bg-white"
                  />
                </div>
              )}

              <div className={`${compact ? 'max-h-24' : 'max-h-32'} overflow-y-auto pr-0.5`}>
                {replaceTargetScope === 'near' ? (
                  <div className="space-y-1.5">
                    {nearestUsedTargets.length > 0 && (
                      <div>
                        <p className="mb-1 text-[10px] text-gray-400">当前图纸最相近色（适合合并杂色）</p>
                        <div className="grid grid-cols-6 gap-1">
                          {nearestUsedTargets.map(color => {
                            const selected = !replaceToEmpty && effectiveReplaceToColor?.id === color.id;
                            return (
                              <button
                                key={color.id}
                                type="button"
                                onClick={() => {
                                  setReplaceToEmpty(false);
                                  setReplaceToId(color.id);
                                }}
                                title={`${color.code} ${color.name}`}
                                style={{ backgroundColor: color.hex, color: contrastText(color.rgb) }}
                                className={`flex h-8 items-center justify-center rounded-md border text-[11px] font-bold transition ${
                                  selected
                                    ? 'border-pink-500 ring-2 ring-pink-400 ring-offset-1'
                                    : 'border-black/15 hover:opacity-90'
                                }`}
                              >
                                {color.code}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {nearestAllTargets.length > 0 && (
                      <div>
                        <p className="mb-1 text-[10px] text-gray-400">色板其他相近色</p>
                        <div className="grid grid-cols-6 gap-1">
                          {nearestAllTargets.map(color => {
                            const selected = !replaceToEmpty && effectiveReplaceToColor?.id === color.id;
                            return (
                              <button
                                key={color.id}
                                type="button"
                                onClick={() => {
                                  setReplaceToEmpty(false);
                                  setReplaceToId(color.id);
                                }}
                                title={`${color.code} ${color.name}`}
                                style={{ backgroundColor: color.hex, color: contrastText(color.rgb) }}
                                className={`flex h-8 items-center justify-center rounded-md border text-[11px] font-bold transition ${
                                  selected
                                    ? 'border-pink-500 ring-2 ring-pink-400 ring-offset-1'
                                    : 'border-black/15 hover:opacity-90'
                                }`}
                              >
                                {color.code}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : displayedReplaceTargets.length === 0 ? (
                  <p className="py-3 text-center text-xs text-gray-400">未找到匹配的目标色号</p>
                ) : (
                  <div className="grid grid-cols-5 gap-1 sm:grid-cols-6">
                    {displayedReplaceTargets.map(color => {
                      const selected = !replaceToEmpty && effectiveReplaceToColor?.id === color.id;
                      return (
                        <button
                          key={color.id}
                          type="button"
                          onClick={() => {
                            setReplaceToEmpty(false);
                            setReplaceToId(color.id);
                          }}
                          title={`${color.code} ${color.name}`}
                          style={{ backgroundColor: color.hex, color: contrastText(color.rgb) }}
                          className={`flex h-8 items-center justify-center rounded-md border text-[11px] font-bold transition ${
                            selected
                              ? 'border-pink-500 ring-2 ring-pink-400 ring-offset-1'
                              : 'border-black/15 hover:opacity-90'
                          }`}
                        >
                          {color.code}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPickerContent = (compact: boolean) => (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-gray-200/80 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setPickerScope('used')}
            className={`rounded-md px-2.5 py-1 transition ${
              pickerScope === 'used' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
            }`}
          >
            当前用色 ({usedColorItems.length})
          </button>
          <button
            type="button"
            onClick={() => setPickerScope('all')}
            className={`rounded-md px-2.5 py-1 transition ${
              pickerScope === 'all' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
            }`}
          >
            全部色板 ({availableColors.length})
          </button>
        </div>

        <div className="flex flex-1 sm:flex-initial items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setPickerSort(s => (s === 'code' ? 'hue' : 'code'))}
            className="shrink-0 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:border-pink-300"
          >
            {pickerSort === 'code' ? '色号排序' : '色相排序'}
          </button>
          <div className="relative flex-1 min-w-[100px] sm:w-44">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={pickerSearch}
              onChange={e => setPickerSearch(e.target.value)}
              placeholder="搜色号..."
              className="h-8 w-full rounded-lg border border-gray-200 bg-white pl-7 pr-2 text-xs outline-none focus:border-pink-400"
            />
          </div>
          {compact && (
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label="收起选色板"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:text-gray-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {pickerScope === 'all' && seriesTabs.length > 2 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-xs">
          {seriesTabs.map(ser => (
            <button
              key={ser}
              type="button"
              onClick={() => setPickerSeries(ser)}
              className={`shrink-0 rounded-md border px-2 py-0.5 transition ${
                pickerSeries === ser
                  ? 'border-pink-500 bg-pink-500 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-pink-300'
              }`}
            >
              {ser === 'ALL' ? '全部' : ser}
            </button>
          ))}
        </div>
      )}

      <div className={`${compact ? 'max-h-36' : 'max-h-40'} overflow-y-auto pr-0.5`}>
        {displayedPickerColors.length === 0 ? (
          <p className="py-4 text-center text-xs text-gray-400">未找到匹配的色号</p>
        ) : (
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12">
            {displayedPickerColors.map(color => {
              const isSelected = activeColor?.id === color.id;
              return (
                <button
                  key={color.id}
                  type="button"
                  onClick={() => handlePickSwatch(color.id)}
                  title={`${color.code} ${color.name}`}
                  style={{
                    backgroundColor: color.hex,
                    color: contrastText(color.rgb),
                  }}
                  className={`flex h-9 items-center justify-center rounded-lg border text-xs font-bold tracking-tight transition ${
                    isSelected
                      ? 'scale-[1.03] border-pink-500 ring-2 ring-pink-400 ring-offset-1'
                      : 'border-black/15 hover:scale-[1.02]'
                  }`}
                >
                  {color.code}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#f7f4ee] pt-[env(safe-area-inset-top)]'
          : 'space-y-2.5 sm:space-y-3 p-0.5 sm:p-2'
      }
    >
      {/* Top Bar: sticky on desktop (>=1024px); compact view controls on mobile (<1024px) */}
      <div
        className={
          isFullscreen
            ? 'shrink-0 border-b border-gray-200 bg-white/95 px-2.5 py-2 backdrop-blur-sm space-y-2'
            : 'lg:sticky lg:top-2 lg:z-20 lg:rounded-xl lg:border lg:border-gray-100 lg:bg-white/95 lg:p-2 lg:shadow-sm lg:backdrop-blur-sm space-y-2'
        }
      >
        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
          {isFullscreen && (
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className={`${btn} border border-gray-200 bg-white px-2 text-gray-800 hover:bg-gray-100`}
              title="退出全屏精修 (Esc)"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>退出</span>
            </button>
          )}

          {/* Desktop editing toolbar (on mobile <1024px, moved to thumb-friendly bottom dock) */}
          {editable && (
            <div className="hidden lg:flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-gray-100/90 p-1">
                {editorTools.map(item => {
                  const Icon = item.icon;
                  const active = activeTool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.title}
                      onClick={e => {
                        e.currentTarget.blur();
                        selectTool(item.id);
                      }}
                      className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs sm:text-sm font-medium transition ${
                        active
                          ? 'bg-pink-500 text-white shadow-sm'
                          : 'text-gray-700 hover:bg-white/80'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                      <kbd
                        className={`hidden xl:inline-block rounded px-1 text-[10px] font-mono leading-4 ${
                          active ? 'bg-white/20 text-white/95' : 'bg-gray-200/80 text-gray-500'
                        }`}
                      >
                        {item.keyHint}/{item.digitHint}
                      </kbd>
                    </button>
                  );
                })}
              </div>

              {activeColor && (
                <button
                  type="button"
                  onClick={() => {
                    setReplaceOpen(false);
                    setPickerOpen(o => !o);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs sm:text-sm font-medium shadow-sm transition ${
                    pickerOpen
                      ? 'border-pink-400 bg-pink-50 text-pink-800'
                      : 'border-gray-200 bg-white text-gray-800 hover:border-pink-300'
                  }`}
                  title="点击展开或收起选色板"
                >
                  <span
                    className="h-5 w-5 shrink-0 rounded-md border border-black/15 shadow-inner"
                    style={{ backgroundColor: activeColor.hex }}
                  />
                  <span className="font-semibold">{activeColor.code}</span>
                  <ChevronDown className={`h-3.5 w-3.5 text-gray-500 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
                </button>
              )}

              <button
                type="button"
                onClick={toggleReplacePanel}
                className={`inline-flex min-h-9 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs sm:text-sm font-medium shadow-sm transition ${
                  replaceOpen
                    ? 'border-pink-400 bg-pink-50 text-pink-700'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-pink-300'
                }`}
                title="把图纸中某种颜色一键批量替换为另一种颜色或空豆"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                <span>批量替换</span>
              </button>

              {activeTool === 'brush' && (
                <button
                  type="button"
                  onClick={e => {
                    e.currentTarget.blur();
                    setPixelPerfect(v => !v);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                    pixelPerfect
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300'
                  }`}
                  title="开启后滑动斜线会自动消除多余的 L 形拐角豆，画出干爽的 1 格细线"
                >
                  <span>像素完美：{pixelPerfect ? '开' : '关'}</span>
                </button>
              )}

              {activeTool === 'eraser' && (
                <button
                  type="button"
                  onClick={e => {
                    e.currentTarget.blur();
                    setContiguousErase(v => !v);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                    contiguousErase
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300'
                  }`}
                  title="开启后点击一下即可把相连的整片同色区域擦为空豆"
                >
                  <span>区域连擦：{contiguousErase ? '开' : '关'}</span>
                </button>
              )}

              {activeTool === 'fill' && (
                <button
                  type="button"
                  onClick={e => {
                    e.currentTarget.blur();
                    setGlobalReplace(v => !v);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                    globalReplace
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300'
                  }`}
                  title="开启后点击某格会将整张图里相同的颜色全部替换掉"
                >
                  <span>整图替色：{globalReplace ? '开' : '关'}</span>
                </button>
              )}

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="撤销上一步 (Ctrl+Z)"
                  aria-label="撤销"
                  className={`${btn} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>撤销</span>
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title="重做 (Ctrl+Y)"
                  aria-label="重做"
                  className={`${btn} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  <span>重做</span>
                </button>
                {canResetEdits && (
                  <button
                    type="button"
                    onClick={onResetEdits}
                    title="还原为刚生成的初始图纸"
                    className={`${btn} border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>还原</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Mobile quick batch-replace & reset pills */}
          {editable && (
            <button
              type="button"
              onClick={toggleReplacePanel}
              title="把图纸中某种颜色一键批量替换为另一种颜色"
              className={`${btn} lg:hidden border px-2 ${
                replaceOpen
                  ? 'border-pink-400 bg-pink-50 text-pink-700'
                  : 'border-gray-200 bg-white text-gray-700 hover:border-pink-300'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>批量替换</span>
            </button>
          )}

          {editable && canResetEdits && (
            <button
              type="button"
              onClick={onResetEdits}
              title="还原为刚生成的初始图纸"
              className={`${btn} lg:hidden border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>还原</span>
            </button>
          )}

          {/* View & Zoom controls (always accessible at top) */}
          <div className="ml-auto flex flex-wrap items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(0.1, +(z - 0.25).toFixed(2)))}
              className={`${btn} bg-gray-100 hover:bg-gray-200`}
              aria-label="缩小"
            >
              −
            </button>
            <span className="min-w-[2.5rem] text-center font-mono text-xs sm:text-sm text-gray-600">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(5, +(z + 0.25).toFixed(2)))}
              className={`${btn} bg-gray-100 hover:bg-gray-200`}
              aria-label="放大"
            >
              +
            </button>
            <button
              type="button"
              onClick={fitToContainer}
              className={`${btn} bg-gray-100 text-gray-700 hover:bg-gray-200`}
            >
              适应
            </button>
            <button
              type="button"
              onClick={() => setShowGrid(g => !g)}
              className={`${btn} ${showGrid ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-600'}`}
              title="显示/隐藏网格线"
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              <span>网格</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCodes(c => !c)}
              className={`${btn} ${showCodes ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-600'}`}
              title="显示/隐藏格子内的色号文字"
            >
              <Type className="h-3.5 w-3.5" />
              <span>色号</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMiniPreview(v => !v)}
              className={`${btn} ${showMiniPreview ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              title="打开/关闭实时整体预览小窗（放大精修时随时看整体效果）"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
              <span>小窗</span>
            </button>
            {!isFullscreen && (
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className={`${btn} border border-pink-200 bg-pink-50/80 text-pink-700 hover:bg-pink-100`}
                title="全屏查看与精修图纸"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>全屏</span>
              </button>
            )}
          </div>
        </div>

        {/* Desktop contextual guidance / quick toast banner */}
        {editable && (toastTip || toolHint) && (
          <div className="hidden lg:flex items-center justify-between gap-2 rounded-lg border border-pink-100 bg-pink-50/70 px-3 py-1.5 text-xs text-pink-800">
            <span>{toastTip || toolHint}</span>
          </div>
        )}

        {/* Desktop collapsible color picker drawer (kept inside sticky header) */}
        {editable && pickerOpen && (
          <div className="hidden lg:block rounded-xl border border-gray-200 bg-gray-50/95 p-3 shadow-inner">
            {renderPickerContent(false)}
          </div>
        )}

        {/* Desktop collapsible batch color replace panel (kept inside sticky header) */}
        {editable && replaceOpen && (
          <div
            data-testid="desktop-replace-panel"
            className="hidden lg:block rounded-xl border border-pink-200 bg-pink-50/35 p-3 shadow-inner"
          >
            {renderBatchReplaceContent(false)}
          </div>
        )}
      </div>

      {/* Scrollable & Zoomable Bead Canvas */}
      <div
        ref={canvasBoxRef}
        className={isFullscreen ? 'relative flex-1 min-h-0 p-2 flex flex-col' : 'relative'}
        onPointerDownCapture={e => {
          if (
            pickerOpen &&
            typeof window !== 'undefined' &&
            window.innerWidth < 1024 &&
            !(e.target as HTMLElement).closest('[data-testid="floating-mini-preview"]')
          ) {
            setPickerOpen(false);
          }
        }}
      >
        {showMiniPreview && (
          <FloatingMiniPreview
            pattern={pattern}
            colorMap={colorMap}
            containerRef={canvasBoxRef}
            onClose={() => setShowMiniPreview(false)}
          />
        )}
        <div
          ref={wrapRefCb}
          className={`overflow-auto rounded-xl sm:rounded-2xl border border-pink-200 bg-white select-none shadow-inner ${canvasCursor} ${
            isFullscreen ? 'flex-1 min-h-0' : ''
          }`}
          style={isFullscreen ? { touchAction: 'none' } : { maxHeight: '65vh', touchAction: 'none' }}
        >
          <div
            className="mx-auto"
            style={{
              width: (pattern.metadata.width * CELL_SIZE + previewRulerSize * 2) * zoom,
              height: (pattern.metadata.height * CELL_SIZE + previewRulerSize * 2) * zoom,
            }}
          >
            <canvas
              ref={canvasRef}
              onClick={handleLegacyClick}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
            />
          </div>
        </div>
      </div>

      {!isFullscreen && (
        <p className={`text-center sm:text-right text-[11px] sm:text-xs text-gray-400 ${editable ? 'pb-16 lg:pb-0' : ''}`}>
          {pattern.metadata.width}×{pattern.metadata.height} 颗 · 双指/滚轮缩放 ·{' '}
          {editable && activeTool !== 'pan' ? '当前为编辑模式（切回「拖拽」可单指滑动平移）' : '拖拽移动画布'}
          {editable && (
            <span className="hidden lg:inline"> · 快捷键：H/1 拖拽 · B/2 画笔 · G/3 填充 · E/4 橡皮 · I/5 取色 · 空格平移 · Alt 吸色</span>
          )}
        </p>
      )}

      {/* Mobile (<1024px) Bottom Floating Tool Dock & Upward Color Picker Sheet */}
      {showMobileDock && (
        <div
          data-testid="mobile-editor-dock"
          className={
            isFullscreen
              ? 'lg:hidden shrink-0 border-t border-gray-200 bg-white/95 backdrop-blur-md pb-[max(0.5rem,env(safe-area-inset-bottom))]'
              : 'lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-gray-200/90 bg-white/95 shadow-[0_-6px_24px_rgba(15,23,42,0.10)] backdrop-blur-md pb-[max(0.5rem,env(safe-area-inset-bottom))]'
          }
        >
          {/* Upward-expanding compact color picker sheet */}
          {pickerOpen && (
            <div
              data-testid="mobile-color-sheet"
              className="border-b border-gray-200 bg-gray-50/98 px-2.5 py-2.5 shadow-inner"
            >
              {renderPickerContent(true)}
            </div>
          )}

          {/* Upward-expanding batch color replace sheet */}
          {replaceOpen && (
            <div
              data-testid="mobile-replace-sheet"
              className="border-b border-pink-200 bg-pink-50/95 px-2.5 py-2.5 shadow-inner"
            >
              {renderBatchReplaceContent(true)}
            </div>
          )}

          {/* Contextual sub-mode pill or toast tip right above the thumb dock */}
          {(toastTip || activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'fill') && (
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-pink-50/70 px-3 py-1 text-[11px] text-pink-800">
              <span className="truncate">
                {toastTip ||
                  (activeTool === 'brush'
                    ? pixelPerfect
                      ? '像素完美画笔：斜线自动消拐角，轻松补 1 格内边'
                      : '自由画笔：单格点击或按住自由涂抹'
                    : activeTool === 'eraser'
                      ? contiguousErase
                        ? '橡皮：点击整片同色连擦'
                        : '橡皮：单格或滑动擦除'
                      : globalReplace
                        ? `填充：点击整图替换为 ${activeColor?.code ?? ''}`
                        : `填充：点击相连区域填为 ${activeColor?.code ?? ''}`)}
              </span>
              {activeTool === 'brush' && (
                <button
                  type="button"
                  onClick={() => setPixelPerfect(v => !v)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    pixelPerfect
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-pink-200 bg-white text-gray-700'
                  }`}
                >
                  像素完美：{pixelPerfect ? '开' : '关'}
                </button>
              )}
              {activeTool === 'eraser' && (
                <button
                  type="button"
                  onClick={() => setContiguousErase(v => !v)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    contiguousErase
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-pink-200 bg-white text-gray-700'
                  }`}
                >
                  区域连擦：{contiguousErase ? '开' : '关'}
                </button>
              )}
              {activeTool === 'fill' && (
                <button
                  type="button"
                  onClick={() => setGlobalReplace(v => !v)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    globalReplace
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-pink-200 bg-white text-gray-700'
                  }`}
                >
                  整图替色：{globalReplace ? '开' : '关'}
                </button>
              )}
            </div>
          )}

          {/* Thumb-zone single-row dock: 5 tools + active color pill + undo/redo */}
          <div className="mx-auto flex max-w-xl items-center justify-between gap-1 px-2 pt-1.5">
            <div className="flex items-center gap-0.5 rounded-xl bg-gray-100 p-0.5">
              {editorTools.map(item => {
                const Icon = item.icon;
                const active = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    onClick={() => selectTool(item.id)}
                    className={`flex flex-col items-center justify-center rounded-lg px-2 py-1 min-w-[40px] transition ${
                      active
                        ? 'bg-pink-500 text-white shadow-sm'
                        : 'text-gray-700 active:bg-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="mt-0.5 text-[10px] leading-none font-medium">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active color swatch pill -> expands sheet upward */}
            {activeColor && (
              <button
                type="button"
                aria-label="展开或收起选色板"
                onClick={() => {
                  setReplaceOpen(false);
                  setPickerOpen(o => !o);
                }}
                className={`inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border px-2 text-xs font-semibold shadow-sm transition ${
                  pickerOpen
                    ? 'border-pink-400 bg-pink-50 text-pink-800'
                    : 'border-gray-200 bg-white text-gray-800'
                }`}
              >
                <span
                  className="h-5 w-5 shrink-0 rounded-md border border-black/15"
                  style={{ backgroundColor: activeColor.hex }}
                />
                <span>{activeColor.code}</span>
                <ChevronUp className={`h-3.5 w-3.5 text-gray-500 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
              </button>
            )}

            {/* Undo & Redo */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                aria-label="撤销"
                className="inline-flex h-10 w-9 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 active:bg-gray-100 disabled:opacity-35"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                aria-label="重做"
                className="inline-flex h-10 w-9 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 active:bg-gray-100 disabled:opacity-35"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
