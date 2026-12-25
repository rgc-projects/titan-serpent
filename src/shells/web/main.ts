import { sdk } from 'virtual:rgc-sdk';
import { getTotalInvestedMetaValue } from '../../core/data/metaTech';
import { getThemeProfile } from '../../core/data/themes';
import { GameEngine } from '../../core/GameEngine';
import { createDefaultSave, migrateGameSave, type GameSaveV2 } from '../../core/save';
import { battlefieldViewport } from '../viewport';
import type { TechKey, ThemeId, UpgradeKey } from '../../core/types';
import { CanvasRenderer } from '../../render/CanvasRenderer';
import { CanvasUiRenderer, type UiActionId, type UiModal } from '../../render/CanvasUiRenderer';
import { SoundEngine } from '../../render/SoundEngine';
import { spriteRegistry } from '../../render/SpriteRegistry';

async function bootstrap(): Promise<void> {
  await sdk.init();
  spriteRegistry.preloadAll();

  const localStore = sdk.storage.createLocalStore({ saveCodePrefix: 'RGC1', createDefault: createDefaultSave, migrate: migrateGameSave });
  let save: GameSaveV2 = localStore.load();
  const engine = new GameEngine();
  engine.hydrateFromSave(save);

  const cloudSync = sdk.storage.createCloudSync({
    schemaVersion: 2,
    readLocal: () => save,
    writeLocal: (next) => {
      save = next;
      localStore.save(next);
      engine.hydrateFromSave(save);
      applyAudioSettings();
    },
    isFreshEmpty: (value) => value.totalRuns === 0 && value.bestScore === 0 && value.coins === 0,
    scoreProgress: (value) => value.bestScore + value.bestDistrict * 500 + value.coins + getTotalInvestedMetaValue(value.upgrades, value.tech),
  });
  void cloudSync.pullAndMerge();

  const canvas = document.createElement('canvas');
  document.getElementById('app')?.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const renderer = new CanvasRenderer(ctx);
  const ui = new CanvasUiRenderer(ctx);
  const sound = new SoundEngine(engine);

  const applyAudioSettings = (): void => {
    sound.setBgmVolume(save.settings.bgmVolume);
    sound.setSfxVolume(save.settings.sfxVolume);
  };
  applyAudioSettings();

  const persist = (bank = false, reason: 'gameover' | 'exit' = 'gameover'): void => {
    engine.applyToSave(save, bank, reason);
    localStore.save(save);
    void cloudSync.push();
  };
  const triggerVibrate = (level: 'light' | 'medium' | 'heavy'): void => {
    if (save.settings.vibration) sdk.platform.vibrate(level);
  };
  engine.events.on('run:gameover', () => {
    persist(true, 'gameover');
  });
  engine.events.on('core:merged', () => triggerVibrate('medium'));
  engine.events.on('building:destroyed', () => triggerVibrate('heavy'));

  const updateViewport = (): void => {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const ratio = cssW / cssH;
    const { width, height } = battlefieldViewport(ratio);
    engine.setViewport(width, height);
    renderer.resize(width, height, window.devicePixelRatio || 1, cssW, cssH);
    const insets = sdk.platform.getSafeInsets();
    const sx = width / cssW;
    const sy = height / cssH;
    ui.setSafeArea({
      top: insets.top * sy,
      bottom: insets.bottom * sy,
      left: insets.left * sx,
      right: insets.right * sx,
    });
  };
  updateViewport();

  let modal: UiModal = 'none';
  let resumeAfterModal = false;
  let toast = '';
  let toastTimer = 0;
  let dragging = false;
  let steering = false;
  let adBusy = false;
  let labSuspended = false;
  let soundMutedBeforeLab = false;
  let bootComplete = new URLSearchParams(window.location.search).get('lab') === '1';
  const bootStartMs = performance.now();
  const keys = new Set<string>();
  const showToast = (text: string): void => { toast = text; toastTimer = 2.4; };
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

  const handleAction = async (action: UiActionId): Promise<void> => {
    sound.playClick();
    if (action === 'start' || action === 'restart') { persist(engine.phase === 'gameover' || engine.phase === 'paused', engine.phase === 'gameover' ? 'gameover' : 'exit'); modal = 'none'; engine.startRun(); return; }
    if (action === 'open_themes') { modal = 'themes'; return; }
    if (action === 'open_upgrades') { modal = 'upgrades'; return; }
    if (action === 'open_settings') { modal = 'settings'; return; }
    if (action === 'open_privacy') { modal = 'privacy'; return; }
    if (action === 'upgrade_tab:core') { ui.setUpgradeTab('core'); return; }
    if (action === 'upgrade_tab:tech') { ui.setUpgradeTab('tech'); return; }
    if (action === 'open_recipes') {
      resumeAfterModal = engine.phase === 'playing';
      if (resumeAfterModal) { engine.cancelDrag(); engine.phase = 'paused'; }
      modal = 'recipes';
      return;
    }
    if (action === 'close_modal') {
      const wasRecipes = modal === 'recipes';
      modal = 'none';
      if (wasRecipes && resumeAfterModal && engine.phase === 'paused') {
        resumeAfterModal = false;
        engine.phase = 'playing';
      }
      return;
    }
    if (action === 'pause') { engine.phase = engine.phase === 'playing' ? 'paused' : 'playing'; return; }
    if (action === 'resume') { engine.phase = 'playing'; return; }
    if (action === 'home') { persist(true, engine.phase === 'gameover' ? 'gameover' : 'exit'); engine.showTitle(); modal = 'none'; return; }
    if (action === 'boost') { engine.activateBoost(); return; }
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
      const pasted = window.prompt('请粘贴 RGC1 离线存档码：', '');
      if (!pasted) return;
      const imported = localStore.importCode(pasted.trim());
      if (!imported) { showToast('存档码无效或已损坏'); return; }
      save = imported;
      engine.hydrateFromSave(save);
      applyAudioSettings();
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
    if (action === 'revive_ad') { if (await rewarded('revive') && engine.reviveWithAd()) showToast('满血复活！'); return; }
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
    if (action.startsWith('trial_theme:')) { const id = action.slice(12) as ThemeId; if (await rewarded(`trial_${id}`) && engine.startThemeTrial(id)) { modal = 'none'; engine.startRun(); } return; }
    if (action.startsWith('ad_unlock_theme:')) { const id = action.slice(16) as ThemeId; if (await rewarded(`unlock_${id}`)) { engine.recordThemeAd(id); if (engine.unlockedThemes.includes(id)) engine.setActiveTheme(id); persist(); } return; }
    if (action.startsWith('coin_unlock_theme:')) { const id = action.slice(18) as ThemeId; const profile = getThemeProfile(id); if (engine.unlockThemeWithCoins(id, save.coins)) { save.coins -= profile.unlockCoins; engine.setActiveTheme(id); persist(); } return; }
    if (action.startsWith('buy_upgrade:')) { const key = action.slice('buy_upgrade:'.length) as UpgradeKey; const remaining = engine.purchaseMetaUpgrade(key, save.coins); if (remaining !== save.coins) { save.coins = remaining; persist(); sound.playUpgrade(); showToast('核心底盘升级成功！'); } return; }
    if (action.startsWith('buy_tech:')) { const key = action.slice('buy_tech:'.length) as TechKey; const remaining = engine.purchaseTacticalTech(key, save.coins); if (remaining !== save.coins) { save.coins = remaining; persist(); sound.playUpgrade(); showToast('战术科技研发成功！'); } }
  };

  canvas.addEventListener('pointerdown', (event) => {
    sound.unlock();
    if (!bootComplete) return;
    const point = logicalPoint(event);
    const action = ui.hitTest(point.x, point.y);
    if (!event.isPrimary || dragging || steering) return;
    if (action) { void handleAction(action); return; }
    if (engine.phase !== 'playing' || modal !== 'none') return;

    const world = engine.screenToWorld(point.x, point.y);
    const drop = engine.findAirdropAt(world.x, world.y);
    if (drop && engine.beginDragFromAirdrop(drop.id, point.x, point.y)) {
      dragging = true;
      engine.updateDrag(point.x, point.y);
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    const segHit = engine.serpent.findSegmentAt(world.x, world.y, 34);
    if (segHit && engine.beginDragFromSegment(segHit.segment.id, point.x, point.y)) {
      dragging = true;
      engine.updateDrag(point.x, point.y);
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (engine.handleWorldTap(world.x, world.y)) return;

    if (engine.controlMode === 'manual') {
      steering = true;
      engine.setSteeringInput({ steerTarget: world, steerDir: null });
      canvas.setPointerCapture(event.pointerId);
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!event.isPrimary || !bootComplete) return;
    const point = logicalPoint(event);
    if (dragging) engine.updateDrag(point.x, point.y);
    else if (steering) engine.setSteeringInput({ steerTarget: engine.screenToWorld(point.x, point.y), steerDir: null });
  });

  const release = (event?: PointerEvent): void => {
    if (event && !event.isPrimary) return;
    if (dragging) {
      if (event?.type === 'pointerup') {
        const p = logicalPoint(event);
        engine.updateDrag(p.x, p.y);
        engine.endDrag();
      } else engine.cancelDrag();
      dragging = false;
    }
    if (steering) { steering = false; engine.setSteeringInput({ steerTarget: null, steerDir: null }); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  window.addEventListener('resize', updateViewport);
  window.visualViewport?.addEventListener('resize', updateViewport);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(updateViewport).observe(document.documentElement);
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
      sound.suspend();
      if (engine.phase === 'playing') { release(); keys.clear(); engine.phase = 'paused'; }
    } else {
      sound.resume();
    }
  });
  if (import.meta.env.DEV) {
    const labHooks = {
      onOpen: (): void => {
        bootComplete = true;
        release();
        keys.clear();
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
    const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const y = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    if (engine.phase === 'playing' && (x !== 0 || y !== 0)) {
      if (engine.controlMode !== 'manual') engine.setControlMode('manual');
      const len = Math.hypot(x, y) || 1;
      engine.setSteeringInput({ steerTarget: null, steerDir: { x: x / len, y: y / len } });
    } else if (engine.steeringInput.steerDir) {
      engine.setSteeringInput({ steerTarget: null, steerDir: null });
    }
    if (engine.phase === 'title') {
      engine.updateTitle(dt);
    } else {
      engine.update(dt);
    }
    sound.updateBgm(engine);
    renderer.render(engine, now / 1000);
    ui.render(engine, save, modal, toast, sound.isMuted);
    requestAnimationFrame(loop);
  };
  sdk.platform.signalGameReady();
  requestAnimationFrame(loop);
}

void bootstrap();
