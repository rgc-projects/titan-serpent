import type { SerpentSegment, AirdropCore, DropSource, PrimaryColor, StrategicPoi } from '../types';

export type RewardCore = Pick<AirdropCore, 'color' | 'tier'>;
export interface RewardBatch {
  id: string;
  source: Exclude<DropSource, 'ambient'>;
  cores: readonly RewardCore[];
  committed: boolean;
}

type Rng = { next(): number };
const PRIMARY: PrimaryColor[] = ['red', 'yellow', 'blue'];
const RARE = ['orange', 'green', 'purple'] as const;

export function primaryCore(rng: Rng, tier: 1 | 2 = 1): RewardCore {
  return { color: PRIMARY[Math.floor(rng.next() * PRIMARY.length)], tier };
}

export function rareCore(rng: Rng, exclude?: RewardCore['color']): RewardCore {
  const pool = RARE.filter(color => color !== exclude);
  const weight = (color: string) => color === 'purple' ? 30 : 35;
  let roll = rng.next() * pool.reduce((sum, color) => sum + weight(color), 0);
  const color = pool.find(c => (roll -= weight(c)) < 0) ?? pool[pool.length - 1];
  return { color, tier: 2 };
}

export function shieldLimit(length: number): number {
  return Math.min(16, Math.max(3, Math.floor(Math.max(0, length) / 10) + 2));
}

/** Counts non-overlapping adjacent same-tier shield pairs on the chain that can immediately triple-merge. */
export function countAdjacentShieldPairs(
  chain: readonly Pick<SerpentSegment, 'color' | 'tier'>[],
  tier: 1 | 2,
): number {
  let pairs = 0;
  for (let i = 0; i + 1 < chain.length; i += 1) {
    if (
      chain[i].color === 'shield' && chain[i].tier === tier
      && chain[i + 1].color === 'shield' && chain[i + 1].tier === tier
    ) {
      pairs += 1;
      i += 1; // Non-overlapping pair
    }
  }
  return pairs;
}

export type ShieldReserver = (tier: 1 | 2) => boolean;

/**
 * Tier-aware shield drop gate:
 * - Counts chain, in-field drops, queued rewards, and any currently detached/dragged shield segment
 * - Below soft cap (and below physical capacity): allowed
 * - At/above soft cap (or at 200 physical cap): allowed ONLY when an unreserved legal adjacent triple-merge pair exists!
 */
export function canDropShield(
  chain: readonly Pick<SerpentSegment, 'color' | 'tier'>[],
  field: readonly RewardCore[],
  queue: readonly RewardCore[],
  tier: 1 | 2,
  detached?: Pick<SerpentSegment, 'color' | 'tier'> | null,
  capacity = 200,
): boolean {
  let total = 0;
  let pendingTier = 0;
  for (const core of chain) {
    if (core.color === 'shield') total += 1;
  }
  if (detached?.color === 'shield') {
    total += 1;
    if (detached.tier === tier) pendingTier += 1;
  }
  for (const group of [field, queue]) {
    for (const core of group) {
      if (core.color === 'shield') {
        total += 1;
        if (core.tier === tier) pendingTier += 1;
      }
    }
  }
  const adjPairs = countAdjacentShieldPairs(chain, tier);
  const hasUnreservedTriple = adjPairs > pendingTier;
  if (chain.length >= capacity) return hasUnreservedTriple;
  return total < shieldLimit(chain.length) || hasUnreservedTriple;
}

function shieldReward(rng: Rng, allowed: boolean, tier: 1 | 2 = 1): RewardCore {
  return allowed ? { color: 'shield', tier } : primaryCore(rng, 2);
}

function resolveShieldAllow(allowShield: boolean | ShieldReserver, tier: 1 | 2): boolean {
  return typeof allowShield === 'function' ? allowShield(tier) : allowShield;
}

export function bossCoreShower(
  district: number,
  rng: Rng,
  allowShield: boolean | ShieldReserver = true,
  hasTier2ShieldPair = false,
): RewardCore[] {
  const cores = [primaryCore(rng), primaryCore(rng), primaryCore(rng, 2)];
  if (district >= 4) cores.push(primaryCore(rng, 2));
  if (district >= 7) cores.push(rareCore(rng));
  if (district >= 10) cores.push(rareCore(rng, cores[4].color));
  // Every district Boss guarantees a shield core: D1-5 ★1, D6-11 even/pair ★2 else ★1, D12+ ★2!
  const sTier: 1 | 2 = district >= 12
    ? 2
    : district >= 6 && (district % 2 === 0 || hasTier2ShieldPair)
      ? 2
      : 1;
  cores.push(shieldReward(rng, resolveShieldAllow(allowShield, sTier), sTier));
  return cores;
}

export function poiRewards(
  poi: StrategicPoi,
  district: number,
  rng: Rng,
  allowShield: boolean | ShieldReserver = true,
) {
  if (poi === 'prism_spire') {
    const cores: RewardCore[] = [rareCore(rng)];
    const overdrive = district >= 7 && rng.next() < 0.25;
    if (district >= 7 && rng.next() < 0.15 && resolveShieldAllow(allowShield, 2)) {
      cores.push({ color: 'shield', tier: 2 });
    }
    return { cores, overdrive };
  }
  const cores = [primaryCore(rng), primaryCore(rng)];
  if (rng.next() < 0.25) cores.push(primaryCore(rng));
  if (rng.next() < (district >= 13 ? 0.15 : 0.10)) cores[0].tier = 2;
  if (rng.next() < 0.35) {
    const sTier: 1 | 2 = district >= 9 && rng.next() < 0.20 ? 2 : 1;
    cores.push(shieldReward(rng, resolveShieldAllow(allowShield, sTier), sTier));
  }
  return { cores, overdrive: false };
}
