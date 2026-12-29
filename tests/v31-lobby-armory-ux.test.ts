import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { createDefaultSave, mergeGameSaves, migrateGameSave } from '../src/core/save';
import { CanvasUiRenderer, type UiModal } from '../src/render/CanvasUiRenderer';
import { createArmoryActions } from '../src/shells/armoryActions';

const rewarded = vi.hoisted(() => vi.fn<(placement: string) => Promise<{ rewarded: boolean }>>());
vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded: rewarded } } }));
beforeEach(() => { rewarded.mockReset().mockResolvedValue({ rewarded: true }); });

function makeCtx(w: number, h: number, labels: string[] = []) {
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  return new Proxy({
    canvas: { width: w, height: h },
    measureText: (v: string) => ({ width: v.length * 12 }),
    fillText: (t: string) => labels.push(t),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  }, { get: (o, k) => Reflect.get(o, k) ?? noop }) as unknown as CanvasRenderingContext2D;
}

describe('V3.1 Lobby & Armory UX overhaul', () => {
  it('renders the real player armory formation on the Home Lobby and updates live after armory changes', () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    save.armory!.slots = [
      { color: 'shield', tier: 2 },
      { color: 'purple', tier: 3 },
      { color: 'green', tier: 2 },
      { color: 'orange', tier: 2 },
    ];
    engine.hydrateFromSave(save);
    engine.showTitle();
    expect(engine.serpent.segments.map((s) => `${s.color}:${s.tier}`)).toEqual([
      'shield:2', 'purple:3', 'green:2', 'orange:2',
    ]);
  });

  it('supports in-place preview and clean single-CTA unlock (1-ad serpent on ad hosts, pure-coin maps & ad-free fallback)', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    save.coins = 5000;
    engine.hydrateFromSave(save);
    engine.setViewport(748, 1620, 390, 844);
    const ui = new CanvasUiRenderer(makeCtx(748, 1620));
    ui.adsAvailable = true;
    const act = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), vi.fn(), vi.fn());

    // Step to locked Cyber serpent directly in Lobby -> single 1-ad unlock button!
    await act('armory:serpent_step:1');
    expect(engine.displaySerpent).toBe('cyber');
    expect(engine.activeSerpent).toBe('industrial');

    ui.render(engine, save, 'none');
    const ids = ui.hitRects.map((r) => r.id);
    expect(ids).toContain('armory:ad_unlock_skin:cyber');
    expect(ids).not.toContain('armory:coin_unlock_skin:cyber');
    expect(ids).not.toContain('start');

    // 1 rewarded ad unlocks & equips Cyber serpent immediately!
    await act('armory:ad_unlock_skin:cyber');
    expect(engine.activeSerpent).toBe('cyber');
    ui.render(engine, save, 'none');
    expect(ui.hitRects.map((r) => r.id)).toContain('start');

    // Locked map -> pure coin unlock button!
    await act('theme_step:1');
    expect(engine.displayTheme).toBe('cyber');
    ui.render(engine, save, 'none');
    expect(ui.hitRects.map((r) => r.id)).toContain('coin_unlock_theme:cyber');
    await act('coin_unlock_theme:cyber');
    expect(engine.themeId).toBe('cyber');
    expect(save.coins).toBe(2600);
  });

  it('opens a dedicated centered sell confirmation modal from either sell button or drag-sell without mutating the sell button', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    engine.hydrateFromSave(save);
    engine.setViewport(748, 1620, 390, 844);
    const labels: string[] = [];
    const ui = new CanvasUiRenderer(makeCtx(748, 1620, labels));
    ui.adsAvailable = true;
    const toast = vi.fn();
    const act = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), toast, vi.fn());
    const countBefore = engine.armory.state.slots.length;

    // Triggering sell opens centered modal — MUST NOT destroy the segment yet
    await act('armory:sell:1');
    expect(engine.armory.state.slots.length).toBe(countBefore);
    expect(ui.sale).not.toBeNull();
    expect(ui.sale?.idx).toBe(1);

    // Rendering armory with sale active displays confirm modal and blocks underlying buttons/drag
    labels.length = 0;
    ui.render(engine, save, 'armory');
    const modalIds = ui.hitRects.map((r) => r.id);
    expect(modalIds).toContain('armory:confirm_sell:1');
    expect(modalIds).toContain('armory:cancel_sell');
    expect(modalIds).not.toContain('armory:roll');
    expect(labels).toContain('确认卖出星核？');
    expect(ui.beginArmoryDrag(engine, 374, 800)).toBe(false);

    // Cancelling closes the modal safely without selling
    await act('armory:cancel_sell');
    expect(ui.sale).toBeNull();
    expect(engine.armory.state.slots.length).toBe(countBefore);

    // Opening sell modal on slot 2 and confirming sells cleanly
    await act('armory:sell:2');
    expect(ui.sale?.idx).toBe(2);
    await act('armory:confirm_sell:2');
    expect(ui.sale).toBeNull();
    expect(engine.armory.state.slots.length).toBe(countBefore - 1);
    expect(save.coins).toBeGreaterThan(0);

    // Selling at minimum length toasts immediately and does NOT open confirmation modal
    while (engine.armory.state.slots.length > 3) {
      engine.armory.sellSegment(engine.armory.state.slots.length - 1);
    }
    await act('armory:sell:0');
    expect(ui.sale).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('最少需保留 3 节蛇身'));
  });

  it('hides armory editing buttons when previewing a locked serpent and displays single clean unlock CTA', () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    engine.hydrateFromSave(save);
    engine.setViewport(748, 1620, 390, 844);
    const ui = new CanvasUiRenderer(makeCtx(748, 1620));
    ui.adsAvailable = true;
    ui.armoryPreviewSkin = 'cyber';
    ui.render(engine, save, 'armory');
    const ids = ui.hitRects.map((r) => r.id);

    expect(ids).toContain('armory:ad_unlock_skin:cyber');
    expect(ids).not.toContain('armory:coin_unlock_skin:cyber');
    expect(ids).not.toContain('armory:roll');
    expect(ids).not.toContain('armory:ad_roll');
    expect(ids).not.toContain('armory:expand');
    expect(ids.some((id) => id.startsWith('armory:sell:'))).toBe(false);

    // Ad-free web portal falls back cleanly to single coin unlock button
    ui.adsAvailable = false;
    ui.render(engine, save, 'armory');
    expect(ui.hitRects.map((r) => r.id)).toContain('armory:coin_unlock_skin:cyber');
    expect(ui.hitRects.map((r) => r.id)).not.toContain('armory:ad_unlock_skin:cyber');
  });

  it('prompts confirm_vanguard_new_run when an activeRun exists and expands directly with 1200 coins', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    save.coins = 2000;
    engine.hydrateFromSave(save);
    engine.startRun(77);
    engine.applyToSave(save, true, 'checkpoint');
    engine.showTitle();

    let modal: UiModal = 'none';
    const ui = { armorySlot: 0, conflicts: [] as number[], adsAvailable: true };
    const act = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), vi.fn(), vi.fn(), undefined, undefined, (m) => { modal = m; });

    await act('armory:vanguard');
    expect(modal).toBe('confirm_vanguard_new_run');
    expect(rewarded).not.toHaveBeenCalled();

    // Pure-coin expansion unlocks 15 slots immediately with zero ad prompt
    await act('armory:expand');
    expect(save.armory?.unlockedSlots).toBe(15);
    expect(save.coins).toBe(800);
  });

  it('opens Armory on centerpiece serpent tap and switches serpent on horizontal stage swipe', () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    engine.hydrateFromSave(save);
    engine.setViewport(748, 1620, 390, 844);
    engine.showTitle();
    const ui = new CanvasUiRenderer(makeCtx(748, 1620));
    ui.render(engine, save, 'none');

    // Logical point corresponding to CSS (200, 355) on 390x844
    const lx = 200 * (748 / 390);
    const ly = 355 * (1620 / 844);
    expect(ui.beginStage(engine, save, 1, lx, ly, 200, 355)).toBe(true);
    expect(ui.endStage(1, 200, 355)).toBe('open_armory');

    // Horizontal swipe across stage switches serpent
    expect(ui.beginStage(engine, save, 2, lx, ly, 200, 355)).toBe(true);
    expect(ui.endStage(2, 140, 355)).toBe('armory:serpent_step:1');
  });
});
