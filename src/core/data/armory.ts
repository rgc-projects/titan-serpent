import { hasAutoMergeConflict, type SegmentSeed } from '../systems/MergeResolver';
import type { CoreColor, CoreTier } from '../types';

export const ARMORY_MIN_SLOTS = 3;
export const ARMORY_DEFAULT_SLOTS = 10;
export const ARMORY_EXPAND_STEP = 5;
export const ARMORY_NEW_MAX_SLOTS = 15;
export const ARMORY_LEGACY_MAX_SLOTS = 50;
export const EXPAND_AD_LIMIT = 3;
export const DAILY_AD_ROLL_LIMIT = 3;
export const CORE_ROLL_COST = 180;
export const PURPLE_COST = 900;
export const REINFORCEMENTS = [{ district: 4, cost: 1800 }, { district: 7, cost: 4800 }] as const;
export const START_SECTORS = [1, 4, 7, 10] as const;
export type StartSector = typeof START_SECTORS[number];
export type ArmoryTemplate = 'vanguard' | 'firepower' | 'balanced';
export type ReinforcedSlots = 0 | 1 | 2;
export interface ArmorySave {
  unlockedSlots: number;
  purpleUnlocked: boolean;
  reinforcedSlots: ReinforcedSlots;
  slots: SegmentSeed[];
  pendingCore?: SegmentSeed | null;
  expandAdProgress?: number;
  dailyAdDate: string;
  dailyAdRollsDate: string;
  dailyAdRollsUsed: number;
  adRollReadyAt: number;
  presets?: (SegmentSeed[] | null)[];
  adDiscountSlot?: number;
  adDiscountPack?: boolean;
  freeRolls?: number;
  shieldPity?: number;
}

export const START_CHAIN: SegmentSeed[] = [
  { color: 'shield', tier: 1 }, { color: 'red', tier: 1 }, { color: 'red', tier: 1 }, { color: 'orange', tier: 1 },
  { color: 'green', tier: 1 },
];
const ALL_COLORS: CoreColor[] = ['red', 'yellow', 'blue', 'orange', 'green', 'purple', 'shield'];
const PRIMARY_COLORS: readonly CoreColor[] = ['red', 'yellow', 'blue'];
const PATTERNS: Record<ArmoryTemplate, CoreColor[]> = {
  vanguard: ['shield', 'green', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'],
  firepower: ['shield', 'red', 'orange', 'yellow', 'purple', 'green', 'red', 'orange', 'yellow', 'orange'],
  balanced: ['shield', 'red', 'green', 'blue', 'orange', 'yellow', 'green', 'blue', 'purple'],
};

/** 8 expansion tiers of +5 slots each: 10->15->20->25->30->35->40->45->50 */
const EXPAND_PACK_COSTS: readonly number[] = [1200, 2400, 4000, 6000, 8500, 11500, 15000, 19000];

export function segmentCapacityCost(tier: CoreTier): number {
  return tier === 1 ? 1 : tier === 2 ? 3 : 9;
}

export function computeArmoryUsedCapacity(slots: readonly SegmentSeed[]): number {
  let sum = 0;
  for (const s of slots) sum += segmentCapacityCost(s.tier);
  return sum;
}

export function computeArmoryMaxCapacity(rules: Pick<ArmorySave, 'unlockedSlots' | 'reinforcedSlots'>): number {
  return rules.unlockedSlots + rules.reinforcedSlots * 2;
}

export function isStartSectorUnlocked(value: unknown, bestDistrict: number): value is StartSector {
  return START_SECTORS.some(d => value === d && (d === 1 || bestDistrict >= d));
}

/** Only the first expansion is sold now. Historical prices remain valid for valuation. */
export function getArmoryExpandPackCost(currentUnlocked: number): number {
  return Number.isFinite(currentUnlocked) && currentUnlocked < ARMORY_NEW_MAX_SLOTS
    ? EXPAND_PACK_COSTS[0] : Infinity;
}

/** Legacy per-slot cost helper kept for cloud valuation & compatibility */
export function getArmorySlotCost(slotNumber: number): number {
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > ARMORY_LEGACY_MAX_SLOTS) return Infinity;
  if (slotNumber <= ARMORY_DEFAULT_SLOTS) return 0;
  const packIdx = Math.min(EXPAND_PACK_COSTS.length - 1, Math.floor((slotNumber - ARMORY_DEFAULT_SLOTS - 1) / ARMORY_EXPAND_STEP));
  return Math.round(EXPAND_PACK_COSTS[packIdx] / ARMORY_EXPAND_STEP);
}

/** Sell/recycle refund strictly below roll cost per ★1 constituent to prevent infinite-gold loops. */
export function getCoreSellValue(color: CoreColor, tier: CoreTier): number {
  if (tier === 3) return 880;
  if (tier === 2) return 320;
  return PRIMARY_COLORS.includes(color) ? 90 : 140;
}

export function isSupport(color: CoreColor): boolean {
  return color === 'shield' || color === 'green';
}

export function generateArmoryTemplate(id: ArmoryTemplate, count: number, purpleUnlocked: boolean, reinforcedSlots: ReinforcedSlots): SegmentSeed[] {
  const pattern = PATTERNS[id];
  const slots = Array.from({ length: count }, (_, i): SegmentSeed => {
    const color = pattern[i % pattern.length];
    return { color: color === 'purple' && !purpleUnlocked ? 'orange' : color, tier: 1 };
  });
  const supportFirst = id === 'vanguard';
  for (let n = 0; n < reinforcedSlots; n++) {
    const target = slots.find(s => isSupport(s.color) === (n === 0 ? supportFirst : !supportFirst));
    if (target) target.tier = 2;
  }
  return slots;
}

export function isValidSegmentSeed(raw: unknown): raw is SegmentSeed {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<SegmentSeed>;
  return ALL_COLORS.includes(s.color as CoreColor) && (s.tier === 1 || s.tier === 2 || s.tier === 3);
}

/**
 * Validates Armory formation:
 * - Physical segment count must be in [1, unlockedSlots] (<= 50)
 * - At least 1 offense core
 * - No unresolved adjacent auto-merge chains
 * (Player-forged ★2/★3 segments earned via gold blind-box draws are always valid!)
 */
export function validateArmorySlots(
  slots: readonly SegmentSeed[],
  rules: Pick<ArmorySave, 'unlockedSlots'>,
): boolean {
  if (!Array.isArray(slots) || slots.length < 1 || slots.length > rules.unlockedSlots || rules.unlockedSlots > ARMORY_LEGACY_MAX_SLOTS) {
    return false;
  }
  let offense = 0;
  for (const slot of slots) {
    if (!isValidSegmentSeed(slot)) return false;
    if (!isSupport(slot.color)) offense++;
  }
  return offense >= 1 && !hasAutoMergeConflict(slots);
}

export function localDay(now = Date.now()): string {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(v => String(v).padStart(2, '0')).join('-');
}

export function isAdDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day > 0 && day <= [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month]
    && !(month === 2 && day > (leap ? 29 : 28));
}

export function normalizeArmory(raw?: unknown): ArmorySave {
  const a = (raw ?? {}) as Partial<ArmorySave>;
  const count = Number.isInteger(a.unlockedSlots)
    ? Math.min(ARMORY_LEGACY_MAX_SLOTS, Math.max(ARMORY_DEFAULT_SLOTS, a.unlockedSlots!))
    : ARMORY_DEFAULT_SLOTS;
  const expandAdProgress = Number.isInteger(a.expandAdProgress)
    ? Math.max(0, Math.min(EXPAND_AD_LIMIT, a.expandAdProgress!)) : 0;
  const state: ArmorySave = {
    expandAdProgress,
    unlockedSlots: expandAdProgress === EXPAND_AD_LIMIT ? Math.max(count, ARMORY_NEW_MAX_SLOTS) : count,
    purpleUnlocked: a.purpleUnlocked === true,
    reinforcedSlots: a.reinforcedSlots === 1 || a.reinforcedSlots === 2 ? a.reinforcedSlots : 0,
    dailyAdDate: isAdDate(a.dailyAdDate) ? a.dailyAdDate : '',
    dailyAdRollsDate: isAdDate(a.dailyAdRollsDate) ? a.dailyAdRollsDate : '',
    dailyAdRollsUsed: Number.isInteger(a.dailyAdRollsUsed) ? Math.max(0, Math.min(DAILY_AD_ROLL_LIMIT, a.dailyAdRollsUsed!)) : 0,
    adRollReadyAt: Number.isSafeInteger(a.adRollReadyAt) ? Math.max(0, a.adRollReadyAt!) : 0,
    slots: [],
    shieldPity: Number.isInteger(a.shieldPity) ? Math.max(0, Math.min(10, a.shieldPity!)) : 0,
    pendingCore: isValidSegmentSeed(a.pendingCore) ? { color: a.pendingCore.color, tier: a.pendingCore.tier } : null,
    freeRolls: typeof a.freeRolls === 'number' && Number.isFinite(a.freeRolls) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(a.freeRolls))) : 0,
  };
  if (a.adDiscountPack === true || typeof a.adDiscountSlot === 'number') {
    state.freeRolls = Math.min(Number.MAX_SAFE_INTEGER, (state.freeRolls ?? 0) + 2);
  }
  const slots = a.slots && validateArmorySlots(a.slots, state)
    ? a.slots
    : START_CHAIN;
  state.slots = slots.map(({ color, tier }) => ({ color, tier }));
  if (Array.isArray(a.presets)) {
    state.presets = a.presets.slice(0, 3).map(preset => preset && validateArmorySlots(preset, state)
      ? preset.map(({ color, tier }) => ({ color, tier })) : null);
  }
  return state;
}

/** Cloud comparisons value permanent slot expansions at list price. */
export function getTotalInvestedArmoryValue(armory?: ArmorySave): number {
  if (!armory) return 0;
  let sum = armory.purpleUnlocked ? PURPLE_COST : 0;
  const unlocked = Math.min(armory.unlockedSlots, ARMORY_LEGACY_MAX_SLOTS);
  for (let cur = ARMORY_DEFAULT_SLOTS; cur < unlocked; cur += ARMORY_EXPAND_STEP) {
    sum += EXPAND_PACK_COSTS[(cur - ARMORY_DEFAULT_SLOTS) / ARMORY_EXPAND_STEP];
  }
  return sum;
}
