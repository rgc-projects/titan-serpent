export const LEADERBOARD_IDS = {
  bestScore: 'kf5yb14s6umsnhjfeq',
  bestDistrict: 'q1bsphuhl2dvcfrsxr',
} as const;

export type LeaderboardKey = keyof typeof LEADERBOARD_IDS;

export interface AchievementDef {
  readonly id: string;
  readonly title: string;
  readonly desc: string;
  readonly accent: string;
  readonly targetSteps: number;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first_merge', title: '星核初融', desc: '首次触发三色星核同星升阶或混色炼金', accent: '#f97316', targetSteps: 1 },
  { id: 'tier3_titan', title: '三阶霸主', desc: '单局内合成任意 1 枚三阶终极武装星核', accent: '#c084fc', targetSteps: 1 },
  { id: 'colossus_30', title: '钢铁长龙', desc: '单局内巨蟒同时拥有至少 30 节武装核心', accent: '#ef4444', targetSteps: 1 },
  { id: 'boss_slayer', title: '旗舰终结者', desc: '首次击毁轰天母舰或巨型首领', accent: '#facc15', targetSteps: 1 },
  { id: 'orbital_survivor', title: '天基行者', desc: '在宙斯天基轨道炮打击下存活并继续推进', accent: '#f43f5e', targetSteps: 1 },
  { id: 'score_1m', title: '百万毁灭者', desc: '单局累计破坏总分达到 1,000,000', accent: '#fbbf24', targetSteps: 1 },
  { id: 'sector_5', title: '深空远征', desc: '单局推进至第 5 区或更深防线', accent: '#38bdf8', targetSteps: 1 },
  { id: 'cyber_unlock', title: '赛博降临', desc: '解锁赛博霓虹城星域或量子灵蛇', accent: '#22d3ee', targetSteps: 1 },
  { id: 'alien_unlock', title: '母巢统帅', desc: '解锁异星母巢星域或星核利维坦', accent: '#4ade80', targetSteps: 1 },
  { id: 'veteran_commander', title: '星核老兵', desc: '累计摧毁 100 座敌方核心建筑', accent: '#94a3b8', targetSteps: 100 },
] as const;

export interface AchievementSaveState {
  /** Unlocked achievement display_id -> unlock epoch ms */
  unlocked: Record<string, number>;
  /** Lifetime buildings destroyed (powers `veteran_commander` step progress 0..100+) */
  buildingsDestroyed: number;
  /** Lifetime bosses defeated */
  bossesDefeated: number;
  /** Lifetime orbital strikes survived */
  orbitalSurvived: number;
}

export function createDefaultAchievementState(): AchievementSaveState {
  return {
    unlocked: {},
    buildingsDestroyed: 0,
    bossesDefeated: 0,
    orbitalSurvived: 0,
  };
}

export function sanitizeAchievementState(raw: unknown): AchievementSaveState {
  const base = createDefaultAchievementState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const validIds = new Set(ACHIEVEMENTS.map((a) => a.id));
  if (r.unlocked && typeof r.unlocked === 'object') {
    for (const [k, v] of Object.entries(r.unlocked as Record<string, unknown>)) {
      if (validIds.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        base.unlocked[k] = Math.floor(v);
      }
    }
  }
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  base.buildingsDestroyed = int(r.buildingsDestroyed);
  base.bossesDefeated = int(r.bossesDefeated);
  base.orbitalSurvived = int(r.orbitalSurvived);
  if (base.buildingsDestroyed >= 100 && !base.unlocked.veteran_commander) {
    base.unlocked.veteran_commander = Date.now();
  }
  return base;
}

export interface AchievementEvalContext {
  bestScore: number;
  bestDistrict: number;
  unlockedThemes: readonly string[];
  unlockedSerpents?: readonly string[];
  merged?: boolean;
  maxTier?: number;
  segmentCount?: number;
  buildingsDelta?: number;
  bossDefeatedDelta?: number;
  orbitalSurvivedDelta?: number;
  nowMs?: number;
}

export interface AchievementEvalResult {
  newlyUnlocked: AchievementDef[];
  stepDeltas: Array<{ id: string; delta: number }>;
  changed: boolean;
}

/**
 * Pure deterministic evaluator updating `state` in place and returning newly unlocked
 * achievements & incremental step deltas to forward to platform SDKs (TapTap / local UI).
 */
export function evaluateAchievements(
  state: AchievementSaveState,
  ctx: AchievementEvalContext,
): AchievementEvalResult {
  const now = ctx.nowMs ?? Date.now();
  const newlyUnlocked: AchievementDef[] = [];
  const stepDeltas: Array<{ id: string; delta: number }> = [];
  let changed = false;

  const bDelta = Math.max(0, Math.floor(ctx.buildingsDelta ?? 0));
  if (bDelta > 0) {
    const prev = state.buildingsDestroyed;
    state.buildingsDestroyed += bDelta;
    changed = true;
    const cappedDelta = Math.max(0, Math.min(100, state.buildingsDestroyed) - Math.min(100, prev));
    if (cappedDelta > 0) {
      stepDeltas.push({ id: 'veteran_commander', delta: cappedDelta });
    }
  }

  const bossDelta = Math.max(0, Math.floor(ctx.bossDefeatedDelta ?? 0));
  if (bossDelta > 0) {
    state.bossesDefeated += bossDelta;
    changed = true;
  }

  const orbDelta = Math.max(0, Math.floor(ctx.orbitalSurvivedDelta ?? 0));
  if (orbDelta > 0) {
    state.orbitalSurvived += orbDelta;
    changed = true;
  }

  const unlockIf = (id: string, cond: boolean) => {
    if (!cond || state.unlocked[id]) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return;
    state.unlocked[id] = now;
    newlyUnlocked.push(def);
    changed = true;
  };

  unlockIf('first_merge', Boolean(ctx.merged));
  unlockIf('tier3_titan', (ctx.maxTier ?? 0) >= 3);
  unlockIf('colossus_30', (ctx.segmentCount ?? 0) >= 30);
  unlockIf('boss_slayer', state.bossesDefeated >= 1);
  unlockIf('orbital_survivor', state.orbitalSurvived >= 1);
  unlockIf('score_1m', ctx.bestScore >= 1_000_000);
  unlockIf('sector_5', ctx.bestDistrict >= 5);
  unlockIf(
    'cyber_unlock',
    ctx.unlockedThemes.includes('cyber') || Boolean(ctx.unlockedSerpents?.includes('cyber')),
  );
  unlockIf(
    'alien_unlock',
    ctx.unlockedThemes.includes('alien') || Boolean(ctx.unlockedSerpents?.includes('alien')),
  );
  unlockIf('veteran_commander', state.buildingsDestroyed >= 100);

  return { newlyUnlocked, stepDeltas, changed };
}
