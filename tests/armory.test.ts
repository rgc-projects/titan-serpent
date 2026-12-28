import { describe, expect, it, vi } from 'vitest';
import { createArmoryActions } from '../src/shells/armoryActions';
import { GameEngine } from '../src/core/GameEngine';
import {
  ARMORY_DEFAULT_SLOTS, ARMORY_EXPAND_STEP, ARMORY_NEW_MAX_SLOTS, ARMORY_MIN_SLOTS, CORE_ROLL_COST,
  generateArmoryTemplate, getArmoryExpandPackCost, getCoreSellValue, getTotalInvestedArmoryValue,
  normalizeArmory, START_CHAIN, START_SECTORS, validateArmorySlots,
} from '../src/core/data/armory';
import { getTotalInvestedMetaValue } from '../src/core/data/metaTech';
import { createDefaultSave, migrateGameSave } from '../src/core/save';
import { ArmorySystem } from '../src/core/systems/ArmorySystem';
import { hasAutoMergeConflict } from '../src/core/systems/MergeResolver';

const rewarded = vi.hoisted(() => vi.fn<() => Promise<{ rewarded: boolean }>>());
vi.mock('virtual:rgc-sdk', () => ({ sdk: { ads: { showRewarded: rewarded } } }));

describe('Titan Armory v2 (Blind-Box Forge, +5 Packs, Sell Refund, Ad Skins)', () => {
  it('starts at 10-slot limit with 5 starter segments, expands once to 15 and values all eight historical packs', () => {
    const a = new ArmorySystem();
    let coins = 120000;
    expect(a.state.unlockedSlots).toBe(ARMORY_DEFAULT_SLOTS);
    expect(a.state.slots).toEqual(START_CHAIN);
    expect(a.freeSlotCount).toBe(5);

    const expectedCosts = [1200, 2400, 4000, 6000, 8500, 11500, 15000, 19000];
    expect(getArmoryExpandPackCost(a.state.unlockedSlots)).toBe(expectedCosts[0]);
    expect(a.purchaseExpandPack(1199).ok).toBe(false);
    const res = a.purchaseExpandPack(coins);
    expect(res.ok).toBe(true);
    expect(res.added).toBe(ARMORY_EXPAND_STEP);
    coins = res.coins;
    expect(a.state.slots).toEqual(START_CHAIN);
    expect(validateArmorySlots(a.state.slots, a.state)).toBe(true);
    let invested = 0;
    for (const [index, cost] of expectedCosts.entries()) {
      const unlockedSlots = 15 + index * ARMORY_EXPAND_STEP;
      invested += cost;
      expect(getTotalInvestedArmoryValue(normalizeArmory({ unlockedSlots }))).toBe(invested);
      expect(getArmoryExpandPackCost(unlockedSlots)).toBe(Infinity);
    }
    expect(a.state.unlockedSlots).toBe(ARMORY_NEW_MAX_SLOTS);
    expect(a.purchaseExpandPack(coins).ok).toBe(false);
    expect(getTotalInvestedArmoryValue(a.state)).toBe(120000 - coins);
  });

  it('rolls blind-box cores, prevents gold-farming exploits via sell refunds, and enforces min 3 segments + 1 offense', () => {
    const a = new ArmorySystem();
    // Sell refund strictly below roll cost per ★1 constituent
    expect(getCoreSellValue('red', 1)).toBeLessThan(CORE_ROLL_COST);
    expect(getCoreSellValue('orange', 1)).toBeLessThan(CORE_ROLL_COST);
    expect(getCoreSellValue('red', 2)).toBeLessThan(CORE_ROLL_COST * 3);
    expect(getCoreSellValue('red', 3)).toBeLessThan(CORE_ROLL_COST * 9);

    // Insufficient coins fails roll
    expect(a.rollCore(CORE_ROLL_COST - 1).ok).toBe(false);
    // Valid roll deducts 180 and populates pendingCore (jackpot ★2 when rng < 0.04)
    const jackpot = a.rollCore(500, () => 0.01);
    expect(jackpot.ok).toBe(true);
    expect(jackpot.coins).toBe(500 - CORE_ROLL_COST);
    expect(jackpot.core?.tier).toBe(2);
    expect(a.state.pendingCore).toEqual(jackpot.core);

    // Selling down to min 3 segments works and refunds exact coins
    const sell1 = a.sellSegment(1); // red ★1 -> +90
    expect(sell1.ok).toBe(true);
    expect(sell1.refund).toBe(90);
    const sell2 = a.sellSegment(3); // green ★1 -> +140
    expect(sell2.ok).toBe(true);
    expect(sell2.refund).toBe(140);
    expect(a.state.slots).toHaveLength(ARMORY_MIN_SLOTS);

    // Cannot sell below 3 segments
    const blockedMin = a.sellSegment(0);
    expect(blockedMin.ok).toBe(false);
    expect(blockedMin.reason).toBe('min_length');

    // Cannot sell last offense core even with > 3 segments
    a.setSlots([
      { color: 'red', tier: 1 }, { color: 'green', tier: 1 },
      { color: 'shield', tier: 1 }, { color: 'green', tier: 1 },
    ]);
    const blockedOffense = a.sellSegment(0);
    expect(blockedOffense.ok).toBe(false);
    expect(blockedOffense.reason).toBe('last_offense');
  });

  it('allows full-cap synthesis (mix/upgrade) while blocking over-limit pure inserts and preserving pendingCore', () => {
    const a = new ArmorySystem();
    // Fill all 10/10 slots cleanly without auto-merge conflicts
    a.setSlots([
      { color: 'red', tier: 1 }, { color: 'red', tier: 1 },
      { color: 'orange', tier: 1 }, { color: 'green', tier: 1 }, { color: 'blue', tier: 1 },
      { color: 'orange', tier: 1 }, { color: 'green', tier: 1 }, { color: 'blue', tier: 1 },
      { color: 'orange', tier: 1 }, { color: 'green', tier: 1 },
    ]);
    expect(a.state.slots).toHaveLength(10);
    expect(a.freeSlotCount).toBe(0);

    // Pure insert at tail (next to green) exceeds 10/10 cap -> rejected cleanly, pendingCore preserved!
    a.state.pendingCore = { color: 'red', tier: 1 };
    const overRes = a.insertPendingAt(10);
    expect(overRes.ok).toBe(false);
    expect(overRes.overLimit).toBe(true);
    expect(a.state.pendingCore).toEqual({ color: 'red', tier: 1 });

    // Inserting that SAME pending red core next to [red, red] at gap 0 triggers ★2 triple-upgrade (10 + 1 -> 9) -> SUCCEEDS!
    const mergeRes = a.insertPendingAt(0);
    expect(mergeRes.ok).toBe(true);
    expect(mergeRes.steps).toHaveLength(1);
    expect(mergeRes.steps[0]).toMatchObject({ color: 'red', tier: 2, count: 3 });
    expect(a.state.slots[0]).toEqual({ color: 'red', tier: 2 });
    expect(a.state.slots).toHaveLength(9);
    expect(a.state.pendingCore).toBeNull();
  });

  it('supports 1:1 live-combat moveSegmentToGap reordering and chain synthesis', () => {
    const a = new ArmorySystem();
    a.setSlots([...START_CHAIN.slice(1), { color: 'blue', tier: 1 }]);
    // Move slot 4 (blue) into gap 2 (right after [red, red]) -> fuses red + blue => purple ★1!
    const res = a.moveSegmentToGap(4, 2);
    expect(res.ok).toBe(true);
    expect(res.steps).toHaveLength(1);
    expect(res.steps[0]).toMatchObject({ color: 'purple', tier: 1, count: 2 });
    expect(a.state.slots.some(s => s.color === 'purple')).toBe(true);
    expect(a.purpleEverCrafted).toBe(true);
  });

  it.each(['vanguard', 'firepower', 'balanced'] as const)('keeps %s conflict-free at every length', id => {
    for (let n = 5; n <= 50; n += 5) {
      const slots = generateArmoryTemplate(id, n, true, 0);
      expect(hasAutoMergeConflict(slots)).toBe(false);
      expect(validateArmorySlots(slots, { unlockedSlots: Math.max(10, n) })).toBe(true);
    }
  });

  it('unlocks serpent skins independently via 3 rewarded ads and migrates legacy theme unlocks cleanly', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    engine.hydrateFromSave(save);
    expect(engine.isSerpentUnlocked('industrial')).toBe(true);
    expect(engine.isSerpentUnlocked('cyber')).toBe(false);
    expect(engine.isSerpentUnlocked('alien')).toBe(false);

    const ui = { armorySlot: 0, conflicts: [] as number[], armoryPreviewSkin: null as 'industrial' | 'cyber' | 'alien' | null };
    const toasts: string[] = [];
    const handle = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), (t) => toasts.push(t), vi.fn());

    // Clicking locked skin previews it without equipping permanently
    await handle('armory:skin:cyber');
    expect(ui.armoryPreviewSkin).toBe('cyber');
    expect(engine.activeSerpent).toBe('industrial');

    // 3 rewarded ads unlock and auto-equip cyber skin!
    rewarded.mockResolvedValue({ rewarded: true });
    await handle('armory:ad_unlock_skin:cyber');
    expect(engine.serpentAdProgress.cyber).toBe(1);
    expect(engine.isSerpentUnlocked('cyber')).toBe(false);
    await handle('armory:ad_unlock_skin:cyber');
    expect(engine.serpentAdProgress.cyber).toBe(2);
    await handle('armory:ad_unlock_skin:cyber');
    expect(engine.isSerpentUnlocked('cyber')).toBe(true);
    expect(engine.activeSerpent).toBe('cyber');
    expect(ui.armoryPreviewSkin).toBeNull();

    // Persists independently across save/reload!
    const reloaded = migrateGameSave(engine.applyToSave(save));
    expect(reloaded.unlockedSerpents).toContain('cyber');
    expect(reloaded.activeSerpent).toBe('cyber');
    expect(reloaded.unlockedThemes).not.toContain('cyber');
  });

  it('normalizes V1, legacy V2 and malformed optional fields safely', () => {
    for (const schemaVersion of [1, 2]) {
      const save = migrateGameSave({ schemaVersion, bestDistrict: 3, selectedStartDistrict: 4 });
      expect(save.armory?.unlockedSlots).toBe(ARMORY_DEFAULT_SLOTS);
      expect(save.armory?.slots).toEqual(START_CHAIN);
      expect(save.selectedStartDistrict).toBe(1);
      expect(save.schemaVersion).toBe(2);
    }
    const a = normalizeArmory({ unlockedSlots: 1000, slots: [null], dailyAdDate: '2025-02-29', pendingCore: { color: 'invalid', tier: 9 } });
    expect(a).toMatchObject({ unlockedSlots: 50, dailyAdDate: '', pendingCore: null });
    expect(validateArmorySlots(a.slots, a)).toBe(true);
  });

  it('starts unlocked difficulty tiers at unified D1 with independent scaling, explicit startDistrict override, and saved policy', () => {
    for (const district of START_SECTORS) {
      const e = new GameEngine();
      e.startRun(5, { startDistrict: district });
      expect(e.district).toBe(1);
      const save = { ...createDefaultSave(), bestDistrict: district };
      e.hydrateFromSave(save);
      // Explicit startDistrict override (used by tests & POI checks) honors unlocked sector
      e.startRun(5, { startDistrict: district });
      expect(e.district).toBe(district);
      expect(e.destructionTarget).toBe(e.combat.destructionTarget);
      e.economy.recordEnemyKilled(true, false, false);
      expect(e.economy.getTotalBaseCoins()).toBe(50 + (district - 1) * 20);
      e.quickDockPolicy = 'free_mix';
      e.hydrateFromSave(migrateGameSave(e.applyToSave(save)));
      // Normal player launch ALWAYS begins at unified D1 while preserving the chosen global difficulty tier!
      e.startRun(7);
      expect(e.district).toBe(1);
      expect(e.armory.selectedStartDistrict).toBe(district);
      expect(e.quickDockPolicy).toBe('free_mix');
    }
  });

  it('handles daily ad grants (free roll + 30% pack discount) and single-flight ad dedupe', async () => {
    const engine = new GameEngine();
    const save = createDefaultSave();
    save.coins = 5000;
    engine.hydrateFromSave(save);
    const ui = { armorySlot: 0, conflicts: [] as number[] };
    const handle = createArmoryActions(engine, ui, () => save, () => engine.applyToSave(save), vi.fn(), vi.fn());

    rewarded.mockResolvedValueOnce({ rewarded: false });
    await handle('armory:assist');
    expect(engine.armory.state.freeRolls).toBe(0);

    rewarded.mockResolvedValueOnce({ rewarded: true });
    await Promise.all([handle('armory:assist'), handle('armory:assist')]);
    await handle('armory:assist');
    expect(engine.armory.state.freeRolls).toBe(1);
    expect(engine.armory.state.adDiscountPack).toBe(true);
    // 30% off first 1200 pack -> 840!
    expect(engine.armory.nextExpandPackCost).toBe(840);
    // Free roll costs 0 coins!
    const coinsBefore = save.coins;
    await handle('armory:roll');
    expect(save.coins).toBe(coinsBefore);
    expect(engine.armory.state.freeRolls).toBe(0);
    expect(engine.armory.state.pendingCore).not.toBeNull();
    // Cloud value tracks +5 expansion accurately
    await handle('armory:expand');
    expect(engine.armory.state.unlockedSlots).toBe(15);
    expect(save.coins).toBe(coinsBefore - 840);
    expect(getTotalInvestedMetaValue(save.upgrades, save.tech, engine.armory.state)).toBe(1200);
  });
});
