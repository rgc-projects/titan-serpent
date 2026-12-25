import type { BossArchetype, BossComponent, BossRig, EnemyKind, NonBossEnemyKind, ThemeId } from '../types';
import { BIOME_FACTIONS } from './factions';

export interface EnemyAttackSpec {
  readonly cooldown: number;
  readonly style: 'tracer' | 'shell' | 'rocket' | 'beam' | 'mixed' | 'suicide';
  readonly projectileCount: number;
  readonly projectileSpeed: number;
  readonly perHitDamage: number;
  readonly spreadStep: number;
  readonly shieldBreak: number;
  readonly shieldPierce: number;
  readonly telegraphSec: number;
  readonly beamEvery?: number;
  readonly beamDamage?: number;
}

export interface EnemyArchetypeSpec {
  kind: NonBossEnemyKind;
  name: string;
  air: boolean;
  elite: boolean;
  radius: number;
  baseHp: number;
  speed: number;
  bounty: number;
  energy: number;
  fireCooldown: number;
  range: number;
  damage: number;
  attack: EnemyAttackSpec;
}

export const ENEMY_SPECS: Record<NonBossEnemyKind, EnemyArchetypeSpec> = {
  humvee: {
    kind: 'humvee', name: '装甲突击车', air: false, elite: false,
    radius: 20, baseHp: 34, speed: 128, bounty: 12, energy: 420,
    fireCooldown: 0.78, range: 410, damage: 0.60,
    attack: { cooldown: 0.78, style: 'tracer', projectileCount: 4, projectileSpeed: 390, perHitDamage: 0.60, spreadStep: 0.05, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  boom_truck: {
    kind: 'boom_truck', name: '自爆工程卡车', air: false, elite: false,
    radius: 24, baseHp: 58, speed: 146, bounty: 24, energy: 980,
    fireCooldown: 99, range: 64, damage: 16.0,
    attack: { cooldown: 99, style: 'suicide', projectileCount: 1, projectileSpeed: 390, perHitDamage: 16.0, spreadStep: 0, shieldBreak: 2.5, shieldPierce: 0.15, telegraphSec: 0.65 },
  },
  tank: {
    kind: 'tank', name: '主战坦克', air: false, elite: false,
    radius: 26, baseHp: 68, speed: 68, bounty: 20, energy: 750,
    fireCooldown: 1.22, range: 520, damage: 1.30,
    attack: { cooldown: 1.22, style: 'shell', projectileCount: 4, projectileSpeed: 340, perHitDamage: 1.30, spreadStep: 0.05, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  turret: {
    kind: 'turret', name: '防空重炮堡', air: false, elite: false,
    radius: 24, baseHp: 92, speed: 0, bounty: 20, energy: 680,
    fireCooldown: 1.15, range: 560, damage: 1.45,
    attack: { cooldown: 1.15, style: 'shell', projectileCount: 4, projectileSpeed: 350, perHitDamage: 1.45, spreadStep: 0.05, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  chopper: {
    kind: 'chopper', name: '双旋翼炮艇', air: true, elite: false,
    radius: 38, baseHp: 125, speed: 115, bounty: 28, energy: 1450,
    fireCooldown: 1.02, range: 530, damage: 1.60,
    attack: { cooldown: 1.02, style: 'rocket', projectileCount: 4, projectileSpeed: 310, perHitDamage: 1.60, spreadStep: 0.055, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  fighter_jet: {
    kind: 'fighter_jet', name: '超音速战机', air: true, elite: false,
    radius: 30, baseHp: 82, speed: 340, bounty: 32, energy: 2200,
    fireCooldown: 0.30, range: 490, damage: 1.15,
    attack: { cooldown: 0.30, style: 'tracer', projectileCount: 2, projectileSpeed: 490, perHitDamage: 1.15, spreadStep: 0.04, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  sky_frigate: {
    kind: 'sky_frigate', name: '宙斯盾护卫舰', air: true, elite: false,
    radius: 40, baseHp: 175, speed: 124, bounty: 46, energy: 3400,
    fireCooldown: 0.96, range: 560, damage: 0.80,
    attack: { cooldown: 0.96, style: 'mixed', projectileCount: 6, projectileSpeed: 420, perHitDamage: 0.80, spreadStep: 0.05, shieldBreak: 1.4, shieldPierce: 0.08, telegraphSec: 0.35, beamEvery: 3, beamDamage: 2.88 },
  },
  assault_corvette: {
    kind: 'assault_corvette', name: '风暴攻击舰', air: true, elite: false,
    radius: 34, baseHp: 138, speed: 178, bounty: 42, energy: 2950,
    fireCooldown: 1.04, range: 540, damage: 1.00,
    attack: { cooldown: 1.04, style: 'mixed', projectileCount: 6, projectileSpeed: 350, perHitDamage: 1.00, spreadStep: 0.055, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  scout_mech: {
    kind: 'scout_mech', name: '轻型侦察机甲', air: false, elite: false,
    radius: 26, baseHp: 96, speed: 126, bounty: 28, energy: 1350,
    fireCooldown: 0.68, range: 440, damage: 0.625,
    attack: { cooldown: 0.68, style: 'tracer', projectileCount: 6, projectileSpeed: 405, perHitDamage: 0.625, spreadStep: 0.05, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  medium_mech: {
    kind: 'medium_mech', name: '中型突击机甲', air: false, elite: false,
    radius: 33, baseHp: 215, speed: 84, bounty: 54, energy: 3100,
    fireCooldown: 1.02, range: 520, damage: 1.10,
    attack: { cooldown: 1.02, style: 'mixed', projectileCount: 6, projectileSpeed: 315, perHitDamage: 1.10, spreadStep: 0.05, shieldBreak: 1.4, shieldPierce: 0.08, telegraphSec: 0.35, beamEvery: 2, beamDamage: 3.96 },
  },
  heavy_mech: {
    kind: 'heavy_mech', name: '泰坦步行机甲', air: false, elite: true,
    radius: 40, baseHp: 440, speed: 62, bounty: 95, energy: 6800,
    fireCooldown: 1.00, range: 540, damage: 1.40,
    attack: { cooldown: 1.00, style: 'mixed', projectileCount: 10, projectileSpeed: 350, perHitDamage: 1.40, spreadStep: 0.05, shieldBreak: 1.0, shieldPierce: 0, telegraphSec: 0 },
  },
  prism_tank: {
    kind: 'prism_tank', name: '光棱指挥车', air: false, elite: true,
    radius: 34, baseHp: 340, speed: 58, bounty: 88, energy: 5600,
    fireCooldown: 1.50, range: 580, damage: 4.80,
    attack: { cooldown: 1.50, style: 'beam', projectileCount: 1, projectileSpeed: 0, perHitDamage: 4.80, spreadStep: 0, shieldBreak: 1.4, shieldPierce: 0.08, telegraphSec: 0.35, beamEvery: 1, beamDamage: 4.80 },
  },
};

export interface BossBlueprint {
  archetype: BossArchetype;
  name: string;
  subtitle: string;
  air: boolean;
  radius: number;
  speed: number;
  desiredDist: number;
  buildParts: (totalHp: number) => BossComponent[];
}

export const BOSS_BLUEPRINTS: Record<BossRig, BossBlueprint> = {
  dreadnought: {
    archetype: 'dreadnought',
    name: '铁幕无畏战车',
    subtitle: '陆行重装列车要塞 · 双联重炮 + 背部导弹井',
    air: false,
    radius: 76,
    speed: 74,
    desiredDist: 265,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.22);
      const p2 = Math.round(totalHp * 0.22);
      const p3 = Math.round(totalHp * 0.22);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'missile_rack', label: '导弹井', offsetX: -40, offsetY: -34, radius: 28, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'cannon', label: '双联重炮', offsetX: 40, offsetY: -34, radius: 28, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'armor', label: '前装甲盾', offsetX: -34, offsetY: 38, radius: 30, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '熔炉核心', offsetX: 0, offsetY: 0, radius: 36, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  helicarrier: {
    archetype: 'helicarrier',
    name: '天穹空天母舰',
    subtitle: '超级空中母舰 · 四涡轮推进 + 无限多角度战机群 + 粒子主炮',
    air: true,
    radius: 118,
    speed: 86,
    desiredDist: 350,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.21);
      const p2 = Math.round(totalHp * 0.21);
      const p3 = Math.round(totalHp * 0.24);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'turbine_fl', label: '左涡轮群', offsetX: -116, offsetY: 51, radius: 36, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'turbine_fr', label: '右涡轮群', offsetX: 115, offsetY: 51, radius: 36, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'flight_deck', label: '弹射甲板', offsetX: 0, offsetY: -48, radius: 42, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '舰首粒子核', offsetX: 0, offsetY: 132, radius: 40, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  kaiju_mech: {
    archetype: 'kaiju_mech',
    name: '岳峥·天罚号',
    subtitle: '终极巨型机甲 · 机甲旅协同 + 震地巨爪 + 转轮炮 + 核能激光',
    air: false,
    radius: 90,
    speed: 68,
    desiredDist: 255,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.23);
      const p2 = Math.round(totalHp * 0.23);
      const p3 = Math.round(totalHp * 0.20);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'left_claw', label: '震地巨爪', offsetX: 70, offsetY: 36, radius: 34, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'right_gatling', label: '六管转轮炮', offsetX: -70, offsetY: 36, radius: 34, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'missile_rack', label: '肩部导弹舱', offsetX: -50, offsetY: -86, radius: 30, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '胸口核反应堆', offsetX: 0, offsetY: 8, radius: 34, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  cyber_matrix: {
    archetype: 'cyber_carrier',
    name: '星网棱镜堡垒',
    subtitle: '巨型四足要塞 · 沉重巡航步进 + 360°电磁炮塔 + 锚定十字激光网',
    air: true,
    radius: 112,
    speed: 24,
    desiredDist: 335,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.22);
      const p2 = Math.round(totalHp * 0.22);
      const p3 = Math.round(totalHp * 0.22);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'wing_fl', label: '左前浮游翼', offsetX: -94, offsetY: 64, radius: 34, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'wing_fr', label: '右前浮游翼', offsetX: 94, offsetY: 64, radius: 34, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'wing_rl', label: '后置棱镜翼', offsetX: 0, offsetY: -86, radius: 38, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '中央量子主机', offsetX: 0, offsetY: 8, radius: 40, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  cyber_arbiter: {
    archetype: 'cyber_arbiter',
    name: '量子仲裁者',
    subtitle: '零式幻影机神 · 双轨电磁狙击枪 + 四浮游刃交叉射线 + 瞬步居合斩',
    air: false,
    radius: 86,
    speed: 102,
    desiredDist: 255,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.23);
      const p2 = Math.round(totalHp * 0.23);
      const p3 = Math.round(totalHp * 0.20);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'left_claw', label: '等离子太刀臂', offsetX: 72, offsetY: 44, radius: 34, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'right_gatling', label: '双轨电磁长枪', offsetX: -70, offsetY: 50, radius: 34, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'missile_rack', label: '浮游刃翼阵列', offsetX: 0, offsetY: -66, radius: 34, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '量子核心', offsetX: 0, offsetY: 4, radius: 34, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  alien_broodmother: {
    archetype: 'alien_leviathan',
    name: '泽拉虫群母体',
    subtitle: '陆地活体母巢 · 巨兽缓慢领地蠕行 + 扎根产卵无限虫海 + 晶刺毒尾',
    air: false,
    radius: 112,
    speed: 18,
    desiredDist: 325,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.22);
      const p2 = Math.round(totalHp * 0.22);
      const p3 = Math.round(totalHp * 0.21);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'sac_left', label: '左孵化囊', offsetX: -82, offsetY: 16, radius: 36, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'sac_right', label: '右孵化囊', offsetX: 82, offsetY: 16, radius: 36, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'stinger_tail', label: '晶刺毒尾', offsetX: 0, offsetY: -102, radius: 36, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '母巢神经核', offsetX: 0, offsetY: 10, radius: 42, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
  alien_colossus: {
    archetype: 'alien_matriarch',
    name: '晶核巨蝎皇',
    subtitle: '重甲生物泰坦 · 猛扑双晶镰交叉斩 + 背鳍追踪晶刺雨',
    air: false,
    radius: 90,
    speed: 82,
    desiredDist: 240,
    buildParts: (totalHp) => {
      const p1 = Math.round(totalHp * 0.23);
      const p2 = Math.round(totalHp * 0.23);
      const p3 = Math.round(totalHp * 0.20);
      const p4 = Math.max(1, totalHp - p1 - p2 - p3);
      return [
        { key: 'left_claw', label: '右晶镰巨臂', offsetX: 74, offsetY: 42, radius: 34, hp: p1, maxHp: p1, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'right_gatling', label: '左晶镰巨臂', offsetX: -74, offsetY: 42, radius: 34, hp: p2, maxHp: p2, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'missile_rack', label: '背鳍晶刺阵', offsetX: 0, offsetY: -68, radius: 34, hp: p3, maxHp: p3, destroyed: false, hitFlash: 0, aimAngle: 0 },
        { key: 'reactor', label: '晶核胸甲', offsetX: 0, offsetY: 6, radius: 36, hp: p4, maxHp: p4, destroyed: false, hitFlash: 0, aimAngle: 0 },
      ];
    },
  },
};

export function getBossArchetypeForDistrict(district: number, theme: ThemeId = 'industrial'): BossArchetype {
  const pool = BIOME_FACTIONS[theme].bosses;
  const idx = Math.max(0, Math.floor(district) - 1) % pool.length;
  return pool[idx];
}

export interface BossEntranceProfile {
  callsign: string;
  manifest: string;
  quote: string;
  duration: number;
}

export const BOSS_ENTRANCE_PROFILES: Record<BossRig, BossEntranceProfile> = {
  dreadnought: {
    callsign: '陆战要塞 · 重装突击',
    manifest: '重型履带 · 独立双联主炮 · 导弹井',
    quote: '优先摧毁双联重炮，削弱正面火力',
    duration: 3.1,
  },
  helicarrier: {
    callsign: '空天母舰 · 无限空权',
    manifest: '四面八方战机潮 · 护卫舰群 · 粒子主炮',
    quote: '母舰存活期间战机源源不断，摧毁甲板可大幅减缓增援',
    duration: 3.5,
  },
  kaiju_mech: {
    callsign: '巨型机甲 · 重装镇压',
    manifest: '震地巨爪 · 六管转轮炮 · 核能激光',
    quote: '避开巨爪冲击范围与胸口激光扫射',
    duration: 3.5,
  },
  cyber_matrix: {
    callsign: '赛博矩阵 · 蛛形堡垒',
    manifest: '四足液压蛛步 · 锚定十字激光网 · 闪频无人机群',
    quote: '逐一击破棱镜翼可削减十字激光束并压制无人机群',
    duration: 3.5,
  },
  cyber_arbiter: {
    callsign: '零式幻影 · 浮游机神',
    manifest: '双轨电磁狙击枪 · 四浮游刃射线 · 等离子太刀居合',
    quote: '优先击破浮游刃阵列削弱交叉射线，侧移规避狙击光束与太刀居合',
    duration: 3.5,
  },
  alien_broodmother: {
    callsign: '活体母巢 · 无限虫海',
    manifest: '陆地扎根产卵 · 双孵化囊虫潮 · 晶刺毒尾射线',
    quote: '母体不死虫群不绝！趁其扎根产卵集火摧毁左右孵化囊',
    duration: 3.6,
  },
  alien_colossus: {
    callsign: '生物泰坦 · 晶镰猎杀',
    manifest: '猛扑双晶镰交叉斩 · 背鳍追踪晶刺 · 猎手虫群',
    quote: '躲开猛扑双弧劈斩，抓住其劈斩后的沉重喘息窗口反击',
    duration: 3.5,
  },
};

export function getEnemyEnergy(kind: EnemyKind): number {
  return kind === 'boss' ? 48000 : ENEMY_SPECS[kind].energy;
}
