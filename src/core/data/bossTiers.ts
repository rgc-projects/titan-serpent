import type { BossTier } from '../types';

export interface BossAuraConfig {
  readonly tint: string;
  readonly secondaryTint: string;
  readonly rings: number;
  readonly nodes: number;
  readonly angularSpeed: number;
  readonly enrageBoost: number;
  readonly particleBudget: number;
}

export interface BossTierSpec {
  readonly tier: BossTier;
  readonly label: string;
  readonly title: string;
  readonly fireCooldown: number;
  readonly specialCooldown: number;
  readonly telegraphSec: number;
  readonly sweepSpeed: number;
  readonly extraProjectiles: number;
  readonly reinforceAt: readonly number[];
  readonly aura: BossAuraConfig;
}

export function getBossTier(district: number): BossTier {
  const safe = Math.max(1, Math.floor(Number.isFinite(district) ? district : 1));
  return Math.min(4, Math.floor((safe - 1) / 3) + 1) as BossTier;
}

export const BOSS_TIER_SPECS: Record<BossTier, BossTierSpec> = {
  1: {
    tier: 1,
    label: 'Mk.I',
    title: '标准型',
    fireCooldown: 1.40,
    specialCooldown: 5.20,
    telegraphSec: 1.25,
    sweepSpeed: 0.75,
    extraProjectiles: 0,
    reinforceAt: [11.0],
    aura: {
      tint: '#facc15',
      secondaryTint: '#fef08a',
      rings: 0,
      nodes: 0,
      angularSpeed: 0,
      enrageBoost: 1.10,
      particleBudget: 0,
    },
  },
  2: {
    tier: 2,
    label: 'Mk.II',
    title: '强化型',
    fireCooldown: 1.30,
    specialCooldown: 4.85,
    telegraphSec: 1.15,
    sweepSpeed: 0.87,
    extraProjectiles: 1,
    reinforceAt: [10.4],
    aura: {
      tint: '#22d3ee',
      secondaryTint: '#bae6fd',
      rings: 1,
      nodes: 3,
      angularSpeed: 0.85,
      enrageBoost: 1.18,
      particleBudget: 12,
    },
  },
  3: {
    tier: 3,
    label: 'Mk.III',
    title: '过载型',
    fireCooldown: 1.20,
    specialCooldown: 4.50,
    telegraphSec: 1.05,
    sweepSpeed: 0.99,
    extraProjectiles: 2,
    reinforceAt: [9.8, 19.0],
    aura: {
      tint: '#d946ef',
      secondaryTint: '#f5d0fe',
      rings: 2,
      nodes: 5,
      angularSpeed: 1.25,
      enrageBoost: 1.28,
      particleBudget: 22,
    },
  },
  4: {
    tier: 4,
    label: 'Ω',
    title: '终极型',
    fireCooldown: 1.10,
    specialCooldown: 4.15,
    telegraphSec: 0.95,
    sweepSpeed: 1.11,
    extraProjectiles: 3,
    reinforceAt: [9.2, 18.5],
    aura: {
      tint: '#ff3344',
      secondaryTint: '#ffd03a',
      rings: 3,
      nodes: 8,
      angularSpeed: 1.70,
      enrageBoost: 1.40,
      particleBudget: 36,
    },
  },
};

export function getBossTierSpec(districtOrTier: number, isTier = false): BossTierSpec {
  const tier: BossTier = isTier
    ? (Math.max(1, Math.min(4, Math.floor(districtOrTier))) as BossTier)
    : getBossTier(districtOrTier);
  return BOSS_TIER_SPECS[tier];
}
