import type { CoreTier } from '../types';
import { shieldLimit } from '../data/coreRewards';
import { DOME_RADIUS, getWeaponSpec } from '../data/weapons';
import type { SegmentSeed } from './MergeResolver';

export const TIER_RADIUS: Record<CoreTier, number> = { 1: 21, 2: 26, 3: 32 };
export const HEAD_RADIUS = 29;
export const JOINT_GAP = -3;

/** Guaranteed coverage on a straight spine. Actual strikes use live 2D centers. */
export function formationPower(chain: readonly SegmentSeed[], gap = -1, tier: CoreTier = 1, headRadius = HEAD_RADIUS) {
  let pos = 0, prev = headRadius, first = 0, second = 0;
  for (let i = 0; i < chain.length + Number(gap >= 0); i++) {
    const pod = i === gap ? { color: 'shield', tier } : chain[i - Number(gap >= 0 && i > gap)];
    const radius = TIER_RADIUS[pod.tier];
    pos += prev + radius + JOINT_GAP;
    if (pos > DOME_RADIUS[3]) break;
    prev = radius;
    if (pod.color !== 'shield' || pos > DOME_RADIUS[pod.tier]) continue;
    if (pod.tier > first) { second = first; first = pod.tier; }
    else second = Math.max(second, pod.tier);
  }
  return Math.min(3, first + second);
}

/**
 * Smart shield auto-docking priority:
 * P0: Complete an existing adjacent same-tier triple-merge immediately
 * P1: Secure baseline head orbital resistance 2 (preserve existing 3, without auto-cheesing 3!)
 * P2: Actively form same-tier pairs along the body once baseline shields are online so ★2/★3 forging happens naturally
 * P3/P4: Cover exposed high-star offensive weapons and uncovered body segments
 */
export function bestShieldGap(chain: readonly SegmentSeed[], tier: CoreTier, capacity: number, headRadius = HEAD_RADIUS) {
  const matches = (s: SegmentSeed) => s.color === 'shield' && s.tier === tier;
  if (tier < 3) {
    for (let i = 0; i + 1 < chain.length; i++) if (matches(chain[i]) && matches(chain[i + 1])) return i;
  }
  if (chain.length >= capacity) return null;

  let edge = headRadius;
  let shieldCount = 0;
  let hasTier3Shield = false;
  const positions = chain.map(s => {
    if (s.color === 'shield') {
      shieldCount += 1;
      if (s.tier === 3) hasTier3Shield = true;
    }
    const radius = TIER_RADIUS[s.tier];
    const center = edge + JOINT_GAP + radius;
    edge = center + radius;
    return center;
  });
  const baseHeadPower = formationPower(chain, -1, 1, headRadius);
  const headTarget = baseHeadPower >= 3 ? 3 : 2;
  const limit = shieldLimit(chain.length);
  const pairThreshold = Math.max(3, Math.floor(limit * 0.5));
  const preferPair = tier < 3 && shieldCount >= pairThreshold && (!hasTier3Shield || shieldCount >= limit - 1);

  const uncovered = chain.map((_, i) => !chain.some((d, j) =>
    d.color === 'shield' && Math.abs(positions[i] - positions[j]) <= DOME_RADIUS[d.tier]));
  const radius = TIER_RADIUS[tier];
  const shift = 2 * radius + JOINT_GAP;
  let best = 0, bestScore = -1;
  for (let gap = 0; gap <= chain.length; gap++) {
    const left = gap ? positions[gap - 1] + TIER_RADIUS[chain[gap - 1].tier] : headRadius;
    const center = left + JOINT_GAP + radius;
    let weapons = 0, added = 0;
    for (let j = 0; j < chain.length; j++) {
      const dist = positions[j] + (j >= gap ? shift : 0);
      if (!uncovered[j] || Math.abs(dist - center) > DOME_RADIUS[tier]) continue;
      const pod = chain[j];
      if (pod.tier > 1 && getWeaponSpec(pod.color, pod.tier).role === 'offense') weapons += pod.tier;
      added++;
    }
    const nextHead = formationPower(chain, gap, tier, headRadius);
    const headScore = Math.min(headTarget, nextHead);
    const formsPair = preferPair && (
      (gap > 0 && matches(chain[gap - 1]))
      || (gap < chain.length && matches(chain[gap]))
    );
    const pairScore = formsPair ? 5000 + (gap >= 2 ? 250 : 0) : 0;
    const score = headScore * 10000 + pairScore + weapons * 100 + added;
    if (score > bestScore) { best = gap; bestScore = score; }
  }
  return best;
}
