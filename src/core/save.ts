import { mergeBounties, normalizeBounties, type Bounties } from './data/bounties';
import { createMigrationPipeline, type VersionedSave } from '@rgc/game-kit/core';
import {
  createDefaultAchievementState,
  sanitizeAchievementState,
  type AchievementSaveState,
} from './data/achievements';
import { ARMORY_NEW_MAX_SLOTS, isStartSectorUnlocked, normalizeArmory, type ArmorySave, type StartSector } from './data/armory';
import { THEME_PROFILES } from './data/themes';
import { REWARD_LIFETIME } from './systems/RewardDropSystem';
import { SERPENTS, type SerpentId } from './data/serpents';
import { META_COSTS } from './data/metaTech';
import type { RunEconomySnapshot } from './systems/RunEconomy';
import { WORLD_HEIGHT, WORLD_WIDTH } from './types';
import type { OrbitalStrike, PersonalShieldSource, ControlMode, CoreColor, CoreTier, DifficultyTierId, MetaLevels, QuickDockPolicy, TacticalTech, ThemeId, VanguardDropSnapshot } from './types';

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

export interface OrbitalPose {
  x: number; y: number; angle: number; trail: number[];
  salvoId: number; headResolved: boolean; headHit: boolean; destroyed: number; shockGrace: number;
}

export interface ActiveRunSnapshot {
  snapshotVersion?: 2;
  reviveGrace?: number;
  orbitalCooldownTimer?: number;
  orbitalBarrageTimer?: number;
  bossOrbitalHoldTimer?: number;
  nextOrbitalSalvoId?: number;
  hasSeenSingleOrbital?: boolean;
  hasSeenOrbitalBarrage?: boolean;
  orbitalStrikes?: OrbitalStrike[];
  orbitalPose?: OrbitalPose;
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
  doubleCoinsClaimed?: boolean;
  vanguardActive?: boolean;
  vanguardOverdriveTimer?: number;
  vanguardDrops?: VanguardDropSnapshot[];
  tacticalAirdropSectors?: number[];
  tacticalDrops?: { sector: number; color: CoreColor; ttl: number }[];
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

export const CAMERA_ZOOMS = { standard: 1, wide: 0.82, panoramic: 0.68 } as const;
export type CameraZoomPreset = keyof typeof CAMERA_ZOOMS;

export interface UserSettings {
  cameraZoomPreset?: CameraZoomPreset;
  autoZoom?: boolean;
  quickDockPolicy?: QuickDockPolicy;
  bgmVolume: number;
  sfxVolume: number;
  vibration: boolean;
}

export interface GameSaveV2 extends Omit<GameSaveV1, 'schemaVersion' | 'upgrades'> {
  schemaVersion: 2;
  shieldMigrated?: boolean;
  serpentDecoupled?: true;
  vanguardGrantId?: string | null;
  consumedVanguardIds?: string[];
  vanguardRetiredThrough?: string;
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
  upgradeHintSeen?: boolean;
  bounties: Bounties;
  activeRun?: ActiveRunSnapshot | null;
  achievements?: AchievementSaveState;
  revision: number;
}

const VANGUARD_HISTORY_LIMIT = 32;
const validGrant = (id: unknown): id is string => typeof id === 'string' && id.length <= 128 && !!id.trim();
// Shell-issued IDs start with a fixed-width millisecond timestamp. Keep a compact
// cutoff for retired IDs so a very old cloud copy cannot replay an evicted grant.
const datedGrant = (id: string) => /^vg-\d{13}-/.test(id);

function usableGrant(save: GameSaveV2, id: unknown): boolean {
  return validGrant(id) && !save.consumedVanguardIds?.includes(id)
    && (!datedGrant(id) || id > (save.vanguardRetiredThrough ?? ''));
}

export function hasVanguardReady(save: GameSaveV2): boolean {
  return usableGrant(save, save.vanguardGrantId);
}

export function grantVanguard(save: GameSaveV2, grantId: string): boolean {
  if (hasVanguardReady(save) || !usableGrant(save, grantId)) return false;
  save.vanguardGrantId = grantId;
  return true;
}

function vanguardState(ids: string[], grants: unknown[], cutoff = '') {
  const history = [...new Set(ids.filter(validGrant))];
  // Dated grants are ordered across devices. Opaque IDs retain newest-first insertion order.
  const dated = history.filter(datedGrant).sort().reverse();
  let next = 0;
  const ordered = history.map(id => datedGrant(id) ? dated[next++] : id);
  for (const id of ordered.slice(VANGUARD_HISTORY_LIMIT)) {
    if (datedGrant(id) && id > cutoff) cutoff = id;
  }
  const candidates = grants.filter(validGrant).filter(id => !history.includes(id) && (!datedGrant(id) || id > cutoff));
  const ready = candidates.every(datedGrant) ? candidates.sort().pop() : candidates[0];
  return {
    ...(ready || history.length ? { vanguardGrantId: ready ?? null } : {}),
    ...(history.length ? { consumedVanguardIds: ordered.slice(0, VANGUARD_HISTORY_LIMIT) } : {}),
    ...(cutoff ? { vanguardRetiredThrough: cutoff } : {}),
  };
}

export function consumeVanguard(save: GameSaveV2, runSeed: number): boolean {
  if (!Number.isSafeInteger(runSeed) || runSeed <= 0 || !hasVanguardReady(save)) return false;
  Object.assign(save, vanguardState([save.vanguardGrantId!, ...(save.consumedVanguardIds ?? [])], [], save.vanguardRetiredThrough));
  return true;
}

export function hasAdProgress(save: GameSaveV2): boolean {
  const armory = save.armory;
  return !!(save.consumedVanguardIds?.length || save.vanguardRetiredThrough
    || save.unlockedThemes.length > 1 || (save.unlockedSerpents?.length ?? 0) > 1
    || Object.values(save.themeAdProgress).some(Boolean) || Object.values(save.serpentAdProgress ?? {}).some(Boolean)
    || armory?.expandAdProgress || armory?.dailyAdDate || armory?.dailyAdRollsUsed || armory?.freeRolls || armory?.adDiscountPack || armory?.pendingCore);
}

export function createDefaultSave(): GameSaveV2 {
  return {
    schemaVersion: 2,
    serpentDecoupled: true,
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
    settings: { bgmVolume: 1, sfxVolume: 1, vibration: false, quickDockPolicy: 'expand', cameraZoomPreset: 'standard', autoZoom: false },
    tutorialCompleted: false,
    bounties: normalizeBounties(),
    achievements: createDefaultAchievementState(),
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

function readOrbitals(raw: unknown): OrbitalStrike[] {
  const strikes: OrbitalStrike[] = [];
  if (!Array.isArray(raw)) return strikes;
  for (const s of raw.slice(0, 12)) {
    if (!s || !['detecting', 'tracking', 'calibrating', 'locked', 'implosion', 'firing'].includes(s.phase)) continue;
    if (![s.x, s.y, s.startX, s.startY, s.targetX, s.targetY, s.elapsed].every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) continue;
    if (![s.coreRadius, s.outerRadius, s.trackDuration, s.calibrateDuration, s.lockDuration,
      s.implosionDuration, s.fireDuration].every(n => Number.isFinite(n) && n > 0 && n <= 500)) continue;
    const salvoCount = finiteInt(s.salvoCount, 1, 1, 3);
    strikes.push({
      id: finiteInt(s.id, 1, 1), theme: normalizeTheme(s.theme), phase: s.phase, elapsed: s.elapsed,
      x: s.x, y: s.y, startX: s.startX, startY: s.startY, targetX: s.targetX, targetY: s.targetY,
      salvoId: finiteInt(s.salvoId, 1, 1), salvoCount, salvoIndex: finiteInt(s.salvoIndex, 0, 0, salvoCount - 1),
      coreRadius: s.coreRadius, outerRadius: s.outerRadius, detectDuration: bounded(s.detectDuration, 30),
      trackDuration: s.trackDuration, calibrateDuration: s.calibrateDuration, lockDuration: s.lockDuration,
      implosionDuration: s.implosionDuration, fireDuration: s.fireDuration,
      acquired: s.acquired === true, forcedTarget: s.forcedTarget === true, acquireNotified: s.acquireNotified === true,
      calibrateStep: finiteInt(s.calibrateStep, 0, 0, 4), calibrateNotifiedStep: finiteInt(s.calibrateNotifiedStep, 0, 0, 4),
      lockedNotified: s.lockedNotified === true, implosionNotified: s.implosionNotified === true,
      impacted: s.impacted === true, isFirstEncounter: s.isFirstEncounter === true,
      trackDriftPx: bounded(s.trackDriftPx, 500), fireVisualSec: bounded(s.fireVisualSec, 120),
      uiDetectSec: bounded(s.uiDetectSec, 120), uiAcquireSec: bounded(s.uiAcquireSec, 120),
    });
  }
  return strikes;
}

function readOrbitalPose(raw: unknown): OrbitalPose | undefined {
  const p = raw as OrbitalPose;
  if (!p || !Number.isFinite(p.angle) || bounded(p.x, WORLD_WIDTH) == null || bounded(p.y, WORLD_HEIGHT) == null
    || !Array.isArray(p.trail)
    || p.trail.length < 3 || p.trail.length > 8193 || p.trail.length % 2 !== 1
    || !p.trail.every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) return;
  return {
    x: p.x, y: p.y, angle: p.angle, trail: p.trail.slice(), salvoId: finiteInt(p.salvoId, -1, -1),
    headResolved: p.headResolved === true, headHit: p.headHit === true,
    destroyed: finiteInt(p.destroyed, 0, 0, 200), shockGrace: bounded(p.shockGrace, 0.45) ?? 0,
  };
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
  const sectors = new Set<number>(Array.isArray(r.tacticalAirdropSectors)
    ? r.tacticalAirdropSectors.filter(i => Number.isInteger(i) && i >= 0 && i <= 332) : []);
  const tacticalDrops: NonNullable<ActiveRunSnapshot['tacticalDrops']> = [];
  if (Array.isArray(r.tacticalDrops)) {
    for (const d of r.tacticalDrops) {
      if (!sectors.has(d?.sector) || tacticalDrops.some(t => t.sector === d.sector)) continue;
      if (!['green', 'orange', 'purple'].includes(d.color) || !Number.isFinite(d.ttl) || d.ttl <= 0) continue;
      tacticalDrops.push({ sector: d.sector, color: d.color, ttl: d.ttl });
    }
  }
  const vanguardDrops: VanguardDropSnapshot[] = [];
  const validVanguard = new Set<string>(['red', 'yellow', 'blue', 'green', 'shield']);
  if (r.vanguardActive === true && Array.isArray(r.vanguardDrops)) {
    for (const d of r.vanguardDrops) {
      if (!validVanguard.has(d?.color) || d.tier !== 2 || vanguardDrops.some(v => v.color === d.color)) continue;
      const ttl = bounded(d.ttl, REWARD_LIFETIME);
      if (ttl) vanguardDrops.push({ color: d.color, tier: 2, ttl });
    }
  }
  const difficultyTier: DifficultyTierId = VALID_TIERS.has(r.difficultyTier as DifficultyTierId) ? r.difficultyTier as DifficultyTierId : 'easy';
  const coinMult = typeof rawEco.difficultyCoinMult === 'number' && Number.isFinite(rawEco.difficultyCoinMult)
    ? Math.max(1, Math.min(5, rawEco.difficultyCoinMult))
    : 1;
  return {
    version: 1,
    ...(r.snapshotVersion === 2 ? {
      snapshotVersion: 2 as const, reviveGrace: bounded(r.reviveGrace, 3) ?? 0,
      orbitalCooldownTimer: bounded(r.orbitalCooldownTimer, 3600),
      orbitalBarrageTimer: bounded(r.orbitalBarrageTimer, 3600),
      bossOrbitalHoldTimer: bounded(r.bossOrbitalHoldTimer, 3),
      nextOrbitalSalvoId: finiteInt(r.nextOrbitalSalvoId, 1, 1),
      hasSeenSingleOrbital: r.hasSeenSingleOrbital === true, hasSeenOrbitalBarrage: r.hasSeenOrbitalBarrage === true,
      orbitalStrikes: readOrbitals(r.orbitalStrikes), orbitalPose: readOrbitalPose(r.orbitalPose),
    } : {}),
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
    doubleCoinsClaimed: r.doubleCoinsClaimed === true,
    tacticalAirdropSectors: [...sectors],
    tacticalDrops,
    vanguardActive: r.vanguardActive === true,
    vanguardOverdriveTimer: r.vanguardActive === true ? bounded(r.vanguardOverdriveTimer, 60) ?? 0 : 0,
    vanguardDrops,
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

function sanitizeUnlocks(
  owned: unknown, ads: unknown, profiles: Record<ThemeId, { unlockAdsRequired: number }>, legacy: boolean,
) {
  const progress = ads && typeof ads === 'object' ? ads as Record<string, unknown> : {};
  const unlocked = new Set<ThemeId>(['industrial']);
  if (Array.isArray(owned)) for (const value of owned) unlocked.add(normalizeTheme(value));
  const cyber = finiteInt(progress.cyber, 0, 0, profiles.cyber.unlockAdsRequired);
  const oldAlien = Math.max(finiteInt(progress.alien, 0), finiteInt(progress.tokusatsu, 0));
  const alien = Math.min(profiles.alien.unlockAdsRequired, legacy ? oldAlien * 2 : oldAlien);
  if (cyber >= profiles.cyber.unlockAdsRequired) unlocked.add('cyber');
  if (alien >= profiles.alien.unlockAdsRequired) unlocked.add('alien');
  return { unlocked, progress: { industrial: 0, cyber, alien } };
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

function sanitizeV1(raw: Record<string, unknown>) {
  const rawUpgrades = raw.upgrades && typeof raw.upgrades === 'object' ? raw.upgrades as Record<string, unknown> : {};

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
    // V2 performs the only unlock migration, including the legacy tokusatsu alias.
    activeTheme: raw.activeTheme, unlockedThemes: raw.unlockedThemes, themeAdProgress: raw.themeAdProgress,
    activeSerpent: raw.activeSerpent, unlockedSerpents: raw.unlockedSerpents, serpentAdProgress: raw.serpentAdProgress,
    schemaVersion: 2,
    coins: Math.min(Number.MAX_SAFE_INTEGER, old.coins + refund),
    upgrades: { ...old.upgrades, overclock: 0 },
    tech: { starter: false, forge: false, repair: false, hunter: false },
    settings: { bgmVolume: 1, sfxVolume: 1, vibration: false, quickDockPolicy: 'expand', cameraZoomPreset: 'standard', autoZoom: false },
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
    const coupled = raw.serpentDecoupled !== true;
    const themes = sanitizeUnlocks(raw.unlockedThemes, raw.themeAdProgress, THEME_PROFILES, coupled);
    const serpents = sanitizeUnlocks(raw.unlockedSerpents, raw.serpentAdProgress, SERPENTS, coupled);
    if (coupled) for (const id of themes.unlocked) serpents.unlocked.add(id);
    const theme = normalizeTheme(raw.activeTheme);
    const activeTheme = themes.unlocked.has(theme) ? theme : 'industrial';
    const selected = coupled && raw.activeSerpent == null ? activeTheme : normalizeTheme(raw.activeSerpent);
    const activeSerpent = serpents.unlocked.has(selected) ? selected : 'industrial';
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
        vibration: rawSettings.vibration === true,
        ...(rawSettings.cameraZoomPreset === undefined && rawSettings.autoZoom === undefined ? {} : {
          cameraZoomPreset: rawSettings.cameraZoomPreset === 'wide' || rawSettings.cameraZoomPreset === 'panoramic'
            ? rawSettings.cameraZoomPreset : 'standard',
          autoZoom: rawSettings.autoZoom === true,
        }),
        // Legacy V2 settings keep their original shape until the next engine save.
        ...(policy === undefined ? {} : { quickDockPolicy: policy === 'merge' || policy === 'free_mix' ? policy : 'expand' }),
      },
      ...(raw.upgradeHintSeen === true ? { upgradeHintSeen: true } : {}),
      bounties: normalizeBounties(raw.bounties),
      tutorialCompleted: typeof raw.tutorialCompleted === 'boolean' ? raw.tutorialCompleted : totalRuns > 0,
      ...(raw.activeRun === undefined ? {} : { activeRun: sanitizeActiveRun(raw.activeRun, legacy) }),
      ...(raw.achievements === undefined ? {} : { achievements: sanitizeAchievementState(raw.achievements) }),
      ...vanguardState(Array.isArray(raw.consumedVanguardIds) ? raw.consumedVanguardIds : [], [raw.vanguardGrantId],
        validGrant(raw.vanguardRetiredThrough) && datedGrant(raw.vanguardRetiredThrough) ? raw.vanguardRetiredThrough : ''),
      serpentDecoupled: true,
      activeTheme, unlockedThemes: [...themes.unlocked], themeAdProgress: themes.progress,
      activeSerpent, unlockedSerpents: [...serpents.unlocked], serpentAdProgress: serpents.progress,
      controlMode: raw.controlMode === 'manual' ? 'manual' : 'auto_cruise',
      revision: finiteInt(raw.revision, defaults.revision),
    };
  },
});

/**
 * Lossless cross-device domain merge for `SyncCoordinator`:
 * - Permanent unlocks (themes, serpents, achievements, tactical tech, purpleEverCrafted) are strict unions.
 * - Monotonic records (bestScore, bestDistrict, totalRuns, upgrade levels, lifetime counters, ad progress) take max.
 * - Wallet coins, armory formation, and activeRun come from the higher-progress profile so neither device
 *   ever loses earned achievements, skins, or upgrades during async startup cloud sync!
 */
export function mergeGameSaves(local: GameSaveV2, remote: GameSaveV2): GameSaveV2 {
  const a = migrateGameSave(local);
  const b = migrateGameSave(remote);
  const scoreOf = (s: GameSaveV2): number => {
    const achCount = Object.keys(s.achievements?.unlocked ?? {}).length;
    const unlockCount = s.unlockedThemes.length + (s.unlockedSerpents?.length ?? 1);
    const metaUp = s.upgrades.armor + s.upgrades.overclock + s.upgrades.supply + s.upgrades.bounty;
    return s.bestScore + s.bestDistrict * 1000 + s.coins + metaUp * 500 + unlockCount * 800 + achCount * 600 + (s.armory?.unlockedSlots ?? 10) * 300;
  };
  // Prefer higher revision when one profile is clearly newer; fall back to progression score for fresh cross-device merges
  const primary = b.revision !== a.revision
    ? (b.revision > a.revision ? b : a)
    : (scoreOf(b) > scoreOf(a) ? b : a);
  const secondary = primary === a ? b : a;

  const unlockedThemes = Array.from(new Set<ThemeId>(['industrial', ...a.unlockedThemes, ...b.unlockedThemes]));
  const unlockedSerpents = Array.from(new Set<SerpentId>([
    'industrial',
    ...(a.unlockedSerpents ?? []),
    ...(b.unlockedSerpents ?? []),
  ]));

  const aAch = sanitizeAchievementState(a.achievements);
  const bAch = sanitizeAchievementState(b.achievements);
  const mergedUnlocked: Record<string, number> = { ...bAch.unlocked };
  for (const [id, ts] of Object.entries(aAch.unlocked)) {
    mergedUnlocked[id] = mergedUnlocked[id] ? Math.min(mergedUnlocked[id], ts) : ts;
  }

  const aArm = normalizeArmory(a.armory);
  const bArm = normalizeArmory(b.armory);
  const primArm = primary === a ? aArm : bArm;
  const otherArm = primary === a ? bArm : aArm;
  // A smaller profile cannot represent a grandfathered fleet. Keep its cores and
  // presets together, but never refund spent consumables from the older profile.
  const legacyFleet = otherArm.unlockedSlots > ARMORY_NEW_MAX_SLOTS && otherArm.unlockedSlots > primArm.unlockedSlots;
  const recentRolls = aArm.dailyAdRollsDate >= bArm.dailyAdRollsDate ? aArm : bArm;
  const mergedArmory = normalizeArmory({
    ...primArm,
    ...(legacyFleet ? {
      slots: otherArm.slots, presets: otherArm.presets,
      pendingCore: otherArm.pendingCore, shieldPity: otherArm.shieldPity,
    } : {}),
    unlockedSlots: Math.max(aArm.unlockedSlots, bArm.unlockedSlots),
    purpleUnlocked: aArm.purpleUnlocked || bArm.purpleUnlocked,
    reinforcedSlots: Math.max(aArm.reinforcedSlots, bArm.reinforcedSlots) as 0 | 1 | 2,
    dailyAdRollsDate: recentRolls.dailyAdRollsDate,
    dailyAdRollsUsed: aArm.dailyAdRollsDate === bArm.dailyAdRollsDate
      ? Math.max(aArm.dailyAdRollsUsed, bArm.dailyAdRollsUsed)
      : recentRolls.dailyAdRollsUsed,
    adRollReadyAt: Math.max(aArm.adRollReadyAt, bArm.adRollReadyAt),
    expandAdProgress: Math.max(aArm.expandAdProgress ?? 0, bArm.expandAdProgress ?? 0),
    dailyAdDate: aArm.dailyAdDate >= bArm.dailyAdDate ? aArm.dailyAdDate : bArm.dailyAdDate,
  });

  // Never resurrect a finished run from an older snapshot!
  const primaryFinishedNewer = primary.activeRun == null
    && (primary.totalRuns > secondary.totalRuns || primary.revision > secondary.revision);
  let mergedActiveRun = primaryFinishedNewer
    ? null
    : primary.activeRun && secondary.activeRun
      ? (primary.activeRun.savedAt >= secondary.activeRun.savedAt ? primary.activeRun : secondary.activeRun)
      : (primary.activeRun ?? secondary.activeRun ?? null);

  if (mergedActiveRun && a.activeRun && b.activeRun && a.activeRun.runSeed === b.activeRun.runSeed) {
    mergedActiveRun = { ...mergedActiveRun };
    mergedActiveRun.tacticalAirdropSectors = [...new Set([
      ...(a.activeRun.tacticalAirdropSectors ?? []), ...(b.activeRun.tacticalAirdropSectors ?? []),
    ])].sort((x, y) => x - y);
    mergedActiveRun.reviveUsed = a.activeRun.reviveUsed || b.activeRun.reviveUsed;
    mergedActiveRun.doubleCoinsClaimed = a.activeRun.doubleCoinsClaimed || b.activeRun.doubleCoinsClaimed;
  }

  const baseRevision = Math.max(a.revision, b.revision, secondary.revision);
  const hasAch = a.achievements !== undefined || b.achievements !== undefined
    || Object.keys(mergedUnlocked).length > 0
    || Math.max(aAch.buildingsDestroyed, bAch.buildingsDestroyed, aAch.bossesDefeated, bAch.bossesDefeated, aAch.orbitalSurvived, bAch.orbitalSurvived) > 0;
  const hasActiveRunField = mergedActiveRun !== null || a.activeRun !== undefined || b.activeRun !== undefined;
  const candidate = migrateGameSave({
    ...primary,
    ...vanguardState(
      [...(primary.consumedVanguardIds ?? []), ...(secondary.consumedVanguardIds ?? [])],
      [primary.vanguardGrantId, secondary.vanguardGrantId],
      [a.vanguardRetiredThrough ?? '', b.vanguardRetiredThrough ?? ''].sort()[1],
    ),
    bestScore: Math.max(a.bestScore, b.bestScore),
    bestDistrict: Math.max(a.bestDistrict, b.bestDistrict),
    coins: primary.coins,
    totalRuns: Math.max(a.totalRuns, b.totalRuns),
    purpleEverCrafted: Boolean(a.purpleEverCrafted || b.purpleEverCrafted),
    upgrades: {
      armor: Math.max(a.upgrades.armor, b.upgrades.armor),
      overclock: Math.max(a.upgrades.overclock, b.upgrades.overclock),
      supply: Math.max(a.upgrades.supply, b.upgrades.supply),
      bounty: Math.max(a.upgrades.bounty, b.upgrades.bounty),
    },
    tech: {
      starter: a.tech.starter || b.tech.starter,
      forge: a.tech.forge || b.tech.forge,
      repair: a.tech.repair || b.tech.repair,
      hunter: a.tech.hunter || b.tech.hunter,
    },
    unlockedThemes,
    themeAdProgress: {
      industrial: 0,
      cyber: Math.max(a.themeAdProgress.cyber, b.themeAdProgress.cyber),
      alien: Math.max(a.themeAdProgress.alien, b.themeAdProgress.alien),
    },
    unlockedSerpents,
    serpentAdProgress: {
      industrial: 0,
      cyber: Math.max(a.serpentAdProgress?.cyber ?? 0, b.serpentAdProgress?.cyber ?? 0),
      alien: Math.max(a.serpentAdProgress?.alien ?? 0, b.serpentAdProgress?.alien ?? 0),
    },
    armory: mergedArmory,
    ...(hasAch ? {
      achievements: sanitizeAchievementState({
        unlocked: mergedUnlocked,
        buildingsDestroyed: Math.max(aAch.buildingsDestroyed, bAch.buildingsDestroyed),
        bossesDefeated: Math.max(aAch.bossesDefeated, bAch.bossesDefeated),
        orbitalSurvived: Math.max(aAch.orbitalSurvived, bAch.orbitalSurvived),
      }),
    } : {}),
    ...(hasActiveRunField ? { activeRun: mergedActiveRun } : {}),
    // Keep local user preferences (audio/vibration/control mode) on the current device
    settings: {
      cameraZoomPreset: b.settings.cameraZoomPreset, autoZoom: b.settings.autoZoom,
      ...a.settings,
    },
    controlMode: a.controlMode,
    upgradeHintSeen: a.upgradeHintSeen || b.upgradeHintSeen,
    bounties: mergeBounties(a.bounties, b.bounties),
    tutorialCompleted: a.tutorialCompleted || b.tutorialCompleted,
    revision: baseRevision,
  });

  // Preserve revision when merged content is already identical to migrated local OR remote
  const candJson = JSON.stringify(candidate);
  if (candJson === JSON.stringify(a) || candJson === JSON.stringify(b)) {
    return candidate;
  }
  return { ...candidate, revision: baseRevision + 1 };
}
