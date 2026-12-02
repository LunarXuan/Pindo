import type { CompiledBeadColor } from '@/lib/types/bead';
import { oklabDist, rgbToOklab, type OklabColor } from './color-matcher';

export function buildUsageMap(matched: CompiledBeadColor[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const color of matched) {
    usage.set(color.id, (usage.get(color.id) ?? 0) + 1);
  }
  return usage;
}

export function selectKeyColorIds(palette: CompiledBeadColor[], usage: Map<string, number>): Set<string> {
  const used = palette.filter(color => (usage.get(color.id) ?? 0) > 0);
  if (used.length === 0) return new Set<string>();

  const keys = new Set<string>();

  // Keep the darkest and lightest colors actually used in the image (protects real outlines & highlights
  // without injecting unused pure black/white that could displace dark brown/cream outlines)
  const byLuma = [...used].sort((a, b) => luminance(a) - luminance(b));
  keys.add(byLuma[0].id);
  keys.add(byLuma[byLuma.length - 1].id);

  // Protect the most salient high-chroma color actually used in the pattern
  const minUsage = used.some(color => (usage.get(color.id) ?? 0) >= 2) ? 2 : 1;
  const stable = used.filter(color => (usage.get(color.id) ?? 0) >= minUsage);
  const pool = stable.length > 0 ? stable : used;

  let bestSatColor: CompiledBeadColor | null = null;
  let bestSatScore = -1;
  for (const color of pool) {
    const chroma = oklabChroma(rgbToOklab(color.rgb[0], color.rgb[1], color.rgb[2]));
    const count = usage.get(color.id) ?? 0;
    // Favor strong perceptual chroma with gentle support from pixel count
    const score = chroma * 100 + Math.log2(count + 1);
    if (score > bestSatScore) {
      bestSatScore = score;
      bestSatColor = color;
    }
  }
  if (bestSatColor && oklabChroma(rgbToOklab(bestSatColor.rgb[0], bestSatColor.rgb[1], bestSatColor.rgb[2])) >= 0.08) {
    keys.add(bestSatColor.id);
  }

  return keys;
}

/**
 * Limits the active palette to `maxColors` via greedy minimum total perceptual error merging
 * in Oklab space: cost(i -> j) = weight_i * deltaE_Oklab(i, j) * salience(i).
 *
 * Compared to pure frequency truncation, this merges redundant near-duplicate background shades
 * first while preserving rare, visually salient accent colors.
 */
export function limitPaletteWithKeyColors(
  palette: CompiledBeadColor[],
  usage: Map<string, number>,
  maxColors: number
): { limitedPalette: CompiledBeadColor[]; protectedIds: Set<string> } {
  if (maxColors <= 0 || maxColors >= palette.length) {
    return { limitedPalette: palette, protectedIds: new Set<string>() };
  }

  const used = palette.filter(color => (usage.get(color.id) ?? 0) > 0);
  const protectedIds = selectKeyColorIds(palette, usage);

  if (used.length <= maxColors) {
    const usedIds = new Set(used.map(color => color.id));
    const finalProtected = new Set([...protectedIds].filter(id => usedIds.has(id)));
    return {
      limitedPalette: palette.filter(color => usedIds.has(color.id)),
      protectedIds: finalProtected,
    };
  }

  const colorById = new Map<string, CompiledBeadColor>();
  const okById = new Map<string, OklabColor>();
  const chromaById = new Map<string, number>();

  for (const color of palette) {
    colorById.set(color.id, color);
  }

  // Active set starts with all used colors plus protected key colors
  const activeIds = new Set<string>(used.map(c => c.id));
  for (const id of protectedIds) {
    if (colorById.has(id)) activeIds.add(id);
  }

  const weights = new Map<string, number>();
  for (const id of activeIds) {
    const c = colorById.get(id)!;
    const ok = rgbToOklab(c.rgb[0], c.rgb[1], c.rgb[2]);
    okById.set(id, ok);
    chromaById.set(id, oklabChroma(ok));
    weights.set(id, usage.get(id) ?? 0);
  }

  while (activeIds.size > maxColors) {
    const ids = [...activeIds];
    let bestRemoveId: string | null = null;
    let bestTargetId: string | null = null;
    let bestCost = Infinity;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (protectedIds.has(id)) continue;

      const okI = okById.get(id)!;
      const wI = weights.get(id) ?? 0;
      const chromaI = chromaById.get(id) ?? 0;

      // Find nearest surviving neighbor in Oklab
      let nearestId: string | null = null;
      let nearestDist = Infinity;
      for (let j = 0; j < ids.length; j++) {
        if (i === j) continue;
        const otherId = ids[j];
        const dist = oklabDist(okI, okById.get(otherId)!);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestId = otherId;
        }
      }

      if (!nearestId) continue;

      // Perceptual merge cost: pixels * Oklab shift * gentle vivid-accent salience weight
      const salience = 1 + 1.8 * chromaI;
      const cost = Math.max(1, wI) * nearestDist * salience;
      if (cost < bestCost) {
        bestCost = cost;
        bestRemoveId = id;
        bestTargetId = nearestId;
      }
    }

    if (!bestRemoveId || !bestTargetId) {
      // Edge case: maxColors < protectedIds.size; keep highest-weight protected colors
      const trimmed = ids
        .sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0))
        .slice(0, maxColors);
      activeIds.clear();
      for (const id of trimmed) activeIds.add(id);
      break;
    }

    activeIds.delete(bestRemoveId);
    weights.set(bestTargetId, (weights.get(bestTargetId) ?? 0) + (weights.get(bestRemoveId) ?? 0));
  }

  const finalProtected = new Set([...protectedIds].filter(id => activeIds.has(id)));
  return {
    limitedPalette: palette.filter(color => activeIds.has(color.id)),
    protectedIds: finalProtected,
  };
}

function luminance(color: CompiledBeadColor): number {
  return 0.2126 * color.rgb[0] + 0.7152 * color.rgb[1] + 0.0722 * color.rgb[2];
}

function oklabChroma(ok: OklabColor): number {
  return Math.sqrt(ok.a * ok.a + ok.b * ok.b);
}
