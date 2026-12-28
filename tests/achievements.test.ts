import { describe, expect, it, vi } from 'vitest';
import type { RgcGameSdk } from '@rgc/game-kit/sdk';
import {
  ACHIEVEMENTS,
  createDefaultAchievementState,
  evaluateAchievements,
  LEADERBOARD_IDS,
  sanitizeAchievementState,
} from '../src/core/data/achievements';
import { createDefaultSave, mergeGameSaves, migrateGameSave } from '../src/core/save';
import { ArmorySystem } from '../src/core/systems/ArmorySystem';
import { GameEngine } from '../src/core/GameEngine';
import { SoundEngine } from '../src/render/SoundEngine';
import { createPlatformServices } from '../src/shells/platformServices';

describe('Cross-platform achievements & TapTap leaderboard constants', () => {
  it('defines 10 unique achievements and 2 real TapTap leaderboard IDs', () => {
    expect(ACHIEVEMENTS).toHaveLength(10);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(10);
    expect(LEADERBOARD_IDS.bestScore).toMatch(/^[a-z0-9]{18}$/);
    expect(LEADERBOARD_IDS.bestDistrict).toMatch(/^[a-z0-9]{18}$/);
  });

  it('unlocks combat, progression, unlock, and stepped achievements deterministically', () => {
    const st = createDefaultAchievementState();

    const r1 = evaluateAchievements(st, {
      bestScore: 120_000,
      bestDistrict: 2,
      unlockedThemes: ['industrial'],
      merged: true,
      maxTier: 3,
      segmentCount: 31,
      buildingsDelta: 45,
      bossDefeatedDelta: 1,
      orbitalSurvivedDelta: 1,
      nowMs: 1000,
    });
    expect(r1.newlyUnlocked.map((a) => a.id)).toEqual([
      'first_merge',
      'tier3_titan',
      'colossus_30',
      'boss_slayer',
      'orbital_survivor',
    ]);
    expect(r1.stepDeltas).toEqual([{ id: 'veteran_commander', delta: 45 }]);
    expect(st.buildingsDestroyed).toBe(45);

    // Repeating same triggers never double-unlocks; completing 100 buildings caps delta cleanly
    const r2 = evaluateAchievements(st, {
      bestScore: 1_250_000,
      bestDistrict: 6,
      unlockedThemes: ['industrial', 'cyber', 'alien'],
      merged: true,
      buildingsDelta: 80,
      nowMs: 2000,
    });
    expect(r2.newlyUnlocked.map((a) => a.id)).toEqual([
      'score_1m',
      'sector_5',
      'cyber_unlock',
      'alien_unlock',
      'veteran_commander',
    ]);
    expect(r2.stepDeltas).toEqual([{ id: 'veteran_commander', delta: 55 }]);
    expect(Object.keys(st.unlocked)).toHaveLength(10);
  });

  it('sanitizes and preserves achievement state across save migration', () => {
    const raw = {
      ...createDefaultSave(),
      achievements: {
        unlocked: { first_merge: 123456, invalid_id: 999 },
        buildingsDestroyed: 105,
        bossesDefeated: 2,
        orbitalSurvived: 3,
      },
    };
    const migrated = migrateGameSave(raw);
    expect(migrated.achievements?.unlocked.first_merge).toBe(123456);
    expect(migrated.achievements?.unlocked.invalid_id).toBeUndefined();
    expect(migrated.achievements?.unlocked.veteran_commander).toBeGreaterThan(0);
    expect(sanitizeAchievementState(null).buildingsDestroyed).toBe(0);
  });

  it('mergeGameSaves performs lossless union across achievements, themes, serpents, upgrades, and coins', () => {
    const devA = createDefaultSave();
    devA.bestScore = 500_000;
    devA.bestDistrict = 4;
    devA.coins = 1200;
    devA.unlockedThemes = ['industrial', 'cyber'];
    devA.upgrades.armor = 3;
    devA.achievements = {
      unlocked: { first_merge: 100, cyber_unlock: 200 },
      buildingsDestroyed: 40,
      bossesDefeated: 2,
      orbitalSurvived: 1,
    };

    const devB = createDefaultSave();
    devB.bestScore = 1_500_000;
    devB.bestDistrict = 7;
    devB.coins = 800;
    devB.unlockedThemes = ['industrial', 'alien'];
    devB.unlockedSerpents = ['industrial', 'alien'];
    devB.upgrades.overclock = 4;
    devB.achievements = {
      unlocked: { boss_slayer: 150, score_1m: 300 },
      buildingsDestroyed: 75,
      bossesDefeated: 5,
      orbitalSurvived: 0,
    };

    const merged = mergeGameSaves(devA, devB);
    expect(merged.bestScore).toBe(1_500_000);
    expect(merged.bestDistrict).toBe(7);
    // devB has higher progression score (same revision=0), so consumable coins follow primary (devB=800) without refunding spent gold
    expect(merged.coins).toBe(800);
    expect(merged.upgrades.armor).toBe(3);
    expect(merged.upgrades.overclock).toBe(4);
    expect(merged.unlockedThemes).toEqual(expect.arrayContaining(['industrial', 'cyber', 'alien']));
    expect(merged.unlockedSerpents).toEqual(['industrial', 'alien']);
    expect(mergeGameSaves({ ...devA, serpentDecoupled: undefined }, devB).unlockedSerpents)
      .toEqual(expect.arrayContaining(['industrial', 'cyber', 'alien']));
    expect(Object.keys(merged.achievements?.unlocked ?? {})).toEqual(
      expect.arrayContaining(['first_merge', 'cyber_unlock', 'boss_slayer', 'score_1m']),
    );
    expect(merged.achievements?.buildingsDestroyed).toBe(75);
    expect(merged.achievements?.orbitalSurvived).toBe(1);
  });

  it('mergeGameSaves never refunds spent coins/vouchers or resurrects a finished run from an older cloud save', () => {
    const olderCloud = createDefaultSave();
    olderCloud.revision = 4;
    olderCloud.totalRuns = 2;
    olderCloud.coins = 1000;
    olderCloud.armory!.freeRolls = 2;
    olderCloud.armory!.adDiscountPack = true;
    olderCloud.activeRun = {
      version: 1, savedAt: 5000, runSeed: 1, district: 2, difficultyTier: 'easy',
      themeId: 'industrial', activeSerpent: 'industrial', destruction: 50, destructionTarget: 168,
      districtElapsedSec: 20, score: 1000, elapsedSec: 20, lastRunCoins: 50, headCoreHp: 200,
      headShieldHp: 0, headShieldTimer: 0, segments: [{ color: 'red', tier: 1, hp: 100, maxHp: 100, shieldHp: 0, shieldTimer: 0 }],
      runBossesDefeated: 0, runMerges: 0, runMaxChain: 0, totalBuildingsDestroyed: 5, reviveUsed: false,
      economy: { committedDistrictBaseCoins: 0, bonusLootCoins: 0, currentDistrict: 2, difficultyCoinMult: 1,
        currentStats: { buildings: 5, regularKills: 0, eliteKills: 0, firstEscortCleared: false, bossKilled: false },
        settlement: { baseCoinsEarned: 50, creditedCoins: 50, runCountRecorded: false, starterGuaranteeAwarded: false } },
    };

    const newerLocal = createDefaultSave();
    newerLocal.revision = 6;
    newerLocal.totalRuns = 3;
    newerLocal.coins = 120; // spent 880 on upgrades
    newerLocal.upgrades.armor = 3;
    newerLocal.armory!.freeRolls = 0;
    newerLocal.armory!.adDiscountPack = false;
    newerLocal.activeRun = null; // finished the run cleanly

    const merged = mergeGameSaves(newerLocal, olderCloud);
    expect(merged.coins).toBe(120);
    expect(merged.armory?.freeRolls).toBe(0);
    expect(merged.armory?.adDiscountPack).toBeUndefined();
    expect(merged.activeRun).toBeNull();
    expect(merged.upgrades.armor).toBe(3);
  });

  it('ArmorySystem.rollCore automatically refunds recycle value when replacing an existing pendingCore', () => {
    const armory = new ArmorySystem();
    // Force a rare ★2 gold core first (rRarity < 0.04)
    const r1 = armory.rollCore(500, () => 0.01);
    expect(r1.ok).toBe(true);
    expect(r1.core?.tier).toBe(2);
    expect(r1.coins).toBe(320);

    // Re-roll before docking: must refund 320 gold for the ★2 core while charging 180 -> net +140!
    const r2 = armory.rollCore(r1.coins, () => 0.5);
    expect(r2.ok).toBe(true);
    expect(r2.replacedPendingRefund).toBe(320);
    expect(r2.coins).toBe(320 + 320 - 180);
  });

  it('claimDoubleCoinsWithAd doubles strictly genuine battle coins (returns 0 when only starter top-up was granted)', () => {
    const save = createDefaultSave();
    save.coins = 0;
    save.totalRuns = 0;
    const engine = new GameEngine();
    engine.hydrateFromSave(save);
    engine.startRun(101);
    // Die with 0 battle coins -> starter top-up grants 140
    engine.phase = 'gameover';
    engine.applyToSave(save, true, 'gameover');
    expect(save.coins).toBe(140);
    expect(engine.claimDoubleCoinsWithAd(save)).toBe(0);
    expect(save.coins).toBe(140);

    // Next run: earn 20 genuine battle coins -> only 20 is doubled
    save.coins = 0;
    engine.startRun(102);
    engine.economy.addBonusLootCoins(20);
    engine.phase = 'gameover';
    engine.applyToSave(save, true, 'gameover');
    expect(save.coins).toBe(140);
    expect(engine.claimDoubleCoinsWithAd(save)).toBe(20);
    expect(save.coins).toBe(160);
  });

  it('checkpoint settles wallet BEFORE capturing activeRun snapshot so resuming never double-pays coins', () => {
    const save = createDefaultSave();
    save.coins = 0;
    save.totalRuns = 10;
    const engine = new GameEngine();
    engine.hydrateFromSave(save);
    engine.startRun(202);
    engine.economy.addBonusLootCoins(55);
    engine.applyToSave(save, true, 'checkpoint');
    expect(save.coins).toBe(55);
    expect(save.activeRun?.economy.settlement.creditedCoins).toBe(55);

    // Resume from checkpoint on a fresh engine instance and finish run -> must NOT pay 55 a second time!
    const engine2 = new GameEngine();
    engine2.hydrateFromSave(save);
    expect(engine2.resumeRun(save.activeRun!)).toBe(true);
    engine2.phase = 'gameover';
    engine2.applyToSave(save, true, 'gameover');
    expect(save.coins).toBe(55);
  });

  it('syncMetaFromSave preserves cloud-merged upgrades & themes across mid-battle applyToSave', () => {
    const save = createDefaultSave();
    const engine = new GameEngine();
    engine.hydrateFromSave(save);
    engine.startRun(303);
    expect(engine.phase).toBe('playing');

    // Simulate async cloud merge arriving mid-battle
    save.upgrades.armor = 5;
    save.unlockedThemes = ['industrial', 'cyber'];
    engine.syncMetaFromSave(save);

    engine.applyToSave(save, true, 'checkpoint');
    expect(save.upgrades.armor).toBe(5);
    expect(save.unlockedThemes).toContain('cyber');
  });

  it('platformServices.recordLocal executes ZERO native JSBridge IPC during combat and syncAll backs off on failure', async () => {
    const unlock = vi.fn().mockResolvedValue(false);
    const increment = vi.fn().mockResolvedValue(false);
    const submit = vi.fn().mockResolvedValue(true);
    const track = vi.fn();
    const persist = vi.fn();
    const onUnlockToast = vi.fn();
    const fakeSdk = {
      platform: { id: 'taptap', displayName: 'TapTap' },
      player: { current: { id: 'u1', nickname: '玩家', provider: 'taptap', isAuthorized: true } },
      leaderboard: { mode: 'native', submit, getEntries: vi.fn().mockResolvedValue([]), openNativeUI: vi.fn().mockResolvedValue(true) },
      achievements: { isSupported: () => true, unlock, increment, openNativeUI: vi.fn().mockResolvedValue(true) },
      telemetry: { track },
    } as unknown as RgcGameSdk;

    const services = createPlatformServices({
      sdk: fakeSdk,
      persist,
      onUnlockToast,
      onNotice: vi.fn(),
      getCloudSnapshot: () => ({
        supported: true,
        providerId: 'taptap-cloud',
        status: 'idle',
        lastSyncedAtMs: 0,
        lastError: '',
        hasDirtyChanges: false,
        nextAutoSyncAtMs: 0,
        initialPullCompleted: false,
      }),
    });

    const save = createDefaultSave();
    // Simulate rapid combat events (50 buildings destroyed + 1st merge) -> MUST make 0 native IPC calls!
    for (let i = 0; i < 50; i += 1) {
      services.recordLocal(save, { buildingsDelta: 1, merged: i === 0 });
    }
    expect(save.achievements?.buildingsDestroyed).toBe(50);
    expect(save.achievements?.unlocked.first_merge).toBeGreaterThan(0);
    expect(onUnlockToast).toHaveBeenCalledTimes(1);
    expect(unlock).not.toHaveBeenCalled();
    expect(increment).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();

    // Non-combat boundary flush sends batched delta (50) and 1 unlock once
    services.syncAll(save);
    await new Promise((r) => setTimeout(r, 15));
    expect(increment).toHaveBeenCalledTimes(1);
    expect(increment).toHaveBeenCalledWith('veteran_commander', 50);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledWith('first_merge');

    // Immediate repeated syncAll after failure MUST be suppressed by 60s backoff circuit breaker!
    services.syncAll(save);
    services.syncAll(save);
    await new Promise((r) => setTimeout(r, 15));
    expect(increment).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it('P1-4: mergeGameSaves preserves identical revision without unnecessary +1 bump', () => {
    const a = migrateGameSave({ ...createDefaultSave(), revision: 5, bestScore: 100_000 });
    const b = migrateGameSave(JSON.parse(JSON.stringify(a)));
    const merged = mergeGameSaves(a, b);
    expect(merged.revision).toBe(5);
    expect(JSON.stringify(merged)).toBe(JSON.stringify(a));
  });

  it('P1-1: SoundEngine keeps AudioContext suspended during rewarded ad even when document is visible and statechange/unlock fire', async () => {
    const listeners: Record<string, Array<() => void>> = {};
    const fakeParam = { setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() };
    const fakeNode = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: fakeParam, threshold: fakeParam, knee: fakeParam, ratio: fakeParam, attack: fakeParam, release: fakeParam, curve: null, oversample: 'none' });
    const fakeCtx = {
      state: 'running' as string,
      currentTime: 1,
      destination: {},
      createDynamicsCompressor: fakeNode,
      createGain: fakeNode,
      createWaveShaper: fakeNode,
      addEventListener: (ev: string, fn: () => void) => { (listeners[ev] ??= []).push(fn); },
      suspend: vi.fn(async () => {
        fakeCtx.state = 'suspended';
        for (const fn of listeners.statechange ?? []) fn();
      }),
      resume: vi.fn(async () => {
        fakeCtx.state = 'running';
        for (const fn of listeners.statechange ?? []) fn();
      }),
    };
    const origAudioCtx = (globalThis as Record<string, unknown>).AudioContext;
    (globalThis as Record<string, unknown>).AudioContext = function FakeAudioContext() { return fakeCtx; };
    try {
      const engine = new GameEngine();
      const sound = new SoundEngine(engine);
      sound.unlock();
      expect(fakeCtx.state).toBe('running');

      // Enter rewarded ad while page stays visible: statechange & pointerdown->unlock MUST NOT resume!
      sound.suspend('ad');
      await new Promise((r) => setTimeout(r, 5));
      expect(fakeCtx.state).toBe('suspended');
      expect(fakeCtx.resume).not.toHaveBeenCalled();

      sound.unlock();
      expect(fakeCtx.resume).not.toHaveBeenCalled();

      // Even if host sets state to 'interrupted' (iOS WebKit), resume('ad') must recover cleanly
      fakeCtx.state = 'interrupted';
      sound.resume('ad');
      await new Promise((r) => setTimeout(r, 5));
      expect(fakeCtx.resume).toHaveBeenCalledTimes(1);
      expect(fakeCtx.state).toBe('running');
    } finally {
      (globalThis as Record<string, unknown>).AudioContext = origAudioCtx;
    }
  });
});
