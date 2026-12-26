import { createMigrationPipeline, type VersionedSave } from '@rgc/game-kit/core';
import { isStartSectorUnlocked, normalizeArmory, type ArmorySave, type StartSector } from './data/armory';
import type { SerpentId } from './data/serpents';
import { META_COSTS } from './data/metaTech';
import type { ControlMode, MetaLevels, QuickDockPolicy, TacticalTech, ThemeId } from './types';

export type { ArmorySave, StartSector } from './data/armory';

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
    const armory = normalizeArmory(raw.armory);
    const bestDistrict = finiteInt(raw.bestDistrict, defaults.bestDistrict, 1);
    const policy = rawSettings.quickDockPolicy;
    const totalRuns = finiteInt(raw.totalRuns, defaults.totalRuns);
    return {
      schemaVersion: 2,
      bestScore: finiteInt(raw.bestScore, defaults.bestScore),
      bestDistrict,
      armory,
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
      ...themeState,
      activeSerpent,
      unlockedSerpents,
      serpentAdProgress: { industrial: 0, cyber: serpCyberAds, alien: serpAlienAds },
      controlMode: raw.controlMode === 'manual' ? 'manual' : 'auto_cruise',
      revision: finiteInt(raw.revision, defaults.revision),
    };
  },
});
