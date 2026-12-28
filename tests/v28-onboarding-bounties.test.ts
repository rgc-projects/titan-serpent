import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { advanceBounty, claimBounty, dailyBounties } from '../src/core/data/bounties';
import { showUpgradeHint } from '../src/core/data/metaTech';
import { createDefaultSave, mergeGameSaves, migrateGameSave } from '../src/core/save';
import { CanvasUiRenderer } from '../src/render/CanvasUiRenderer';
import { createBattleActions } from '../src/shells/battleActions';
import { bindCombatProgress } from '../src/shells/platformServices';

const showRewarded = vi.hoisted(() => vi.fn<(placement: string) => Promise<{ rewarded: boolean }>>());
vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded } } }));
afterEach(() => { vi.useRealTimers(); showRewarded.mockReset(); });

function lobby(adsAvailable = true) {
  const engine = new GameEngine();
  const state = { save: createDefaultSave() };
  const persist = vi.fn(), modal = vi.fn(), cue = vi.fn();
  const action = createBattleActions(engine, { adsAvailable }, () => state.save, persist, vi.fn(), modal, vi.fn(), cue);
  return { engine, state, save: state.save, action, persist, modal, cue };
}

describe('guided opening', () => {
  it('lets the player drag the two actual drops into a triple and a same-tier mix', () => {
    const e = new GameEngine();
    e.startRun(28);
    const [red, blue] = e.airdrops;
    expect(red).toMatchObject({ color: 'red', tier: 1 });
    expect(blue).toMatchObject({ color: 'blue', tier: 1 });
    const guide = e.getTutorialDragGuide()!;
    expect(guide.drop).toBe(red);
    expect(guide.gap.kind).toBe('upgrade');
    for (const d of [red, blue]) {
      const gap = e.serpent.findRecommendedGuide(d.x, d.y, d.color, d.tier, Infinity)!;
      const from = e.worldToScreen(d.x, d.y), to = e.worldToScreen(gap.worldX, gap.worldY);
      expect(e.beginDragFromAirdrop(d.id, from.x, from.y)).toBe(true);
      expect(e.getTutorialDragGuide()).toBeNull();
      expect(e.updateDrag(to.x, to.y)?.preview?.kind).toBe(d === red ? 'upgrade' : 'mix');
      expect(e.endDrag()).toBe(true);
      expect(e.tutorialStep).toBe(d === red ? 1 : 2);
      expect(e.getTutorialDragGuide()).toBeNull();
      expect(e.serpent.segments[1]).toMatchObject({ color: d === red ? 'red' : 'purple', tier: 2 });
    }
    expect(e.runMerges).toBe(2);
  });

  it('guides the nearest visible live drop only when playing step zero without any drag', () => {
    const e = new GameEngine();
    e.startRun(1);
    const [a, b] = e.airdrops;
    b.x = e.serpent.headX + 80; b.y = e.serpent.headY;
    expect(e.getTutorialDragGuide()?.drop).toBe(b);
    b.ttl = 0;
    expect(e.getTutorialDragGuide()?.drop).toBe(a);
    e.beginDragFromTray(0);
    expect(e.getTutorialDragGuide()).toBeNull();
    e.cancelDrag();
    e.phase = 'paused';
    expect(e.getTutorialDragGuide()).toBeNull();
    e.phase = 'playing';
    e.airdrops = [];
    expect(e.getTutorialDragGuide()).toBeNull();
  });

  it('retains the original drops for finished tutorials and sandbox runs', () => {
    const e = new GameEngine();
    e.completeTutorial();
    e.startRun();
    expect(e.airdrops.map(d => d.color)).toEqual(['red', 'yellow']);
    e.resetTutorial();
    e.devRules = { autoSupply: false };
    e.startRun();
    expect(e.getTutorialDragGuide()).toBeNull();
    expect(e.airdrops.map(d => d.color)).toEqual(['red', 'yellow']);
  });

  it('only highlights the unvisited first upgrade after a run and persists dismissal', () => {
    const { save, action, modal, persist } = lobby();
    save.coins = 140;
    expect(showUpgradeHint(save)).toBe(false);
    save.totalRuns = 1;
    expect(showUpgradeHint({ ...save, coins: 139 })).toBe(false);
    expect(showUpgradeHint({ ...save, upgrades: { ...save.upgrades, bounty: 1 } })).toBe(false);
    expect(showUpgradeHint(save)).toBe(true);
    action('open_upgrades', 'none');
    expect(modal).toHaveBeenCalledWith('upgrades');
    expect(persist).toHaveBeenCalledOnce();
    expect(showUpgradeHint(mergeGameSaves(createDefaultSave(), save))).toBe(false);
  });
});

describe('daily bounties', () => {
  it('counts all four hot events in memory and keeps checkpoint and bridge calls out of handlers', () => {
    const { engine, save } = lobby();
    const io = vi.fn();
    bindCombatProgress(engine, () => save, { recordLocal: vi.fn(), track: io }, io, io);
    engine.startRun(28);
    const xy = { x: 1, y: 2 };
    engine.events.emit('building:destroyed', { ...xy, id: 1, kind: 'factory', bounty: 100 });
    engine.events.emit('core:merged', { ...xy, color: 'red', tier: 2, chainDepth: 1 });
    engine.events.emit('core:mixed', { ...xy, color: 'purple', tier: 2 });
    engine.events.emit('boss:dying', { ...xy, district: 1, bossId: 1 });
    expect(save.bounties.progress).toEqual([1, 2, 1]);
    expect(io).not.toHaveBeenCalled();
    expect(save.revision).toBe(0);
    engine.applyToSave(save, true, 'checkpoint');
    expect(migrateGameSave(save).bounties).toEqual(save.bounties);
  });

  it('caps progress and resets progress and claims at local midnight even during combat', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
    const save = migrateGameSave({ schemaVersion: 2 });
    for (let i = 0; i < 50; i++) advanceBounty(save, 0);
    expect(save.bounties.progress[0]).toBe(40);
    expect(claimBounty(save, 0, '2026-12-31', false)).toBe(200);
    vi.setSystemTime(new Date(2027, 0, 1));
    advanceBounty(save, 1);
    expect(save.bounties).toEqual({ date: '2027-01-01', progress: [0, 1, 0], claimed: [0, 0, 0] });
    expect(save.coins).toBe(200);
  });

  it('merges each counter by max, preserves the newer day and never reissues a synced claim', () => {
    const a = createDefaultSave(), b = createDefaultSave();
    a.bounties.progress = [40, 1, 1];
    b.bounties.progress = [12, 4, 1];
    a.bounties.claimed = [1, 0, 1];
    b.bounties.claimed = [0, 2, 2];
    const merged = mergeGameSaves(a, b);
    expect(merged.bounties.progress).toEqual([40, 4, 1]);
    expect(merged.bounties.claimed).toEqual([1, 2, 2]);
    expect(claimBounty(merged, 0, merged.bounties.date, true)).toBe(0);
    expect(mergeGameSaves(merged, b).bounties).toEqual(merged.bounties);
    a.bounties.date = '2023-01-01';
    expect(mergeGameSaves(a, b).bounties).toEqual(b.bounties);
  });

  it('pays the base reward once, including when ads are unavailable', async () => {
    const { save, action, persist } = lobby(false);
    await action('bounty:base:0', 'bounties');
    save.bounties.progress[0] = 40;
    await action('bounty:claim_all_ad', 'bounties');
    await action('bounty:base:0', 'bounties');
    await action('bounty:base:0', 'bounties');
    expect(showRewarded).not.toHaveBeenCalled();
    expect(save.coins).toBe(200);
    expect(save.bounties.claimed[0]).toBe(1);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('claims all remaining daily bounties via 1 rewarded ad and serializes concurrent taps', async () => {
    const { save, action, persist, cue } = lobby();
    // Already claimed bounty 0 for free; 1 & 2 still have 0 progress
    save.bounties.progress[0] = 40;
    await action('bounty:base:0', 'bounties');
    expect(save.coins).toBe(200);

    showRewarded.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ rewarded: false }).mockResolvedValueOnce({ rewarded: true });
    await action('bounty:claim_all_ad', 'bounties');
    await action('bounty:claim_all_ad', 'bounties');
    expect(save.coins).toBe(200);

    await Promise.all([action('bounty:claim_all_ad', 'bounties'), action('bounty:claim_all_ad', 'bounties')]);
    await action('bounty:claim_all_ad', 'bounties'); // already all claimed -> no-op
    expect(showRewarded).toHaveBeenCalledWith('daily_bounty');
    expect(showRewarded).toHaveBeenCalledTimes(3);
    expect(save.coins).toBe(200 + 240 + 320);
    expect(save.bounties.claimed).toEqual([1, 1, 1]);
    expect(persist).toHaveBeenCalledTimes(2);
    expect(cue).toHaveBeenCalledTimes(2);
  });

  it('rechecks a replacement cloud save and the date after the claim-all ad', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28));
    const { save, state, action, persist } = lobby();
    showRewarded.mockImplementationOnce(async () => {
      state.save = migrateGameSave(save);
      state.save.bounties.claimed = [1, 1, 1];
      return { rewarded: true };
    }).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date(2026, 11, 29));
      dailyBounties(state.save);
      return { rewarded: true };
    });
    await action('bounty:claim_all_ad', 'bounties');
    state.save = save;
    await action('bounty:claim_all_ad', 'bounties');
    expect(save.coins).toBe(0);
    expect(save.bounties.claimed).toEqual([0, 0, 0]);
    expect(persist).not.toHaveBeenCalled();
  });
});

it.each([[748, 1620], [1680, 920]])('separates lobby and bounty targets at %i × %i', (width, height) => {
  const { engine, save } = lobby();
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ui = new CanvasUiRenderer(new Proxy({
    canvas: { width, height }, measureText: (s: string) => ({ width: s.length * 24 }),
    createLinearGradient: gradient, createRadialGradient: gradient,
  }, { get: (obj, key) => Reflect.get(obj, key) ?? noop }) as unknown as CanvasRenderingContext2D);
  engine.setViewport(width, height);
  ui.setSafeArea({ top: 84, bottom: 46 });
  save.bounties.progress = [40, 2, 1];
  save.bounties.claimed[2] = 1;
  ui.render(engine, save, 'none');
  const b = ui.hitRects.find(r => r.id === 'open_bounties')!;
  for (const r of ui.hitRects) {
    if (r !== b) expect(r.y + r.h <= b.y || r.y >= b.y + b.h || r.x >= b.x + b.w || r.x + r.w <= b.x).toBe(true);
  }
  ui.render(engine, save, 'bounties');
  expect(ui.hitRects.map(r => r.id)).toEqual(['close_modal', 'bounty:base:0', 'bounty:claim_all_ad']);
  ui.adsAvailable = false;
  ui.render(engine, save, 'bounties');
  expect(ui.hitRects.map(r => r.id)).toEqual(['close_modal', 'bounty:base:0']);
});
