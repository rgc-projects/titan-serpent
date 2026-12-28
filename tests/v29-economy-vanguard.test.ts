import { DualSlotLocalStore } from '@rgc/game-kit/sdk';
import { miniGameStorage } from '../src/shells/minigame/storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { generateArmoryTemplate, getTotalInvestedArmoryValue } from '../src/core/data/armory';
import { SERPENTS } from '../src/core/data/serpents';
import { THEME_PROFILES } from '../src/core/data/themes';
import { MAX_SEGMENTS } from '../src/core/systems/SerpentSystem';
import {
  consumeVanguard, createDefaultSave, grantVanguard, hasAdProgress, hasVanguardReady, mergeGameSaves, migrateGameSave,
} from '../src/core/save';
import { CanvasUiRenderer, type UiModal } from '../src/render/CanvasUiRenderer';
import { createArmoryActions, createRunLauncher } from '../src/shells/armoryActions';

const rewarded = vi.hoisted(() => vi.fn<(placement: string) => Promise<{ rewarded: boolean }>>());
vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded: rewarded } } }));
beforeEach(() => { rewarded.mockReset().mockResolvedValue({ rewarded: true }); });

function setup(adsAvailable = true) {
  const e = new GameEngine();
  const s = createDefaultSave();
  e.hydrateFromSave(s);
  const ui = { armorySlot: 0, conflicts: [], adsAvailable, armoryPreviewSkin: null };
  const persist = vi.fn(() => { e.applyToSave(s); });
  const toast = vi.fn();
  const close = vi.fn();
  const act = createArmoryActions(e, ui, () => s, persist, toast, close);
  return { e, s, act, ui, persist, toast, close };
}

describe('vanguard ad and cloud lifecycle', () => {
  it('grants once into the current save, preserves the old run and spends only on confirmed start', async () => {
    const { e, s } = setup();
    e.startRun(901);
    e.applyToSave(s, true, 'checkpoint');
    e.showTitle();
    const prior = structuredClone(s.activeRun);
    let current = s;
    const close = vi.fn(), toast = vi.fn(), playUpgrade = vi.fn();
    const persist = vi.fn(() => { e.applyToSave(current); });
    const act = createArmoryActions(e, { armorySlot: 0, conflicts: [], adsAvailable: true },
      () => current, persist, toast, close, {
        playUpgrade, playCoreSnap: vi.fn(), playCoreMix: vi.fn(), playCoreMerge: vi.fn(), playRollCore: vi.fn(), playCoinRefund: vi.fn(),
      });
    rewarded.mockResolvedValueOnce({ rewarded: false });
    await act('armory:vanguard');
    expect(persist).not.toHaveBeenCalled();
    const watching = act('armory:vanguard');
    expect(rewarded).toHaveBeenLastCalledWith('armory_vanguard');
    const duplicate = act('armory:vanguard');
    const premature = act('start');
    current = structuredClone(s);
    await Promise.all([watching, duplicate, premature]);
    expect(hasVanguardReady(s)).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(playUpgrade).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenLastCalledWith('✓ 先锋增援已就绪，下一局开战自动生效');
    expect(close).not.toHaveBeenCalled();
    expect(e.phase).toBe('title');
    expect(current.activeRun).toEqual(prior);
    current = migrateGameSave(JSON.parse(JSON.stringify(current)));
    expect(hasVanguardReady(current)).toBe(true);
    await act('armory:vanguard');
    expect(rewarded).toHaveBeenCalledTimes(2);
    const grant = current.vanguardGrantId;
    expect(e.resumeRun(current.activeRun!)).toBe(true);
    expect(e.vanguardActive).toBe(false);
    expect(hasVanguardReady(current)).toBe(true);
    e.showTitle();
    e.events.on('run:started', () => {
      expect(current.activeRun?.runSeed).toBe(901);
      e.applyToSave(current, true, 'checkpoint');
      expect(current.consumedVanguardIds).toEqual([grant]);
      expect(current.activeRun).toMatchObject({ vanguardActive: true, vanguardOverdriveTimer: 60,
        vanguardDrops: [{ color: 'red', tier: 2 }, { color: 'yellow', tier: 2 }] });
    });
    await act('start_confirmed');
    expect(e.phase).toBe('playing');
    expect(close).toHaveBeenCalledOnce();
    expect(hasVanguardReady(current)).toBe(false);
    expect(rewarded).toHaveBeenCalledTimes(2);
  });

  it('holds the grant and checkpoint through cancel, overwrite, high difficulty and an interrupted trial', async () => {
    const { e, s, act } = setup();
    e.startRun(812);
    e.applyToSave(s, true, 'checkpoint');
    e.showTitle();
    e.armory.bestDistrict = 7;
    e.armory.selectSector(7);
    grantVanguard(s, 'confirmed');
    let modal: UiModal = 'none';
    const launch = createRunLauncher(e, () => s, act, next => { modal = next; });
    await launch('start', modal);
    expect(modal).toBe('confirm_overwrite_run');
    await launch('confirm_new_run_overwrite', modal);
    expect(modal).toBe('confirm_high_diff');
    expect(s.activeRun?.runSeed).toBe(812);
    expect(hasVanguardReady(s)).toBe(true);
    await launch('close_modal', modal);
    modal = 'themes';
    rewarded.mockResolvedValueOnce({ rewarded: false });
    await launch('trial_theme:alien', modal);
    await launch('confirm_new_run_overwrite', modal);
    await launch('start_confirmed', modal);
    expect(e.phase).toBe('title');
    expect(hasVanguardReady(s)).toBe(true);
    expect(s.activeRun?.runSeed).toBe(812);
    await launch('start', 'none');
    await launch('confirm_new_run_overwrite', modal);
    await launch('reset_easy_start', modal);
    expect(e.phase).toBe('playing');
    expect(e.difficultyTier).toBe('easy');
    expect(e.themeId).toBe('industrial');
    expect(e.vanguardActive).toBe(true);
    expect(hasVanguardReady(s)).toBe(false);
  });

  it('survives two cold starts through SDK dual-slot storage with WeChat host primitives', async () => {
    const disk = new Map<string, string>();
    function boot() {
      const backend = miniGameStorage({
        getStorageSync: key => disk.get(key) ?? '',
        setStorageSync: (key, value) => disk.set(key, value),
        removeStorageSync: key => disk.delete(key),
      });
      const store = new DualSlotLocalStore({
        storageKey: 'test_save', createDefault: createDefaultSave, migrate: migrateGameSave, backend,
      });
      const save = store.load();
      const engine = new GameEngine();
      engine.hydrateFromSave(save);
      engine.events.on('run:started', () => store.save(engine.applyToSave(save, true, 'checkpoint')));
      const handle = createArmoryActions(engine, { armorySlot: 0, conflicts: [], adsAvailable: true },
        () => save, () => store.save(engine.applyToSave(save)), vi.fn(), vi.fn());
      return { engine, save, handle };
    }
    const first = boot();
    first.engine.startRun(71);
    first.engine.showTitle();
    await first.handle('armory:vanguard');
    const second = boot();
    expect(disk.size).toBe(2);
    expect(second.save.activeRun?.runSeed).toBe(71);
    expect(hasVanguardReady(second.save)).toBe(true);
    await second.handle('start_confirmed');
    const third = boot();
    expect(hasVanguardReady(third.save)).toBe(false);
    expect(third.save.consumedVanguardIds).toEqual([first.save.vanguardGrantId]);
    expect(third.save.activeRun?.vanguardDrops).toHaveLength(2);
    expect(third.engine.resumeRun(third.save.activeRun!)).toBe(true);
    expect(third.engine.vanguardOverdriveTimer).toBe(60);
    expect(rewarded).toHaveBeenCalledOnce();
  });

  it('rejects replay in both merge directions and retains an independent new grant', () => {
    const old = createDefaultSave();
    expect(grantVanguard(old, 'A')).toBe(true);
    expect(grantVanguard(old, 'B')).toBe(false);
    const spent = structuredClone(old);
    expect(consumeVanguard(spent, 12)).toBe(true);
    expect(consumeVanguard(spent, 13)).toBe(false);
    expect(grantVanguard(spent, 'A')).toBe(false);
    old.revision = 999;
    for (const merged of [mergeGameSaves(old, spent), mergeGameSaves(spent, old)]) {
      expect(hasVanguardReady(merged)).toBe(false);
      expect(merged.consumedVanguardIds).toEqual(['A']);
      expect(mergeGameSaves(merged, old)).toEqual(merged);
    }
    grantVanguard(spent, 'B');
    expect(mergeGameSaves(old, spent).vanguardGrantId).toBe('B');
    expect(mergeGameSaves(spent, old).vanguardGrantId).toBe('B');
    expect(hasAdProgress(spent)).toBe(true);
  });

  it('keeps 32 unique spent IDs and rejects an evicted old dated grant', () => {
    const s = createDefaultSave(), old = createDefaultSave();
    for (let i = 0; i < 41; i++) {
      expect(grantVanguard(s, `vg-${1800000000000 + i}-test`)).toBe(true);
      if (!i) Object.assign(old, structuredClone(s));
      consumeVanguard(s, i + 1);
    }
    expect(s.consumedVanguardIds).toHaveLength(32);
    expect(new Set(s.consumedVanguardIds).size).toBe(32);
    expect(hasVanguardReady(mergeGameSaves(old, s))).toBe(false);
    expect(mergeGameSaves(s, s)).toEqual(s);
    expect(grantVanguard(s, 'vg-1800000000041-test')).toBe(true);
  });
});

describe('vanguard combat and checkpoint', () => {
  it('drops exactly two forward elite cores, freezes on pause, restores only uncollected TTL and expires damage once', () => {
    const e = new GameEngine(), save = createDefaultSave();
    e.upgrades.overclock = 4;
    e.tech.starter = true;
    const mult = vi.spyOn(e.combat, 'setWeaponDamageMultiplier');
    e.startRun(63, { vanguardAdBoost: true });
    expect(mult).toHaveBeenLastCalledWith(1.12 * 1.15);
    const drops = e.airdrops.filter(d => d.source === 'vanguard');
    expect(drops.map(d => [d.color, d.tier])).toEqual([['red', 2], ['yellow', 2]]);
    expect(drops.every(d => d.y < e.serpent.headY)).toBe(true);
    expect(e.airdrops.filter(d => d.source === 'starter')).toHaveLength(1);
    e.rewardDrops.catchDrop(drops[0].id);
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    expect(e.vanguardOverdriveTimer).toBeCloseTo(59.5);
    e.phase = 'paused';
    const ttl = drops[1].ttl, timer = e.vanguardOverdriveTimer;
    for (let i = 0; i < 100; i++) e.update(1 / 60);
    expect(e.vanguardOverdriveTimer).toBe(timer);
    e.applyToSave(save, true, 'checkpoint');
    const snap = migrateGameSave(save).activeRun!;
    expect(snap.vanguardDrops).toEqual([{ color: 'yellow', tier: 2, ttl }]);
    const resumed = new GameEngine();
    resumed.hydrateFromSave(save);
    const restored = vi.spyOn(resumed.combat, 'setWeaponDamageMultiplier');
    expect(resumed.resumeRun(snap)).toBe(true);
    expect(resumed.vanguardOverdriveTimer).toBe(timer);
    expect(resumed.airdrops.filter(d => d.source === 'vanguard')).toMatchObject(snap.vanguardDrops!);
    expect(restored).toHaveBeenLastCalledWith(1.12 * 1.15);
    resumed.devRules = { playerInvincible: true, autoSpawn: false, autoBoss: false, playerWeapons: false };
    resumed.combat.buildings = [];
    for (let i = 0; i < 3570; i++) resumed.update(1 / 60);
    expect(resumed.vanguardOverdriveTimer).toBe(0);
    expect(restored).toHaveBeenLastCalledWith(1.12);
    expect(resumed.vanguardActive).toBe(true);
    expect(resumed.captureRunSnapshot()?.vanguardDrops).toEqual([]);
    resumed.startRun(64);
    expect(resumed.vanguardActive).toBe(false);
    expect(resumed.vanguardOverdriveTimer).toBe(0);
  });

  it('multiplies only earned coins once across checkpoint, revive, guarantee and double', () => {
    const { e, s } = setup();
    e.startRun({ vanguardAdBoost: true });
    e.economy.addBonusLootCoins(25);
    e.applyToSave(s, true, 'checkpoint');
    expect(s.coins).toBe(30);
    e.resumeRun(migrateGameSave(s).activeRun!);
    e.phase = 'gameover';
    e.applyToSave(s, true);
    expect(s.coins).toBe(140);
    expect(e.lastRunBattleCoins).toBe(30);
    expect(e.reviveWithAd()).toBe(true);
    e.economy.addBonusLootCoins(25);
    e.phase = 'gameover';
    e.applyToSave(s, true);
    expect(s.coins).toBe(170);
    expect(e.claimDoubleCoinsWithAd(s)).toBe(60);
    expect(e.claimDoubleCoinsWithAd(s)).toBe(0);
    expect(s.coins).toBe(230);
    expect(s.totalRuns).toBe(1);
    e.economy.reset(1, 1.35, true);
    e.economy.addBonusLootCoins(99);
    expect(e.economy.getTotalEarnedCoins(3)).toBe(Math.floor(99 * 1.35 * 1.12 * 1.2));
  });
});

describe('independent permanent unlocks', () => {
  it.each([1, 2])('migrates V%i alien progress and legacy unlocks exactly once', schemaVersion => {
    for (const [before, after] of [[0, 0], [1, 2], [2, 4], [3, 5], [8, 5]]) {
      const migrated = migrateGameSave({
        schemaVersion, unlockedThemes: ['industrial', 'cyber'],
        themeAdProgress: { tokusatsu: before }, serpentAdProgress: { alien: before },
      });
      expect(migrated.serpentDecoupled).toBe(true);
      expect(migrated.unlockedSerpents).toContain('cyber');
      expect(migrated.themeAdProgress.alien).toBe(after);
      expect(migrated.serpentAdProgress?.alien).toBe(after);
      expect(migrated.unlockedThemes.includes('alien')).toBe(before >= 3);
      expect(migrated.unlockedSerpents?.includes('alien')).toBe(before >= 3);
      expect(migrateGameSave(migrated)).toEqual(migrated);
    }
  });

  it.each([['alien', 4800, 6800, 5], ['cyber', 2400, 3600, 3]] as const)(
    'charges independent prices for %s and blocks ad actions on ad-free hosts', async (id, map, skin, count) => {
      const { e, s, act, ui } = setup(false);
      expect(THEME_PROFILES[id]).toMatchObject({ unlockCoins: map, unlockAdsRequired: count });
      expect(SERPENTS[id]).toMatchObject({ unlockCoins: skin, unlockAdsRequired: count });
      s.coins = map + skin - 1;
      await act(`coin_unlock_theme:${id}`);
      expect(s.coins).toBe(skin - 1);
      e.syncMetaFromSave(migrateGameSave(s));
      expect(e.isSerpentUnlocked(id)).toBe(false);
      await act(`armory:skin:${id}`);
      expect(ui.armoryPreviewSkin).toBe(id);
      await act(`armory:ad_unlock_skin:${id}`);
      await act('armory:vanguard');
      expect(rewarded).not.toHaveBeenCalled();
      await act(`armory:coin_unlock_skin:${id}`);
      expect(e.isSerpentUnlocked(id)).toBe(false);
      s.coins++;
      await act(`armory:coin_unlock_skin:${id}`);
      expect(s.coins).toBe(0);
      expect(migrateGameSave(s).activeSerpent).toBe(id);
      expect(ui.armoryPreviewSkin).toBeNull();
      s.coins = skin;
      await act(`armory:coin_unlock_skin:${id}`);
      expect(s.coins).toBe(skin);
    });

  it('retains new partial progress at zero runs, without giving the paired unlock', async () => {
    const { e, s, act } = setup();
    expect(hasAdProgress(s)).toBe(false);
    for (let i = 1; i <= 4; i++) {
      await act('ad_unlock_theme:alien');
      expect(migrateGameSave(s).themeAdProgress.alien).toBe(i);
      expect(hasAdProgress(s)).toBe(true);
      expect(e.unlockedThemes).not.toContain('alien');
    }
    await act('ad_unlock_theme:alien');
    expect(e.unlockedThemes).toContain('alien');
    const remote = setup();
    for (let i = 0; i < 4; i++) await remote.act('armory:ad_unlock_skin:alien');
    const merged = mergeGameSaves(s, remote.s);
    expect(merged.serpentAdProgress?.alien).toBe(4);
    expect(merged.unlockedSerpents).not.toContain('alien');
    await remote.act('armory:ad_unlock_skin:alien');
    expect(remote.s.activeSerpent).toBe('alien');
    expect(remote.s.unlockedThemes).not.toContain('alien');
  });
});

describe('armory capacity and legacy valuation', () => {
  it('buys the last pack with the voucher and awards two free rolls at cap', async () => {
    const { e, s, act } = setup();
    s.coins = 840;
    e.armory.state.adDiscountPack = true;
    await act('armory:expand');
    expect(s.coins).toBe(0);
    expect(s.armory?.unlockedSlots).toBe(15);
    expect(s.armory?.adDiscountPack).toBeUndefined();
    await act('armory:assist');
    await act('armory:assist');
    expect(s.armory?.freeRolls).toBe(2);
    expect(rewarded).toHaveBeenCalledOnce();
    expect(MAX_SEGMENTS).toBe(200);
  });

  it.each([[15, 1200], [20, 3600], [25, 7600], [50, 67600]])('retains %i slots, presets, value and pending core', (unlockedSlots, value) => {
    const s = createDefaultSave();
    delete s.serpentDecoupled;
    const slots = generateArmoryTemplate('balanced', unlockedSlots, true, 2);
    const presets = [slots, slots, slots];
    const pendingCore = { color: 'purple', tier: 2 } as const;
    Object.assign(s.armory!, { unlockedSlots, slots, presets, pendingCore, freeRolls: 19, adDiscountPack: true, shieldPity: 7 });
    const migrated = migrateGameSave(s);
    expect(migrated.armory).toMatchObject({ unlockedSlots, slots, pendingCore, presets, freeRolls: 21, shieldPity: 7 });
    expect(migrated.armory?.adDiscountPack).toBeUndefined();
    expect(migrateGameSave(migrated)).toEqual(migrated);
    expect(getTotalInvestedArmoryValue(migrated.armory)).toBe(value);
    if (unlockedSlots > 15) {
      const higherRevision = { ...createDefaultSave(), revision: 52 };
      expect(mergeGameSaves(higherRevision, s).armory).toMatchObject({ unlockedSlots, slots, pendingCore, presets });
    }
    const e = new GameEngine();
    e.hydrateFromSave(migrated);
    expect(e.armory.purchaseExpandPack(100000)).toMatchObject({ ok: false, coins: 100000, newMax: unlockedSlots });
    expect(e.armory.claimDailyAd('2026-12-29')).toBe('free_rolls');
    expect(e.armory.state.freeRolls).toBe(23);
    e.startRun(29);
    expect(e.serpent.segments).toHaveLength(unlockedSlots);
  });
});

it.each([[748, 1619], [1200, 920]])('preserves the disabled revive row and fixed bonus target at %i x %i', (w, h) => {
  const { e, s } = setup();
  const labels: string[] = [];
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = new Proxy({
    canvas: { width: w, height: h }, measureText: (v: string) => ({ width: v.length * 12 }),
    fillText: (t: string) => labels.push(t), createLinearGradient: gradient, createRadialGradient: gradient,
  }, { get: (o, k) => Reflect.get(o, k) ?? noop }) as unknown as CanvasRenderingContext2D;
  const ui = new CanvasUiRenderer(ctx);
  e.setViewport(w, h);
  e.startRun(19);
  e.economy.addBonusLootCoins(50);
  e.phase = 'gameover';
  e.applyToSave(s, true);
  const draw = () => {
    labels.length = 0;
    ui.render(e, s, 'none');
    return ui.hitRects.find(r => r.id === 'double_coins_ad');
  };
  const bonus = draw()!;
  const revive = ui.hitRects.find(r => r.id === 'revive_ad')!;
  expect(bonus.y - revive.y).toBe(h > w ? 72 : 50);
  e.reviveUsed = true;
  expect(draw()).toEqual(bonus);
  expect(labels).toContain('本局复活已用尽 (1/1)');
  expect(labels).toContain('看广告再领 +50 金币');
  expect(ui.hitRects.some(r => r.y < revive.y + revive.h && r.y + r.h > revive.y)).toBe(false);
  e.runEndReason = 'extracted';
  expect(draw()).toBeDefined();
  expect(labels).not.toContain('本局复活已用尽 (1/1)');
  e.runEndReason = 'defeat';
  ui.adsAvailable = false;
  expect(draw()).toBeUndefined();
  expect(labels).not.toContain('本局复活已用尽 (1/1)');

  e.showTitle();
  e.armory.state.unlockedSlots = 25;
  ui.armoryPreviewSkin = 'alien';
  for (const ads of [false, true]) {
    ui.adsAvailable = ads;
    ui.render(e, s, 'armory');
    const ids = ui.hitRects.map(r => r.id);
    expect(ids).toContain('armory:coin_unlock_skin:alien');
    expect(ids.includes('armory:ad_unlock_skin:alien')).toBe(ads);
    expect(ids).not.toContain('armory:expand');
    for (const r of ui.hitRects.filter(r => r.id.includes('unlock_skin'))) {
      expect(ui.hitTest(r.x + r.w / 2, r.y + r.h / 2)).toBe(r.id);
      expect(r.x + r.w).toBeLessThanOrEqual(w);
    }
  }
  grantVanguard(s, 'ready');
  draw();
  expect(labels).toContain('✓ 先锋增援已就绪');
  expect(ui.hitRects.some(r => r.id === 'armory:vanguard')).toBe(true);
});
