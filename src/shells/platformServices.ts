import type { CloudSyncSnapshot, LeaderboardEntry, RgcGameSdk } from '@rgc/game-kit/sdk';
import {
  createDefaultAchievementState,
  evaluateAchievements,
  LEADERBOARD_IDS,
  type AchievementDef,
  type AchievementEvalContext,
  type LeaderboardKey,
} from '../core/data/achievements';
import { advanceBounty } from '../core/data/bounties';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';

export interface HonorsViewState {
  tab: 'board' | 'ach';
  boardKey: LeaderboardKey;
  loading: boolean;
  entries: LeaderboardEntry[];
  nativeBoardSupported: boolean;
  nativeAchSupported: boolean;
  playerName: string;
  platformName: string;
  cloudStatus: CloudSyncSnapshot;
}

export interface PlatformServices {
  readonly honors: HonorsViewState;
  readonly isNativeToastActive: boolean;
  /** Pure in-memory evaluation safe to call during active combat (ZERO native JSBridge IPC, ZERO localStorage!). */
  recordLocal(save: GameSaveV2, ctx?: Partial<AchievementEvalContext>): boolean;
  /** Evaluates AND flushes achievements/steps/scores to native platform SDKs (call ONLY at safe non-combat boundaries!). */
  syncAll(save: GameSaveV2, ctx?: Partial<AchievementEvalContext>): void;
  submitScores(save: GameSaveV2): void;
  flushPendingSteps(): void;
  refreshLeaderboard(boardKey?: LeaderboardKey): Promise<void>;
  openNativeBoard(boardKey?: LeaderboardKey): Promise<boolean>;
  openNativeAchievements(): Promise<boolean>;
  syncCloudNow(pullAndPush: () => Promise<boolean>): Promise<void>;
  updateCloudSnapshot(snap: CloudSyncSnapshot): void;
  track(eventName: string, data?: Record<string, unknown>): void;
}

/** Hot handlers only mutate memory. Flush existing feedback and throttled saves after simulation. */
export function bindCombatProgress(
  engine: GameEngine, getSave: () => GameSaveV2, services: Pick<PlatformServices, 'recordLocal' | 'track'>,
  vibrate: (level: 'medium' | 'heavy') => void, checkpoint: (force: boolean) => void,
) {
  let heavy = false, merged = false, upgraded = false;
  const bosses: number[] = [];
  const record = (i: 0 | 1 | 2, ctx: Partial<AchievementEvalContext>) => {
    const save = getSave();
    advanceBounty(save, i);
    services.recordLocal(save, ctx);
  };
  const merge = () => {
    merged = true;
    const segments = engine.serpent.segments;
    record(1, { merged: true, maxTier: segments.reduce((n, s) => Math.max(n, s.tier), 1), segmentCount: segments.length });
  };
  engine.events.on('core:merged', () => { upgraded = true; merge(); });
  engine.events.on('core:mixed', merge);
  engine.events.on('building:destroyed', () => { heavy = true; record(0, { buildingsDelta: 1 }); });
  engine.events.on('boss:dying', () => {
    bosses.push(engine.district);
    record(2, { bossDefeatedDelta: 1, segmentCount: engine.serpent.segments.length });
  });
  return () => {
    if (upgraded || heavy) vibrate(upgraded ? 'medium' : 'heavy');
    if (merged) checkpoint(false);
    for (const district of bosses) services.track('boss_defeat', { district });
    bosses.length = 0;
    heavy = merged = upgraded = false;
  };
}

const NATIVE_RETRY_COOLDOWN_MS = 60_000;
const MAX_SESSION_ATTEMPTS = 2;

export function createPlatformServices(opts: {
  sdk: RgcGameSdk;
  persist: (bank?: boolean, reason?: 'gameover' | 'exit' | 'checkpoint') => void;
  onUnlockToast: (def: AchievementDef) => void;
  onNotice: (text: string) => void;
  getCloudSnapshot: () => CloudSyncSnapshot;
}): PlatformServices {
  const { sdk, persist, onUnlockToast, onNotice, getCloudSnapshot } = opts;
  let lastSubmittedScore = 0;
  let lastSubmittedDistrict = 0;
  const scoreInflight = new Set<LeaderboardKey>();
  let scoreBackoffUntilMs = 0;
  const pendingStepsById = new Map<string, number>();
  const stepAttemptsById = new Map<string, number>();
  let stepBackoffUntilMs = 0;
  const confirmedUnlocks = new Set<string>();
  const inflightUnlocks = new Set<string>();
  const unlockAttempts = new Map<string, number>();
  let unlockBackoffUntilMs = 0;
  const boardCache = new Map<LeaderboardKey, { at: number; entries: LeaderboardEntry[] }>();
  const boardInflight = new Map<LeaderboardKey, Promise<void>>();

  const isTapTap = sdk.platform.id === 'taptap';
  const nativeAchSupported = Boolean(sdk.achievements?.isSupported?.());
  const nativeBoardSupported = sdk.leaderboard.mode === 'native' && isTapTap;

  const honors: HonorsViewState = {
    tab: 'board',
    boardKey: 'bestScore',
    loading: false,
    entries: [],
    nativeBoardSupported,
    nativeAchSupported,
    playerName: sdk.player.current.nickname || '访客指挥官',
    platformName: sdk.platform.displayName,
    cloudStatus: getCloudSnapshot(),
  };

  const refreshPlayerLabel = () => {
    const p = sdk.player.current;
    honors.playerName = p.isAuthorized ? (p.nickname || `${sdk.platform.displayName} 玩家`) : '本地访客';
  };

  const flushStepDelta = (force = false) => {
    if (pendingStepsById.size === 0 || !sdk.achievements?.isSupported?.()) return;
    const now = Date.now();
    if (!force && now < stepBackoffUntilMs) return;
    for (const [id, queued] of [...pendingStepsById.entries()]) {
      if (queued <= 0) {
        pendingStepsById.delete(id);
        continue;
      }
      const attempts = stepAttemptsById.get(id) ?? 0;
      if (attempts >= MAX_SESSION_ATTEMPTS) continue;
      pendingStepsById.delete(id);
      stepAttemptsById.set(id, attempts + 1);
      void Promise.resolve()
        .then(() => sdk.achievements?.increment?.(id, queued))
        .catch(() => false)
        .then((ok) => {
          if (ok) {
            stepAttemptsById.set(id, 0);
          } else {
            // Back off 60s on failure to prevent native JSBridge IPC storms that starve mobile audio!
            stepBackoffUntilMs = Date.now() + NATIVE_RETRY_COOLDOWN_MS;
            const cur = pendingStepsById.get(id) ?? 0;
            pendingStepsById.set(id, Math.min(1000, cur + queued));
          }
        });
    }
  };

  const pushUnlock = (id: string) => {
    if (confirmedUnlocks.has(id) || inflightUnlocks.has(id)) return;
    if (!sdk.achievements?.isSupported?.()) return;
    const now = Date.now();
    if (now < unlockBackoffUntilMs) return;
    const tries = unlockAttempts.get(id) ?? 0;
    if (tries >= MAX_SESSION_ATTEMPTS) return;
    unlockAttempts.set(id, tries + 1);
    inflightUnlocks.add(id);
    void Promise.resolve()
      .then(() => sdk.achievements.unlock(id))
      .catch(() => false)
      .then((ok) => {
        inflightUnlocks.delete(id);
        if (ok) {
          confirmedUnlocks.add(id);
        } else {
          unlockBackoffUntilMs = Date.now() + NATIVE_RETRY_COOLDOWN_MS;
        }
      });
  };

  /** Ultra-lightweight in-memory evaluation safe inside hot combat events (0 IPC, 0 localStorage). */
  const recordLocal = (save: GameSaveV2, ctx: Partial<AchievementEvalContext> = {}): boolean => {
    if (!save.achievements) save.achievements = createDefaultAchievementState();
    const result = evaluateAchievements(save.achievements, {
      bestScore: save.bestScore,
      bestDistrict: save.bestDistrict,
      unlockedThemes: save.unlockedThemes,
      unlockedSerpents: save.unlockedSerpents,
      ...ctx,
    });
    for (const step of result.stepDeltas) {
      pendingStepsById.set(step.id, (pendingStepsById.get(step.id) ?? 0) + step.delta);
    }
    for (const def of result.newlyUnlocked) {
      onUnlockToast(def);
    }
    return result.newlyUnlocked.length > 0;
  };

  /** Safe non-combat sync: evaluates local state + flushes native achievements & steps with strict backoff. */
  const syncAll = (save: GameSaveV2, ctx: Partial<AchievementEvalContext> = {}) => {
    refreshPlayerLabel();
    const unlockedNew = recordLocal(save, ctx);
    if (!save.achievements) return;
    const steppedInQueue = new Set(pendingStepsById.keys());
    flushStepDelta(false);
    for (const id of Object.keys(save.achievements.unlocked)) {
      // Avoid sending redundant unlockAchievement in the same batch as incrementAchievement for stepped IDs
      if (steppedInQueue.has(id)) continue;
      pushUnlock(id);
    }
    if (unlockedNew) {
      sdk.telemetry.track('achievement_unlock', { count: Object.keys(save.achievements.unlocked).length });
      persist(false);
    }
  };

  const submitScores = (save: GameSaveV2) => {
    refreshPlayerLabel();
    flushStepDelta(false);
    const now = Date.now();
    if (now < scoreBackoffUntilMs) return;
    if (save.bestScore > 0 && save.bestScore > lastSubmittedScore && !scoreInflight.has('bestScore')) {
      const targetScore = save.bestScore;
      scoreInflight.add('bestScore');
      void Promise.resolve()
        .then(() => sdk.leaderboard.submit(LEADERBOARD_IDS.bestScore, targetScore))
        .catch(() => false)
        .then((ok) => {
          scoreInflight.delete('bestScore');
          if (ok) lastSubmittedScore = Math.max(lastSubmittedScore, targetScore);
          else scoreBackoffUntilMs = Date.now() + NATIVE_RETRY_COOLDOWN_MS;
        });
    }
    if (save.bestDistrict > 1 && save.bestDistrict > lastSubmittedDistrict && !scoreInflight.has('bestDistrict')) {
      const targetDistrict = save.bestDistrict;
      scoreInflight.add('bestDistrict');
      void Promise.resolve()
        .then(() => sdk.leaderboard.submit(LEADERBOARD_IDS.bestDistrict, targetDistrict))
        .catch(() => false)
        .then((ok) => {
          scoreInflight.delete('bestDistrict');
          if (ok) lastSubmittedDistrict = Math.max(lastSubmittedDistrict, targetDistrict);
          else scoreBackoffUntilMs = Date.now() + NATIVE_RETRY_COOLDOWN_MS;
        });
    }
  };

  const refreshLeaderboard = async (boardKey: LeaderboardKey = honors.boardKey) => {
    honors.boardKey = boardKey;
    refreshPlayerLabel();
    const cached = boardCache.get(boardKey);
    if (cached && Date.now() - cached.at < 15_000) {
      honors.entries = cached.entries;
      honors.loading = false;
      return;
    }
    if (sdk.leaderboard.mode === 'not_available') {
      honors.entries = [];
      honors.loading = false;
      return;
    }
    const existing = boardInflight.get(boardKey);
    if (existing) {
      honors.loading = true;
      await existing;
      return;
    }
    honors.loading = true;
    const req = (async () => {
      try {
        const list = await sdk.leaderboard.getEntries(LEADERBOARD_IDS[boardKey], { limit: 15 });
        boardCache.set(boardKey, { at: Date.now(), entries: list });
        if (honors.boardKey === boardKey) honors.entries = list;
      } catch {
        if (honors.boardKey === boardKey) honors.entries = [];
      } finally {
        boardInflight.delete(boardKey);
        if (honors.boardKey === boardKey) honors.loading = false;
      }
    })();
    boardInflight.set(boardKey, req);
    await req;
  };

  const openNativeBoard = async (boardKey: LeaderboardKey = honors.boardKey): Promise<boolean> => {
    const ok = Boolean(await sdk.leaderboard?.openNativeUI?.(LEADERBOARD_IDS[boardKey], { collection: 'PUBLIC' }));
    if (!ok) {
      onNotice(sdk.platform.id === 'taptap' ? '请在 TapTap 客户端内查看全服排行榜' : '当前平台已展示本地荣誉战绩');
    }
    return ok;
  };

  const openNativeAchievements = async (): Promise<boolean> => {
    const ok = Boolean(await sdk.achievements?.openNativeUI?.());
    if (!ok) {
      onNotice(sdk.platform.id === 'taptap' ? '请在 TapTap 客户端内查看官方成就墙' : '已在荣誉殿堂展示全部 10 项成就');
    }
    return ok;
  };

  const syncCloudNow = async (pullAndPush: () => Promise<boolean>) => {
    const snap = getCloudSnapshot();
    honors.cloudStatus = snap;
    if (!snap.supported) {
      onNotice('当前端使用本地存档 + 离线存档码备份');
      return;
    }
    onNotice('正在同步云存档…');
    const ok = await pullAndPush();
    honors.cloudStatus = getCloudSnapshot();
    onNotice(ok ? '✓ 云存档同步完成！' : (honors.cloudStatus.lastError || '云存档同步冷却中，稍后自动重试'));
  };

  return {
    honors,
    isNativeToastActive: nativeAchSupported,
    recordLocal,
    syncAll,
    submitScores,
    flushPendingSteps: () => flushStepDelta(false),
    refreshLeaderboard,
    openNativeBoard,
    openNativeAchievements,
    syncCloudNow,
    updateCloudSnapshot: (snap) => { honors.cloudStatus = snap; },
    track: (eventName, data) => sdk.telemetry.track(eventName, data),
  };
}
