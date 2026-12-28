import type { CloudSyncSnapshot, LeaderboardEntry, RgcGameSdk } from '@rgc/game-kit/sdk';
import {
  createDefaultAchievementState,
  evaluateAchievements,
  LEADERBOARD_IDS,
  type AchievementDef,
  type AchievementEvalContext,
  type LeaderboardKey,
} from '../core/data/achievements';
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
  const pendingStepsById = new Map<string, number>();
  let lastStepFlushMs = 0;
  const confirmedUnlocks = new Set<string>();
  const inflightUnlocks = new Set<string>();
  const boardCache = new Map<LeaderboardKey, { at: number; entries: LeaderboardEntry[] }>();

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
    if (pendingStepsById.size === 0) return;
    const now = Date.now();
    for (const [id, queued] of [...pendingStepsById.entries()]) {
      if (queued <= 0) {
        pendingStepsById.delete(id);
        continue;
      }
      if (!force && queued < 5 && now - lastStepFlushMs < 8000) continue;
      pendingStepsById.delete(id);
      lastStepFlushMs = now;
      void Promise.resolve()
        .then(() => sdk.achievements?.increment?.(id, queued))
        .catch(() => false)
        .then((ok) => {
          // Re-queue unsent steps if native bridge failed/rejected/timed out so progress is never permanently lost!
          if (!ok && sdk.achievements?.isSupported?.()) {
            const cur = pendingStepsById.get(id) ?? 0;
            pendingStepsById.set(id, Math.min(1000, cur + queued));
          }
        });
    }
  };

  const pushUnlock = (id: string) => {
    if (confirmedUnlocks.has(id) || inflightUnlocks.has(id)) return;
    if (!sdk.achievements?.isSupported?.()) return;
    inflightUnlocks.add(id);
    void Promise.resolve()
      .then(() => sdk.achievements.unlock(id))
      .catch(() => false)
      .then((ok) => {
        inflightUnlocks.delete(id);
        if (ok) confirmedUnlocks.add(id);
      });
  };

  const syncAll = (save: GameSaveV2, ctx: Partial<AchievementEvalContext> = {}) => {
    refreshPlayerLabel();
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
      flushStepDelta(step.id === 'veteran_commander' && save.achievements.buildingsDestroyed >= 100);
    }
    for (const def of result.newlyUnlocked) {
      pushUnlock(def.id);
      sdk.telemetry.track('achievement_unlock', { id: def.id, title: def.title });
      onUnlockToast(def);
    }
    // Retry syncing any previously unlocked local achievements that have not yet been confirmed by native SDK
    for (const id of Object.keys(save.achievements.unlocked)) {
      pushUnlock(id);
    }
    if (result.changed && result.newlyUnlocked.length > 0) {
      persist(false);
    }
  };

  const submitScores = (save: GameSaveV2) => {
    refreshPlayerLabel();
    flushStepDelta(true);
    if (save.bestScore > 0 && save.bestScore > lastSubmittedScore) {
      lastSubmittedScore = save.bestScore;
      void sdk.leaderboard.submit(LEADERBOARD_IDS.bestScore, save.bestScore);
    }
    if (save.bestDistrict > 1 && save.bestDistrict > lastSubmittedDistrict) {
      lastSubmittedDistrict = save.bestDistrict;
      void sdk.leaderboard.submit(LEADERBOARD_IDS.bestDistrict, save.bestDistrict);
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
    honors.loading = true;
    try {
      const list = await sdk.leaderboard.getEntries(LEADERBOARD_IDS[boardKey], { limit: 15 });
      boardCache.set(boardKey, { at: Date.now(), entries: list });
      if (honors.boardKey === boardKey) honors.entries = list;
    } catch {
      if (honors.boardKey === boardKey) honors.entries = [];
    } finally {
      if (honors.boardKey === boardKey) honors.loading = false;
    }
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
    syncAll,
    submitScores,
    flushPendingSteps: () => flushStepDelta(true),
    refreshLeaderboard,
    openNativeBoard,
    openNativeAchievements,
    syncCloudNow,
    updateCloudSnapshot: (snap) => { honors.cloudStatus = snap; },
    track: (eventName, data) => sdk.telemetry.track(eventName, data),
  };
}
