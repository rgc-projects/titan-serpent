import {
  ARMORY_EXPAND_STEP, ARMORY_NEW_MAX_SLOTS, ARMORY_MIN_SLOTS, CORE_ROLL_COST, DAILY_AD_ROLL_LIMIT, PURPLE_COST, REINFORCEMENTS,
  computeArmoryMaxCapacity, computeArmoryUsedCapacity, generateArmoryTemplate, getArmoryExpandPackCost,
  getCoreSellValue, EXPAND_AD_LIMIT, localDay, isStartSectorUnlocked, isSupport, normalizeArmory, validateArmorySlots,
  type ArmoryTemplate, type StartSector,
} from '../data/armory';
import type { GameSaveV2 } from '../save';
import type { CoreColor, CoreTier, PrimaryColor } from '../types';
import { simulateMerges, type MergeStep, type SegmentSeed } from './MergeResolver';

export interface SynthesisCommitResult {
  ok: boolean;
  steps: MergeStep[];
  focusIndex: number;
  overLimit?: boolean;
  reason?: 'over_limit' | 'no_offense' | 'invalid';
}

export interface CoreRollResult {
  ok: boolean;
  coins: number;
  core: SegmentSeed | null;
  usedFreeRoll: boolean;
  replacedPendingRefund?: number;
}

export interface CoreSellResult {
  ok: boolean;
  refund: number;
  sold?: SegmentSeed;
  steps: MergeStep[];
  focusIndex: number;
  reason?: 'min_length' | 'last_offense' | 'invalid';
}

export interface ExpandPackResult {
  ok: boolean;
  coins: number;
  added: number;
  newMax: number;
}

export class ArmorySystem {
  state = normalizeArmory();
  bestDistrict = 1;
  purpleEverCrafted = false;
  selectedStartDistrict: StartSector = 1;

  hydrate(save: GameSaveV2): void {
    this.state = normalizeArmory(save.armory);
    this.bestDistrict = save.bestDistrict;
    this.purpleEverCrafted = this.state.purpleUnlocked || save.purpleEverCrafted === true;
    this.selectedStartDistrict = 1;
    this.selectSector(save.selectedStartDistrict ?? 1);
  }

  applyToSave(save: GameSaveV2): void {
    save.armory = normalizeArmory(this.state);
    save.purpleEverCrafted = this.purpleEverCrafted;
    save.selectedStartDistrict = this.selectedStartDistrict;
  }

  selectSector(district: StartSector): boolean {
    if (!isStartSectorUnlocked(district, this.bestDistrict)) return false;
    this.selectedStartDistrict = district;
    return true;
  }

  get usedCapacity(): number {
    return computeArmoryUsedCapacity(this.state.slots);
  }

  get maxCapacity(): number {
    return computeArmoryMaxCapacity(this.state);
  }

  /** Number of open physical segment slots remaining before hitting unlockedSlots cap. */
  get freeSlotCount(): number {
    return Math.max(0, this.state.unlockedSlots - this.state.slots.length);
  }

  adRollStatus(now = Date.now()) {
    const date = localDay(now);
    const a = this.state;
    const used = date > a.dailyAdRollsDate ? 0 : date === a.dailyAdRollsDate ? a.dailyAdRollsUsed : DAILY_AD_ROLL_LIMIT;
    return { date, used, remaining: DAILY_AD_ROLL_LIMIT - used, cooldown: Math.max(0, Math.ceil((a.adRollReadyAt - now) / 1000)) };
  }

  claimAdRoll(coins: number, now = Date.now(), rng = Math.random): CoreRollResult | null {
    const { date, used, remaining, cooldown } = this.adRollStatus(now);
    if (!remaining || cooldown) return null;
    const result = this.drawCore(coins, rng, true);
    if (!result.ok) return null;
    this.state.dailyAdRollsDate = date;
    this.state.dailyAdRollsUsed = used + 1;
    this.state.adRollReadyAt = now + 120_000;
    return result;
  }

  get rollCost(): number {
    return CORE_ROLL_COST;
  }

  get nextPackTarget(): number {
    return Math.max(this.state.unlockedSlots, ARMORY_NEW_MAX_SLOTS);
  }

  get nextExpandPackCost(): number {
    return getArmoryExpandPackCost(this.state.unlockedSlots);
  }

  recordExpandAd(): number {
    const a = this.state;
    if (a.unlockedSlots >= ARMORY_NEW_MAX_SLOTS) return a.expandAdProgress ?? 0;
    a.expandAdProgress = Math.min(EXPAND_AD_LIMIT, (a.expandAdProgress ?? 0) + 1);
    if (a.expandAdProgress === EXPAND_AD_LIMIT) a.unlockedSlots = ARMORY_NEW_MAX_SLOTS;
    return a.expandAdProgress;
  }

  /** Alias kept for Home Lobby affordability pip & legacy callers. */
  get nextSlotCost(): number {
    return this.nextExpandPackCost;
  }

  setSlots(slots: readonly SegmentSeed[]): boolean {
    if (!validateArmorySlots(slots, this.state)) return false;
    this.state.slots = slots.map(({ color, tier }) => ({ color, tier }));
    return true;
  }

  /** Executes real in-game chain synthesis (`simulateMerges`) on a proposed Armory formation. */
  commitWithSynthesis(proposal: readonly SegmentSeed[], preferredIndex = 0): SynthesisCommitResult {
    const { segments, steps } = simulateMerges(proposal, true);
    if (segments.length > this.state.unlockedSlots) {
      return {
        ok: false,
        overLimit: true,
        reason: 'over_limit',
        steps: [],
        focusIndex: Math.max(0, Math.min(preferredIndex, this.state.slots.length - 1)),
      };
    }
    if (!validateArmorySlots(segments, this.state)) {
      return {
        ok: false,
        reason: 'no_offense',
        steps: [],
        focusIndex: Math.max(0, Math.min(preferredIndex, this.state.slots.length - 1)),
      };
    }
    if (steps.some(st => st.color === 'purple')) {
      this.purpleEverCrafted = true;
    }
    this.state.slots = segments.map(({ color, tier }) => ({ color, tier }));
    const focus = steps.length > 0
      ? Math.max(0, Math.min(steps[steps.length - 1].index, this.state.slots.length - 1))
      : Math.max(0, Math.min(preferredIndex, this.state.slots.length - 1));
    return { ok: true, steps, focusIndex: focus };
  }

  /**
   * Blind-Box Core Draw (180 gold or 1 free roll):
   * - 75% Primary (with gentle +18% pity bias toward any pair waiting for a 3-of-a-kind!)
   * - 7% ★1 shield, guaranteed after 10 misses (11th draw)
   * - 14% Hybrid (orange / green / purple)
   * - 4% Rare ★2 Gold Core (all 7 colors including ★2 shield!)
   * - Safely refunds the previous pending core's recycle value if the player re-rolls before docking.
   */
  rollCore(coins: number, rng: () => number = Math.random): CoreRollResult {
    return this.drawCore(coins, rng, false);
  }

  private drawCore(coins: number, rng: () => number, ad: boolean): CoreRollResult {
    const hasFree = ad;
    const cost = hasFree ? 0 : CORE_ROLL_COST;
    const replacedPendingRefund = this.state.pendingCore
      ? getCoreSellValue(this.state.pendingCore.color, this.state.pendingCore.tier)
      : 0;
    if (!Number.isFinite(coins) || coins + replacedPendingRefund < cost) {
      return { ok: false, coins, core: this.state.pendingCore ?? null, usedFreeRoll: false, replacedPendingRefund: 0 };
    }
    const rRarity = rng();
    const primaries: PrimaryColor[] = ['red', 'yellow', 'blue'];
    const hybrids: CoreColor[] = ['orange', 'green', 'purple'];
    let color: CoreColor;
    let tier: CoreTier = 1;

    const misses = this.state.shieldPity ?? 0;
    if (misses >= 10 || (rRarity >= 0.18 && rRarity < 0.25)) {
      color = 'shield';
    } else if (rRarity < 0.04) {
      // 4% jackpot ★2 Gold Core (7 equal colors including ★2 shield!)
      tier = 2;
      const pool: CoreColor[] = ['red', 'yellow', 'blue', 'orange', 'green', 'purple', 'shield'];
      color = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    } else if (rRarity < 0.18) {
      // 14% instant ★1 Hybrid Core
      color = hybrids[Math.min(hybrids.length - 1, Math.floor(rng() * hybrids.length))];
    } else {
      // 75% Primary Core with gentle pair-completion pity bias!
      const pairColors = new Set<PrimaryColor>();
      for (let i = 0; i + 1 < this.state.slots.length; i += 1) {
        const cur = this.state.slots[i];
        const nxt = this.state.slots[i + 1];
        if (cur.tier === 1 && nxt.tier === 1 && cur.color === nxt.color && (cur.color === 'red' || cur.color === 'yellow' || cur.color === 'blue')) {
          pairColors.add(cur.color);
        }
      }
      const weights = primaries.map(c => (pairColors.has(c) ? 1.18 : 1));
      const total = weights.reduce((a, b) => a + b, 0);
      let pick = rng() * total;
      color = primaries[0];
      for (let i = 0; i < primaries.length; i += 1) {
        pick -= weights[i];
        if (pick <= 0) { color = primaries[i]; break; }
      }
    }

    const core: SegmentSeed = { color, tier };
    this.state.shieldPity = color === 'shield' ? 0 : misses + 1;
    this.state.pendingCore = core;
    if (hasFree && !ad) this.state.freeRolls = Math.max(0, (this.state.freeRolls ?? 1) - 1);
    return {
      ok: true,
      coins: coins + replacedPendingRefund - cost,
      core,
      usedFreeRoll: hasFree,
      replacedPendingRefund,
    };
  }

  /** Evaluates inserting `core` at gap `0..slots.length` (optionally moving an existing segment `excludeIndex`). */
  previewGap(core: SegmentSeed, gapIndex: number, excludeIndex?: number): {
    segments: readonly SegmentSeed[];
    steps: MergeStep[];
    overLimit: boolean;
    noOffense: boolean;
    insertIndex: number;
  } {
    const base = this.state.slots.map(s => ({ ...s }));
    let insertIndex = Math.max(0, Math.min(base.length, gapIndex));
    if (excludeIndex !== undefined && excludeIndex >= 0 && excludeIndex < base.length) {
      base.splice(excludeIndex, 1);
      if (excludeIndex < insertIndex) insertIndex -= 1;
      insertIndex = Math.max(0, Math.min(base.length, insertIndex));
    }
    base.splice(insertIndex, 0, { color: core.color, tier: core.tier });
    const sim = simulateMerges(base, true);
    const overLimit = sim.segments.length > this.state.unlockedSlots;
    const noOffense = !sim.segments.some(s => !isSupport(s.color));
    return { segments: sim.segments, steps: sim.steps, overLimit, noOffense, insertIndex };
  }

  /** Inserts the floating pendingCore into any gap (allowing synthesis even when physically full!). */
  insertPendingAt(gapIndex: number): SynthesisCommitResult {
    const pending = this.state.pendingCore;
    if (!pending) return { ok: false, reason: 'invalid', steps: [], focusIndex: 0 };
    const safeGap = Math.max(0, Math.min(this.state.slots.length, gapIndex));
    const proposal = this.state.slots.map(s => ({ ...s }));
    proposal.splice(safeGap, 0, { color: pending.color, tier: pending.tier });
    const res = this.commitWithSynthesis(proposal, safeGap);
    if (res.ok) {
      this.state.pendingCore = null;
    }
    return res;
  }

  /** Reorders an existing segment from `fromIndex` to `targetGap` with full real-combat synthesis! */
  moveSegmentToGap(fromIndex: number, targetGap: number): SynthesisCommitResult {
    const slots = this.state.slots;
    if (fromIndex < 0 || fromIndex >= slots.length) {
      return { ok: false, reason: 'invalid', steps: [], focusIndex: 0 };
    }
    let insertAt = Math.max(0, Math.min(slots.length, targetGap));
    if (insertAt === fromIndex || insertAt === fromIndex + 1) {
      return { ok: true, steps: [], focusIndex: fromIndex };
    }
    const proposal = slots.map(s => ({ ...s }));
    const [moved] = proposal.splice(fromIndex, 1);
    if (fromIndex < insertAt) insertAt -= 1;
    proposal.splice(insertAt, 0, moved);
    return this.commitWithSynthesis(proposal, insertAt);
  }

  /** Read-only preview of selling a segment (checks min_length / last_offense & simulates resulting merges). */
  previewSellSegment(index: number): CoreSellResult {
    const slots = this.state.slots;
    if (index < 0 || index >= slots.length) {
      return { ok: false, refund: 0, steps: [], focusIndex: 0, reason: 'invalid' };
    }
    if (slots.length <= ARMORY_MIN_SLOTS) {
      return { ok: false, refund: 0, steps: [], focusIndex: index, reason: 'min_length' };
    }
    const target = slots[index];
    const remaining = slots.filter((_, i) => i !== index).map(s => ({ ...s }));
    const sim = simulateMerges(remaining, true);
    if (!sim.segments.some(s => !isSupport(s.color))) {
      return { ok: false, refund: 0, steps: [], focusIndex: index, reason: 'last_offense' };
    }
    const refund = getCoreSellValue(target.color, target.tier);
    const focusIndex = Math.max(0, Math.min(index, sim.segments.length - 1));
    return { ok: true, refund, sold: target, steps: sim.steps, focusIndex };
  }

  /** Sells/recycles a segment for a fair coin refund (enforcing min 3 segments & >= 1 offense core). */
  sellSegment(index: number): CoreSellResult {
    const slots = this.state.slots;
    if (index < 0 || index >= slots.length) {
      return { ok: false, refund: 0, steps: [], focusIndex: 0, reason: 'invalid' };
    }
    if (slots.length <= ARMORY_MIN_SLOTS) {
      return { ok: false, refund: 0, steps: [], focusIndex: index, reason: 'min_length' };
    }
    const target = slots[index];
    const remaining = slots.filter((_, i) => i !== index).map(s => ({ ...s }));
    const sim = simulateMerges(remaining, true);
    if (!sim.segments.some(s => !isSupport(s.color))) {
      return { ok: false, refund: 0, steps: [], focusIndex: index, reason: 'last_offense' };
    }
    const refund = getCoreSellValue(target.color, target.tier);
    this.state.slots = sim.segments.map(({ color, tier }) => ({ color, tier }));
    const focusIndex = Math.max(0, Math.min(index, this.state.slots.length - 1));
    return { ok: true, refund, sold: target, steps: sim.steps, focusIndex };
  }

  /** Expands maximum segment limit in clean +5 increments up to the purchase cap. */
  purchaseExpandPack(coins: number): ExpandPackResult {
    const cost = this.nextExpandPackCost;
    if (!Number.isFinite(coins) || !Number.isFinite(cost) || coins < cost || this.state.unlockedSlots >= ARMORY_NEW_MAX_SLOTS) {
      return { ok: false, coins, added: 0, newMax: this.state.unlockedSlots };
    }
    const prev = this.state.unlockedSlots;
    const next = Math.min(ARMORY_NEW_MAX_SLOTS, prev + ARMORY_EXPAND_STEP);
    this.state.unlockedSlots = next;
    delete this.state.adDiscountPack;
    delete this.state.adDiscountSlot;
    return { ok: true, coins: coins - cost, added: next - prev, newMax: next };
  }

  /** Legacy alias kept for compatibility. */
  purchaseSlot(coins: number): number {
    return this.purchaseExpandPack(coins).coins;
  }

  applyTemplate(id: ArmoryTemplate): boolean {
    const count = Math.min(this.state.unlockedSlots, Math.max(5, this.state.slots.length));
    return this.setSlots(generateArmoryTemplate(id, count, true, 0));
  }

  savePreset(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index > 2) return false;
    const presets = this.state.presets ??= [null, null, null];
    presets[index] = this.state.slots.map(slot => ({ ...slot }));
    return true;
  }

  loadPreset(index: number): boolean {
    const preset = this.state.presets?.[index];
    return !!preset && this.setSlots(preset);
  }

  // Legacy stubs kept so no external callers break
  purchasePurple(coins: number): number {
    if (this.state.purpleUnlocked || !this.purpleEverCrafted || !Number.isFinite(coins) || coins < PURPLE_COST) return coins;
    this.state.purpleUnlocked = true;
    return coins - PURPLE_COST;
  }

  purchaseReinforcement(coins: number): number {
    if (this.state.reinforcedSlots === 2) return coins;
    const next = REINFORCEMENTS[this.state.reinforcedSlots];
    if (!next || this.bestDistrict < next.district || !Number.isFinite(coins) || coins < next.cost) return coins;
    this.state.reinforcedSlots = this.state.reinforcedSlots === 0 ? 1 : 2;
    return coins - next.cost;
  }
}
