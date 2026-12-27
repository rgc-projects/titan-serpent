import { getSerpentShortLabel, getSerpentWeaponName, type SerpentId } from './serpents';
import type { CoreColor, CoreTier, PrimaryColor } from '../types';

export interface WeaponSpec {
  color: CoreColor;
  tier: CoreTier;
  name: string;
  shortLabel: string;
  colorLabel: string;
  roleTag: string;
  tagline: string;
  recipeText: string;
  role: 'offense' | 'support';
  kind: 'shell' | 'bullet' | 'flame' | 'laser' | 'shield' | 'heal' | 'arc';
  arcTargets?: number;
  slowSeconds?: number;
  damage: number;
  cooldown: number;
  range: number;
  projectileSpeed: number;
  splashRadius: number;
  pierce: number;
  burnDps: number;
  bossArmorBonus: number;
  shieldHp: number;
  shieldSeconds: number;
  healAmount: number;
  emergencyShield: number;
  supportTargets: number;
}

export const TIER_SEGMENT_HP: Record<CoreTier, number> = { 1: 90, 2: 210, 3: 380 };

const colors: CoreColor[] = ['red', 'yellow', 'blue', 'orange', 'green', 'purple', 'shield'];
// Superlinear merge scaling: ★1 = 1.0x, ★2 = 3.20x DPS (beats 3x ★1), ★3 = 10.66x DPS (beats 3x ★2 by +11%!)
const tierMult: Record<CoreTier, number> = { 1: 1, 2: 2.75, 3: 8.1 };
const cdMult: Record<CoreTier, number> = { 1: 1, 2: 0.86, 3: 0.76 };

const base: Record<CoreColor, Omit<WeaponSpec, 'color' | 'tier'>> = {
  red: {
    name: '重装导弹巢', shortLabel: '导弹', colorLabel: '红', roleTag: '爆破',
    tagline: '范围爆破 · 拆楼主力', recipeText: '基础原色',
    role: 'offense', kind: 'shell', damage: 52, cooldown: 1.13, range: 620,
    projectileSpeed: 550, splashRadius: 70, pierce: 0, burnDps: 0, bossArmorBonus: 1,
    shieldHp: 0, shieldSeconds: 0, healAmount: 0, emergencyShield: 0, supportTargets: 0,
  },
  yellow: {
    name: '双联加特林', shortLabel: '机炮', colorLabel: '黄', roleTag: '连射',
    tagline: '高频连射 · 穿透清兵', recipeText: '基础原色',
    role: 'offense', kind: 'bullet', damage: 7, cooldown: 0.125, range: 520,
    projectileSpeed: 780, splashRadius: 0, pierce: 1, burnDps: 0, bossArmorBonus: 1,
    shieldHp: 0, shieldSeconds: 0, healAmount: 0, emergencyShield: 0, supportTargets: 0,
  },
  blue: {
    name: '电磁电弧塔', shortLabel: '电弧', colorLabel: '蓝', roleTag: '控场',
    tagline: '连锁电弧 · 群体减速', recipeText: '基础原色',
    role: 'offense', kind: 'arc', damage: 32, cooldown: 1.45, range: 460,
    projectileSpeed: 0, splashRadius: 0, pierce: 0, burnDps: 0, bossArmorBonus: 1,
    shieldHp: 0, shieldSeconds: 0, healAmount: 0, emergencyShield: 0, supportTargets: 0,
  },
  shield: {
    name: '独立盾核', shortLabel: '盾核', colorLabel: '盾', roleTag: '屏障',
    tagline: '实体穹顶 · 三合一升星', recipeText: '独立防御 · 不参与混色',
    role: 'support', kind: 'shield', damage: 0, cooldown: 2.8, range: 200,
    projectileSpeed: 0, splashRadius: 0, pierce: 0, burnDps: 0, bossArmorBonus: 1,
    shieldHp: 70, shieldSeconds: 2.45, healAmount: 0, emergencyShield: 0, supportTargets: 3,
  },
  orange: {
    name: '烈焰喷射舱', shortLabel: '烈焰', colorLabel: '橙', roleTag: '灼烧',
    tagline: '高伤灼烧 · 融化敌群', recipeText: '红 + 黄',
    role: 'offense', kind: 'flame', damage: 32, cooldown: 0.30, range: 360,
    projectileSpeed: 460, splashRadius: 58, pierce: 1, burnDps: 28, bossArmorBonus: 1,
    shieldHp: 0, shieldSeconds: 0, healAmount: 0, emergencyShield: 0, supportTargets: 0,
  },
  green: {
    name: '纳米修复舱', shortLabel: '修复', colorLabel: '绿', roleTag: '回血',
    tagline: '群体回血 · 修复受损节段', recipeText: '黄 + 蓝',
    role: 'support', kind: 'heal', damage: 0, cooldown: 1.35, range: 260,
    projectileSpeed: 0, splashRadius: 0, pierce: 0, burnDps: 0, bossArmorBonus: 1,
    shieldHp: 0, shieldSeconds: 0, healAmount: 12, emergencyShield: 0, supportTargets: 3,
  },
  purple: {
    name: '棱镜激光炮', shortLabel: '激光', colorLabel: '紫', roleTag: '穿透',
    tagline: '破甲穿透 · 贯穿敌阵', recipeText: '蓝 + 红',
    role: 'offense', kind: 'laser', damage: 132, cooldown: 1.45, range: 720,
    projectileSpeed: 0, splashRadius: 0, pierce: 7, burnDps: 0, bossArmorBonus: 1.25,
    shieldHp: 0, shieldSeconds: 0, healAmount: 0, emergencyShield: 0, supportTargets: 1,
  },
};

export const DOME_RADIUS: Record<CoreTier, number> = { 1: 72, 2: 92, 3: 114 };

export const WEAPON_TABLE: Record<CoreColor, Record<CoreTier, WeaponSpec>> = Object.fromEntries(
  colors.map((color) => {
    const tierMap = {} as Record<CoreTier, WeaponSpec>;
    ([1, 2, 3] as CoreTier[]).forEach((tier) => {
      const m = tierMult[tier];
      const cm = cdMult[tier];
      const src = base[color];
      const shieldByTier: Record<CoreTier, number> = { 1: 70, 2: 150, 3: 280 };
      const greenHealByTier: Record<CoreTier, number> = { 1: 12, 2: 26, 3: 55 };
      tierMap[tier] = {
        ...src,
        color,
        tier,
        damage: Math.round(src.damage * m),
        cooldown: color === 'shield' ? src.cooldown : Number((src.cooldown * cm).toFixed(3)),
        ...(color === 'blue' ? {
          cooldown: [1.45, 1.25, 1.05][tier - 1], arcTargets: 2 * tier + 1, slowSeconds: [0.6, 0.9, 1.2][tier - 1],
        } : {}),
        splashRadius: Math.round(src.splashRadius * (1 + (tier - 1) * 0.25)),
        pierce: src.pierce + (tier - 1),
        burnDps: Math.round(src.burnDps * m),
        shieldHp: src.shieldHp > 0 ? shieldByTier[tier] : 0,
        shieldSeconds: src.shieldSeconds,
        healAmount: src.healAmount > 0 ? greenHealByTier[tier] : 0,
        supportTargets: src.supportTargets + (tier - 1),
      };
    });
    return [color, tierMap];
  }),
) as Record<CoreColor, Record<CoreTier, WeaponSpec>>;

const MIXES: Record<string, CoreColor> = {
  'red+yellow': 'orange',
  'yellow+red': 'orange',
  'yellow+blue': 'green',
  'blue+yellow': 'green',
  'blue+red': 'purple',
  'red+blue': 'purple',
};

export const MIX_RECIPES: ReadonlyArray<{ a: PrimaryColor; b: PrimaryColor; result: CoreColor }> = [
  { a: 'red', b: 'yellow', result: 'orange' },
  { a: 'yellow', b: 'blue', result: 'green' },
  { a: 'blue', b: 'red', result: 'purple' },
];

export function mixPrimaryColors(a: PrimaryColor, b: PrimaryColor): CoreColor | null {
  return MIXES[`${a}+${b}`] ?? null;
}

export function getWeaponSpec(color: CoreColor, tier: CoreTier): WeaponSpec {
  return WEAPON_TABLE[color][tier];
}

export function getColorRecipeHint(color: CoreColor, tier: CoreTier, serpentId?: SerpentId): string {
  const spec = getWeaponSpec(color, tier);
  const star = tier < 3 ? `同色×3→★${tier + 1}质变` : '已达满星 ★3';
  const r = serpentId ? getSerpentShortLabel(serpentId, 'red') : '导弹';
  const y = serpentId ? getSerpentShortLabel(serpentId, 'yellow') : '机炮';
  const b = serpentId ? getSerpentShortLabel(serpentId, 'blue') : '电弧';
  const o = serpentId ? getSerpentShortLabel(serpentId, 'orange') : '烈焰';
  const g = serpentId ? getSerpentShortLabel(serpentId, 'green') : '修复';
  const p = serpentId ? getSerpentShortLabel(serpentId, 'purple') : '激光';
  if (color === 'shield') return `独立盾核 · 不参与混色 ｜ ${star} ｜ 穹顶半径 ${DOME_RADIUS[tier]}px`;
  if (color === 'red') return `红·${r}（爆破）｜ ${star} ｜ +黄→橙·${o}(灼烧) ｜ +蓝→紫·${p}(破甲)`;
  if (color === 'yellow') return `黄·${y}（连射）｜ ${star} ｜ +红→橙·${o}(灼烧) ｜ +蓝→绿·${g}(回血)`;
  if (color === 'blue') return `蓝·${b}（连锁减速）｜ ${star} ｜ +黄→绿·${g}(回血) ｜ +红→紫·${p}(破甲)`;
  return `${spec.colorLabel}·${serpentId ? getSerpentWeaponName(serpentId, color) : spec.name}（${spec.roleTag}）｜ ${star} ｜ 配方：${spec.recipeText}`;
}
