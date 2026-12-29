import '../../polyfills';
import { createAdLoadingOverlay } from '@rgc/game-kit/sdk';
import { sdk } from 'virtual:rgc-sdk';
import { getTotalInvestedMetaValue } from '../../core/data/metaTech';
import { getThemeProfile } from '../../core/data/themes';
import { GameEngine } from '../../core/GameEngine';
import { createDefaultSave, hasAdProgress, hasVanguardReady, mergeGameSaves, migrateGameSave, type GameSaveV2 } from '../../core/save';
import { createBattleActions } from '../battleActions';
import { createArmoryActions, createRunLauncher, startNewRun } from '../armoryActions';
import { bindCombatProgress, createPlatformServices } from '../platformServices';
import { BattleTransitions, startLoading } from '../transitions';
import { battlefieldViewport } from '../viewport';
import type { TechKey, ThemeId, UpgradeKey } from '../../core/types';
import { CanvasRenderer } from '../../render/CanvasRenderer';
import { CanvasUiRenderer, type UiActionId, type UiModal } from '../../render/CanvasUiRenderer';
import { SoundEngine } from '../../render/SoundEngine';
import { spriteRegistry } from '../../render/SpriteRegistry';

async function bootstrap(): Promise<void> {
  const engine = new GameEngine();
  const transitions = new BattleTransitions(engine, () => performance.now());
  const canvas = document.createElement('canvas');
  document.getElementById('app')?.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const renderer = new CanvasRenderer(ctx);
  const ui = new CanvasUiRenderer(ctx);
  // Probe CSS env(safe-area-inset-*) once per resize so full-screen notched WebViews work even if host omits JS safeArea
  const probeEnvSafe = (): { top: number; bottom: number; left: number; right: number } => {
    try {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
      document.body.appendChild(el);
      const cs = window.getComputedStyle(el);
      const res = {
        top: parseFloat(cs.paddingTop) || 0,
        right: parseFloat(cs.paddingRight) || 0,
        bottom: parseFloat(cs.paddingBottom) || 0,
        left: parseFloat(cs.paddingLeft) || 0,
      };
      el.remove();
      return res;
    } catch {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
  };

  let lastVpW = -1;
  let lastVpH = -1;
  let lastVpDpr = -1;
  let cachedEnvSafe = { top: 0, right: 0, bottom: 0, left: 0 };
  let vpRafPending = false;
  const updateViewport = (initial = false): void => {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const dpr = window.devicePixelRatio || 1;
    if (cssW === lastVpW && cssH === lastVpH && dpr === lastVpDpr) return;
    lastVpW = cssW;
    lastVpH = cssH;
    lastVpDpr = dpr;
    const ratio = cssW / cssH;
    const { width, height } = battlefieldViewport(ratio);
    engine.setViewport(width, height, cssW, cssH);
    renderer.resize(width, height, dpr, cssW, cssH);
    if (initial) return;
    const insets = sdk.platform.getSafeInsets();
    cachedEnvSafe = probeEnvSafe();
    const envSafe = cachedEnvSafe;
    const isPortrait = cssH > cssW;
    const isTallFullScreen = isPortrait && cssH / cssW >= 1.85;
    const gHost = globalThis as unknown as { tap?: unknown; wx?: unknown };
    const inMiniHost = Boolean(
      insets.hasCapsule || gHost.tap || gHost.wx || /TapTap|MiniGame/i.test(navigator.userAgent ?? ''),
    );
    // Clear TapTap/WeChat top-right capsule (`... | O`) cleanly on full-screen phones!
    const topCss = Math.max(
      insets.top,
      envSafe.top,
      insets.hasCapsule ? insets.capsuleBottom : 0,
      isPortrait && inMiniHost ? 52 : 0,
    );
    // Keep bottom HUD clear of full-screen corner radius & home indicator gesture bar
    const bottomCss = Math.max(
      insets.bottom,
      envSafe.bottom,
      isTallFullScreen ? 24 : isPortrait && sdk.platform.isTouchDevice() ? 14 : 0,
    );
    const leftCss = Math.max(insets.left, envSafe.left);
    const rightCss = Math.max(insets.right, envSafe.right);
    const sx = width / cssW;
    const sy = height / cssH;
    ui.setSafeArea({
      top: topCss * sy,
      bottom: bottomCss * sy,
      left: leftCss * sx,
      right: rightCss * sx,
    });
  };
  const scheduleViewportUpdate = (): void => {
    if (vpRafPending) return;
    vpRafPending = true;
    requestAnimationFrame(() => {
      vpRafPending = false;
      updateViewport();
    });
  };
  updateViewport(true);
  const bootStartMs = performance.now();
  const handoff = startLoading(() => ui.renderLoading(engine.viewWidth, engine.viewHeight, 0));
  await sdk.init({ autoLogin: true });
  lastVpW = -1;
  updateViewport();

  const localStore = sdk.storage.createLocalStore({ saveCodePrefix: 'RGC1', createDefault: createDefaultSave, migrate: migrateGameSave });
  let save: GameSaveV2 = localStore.load();
  let sandbox = false;
  engine.hydrateFromSave(save);
  spriteRegistry.preloadAll(engine.themeId, 3, engine.activeSerpent);

  let pendingStartupCloudPull = false;
  const cloudSync = sdk.storage.createCloudSync({
    schemaVersion: 2,
    readLocal: () => save,
    merge: mergeGameSaves,
    writeLocal: (next) => {
      if (import.meta.env.DEV && sandbox) return;
      // Never interrupt an active mid-run battle or clobber in-flight activeRun when startup cloud pull completes
      if (transitions.canSync && (engine.phase === 'title' || engine.phase === 'gameover')) {
        save = migrateGameSave(next); // Fresh installs can receive a pre-bounties cloud save directly.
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
      && !hasVanguardReady(value) && !hasAdProgress(value)
      && value.activeRun == null && !value.bounties.progress.some(Boolean) && !value.bounties.claimed.some(Boolean)
      && getTotalInvestedMetaValue(value.upgrades, value.tech, value.armory) === 0
      && Object.keys(value.achievements?.unlocked ?? {}).length === 0,
    scoreProgress: (value) => value.bestScore + value.bestDistrict * 1000 + value.coins
      + getTotalInvestedMetaValue(value.upgrades, value.tech, value.armory)
      + Object.keys(value.achievements?.unlocked ?? {}).length * 600,
  });
  let services: ReturnType<typeof createPlatformServices> | null = null;
  const runPendingCloudPull = (): void => {
    if (!pendingStartupCloudPull) return;
    pendingStartupCloudPull = false;
    void cloudSync.pullAndMerge();
  };
  // Defer startup cloud pull by 2.2s so Web Audio MP3 decoding & BGM start cleanly;
  // if player already entered active combat, defer until background / gameover / home.
  setTimeout(() => {
    if (!transitions.canSync) {
      pendingStartupCloudPull = true;
      return;
    }
    void cloudSync.pullAndMerge();
  }, 2200);

  const sound = new SoundEngine(engine);
  const adLoadingOverlay = createAdLoadingOverlay({
    title: '正在加载激励视频…',
    subtitle: '加载期间请稍候，勿重复点击',
  });
  // Guarantee Web Audio cleanly suspends during rewarded ads and resumes immediately on close!
  sdk.ads.setHooks({
    onLoadingChange: (visible) => adLoadingOverlay.setVisible(visible),
    onBeforeShow: () => sound.suspend('ad'),
    onAfterClose: () => sound.resume('ad'),
  });

  const applyAudioSettings = (): void => {
    sound.setBgmVolume(save.settings.bgmVolume);
    sound.setSfxVolume(save.settings.sfxVolume);
  };
  applyAudioSettings();

  const persist = (bank = false, reason: 'gameover' | 'exit' | 'checkpoint' = 'gameover'): void => {
    engine.applyToSave(save, bank, reason);
    if (import.meta.env.DEV && sandbox) return;
    localStore.save(save);
    if (reason !== 'checkpoint') void cloudSync.push();
  };
  let lastAutoSaveAt = performance.now();
  const checkpointPersist = (force = false): void => {
    if (import.meta.env.DEV && sandbox) return;
    if (engine.phase !== 'playing' && engine.phase !== 'paused') return;
    const nowMs = performance.now();
    // 6s throttle during active combat prevents synchronous JSON.stringify/localStorage stalls on mobile WebViews
    if (!force && nowMs - lastAutoSaveAt < 6000) return;
    lastAutoSaveAt = nowMs;
    persist(true, 'checkpoint');
  };
  let lastHeavyVibrateAt = 0;
  const triggerVibrate = (level: 'light' | 'medium' | 'heavy'): void => {
    if (!save.settings.vibration) return;
    if (level === 'heavy') {
      const nowMs = performance.now();
      if (nowMs - lastHeavyVibrateAt < 260) return;
      lastHeavyVibrateAt = nowMs;
    }
    sdk.platform.vibrate(level);
  };
  let toast = '';
  let toastTimer = 0;
  const showToast = (text: string): void => { toast = text; toastTimer = 2.8; };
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
  // Defer initial native achievement/leaderboard sync so startup audio decoding stays silky-smooth;
  // skip if player already entered active combat (will flush cleanly at district clear / gameover / home)
  setTimeout(() => {
    if (!transitions.canSync) return;
    services?.syncAll(save);
    services?.submitScores(save);
  }, 3000);
  const maxSegTier = (): number => engine.serpent.segments.reduce((m, seg) => Math.max(m, seg.tier), 1);
  engine.events.on('run:started', () => {
    checkpointPersist(true);
    if (engine.vanguardActive && !(import.meta.env.DEV && sandbox)) void cloudSync.push();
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
    // District transition still runs inside active `playing` frame: keep ZERO native IPC here!
    services?.recordLocal(save, { segmentCount: engine.serpent.segments.length, maxTier: maxSegTier() });
    services?.track('district_clear', { district, score: engine.score });
    setTimeout(() => checkpointPersist(true), 150);
  });
  // Hot combat events: PURE in-memory achievement check ONLY (ZERO native JSBridge IPC during combat!)
  const flushCombat = bindCombatProgress(engine, () => save, services, triggerVibrate, checkpointPersist);
  engine.events.on('orbital:impact', () => {
    if (engine.phase === 'playing' && engine.serpent.headCoreHp > 0) {
      services?.recordLocal(save, { orbitalSurvivedDelta: 1 });
    }
  });

  let modal: UiModal = 'none';
  let resumeAfterModal = false;
  let keyboardSteering = false;
  // Multi-touch independent pointer channels: steering (left thumb) NEVER blocks UI buttons, boost, quick-dock, or core dragging (right thumb)!
  let armoryPointerId: number | null = null;
  let steerPointerId: number | null = null;
  let dragPointerId: number | null = null;
  let pendingWorldTap: { pointerId: number; x: number; y: number } | null = null;
  let labSuspended = false;
  let soundMutedBeforeLab = false;
  let bootComplete = import.meta.env.DEV && (
    new URLSearchParams(window.location.search).get('lab') === '1'
    || new URLSearchParams(window.location.search).get('director') === '1'
  );
  const keys = new Set<string>();
  const logicalPoint = (event: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * engine.viewWidth,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * engine.viewHeight,
    };
  };
  const battleAction = createBattleActions(engine, ui, () => save, persist, checkpointPersist,
    next => { modal = next; }, showToast, () => sound.playUpgrade(), () => cloudSync.pullAndMerge());
  const armoryAction = createArmoryActions(engine, ui, () => save, () => { persist(false); if (transitions.canSync) services?.syncAll(save); }, showToast, () => { ui.titlePrepMode = false; ui.armoryPreviewSkin = null; modal = 'none'; }, sound, transitions.deploy, next => { modal = next; });
  ui.adsAvailable = sdk.config.getBoolean('adsEnabled', true) && sdk.ads.isConfigured();
  ui.onArmorySfx = (ev) => {
    if (ev === 'pickup') sound.playCorePickup();
    else if (ev === 'hover_sell') sound.playCoreHover('sell');
    else if (ev === 'hover_chain') sound.playCoreHover('chain');
    else if (ev === 'hover_upgrade') sound.playCoreHover('upgrade');
    else if (ev === 'hover_mix') sound.playCoreHover('mix');
    else sound.playCoreHover('insert');
  };
  const launch = createRunLauncher(engine, () => save, armoryAction, next => { modal = next; });
  const handleAction = async (action: UiActionId): Promise<void> => {
    if (transitions.busy || armoryAction.isPending()) return;
    ui.endStage();
    if (!action.startsWith('armory:sell:') && !action.startsWith('armory:confirm_sell:')) ui.sale = null;
    if (!action.startsWith('armory:insert_pending:') && !action.startsWith('armory:move:') && !action.startsWith('armory:confirm_sell:') && action !== 'armory:roll' && action !== 'armory:ad_roll') {
      sound.playClick();
    }
    const battleResult = battleAction(action, modal);
    if (battleResult !== false) return battleResult;
    if (action === 'open_armory' || action.startsWith('theme_step:') || action === 'exit_new_run_prep'
      || (action === 'close_modal' && (modal === 'armory' || modal === 'confirm_vanguard_new_run'))) {
      return armoryAction(action);
    }
    if (action === 'open_difficulty') { modal = 'difficulty'; return; }
    if (action === 'enter_new_run_prep') {
      ui.titlePrepMode = true;
      return;
    }
    if (action === 'resume_saved_run') {
      const seed = save.activeRun?.runSeed;
      if (seed !== undefined) transitions.deploy(() => {
        if (save.activeRun?.runSeed !== seed) return showToast('云端断点已更新，请重新确认续战');
        if (!engine.resumeRun(save.activeRun)) return;
        ui.titlePrepMode = false;
        modal = 'none';
        showToast(`✓ 已继续第 ${engine.district} 区作战（${engine.serpent.segments.length} 节）`);
      });
      return;
    }
    if (action === 'discard_saved_run') {
      save.activeRun = null;
      if (!(import.meta.env.DEV && sandbox)) localStore.save(save);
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
    const launched = launch(action, modal);
    if (launched !== false) return launched;
    if (action.startsWith('armory:') || action.startsWith('ad_unlock_theme:') || action.startsWith('coin_unlock_theme:')
      || action === 'quick_dock' || action === 'cycle_dock') return armoryAction(action);
    if (action === 'request_restart') { modal = 'confirm_restart'; return; }
    if (action === 'confirm_restart_now' && modal === 'confirm_restart' && engine.phase === 'paused') {
      transitions.deploy(() => { persist(true, 'exit'); modal = 'none'; startNewRun(engine, save); });
      return;
    }
    if (action === 'restart' && engine.phase === 'gameover') {
      transitions.deploy(() => { persist(true, 'gameover'); modal = 'none'; startNewRun(engine, save); });
      return;
    }
    if (action === 'open_themes') { modal = 'themes'; return; }
    if (action === 'open_settings') { modal = 'settings'; return; }
    if (action === 'open_privacy') { modal = 'privacy'; return; }
    if (action === 'open_honors') { modal = 'honors'; runPendingCloudPull(); services.syncAll(save); services.submitScores(save); void services.refreshLeaderboard(); return; }
    if (action === 'honors_tab_board') { services.honors.tab = 'board'; void services.refreshLeaderboard(); return; }
    if (action === 'honors_tab_ach') { services.honors.tab = 'ach'; services.syncAll(save); return; }
    if (action === 'honors_board_score') { void services.refreshLeaderboard('bestScore'); return; }
    if (action === 'honors_board_sector') { void services.refreshLeaderboard('bestDistrict'); return; }
    if (action === 'open_native_board') { void services.openNativeBoard(); return; }
    if (action === 'open_native_ach') { void services.openNativeAchievements(); return; }
    if (action === 'cloud_sync_now') { void services.syncCloudNow(() => cloudSync.pullAndMerge({ manual: true })); return; }
    if (action === 'upgrade_tab:core') { ui.setUpgradeTab('core'); return; }
    if (action === 'upgrade_tab:tech') { ui.setUpgradeTab('tech'); return; }
    if (action === 'open_recipes') {
      resumeAfterModal = engine.phase === 'playing';
      if (resumeAfterModal) { resetGameplayInput(); engine.phase = 'paused'; }
      modal = 'recipes';
      return;
    }
    if (action === 'close_modal') {
      const wasRecipes = modal === 'recipes';
      ui.armoryPreviewSkin = null;
      modal = 'none';
      if (wasRecipes && resumeAfterModal && engine.phase === 'paused') {
        resumeAfterModal = false;
        transitions.resume(true);
      }
      return;
    }
    if (action === 'pause') {
      if (engine.phase === 'playing') {
        engine.phase = 'paused';
        resetGameplayInput();
        checkpointPersist(true);
      }
      return;
    }
    if (action === 'resume') { transitions.resume(); return; }
    if (action === 'home') {
      if (engine.phase === 'gameover') {
        persist(true, 'gameover');
      } else {
        // Suspend-save active mid-run battle so the Home Lobby immediately shows `继续上次作战`!
        persist(true, 'checkpoint');
        void cloudSync.push();
        showToast('✓ 战局已自动保存，随时可从主页继续作战');
      }
      engine.showTitle();
      ui.titlePrepMode = false;
      modal = 'none';
      runPendingCloudPull();
      services?.syncAll(save);
      services?.submitScores(save);
      return;
    }
    if (action === 'boost') { if (engine.activateBoost()) triggerVibrate('medium'); return; }
    if (action === 'skip_tutorial') { engine.completeTutorial(); persist(false); showToast('新手引导已完成，可在设置中重看'); return; }
    if (action === 'replay_tutorial') { engine.resetTutorial(); save.tutorialCompleted = false; persist(false); modal = 'none'; showToast('下次进入战斗将重新开启新手引导'); return; }
    if (action === 'bgm_down') { save.settings.bgmVolume = Math.max(0, Math.round((save.settings.bgmVolume - 0.2) * 10) / 10); applyAudioSettings(); persist(false); return; }
    if (action === 'bgm_up') { save.settings.bgmVolume = Math.min(1, Math.round((save.settings.bgmVolume + 0.2) * 10) / 10); applyAudioSettings(); persist(false); return; }
    if (action === 'sfx_down') { save.settings.sfxVolume = Math.max(0, Math.round((save.settings.sfxVolume - 0.2) * 10) / 10); applyAudioSettings(); persist(false); return; }
    if (action === 'sfx_up') { save.settings.sfxVolume = Math.min(1, Math.round((save.settings.sfxVolume + 0.2) * 10) / 10); applyAudioSettings(); persist(false); return; }
    if (action === 'toggle_vibration') { save.settings.vibration = !save.settings.vibration; persist(false); if (save.settings.vibration) triggerVibrate('light'); return; }
    if (action === 'export_save_code') {
      const code = localStore.exportCode(save);
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(code);
          showToast('离线存档码已复制到剪贴板！');
          return;
        } catch {
          // Fallback to prompt dialog
        }
      }
      window.prompt('请复制保存您的离线存档码：', code);
      return;
    }
    if (action === 'import_save_code') {
      if (import.meta.env.DEV && sandbox) return;
      const pasted = window.prompt('请粘贴 RGC1 离线存档码：', '');
      if (!pasted) return;
      const imported = localStore.importCode(pasted.trim());
      if (!imported) { showToast('存档码无效或已损坏'); return; }
      save = imported;
      engine.hydrateFromSave(save);
      applyAudioSettings();
      services.syncAll(save);
      services.submitScores(save);
      void cloudSync.push();
      showToast(`存档导入成功！金币 ${save.coins} · 最高战区 ${save.bestDistrict}`);
      return;
    }
    if (action === 'toggle_control') {
      const next = engine.toggleControlMode();
      persist(false);
      showToast(next === 'auto_cruise' ? '自动巡航 · 拖动核心合体，点击敌军集火' : '手动操控 · 拖动空地或使用 WASD');
      return;
    }
    if (action === 'toggle_mute') { showToast(sound.toggleMute() ? '已静音' : '已恢复音效'); return; }
    if (action.startsWith('select_theme:')) { const id = action.slice(13) as ThemeId; if (engine.setActiveTheme(id)) { persist(); showToast(`已切换战场：${getThemeProfile(id).name}`); } return; }
    if (action.startsWith('buy_upgrade:')) { const key = action.slice('buy_upgrade:'.length) as UpgradeKey; const remaining = engine.purchaseMetaUpgrade(key, save.coins); if (remaining !== save.coins) { save.coins = remaining; persist(); sound.playUpgrade(); showToast('核心底盘升级成功！'); } return; }
    if (action.startsWith('buy_tech:')) { const key = action.slice('buy_tech:'.length) as TechKey; const remaining = engine.purchaseTacticalTech(key, save.coins); if (remaining !== save.coins) { save.coins = remaining; persist(); sound.playUpgrade(); showToast('战术科技研发成功！'); } }
  };

  const safeCapture = (pointerId: number): void => {
    try { canvas.setPointerCapture(pointerId); } catch { /* ignore unsupported synthetic pointers */ }
  };

  canvas.addEventListener('pointerdown', (event) => {
    sound.unlock();
    if (!bootComplete) return;
    const point = logicalPoint(event);
    const pid = event.pointerId;
    if (pid === armoryPointerId || pid === dragPointerId || pid === steerPointerId) return;

    if (transitions.busy) {
      if (transitions.ready && steerPointerId === null) {
        steerPointerId = pid;
        engine.beginTouchJoystick(point.x, point.y);
        safeCapture(pid);
      }
      return;
    }

    // 1. Armory modal drag (single pointer inside modal)
    if (modal === 'armory' && armoryPointerId === null && ui.beginArmoryDrag(engine, point.x, point.y)) {
      armoryPointerId = pid;
      safeCapture(pid);
      return;
    }

    // 2. HUD / UI buttons ALWAYS respond immediately on ANY finger (even while left thumb holds joystick!)
    const action = ui.hitTest(point.x, point.y);
    if (action) {
      void handleAction(action);
      return;
    }

    if (modal === 'none' && ui.beginStage(engine, save, pid, point.x, point.y, event.clientX, event.clientY)) safeCapture(pid);
    if (engine.phase !== 'playing' || modal !== 'none') return;

    const world = engine.screenToWorld(point.x, point.y);

    // 3. Dragging an airdrop core (works simultaneously while another finger steers!)
    if (dragPointerId === null) {
      const drop = engine.findAirdropAt(world.x, world.y);
      if (drop && engine.beginDragFromAirdrop(drop.id, point.x, point.y)) {
        dragPointerId = pid;
        engine.updateDrag(point.x, point.y);
        safeCapture(pid);
        return;
      }
    }

    // 4. Dragging a serpent segment (works simultaneously while steering, unless touch is in dodge-steer zone)
    const steerPriority = engine.shouldPrioritizeJoystickAt(point.x, point.y);
    if (!steerPriority && dragPointerId === null) {
      const segHit = engine.serpent.findSegmentAt(world.x, world.y, 34 / engine.cameraZoom);
      if (segHit && engine.beginDragFromSegment(segHit.segment.id, point.x, point.y)) {
        dragPointerId = pid;
        engine.updateDrag(point.x, point.y);
        safeCapture(pid);
        return;
      }
    }

    // 5. If joystick is ALREADY held by another finger, a second tap on the battlefield acts as focus-target tap!
    if (steerPointerId !== null) {
      engine.handleWorldTap(world.x, world.y);
      return;
    }

    // 6. Floating anchored virtual joystick (works in BOTH Manual & Auto-Cruise; tap-vs-drag disambiguated via everEngaged)
    pendingWorldTap = steerPriority ? null : { pointerId: pid, x: world.x, y: world.y };
    steerPointerId = pid;
    keyboardSteering = false;
    engine.beginTouchJoystick(point.x, point.y);
    safeCapture(pid);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!bootComplete) return;
    const pid = event.pointerId;
    if (pid === armoryPointerId && ui.isArmoryPointerActive) {
      const point = logicalPoint(event);
      ui.moveArmoryDrag(point.x, point.y);
      return;
    }
    if (pid === dragPointerId) {
      const point = logicalPoint(event);
      engine.updateDrag(point.x, point.y);
      return;
    }
    if (pid === steerPointerId) {
      const point = logicalPoint(event);
      engine.updateTouchJoystick(point.x, point.y);
    }
  });

  const release = (event?: PointerEvent): void => {
    const isUp = event?.type === 'pointerup';
    const pid = event?.pointerId ?? null;

    const stage = isUp && event ? ui.endStage(event.pointerId, event.clientX, event.clientY) : ui.endStage(event?.pointerId);
    if (stage && modal === 'none' && engine.phase === 'title') void handleAction(stage);

    // Release Armory channel
    if (armoryPointerId !== null && (pid === null || pid === armoryPointerId)) {
      armoryPointerId = null;
      if (ui.isArmoryPointerActive) {
        if (isUp && event) {
          const p = logicalPoint(event);
          ui.moveArmoryDrag(p.x, p.y);
          const dropAction = ui.endArmoryDrag();
          if (dropAction) void handleAction(dropAction);
        } else {
          ui.cancelArmoryDrag();
        }
      }
      if (pid !== null) return;
    }

    // Release Core/Segment Drag channel (leaves active joystick untouched!)
    if (dragPointerId !== null && (pid === null || pid === dragPointerId)) {
      dragPointerId = null;
      if (isUp && event) {
        const p = logicalPoint(event);
        engine.updateDrag(p.x, p.y);
        engine.endDrag();
      } else {
        engine.cancelDrag();
      }
      if (pid !== null) return;
    }

    // Release Virtual Joystick channel (leaves active drag untouched!)
    if (steerPointerId !== null && (pid === null || pid === steerPointerId)) {
      const tapMatch = pendingWorldTap && (pid === null || pendingWorldTap.pointerId === pid) ? pendingWorldTap : null;
      const shouldTap = isUp && tapMatch !== null && !engine.touchJoystick.everEngaged;
      steerPointerId = null;
      pendingWorldTap = null;
      engine.endTouchJoystick(!isUp);
      if (shouldTap && tapMatch && engine.phase === 'playing' && modal === 'none') {
        engine.handleWorldTap(tapMatch.x, tapMatch.y);
      }
      if (pid !== null) return;
    }

    if (pid === null) {
      pendingWorldTap = null;
    }
  };
  const resetGameplayInput = (): void => {
    release();
    keys.clear();
    keyboardSteering = false;
    engine.setSteeringInput({ steerTarget: null, steerDir: null });
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => {
    if (labSuspended) return;
    resetGameplayInput();
  });
  canvas.addEventListener('wheel', (event) => {
    if (modal !== 'armory' || !bootComplete) return;
    event.preventDefault();
    ui.scrollArmoryBy((Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * 0.9);
  }, { passive: false });
  window.addEventListener('resize', scheduleViewportUpdate);
  window.visualViewport?.addEventListener('resize', scheduleViewportUpdate);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(scheduleViewportUpdate).observe(document.documentElement);
  }
  window.addEventListener('keydown', (event) => {
    sound.unlock();
    if (labSuspended || !bootComplete || transitions.busy) return;
    keys.add(event.key.toLowerCase());
    if (event.key === ' ') { event.preventDefault(); engine.activateBoost(); }
    if (event.key === 'Escape' && modal !== 'none') { void handleAction('close_modal'); }
  });
  window.addEventListener('keyup', (event) => {
    if (labSuspended) return;
    keys.delete(event.key.toLowerCase());
  });
  document.addEventListener('visibilitychange', () => {
    if (labSuspended) return;
    if (document.hidden) {
      sound.suspend('hidden');
      resetGameplayInput();
      transitions.hide();
      checkpointPersist(true);
      runPendingCloudPull();
      services?.syncAll(save);
      services?.submitScores(save);
      services?.flushPendingSteps();
    } else {
      transitions.show();
      sound.resume('hidden');
    }
  });
  const flushOnUnload = (): void => {
    if (labSuspended) return;
    checkpointPersist(true);
    services?.flushPendingSteps();
  };
  window.addEventListener('pagehide', flushOnUnload);
  window.addEventListener('beforeunload', flushOnUnload);
  if (import.meta.env.DEV) {
    const isDirector = new URLSearchParams(window.location.search).get('director') === '1';
    if (isDirector) {
      (window as unknown as Record<string, unknown>).__TITAN_DIRECTOR__ = {
        engine,
        sound,
        canvas,
        prepareSandbox: (nextSave?: GameSaveV2) => {
          resetGameplayInput();
          modal = 'none';
          sandbox = true;
          if (nextSave) {
            save = nextSave;
            engine.hydrateFromSave(save);
          }
          applyAudioSettings();
        },
      };
    } else {
      void import('../../dev/DevLabOverlay').then(({ mountWaveTools }) => mountWaveTools(engine, (temporary) => {
        resetGameplayInput();
        modal = 'none';
        if (temporary) {
          sandbox = true;
          save = temporary;
          engine.hydrateFromSave(save);
        }
      }, () => { void handleAction('open_armory'); }));
      const labHooks = {
        onOpen: (): void => {
          bootComplete = true;
          resetGameplayInput();
          soundMutedBeforeLab = sound.isMuted;
          sound.setMuted(true);
          labSuspended = true;
        },
        onClose: (): void => {
          labSuspended = false;
          sound.setMuted(soundMutedBeforeLab);
          transitions.show();
        },
      };
      void import('../../dev/DevVfxLab').then(({ mountDevLabFab }) => mountDevLabFab(labHooks));
      window.addEventListener('keydown', (event) => {
        if (event.code !== 'F9' || event.repeat) return;
        event.preventDefault();
        void import('../../dev/DevVfxLab').then(({ toggleDevLab }) => toggleDevLab(labHooks));
      });
    }
  }

  let sceneTime = 0;
  const loop = (now: number): void => {
    if (labSuspended) {
      requestAnimationFrame(loop);
      return;
    }
    const dt = transitions.advance(now);

    if (!bootComplete) {
      const prog = spriteRegistry.getProgress();
      if (prog.ready && now - bootStartMs > 280) {
        bootComplete = true;
      } else {
        ui.renderLoading(engine.viewWidth, engine.viewHeight, prog.ratio);
        requestAnimationFrame(loop);
        return;
      }
    }

    if (toastTimer > 0) { toastTimer = Math.max(0, toastTimer - dt); if (toastTimer === 0) toast = ''; }
    if (engine.phase === 'playing' && now - lastAutoSaveAt >= 8000) {
      checkpointPersist(true);
    }
    const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const y = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    if (!transitions.busy && engine.phase === 'playing' && (x !== 0 || y !== 0)) {
      keyboardSteering = true;
      if (engine.controlMode !== 'manual') engine.setControlMode('manual');
      const len = Math.hypot(x, y) || 1;
      engine.setSteeringInput({ steerTarget: null, steerDir: { x: x / len, y: y / len } });
    } else if (keyboardSteering) {
      keyboardSteering = false;
      const joy = engine.touchJoystick;
      engine.setSteeringInput({
        steerTarget: null,
        steerDir: steerPointerId !== null && joy.active && joy.engaged && joy.magnitude > 0
          ? { x: joy.dirX, y: joy.dirY }
          : null,
      });
    }
    if (engine.phase !== 'paused' && !transitions.busy) {
      sceneTime += dt;
      if (engine.phase === 'title') engine.updateTitle(dt);
      else engine.update(dt);
    }
    flushCombat();
    sound.updateBgm(engine);
    if (import.meta.env.DEV) {
      document.body.classList.toggle('titan-modal-open', modal !== 'none');
    }
    renderer.render(engine, sceneTime, ui.titleStage(engine, save));
    ui.render(engine, save, modal, toast, sound.isMuted, transitions.frame);
    requestAnimationFrame(loop);
  };
  sdk.platform.signalGameReady();
  handoff(loop);
}

void bootstrap();
