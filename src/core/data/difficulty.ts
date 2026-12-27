import type { BossArchetype, BossComponent, BossPartKey, BossTier, CoreTier, DamageWindow, DifficultyTierId, Enemy, EnemyKind, NonBossEnemyKind, ThemeId } from '../types';
import type { StartSector } from './armory';
import { getBossTierSpec } from './bossTiers';
import { ENEMY_SPECS } from './enemies';

export interface DifficultyTierSpec {
  readonly id: DifficultyTierId;
  readonly name: string;
  readonly shortName: string;
  readonly badge: string;
  readonly desc: string;
  readonly rec: string;
  readonly accent: string;
  readonly unlockDistrict: StartSector;
  /** Smooth D1 -> D2 -> D3 -> D4+ enemy & boss HP ramp (avoids dull D1 bullet-sponges on Hard/Hell!) */
  readonly enemyHpByDistrict: readonly [number, number, number, number];
  /** Restrained D1 -> D2 -> D3+ building HP ramp so early city-smashing stays snappy */
  readonly buildingHpByDistrict: readonly [number, number, number];
  readonly damageMult: number;
  readonly shieldBreakMult: number;
  readonly coinMult: number;
  readonly orbitalUnlockDistrict: number;
  readonly orbitalCooldown: number;
  readonly orbitalBarrageCooldown: number;
  readonly orbitalSalvoStagger: number;
  readonly healSuppressRatio: number;
}

export const DIFFICULTY_TIERS: Record<DifficultyTierId, DifficultyTierSpec> = {
  easy: {
    id: 'easy',
    name: '简单难度',
    shortName: '简单',
    badge: '新手推荐',
    desc: '标准敌军血攻与节奏，第6区起开启天基预警打击',
    rec: '收益 1.0× · 适合轻松发育',
    accent: '#34d399',
    unlockDistrict: 1,
    enemyHpByDistrict: [1.00, 1.00, 1.00, 1.00],
    buildingHpByDistrict: [1.00, 1.00, 1.00],
    damageMult: 1.00,
    shieldBreakMult: 1.00,
    coinMult: 1.00,
    orbitalUnlockDistrict: 6,
    orbitalCooldown: 38,
    orbitalBarrageCooldown: 78,
    orbitalSalvoStagger: 0.50,
    healSuppressRatio: 0.55,
  },
  normal: {
    id: 'normal',
    name: '普通难度',
    shortName: '普通',
    badge: '进阶挑战',
    desc: '全程敌血 1.45× / 敌伤 1.18×，第5区起天基打击压制',
    rec: '收益 1.35× · 推荐 8+ 节蛇身',
    accent: '#38bdf8',
    unlockDistrict: 4,
    enemyHpByDistrict: [1.25, 1.35, 1.45, 1.45],
    buildingHpByDistrict: [1.06, 1.09, 1.12],
    damageMult: 1.18,
    shieldBreakMult: 1.15,
    coinMult: 1.35,
    orbitalUnlockDistrict: 5,
    orbitalCooldown: 32,
    orbitalBarrageCooldown: 68,
    orbitalSalvoStagger: 0.44,
    healSuppressRatio: 0.55,
  },
  hard: {
    id: 'hard',
    name: '困难难度',
    shortName: '困难',
    badge: '⚠ 高危预警',
    desc: '全程敌血 2.1× / 破盾 1.4×，第4区起高频天基打击',
    rec: '收益 1.75× · 推荐 12+ 节含★2',
    accent: '#c084fc',
    unlockDistrict: 7,
    enemyHpByDistrict: [1.55, 1.80, 2.10, 2.10],
    buildingHpByDistrict: [1.12, 1.18, 1.25],
    damageMult: 1.38,
    shieldBreakMult: 1.40,
    coinMult: 1.75,
    orbitalUnlockDistrict: 4,
    orbitalCooldown: 28,
    orbitalBarrageCooldown: 58,
    orbitalSalvoStagger: 0.40,
    healSuppressRatio: 0.55,
  },
  hell: {
    id: 'hell',
    name: '地狱难度',
    shortName: '地狱',
    badge: '☠ 极高难度',
    desc: '全程敌血 3.0× / 破盾 1.7× / 强减疗，第3区起天基轰炸',
    rec: '收益 2.30× · 推荐 18+ 节高星',
    accent: '#fb7185',
    unlockDistrict: 10,
    enemyHpByDistrict: [1.90, 2.40, 2.65, 3.00],
    buildingHpByDistrict: [1.20, 1.30, 1.40],
    damageMult: 1.60,
    shieldBreakMult: 1.70,
    coinMult: 2.30,
    orbitalUnlockDistrict: 3,
    orbitalCooldown: 24,
    orbitalBarrageCooldown: 50,
    orbitalSalvoStagger: 0.38,
    healSuppressRatio: 0.65,
  },
};

export const DIFFICULTY_ORDER: readonly DifficultyTierId[] = ['easy', 'normal', 'hard', 'hell'];

export function sectorToDifficultyTier(sector: StartSector): DifficultyTierId {
  if (sector >= 10) return 'hell';
  if (sector >= 7) return 'hard';
  if (sector >= 4) return 'normal';
  return 'easy';
}

export function difficultyTierToSector(tier: DifficultyTierId): StartSector {
  return DIFFICULTY_TIERS[tier].unlockDistrict;
}

export function isDifficultyTierUnlocked(tier: DifficultyTierId, bestDistrict: number): boolean {
  return bestDistrict >= DIFFICULTY_TIERS[tier].unlockDistrict;
}

export type TacticalSquadId =
  | 'humvee_3'
  | 'turret_humvee'
  | 'chopper_tank'
  | 'fighter_pair'
  | 'tank_boom'
  | 'double_boom';

export interface EliteSpawnNode {
  readonly ratio: number;
  readonly units: ReadonlyArray<'heavy_mech' | 'prism_tank'>;
}

export type EliteTierCode = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6';

export interface DifficultyConfig {
  readonly district: number;
  readonly tier: DifficultyTierId;
  readonly sector: number;
  readonly stageInSector: 0 | 1 | 2;
  readonly targetDestruction: number;
  readonly minPreBossSec: number;
  readonly enemyHpMult: number;
  readonly escortHpMult: number;
  readonly buildingHpMult: number;
  readonly enemyDmgMult: number;
  readonly bossDmgMult: number;
  readonly bossHp: number;
  readonly bossTier: BossTier;
  readonly shieldBreakMult: number;
  readonly coinMult: number;
  readonly orbitalEnabled: boolean;
  readonly orbitalCooldown: number;
  readonly orbitalBarrageEnabled: boolean;
  readonly orbitalBarrageCooldown: number;
  readonly orbitalBarrageCount: number;
  readonly orbitalSalvoStagger: number;
  readonly healSuppressRatio: number;
  readonly spawnInterval: number;
  readonly timeRampRate: number;
  readonly maxNonBossEnemies: number;
  readonly bossReinforcementInterval: number;
  readonly eliteSchedule: readonly EliteSpawnNode[];
  readonly escortComposition: readonly NonBossEnemyKind[];
  readonly reinforcementComposition: readonly NonBossEnemyKind[];
  readonly reinforcementSchedule: readonly number[];
  readonly baseDropInterval: number;
  readonly expectedStartPower: number;
  readonly expectedBossPower: number;
  readonly clearRepairHp: number;
  readonly postSectorQuietSec: number;
}

const UNIT_CODE: Record<string, NonBossEnemyKind> = {
  V: 'humvee',
  T: 'tank',
  U: 'turret',
  C: 'chopper',
  J: 'fighter_jet',
  B: 'boom_truck',
  F: 'sky_frigate',
  A: 'assault_corvette',
  S: 'scout_mech',
  M: 'medium_mech',
  H: 'heavy_mech',
  P: 'prism_tank',
};

function decodeFleet(code: string): readonly NonBossEnemyKind[] {
  return code.split('').map((c) => UNIT_CODE[c] ?? 'tank');
}

const ELITE_TABLES: Record<EliteTierCode, readonly EliteSpawnNode[]> = {
  E1: [{ ratio: 0.32, units: ['heavy_mech'] }, { ratio: 0.72, units: ['heavy_mech'] }],
  E2: [{ ratio: 0.32, units: ['heavy_mech'] }, { ratio: 0.72, units: ['prism_tank'] }],
  E3: [{ ratio: 0.24, units: ['heavy_mech'] }, { ratio: 0.50, units: ['prism_tank'] }, { ratio: 0.78, units: ['heavy_mech'] }],
  E4: [{ ratio: 0.24, units: ['heavy_mech'] }, { ratio: 0.50, units: ['heavy_mech', 'prism_tank'] }, { ratio: 0.78, units: ['prism_tank'] }],
  E5: [
    { ratio: 0.18, units: ['heavy_mech'] },
    { ratio: 0.39, units: ['prism_tank'] },
    { ratio: 0.60, units: ['heavy_mech', 'prism_tank'] },
    { ratio: 0.81, units: ['heavy_mech'] },
  ],
  E6: [
    { ratio: 0.18, units: ['heavy_mech'] },
    { ratio: 0.39, units: ['heavy_mech', 'prism_tank'] },
    { ratio: 0.60, units: ['prism_tank'] },
    { ratio: 0.81, units: ['heavy_mech', 'prism_tank'] },
  ],
};

interface AnchorRow {
  readonly targetDestruction: number;
  readonly minPreBossSec: number;
  readonly enemyHpMult: number;
  readonly escortHpMult: number;
  readonly buildingHpMult: number;
  readonly enemyDmgMult: number;
  readonly bossDmgMult: number;
  readonly bossHp: number;
  readonly bossTier: BossTier;
  readonly spawnInterval: number;
  readonly timeRampRate: number;
  readonly maxNonBossEnemies: number;
  readonly eliteCode: EliteTierCode;
  readonly escorts: string;
  readonly reinforce: string;
  readonly baseDropInterval: number;
  readonly expectedBossPower: number;
}

/** V2.0 12-district sawtooth anchor curve calibrated for Vault/Spire POIs, Boss Core Showers & 3-Serpent mutations */
const ANCHORS: readonly AnchorRow[] = [
  // D1 (S1 Mk.I — Ground-only ramp + Armored Dreadnought)
  { targetDestruction: 168, minPreBossSec: 55, enemyHpMult: 1.40, escortHpMult: 19.0, buildingHpMult: 1.90, enemyDmgMult: 1.45, bossDmgMult: 1.25, bossHp: 6200, bossTier: 1, spawnInterval: 1.90, timeRampRate: 0.0090, maxNonBossEnemies: 18, eliteCode: 'E1', escorts: 'TTS', reinforce: 'TS', baseDropInterval: 8.6, expectedBossPower: 750 },
  // D2 (S1 Mk.I — Air unlocks + Sky Helicarrier)
  { targetDestruction: 172, minPreBossSec: 57, enemyHpMult: 3.10, escortHpMult: 13.0, buildingHpMult: 3.50, enemyDmgMult: 2.55, bossDmgMult: 1.90, bossHp: 14200, bossTier: 1, spawnInterval: 1.78, timeRampRate: 0.0090, maxNonBossEnemies: 20, eliteCode: 'E2', escorts: 'FAJJ', reinforce: 'CJ', baseDropInterval: 9.2, expectedBossPower: 1250 },
  // D3 (S1 Mk.I — Boom Trucks + Kaiju Mech first climax)
  { targetDestruction: 176, minPreBossSec: 60, enemyHpMult: 5.30, escortHpMult: 12.1, buildingHpMult: 5.00, enemyDmgMult: 4.15, bossDmgMult: 3.25, bossHp: 24500, bossTier: 1, spawnInterval: 1.65, timeRampRate: 0.0095, maxNonBossEnemies: 22, eliteCode: 'E3', escorts: 'SSMC', reinforce: 'SM', baseDropInterval: 9.8, expectedBossPower: 1750 },
  // D4 (S2 Mk.II — Breaching dip + Double Boom Truck + Mk.II aura)
  { targetDestruction: 172, minPreBossSec: 56, enemyHpMult: 6.40, escortHpMult: 10.0, buildingHpMult: 6.00, enemyDmgMult: 3.95, bossDmgMult: 2.65, bossHp: 23800, bossTier: 2, spawnInterval: 1.75, timeRampRate: 0.0090, maxNonBossEnemies: 22, eliteCode: 'E2', escorts: 'TTSSH', reinforce: 'TC', baseDropInterval: 10.0, expectedBossPower: 1800 },
  // D5 (S2 Mk.II — Prism Focus Mark + Helicarrier Armada)
  { targetDestruction: 176, minPreBossSec: 59, enemyHpMult: 8.10, escortHpMult: 9.4, buildingHpMult: 7.00, enemyDmgMult: 4.55, bossDmgMult: 2.95, bossHp: 38500, bossTier: 2, spawnInterval: 1.62, timeRampRate: 0.0095, maxNonBossEnemies: 24, eliteCode: 'E3', escorts: 'FFAAJ', reinforce: 'FJ', baseDropInterval: 10.2, expectedBossPower: 2200 },
  // D6 (S2 Mk.II — Mid-game build checkpoint)
  { targetDestruction: 180, minPreBossSec: 62, enemyHpMult: 9.80, escortHpMult: 9.9, buildingHpMult: 8.00, enemyDmgMult: 5.05, bossDmgMult: 3.35, bossHp: 56000, bossTier: 2, spawnInterval: 1.50, timeRampRate: 0.0100, maxNonBossEnemies: 26, eliteCode: 'E3', escorts: 'SSMMHC', reinforce: 'MC', baseDropInterval: 10.4, expectedBossPower: 2600 },
  // D7 (S3 Mk.III — Dual Elite + Overclocked Boss Mk.III)
  { targetDestruction: 176, minPreBossSec: 58, enemyHpMult: 11.40, escortHpMult: 8.8, buildingHpMult: 9.00, enemyDmgMult: 4.80, bossDmgMult: 3.15, bossHp: 54500, bossTier: 3, spawnInterval: 1.58, timeRampRate: 0.0095, maxNonBossEnemies: 26, eliteCode: 'E4', escorts: 'TTCSMP', reinforce: 'TCM', baseDropInterval: 10.6, expectedBossPower: 2800 },
  // D8 (S3 Mk.III — Sky Armada Mk.III)
  { targetDestruction: 180, minPreBossSec: 61, enemyHpMult: 13.20, escortHpMult: 8.6, buildingHpMult: 10.00, enemyDmgMult: 5.35, bossDmgMult: 3.50, bossHp: 68000, bossTier: 3, spawnInterval: 1.46, timeRampRate: 0.0100, maxNonBossEnemies: 28, eliteCode: 'E4', escorts: 'FFAAJJH', reinforce: 'FCJ', baseDropInterval: 10.8, expectedBossPower: 3200 },
  // D9 (S3 Mk.III — Late-game Casual wall)
  { targetDestruction: 184, minPreBossSec: 64, enemyHpMult: 15.60, escortHpMult: 9.0, buildingHpMult: 11.00, enemyDmgMult: 5.85, bossDmgMult: 3.95, bossHp: 98000, bossTier: 3, spawnInterval: 1.35, timeRampRate: 0.0105, maxNonBossEnemies: 30, eliteCode: 'E5', escorts: 'SSMMCHP', reinforce: 'SMC', baseDropInterval: 11.0, expectedBossPower: 3900 },
  // D10 (S4 Ω — Omega Tier Breaching Dip)
  { targetDestruction: 180, minPreBossSec: 60, enemyHpMult: 17.20, escortHpMult: 9.4, buildingHpMult: 12.00, enemyDmgMult: 5.55, bossDmgMult: 3.65, bossHp: 95000, bossTier: 4, spawnInterval: 1.42, timeRampRate: 0.0100, maxNonBossEnemies: 30, eliteCode: 'E4', escorts: 'TTCCSMHP', reinforce: 'TCS', baseDropInterval: 11.2, expectedBossPower: 4200 },
  // D11 (S4 Ω — Omega Sky Armada)
  { targetDestruction: 184, minPreBossSec: 63, enemyHpMult: 19.20, escortHpMult: 8.2, buildingHpMult: 13.00, enemyDmgMult: 5.85, bossDmgMult: 3.85, bossHp: 112000, bossTier: 4, spawnInterval: 1.30, timeRampRate: 0.0105, maxNonBossEnemies: 32, eliteCode: 'E5', escorts: 'FFAAJJHP', reinforce: 'FCJ', baseDropInterval: 11.4, expectedBossPower: 4500 },
  // D12 (S4 Ω — Capital Finale & Endless Gateway)
  { targetDestruction: 188, minPreBossSec: 66, enemyHpMult: 21.50, escortHpMult: 8.1, buildingHpMult: 14.00, enemyDmgMult: 6.10, bossDmgMult: 4.00, bossHp: 138000, bossTier: 4, spawnInterval: 1.20, timeRampRate: 0.0110, maxNonBossEnemies: 34, eliteCode: 'E6', escorts: 'SSMMCCMHP', reinforce: 'SMC', baseDropInterval: 11.6, expectedBossPower: 4800 },
];

const ENDLESS_ESCORTS: readonly [string, string, string] = ['TTCCSMHP', 'FFAAJJHP', 'SSMMCCMHP'];
const ENDLESS_REINFORCE: readonly [string, string, string] = ['TCS', 'FCJ', 'SMC'];
const ENDLESS_ELITES: readonly [EliteTierCode, EliteTierCode, EliteTierCode] = ['E5', 'E6', 'E6'];

export function getEliteSchedule(district: number): readonly EliteSpawnNode[] {
  const safe = Math.max(1, Math.floor(Number.isFinite(district) ? district : 1));
  if (safe <= ANCHORS.length) return ELITE_TABLES[ANCHORS[safe - 1].eliteCode];
  return ELITE_TABLES[ENDLESS_ELITES[(safe - 1) % 3]];
}

export function isEliteDue(ratio: number, timeRatio: number, phase: number): boolean {
  return timeRatio >= ratio || (phase >= ratio && timeRatio >= ratio - 0.07);
}

export function getDifficultyConfig(district: number, tier: DifficultyTierId = 'easy'): DifficultyConfig {
  const safe = Math.max(1, Math.floor(Number.isFinite(district) ? district : 1));
  const sector = Math.floor((safe - 1) / 3) + 1;
  const stageInSector = ((safe - 1) % 3) as 0 | 1 | 2;
  const isSectorFinale = stageInSector === 2;
  const clearRepairHp = isSectorFinale ? 22 : 8;
  const postSectorQuietSec = safe > 1 && stageInSector === 0 ? 2.5 : 0;

  const tSpec = DIFFICULTY_TIERS[tier] ?? DIFFICULTY_TIERS.easy;
  const tierEnemyHp = tSpec.enemyHpByDistrict[Math.min(3, safe - 1)];
  const tierBldgHp = tSpec.buildingHpByDistrict[Math.min(2, safe - 1)];
  const round2 = (v: number) => Math.round(v * 100) / 100;

  if (safe <= ANCHORS.length) {
    const a = ANCHORS[safe - 1];
    const tierSpec = getBossTierSpec(a.bossTier, true);
    return {
      district: safe,
      tier: tSpec.id,
      sector,
      stageInSector,
      targetDestruction: a.targetDestruction,
      minPreBossSec: a.minPreBossSec,
      enemyHpMult: round2(a.enemyHpMult * tierEnemyHp),
      escortHpMult: a.escortHpMult,
      buildingHpMult: round2(a.buildingHpMult * tierBldgHp),
      enemyDmgMult: round2(a.enemyDmgMult * tSpec.damageMult),
      bossDmgMult: round2(a.bossDmgMult * tSpec.damageMult),
      bossHp: 100 * Math.round((a.bossHp * tierEnemyHp) / 100),
      bossTier: a.bossTier,
      shieldBreakMult: tSpec.shieldBreakMult,
      coinMult: tSpec.coinMult,
      orbitalEnabled: safe >= tSpec.orbitalUnlockDistrict,
      orbitalCooldown: tSpec.orbitalCooldown,
      orbitalBarrageEnabled: safe >= tSpec.orbitalUnlockDistrict + 1,
      orbitalBarrageCooldown: tSpec.orbitalBarrageCooldown,
      orbitalBarrageCount: safe >= tSpec.orbitalUnlockDistrict + 2 ? 3 : 2,
      orbitalSalvoStagger: tSpec.orbitalSalvoStagger,
      healSuppressRatio: tSpec.healSuppressRatio,
      spawnInterval: a.spawnInterval,
      timeRampRate: a.timeRampRate,
      maxNonBossEnemies: a.maxNonBossEnemies,
      bossReinforcementInterval: tierSpec.reinforceAt[0] ?? 10,
      eliteSchedule: ELITE_TABLES[a.eliteCode],
      escortComposition: decodeFleet(a.escorts),
      reinforcementComposition: decodeFleet(a.reinforce),
      reinforcementSchedule: tierSpec.reinforceAt,
      baseDropInterval: a.baseDropInterval,
      expectedStartPower: safe === 1 ? 200 : ANCHORS[safe - 2].expectedBossPower,
      expectedBossPower: a.expectedBossPower,
      clearRepairHp,
      postSectorQuietSec,
    };
  }

  // Endless D13+: softly-capped damage (ZERO stray-bullet oneshots!), accelerated D13-D15 HP catch-up
  // (1.12/1.09 early -> 1.06/1.07 late), escalating shieldBreak & tighter Orbital Strike cadence!
  const n = Math.min(36, safe - 12);
  const early = Math.min(n, 3);
  const late = Math.max(0, n - 3);
  const bossGrowth = Math.pow(1.12, early) * Math.pow(1.06, late);
  const enemyGrowth = Math.pow(1.09, early) * Math.pow(1.07, late);
  const tierSpec = getBossTierSpec(4, true);
  const dmgStage = [0.93, 0.975, 1][stageInSector];
  const bossDmgStage = [0.94, 0.98, 1][stageInSector];
  const hpStage = [0.92, 0.96, 1][stageInSector];
  const baseInterval = [1.34, 1.26, 1.20][stageInSector];

  return {
    district: safe,
    tier: tSpec.id,
    sector,
    stageInSector,
    targetDestruction: [180, 184, 188][stageInSector],
    minPreBossSec: [60, 63, 66][stageInSector],
    enemyHpMult: round2(21.5 * enemyGrowth * tierEnemyHp),
    escortHpMult: round2(Math.max(6.0, 8.1 / Math.pow(1.025, n))),
    buildingHpMult: round2(14.0 * Math.pow(1.025, n) * tierBldgHp),
    enemyDmgMult: round2((6.10 + 4.80 * n / (n + 24)) * dmgStage * tSpec.damageMult),
    bossDmgMult: round2((4.00 + 3.00 * n / (n + 24)) * bossDmgStage * tSpec.damageMult),
    bossHp: 100 * Math.round(1380 * bossGrowth * hpStage * tierEnemyHp),
    bossTier: 4,
    shieldBreakMult: round2(tSpec.shieldBreakMult + Math.min(0.60, 0.08 * Math.floor(n / 3))),
    coinMult: tSpec.coinMult,
    orbitalEnabled: true,
    orbitalCooldown: Math.max(18, tSpec.orbitalCooldown - n),
    orbitalBarrageEnabled: true,
    orbitalBarrageCooldown: Math.max(38, tSpec.orbitalBarrageCooldown - n),
    orbitalBarrageCount: 3,
    orbitalSalvoStagger: tSpec.orbitalSalvoStagger,
    healSuppressRatio: tSpec.healSuppressRatio,
    spawnInterval: round2(Math.max(1.12, baseInterval - 0.01 * Math.floor((n - 1) / 3))),
    timeRampRate: 0.011,
    maxNonBossEnemies: 34,
    bossReinforcementInterval: tierSpec.reinforceAt[0] ?? 9.2,
    eliteSchedule: ELITE_TABLES[ENDLESS_ELITES[stageInSector]],
    escortComposition: decodeFleet(ENDLESS_ESCORTS[stageInSector]),
    reinforcementComposition: decodeFleet(ENDLESS_REINFORCE[stageInSector]),
    reinforcementSchedule: tierSpec.reinforceAt,
    baseDropInterval: 11.6,
    expectedStartPower: 4800,
    expectedBossPower: 4800,
    clearRepairHp,
    postSectorQuietSec,
  };
}

/**
 * Smooth 3-Act District Escalation Curve (Colossatron-style Calm -> Escalation -> Siege Climax):
 * - Opening 0..16s: gentle light scout pace (~0.40 -> 0.65) so players crush buildings & forge first upgrades
 * - Mid 16..38s: steady military counterattack (~0.70 -> 1.25) introducing armor & elites
 * - Late 38..66s: full siege climax (~1.30 -> 2.05) building directly into the Boss Flagship entrance
 */
export function getContinuousSpawnRate(
  elapsed: number,
  destructionRatio: number,
  cfg: DifficultyConfig,
  directorRate = 1,
): number {
  const t = Math.max(0, Math.min(elapsed, cfg.minPreBossSec));
  const timeP = t / Math.max(1, cfg.minPreBossSec);
  const p = Math.max(0, Math.min(1, destructionRatio));
  const phaseRate = 0.36 + (0.92 + cfg.timeRampRate * 12) * Math.pow(timeP, 1.35) + 0.56 * p;
  return phaseRate * directorRate;
}

/** Dual-condition Boss trigger: min pre-Boss battle time + destruction progress (hard cap 75s) */
export function shouldSpawnBoss(elapsed: number, destruction: number, cfg: DifficultyConfig): boolean {
  if (elapsed < cfg.minPreBossSec) return false;
  if (elapsed >= 75) return true;
  const overtime = elapsed - cfg.minPreBossSec;
  const requiredRatio = Math.max(0.60, 1 - overtime * 0.02);
  return destruction >= cfg.targetDestruction * requiredRatio;
}

/** Dedicated Boss Escort HP formula (keeps escorts alive 5–10s so dismantling formations matters!) */
export function getEscortHp(kind: NonBossEnemyKind, cfg: DifficultyConfig, escortHpScale = 1): number {
  const baseHp = ENEMY_SPECS[kind].baseHp;
  const formationHp = 80 + 0.18 * (baseHp - 100);
  return Math.max(60, Math.round(formationHp * cfg.enemyHpMult * cfg.escortHpMult * Math.max(1, escortHpScale)));
}

export interface LongSerpentAdaptiveScales {
  readonly bossHpScale: number;
  readonly enemyHpScale: number;
  readonly escortHpScale: number;
}

/**
 * D13+ Endless Long-Serpent Adaptive HP (ONLY scales enemy/Boss HP, ZERO damage increase!):
 * - D1..D12 or <=35 segments: strictly 1.0x (never penalizes normal progression or low-star long snakes)
 * - D13+ & >35 segments: scales smoothly by both extra length and ★2/★3 star density (up to +75% Boss / +25% Enemy / +15% Escort)
 */
export function computeLongSerpentAdaptiveScales(
  district: number,
  segments: ReadonlyArray<{ tier: CoreTier }>,
): LongSerpentAdaptiveScales {
  const len = segments.length;
  if (district <= 12 || len <= 35) {
    return { bossHpScale: 1, enemyHpScale: 1, escortHpScale: 1 };
  }
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const lengthFactor = clamp01((len - 35) / 50);
  let t2 = 0;
  let t3 = 0;
  for (const s of segments) {
    if (s.tier === 2) t2 += 1;
    else if (s.tier === 3) t3 += 1;
  }
  const starFactor = clamp01((t2 + 2 * t3) / Math.max(1, len * 1.34));
  const districtFactor = clamp01((district - 12) / 3);
  const power = lengthFactor * starFactor * districtFactor;
  return {
    bossHpScale: Number((1 + 0.75 * power).toFixed(4)),
    enemyHpScale: Number((1 + 0.25 * power).toFixed(4)),
    escortHpScale: Number((1 + 0.15 * power).toFixed(4)),
  };
}

export interface BossFormationPlan {
  readonly archetypes: readonly BossArchetype[];
  readonly perBossHpRatio: number;
  readonly label: string;
}

/**
 * Multi-Boss Fleet Progression Plan across Industrial / Cyber / Alien biomes:
 * - D1..D8 & D10..D11: Classic Single Flagship (100% HP)
 * - D9 & D12 Sector Finales: Twin Mixed Boss Armada (62% HP each, 124% total)
 * - D13..D17 Endless: Alternates Twin Same-Type (e.g. 2x Helicarrier) & Twin Mixed (62% HP each)
 * - D18+ Deep Endless: Triple Ultimate Armada (3x Same-Type or 3-Way Mixed, 46% HP each, 138% total)
 */
export function getBossFormationPlan(district: number, theme: ThemeId, fallbackSingle: BossArchetype): BossFormationPlan {
  const d = Math.max(1, Math.floor(district));
  if (d <= 8 || d === 10 || d === 11) {
    return { archetypes: [fallbackSingle], perBossHpRatio: 1, label: '' };
  }
  const mixedDuo: Record<ThemeId, readonly BossArchetype[]> = {
    industrial: ['helicarrier', 'kaiju_mech'],
    cyber: ['cyber_carrier', 'cyber_arbiter'],
    alien: ['alien_leviathan', 'alien_matriarch'],
  };
  if (d === 9 || d === 12) {
    return { archetypes: mixedDuo[theme], perBossHpRatio: 0.62, label: '双旗舰联合舰队' };
  }
  if (d <= 17) {
    const idx = d - 13;
    if (idx % 2 === 0) {
      const twinPools: Record<ThemeId, ReadonlyArray<readonly BossArchetype[]>> = {
        industrial: [['helicarrier', 'helicarrier'], ['kaiju_mech', 'kaiju_mech'], ['dreadnought', 'dreadnought']],
        cyber: [['cyber_carrier', 'cyber_carrier'], ['cyber_arbiter', 'cyber_arbiter']],
        alien: [['alien_leviathan', 'alien_leviathan'], ['alien_matriarch', 'alien_matriarch']],
      };
      const pool = twinPools[theme];
      return { archetypes: pool[Math.floor(idx / 2) % pool.length], perBossHpRatio: 0.62, label: '双同型旗舰编队' };
    }
    return { archetypes: mixedDuo[theme], perBossHpRatio: 0.62, label: '双旗舰混编舰队' };
  }
  // D18+ Deep Endless: Triple Boss Armada (alternating triple same-type & triple mixed!)
  const idx3 = d - 18;
  const triplePools: Record<ThemeId, ReadonlyArray<{ archetypes: readonly BossArchetype[]; label: string }>> = {
    industrial: [
      { archetypes: ['helicarrier', 'helicarrier', 'helicarrier'], label: '三母舰空天舰队' },
      { archetypes: ['helicarrier', 'kaiju_mech', 'dreadnought'], label: '海陆空三巨头联军' },
      { archetypes: ['kaiju_mech', 'kaiju_mech', 'helicarrier'], label: '双天罚护航编队' },
    ],
    cyber: [
      { archetypes: ['cyber_carrier', 'cyber_carrier', 'cyber_carrier'], label: '三棱镜矩阵舰队' },
      { archetypes: ['cyber_carrier', 'cyber_carrier', 'cyber_arbiter'], label: '星网三核联军' },
      { archetypes: ['cyber_arbiter', 'cyber_arbiter', 'cyber_carrier'], label: '双仲裁突袭舰队' },
    ],
    alien: [
      { archetypes: ['alien_leviathan', 'alien_leviathan', 'alien_leviathan'], label: '三母体虫群天灾' },
      { archetypes: ['alien_leviathan', 'alien_leviathan', 'alien_matriarch'], label: '双巢皇虫族联军' },
      { archetypes: ['alien_matriarch', 'alien_matriarch', 'alien_leviathan'], label: '双晶蝎猎杀编队' },
    ],
  };
  const pool = triplePools[theme];
  const pick = pool[idx3 % pool.length];
  return { archetypes: pick.archetypes, perBossHpRatio: 0.46, label: pick.label };
}

/**
 * Computes per-Boss HP combining Multi-Boss split, Long-Serpent Adaptive HP, and deep-endless
 * total-fleet HP soft ceiling (empirically calibrated so ★2 & ★3 long builds both clear in ~20–38s!).
 */
export function computeScaledBossHp(
  baseSingleBossHp: number,
  bossCount: number,
  perBossHpRatio: number,
  adaptiveBossScale: number,
  playerOffensePower: number,
  district: number,
): number {
  const count = Math.max(1, bossCount);
  const splitFleetBase = baseSingleBossHp * count * perBossHpRatio;
  let fleetHp = splitFleetBase * Math.max(1, adaptiveBossScale);
  if (district >= 13 && (count >= 2 || district >= 18)) {
    const powerCap = Math.max(4800, playerOffensePower) * 60;
    const floor = Math.min(splitFleetBase, 180000 * count);
    fleetHp = Math.min(fleetHp, Math.max(floor, powerCap));
  }
  return Math.max(1000, Math.round(fleetHp / count / 100) * 100);
}

/** Anti-oneshot sliding window damage cap (max 28% single hit, max 45% within any 0.60s window) */
export function capIncomingDamage(
  rawDamage: number,
  baseHp: number,
  now: number,
  history: DamageWindow[],
): number {
  if (rawDamage <= 0 || baseHp <= 0) return 0;
  while (history.length > 0 && now - history[0].t >= 0.60 - 1e-9) {
    history.shift();
  }
  let recent = 0;
  for (let i = 0; i < history.length; i += 1) recent += history[i].amount;
  const applied = Math.max(0, Math.min(rawDamage, baseHp * 0.28, baseHp * 0.45 - recent));
  if (applied > 0) history.push({ t: now, amount: applied });
  return applied;
}

/** Legacy helper preserved for backward compatibility */
export function getDistrictPhaseRate(destructionRatio: number): number {
  const p = Math.max(0, Math.min(1, destructionRatio));
  return 0.78 + 0.52 * p;
}

export interface SquadWeights {
  humvee_3: number;
  turret_humvee: number;
  chopper_tank: number;
  fighter_pair: number;
  tank_boom: number;
  double_boom: number;
}

export const HIGH_THREAT_SQUADS: readonly TacticalSquadId[] = [
  'chopper_tank',
  'fighter_pair',
  'tank_boom',
  'double_boom',
];

export const BASE_SQUADS: readonly TacticalSquadId[] = ['humvee_3', 'turret_humvee'];

export function getSquadWeights(district: number, highThreatShift = 0): SquadWeights {
  const d = Math.max(1, Math.floor(district));
  const raw: SquadWeights =
    d === 1
      ? { humvee_3: 0.65, turret_humvee: 0.35, chopper_tank: 0, fighter_pair: 0, tank_boom: 0, double_boom: 0 }
      : d === 2
        ? { humvee_3: 0.35, turret_humvee: 0.25, chopper_tank: 0.25, fighter_pair: 0.15, tank_boom: 0, double_boom: 0 }
        : d === 3
          ? { humvee_3: 0.25, turret_humvee: 0.18, chopper_tank: 0.18, fighter_pair: 0.14, tank_boom: 0.25, double_boom: 0 }
          : d === 4
            ? { humvee_3: 0.22, turret_humvee: 0.18, chopper_tank: 0.14, fighter_pair: 0.14, tank_boom: 0.20, double_boom: 0.12 }
            : d <= 6
              ? { humvee_3: 0.16, turret_humvee: 0.14, chopper_tank: 0.18, fighter_pair: 0.12, tank_boom: 0.22, double_boom: 0.18 }
              : { humvee_3: 0.12, turret_humvee: 0.10, chopper_tank: 0.18, fighter_pair: 0.12, tank_boom: 0.25, double_boom: 0.23 };

  if (highThreatShift === 0 || d === 1) return raw;
  const unlockedHigh = HIGH_THREAT_SQUADS.filter((k) => raw[k] > 0);
  if (unlockedHigh.length === 0) return raw;

  const out: SquadWeights = { ...raw };
  const baseSum = out.humvee_3 + out.turret_humvee;
  const highSum = unlockedHigh.reduce((s, k) => s + out[k], 0);
  const clampedShift = Math.max(-highSum * 0.5, Math.min(baseSum * 0.65, highThreatShift));
  if (baseSum > 0) {
    for (const k of BASE_SQUADS) out[k] = Math.max(0.02, out[k] - clampedShift * (out[k] / baseSum));
  }
  if (highSum > 0) {
    for (const k of unlockedHigh) out[k] = Math.max(0.02, out[k] + clampedShift * (out[k] / highSum));
  }
  const total = out.humvee_3 + out.turret_humvee + out.chopper_tank + out.fighter_pair + out.tank_boom + out.double_boom;
  if (total > 0) {
    out.humvee_3 /= total;
    out.turret_humvee /= total;
    out.chopper_tank /= total;
    out.fighter_pair /= total;
    out.tank_boom /= total;
    out.double_boom /= total;
  }
  return out;
}

export function isAirUnitUnlocked(district: number): boolean {
  return district >= 2;
}

export function getUnlockedFallbackUnit(district: number): NonBossEnemyKind {
  return isAirUnitUnlocked(district) ? 'chopper' : 'humvee';
}

export interface ShieldDamageResult {
  absorbed: number;
  shieldLoss: number;
  hpDamage: number;
}

export function computeShieldDamage(
  rawDamage: number,
  currentShield: number,
  shieldBreak = 1,
  shieldPierce = 0,
): ShieldDamageResult {
  if (rawDamage <= 0) return { absorbed: 0, shieldLoss: 0, hpDamage: 0 };
  if (currentShield <= 0) return { absorbed: 0, shieldLoss: 0, hpDamage: rawDamage };
  const k = Math.max(1, shieldBreak);
  const q = Math.max(0, Math.min(0.95, shieldPierce));
  const absorbed = Math.min(currentShield / k, rawDamage * (1 - q));
  const shieldLoss = Math.min(currentShield, absorbed * k);
  const hpDamage = Math.max(0, rawDamage - absorbed);
  return { absorbed, shieldLoss, hpDamage };
}

export function getBossPartWorldPosition(boss: Pick<Enemy, 'x' | 'y' | 'angle'>, part: Pick<BossComponent, 'offsetX' | 'offsetY'>): { x: number; y: number } {
  const rot = boss.angle - Math.PI / 2;
  const cosH = Math.cos(rot);
  const sinH = Math.sin(rot);
  return {
    x: boss.x + part.offsetX * cosH - part.offsetY * sinH,
    y: boss.y + part.offsetX * sinH + part.offsetY * cosH,
  };
}

const BOSS_PART_PRIORITY: readonly BossPartKey[] = [
  'left_claw',
  'right_gatling',
  'flight_deck',
  'cannon',
  'missile_rack',
  'turbine_fl',
  'turbine_fr',
  'armor',
  'reactor',
];

export function pickPriorityBossPart(boss: Enemy): BossComponent | undefined {
  const parts = boss.bossParts;
  if (!parts || parts.length === 0) return undefined;
  for (const key of BOSS_PART_PRIORITY) {
    const found = parts.find((p) => p.key === key && !p.destroyed);
    if (found) return found;
  }
  return parts.find((p) => !p.destroyed);
}
