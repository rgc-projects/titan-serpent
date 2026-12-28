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

async function bootstrap(): Promise<void> {
  await sdk.init({ autoLogin: true });
  spriteRegistry.preloadAll();

  const localStore = sdk.storage.createLocalStore({ saveCodePrefix: 'RGC1', createDefault: createDefaultSave, migrate: migrateGameSave });
  let save: GameSaveV2 = localStore.load();
  let sandbox = false;
  const engine = new GameEngine();
  engine.hydrateFromSave(save);

  let pendingStartupCloudPull = false;
  const cloudSync = sdk.storage.createCloudSync({
    schemaVersion: 2,
    readLocal: () => save,
    merge: mergeGameSaves,
    writeLocal: (next) => {
      if (import.meta.env.DEV && sandbox) return;
      // Never interrupt an active mid-run battle or clobber in-flight activeRun when startup cloud pull completes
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
  let services: ReturnType<typeof createPlatformServices> | null = null;
  const runPendingCloudPull = (): void => {
    if (!pendingStartupCloudPull || engine.phase === 'playing') return;
    pendingStartupCloudPull = false;
    void cloudSync.pullAndMerge();
  };
  // Defer startup cloud pull by 2.2s so Web Audio MP3 decoding & BGM start cleanly;
  // if player already entered active combat, defer until pause / gameover / home!
  setTimeout(() => {
    if (engine.phase === 'playing') {
      pendingStartupCloudPull = true;
      return;
    }
    void cloudSync.pullAndMerge();
  }, 2200);

  const canvas = document.createElement('canvas');
  document.getElementById('app')?.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const renderer = new CanvasRenderer(ctx);
  const ui = new CanvasUiRenderer(ctx);
  const sound = new SoundEngine(engine);
  // Guarantee Web Audio cleanly suspends during rewarded ads and resumes immediately on close!
  sdk.ads.setHooks({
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
    // District transition still runs inside active `playing` frame: keep ZERO native IPC here!
    services?.recordLocal(save, { segmentCount: engine.serpent.segments.length, maxTier: maxSegTier() });
    services?.track('district_clear', { district, score: engine.score });
    setTimeout(() => checkpointPersist(true), 150);
  });
  // Hot combat events: PURE in-memory achievement check ONLY (ZERO native JSBridge IPC during combat!)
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
  const updateViewport = (): void => {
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
  updateViewport();

  let modal: UiModal = 'none';
  let resumeAfterModal = false;
  let keyboardSteering = false;
  // Multi-touch independent pointer channels: steering (left thumb) NEVER blocks UI buttons, boost, quick-dock, or core dragging (right thumb)!
  let armoryPointerId: number | null = null;
  let steerPointerId: number | null = null;
  let dragPointerId: number | null = null;
  let pendingWorldTap: { pointerId: number; x: number; y: number } | null = null;
  let adBusy = false;
  let labSuspended = false;
  let soundMutedBeforeLab = false;
  let bootComplete = import.meta.env.DEV && (
    new URLSearchParams(window.location.search).get('lab') === '1'
    || new URLSearchParams(window.location.search).get('director') === '1'
  );
  const bootStartMs = performance.now();
  const keys = new Set<string>();
  const logicalPoint = (event: PointerEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * engine.viewWidth,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * engine.viewHeight,
    };
  };
  const rewarded = async (placement: string): Promise<boolean> => {
    if (adBusy) return false;
    adBusy = true;
    try { return (await sdk.ads.showRewarded(placement)).rewarded; } finally { adBusy = false; }
  };

  const armoryAction = createArmoryActions(engine, ui, () => save, () => { persist(false); services?.syncAll(save); }, showToast, () => { ui.armoryPreviewSkin = null; modal = 'none'; }, sound);
  ui.adsAvailable = sdk.config.getBoolean('adsEnabled', true) && sdk.ads.isConfigured();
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
        // engine.resumeRun() already emits 'run:started' which performs the initial checkpoint save
        showToast(`✓ 已继续第 ${engine.district} 区作战（${engine.serpent.segments.length} 节）`);
      }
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
    if (action === 'confirm_restart_now') {
      persist(true, 'exit');
      modal = 'none';
      engine.startRun();
      return;
    }
    if (action === 'start' || action === 'restart') { persist(engine.phase === 'gameover' || engine.phase === 'paused', engine.phase === 'gameover' ? 'gameover' : 'exit'); modal = 'none'; engine.startRun(); return; }
    if (action === 'open_themes') { modal = 'themes'; return; }
    if (action === 'open_upgrades') { modal = 'upgrades'; return; }
    if (action === 'open_settings') { modal = 'settings'; return; }
    if (action === 'open_privacy') { modal = 'privacy'; return; }
    if (action === 'open_honors') { modal = 'honors'; runPendingCloudPull(); services.syncAll(save); void services.refreshLeaderboard(); return; }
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
        engine.phase = 'playing';
      }
      return;
    }
    if (action === 'pause') {
      engine.phase = engine.phase === 'playing' ? 'paused' : 'playing';
      if (engine.phase === 'paused') {
        resetGameplayInput();
        checkpointPersist(true);
        runPendingCloudPull();
        services?.syncAll(save);
        services?.submitScores(save);
      }
      return;
    }
    if (action === 'resume') { engine.phase = 'playing'; return; }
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
    if (action === 'revive_ad') { if (await rewarded('revive') && engine.reviveWithAd()) checkpointPersist(true); return; }
    if (action === 'double_coins_ad') {
      if (await rewarded('double_coins')) {
        const bonus = engine.claimDoubleCoinsWithAd(save);
        if (bonus > 0) {
          persist(false);
          sound.playUpgrade();
          showToast(`双倍赏金已到账！额外 +${bonus} 金币`);
        }
      }
      return;
    }
    if (action.startsWith('select_theme:')) { const id = action.slice(13) as ThemeId; if (engine.setActiveTheme(id)) { persist(); showToast(`已切换战场：${getThemeProfile(id).name}`); } return; }
    if (action.startsWith('trial_theme:')) { const id = action.slice(12) as ThemeId; if ((!ui.adsAvailable || await rewarded(`trial_${id}`)) && engine.startThemeTrial(id)) { modal = 'none'; engine.startRun(); } return; }
    if (action.startsWith('ad_unlock_theme:')) { const id = action.slice(16) as ThemeId; if (await rewarded(`unlock_${id}`)) { engine.recordThemeAd(id); if (engine.unlockedThemes.includes(id)) engine.setActiveTheme(id); persist(); services.syncAll(save); } return; }
    if (action.startsWith('coin_unlock_theme:')) { const id = action.slice(18) as ThemeId; const profile = getThemeProfile(id); if (engine.unlockThemeWithCoins(id, save.coins)) { save.coins -= profile.unlockCoins; engine.setActiveTheme(id); persist(); services.syncAll(save); } return; }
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
    if (labSuspended || !bootComplete) return;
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
      if (engine.phase === 'playing') engine.phase = 'paused';
      checkpointPersist(true);
      services?.flushPendingSteps();
    } else {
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
      }, () => { modal = 'armory'; }));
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
          last = performance.now();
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

  let last = performance.now();
  const loop = (now: number): void => {
    if (labSuspended) {
      last = now;
      requestAnimationFrame(loop);
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    if (!bootComplete) {
      const prog = spriteRegistry.getProgress();
      const timedOut = now - bootStartMs > 3500;
      if ((prog.ready && now - bootStartMs > 280) || timedOut) {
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
    if (engine.phase === 'playing' && (x !== 0 || y !== 0)) {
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
    if (engine.phase === 'title') {
      engine.updateTitle(dt);
    } else {
      engine.update(dt);
    }
    sound.updateBgm(engine);
    if (import.meta.env.DEV) {
      document.body.classList.toggle('titan-modal-open', modal !== 'none');
    }
    renderer.render(engine, now / 1000);
    ui.render(engine, save, modal, toast, sound.isMuted);
    requestAnimationFrame(loop);
  };
  sdk.platform.signalGameReady();
  requestAnimationFrame(loop);
}

void bootstrap();
