import type { BossArchetype, BossTier, DifficultyTierId, ThemeId, UpgradeKey } from '../types';
import { getDifficultyConfig } from './difficulty';
import { getBossArchetypeForDistrict } from './enemies';
import { BOSS_NAMES } from './factions';
import { CORE_UPGRADE_LIST, type CoreUpgradeSpec } from './metaTech';

export type UpgradeConfig = CoreUpgradeSpec;

export const UPGRADE_CONFIGS: Record<UpgradeKey, UpgradeConfig> = {
  armor: CORE_UPGRADE_LIST[0],
  overclock: CORE_UPGRADE_LIST[1],
  supply: CORE_UPGRADE_LIST[2],
  bounty: CORE_UPGRADE_LIST[3],
};

export interface DistrictConfig {
  district: number;
  hpMultiplier: number;
  enemyMultiplier: number;
  bossName: string;
  bossArchetype: BossArchetype;
  bossTier: BossTier;
  bossHp: number;
  targetDestruction: number;
  minPreBossSec: number;
}

export function getDistrictConfig(
  district: number,
  theme: ThemeId = 'industrial',
  tier: DifficultyTierId = 'easy',
): DistrictConfig {
  const safe = Math.max(1, Math.floor(district));
  const diff = getDifficultyConfig(safe, tier);
  const bossArchetype = getBossArchetypeForDistrict(safe, theme);
  return {
    district: safe,
    hpMultiplier: diff.buildingHpMult,
    enemyMultiplier: diff.enemyHpMult,
    bossName: BOSS_NAMES[bossArchetype],
    bossArchetype,
    bossTier: diff.bossTier,
    bossHp: diff.bossHp,
    targetDestruction: diff.targetDestruction,
    minPreBossSec: diff.minPreBossSec,
  };
}

export function getUpgradeCost(key: UpgradeKey, nextLevel: number): number {
  const cfg = UPGRADE_CONFIGS[key];
  return cfg.cost(Math.max(1, Math.min(cfg.maxLevel, Math.floor(nextLevel))));
}
