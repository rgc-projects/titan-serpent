import '../../polyfills';
import { sdk } from 'virtual:rgc-sdk';
import { getTotalInvestedMetaValue } from '../../core/data/metaTech';
import { getThemeProfile } from '../../core/data/themes';
import { GameEngine } from '../../core/GameEngine';
import { createDefaultSave, mergeGameSaves, migrateGameSave, type GameSaveV2 } from '../../core/save';
import { createArmoryActions } from '../armoryActions';
import { createPlatformServices } from '../platformServices';
import { battlefieldViewport } from '../viewport';
import type { TechKey, ThemeId, UpgradeKey } from '../../core/types';
import { CanvasRenderer } from '../../render/CanvasRenderer';
import { CanvasUiRenderer, type UiActionId, type UiModal } from '../../render/CanvasUiRenderer';
import { SoundEngine } from '../../render/SoundEngine';
import { spriteRegistry } from '../../render/SpriteRegistry';

interface MiniTouch { identifier?: number; clientX: number; clientY: number; }
interface MiniTouchEvent { touches: MiniTouch[]; changedTouches: MiniTouch[]; }
interface MiniGameGlobal {
  wx?: {
    createCanvas: () => HTMLCanvasElement;
    getSystemInfoSync?: () => { windowWidth: number; windowHeight: number; pixelRatio: number; statusBarHeight?: number };
    getMenuButtonBoundingClientRect?: () => { top: number; bottom: number; left: number; right: number; width: number; height: number };
    onTouchStart?: (cb: (ev: MiniTouchEvent) => void) => void;
    onTouchMove?: (cb: (ev: MiniTouchEvent) => void) => void;
    onTouchCancel?: (cb: (ev?: MiniTouchEvent) => void) => void;
    onTouchEnd?: (cb: (ev: MiniTouchEvent) => void) => void;
    onHide?: (cb: () => void) => void;
    onShow?: (cb: () => void) => void;
    setClipboardData?: (opts: { data: string; success?: () => void }) => void;
  };
}

async function bootstrapMiniGame(): Promise<void> {
  await sdk.init({ autoLogin: true });
  spriteRegistry.preloadAll();

  const localStore = sdk.storage.createLocalStore({ saveCodePrefix: 'RGC1', createDefault: createDefaultSave, migrate: migrateGameSave });
  let save: GameSaveV2 = localStore.load();
  const engine = new GameEngine();
  engine.hydrateFromSave(save);

  const wxApi = (globalThis as unknown as MiniGameGlobal).wx;
  const canvas = wxApi?.createCanvas?.();
  if (!canvas) { sdk.platform.signalGameReady(); return; }
  const ctx = canvas.getContext('2d');
  if (!ctx) { sdk.platform.signalGameReady(); return; }

  const sys = wxApi?.getSystemInfoSync?.() ?? { windowWidth: 375, windowHeight: 667, pixelRatio: 2 };
  const renderer = new CanvasRenderer(ctx, () => wxApi!.createCanvas());
  const ratio = sys.windowWidth / Math.max(1, sys.windowHeight);
  const { width: logicalWidth, height: logicalHeight } = battlefieldViewport(ratio);
  engine.setViewport(logicalWidth, logicalHeight, sys.windowWidth, sys.windowHeight);
  renderer.resize(logicalWidth, logicalHeight, sys.pixelRatio, sys.windowWidth, sys.windowHeight);

  const ui = new CanvasUiRenderer(ctx);
  const sound = new SoundEngine(engine);

  const applyAudioSettings = (): void => {
    sound.setBgmVolume(save.settings.bgmVolume);
    sound.setSfxVolume(save.settings.sfxVolume);
  };
  applyAudioSettings();

  // Compute safe-area insets + WeChat top-right capsule avoidance in logical canvas pixels!
  const insets = sdk.platform.getSafeInsets();
  const sx = logicalWidth / Math.max(1, sys.windowWidth);
  const sy = logicalHeight / Math.max(1, sys.windowHeight);
  let capsuleClearTop = insets.top;
  try {
    const cap = wxApi?.getMenuButtonBoundingClientRect?.();
    if (cap && cap.bottom > 0) {
      capsuleClearTop = Math.max(capsuleClearTop, cap.bottom + 4);
    } else if (sys.statusBarHeight) {
      capsuleClearTop = Math.max(capsuleClearTop, sys.statusBarHeight + 36);
    }
  } catch {
    if (sys.statusBarHeight) capsuleClearTop = Math.max(capsuleClearTop, sys.statusBarHeight + 36);
  }
  const isTallPortrait = sys.windowHeight > sys.windowWidth && sys.windowHeight / Math.max(1, sys.windowWidth) >= 1.85;
  const bottomSafeCss = Math.max(insets.bottom, isTallPortrait ? 24 : 0);
  ui.setSafeArea({
    top: capsuleClearTop * sy,
    bottom: bottomSafeCss * sy,
    left: insets.left * sx,
    right: insets.right * sx,
  });

  let services: ReturnType<typeof createPlatformServices> | null = null;
  let pendingStartupCloudPull = false;
  const cloudSync = sdk.storage.createCloudSync({
    schemaVersion: 2,
    readLocal: () => save,
    merge: mergeGameSaves,
    writeLocal: (next) => {
      if (engine.phase === 'title' || engine.phase === 'gameover') {
        save = next;
        localStore.save(save);
        engine.hydrateFromSave(save);
        applyAudioSettings();
        services?.syncAll(save);
        services?.submitScores(save);
      } else {
        save = mergeGameSaves(save, next);
        localStore.save(save);
        engine.syncMetaFromSave(save);
      }
    },
    isFreshEmpty: (value) => value.totalRuns === 0 && value.bestScore === 0 && value.coins === 0
      && value.activeRun == null
      && getTotalInvestedMetaValue(value.upgrades, value.tech, value.armory) === 0
      && Object.keys(value.achievements?.unlocked ?? {}).length === 0,
    scoreProgress: (value) => value.bestScore + value.bestDistrict * 1000 + value.coins
      + getTotalInvestedMetaValue(value.upgrades, value.tech, value.armory)
      + Object.keys(value.achievements?.unlocked ?? {}).length * 600,
  });
  const runPendingCloudPull = (): void => {
    if (!pendingStartupCloudPull || engine.phase === 'playing') return;
    pendingStartupCloudPull = false;
    void cloudSync.pullAndMerge();
  };
  setTimeout(() => {
    if (engine.phase === 'playing') {
      pendingStartupCloudPull = true;
      return;
    }
    void cloudSync.pullAndMerge();
  }, 2200);

  let modal: UiModal = 'none';
  let resumeAfterModal = false;
  let armoryTouchId: number | null = null;
  let steerTouchId: number | null = null;
  let dragTouchId: number | null = null;
  let pendingWorldTap: { touchId: number; x: number; y: number } | null = null;
  let toast = '';
  let toastTimer = 0;
  let bootComplete = false;
  const bootStartMs = Date.now();
  ui.adsAvailable = sdk.config.getBoolean('adsEnabled', true) && sdk.ads.isConfigured();
  const showToast = (text: string): void => { toast = text; toastTimer = 2.2; };

  const persist = (bank = false, reason: 'gameover' | 'exit' | 'checkpoint' = 'gameover'): void => {
    engine.applyToSave(save, bank, reason);
    localStore.save(save);
    if (reason !== 'checkpoint') void cloudSync.push();
  };
  let lastAutoSaveAt = Date.now();
  const checkpointPersist = (force = false): void => {
    if (engine.phase !== 'playing' && engine.phase !== 'paused') return;
    const nowMs = Date.now();
    if (!force && nowMs - lastAutoSaveAt < 6000) return;
    lastAutoSaveAt = nowMs;
    persist(true, 'checkpoint');
  };
  let lastHeavyVibrateAt = 0;
  const triggerVibrate = (level: 'light' | 'medium' | 'heavy'): void => {
    if (!save.settings.vibration) return;
    if (level === 'heavy') {
      const nowMs = Date.now();
      if (nowMs - lastHeavyVibrateAt < 260) return;
      lastHeavyVibrateAt = nowMs;
    }
    sdk.platform.vibrate(level);
  };
  sdk.ads.setHooks({
    onBeforeShow: () => sound.suspend('ad'),
    onAfterClose: () => sound.resume('ad'),
  });
  services = createPlatformServices({
    sdk,
    persist,
    onUnlockToast: (def) => {
      sound.playUpgrade();
      showToast(`🏆 成就解锁：${def.title}`);
    },
    onNotice: showToast,
    getCloudSnapshot: () => cloudSync.getSnapshot(),
  });
  ui.honorsState = services.honors;
  cloudSync.subscribe((snap) => services?.updateCloudSnapshot(snap));
  setTimeout(() => {
    if (engine.phase === 'playing') return;
    services?.syncAll(save);
    services?.submitScores(save);
  }, 3000);
  const maxSegTier = (): number => engine.serpent.segments.reduce((m, seg) => Math.max(m, seg.tier), 1);
  engine.events.on('run:started', () => {
    checkpointPersist(true);
    services?.track('run_start', { theme: engine.themeId, serpent: engine.activeSerpent, difficulty: engine.difficultyTier });
  });
  engine.events.on('run:gameover', () => {
    persist(true, 'gameover');
    runPendingCloudPull();
    services?.syncAll(save, { segmentCount: engine.serpent.segments.length, maxTier: maxSegTier() });
    services?.submitScores(save);
    services?.track('run_gameover', { district: engine.district, score: engine.score });
  });
  engine.events.on('district:cleared', ({ district }) => {
    services?.recordLocal(save, { segmentCount: engine.serpent.segments.length, maxTier: maxSegTier() });
    services?.track('district_clear', { district, score: engine.score });
    setTimeout(() => checkpointPersist(true), 150);
  });
  engine.events.on('core:merged', () => {
    triggerVibrate('medium');
    checkpointPersist(false);
    services?.recordLocal(save, { merged: true, maxTier: maxSegTier(), segmentCount: engine.serpent.segments.length });
  });
  engine.events.on('core:mixed', () => {
    checkpointPersist(false);
    services?.recordLocal(save, { merged: true, maxTier: maxSegTier(), segmentCount: engine.serpent.segments.length });
  });
  engine.events.on('boss:dying', () => {
    services?.recordLocal(save, { bossDefeatedDelta: 1, segmentCount: engine.serpent.segments.length });
    services?.track('boss_defeat', { district: engine.district });
  });
  engine.events.on('orbital:impact', () => {
    if (engine.phase === 'playing' && engine.serpent.headCoreHp > 0) {
      services?.recordLocal(save, { orbitalSurvivedDelta: 1 });
    }
  });
  engine.events.on('building:destroyed', () => {
    triggerVibrate('heavy');
    services?.recordLocal(save, { buildingsDelta: 1 });
  });

  const resetTouchInput = (): void => {
    ui.cancelArmoryDrag();
    engine.cancelDrag();
    engine.endTouchJoystick(true);
    engine.setSteeringInput({ steerTarget: null, steerDir: null });
    armoryTouchId = null;
    steerTouchId = null;
    dragTouchId = null;
    pendingWorldTap = null;
  };
  const handleHide = (): void => {
    sound.suspend('hidden');
    resetTouchInput();
    if (engine.phase === 'playing') {
      engine.phase = 'paused';
    }
    checkpointPersist(true);
    services?.flushPendingSteps();
  };
  const handleShow = (): void => {
    sound.resume('hidden');
  };
  wxApi?.onHide?.(handleHide);
  wxApi?.onShow?.(handleShow);
  sdk.platform.onPause(handleHide);
  sdk.platform.onResume(handleShow);

  const mapTouch = (t: MiniTouch): { x: number; y: number } => ({
    x: (t.clientX / Math.max(1, sys.windowWidth)) * engine.viewWidth,
    y: (t.clientY / Math.max(1, sys.windowHeight)) * engine.viewHeight,
  });

  const armoryAction = createArmoryActions(engine, ui, () => save, () => { persist(false); services?.syncAll(save); }, showToast, () => { ui.armoryPreviewSkin = null; modal = 'none'; }, sound);
  ui.onArmorySfx = (ev) => {
    if (ev === 'pickup') sound.playCorePickup();
    else if (ev === 'hover_sell') sound.playCoreHover('sell');
    else if (ev === 'hover_chain') sound.playCoreHover('chain');
    else if (ev === 'hover_upgrade') sound.playCoreHover('upgrade');
    else if (ev === 'hover_mix') sound.playCoreHover('mix');
    else sound.playCoreHover('insert');
  };
  const handleAction = async (action: UiActionId): Promise<void> => {
    if (!action.startsWith('armory:insert_pending:') && !action.startsWith('armory:move:') && !action.startsWith('armory:sell:') && action !== 'armory:roll') {
      sound.playClick();
    }
    if (action === 'open_armory') { ui.conflicts = []; ui.armoryPreviewSkin = null; modal = 'armory'; return; }
    if (action === 'open_difficulty') { modal = 'difficulty'; return; }
    if (action === 'theme_step:-1' || action === 'theme_step:1') {
      const order: ThemeId[] = ['industrial', 'cyber', 'alien'];
      const delta = action === 'theme_step:1' ? 1 : -1;
      if (engine.unlockedThemes.length <= 1) {
        modal = 'themes';
        showToast('解锁更多星域战场后即可在主页直接切换');
        return;
      }
      const cur = Math.max(0, order.indexOf(engine.themeId));
      for (let step = 1; step <= order.length; step += 1) {
        const nextId = order[(cur + delta * step + order.length * 2) % order.length];
        if (engine.unlockedThemes.includes(nextId) && engine.setActiveTheme(nextId)) {
          persist(false);
          showToast(`✓ 已切换战场：${getThemeProfile(nextId).name}`);
          return;
        }
      }
      return;
    }
    if (action === 'enter_new_run_prep') {
      ui.titlePrepMode = true;
      return;
    }
    if (action === 'exit_new_run_prep') {
      ui.titlePrepMode = false;
      return;
    }
    if (action === 'resume_saved_run') {
      if (save.activeRun && engine.resumeRun(save.activeRun)) {
        ui.titlePrepMode = false;
        modal = 'none';
        showToast(`✓ 已继续第 ${engine.district} 区作战（${engine.serpent.segments.length} 节）`);
      }
      return;
    }
    if (action === 'discard_saved_run') {
      save.activeRun = null;
      localStore.save(save);
      showToast('已清除断点战局（已赚金币与最高战区已保留）');
      return;
    }
    if (action === 'reset_easy_only') {
      engine.armory.selectSector(1);
      persist(false);
      showToast('✓ 已切回简单难度（1.0× 敌军）');
      return;
    }
    if (action.startsWith('select_sector:')) {
      const sec = Number(action.slice('select_sector:'.length)) as 1 | 4 | 7 | 10;
      if (sec > engine.armory.bestDistrict) {
        showToast(`需先在实战中抵达第 ${sec} 区后解锁该难度`);
        return;
      }
      engine.armory.selectSector(sec);
      modal = 'none';
      persist(false);
      if (sec >= 10) showToast('☠ 已切换：地狱难度');
      else if (sec >= 7) showToast('⚠ 已切换：困难难度');
      else if (sec >= 4) showToast('✓ 已切换：普通难度');
      else showToast('✓ 已切换：简单难度');
      return;
    }
    if (action === 'start' && engine.phase === 'title' && save.activeRun) {
      modal = 'confirm_overwrite_run';
      return;
    }
    if (action === 'confirm_new_run_overwrite' && engine.phase === 'title') {
      // Do NOT clear save.activeRun yet: preserve old checkpoint if high-diff confirm or vanguard ad is canceled!
      if (engine.armory.selectedStartDistrict >= 7) {
        modal = 'confirm_high_diff';
        return;
      }
      modal = 'none';
      ui.titlePrepMode = false;
      return armoryAction('start');
    }
    if (action === 'start' && engine.phase === 'title' && engine.armory.selectedStartDistrict >= 7) {
      modal = 'confirm_high_diff';
      return;
    }
    if (((action === 'start' || action === 'start_confirmed' || action === 'reset_easy_start') && engine.phase === 'title') || action.startsWith('armory:') || action === 'quick_dock' || action === 'cycle_dock') return armoryAction(action);
    if (action === 'request_restart') { modal = 'confirm_restart'; return; }
    if (action === 'confirm_restart_now') { persist(true, 'exit'); modal = 'none'; engine.startRun(); return; }
    if (action === 'start' || action === 'restart') { persist(engine.phase === 'gameover' || engine.phase === 'paused', engine.phase === 'gameover' ? 'gameover' : 'exit'); modal = 'none'; engine.startRun(); }
    else if (action === 'open_themes') modal = 'themes';
    else if (action === 'open_upgrades') modal = 'upgrades';
    else if (action === 'open_settings') modal = 'settings';
    else if (action === 'open_privacy') modal = 'privacy';
    else if (action === 'open_honors') { modal = 'honors'; runPendingCloudPull(); services.syncAll(save); void services.refreshLeaderboard(); }
    else if (action === 'honors_tab_board') { services.honors.tab = 'board'; void services.refreshLeaderboard(); }
    else if (action === 'honors_tab_ach') { services.honors.tab = 'ach'; services.syncAll(save); }
    else if (action === 'honors_board_score') { void services.refreshLeaderboard('bestScore'); }
    else if (action === 'honors_board_sector') { void services.refreshLeaderboard('bestDistrict'); }
    else if (action === 'open_native_board') { void services.openNativeBoard(); }
    else if (action === 'open_native_ach') { void services.openNativeAchievements(); }
    else if (action === 'cloud_sync_now') { void services.syncCloudNow(() => cloudSync.pullAndMerge({ manual: true })); }
    else if (action === 'upgrade_tab:core') ui.setUpgradeTab('core');
    else if (action === 'upgrade_tab:tech') ui.setUpgradeTab('tech');
    else if (action === 'open_recipes') {
      resumeAfterModal = engine.phase === 'playing';
      if (resumeAfterModal) { resetTouchInput(); engine.phase = 'paused'; }
      modal = 'recipes';
    }
    else if (action === 'close_modal') {
      const wasRecipes = modal === 'recipes';
      ui.armoryPreviewSkin = null;
      modal = 'none';
      if (wasRecipes && resumeAfterModal && engine.phase === 'paused') {
        resumeAfterModal = false;
        engine.phase = 'playing';
      }
    }
    else if (action === 'boost') { if (engine.activateBoost()) triggerVibrate('medium'); }
    else if (action === 'skip_tutorial') { engine.completeTutorial(); persist(false); showToast('引导已完成'); }
    else if (action === 'replay_tutorial') { engine.resetTutorial(); save.tutorialCompleted = false; persist(false); modal = 'none'; showToast('下次开局将重播引导'); }
    else if (action === 'bgm_down') { save.settings.bgmVolume = Math.max(0, Math.round((save.settings.bgmVolume - 0.2) * 10) / 10); applyAudioSettings(); persist(false); }
    else if (action === 'bgm_up') { save.settings.bgmVolume = Math.min(1, Math.round((save.settings.bgmVolume + 0.2) * 10) / 10); applyAudioSettings(); persist(false); }
    else if (action === 'sfx_down') { save.settings.sfxVolume = Math.max(0, Math.round((save.settings.sfxVolume - 0.2) * 10) / 10); applyAudioSettings(); persist(false); }
    else if (action === 'sfx_up') { save.settings.sfxVolume = Math.min(1, Math.round((save.settings.sfxVolume + 0.2) * 10) / 10); applyAudioSettings(); persist(false); }
    else if (action === 'toggle_vibration') { save.settings.vibration = !save.settings.vibration; persist(false); if (save.settings.vibration) triggerVibrate('light'); }
    else if (action === 'export_save_code') {
      const code = localStore.exportCode(save);
      wxApi?.setClipboardData?.({ data: code, success: () => showToast('离线存档码已复制！') });
    }
    else if (action === 'import_save_code') {
      showToast('微信端已自动启用官方云存档同步');
    }
    else if (action === 'toggle_control') { engine.toggleControlMode(); persist(false); }
    else if (action === 'toggle_mute') { showToast(sound.toggleMute() ? '已静音' : '已恢复音效'); }
    else if (action === 'pause') {
      engine.phase = engine.phase === 'playing' ? 'paused' : 'playing';
      if (engine.phase === 'paused') {
        resetTouchInput();
        checkpointPersist(true);
        runPendingCloudPull();
        services?.syncAll(save);
        services?.submitScores(save);
      }
    }
    else if (action === 'resume') engine.phase = 'playing';
    else if (action === 'home') {
      if (engine.phase === 'gameover') {
        persist(true, 'gameover');
      } else {
        persist(true, 'checkpoint');
        void cloudSync.push();
        showToast('✓ 战局已自动保存，可从主页继续作战');
      }
      engine.showTitle();
      ui.titlePrepMode = false;
      modal = 'none';
      runPendingCloudPull();
      services?.syncAll(save);
      services?.submitScores(save);
    }
    else if (action === 'revive_ad') { const res = await sdk.ads.showRewarded('revive'); if (res.rewarded && engine.reviveWithAd()) checkpointPersist(true); }
    else if (action === 'double_coins_ad') {
      const res = await sdk.ads.showRewarded('double_coins');
      if (res.rewarded) {
        const bonus = engine.claimDoubleCoinsWithAd(save);
        if (bonus > 0) { persist(false); sound.playUpgrade(); showToast(`双倍赏金 +${bonus} 金币！`); }
      }
    }
    else if (action.startsWith('select_theme:')) { engine.setActiveTheme(action.slice(13) as ThemeId); persist(false); }
    else if (action.startsWith('trial_theme:')) { const id = action.slice(12) as ThemeId; const ok = !ui.adsAvailable || (await sdk.ads.showRewarded(`trial_${id}`)).rewarded; if (ok && engine.startThemeTrial(id)) { modal = 'none'; engine.startRun(); } }
    else if (action.startsWith('ad_unlock_theme:')) { const id = action.slice(16) as ThemeId; const res = await sdk.ads.showRewarded(`unlock_${id}`); if (res.rewarded) { engine.recordThemeAd(id); if (engine.unlockedThemes.includes(id)) engine.setActiveTheme(id); persist(false); services.syncAll(save); } }
    else if (action.startsWith('coin_unlock_theme:')) { const id = action.slice(18) as ThemeId; const p = getThemeProfile(id); if (engine.unlockThemeWithCoins(id, save.coins)) { save.coins -= p.unlockCoins; engine.setActiveTheme(id); persist(false); services.syncAll(save); } }
    else if (action.startsWith('buy_upgrade:')) { const key = action.slice('buy_upgrade:'.length) as UpgradeKey; const rem = engine.purchaseMetaUpgrade(key, save.coins); if (rem !== save.coins) { save.coins = rem; sound.playUpgrade(); persist(false); } }
    else if (action.startsWith('buy_tech:')) { const key = action.slice('buy_tech:'.length) as TechKey; const rem = engine.purchaseTacticalTech(key, save.coins); if (rem !== save.coins) { save.coins = rem; sound.playUpgrade(); persist(false); } }
  };

  const touchIdOf = (t: MiniTouch): number => t.identifier ?? 0;

  wxApi?.onTouchStart?.((ev) => {
    if (!bootComplete) return;
    const touches = ev.changedTouches?.length ? ev.changedTouches : ev.touches;
    if (!touches?.length) return;
    sound.unlock();
    for (const touch of touches) {
      const tid = touchIdOf(touch);
      if (tid === armoryTouchId || tid === dragTouchId || tid === steerTouchId) continue;
      const p = mapTouch(touch);
      if (modal === 'armory' && armoryTouchId === null && ui.beginArmoryDrag(engine, p.x, p.y)) {
        armoryTouchId = tid;
        continue;
      }
      const action = ui.hitTest(p.x, p.y);
      if (action) {
        void handleAction(action);
        continue;
      }
      if (engine.phase !== 'playing' || modal !== 'none') continue;
      const world = engine.screenToWorld(p.x, p.y);
      if (dragTouchId === null) {
        const drop = engine.findAirdropAt(world.x, world.y);
        if (drop && engine.beginDragFromAirdrop(drop.id, p.x, p.y)) {
          dragTouchId = tid;
          engine.updateDrag(p.x, p.y);
          continue;
        }
      }
      const steerPriority = engine.shouldPrioritizeJoystickAt(p.x, p.y);
      if (!steerPriority && dragTouchId === null) {
        const segHit = engine.serpent.findSegmentAt(world.x, world.y, 34 / engine.cameraZoom);
        if (segHit && engine.beginDragFromSegment(segHit.segment.id, p.x, p.y)) {
          dragTouchId = tid;
          engine.updateDrag(p.x, p.y);
          continue;
        }
      }
      if (steerTouchId !== null) {
        engine.handleWorldTap(world.x, world.y);
        continue;
      }
      pendingWorldTap = steerPriority ? null : { touchId: tid, x: world.x, y: world.y };
      steerTouchId = tid;
      engine.beginTouchJoystick(p.x, p.y);
    }
  });

  wxApi?.onTouchMove?.((ev) => {
    if (!bootComplete || !ev.touches?.length) return;
    for (const touch of ev.touches) {
      const tid = touchIdOf(touch);
      if (tid === armoryTouchId && ui.isArmoryPointerActive) {
        const p = mapTouch(touch);
        ui.moveArmoryDrag(p.x, p.y);
      } else if (tid === dragTouchId) {
        const p = mapTouch(touch);
        engine.updateDrag(p.x, p.y);
      } else if (tid === steerTouchId) {
        const p = mapTouch(touch);
        engine.updateTouchJoystick(p.x, p.y);
      }
    }
  });

  wxApi?.onTouchCancel?.((ev) => {
    const canceled = ev?.changedTouches;
    if (!canceled?.length) {
      resetTouchInput();
      return;
    }
    for (const touch of canceled) {
      const tid = touchIdOf(touch);
      if (tid === armoryTouchId) {
        armoryTouchId = null;
        ui.cancelArmoryDrag();
      } else if (tid === dragTouchId) {
        dragTouchId = null;
        engine.cancelDrag();
      } else if (tid === steerTouchId) {
        steerTouchId = null;
        pendingWorldTap = null;
        engine.endTouchJoystick(true);
      }
    }
  });
  wxApi?.onTouchEnd?.((ev) => {
    const endedList = ev?.changedTouches;
    if (!endedList?.length) return;
    for (const ended of endedList) {
      const tid = touchIdOf(ended);
      if (tid === armoryTouchId) {
        armoryTouchId = null;
        if (ui.isArmoryPointerActive) {
          const p = mapTouch(ended);
          ui.moveArmoryDrag(p.x, p.y);
          const dropAction = ui.endArmoryDrag();
          if (dropAction) void handleAction(dropAction);
        }
      } else if (tid === dragTouchId) {
        dragTouchId = null;
        const p = mapTouch(ended);
        engine.updateDrag(p.x, p.y);
        engine.endDrag();
      } else if (tid === steerTouchId) {
        const tapMatch = pendingWorldTap && pendingWorldTap.touchId === tid ? pendingWorldTap : null;
        const shouldTap = tapMatch !== null && !engine.touchJoystick.everEngaged;
        steerTouchId = null;
        pendingWorldTap = null;
        engine.endTouchJoystick(false);
        if (shouldTap && tapMatch && engine.phase === 'playing' && modal === 'none') {
          engine.handleWorldTap(tapMatch.x, tapMatch.y);
        }
      }
    }
  });

  let last = Date.now();
  const tick = (): void => {
    const now = Date.now();
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (!bootComplete) {
      const prog = spriteRegistry.getProgress();
      if ((prog.ready && now - bootStartMs > 280) || now - bootStartMs > 3500) {
        bootComplete = true;
      } else {
        ui.renderLoading(engine.viewWidth, engine.viewHeight, prog.ratio);
        requestAnimationFrame(tick);
        return;
      }
    }

    if (toastTimer > 0) { toastTimer = Math.max(0, toastTimer - dt); if (toastTimer === 0) toast = ''; }
    if (engine.phase === 'playing' && now - lastAutoSaveAt >= 8000) {
      checkpointPersist(true);
    }
    if (engine.phase === 'title') {
      engine.updateTitle(dt);
    } else {
      engine.update(dt);
    }
    sound.updateBgm(engine);
    renderer.render(engine, now / 1000);
    ui.render(engine, save, modal, toast, sound.isMuted);
    requestAnimationFrame(tick);
  };

  sdk.platform.signalGameReady();
  requestAnimationFrame(tick);
}

void bootstrapMiniGame();
