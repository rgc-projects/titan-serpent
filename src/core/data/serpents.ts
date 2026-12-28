import type { CoreColor } from '../types';

export type SerpentId = 'industrial' | 'cyber' | 'alien';

export interface SerpentCoreTrait {
  name: string;
  shortLabel: string;
  mutated?: boolean;
  splashMult?: number;
  shrapnelRatio?: number;
  burnMult?: number;
  blastRadius?: number;
  blastRatio?: number;
  speedMult?: number;
  cooldownMult?: number;
  armorFirst?: number;
  extraTargets?: number;
  slowMult?: number;
  vulnerableRatio?: number;
  arcEvery?: number;
  arcRange?: number;
  arcRatio?: number;
  extraPierce?: number;
  shieldMult?: number;
  shieldBonusMult?: number;
  slowSeconds?: number;
  vulnerableSeconds?: number;
  leechHeal?: number;
  healMult?: number;
  conversion?: number;
  seconds?: number;
  maxRatio?: number;
  extraSeconds?: number;
  radius?: number;
  damageRatio?: number;
}

const base = {
  headHpMult: 1, structureAndBossArmorBonus: 1, speedMult: 1, turnRateMult: 1,
  boostCooldownDelta: 0, weaponDmgMult: 1, poiOrBossHealRatio: 0,
};

export const SERPENTS = {
  industrial: {
    ...base, unlockCoins: 0, unlockAdsRequired: 0, name: '赤铁巨蟒', role: '重装攻城', breath: 'lava' as const,
    headHpMult: 1.12, structureAndBossArmorBonus: 1.15,
    red: { name: '重装集束导弹', shortLabel: '导弹', mutated: true, splashMult: 1.22, shrapnelRatio: 0.22 },
    yellow: { name: '重型火神机炮', shortLabel: '机炮' },
    blue: { name: '高压特斯拉线圈', shortLabel: '特斯拉', mutated: true, armorFirst: 1.25 },
    shield: { name: '反应装甲护盾', shortLabel: '护盾', mutated: true, shieldBonusMult: 1.15 },
    orange: { name: '铝热熔岩炮', shortLabel: '熔岩', mutated: true, burnMult: 1.25, blastRadius: 55, blastRatio: 0.35 },
    green: { name: '工程焊修舱', shortLabel: '焊修' },
    purple: { name: '攻城重激光', shortLabel: '激光' },
  },
  cyber: {
    ...base, unlockCoins: 3600, unlockAdsRequired: 1, name: '量子灵蛇', role: '高速破盾', breath: 'emp' as const,
    headHpMult: 0.92, speedMult: 1.10, turnRateMult: 1.10, boostCooldownDelta: -2,
    red: { name: '离子追踪微导', shortLabel: '微导', mutated: true, cooldownMult: 0.86, slowSeconds: 1.2 },
    yellow: { name: '磁轨电弧炮', shortLabel: '磁轨', mutated: true, speedMult: 1.25, arcEvery: 4, arcRange: 135, arcRatio: 0.45 },
    blue: { name: '量子脉冲塔', shortLabel: '脉冲', mutated: true, extraTargets: 1, slowMult: 1.25 },
    shield: { name: '相位偏折盾', shortLabel: '相盾' },
    orange: { name: '等离子电弧炉', shortLabel: '电弧' },
    green: { name: '量子纳米矩阵', shortLabel: '纳米' },
    purple: { name: '量子折射镜', shortLabel: '折射', mutated: true, extraPierce: 1, shieldMult: 1.35 },
  },
  alien: {
    ...base, unlockCoins: 6800, unlockAdsRequired: 1, name: '星核利维坦', role: '续航长蛇', breath: 'acid' as const,
    weaponDmgMult: 0.94, poiOrBossHealRatio: 0.10,
    red: { name: '爆裂噬虫巢', shortLabel: '噬虫', mutated: true, vulnerableSeconds: 2.2, leechHeal: 4 },
    yellow: { name: '毒针连射腺', shortLabel: '毒针' },
    blue: { name: '生物放电触须', shortLabel: '放电', mutated: true, vulnerableSeconds: 2, vulnerableRatio: 0.12 },
    shield: { name: '棘刺孢子盾', shortLabel: '孢盾', mutated: true, extraSeconds: 0.4, radius: 110, damageRatio: 0.40 },
    orange: { name: '蚀骨酸液炉', shortLabel: '酸液' },
    green: { name: '共生再生', shortLabel: '共生', mutated: true, healMult: 1.18, conversion: 0.30, seconds: 3, maxRatio: 0.10 },
    purple: { name: '虚空晶眼射线', shortLabel: '晶眼' },
  },
} as const satisfies Record<SerpentId, typeof base & { unlockCoins: number; unlockAdsRequired: number; name: string; role: string; breath: 'lava' | 'emp' | 'acid' } & Record<CoreColor, SerpentCoreTrait>>;

export function getSerpentWeaponName(serpentId: SerpentId, color: CoreColor): string {
  return SERPENTS[serpentId][color].name;
}

export function getSerpentShortLabel(serpentId: SerpentId, color: CoreColor): string {
  return SERPENTS[serpentId][color].shortLabel;
}
