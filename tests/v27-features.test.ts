import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { createDefaultSave, mergeGameSaves, migrateGameSave } from '../src/core/save';
import { ArmorySystem } from '../src/core/systems/ArmorySystem';
import { getCoreSellValue } from '../src/core/data/armory';
import { CanvasUiRenderer, type UiModal } from '../src/render/CanvasUiRenderer';
import { SoundEngine } from '../src/render/SoundEngine';
import { createArmoryActions } from '../src/shells/armoryActions';
import { createBattleActions } from '../src/shells/battleActions';

const showRewarded = vi.hoisted(() => vi.fn<(placement: string) => Promise<{ rewarded: boolean }>>());
vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded } } }));
beforeEach(() => { showRewarded.mockReset(); });

function battle() {
  const engine = new GameEngine();
  const save = createDefaultSave();
  engine.hydrateFromSave(save);
  engine.startRun(27);
  const checkpoint = () => engine.applyToSave(save, true, 'checkpoint');
  const settle = vi.fn(() => engine.applyToSave(save, true));
  engine.events.on('run:gameover', settle);
  const modal = vi.fn();
  const action = createBattleActions(engine, { adsAvailable: true }, () => save,
    () => engine.applyToSave(save), checkpoint, modal, vi.fn(), vi.fn());
  return { engine, save, checkpoint, settle, action, modal };
}

describe('extraction and battle rewards', () => {
  it('ends a live run once, clears its checkpoint and never grants the starter guarantee', () => {
    expect(new GameEngine().extractRun()).toBe(false);
    const { engine, save, checkpoint, settle } = battle();
    checkpoint();
    expect(save.activeRun).toBeTruthy();
    expect(engine.extractRun()).toBe(true);
    expect(engine.phase).toBe('gameover');
    expect(engine.runEndReason).toBe('extracted');
    expect(engine.extractRun()).toBe(false);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(engine.reviveWithAd()).toBe(false);
    expect(engine.claimDoubleCoinsWithAd(save)).toBe(0);
    engine.applyToSave(save, true);
    expect(save).toMatchObject({ coins: 0, activeRun: null, totalRuns: 1 });
    expect(engine.economy.settlement.starterGuaranteeAwarded).toBe(false);
    engine.startRun();
    expect(engine.runEndReason).toBe('defeat');
    engine.phase = 'gameover';
    engine.applyToSave(save, true);
    expect(save.coins).toBe(140);
    expect(engine.lastRunBattleCoins).toBe(0);
  });

  it('requires a second tap and doubles only actual earnings, including prior checkpoints', async () => {
    const { engine, save, checkpoint, action, modal } = battle();
    engine.economy.addBonusLootCoins(16);
    checkpoint();
    engine.economy.addBonusLootCoins(5);
    engine.phase = 'paused';
    action('request_extract', 'none');
    expect(modal).toHaveBeenCalledWith('confirm_extract');
    action('confirm_extract_now', 'none');
    expect(engine.phase).toBe('paused');
    action('confirm_extract_now', 'confirm_extract');
    expect(save.coins).toBe(21);
    expect(engine.lastRunBattleCoins).toBe(21);
    await action('revive_ad', 'none');
    expect(showRewarded).not.toHaveBeenCalled();
    showRewarded.mockResolvedValueOnce({ rewarded: false }).mockResolvedValueOnce({ rewarded: true });
    await action('double_coins_ad', 'none');
    expect(save.coins).toBe(21);
    await action('double_coins_ad', 'none');
    await action('double_coins_ad', 'none');
    engine.applyToSave(save, true);
    expect(showRewarded).toHaveBeenCalledTimes(2);
    expect(engine.lastRunBattleCoins).toBe(21);
    expect(save.coins).toBe(42);
    expect(save.totalRuns).toBe(1);
  });

  it('keeps the claimed flag across defeat, revive, reload and extraction', () => {
    const { engine, save, checkpoint } = battle();
    engine.economy.addBonusLootCoins(9);
    engine.phase = 'gameover';
    engine.applyToSave(save, true);
    expect(engine.claimDoubleCoinsWithAd(save)).toBe(9);
    expect(engine.reviveWithAd()).toBe(true);
    checkpoint();
    const next = new GameEngine();
    next.resumeRun(migrateGameSave(save).activeRun!);
    next.extractRun();
    next.applyToSave(save, true);
    expect(next.lastRunCoins).toBe(9);
    expect(next.claimDoubleCoinsWithAd(save)).toBe(0);
    expect(save.coins).toBe(149);
  });

  it('keeps queued combat rewards intact when the field is full', () => {
    const { engine } = battle();
    const rewards = engine.rewardDrops;
    const fill = (id: string, count: number) => rewards.commit({
      id, source: 'boss', committed: false,
      cores: Array.from({ length: count }, () => ({ color: 'red', tier: 1 })),
    });
    expect(fill('full', 10)).toBe(true);
    expect(rewards.rewardQueue).toHaveLength(2);
    engine.phase = 'paused';
    expect(engine.claimTacticalAirdrop()).toBe(true);
    expect(fill('second', 3)).toBe(true);
    expect(rewards.rewardQueue).toHaveLength(5);
    expect(engine.airdrops.filter(d => d.source === 'tactical')).toHaveLength(1);
  });

  it.each(['easy', 'normal', 'hard', 'hell'] as const)('limits sector reminders on %s', tier => {
    const { engine } = battle();
    engine.armory.bestDistrict = 10;
    engine.startRun(27, { difficultyTier: tier });
    engine.district = 2;
    engine['handleBossDefeated']();
    expect(engine.bannerText).not.toContain('凯旋撤离');
    engine['handleBossDefeated']();
    expect(engine.bannerText.includes('凯旋撤离')).toBe(tier === 'easy' || tier === 'normal');
  });

  it('keeps pause overlay clean without tactical_airdrop ad button while preserving engine tactical drop API', () => {
    const { engine, save } = battle();
    expect(engine.claimTacticalAirdrop()).toBe(false);
    engine.phase = 'paused';
    const noop = () => {};
    const gradient = () => ({ addColorStop: noop });
    const ui = new CanvasUiRenderer(new Proxy({
      canvas: { width: 748, height: 1620 }, measureText: (s: string) => ({ width: s.length * 14 }),
      createLinearGradient: gradient, createRadialGradient: gradient,
    }, { get: (o, k) => Reflect.get(o, k) ?? noop }) as unknown as CanvasRenderingContext2D);
    ui.adsAvailable = true;
    engine.setViewport(748, 1620, 390, 844);
    ui.render(engine, save, 'none');
    expect(ui.hitRects.map(r => r.id)).not.toContain('tactical_airdrop');
    expect(engine.claimTacticalAirdrop()).toBe(true);
    expect(engine.phase).toBe('playing');
    const drops = engine.airdrops.filter(d => d.source === 'tactical');
    expect(drops).toHaveLength(1);
    const [drop] = drops;
    expect(drop).toMatchObject({ tier: 2, golden: true });
    expect(['green', 'orange', 'purple']).toContain(drop.color);
    const { headX, headY, headAngle } = engine.serpent;
    expect((drop.x - headX) * Math.cos(headAngle) + (drop.y - headY) * Math.sin(headAngle)).toBeGreaterThan(0);
    engine.applyToSave(save, true, 'checkpoint');
    const restored = migrateGameSave(save);
    expect(restored.activeRun?.tacticalAirdropSectors).toEqual([0]);
    const next = new GameEngine();
    expect(next.resumeRun(restored.activeRun!)).toBe(true);
    expect(next.airdrops).toHaveLength(1);
    expect(next.airdrops[0]).toMatchObject({ color: drop.color, tier: 2, ttl: drop.ttl });
    expect(next.tapAirdrop(next.airdrops[0].id)).toBe(true);
    expect(next.captureRunSnapshot()?.tacticalDrops).toEqual([]);
    next.phase = 'paused';
    next.district = 3;
    expect(next.claimTacticalAirdrop()).toBe(false);
    next.district = 4;
    expect(next.claimTacticalAirdrop()).toBe(true);
    next.applyToSave(restored, true, 'checkpoint');
    save.activeRun!.savedAt += 60000;
    expect(mergeGameSaves(save, restored).activeRun?.tacticalAirdropSectors).toEqual([0, 1]);
    next.startRun();
    next.phase = 'paused';
    expect(next.canTacticalAirdrop).toBe(true);
  });
});

describe('camera presets', () => {
  it('interpolates, preserves tap and snap coordinates and freezes during drags', () => {
    const { engine, save } = battle();
    engine.setViewport(748, 1625, 390, 844);
    expect(engine.cameraZoom).toBe(1);
    const initialSnap = engine.getDragRadii('tray').snapRadius;
    for (const target of [0.82, 0.68, 1]) {
      const before = engine.cameraZoom;
      engine.cycleCameraZoom();
      expect(engine.targetZoom).toBe(target);
      engine.update(1 / 60);
      const z = engine.cameraZoom;
      expect(z).toBeGreaterThan(Math.min(before, target));
      expect(z).toBeLessThan(Math.max(before, target));
      expect(engine.getDragRadii('tray').snapRadius * z).toBeCloseTo(initialSnap);
      const p = engine.screenToWorld(322, 432);
      const enemy = engine.combat.spawnEnemy('tank', p.x, p.y, engine.serpent);
      expect(engine.handleWorldTap(p.x, p.y)).toBe(true);
      expect(engine.combat.focusTargetId).toBe(enemy.id);
      engine.combat.enemies.length = 0;
      expect(engine.beginDragFromTray(0, 322, 432)).toBe(true);
      engine.update(1 / 30);
      expect(engine.cameraZoom).toBe(z);
      const pos = engine.worldToScreen(engine.drag!.worldX, engine.drag!.worldY);
      expect(pos.x).toBeCloseTo(322);
      expect(pos.y).toBeCloseTo(432);
      engine.cancelDrag();
      engine.applyToSave(save);
      const next = new GameEngine();
      next.hydrateFromSave(mergeGameSaves(save, createDefaultSave()));
      next.startRun();
      expect(next.cameraZoom).toBe(target);
    }
  });

  it('uses the optional 20–70 segment curve only until the next manual choice', () => {
    const { engine, save } = battle();
    engine.cycleCameraZoom();
    engine.toggleAutoZoom();
    expect(engine.cameraZoomPreset).toBe('standard');
    for (const [n, target] of [[5, 1], [20, 1], [45, 0.87], [70, 0.74], [100, 0.74]]) {
      engine.serpent.reset(Array.from({ length: n }, () => ({ color: 'red', tier: 1 })));
      expect(engine.targetZoom).toBeCloseTo(target);
    }
    engine.applyToSave(save);
    expect(migrateGameSave(save).settings.autoZoom).toBe(true);
    engine.cycleCameraZoom();
    expect(engine.autoZoom).toBe(false);
    expect(engine.targetZoom).toBe(0.82);
  });
});

it('plays one reward cue after the ad and hidden audio locks both clear, even with BGM off', () => {
  const engine = new GameEngine();
  const sound = new SoundEngine(engine);
  const audio = { state: 'suspended' };
  const play = vi.fn();
  Object.assign(sound, { audio, playSfx: play, bgmVolumeScale: 0 });
  sound.suspend('ad');
  sound.suspend('hidden');
  sound.resume('ad');
  sound.playRollCore(true);
  sound.updateBgm(engine);
  expect(play).not.toHaveBeenCalled();
  audio.state = 'running';
  sound.updateBgm(engine);
  expect(play).not.toHaveBeenCalled();
  sound.resume('hidden');
  sound.updateBgm(engine);
  sound.updateBgm(engine);
  expect(play).toHaveBeenCalledTimes(1);
  expect(play.mock.calls[0][0]).toBe('ui_upgrade');
});

describe('ad rolls', () => {
  it('retains vouchers, refunds pending cores and enforces cooldown and local-day limits across reloads', () => {
    const a = new ArmorySystem();
    const now = new Date(2026, 11, 28, 12).getTime();
    a.state.pendingCore = { color: 'green', tier: 2 };
    a.state.freeRolls = 1;
    const first = a.claimAdRoll(0, now)!;
    expect(first.coins).toBe(getCoreSellValue('green', 2));
    expect(a.state.freeRolls).toBe(1);
    const save = createDefaultSave();
    a.applyToSave(save);
    const b = new ArmorySystem();
    b.hydrate(migrateGameSave(save));
    expect(b.claimAdRoll(0, now + 119999)).toBeNull();
    expect(b.state.pendingCore).toEqual(first.core);
    expect(b.claimAdRoll(0, now + 120000)?.ok).toBe(true);
    expect(b.claimAdRoll(0, now + 240000)?.ok).toBe(true);
    expect(b.claimAdRoll(0, now + 360000)).toBeNull();
    const remote = createDefaultSave();
    b.applyToSave(remote);
    save.revision = 10;
    expect(mergeGameSaves(save, remote).armory).toMatchObject({
      dailyAdRollsUsed: 3, dailyAdRollsDate: '2026-12-28', adRollReadyAt: now + 360000,
    });
    expect(b.claimAdRoll(0, now + 86400000)?.ok).toBe(true);
    b.applyToSave(save);
    expect(mergeGameSaves(remote, save).armory).toMatchObject({ dailyAdRollsUsed: 1, dailyAdRollsDate: '2026-12-29' });
  });

  it('does not spend a roll on an incomplete or duplicate ad', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    const ui = { armorySlot: 0, conflicts: [], adsAvailable: true };
    const handle = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), vi.fn(), vi.fn());
    showRewarded.mockResolvedValueOnce({ rewarded: false }).mockResolvedValueOnce({ rewarded: true });
    await handle('armory:ad_roll');
    expect(engine.armory.state.pendingCore).toBeNull();
    await Promise.all([handle('armory:ad_roll'), handle('armory:ad_roll')]);
    await handle('armory:ad_roll');
    expect(showRewarded).toHaveBeenCalledTimes(2);
    expect(save.armory?.dailyAdRollsUsed).toBe(1);
    expect(save.armory?.pendingCore).toBeTruthy();
    expect(save.coins).toBe(0);
  });
});

it.each([[748, 1625], [1200, 920]])('isolates HUD, pause, confirm and settlement actions at %i × %i', (w, h) => {
  const { engine, save } = battle();
  engine.setViewport(w, h);
  engine.completeTutorial();
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = new Proxy({
    canvas: { width: w, height: h }, measureText: (s: string) => ({ width: s.length * 14 }),
    createLinearGradient: gradient, createRadialGradient: gradient,
  }, { get: (obj, key) => Reflect.get(obj, key) ?? noop }) as unknown as CanvasRenderingContext2D;
  const ui = new CanvasUiRenderer(ctx);
  ui.setSafeArea({ top: 64, bottom: 34 });
  function draw(modal: UiModal = 'none') {
    ui.render(engine, save, modal);
    for (const r of ui.hitRects) {
      expect(ui.hitTest(r.x + r.w / 2, r.y + r.h / 2)).toBe(r.id);
      expect(r.y + r.h).toBeLessThanOrEqual(h - 34);
      expect(r.x + r.w).toBeLessThanOrEqual(w);
    }
    return ui.hitRects.map(r => r.id);
  }
  expect(draw()).toContain('cycle_zoom');
  expect(draw()).not.toContain('tactical_airdrop');
  engine.phase = 'paused';
  expect(draw()).toEqual(expect.arrayContaining(['home', 'request_restart', 'request_extract']));
  expect(draw()).not.toContain('tactical_airdrop');
  expect(draw('settings')).toEqual(expect.arrayContaining(['cycle_zoom', 'toggle_auto_zoom']));
  expect(draw('confirm_extract')).toEqual(['confirm_extract_now', 'close_modal']);
  engine.economy.addBonusLootCoins(3);
  engine.extractRun();
  expect(draw()).toContain('double_coins_ad');
  expect(draw()).not.toContain('revive_ad');
  ui.adsAvailable = false;
  expect(draw()).not.toContain('double_coins_ad');
});
