import type { GameSaveV2 } from '../save';
import { isAdDate, localDay } from './armory';

export const BOUNTIES = [
  { name: '摧毁 40 栋建筑', target: 40, coins: 200 },
  { name: '完成 4 次核心合成或升星', target: 4, coins: 240 },
  { name: '击破 1 台星域旗舰 Boss', target: 1, coins: 320 },
] as const;

export interface Bounties {
  date: string;
  progress: number[];
  claimed: number[]; // 0 未领，1 基础，2 双倍
}

export function normalizeBounties(raw?: unknown, date = localDay()): Bounties {
  const b = raw as Partial<Bounties> | undefined;
  if (!b || !isAdDate(b.date)) return { date, progress: [0, 0, 0], claimed: [0, 0, 0] };
  const clamp = (n: unknown, max: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0;
  return {
    date: b.date,
    progress: BOUNTIES.map(({ target }, i) => clamp(b.progress?.[i], target)),
    claimed: BOUNTIES.map((_, i) => clamp(b.claimed?.[i], 2)),
  };
}

export function mergeBounties(a: Bounties, b: Bounties): Bounties {
  if (a.date !== b.date) return a.date > b.date ? a : b;
  return {
    date: a.date,
    progress: a.progress.map((n, i) => Math.max(n, b.progress[i])),
    claimed: a.claimed.map((n, i) => Math.max(n, b.claimed[i])),
  };
}

// Never rewind a newer cloud record if the local clock is behind.
export function dailyBounties(save: GameSaveV2, today = localDay()): Bounties {
  if (!save.bounties || save.bounties.date < today) save.bounties = normalizeBounties(undefined, today);
  return save.bounties;
}

export function advanceBounty(save: GameSaveV2, i: 0 | 1 | 2): void {
  const today = localDay();
  const b = dailyBounties(save, today);
  if (b.date === today && b.progress[i] < BOUNTIES[i].target) b.progress[i]++;
}

export function canClaim(b: Bounties, i: number): boolean {
  return b.claimed[i] === 0 && b.progress[i] >= BOUNTIES[i].target;
}

export function remainingBountyCoins(b: Bounties): number {
  let total = 0;
  for (let i = 0; i < BOUNTIES.length; i++) {
    if (b.claimed[i] === 0) total += BOUNTIES[i].coins;
  }
  return total;
}

export function claimBounty(save: GameSaveV2, i: number, date: string, double = false): number {
  const today = localDay();
  const b = dailyBounties(save, today);
  if (date !== b.date || date !== today || !canClaim(b, i)) return 0;
  b.claimed[i] = double ? 2 : 1;
  const reward = BOUNTIES[i].coins * b.claimed[i];
  save.coins += reward;
  return reward;
}

/** Watch 1 rewarded ad to claim all remaining daily bounties at once (no double-claim exploit). */
export function claimAllBountiesWithAd(save: GameSaveV2, date: string): number {
  const today = localDay();
  const b = dailyBounties(save, today);
  if (date !== b.date || date !== today) return 0;
  let total = 0;
  for (let i = 0; i < BOUNTIES.length; i++) {
    if (b.claimed[i] !== 0) continue;
    b.progress[i] = BOUNTIES[i].target;
    b.claimed[i] = 1;
    total += BOUNTIES[i].coins;
  }
  if (total > 0) save.coins += total;
  return total;
}
