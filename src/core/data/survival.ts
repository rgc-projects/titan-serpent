import type { CoreTier } from '../types';

const MASS = [0, 1, 2, 4] as const;
type StructuralNode = { tier: CoreTier };

export function computeHeadBaseHp(segments: readonly StructuralNode[], detached?: StructuralNode): number {
  let mass = detached ? MASS[detached.tier] : 0;
  for (const segment of segments) mass += MASS[segment.tier];
  return Math.round(180 + 360 * (1 - Math.exp(-mass / 36)));
}

export function gutsMultiplier(hpRatio: number): number {
  return hpRatio > 0.50 ? 1 : hpRatio >= 0.25 ? 0.80 : 0.62;
}

export const BURST_PROTECTION = {
  threshold: 0.85, window: 1.35, floor: 0.15, grace: 0.35, cooldown: 18,
} as const;

/** Snap accumulated floating point residue at exact fixed-step boundaries. */
export function tickTimer(seconds: number, dt: number): number {
  return seconds - dt > 1e-9 ? seconds - dt : 0;
}
