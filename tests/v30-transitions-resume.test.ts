import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { createDefaultSave, migrateGameSave } from '../src/core/save';
import { SpriteRegistry, type ImageFactory } from '../src/render/SpriteRegistry';
import { SoundEngine } from '../src/render/SoundEngine';
import { BattleTransitions, startLoading } from '../src/shells/transitions';
import { createArmoryActions, createRunLauncher } from '../src/shells/armoryActions';
import type { UiModal } from '../src/render/CanvasUiRenderer';

vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded: async () => ({ rewarded: true }) } } }));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('cold start', () => {
  it('draws immediately and hands off the only scheduled frame', () => {
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => queue.push(fn));
    const draw = vi.fn(), game = vi.fn();
    const handoff = startLoading(draw);
    expect(draw).toHaveBeenCalledOnce();
    queue.shift()!(16);
    expect(draw).toHaveBeenCalledTimes(2);
    handoff(game);
    expect(queue).toHaveLength(1);
    queue.shift()!(32);
    expect(game).toHaveBeenCalledWith(32);
    expect(queue).toHaveLength(0);
  });

  it.each([2, 3] as const)('limits decode to %i, prioritizes the active region and tolerates failures', async limit => {
    vi.useFakeTimers();
    let active = 0, peak = 0;
    const urls: string[] = [];
    const create: ImageFactory = () => ({
      width: 1, height: 1, onload: null, onerror: null,
      set src(url: string) { urls.push(url); this.onload?.(); },
      decode() {
        if (urls.length === 1) throw Error('unsupported');
        if (urls.length === 2) return Promise.reject(Error('bad webp'));
        peak = Math.max(peak, ++active);
        return new Promise<void>(resolve => setTimeout(() => { active--; resolve(); }, 3));
      },
    });
    const registry = new SpriteRegistry(create);
    expect(registry.getProgress()).toMatchObject({ ratio: 0, ready: false, loaded: 0 });
    expect(registry.getProgress().total).toBeGreaterThan(0);
    registry.preloadAll('cyber', limit);
    registry.preloadAll();
    await vi.advanceTimersByTimeAsync(300);
    expect(peak).toBe(limit);
    expect(registry.getProgress()).toMatchObject({ ready: true, ratio: 1 });
    const first = urls.slice(0, registry.getProgress().total).join(' ');
    for (const key of ['head_industrial', 'turret_red', 'exp_1', 'enemy_cyber_tank']) expect(first).toContain(key);
    expect(first).not.toContain('enemy_alien');
    await vi.runAllTimersAsync();
    expect(registry.get('hd_enemy_alien_tank')).toBeTruthy();
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('settles on hosts without decode and does not count failed images twice', async () => {
    vi.useFakeTimers();
    const registry = new SpriteRegistry(() => ({
      width: 1, height: 1, onload: null, onerror: null,
      set src(url: string) {
        if (url.includes('hero_emblem')) { this.onerror?.(); this.onerror?.(); }
        else this.onload?.();
      },
    }));
    registry.preloadAll('alien', 2);
    await vi.runAllTimersAsync();
    expect(registry.getProgress()).toMatchObject({ ratio: 1, ready: true });
    expect(registry.get('hd_hero_emblem')).toBeNull();
    expect(registry.get('hd_head_industrial')).toBeTruthy();
  });

  it('bounds stalled decodes at 450ms per image and the initial wait at 900ms', async () => {
    vi.useFakeTimers();
    const decode = vi.fn(() => new Promise<void>(() => {}));
    let count = 0;
    const registry = new SpriteRegistry(() => ({
      width: 1, height: 1, onload: null, onerror: null, decode,
      set src(_: string) { if (++count <= 2) this.onload?.(); },
    }));
    registry.preloadAll('industrial', 2);
    await vi.advanceTimersByTimeAsync(449);
    expect(count).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(count).toBe(4);
    expect(registry.getProgress().ready).toBe(false);
    await vi.advanceTimersByTimeAsync(450);
    expect(registry.getProgress().ready).toBe(true);
    expect(decode).toHaveBeenCalledTimes(2);
  });
});

describe('shell transitions', () => {
  it('deploys only once under an opaque frame, freezes through reveal and resets dt', () => {
    const e = new GameEngine();
    const t = new BattleTransitions(e, () => 0);
    const launch = vi.fn(() => e.startRun(17));
    expect(t.canSync).toBe(true);
    t.deploy(launch);
    t.deploy(launch);
    expect(t.canSync).toBe(false);
    for (const ms of [0, 129, 130, 179]) expect(t.advance(ms)).toBe(0);
    expect(launch).not.toHaveBeenCalled();
    expect(t.advance(180)).toBe(0);
    expect(e.phase).toBe('playing');
    expect(t.frame).toEqual({ kind: 'deploy', ms: 180 });
    for (const ms of [250, 399]) expect(t.advance(ms)).toBe(0);
    expect(t.busy).toBe(true);
    expect(t.advance(400)).toBe(0);
    expect(t.busy).toBe(false);
    expect(t.advance(416)).toBe(0.016);
    expect(launch).toHaveBeenCalledOnce();
    expect(t.canSync).toBe(false);
  });

  it.each(['start', 'trial_theme:alien'] as const)('defers %s through overwrite and high difficulty approval', async action => {
    const e = new GameEngine(), save = createDefaultSave();
    e.startRun(45);
    e.applyToSave(save, true, 'checkpoint');
    e.showTitle();
    e.armory.bestDistrict = 7;
    e.armory.selectSector(7);
    const t = new BattleTransitions(e, () => 0);
    const close = vi.fn();
    let modal: UiModal = 'none';
    const act = createArmoryActions(e, { armorySlot: 0, conflicts: [], adsAvailable: true },
      () => save, vi.fn(), vi.fn(), close, undefined, t.deploy);
    const launch = createRunLauncher(e, () => save, act, next => { modal = next; });
    await launch(action, modal);
    expect(modal).toBe('confirm_overwrite_run');
    await launch('confirm_new_run_overwrite', modal);
    expect(modal).toBe('confirm_high_diff');
    expect(t.busy).toBe(false);
    await launch('start_confirmed', modal);
    expect(t.busy).toBe(true);
    t.advance(150);
    expect(e.phase).toBe('title');
    expect(e.trialThemeId).toBeNull();
    expect(save.activeRun?.runSeed).toBe(45);
    t.advance(190);
    expect(close).toHaveBeenCalledOnce();
    expect(e.phase).toBe('playing');
    expect(e.themeId).toBe(action === 'start' ? 'industrial' : 'alien');
  });

  it('separates cover and pre-render even when RAF skips the whole window', () => {
    const t = new BattleTransitions(new GameEngine(), () => 0);
    const launch = vi.fn();
    t.deploy(launch);
    t.advance(600);
    expect(t.frame?.ms).toBeGreaterThanOrEqual(130);
    expect(launch).not.toHaveBeenCalled();
    t.advance(700);
    expect(launch).toHaveBeenCalledOnce();
    expect(t.frame?.ms).toBeLessThan(250);
  });

  it('freezes until 500ms, accepts stick direction, and exempts forced background pauses', () => {
    const e = new GameEngine();
    e.startRun(7);
    const t = new BattleTransitions(e, () => 0);
    e.phase = 'paused';
    expect(t.canSync).toBe(false);
    t.resume();
    e.beginTouchJoystick(80, 700);
    e.updateTouchJoystick(120, 700);
    expect(t.advance(499)).toBe(0);
    expect(e.phase).toBe('paused');
    expect(t.advance(500)).toBe(0);
    expect(e.phase).toBe('playing');
    expect(e.touchJoystick.dirX).toBe(1);
    // Unscaled time includes slow motion and hitstop. Only simulation time counts.
    e.elapsedSec = 20;
    e.serpent.combatTime = 2.99;
    e.phase = 'paused';
    t.resume();
    expect(t.ready).toBe(false);
    expect(t.advance(10000)).toBe(0);
    e.serpent.combatTime += 3;
    e.phase = 'paused';
    t.resume();
    expect(t.ready).toBe(true);
    t.advance(500);
    t.hide();
    t.show();
    t.resume();
    expect(t.ready).toBe(true);
    t.hide();
    t.show();
    t.advance(20000);
    expect(e.phase).toBe('paused');
  });

  it('matches uninterrupted combat after 100 pause/checkpoint/resume cycles', () => {
    const make = () => {
      const e = new GameEngine();
      e.armory.bestDistrict = 10;
      e.startRun(314, { startDistrict: 10, difficultyTier: 'hell', vanguardAdBoost: true });
      expect(e.combat.orbitalCooldownTimer).toBeGreaterThan(0);
      e.combat.triggerOrbitalStrike(e.serpent, { x: 200, y: 200 });
      e.serpent.reviveGrace = 0.35;
      e.serpent.boostCooldown = 8;
      e.serpent.headShieldTimer = 6;
      e.serpent.headShieldHp = 45;
      e.economy.addBonusLootCoins(20);
      return e;
    };
    const baseline = make(), e = make();
    const save = createDefaultSave(), ref = createDefaultSave();
    let now = 0, readyCount = 0;
    const t = new BattleTransitions(e, () => now);
    for (let i = 0; i < 100; i++) {
      e.phase = 'paused';
      e.applyToSave(save, true, 'checkpoint');
      const before = e.serpent.reviveGrace;
      t.resume();
      if (t.ready) {
        readyCount++;
        for (let j = 0; j < 10; j++) {
          expect(t.advance(now += 49)).toBe(0);
          expect(e.phase).toBe('paused');
        }
        now += 10;
      }
      expect(t.advance(now)).toBe(0);
      expect(e.phase).toBe('playing');
      expect(e.serpent.reviveGrace).toBe(before);
      const dt = t.advance(now += 40);
      expect(dt).toBe(0.04);
      e.update(dt);
      baseline.update(dt);
    }
    expect(readyCount).toBe(1);
    expect(e.elapsedSec).toBeCloseTo(4);
    expect(e.serpent.reviveGrace).toBe(0);
    expect(e.combat.orbitalStrikes.length).toBe(1);
    baseline.applyToSave(ref, true, 'checkpoint');
    e.applyToSave(save, true, 'checkpoint');
    expect(save.coins).toBeGreaterThan(0);
    expect(save.coins).toBe(ref.coins);
    expect(e.serpent.boostCooldown).toBe(baseline.serpent.boostCooldown);
    expect(e.vanguardOverdriveTimer).toBeCloseTo(56);
    expect(e.serpent.headShieldTimer).toBeCloseTo(2);
    expect({ ...save.activeRun, savedAt: 0 }).toEqual({ ...ref.activeRun, savedAt: 0 });
  });
});

describe('audio automation', () => {
  it.each(['bgm_industrial', 'bgm_boss_intro', 'bgm_boss'])('holds %s and cancels stale duck releases', key => {
    const e = new GameEngine();
    e.startRun(77);
    const boss = key !== 'bgm_industrial';
    if (boss) e.combat.enemies.push({ kind: 'boss' } as typeof e.combat.enemies[number]);
    const sound = new SoundEngine(e);
    const gain = { value: 0.22, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() };
    const audio = { currentTime: 10, state: 'running' };
    const track = { key, source: { stop: vi.fn() } };
    const state = sound as unknown as { activeBgm: typeof track; bossWasPresent: boolean; bossIntroEndsAt: number;
      duckBgm: (sec: number) => void; orbitalSessions: Map<number, unknown> };
    Object.assign(sound, { audio, bgmGain: { gain }, activeBgm: track, desiredBgm: key,
      bossWasPresent: boss, bossIntroEndsAt: boss ? 20 : 0, bgmVolumeScale: 0.8 });
    const stop = vi.fn();
    state.orbitalSessions.set(1, { alert: [{ node: { stop } }], impacts: [], suction: [] });
    state.duckBgm(5);
    e.phase = 'paused';
    sound.updateBgm(e);
    state.duckBgm(3);
    sound.updateBgm(e);
    expect(stop).toHaveBeenCalledOnce();
    expect(state.activeBgm).toBe(track);
    expect(state.bossWasPresent).toBe(boss);
    expect(state.bossIntroEndsAt).toBe(boss ? 20 : 0);
    expect(gain.cancelScheduledValues).toHaveBeenCalledTimes(2);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledOnce();
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.56 * 0.8 * 0.45, 10.18);
    audio.currentTime = 11;
    e.phase = 'playing';
    sound.updateBgm(e);
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.56 * 0.8, 11.28);
    expect(state.activeBgm).toBe(track);
    expect(track.source.stop).not.toHaveBeenCalled();
  });
});

describe('versioned orbital checkpoint', () => {
  it.each(['detecting', 'locked', 'firing'])('round-trips %s with pose, trigger flags and exact timers', phase => {
    const e = new GameEngine(), save = createDefaultSave();
    e.startRun(188);
    for (let i = 0; i < 24; i++) e.update(1 / 60);
    const s = e.combat.triggerOrbitalStrike(e.serpent, { x: 250, y: 250 });
    if (phase !== 'detecting') s.elapsed = s.trackDuration + s.calibrateDuration
      + (phase === 'firing' ? s.lockDuration + s.implosionDuration : 0);
    e.update(1 / 60);
    expect(s.phase).toBe(phase);
    e.combat.orbitalCooldownTimer = 7.123;
    e.combat.orbitalBarrageTimer = 17.345;
    e.serpent.reviveGrace = phase === 'detecting' ? 0.432 : 0;
    e.applyToSave(save, true, 'checkpoint');
    const fresh = new GameEngine();
    const snap = migrateGameSave(JSON.parse(JSON.stringify(save))).activeRun!;
    expect(snap.snapshotVersion).toBe(2);
    expect(fresh.resumeRun(snap)).toBe(true);
    expect(fresh.combat.captureOrbitals()).toEqual(e.combat.captureOrbitals());
    expect(fresh.serpent.captureOrbitalPose()).toEqual(e.serpent.captureOrbitalPose());
    expect(fresh.serpent.reviveGrace).toBe(e.serpent.reviveGrace);
    const impact = vi.fn();
    fresh.events.on('orbital:impact', impact);
    for (let i = 0; i < 540; i++) fresh.update(1 / 60);
    expect(impact).toHaveBeenCalledTimes(phase === 'firing' ? 0 : 1);
    expect(snap.orbitalStrikes![0]).toEqual(s);
  });

  it('continues a nearly expired cooldown without rearming it on return to the lobby', () => {
    const e = new GameEngine();
    e.armory.bestDistrict = 10;
    e.startRun(181, { startDistrict: 10 });
    e.combat.orbitalCooldownTimer = 0.025;
    const snap = e.captureRunSnapshot()!;
    e.showTitle();
    e.resumeRun(snap);
    expect(e.combat.orbitalCooldownTimer).toBe(0.025);
    e.update(1 / 60);
    expect(e.combat.orbitalStrikes).toHaveLength(0);
    e.update(1 / 60);
    expect(e.combat.orbitalStrikes).toHaveLength(1);
  });

  it('keeps staggered peers and allocates distinct IDs for the next salvo', () => {
    const e = new GameEngine();
    e.startRun(500);
    const barrage = e.combat.triggerOrbitalBarrage(e.serpent, 3);
    const next = new GameEngine();
    const snap = migrateGameSave({ ...createDefaultSave(), activeRun: e.captureRunSnapshot() }).activeRun!;
    next.resumeRun(snap);
    expect(next.combat.orbitalStrikes).toEqual(barrage);
    expect(next.combat.triggerOrbitalStrike(next.serpent).salvoId).toBeGreaterThan(barrage[0].salvoId);
  });

  it('uses legacy protection once and immediately persists v2 via run:started', () => {
    const e = new GameEngine(), save = createDefaultSave();
    e.startRun(5);
    const old = e.captureRunSnapshot()!;
    delete old.snapshotVersion;
    delete old.reviveGrace;
    delete old.orbitalStrikes;
    delete old.orbitalCooldownTimer;
    const legacy = migrateGameSave({ ...save, activeRun: old }).activeRun!;
    e.events.on('run:started', () => e.applyToSave(save, true, 'checkpoint'));
    e.resumeRun(legacy);
    expect(e.serpent.reviveGrace).toBe(2.2);
    expect(save.activeRun?.snapshotVersion).toBe(2);
    e.update(0.05);
    e.applyToSave(save, true, 'checkpoint');
    const remaining = e.serpent.reviveGrace;
    expect(remaining).toBeLessThan(2.2);
    e.resumeRun(save.activeRun!);
    expect(e.serpent.reviveGrace).toBe(remaining);
  });
});
