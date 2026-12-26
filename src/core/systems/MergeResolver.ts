import { mixPrimaryColors } from '../data/weapons';
import type { CoreColor, CoreTier, PrimaryColor } from '../types';

export interface SegmentSeed { color: CoreColor; tier: CoreTier; }
export interface MergeStep extends SegmentSeed { index: number; count: 2 | 3; sources?: [PrimaryColor, PrimaryColor]; }

function isPrimary(c: CoreColor): c is PrimaryColor {
  return c === 'red' || c === 'yellow' || c === 'blue';
}

export function findNextMerge(items: readonly SegmentSeed[], colorMixUnlocked = true): MergeStep | null {
  for (let i = 0; i + 2 < items.length; i += 1) {
    const a = items[i]; const b = items[i + 1]; const c = items[i + 2];
    if (a.color === b.color && b.color === c.color && a.tier === b.tier && b.tier === c.tier && a.tier < 3) {
      return { index: i, count: 3, color: a.color, tier: a.tier === 1 ? 2 : 3 };
    }
  }
  if (!colorMixUnlocked) return null;
  for (let i = 0; i + 1 < items.length; i += 1) {
    const a = items[i]; const b = items[i + 1];
    if (!isPrimary(a.color) || !isPrimary(b.color) || a.tier !== b.tier) continue;
    const mixed = mixPrimaryColors(a.color, b.color);
    if (mixed) return { index: i, count: 2, color: mixed, tier: a.tier, sources: [a.color, b.color] };
  }
  return null;
}

export function hasAutoMergeConflict(items: readonly SegmentSeed[], colorMixUnlocked = true): boolean {
  return findNextMerge(items, colorMixUnlocked) !== null;
}

/** Only copy the chain if a merge actually changes it. Seeds are never mutated. */
export function simulateMerges(items: readonly SegmentSeed[], colorMixUnlocked = true) {
  const steps: MergeStep[] = [];
  let chain: SegmentSeed[] | undefined;
  for (let step = findNextMerge(items, colorMixUnlocked); step; step = findNextMerge(chain, colorMixUnlocked)) {
    chain ??= items.slice();
    chain.splice(step.index, step.count, step);
    steps.push(step);
  }
  return { segments: chain ?? items, steps };
}
