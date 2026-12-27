import { createMigrationPipeline, type VersionedSave } from '@rgc/game-kit/core';
import { isStartSectorUnlocked, normalizeArmory, type ArmorySave, type StartSector } from './data/armory';
import type { SerpentId } from './data/serpents';
import { META_COSTS } from './data/metaTech';
import type { RunEconomySnapshot } from './systems/RunEconomy';
import type { PersonalShieldSource, ControlMode, CoreColor, CoreTier, DifficultyTierId, MetaLevels, QuickDockPolicy, TacticalTech, ThemeId } from './types';

export type { ArmorySave, StartSector } from './data/armory';

export interface ActiveRunSegmentSnapshot {
  color: CoreColor;
  tier: CoreTier;
  hp: number;
  maxHp: number;
  shieldHp: number;
  shieldTimer: number;
  shieldSource?: PersonalShieldSource;
  domeHp?: number;
  domeTimer?: number;
  domeCooldown?: number;
  orbitalOverloadTimer?: number;
  regenPool?: number;
  regenTimer?: number;
  healSuppressTimer?: number;
}

export interface ActiveRunSnapshot {
  version: 1;
  savedAt: number;
  runSeed: number;
  district: number;
  difficultyTier: DifficultyTierId;
  themeId: ThemeId;
  activeSerpent: SerpentId;
  destruction: number;
  destructionTarget: number;
  districtElapsedSec: number;
  score: number;
  elapsedSec: number;
  lastRunCoins: number;
  headCoreHp: number;
  headShieldHp: number;
  headShieldTimer: number;
  headRegenPool?: number;
  headRegenTimer?: number;
  headHealSuppressTimer?: number;
  segments: ActiveRunSegmentSnapshot[];
  runBossesDefeated: number;
  runMerges: number;
  runMaxChain: number;
  totalBuildingsDestroyed: number;
  reviveUsed: boolean;
  ambientShieldPity?: number;
  economy: RunEconomySnapshot;
}

export interface GameSaveV1 extends VersionedSave {
  schemaVersion: 1;
  bestScore: number;
  bestDistrict: number;
  coins: number;
  totalRuns: number;
  upgrades: { armor: number; supply: number; bounty: number };
  activeTheme: ThemeId;
  unlockedThemes: ThemeId[];
  themeAdProgress: Record<ThemeId, number>;
  controlMode: ControlMode;
}

export interface UserSettings {
  quickDockPolicy?: QuickDockPolicy;
  bgmVolume: number;
  sfxVolume: number;
  vibration: boolean;
}

export interface GameSaveV2 extends Omit<GameSaveV1, 'schemaVersion' | 'upgrades'> {
  schemaVersion: 2;
  shieldMigrated?: boolean;
  armory?: ArmorySave;
  purpleEverCrafted?: boolean;
  selectedStartDistrict?: StartSector;
  activeSerpent?: SerpentId;
  unlockedSerpents?: SerpentId[];
  serpentAdProgress?: Record<SerpentId, number>;
  upgrades: MetaLevels;
  tech: TacticalTech;
  settings: UserSettings;
  tutorialCompleted: boolean;
  activeRun?: ActiveRunSnapshot | null;
  revision: number;
}

function createDefaultV1(): GameSaveV1 {
  return {
    schemaVersion: 1,
    bestScore: 0,
    bestDistrict: 1,
    coins: 0,
    totalRuns: 0,
    upgrades: { armor: 0, supply: 0, bounty: 0 },
    activeTheme: 'industrial',
    unlockedThemes: ['industrial'],
    themeAdProgress: { industrial: 0, cyber: 0, alien: 0 },
    controlMode: 'auto_cruise',
  };
}

export function createDefaultSave(): GameSaveV2 {
  return {
    schemaVersion: 2,
    activeSerpent: 'industrial',
    unlockedSerpents: ['industrial'],
    serpentAdProgress: { industrial: 0, cyber: 0, alien: 0 },
    shieldMigrated: true,
    armory: normalizeArmory(),
    purpleEverCrafted: false,
    selectedStartDistrict: 1,
    bestScore: 0,
    bestDistrict: 1,
    coins: 0,
    totalRuns: 0,
    upgrades: { armor: 0, overclock: 0, supply: 0, bounty: 0 },
    tech: { starter: false, forge: false, repair: false, hunter: false },
    activeTheme: 'industrial',
    unlockedThemes: ['industrial'],
    themeAdProgress: { industrial: 0, cyber: 0, alien: 0 },
    controlMode: 'auto_cruise',
    settings: { bgmVolume: 1, sfxVolume: 1, vibration: true, quickDockPolicy: 'expand' },
    tutorialCompleted: false,
    revision: 0,
  };
}

function finiteRatio(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, Math.round(value * 100) / 100)) : fallback;
}

function finiteInt(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
}

function normalizeTheme(value: unknown): ThemeId {
  if (value === 'tokusatsu' || value === 'alien') return 'alien';
  if (value === 'cyber') return 'cyber';
  return 'industrial';
}

const VALID_COLORS = new Set<CoreColor>(['red', 'yellow', 'blue', 'orange', 'green', 'purple', 'shield']);
const VALID_TIERS = new Set<DifficultyTierId>(['easy', 'normal', 'hard', 'hell']);

function bounded(value: unknown, max: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : undefined;
}

// Convert before validation so a legacy shield cannot trigger primary mixing.
function migrateArmory(raw: unknown) {
  if (!raw || typeof raw !== 'object') return raw;
  const a = raw as Partial<ArmorySave>;
  const convert = (s: unknown) => s && typeof s === 'object' && 'color' in s && s.color === 'blue'
    ? { ...s, color: 'shield' } : s;
  const chain = (v: unknown) => Array.isArray(v) ? v.map(convert) : v;
  return { ...a, slots: chain(a.slots), pendingCore: convert(a.pendingCore),
    presets: Array.isArray(a.presets) ? a.presets.map(chain) : undefined };
}

function sanitizeActiveRun(raw: unknown, legacy: boolean): ActiveRunSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const headCoreHp = typeof r.headCoreHp === 'number' && Number.isFinite(r.headCoreHp) ? r.headCoreHp : 0;
  if (headCoreHp <= 0) return null;
  if (!Array.isArray(r.segments) || r.segments.length === 0) return null;
  const segments: ActiveRunSegmentSnapshot[] = [];
  for (const item of r.segments.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    if (!VALID_COLORS.has(s.color as CoreColor)) continue;
    const tier: CoreTier = s.tier === 3 ? 3 : s.tier === 2 ? 2 : 1;
    const maxHp = Math.max(10, finiteInt(s.maxHp, 100, 10, 100000));
    const hp = Math.max(1, Math.min(maxHp, typeof s.hp === 'number' && Number.isFinite(s.hp) ? s.hp : maxHp));
    const shieldHp = typeof s.shieldHp === 'number' && Number.isFinite(s.shieldHp) ? Math.max(0, Math.min(5000, s.shieldHp)) : 0;
    const shieldTimer = typeof s.shieldTimer === 'number' && Number.isFinite(s.shieldTimer) ? Math.max(0, Math.min(30, s.shieldTimer)) : 0;
    const color = legacy && s.color === 'blue' ? 'shield' : s.color as CoreColor;
    const forge = s.shieldSource === 'forge';
    segments.push({
      color, tier, hp, maxHp, shieldHp: forge ? shieldHp : 0, shieldTimer: forge ? shieldTimer : 0,
      shieldSource: forge ? 'forge' : undefined,
      regenPool: bounded(s.regenPool, maxHp * 0.1), regenTimer: bounded(s.regenTimer, 3),
      healSuppressTimer: bounded(s.healSuppressTimer, 4.5),
      orbitalOverloadTimer: color === 'shield' ? bounded(s.orbitalOverloadTimer, 6) : undefined,
      domeHp: bounded(s.domeHp, 322), domeTimer: bounded(s.domeTimer, 2.85),
      domeCooldown: bounded(s.domeCooldown, 2.8),
    });
  }
  if (segments.length === 0) return null;
  const rawEco = r.economy && typeof r.economy === 'object' ? r.economy as Record<string, unknown> : {};
  const rawStats = rawEco.currentStats && typeof rawEco.currentStats === 'object' ? rawEco.currentStats as Record<string, unknown> : {};
  const rawSettle = rawEco.settlement && typeof rawEco.settlement === 'object' ? rawEco.settlement as Record<string, unknown> : {};
  const district = finiteInt(r.district, 1, 1, 999);
  const difficultyTier: DifficultyTierId = VALID_TIERS.has(r.difficultyTier as DifficultyTierId) ? r.difficultyTier as DifficultyTierId : 'easy';
  const coinMult = typeof rawEco.difficultyCoinMult === 'number' && Number.isFinite(rawEco.difficultyCoinMult)
    ? Math.max(1, Math.min(5, rawEco.difficultyCoinMult))
    : 1;
  return {
    version: 1,
    savedAt: finiteInt(r.savedAt, Date.now(), 0),
    runSeed: finiteInt(r.runSeed, 1337, 1),
    district,
    difficultyTier,
    themeId: normalizeTheme(r.themeId),
    activeSerpent: normalizeTheme(r.activeSerpent),
    destruction: Math.max(0, typeof r.destruction === 'number' && Number.isFinite(r.destruction) ? r.destruction : 0),
    destructionTarget: Math.max(10, finiteInt(r.destructionTarget, 168, 10, 10000)),
    districtElapsedSec: Math.max(0, typeof r.districtElapsedSec === 'number' && Number.isFinite(r.districtElapsedSec) ? r.districtElapsedSec : 0),
    score: finiteInt(r.score, 0, 0),
    elapsedSec: Math.max(0, typeof r.elapsedSec === 'number' && Number.isFinite(r.elapsedSec) ? r.elapsedSec : 0),
    lastRunCoins: finiteInt(r.lastRunCoins, 0, 0),
    headCoreHp: Math.max(1, headCoreHp),
    headRegenPool: bounded(r.headRegenPool, 10000), headRegenTimer: bounded(r.headRegenTimer, 3),
    headHealSuppressTimer: bounded(r.headHealSuppressTimer, 4.5),
    headShieldHp: !legacy && typeof r.headShieldHp === 'number' && Number.isFinite(r.headShieldHp) ? Math.max(0, r.headShieldHp) : 0,
    headShieldTimer: !legacy && typeof r.headShieldTimer === 'number' && Number.isFinite(r.headShieldTimer) ? Math.max(0, Math.min(30, r.headShieldTimer)) : 0,
    segments,
    runBossesDefeated: finiteInt(r.runBossesDefeated, 0, 0),
    runMerges: finiteInt(r.runMerges, 0, 0),
    runMaxChain: finiteInt(r.runMaxChain, 0, 0),
    totalBuildingsDestroyed: finiteInt(r.totalBuildingsDestroyed, 0, 0),
    reviveUsed: r.reviveUsed === true,
    ambientShieldPity: finiteInt(r.ambientShieldPity, 0, 0, 12),
    economy: {
      committedDistrictBaseCoins: finiteInt(rawEco.committedDistrictBaseCoins, 0, 0),
      bonusLootCoins: finiteInt(rawEco.bonusLootCoins, 0, 0),
      currentDistrict: finiteInt(rawEco.currentDistrict, district, 1, 999),
      difficultyCoinMult: coinMult,
      currentStats: {
        buildings: finiteInt(rawStats.buildings, 0, 0),
        regularKills: finiteInt(rawStats.regularKills, 0, 0),
        eliteKills: finiteInt(rawStats.eliteKills, 0, 0),
        firstEscortCleared: rawStats.firstEscortCleared === true,
        bossKilled: rawStats.bossKilled === true,
      },
      settlement: {
        baseCoinsEarned: finiteInt(rawSettle.baseCoinsEarned, 0, 0),
        creditedCoins: finiteInt(rawSettle.creditedCoins, 0, 0),
        runCountRecorded: rawSettle.runCountRecorded === true,
        starterGuaranteeAwarded: rawSettle.starterGuaranteeAwarded === true,
      },
    },
  };
}

function sanitizeThemeState(
  raw: Record<string, unknown>,
  defaults: Pick<GameSaveV1, 'activeTheme'>,
): Pick<GameSaveV1, 'activeTheme' | 'unlockedThemes' | 'themeAdProgress'> {
  const progress = raw.themeAdProgress && typeof raw.themeAdProgress === 'object'
    ? raw.themeAdProgress as Record<string, unknown>
    : {};
  const unlocked = new Set<ThemeId>(['industrial']);
  if (Array.isArray(raw.unlockedThemes)) {
    for (const value of raw.unlockedThemes) unlocked.add(normalizeTheme(value));
  }
  const cyber = finiteInt(progress.cyber, 0, 0, 3);
  const alien = Math.max(finiteInt(progress.alien, 0, 0, 3), finiteInt(progress.tokusatsu, 0, 0, 3));
  if (cyber >= 3) unlocked.add('cyber');
  if (alien >= 3) unlocked.add('alien');
  const selected = normalizeTheme(raw.activeTheme);
  return {
    activeTheme: unlocked.has(selected) ? selected : defaults.activeTheme,
    unlockedThemes: Array.from(unlocked),
    themeAdProgress: { industrial: 0, cyber, alien },
  };
}

type LegacyUpgradeKey = 'armor' | 'supply' | 'bounty';
const V1_COSTS: Record<LegacyUpgradeKey, (lv: number) => number> = {
  armor: (lv) => 80 + 35 * lv * lv,
  supply: (lv) => 100 + 45 * lv,
  bounty: (lv) => 120 + 55 * lv,
};

export function getLegacyUpgradeRefund(key: LegacyUpgradeKey, level: number): number {
  const safe = Math.max(0, Math.min(8, Math.floor(level)));
  let oldTotal = 0;
  let newTotal = 0;
  for (let lv = 1; lv <= safe; lv += 1) {
    oldTotal += V1_COSTS[key](lv);
    newTotal += META_COSTS[key][lv - 1];
  }
  return Math.max(0, oldTotal - newTotal);
}

function sanitizeV1(raw: Record<string, unknown>): GameSaveV1 {
  const defaults = createDefaultV1();
  const rawUpgrades = raw.upgrades && typeof raw.upgrades === 'object' ? raw.upgrades as Record<string, unknown> : {};
  const themeState = sanitizeThemeState(raw, defaults);
  return {
    schemaVersion: 1,
    bestScore: finiteInt(raw.bestScore, 0),
    bestDistrict: finiteInt(raw.bestDistrict, 1, 1),
    coins: finiteInt(raw.coins, 0),
    totalRuns: finiteInt(raw.totalRuns, 0),
    upgrades: {
      armor: finiteInt(rawUpgrades.armor, 0, 0, 8),
      supply: finiteInt(rawUpgrades.supply, 0, 0, 8),
      bounty: finiteInt(rawUpgrades.bounty, 0, 0, 8),
    },
    ...themeState,
    controlMode: raw.controlMode === 'manual' ? 'manual' : 'auto_cruise',
  };
}

function upgradeV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const old = sanitizeV1(raw);
  const refund =
    getLegacyUpgradeRefund('armor', old.upgrades.armor)
    + getLegacyUpgradeRefund('supply', old.upgrades.supply)
    + getLegacyUpgradeRefund('bounty', old.upgrades.bounty);
  return {
    ...old,
    schemaVersion: 2,
    coins: Math.min(Number.MAX_SAFE_INTEGER, old.coins + refund),
    upgrades: { ...old.upgrades, overclock: 0 },
    tech: { starter: false, forge: false, repair: false, hunter: false },
    settings: { bgmVolume: 1, sfxVolume: 1, vibration: true, quickDockPolicy: 'expand' },
    tutorialCompleted: old.totalRuns > 0,
    revision: 0,
  };
}

export const migrateGameSave = createMigrationPipeline<GameSaveV2>({
  currentVersion: 2,
  createDefault: createDefaultSave,
  migrations: {
    1: upgradeV1ToV2,
  },
  sanitize: (raw, defaults) => {
    const rawUpgrades = raw.upgrades && typeof raw.upgrades === 'object' ? raw.upgrades as Record<string, unknown> : {};
    const rawTech = raw.tech && typeof raw.tech === 'object' ? raw.tech as Record<string, unknown> : {};
    const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings as Record<string, unknown> : {};
    const themeState = sanitizeThemeState(raw, defaults);
    const rawSerpProg = raw.serpentAdProgress && typeof raw.serpentAdProgress === 'object'
      ? raw.serpentAdProgress as Record<string, unknown>
      : {};
    const serpCyberAds = finiteInt(rawSerpProg.cyber, 0, 0, 3);
    const serpAlienAds = finiteInt(rawSerpProg.alien, 0, 0, 3);
    const unlockedSerpentsSet = new Set<SerpentId>(['industrial', ...themeState.unlockedThemes]);
    if (Array.isArray(raw.unlockedSerpents)) {
      for (const value of raw.unlockedSerpents) unlockedSerpentsSet.add(normalizeTheme(value));
    }
    if (serpCyberAds >= 3) unlockedSerpentsSet.add('cyber');
    if (serpAlienAds >= 3) unlockedSerpentsSet.add('alien');
    const unlockedSerpents = Array.from(unlockedSerpentsSet);
    const activeSerpent: SerpentId = unlockedSerpents.find(id => id === raw.activeSerpent) ?? themeState.activeTheme;
    const legacy = raw.shieldMigrated !== true;
    const armory = normalizeArmory(legacy ? migrateArmory(raw.armory) : raw.armory);
    const bestDistrict = finiteInt(raw.bestDistrict, defaults.bestDistrict, 1);
    const policy = rawSettings.quickDockPolicy;
    const totalRuns = finiteInt(raw.totalRuns, defaults.totalRuns);
    return {
      schemaVersion: 2,
      bestScore: finiteInt(raw.bestScore, defaults.bestScore),
      bestDistrict,
      armory, shieldMigrated: true,
      purpleEverCrafted: raw.purpleEverCrafted === true || armory.purpleUnlocked,
      selectedStartDistrict: isStartSectorUnlocked(raw.selectedStartDistrict, bestDistrict) ? raw.selectedStartDistrict : 1,
      coins: finiteInt(raw.coins, defaults.coins),
      totalRuns,
      upgrades: {
        armor: finiteInt(rawUpgrades.armor, defaults.upgrades.armor, 0, 8),
        overclock: finiteInt(rawUpgrades.overclock, defaults.upgrades.overclock, 0, 8),
        supply: finiteInt(rawUpgrades.supply, defaults.upgrades.supply, 0, 8),
        bounty: finiteInt(rawUpgrades.bounty, defaults.upgrades.bounty, 0, 8),
      },
      tech: {
        starter: rawTech.starter === true,
        forge: rawTech.forge === true,
        repair: rawTech.repair === true,
        hunter: rawTech.hunter === true,
      },
      settings: {
        bgmVolume: finiteRatio(rawSettings.bgmVolume, defaults.settings.bgmVolume),
        sfxVolume: finiteRatio(rawSettings.sfxVolume, defaults.settings.sfxVolume),
        vibration: rawSettings.vibration !== false,
        // Legacy V2 settings keep their original shape until the next engine save.
        ...(policy === undefined ? {} : { quickDockPolicy: policy === 'merge' || policy === 'free_mix' ? policy : 'expand' }),
      },
      tutorialCompleted: typeof raw.tutorialCompleted === 'boolean' ? raw.tutorialCompleted : totalRuns > 0,
      ...(raw.activeRun === undefined ? {} : { activeRun: sanitizeActiveRun(raw.activeRun, legacy) }),
      ...themeState,
      activeSerpent,
      unlockedSerpents,
      serpentAdProgress: { industrial: 0, cyber: serpCyberAds, alien: serpAlienAds },
      controlMode: raw.controlMode === 'manual' ? 'manual' : 'auto_cruise',
      revision: finiteInt(raw.revision, defaults.revision),
    };
  },
});
