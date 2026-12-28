import { getTotalInvestedArmoryValue, type ArmorySave } from './armory';
import type { GameSaveV2 } from '../save';
import type { MetaLevels, TacticalTech, TechKey, UpgradeKey } from '../types';

export { getTotalInvestedArmoryValue };

export function showUpgradeHint(save: GameSaveV2): boolean {
  const { armor, overclock, supply, bounty } = save.upgrades;
  return !save.upgradeHintSeen && save.totalRuns >= 1 && save.coins >= 140 && armor + overclock + supply + bounty === 0;
}

export const META_MAX_LEVEL = 8;

/** Explicit per-level coin costs (Lv.1 -> Lv.8); total core chassis = 29,720 coins */
export const META_COSTS: Record<UpgradeKey, readonly number[]> = {
  armor:     [140, 220, 340, 500, 780, 1230, 1950, 2960],
  overclock: [150, 240, 360, 540, 840, 1320, 2080, 3120],
  supply:    [150, 230, 330, 470, 690, 1040, 1550, 2280],
  bounty:    [140, 210, 300, 440, 650,  960, 1420, 2090],
};

export interface CoreUpgradeSpec {
  readonly key: UpgradeKey;
  readonly name: string;
  readonly maxLevel: 8;
  readonly perLevelPct: number;
  readonly statLabel: string;
  readonly description: string;
  readonly cost: (nextLevel: number) => number;
  readonly value: (level: number) => number;
}

export const CORE_UPGRADE_LIST: readonly CoreUpgradeSpec[] = [
  {
    key: 'armor',
    name: '泰坦重甲',
    maxLevel: 8,
    perLevelPct: 4,
    statLabel: '最大生命',
    description: '蛇头与所有核心节段最大生命值提升。',
    cost: (lv) => META_COSTS.armor[Math.max(0, Math.min(7, Math.floor(lv) - 1))],
    value: (lv) => 1 + Math.max(0, Math.min(8, lv)) * 0.04,
  },
  {
    key: 'overclock',
    name: '武器超频',
    maxLevel: 8,
    perLevelPct: 3,
    statLabel: '武器伤害',
    description: '红/黄/橙/紫攻击武器直伤与派生爆炸灼烧提升。',
    cost: (lv) => META_COSTS.overclock[Math.max(0, Math.min(7, Math.floor(lv) - 1))],
    value: (lv) => 1 + Math.max(0, Math.min(8, lv)) * 0.03,
  },
  {
    key: 'supply',
    name: '空投产能',
    maxLevel: 8,
    perLevelPct: 1.25,
    statLabel: '补给速度',
    description: '加快战场悬浮核心的常规空投频率。',
    cost: (lv) => META_COSTS.supply[Math.max(0, Math.min(7, Math.floor(lv) - 1))],
    value: (lv) => 1 + Math.max(0, Math.min(8, lv)) * 0.0125,
  },
  {
    key: 'bounty',
    name: '战争赏金',
    maxLevel: 8,
    perLevelPct: 4,
    statLabel: '金币收益',
    description: '提升每局战斗结算获得的永久养成金币倍率。',
    cost: (lv) => META_COSTS.bounty[Math.max(0, Math.min(7, Math.floor(lv) - 1))],
    value: (lv) => 1 + Math.max(0, Math.min(8, lv)) * 0.04,
  },
];

export interface TacticalTechSpec {
  readonly key: TechKey;
  readonly name: string;
  readonly cost: number;
  readonly requireText: string;
  readonly shortEffect: string;
  readonly description: string;
  readonly isUnlockedByPrereq: (upgrades: MetaLevels, tech: TacticalTech) => boolean;
}

/** 4 Keystone Tactical Technologies (total = 5,050 coins; grand total = 34,770 coins) */
export const TACTICAL_TECH_LIST: readonly TacticalTechSpec[] = [
  {
    key: 'starter',
    name: '战备核心',
    cost: 450,
    requireText: '需空投产能 Lv.2',
    shortEffect: '开局额外投放 1 枚蓝★1 核心',
    description: '每局开局额外投放 1 枚蓝色核心，可连锁减速或混色。',
    isUnlockedByPrereq: (u) => u.supply >= 2,
  },
  {
    key: 'forge',
    name: '磁能熔炉',
    cost: 850,
    requireText: '需重甲 Lv.2 & 超频 Lv.2',
    shortEffect: '三连升星赠18盾 · 空投磁吸+8%',
    description: '三合一升星获 18 点 1.2s 护盾(12s CD)，空投吸附半径 +8%。',
    isUnlockedByPrereq: (u) => u.armor >= 2 && u.overclock >= 2,
  },
  {
    key: 'repair',
    name: '应急修复',
    cost: 1550,
    requireText: '需重甲 Lv.6 & 磁能熔炉',
    shortEffect: '每局首次蛇头≤25%血自动回18%',
    description: '每局首次蛇头生命降至 25% 以下时紧急恢复 18% 最大生命。',
    isUnlockedByPrereq: (u, t) => u.armor >= 6 && t.forge,
  },
  {
    key: 'hunter',
    name: '护卫猎杀',
    cost: 2200,
    requireText: '需超频 Lv.6 & 战备核心',
    shortEffect: '对 Boss 护卫伤害 +10%',
    description: '对 Boss 护卫编队造成 +10% 额外伤害。',
    isUnlockedByPrereq: (u, t) => u.overclock >= 6 && t.starter,
  },
];

export const TACTICAL_TECH_MAP: Record<TechKey, TacticalTechSpec> = {
  starter: TACTICAL_TECH_LIST[0],
  forge: TACTICAL_TECH_LIST[1],
  repair: TACTICAL_TECH_LIST[2],
  hunter: TACTICAL_TECH_LIST[3],
};

export interface MetaStatSnapshot {
  readonly armorMult: number;
  readonly weaponDamageMult: number;
  readonly supplyRateMult: number;
  readonly bountyMult: number;
}

export function getMetaStats(upgrades: MetaLevels): MetaStatSnapshot {
  return {
    armorMult: 1 + Math.max(0, Math.min(8, upgrades.armor)) * 0.04,
    weaponDamageMult: 1 + Math.max(0, Math.min(8, upgrades.overclock)) * 0.03,
    supplyRateMult: 1 + Math.max(0, Math.min(8, upgrades.supply)) * 0.0125,
    bountyMult: 1 + Math.max(0, Math.min(8, upgrades.bounty)) * 0.04,
  };
}

export function getCheapestAvailableCoreUpgrade(upgrades: MetaLevels): number | null {
  let best = Infinity;
  for (const spec of CORE_UPGRADE_LIST) {
    const lv = upgrades[spec.key] ?? 0;
    if (lv < spec.maxLevel) {
      best = Math.min(best, spec.cost(lv + 1));
    }
  }
  return Number.isFinite(best) ? best : null;
}

export function getTotalInvestedMetaValue(upgrades: MetaLevels, tech: TacticalTech, armory?: ArmorySave): number {
  // Include every historical expansion, even above the current purchase cap.
  let sum = getTotalInvestedArmoryValue(armory);
  for (const spec of CORE_UPGRADE_LIST) {
    const lv = Math.max(0, Math.min(spec.maxLevel, upgrades[spec.key] ?? 0));
    for (let i = 1; i <= lv; i += 1) sum += spec.cost(i);
  }
  for (const spec of TACTICAL_TECH_LIST) {
    if (tech[spec.key]) sum += spec.cost;
  }
  return sum;
}
