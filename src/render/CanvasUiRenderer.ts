import type { TransitionFrame } from '../shells/transitions';
import { domeStats } from '../core/systems/ShieldDomes';
import { BOUNTIES, canClaim, dailyBounties, remainingBountyCoins } from '../core/data/bounties';
import { ACHIEVEMENTS } from '../core/data/achievements';
import type { HonorsViewState } from '../shells/platformServices';
import { getSerpentShortLabel, getSerpentWeaponName, SERPENTS } from '../core/data/serpents';
import { computeHeadBaseHp } from '../core/data/survival';
import { getBossTierSpec } from '../core/data/bossTiers';
import { DIFFICULTY_TIERS, getDifficultyConfig } from '../core/data/difficulty';
import { bossRig, getBiomeDistrictName } from '../core/data/factions';
import { showUpgradeHint, getCheapestAvailableCoreUpgrade, getMetaStats, CORE_UPGRADE_LIST, TACTICAL_TECH_LIST } from '../core/data/metaTech';
import { THEME_PROFILES } from '../core/data/themes';
import { getUpgradeCost, UPGRADE_CONFIGS } from '../core/data/waves';
import { getColorRecipeHint, getWeaponSpec, MIX_RECIPES } from '../core/data/weapons';
import type { GameEngine } from '../core/GameEngine';
import { CAMERA_ZOOMS, hasVanguardReady, type GameSaveV2, type CameraZoomPreset } from '../core/save';
import { findNextMerge } from '../core/systems/MergeResolver';
import { MAX_SEGMENTS } from '../core/systems/SerpentSystem';
import { WORLD_HEIGHT } from '../core/types';
import type { BossEntranceState, CoreColor, CoreTier, PrimaryColor, TechKey, ThemeId, UpgradeKey } from '../core/types';
import { ARMORY_NEW_MAX_SLOTS, REINFORCEMENTS, START_SECTORS, type ArmoryTemplate, type StartSector } from '../core/data/armory';
import { headBarColor, CORE_PALETTE, turretPivot, getPodSpriteKey, getTurretSpriteKey, POD_SPRITE_BY_COLOR, TURRET_SPRITE_BY_COLOR } from './SerpentRenderer';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';
import { ArmoryHangarRenderer, type ArmoryRitualEffect } from './ArmoryHangarRenderer';

function zoomLabel(preset: CameraZoomPreset): string {
  return (preset === 'standard' ? '1.0' : CAMERA_ZOOMS[preset]) + '×';
}

export type UiModal = 'confirm_vanguard_new_run' | 'bounties' | 'confirm_extract' | 'armory' | 'none' | 'themes' | 'upgrades' | 'recipes' | 'settings' | 'privacy' | 'honors' | 'difficulty' | 'confirm_high_diff' | 'confirm_restart' | 'confirm_overwrite_run';
export type UpgradeTab = 'core' | 'tech';
export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
export type UiActionId =
  | 'start'
  | 'start_confirmed'
  | 'reset_easy_start'
  | 'reset_easy_only'
  | 'resume_saved_run'
  | 'discard_saved_run'
  | 'enter_new_run_prep'
  | 'exit_new_run_prep'
  | 'confirm_new_run_overwrite'
  | 'open_difficulty'
  | 'theme_step:-1'
  | 'theme_step:1'
  | `select_sector:${StartSector}`
  | 'armory:reset' | 'armory:toggle_presets' | `armory:scroll:${number}` | `armory:page:${number}`
  | `armory:serpent:${ThemeId}` | `armory:serpent_step:${number}` | `armory:sector_step:${number}`
  | `armory:skin:${ThemeId}` | `armory:ad_unlock_skin:${ThemeId}` | `armory:coin_unlock_skin:${ThemeId}`
  | 'armory:ad_roll' | 'armory:roll' | 'armory:pending' | `armory:insert_pending:${number}` | `armory:move:${number}:${number}` | `armory:sell:${number}` | `armory:confirm_sell:${number}` | 'armory:cancel_sell'
  | `armory:save:${number}` | `armory:load:${number}`
  | 'open_armory' | 'quick_dock' | 'cycle_dock'
  | 'armory:expand' | 'armory:fill' | `armory:fill:${CoreColor}` | 'armory:confirm_vanguard' | 'armory:exit_preview' | 'armory:vanguard' | 'armory:purple' | 'armory:upgrade' | 'armory:reinforce'
  | `armory:template:${ArmoryTemplate}` | `armory:slot:${number}` | `armory:swap:${number}:${number}` | `armory:assign:${number}:${CoreColor}` | `armory:sector:${StartSector}` | `armory:color:${CoreColor}`
  | 'open_themes'
  | 'open_upgrades'
  | 'open_recipes'
  | 'open_settings'
  | 'open_privacy'
  | 'open_bounties'
  | `bounty:base:${number}`
  | 'bounty:claim_all_ad'
  | 'open_honors'
  | 'honors_tab_board'
  | 'honors_tab_ach'
  | 'honors_board_score'
  | 'honors_board_sector'
  | 'open_native_board'
  | 'open_native_ach'
  | 'cloud_sync_now'
  | 'close_modal'
  | 'cycle_zoom' | 'toggle_auto_zoom'
  | 'request_extract' | 'confirm_extract_now'
  | 'pause'
  | 'resume'
  | 'revive_ad'
  | 'double_coins_ad'
  | 'restart'
  | 'request_restart'
  | 'confirm_restart_now'
  | 'home'
  | 'boost'
  | 'toggle_control'
  | 'toggle_mute'
  | 'skip_tutorial'
  | 'replay_tutorial'
  | 'bgm_down'
  | 'bgm_up'
  | 'sfx_down'
  | 'sfx_up'
  | 'toggle_vibration'
  | 'export_save_code'
  | 'import_save_code'
  | 'upgrade_tab:core'
  | 'upgrade_tab:tech'
  | `select_theme:${ThemeId}`
  | `coin_unlock_theme:${ThemeId}`
  | `buy_upgrade:${UpgradeKey}`
  | `buy_tech:${TechKey}`;

export interface HitRect { id: UiActionId; x: number; y: number; w: number; h: number; }
export interface ArmoryDragState {
  kind: 'slot' | 'pending';
  sourceSlot?: number;
  color: CoreColor;
  tier: CoreTier;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  hoverGap: number | null;
  overRecycle: boolean;
}

export type ArmorySfxEvent = 'pickup' | 'hover_insert' | 'hover_mix' | 'hover_upgrade' | 'hover_chain' | 'hover_sell';

const INK = '#121b2d';

export class CanvasUiRenderer {
  private displayedScore = 0;
  private displayTime = 0;
  private wasBoosting = false;
  private wasBoostCooling = false;
  private boostTriggerAt = -10;
  private boostReadyAt = -10;
  sale: { idx: number; slot: { color: CoreColor; tier: CoreTier }; refund: number; triggersMerge: boolean } | null = null;
  armorySlot = 0;
  armoryPage = 0;
  armoryPresetsOpen = false;
  armoryPreviewSkin: ThemeId | null = null;
  armoryDrag: ArmoryDragState | null = null;
  adsAvailable = true;
  honorsState: HonorsViewState | null = null;
  onArmorySfx?: (event: ArmorySfxEvent) => void;
  private armoryEngineRef: GameEngine | null = null;
  private readonly armoryHangar = new ArmoryHangarRenderer();
  conflicts: number[] = [];
  titlePrepMode = false;
  private upgradeTab: UpgradeTab = 'core';
  safeArea: SafeAreaInsets = { top: 0, bottom: 0, left: 0, right: 0 };
  hitRects: HitRect[] = [];
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  setUpgradeTab(tab: UpgradeTab): void {
    this.upgradeTab = tab;
  }

  setSafeArea(insets: Partial<SafeAreaInsets>): void {
    this.safeArea = {
      top: Math.max(0, insets.top ?? 0),
      bottom: Math.max(0, insets.bottom ?? 0),
      left: Math.max(0, insets.left ?? 0),
      right: Math.max(0, insets.right ?? 0),
    };
  }

  /** Crisp commercial arcade boot/loading overlay before title screen enters (zero sprite pop-in!) */
  renderLoading(w: number, h: number, ratio: number, statusText = '正在部署星核作战资源...'): void {
    this.hitRects = [];
    const ctx = this.ctx;
    const canvas = ctx.canvas;
    const clamped = Math.max(0, Math.min(1, ratio));
    ctx.save();
    if (canvas && w > 0 && h > 0) {
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    }
    ctx.textBaseline = 'alphabetic';

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0b1324');
    bg.addColorStop(0.55, '#13213d');
    bg.addColorStop(1, '#080e1c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const emblem = spriteRegistry.get('hd_hero_emblem');
    const cy = h * 0.44;
    if (emblem) {
      const sz = Math.min(148, w * 0.28);
      const ew = sz * (emblem.width / Math.max(1, emblem.height));
      ctx.drawImage(emblem, (w - ew) / 2, cy - sz - 36, ew, sz);
    }

    ctx.textAlign = 'center';
    ctx.font = `italic 900 ${w < 540 ? 38 : 48}px system-ui, sans-serif`;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.strokeText('泰坦巨蟒', w / 2, cy);
    ctx.fillStyle = '#facc15';
    ctx.fillText('泰坦巨蟒', w / 2, cy);

    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('逐梦星空工作室 · DreamStar Studio', w / 2, cy + 30);

    const barW = Math.min(360, w - 72);
    const barH = 16;
    const bx = (w - barW) / 2;
    const by = cy + 62;
    ctx.fillStyle = '#0f172a';
    this.fillRounded(bx, by, barW, barH, 8);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    this.strokeRounded(bx, by, barW, barH, 8);
    if (clamped > 0.01) {
      const fg = ctx.createLinearGradient(bx, by, bx + barW, by);
      fg.addColorStop(0, '#38bdf8');
      fg.addColorStop(1, '#facc15');
      ctx.fillStyle = fg;
      this.fillRounded(bx + 2, by + 2, (barW - 4) * clamped, barH - 4, 6);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(`${statusText} ${Math.round(clamped * 100)}%`, w / 2, by + 40);

    // Mandatory domestic compliance notice
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。', w / 2, h - 38 - this.safeArea.bottom, w - 32);
    ctx.fillText('适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。', w / 2, h - 20 - this.safeArea.bottom, w - 32);
    ctx.restore();
  }

  render(engine: GameEngine, save: GameSaveV2, modal: UiModal, toastText = '', isMuted = false, transition: TransitionFrame | null = null): void {
    this.hitRects = [];
    const w = engine.viewWidth;
    const h = engine.viewHeight;
    const canvas = this.ctx.canvas;
    this.ctx.save();
    if (canvas && w > 0 && h > 0) {
      this.ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    }
    this.ctx.textBaseline = 'alphabetic';

    if (engine.phase === 'title') {
      this.displayedScore = 0;
      this.displayTime = 0;
      this.drawTitle(engine, save, w, h);
    } else {
      this.drawTopHud(engine, w, h, isMuted);
      if (engine.phase === 'playing' || transition?.kind === 'ready') {
        this.drawBottomControls(engine, w, h);
        this.drawTouchJoystick(engine);
        // Decouple Boss Entrance & Orbital Alert so an active/fading beam NEVER swallows Boss intro UI!
        if (engine.bossEntrance) {
          const hasOrbitalPill = engine.combat.orbitalStrikes.some((s) => s.phase !== 'firing');
          this.drawBossEntranceOverlay(engine.bossEntrance, w, h, hasOrbitalPill);
        }
        if (engine.combat.orbitalStrikes.length > 0) {
          this.drawOrbitalStrategicAlert(engine.combat.orbitalStrikes, w, h, engine.elapsedSec, Boolean(engine.bossEntrance));
        }
        // High-priority Damage Crisis Broadcast: shows IMMEDIATELY after orbital hits or rapid segment loss!
        if (engine.crisisBanner && !engine.bossEntrance) {
          this.drawDamageCrisisBanner(engine, w, h);
        }
        if (!engine.bossEntrance && engine.combat.orbitalStrikes.length === 0) {
          if (engine.drag?.active && !engine.drag.preview) {
            this.drawDragRecipeRibbon(engine, w, h);
          } else if (!engine.drag?.active && engine.tutorialStep < 3 && !engine.crisisBanner) {
            this.drawTutorialGuide(engine, w, h);
          } else if (!engine.drag?.active && !engine.crisisBanner) {
            this.drawCombatBanner(engine, w, h);
          }
        }
      }
    }
    if (modal !== 'none' || engine.phase === 'paused' || engine.phase === 'gameover') this.hitRects = [];
    if (transition?.kind !== 'ready' && modal === 'none' && (engine.phase === 'paused' || engine.phase === 'gameover')) this.drawStatusModal(engine, save, w, h);
    if (modal !== 'armory' || (this.sale && engine.armory.state.slots[this.sale.idx] !== this.sale.slot)) this.sale = null;
    if (modal === 'armory') {
      this.drawArmory(engine, save, w, h);
      if (this.sale) {
        this.hitRects = [];
        this.drawArmorySellConfirmModal(engine, w, h);
      }
    }
    if (modal === 'confirm_vanguard_new_run') {
      this.hitRects = [];
      this.drawOffer(engine, save, w, h);
    }
    if (modal === 'themes') this.drawThemeModal(engine, save, w, h);
    if (modal === 'difficulty') this.drawDifficultyModal(engine, w, h);
    if (modal === 'confirm_high_diff') this.drawHighDiffConfirmModal(engine, w, h);
    if (modal === 'confirm_restart' || modal === 'confirm_extract') this.drawRunConfirmModal(engine, w, h, modal === 'confirm_extract');
    if (modal === 'confirm_overwrite_run') this.drawConfirmOverwriteRunModal(save, w, h);
    if (modal === 'upgrades') this.drawUpgradeModal(engine, save, w, h);
    if (modal === 'recipes') this.drawRecipeModal(w, h, engine.activeSerpent);
    if (modal === 'settings') this.drawSettingsModal(save, w, h);
    if (modal === 'privacy') this.drawPrivacyModal(w, h);
    if (modal === 'bounties') this.drawBounties(save, w, h);
    if (modal === 'honors') this.drawHonorsModal(save, w, h);
    if (toastText) {
      const hasStrategicBanner = Boolean(engine.bossEntrance) || engine.combat.orbitalStrikes.some((s) => s.phase !== 'firing' && s.elapsed >= 0);
      this.drawToast(toastText, w, h, modal, engine.phase, hasStrategicBanner);
    }
    if (transition) {
      this.hitRects = [];
      this.drawTransition(transition, w, h);
    }
    this.ctx.restore();
  }

  private drawTransition({ kind, ms }: TransitionFrame, w: number, h: number): void {
    const ctx = this.ctx;
    const ready = kind === 'ready';
    const p = Math.min(1, ms / 500);
    const alpha = ready ? Math.min(1, (1 - p) * 5) : Math.min(1, ms / 130, (400 - ms) / 150);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ready ? 'rgba(3,16,31,0.30)' : '#061325';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    if (ready) {
      const r = 96 - 23 * p;
      ctx.fillStyle = 'rgba(5,23,40,0.77)';
      ctx.beginPath();
      ctx.arc(0, 0, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        const a = i * Math.PI - Math.PI / 2;
        ctx.strokeStyle = i ? '#ffd466' : '#62f8ff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, r, a, a + Math.PI * (0.08 + 0.91 * p));
        ctx.stroke();
      }
    } else {
      const y = (ms < 180 ? alpha - 1 : 1 - alpha) * (h / 2 + 60);
      const beam = ctx.createLinearGradient(0, y - 78, 0, y + 34);
      beam.addColorStop(0, 'rgba(18,184,243,0)');
      beam.addColorStop(0.69, 'rgba(18,184,243,0.34)');
      beam.addColorStop(1, 'rgba(18,184,243,0)');
      ctx.fillStyle = beam;
      ctx.fillRect(-w / 2, y - 78, w, 112);
      ctx.fillStyle = '#79f8ff';
      ctx.fillRect(-w / 2, y, w, 3);
      ctx.fillStyle = '#061325';
      this.fillRounded(-132, -38, 264, 76, 12);
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#52edff';
        ctx.fillRect(112 * side - 2, -14, 4, 28);
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 ' + (ready ? 25 : 40) + 'px system-ui, sans-serif';
    ctx.fillStyle = '#ffe08b';
    ctx.fillText(ready ? '战术就绪' : '战术部署', 0, 0);
    ctx.restore();
  }

  renderBossEntrance(engine: GameEngine): void {
    if (!engine.bossEntrance) return;
    const w = engine.viewWidth;
    const h = engine.viewHeight;
    if (w <= 0 || h <= 0) return;
    const canvas = this.ctx.canvas;
    this.ctx.save();
    if (canvas) this.ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    this.ctx.textBaseline = 'alphabetic';
    this.drawBossEntranceOverlay(engine.bossEntrance, w, h);
    this.ctx.restore();
  }

  hitTest(x: number, y: number): UiActionId | null {
    for (let i = this.hitRects.length - 1; i >= 0; i -= 1) {
      const r = this.hitRects[i];
      if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id;
    }
    return null;
  }

  // Kept for older hosts. No invisible tray targets on the battlefield.
  getTraySlotAt(_x: number, _y: number, _engine?: GameEngine): number | null { return null; }

  get isArmoryPointerActive(): boolean {
    return Boolean(this.armoryDrag || this.armoryHangar.panning);
  }

  scrollArmoryBy(delta: number): void {
    this.armoryHangar.scrollBy(delta);
  }

  triggerArmoryRitual(
    kind: ArmoryRitualEffect['kind'],
    slotIdx: number,
    color: CoreColor,
    tier: CoreTier,
    opts?: { x?: number; y?: number; refund?: number },
  ): void {
    this.armoryHangar.triggerRitual(kind, slotIdx, color, tier, opts);
  }

  triggerArmoryPulse(slotIdx: number): void {
    this.armoryHangar.triggerRitual('insert', slotIdx, 'blue', 1);
  }

  /** Finds the nearest unlocked Armory snake slot under (x, y). */
  armorySlotAt(x: number, y: number, radiusMult = 1.25): number | null {
    return this.armoryHangar.slotAt(x, y, radiusMult);
  }

  /** Begins a 1:1 live-combat drag of the floating pending core, an existing segment, or space-pan. */
  beginArmoryDrag(engine: GameEngine, x: number, y: number): boolean {
    if (this.sale) return false;
    this.armoryEngineRef = engine;
    const hit = this.hitTest(x, y);
    if (this.armoryPreviewSkin && !engine.isSerpentUnlocked(this.armoryPreviewSkin)) return false;
    const a = engine.armory.state;
    if (hit === 'armory:pending' && a.pendingCore) {
      this.armoryDrag = {
        kind: 'pending',
        color: a.pendingCore.color,
        tier: a.pendingCore.tier,
        startX: x,
        startY: y,
        x,
        y,
        moved: false,
        hoverGap: null,
        overRecycle: false,
      };
      this.onArmorySfx?.('pickup');
      return true;
    }
    if (hit && hit.startsWith('armory:slot:')) {
      const idx = Number(hit.slice('armory:slot:'.length));
      const slot = a.slots[idx];
      if (!slot) return false;
      this.armoryDrag = {
        kind: 'slot',
        sourceSlot: idx,
        color: slot.color,
        tier: slot.tier,
        startX: x,
        startY: y,
        x,
        y,
        moved: false,
        hoverGap: null,
        overRecycle: false,
      };
      this.onArmorySfx?.('pickup');
      return true;
    }
    if (!hit && this.armoryHangar.beginPan(x, y)) {
      return true;
    }
    return false;
  }

  moveArmoryDrag(x: number, y: number): void {
    if (this.armoryHangar.panning) {
      this.armoryHangar.movePan(x);
      return;
    }
    const d = this.armoryDrag;
    if (!d) return;
    d.x = x;
    d.y = y;
    if (!d.moved && Math.hypot(x - d.startX, y - d.startY) > 10) {
      d.moved = true;
    }
    if (!d.moved) return;

    const prevRecycle = d.overRecycle;
    const prevGap = d.hoverGap;
    d.overRecycle = d.kind === 'slot' && this.armoryHangar.isInRecycleZone(x, y);
    if (d.overRecycle) {
      d.hoverGap = null;
      if (!prevRecycle) this.onArmorySfx?.('hover_sell');
      return;
    }
    // Dragging a floating pending core back onto its origin ring or bottom cards cancels docking cleanly
    if (d.kind === 'pending' && this.armoryHangar.isInPendingCancelZone(x, y)) {
      d.hoverGap = null;
      return;
    }

    // Full-stage magnetic tether (1:1 live combat feel: never drops tether while aiming anywhere in the hangar!)
    const nextGap = this.armoryHangar.gapAt(x, y, Infinity);
    d.hoverGap = nextGap;
    if (nextGap !== null && nextGap !== prevGap) {
      const eng = this.armoryEngineRef;
      if (eng) {
        const prev = eng.armory.previewGap(
          { color: d.color, tier: d.tier },
          nextGap,
          d.kind === 'slot' ? d.sourceSlot : undefined,
        );
        if (prev.steps.length > 1) this.onArmorySfx?.('hover_chain');
        else if (prev.steps[0]?.count === 3) this.onArmorySfx?.('hover_upgrade');
        else if (prev.steps.length === 1) this.onArmorySfx?.('hover_mix');
        else this.onArmorySfx?.('hover_insert');
      } else {
        this.onArmorySfx?.('hover_insert');
      }
    }
  }

  endArmoryDrag(): UiActionId | null {
    if (this.armoryHangar.panning) {
      this.armoryHangar.endPan();
      return null;
    }
    const d = this.armoryDrag;
    this.armoryDrag = null;
    if (!d) return null;
    if (!d.moved) {
      return d.kind === 'slot' ? `armory:slot:${d.sourceSlot!}` : 'armory:pending';
    }
    if (d.kind === 'slot' && d.overRecycle && d.sourceSlot !== undefined) {
      return `armory:sell:${d.sourceSlot}`;
    }
    if (d.kind === 'pending') {
      if (this.armoryHangar.isInPendingCancelZone(d.x, d.y)) return null;
      const gap = d.hoverGap ?? this.armoryHangar.gapAt(d.x, d.y, Infinity);
      if (gap !== null) return `armory:insert_pending:${gap}`;
      return null;
    }
    if (d.sourceSlot !== undefined) {
      const gap = d.hoverGap ?? this.armoryHangar.gapAt(d.x, d.y, Infinity);
      if (gap !== null) return `armory:move:${d.sourceSlot}:${gap}`;
      return `armory:slot:${d.sourceSlot}`;
    }
    return null;
  }

  cancelArmoryDrag(): void {
    this.armoryDrag = null;
    this.armoryHangar.endPan();
  }

  /** Modern flat micro-skeuomorphic button (clean satin fill, crisp 1.5px top rim, zero 2005 half-white plastic wash) */
  private addButton(id: UiActionId, x: number, y: number, w: number, h: number, label: string, fillTop: string, fillBottom: string, textColor = '#fff', fontSize = 14): void {
    const ctx = this.ctx;
    ctx.save();
    // Subtle grounded shadow
    ctx.fillStyle = 'rgba(5, 10, 22, 0.48)';
    this.fillRounded(x, y + 4, w, h, 10);

    // Clean satin gradient body
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, fillTop);
    g.addColorStop(1, fillBottom);
    ctx.fillStyle = g;
    this.fillRounded(x, y, w, h, 10);

    // Subtle bottom physical lip + crisp 1.5px top rim highlight (NOT a 44% milky rectangle!)
    ctx.save();
    this.traceRoundedPath(x, y, w, h, 10);
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(x, y, w, 2);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.24)';
    ctx.fillRect(x, y + h - 3.5, w, 3.5);
    ctx.restore();

    // Clean dark outline
    ctx.strokeStyle = 'rgba(11, 18, 34, 0.85)';
    ctx.lineWidth = 2;
    this.strokeRounded(x, y, w, h, 10);

    ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    if (textColor === '#ffffff' || textColor === '#fff') {
      ctx.strokeStyle = 'rgba(11, 18, 34, 0.72)';
      ctx.lineWidth = 3;
      ctx.strokeText(label, x + w / 2, y + h / 2 + fontSize * 0.36, w - 14);
    }
    ctx.fillStyle = textColor;
    ctx.fillText(label, x + w / 2, y + h / 2 + fontSize * 0.36, w - 14);
    ctx.restore();
    this.hitRects.push({ id, x, y, w, h });
  }

  fillRounded(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
    ctx.fill();
  }

  strokeRounded(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
    ctx.stroke();
  }

  formatCompactNum(n: number): string {
    if (n >= 100_000_000) return (n / 100_000_000).toFixed(2).replace(/\.?0+$/, '') + '亿';
    if (n >= 10_000) return (n / 10_000).toFixed(1).replace(/\.0$/, '') + '万';
    return n.toLocaleString('en-US');
  }

  private traceRoundedPath(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  /** Modern 2025-2026 mainstream tactile CTA button (Brawl Stars / Archero 2 style: clean satin fill, crisp 1.5px top rim, clean physical lip, ZERO milky half-gloss) */
  private titleScale(w: number, h: number): number {
    const available = h - this.safeArea.top - this.safeArea.bottom;
    return h > w ? Math.min(1.72, w / 390, available / 700) : Math.min(1.36, available / 675, w / 950);
  }

  private stageTap: { id: number; x: number; y: number; onSnake: boolean } | null = null;
  private stageTop = 0;
  private stageBottom = 0;

  titleStage(engine: GameEngine, save: GameSaveV2) {
    if (engine.phase !== 'title') return;
    const { viewWidth: w, viewHeight: h, serpent } = engine;
    const s = this.titleScale(w, h);
    const resume = save.activeRun && !this.titlePrepMode;
    this.stageTop = this.safeArea.top + 151 * s;
    this.stageBottom = h - this.safeArea.bottom - (resume ? 256 : 291 +
      (save.activeRun ? 38 : 0) + (engine.armory.selectedStartDistrict >= 7 ? 35 : 0)) * s;
    const tail = serpent.getTailNodes()[2];
    const span = serpent.headX - tail.x + 106;
    const scale = Math.min(2.45, (w - this.safeArea.left - this.safeArea.right - 80 * s) / span,
      Math.max(0.45, (this.stageBottom - this.stageTop) / 240));
    const cx = (serpent.headX + tail.x) / 2 + 18;
    const cy = (this.stageTop + this.stageBottom) / 2;
    return { scale, x: engine.cameraX + 22 * s - cx * scale,
      y: engine.cameraY + cy - h / 2 - WORLD_HEIGHT / 2 * scale };
  }

  beginStage(engine: GameEngine, save: GameSaveV2, id: number, x: number, y: number, px: number, py: number): boolean {
    const stage = this.titleStage(engine, save);
    if (!stage || this.stageTap || y < this.stageTop || y > this.stageBottom || this.hitTest(x, y)) return false;
    const world = engine.screenToWorld(x, y);
    const sx = (world.x - stage.x) / stage.scale, sy = (world.y - stage.y) / stage.scale;
    const sp = engine.serpent;
    const onSnake = Math.hypot(sx - sp.headX, sy - sp.headY) <= sp.headRadius * 2.2
      || [...sp.segments, ...sp.getTailNodes()].some(n => Math.hypot(sx - n.x, sy - n.y) <= n.radius * 2.2);
    this.stageTap = { id, x: px, y: py, onSnake };
    return true;
  }

  endStage(id?: number, x?: number, y?: number): UiActionId | null {
    const tap = this.stageTap;
    if (!tap || (id != null && tap.id !== id)) return null;
    this.stageTap = null;
    if (x == null || y == null) return null;
    const dx = x - tap.x, dy = y - tap.y;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'armory:serpent_step:1' : 'armory:serpent_step:-1';
    return tap.onSnake && Math.hypot(dx, dy) < 16 ? 'open_armory' : null;
  }

  drawConsoleKey(id: UiActionId | null, title: string, sub: string, tone: 'gold' | 'purple' | 'steel' | 'red' | 'armed',
    x: number, y: number, w: number, h: number, s: number, time: number, large = false): void {
    const ctx = this.ctx;
    const colors = {
      gold: ['#ffdf70', '#f39816', '#91410c', '#fff5be'],
      purple: ['#9562ec', '#5231ad', '#30166b', '#c2fff6'],
      steel: ['#44668d', '#203551', '#101a33', '#98c5ef'],
      red: ['#89394a', '#4c1e32', '#290f21', '#ed9198'],
      armed: [Math.sin(time * 10) > 0 ? '#ff455a' : '#e52e42', '#b30726', '#700e27', '#ffe1cb'],
    }[tone];
    const depth = 5 * s;
    ctx.save();
    if (!id) ctx.globalAlpha = 0.58;
    this.drawModernButton(x, y, w, h - depth, Math.min(13 * s, w / 6), depth,
      colors[0], colors[1], colors[2], colors[3], tone === 'gold' ? (time * 0.36) % 2 : -1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tone === 'gold' ? '#3e2308' : '#fff';
    ctx.font = `900 ${Math.round((large ? 16 : 13) * s)}px system-ui, sans-serif`;
    ctx.fillText(title, x + w / 2, y + (h - depth) * (sub ? 0.35 : 0.5), w - 10 * s);
    if (sub) {
      ctx.fillStyle = tone === 'gold' ? '#593107' : tone === 'purple' ? '#a7fff4' : '#e3ecff';
      ctx.font = `800 ${Math.round((large ? 13 : 11.5) * s)}px system-ui, sans-serif`;
      ctx.fillText(sub, x + w / 2, y + (h - depth) * 0.71, w - 10 * s);
    }
    ctx.restore();
    if (id) this.hitRects.push({ id, x, y, w, h });
  }

  drawUnlock(engine: GameEngine, skin: ThemeId | null, x: number, y: number, w: number, h: number, s: number): void {
    const id = skin ?? engine.displayTheme;
    const profile = skin ? SERPENTS[id] : THEME_PROFILES[id];
    if (skin && this.adsAvailable) {
      this.drawConsoleKey(`armory:ad_unlock_skin:${id}`, '▶ 看广告免费解锁', '观看 1 次广告永久可用',
        'purple', x, y, w, h, s, engine.elapsedSec, true);
      return;
    }
    this.drawConsoleKey(skin ? `armory:coin_unlock_skin:${id}` : `coin_unlock_theme:${id}`,
      `${profile.unlockCoins.toLocaleString('en-US')} 金币`, skin ? '立即解锁泰坦' : '立即解锁战场',
      'gold', x, y, w, h, s, engine.elapsedSec, true);
  }

  private drawOffer(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const ctx = this.ctx, s = this.titleScale(w, h);
    const mw = Math.min(w - 32 * s, 382 * s), mh = 200 * s;
    const x = (w - mw) / 2, y = (h - mh) / 2;
    const left = x + 14 * s, bw = mw - 28 * s, half = (bw - 10 * s) / 2;
    ctx.save();
    this.drawMattePill(x, y, mw, mh, 18 * s, '#101e35', '#5a91bd');
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffdd89';
    ctx.font = `900 ${18 * s}px system-ui, sans-serif`;
    ctx.fillText('先锋增援仅对新开一局生效', w / 2, y + 38 * s);
    ctx.fillStyle = '#d5e9ff';
    ctx.font = `700 ${13 * s}px system-ui, sans-serif`;
    ctx.fillText(`不会作用于当前保留的第 ${save.activeRun?.district} 区战局`, w / 2, y + 70 * s, bw);
    const by = y + 94 * s, t = engine.elapsedSec;
    this.drawConsoleKey('armory:confirm_vanguard', '确认看广告领取', '', 'purple', left, by, half, 58 * s, s, t, true);
    this.drawConsoleKey('close_modal', '取消', '', 'steel', left + bw - half, by, half, 58 * s, s, t, true);
    ctx.restore();
  }

  private drawArmorySellConfirmModal(engine: GameEngine, w: number, h: number): void {
    const pending = this.sale;
    if (!pending) return;
    this.drawBackdrop(w, h);
    const ctx = this.ctx;
    const s = this.titleScale(w, h);
    const mw = Math.min(w - 32 * s, 376 * s);
    const mh = 248 * s;
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const pad = 16 * s;
    const innerW = mw - pad * 2;
    const half = (innerW - 12 * s) / 2;
    const skin = this.armoryPreviewSkin ?? engine.activeSerpent;
    const weaponName = getSerpentWeaponName(skin, pending.slot.color);
    const pal = CORE_PALETTE[pending.slot.color];

    ctx.save();
    this.drawMattePill(x, y, mw, mh, 18 * s, '#101d34', '#f87171');

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fecaca';
    ctx.font = `900 ${19 * s}px system-ui, sans-serif`;
    ctx.fillText('确认卖出星核？', w / 2, y + 36 * s);

    // Core detail card
    const cardX = x + pad;
    const cardY = y + 54 * s;
    const cardH = 88 * s;
    this.drawMattePill(cardX, cardY, innerW, cardH, 12 * s, 'rgba(19, 34, 58, 0.94)', pal.main);

    // Core icon preview on left (uses exact active-serpent HD pod + turret renderer)
    const iconCx = cardX + 42 * s;
    const iconCy = cardY + cardH * 0.5;
    const iconR = 24 * s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(iconCx, iconCy, iconR + 3 * s, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 16, 30, 0.85)';
    ctx.fill();
    ctx.lineWidth = 2.5 * s;
    ctx.strokeStyle = pending.slot.tier >= 2 ? '#facc15' : pal.main;
    ctx.stroke();
    this.drawCoreUnit(iconCx, iconCy, iconR * 2.05, pending.slot.color, 1, skin);
    ctx.restore();

    const textX = cardX + 82 * s;
    const textW = innerW - 94 * s;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${15 * s}px system-ui, sans-serif`;
    ctx.fillText(`第 ${pending.idx + 1} 节 · ${weaponName} ★${pending.slot.tier}`, textX, cardY + 32 * s, textW);

    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${14 * s}px system-ui, sans-serif`;
    ctx.fillText(`回收返还 +${pending.refund} 金币`, textX, cardY + 56 * s, textW);

    ctx.fillStyle = pending.triggersMerge ? '#67e8f9' : '#94a3b8';
    ctx.font = `700 ${11.5 * s}px system-ui, sans-serif`;
    ctx.fillText(
      pending.triggersMerge ? '✦ 卖出后将触发相邻星核连锁合成' : '卖出后将从编队中移除，不可撤销',
      textX,
      cardY + 76 * s,
      textW,
    );

    const by = y + mh - 74 * s;
    const t = engine.elapsedSec;
    this.drawConsoleKey('armory:cancel_sell', '取消', '保留该节', 'steel', cardX, by, half, 58 * s, s, t);
    this.drawConsoleKey(`armory:confirm_sell:${pending.idx}`, '确认卖出', `+${pending.refund} 金币`, 'red', cardX + innerW - half, by, half, 58 * s, s, t, true);
    ctx.restore();
  }

  private drawModernButton(
    x: number, y: number, w: number, h: number, r: number, depth: number,
    topCol: string, botCol: string, lipCol: string, topRimCol: string,
    sheenPhase = -1,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    // 1. Clean grounded drop shadow
    ctx.fillStyle = 'rgba(4, 8, 18, 0.52)';
    this.traceRoundedPath(x, y + depth + 4, w, h, r);
    ctx.fill();

    // 2. Solid tactile bottom lip (clean physical push depth)
    if (depth > 0) {
      ctx.fillStyle = lipCol;
      this.traceRoundedPath(x, y + depth, w, h, r);
      ctx.fill();
      ctx.strokeStyle = '#0b1220';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 3. Clean satin gradient top face
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, topCol);
    g.addColorStop(1, botCol);
    ctx.fillStyle = g;
    this.traceRoundedPath(x, y, w, h, r);
    ctx.fill();

    // 4. Razor-sharp 1.5px top inner rim highlight + optional subtle diagonal light sweep
    ctx.save();
    this.traceRoundedPath(x, y, w, h, r);
    ctx.clip();
    ctx.strokeStyle = topRimCol;
    ctx.lineWidth = 2.5;
    this.traceRoundedPath(x + 1, y + 1.5, w - 2, h, Math.max(4, r - 1));
    ctx.stroke();

    if (sheenPhase >= 0 && sheenPhase < 0.72) {
      const sx = x - 64 + (w + 128) * (sheenPhase / 0.72);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.moveTo(sx, y); ctx.lineTo(sx + 34, y);
      ctx.lineTo(sx + 6, y + h); ctx.lineTo(sx - 28, y + h);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // 5. Crisp dark border
    ctx.strokeStyle = '#0b1220';
    ctx.lineWidth = 2;
    this.traceRoundedPath(x, y, w, h, r);
    ctx.stroke();
    ctx.restore();
  }

  /** Clean matte dark-slate glass card/pill (Survivor.io / Archero 2 surface language) */
  drawMattePill(
    x: number, y: number, w: number, h: number, r: number,
    bg = 'rgba(13, 22, 38, 0.90)', border = 'rgba(148, 163, 184, 0.26)',
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(3, 7, 16, 0.42)';
    this.traceRoundedPath(x, y + 3, w, h, r);
    ctx.fill();

    ctx.fillStyle = bg;
    this.traceRoundedPath(x, y, w, h, r);
    ctx.fill();

    ctx.strokeStyle = border;
    ctx.lineWidth = 1.5;
    this.traceRoundedPath(x, y, w, h, r);
    ctx.stroke();
    ctx.restore();
  }

  /** Minimal vector gear icon for clean top-right Settings button */
  private drawGearIcon(cx: number, cy: number, r: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    const teeth = 8;
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i += 1) {
      const a = (i * Math.PI) / teeth;
      const rad = i % 2 === 0 ? r : r * 0.74;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f192d';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawDockIcon(kind: 'themes' | 'armory' | 'upgrades' | 'recipes', cx: number, cy: number, r: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.21);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (kind === 'themes') {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.96, r * 0.30, -0.35, 0, Math.PI * 2); ctx.stroke();
    } else if (kind === 'armory') {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = Math.cos(a) * r * 0.86;
        const py = Math.sin(a) * r * 0.86;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'upgrades') {
      ctx.beginPath();
      ctx.moveTo(r * 0.16, -r * 0.90);
      ctx.lineTo(-r * 0.60, r * 0.08);
      ctx.lineTo(-r * 0.04, r * 0.08);
      ctx.lineTo(-r * 0.20, r * 0.90);
      ctx.lineTo(r * 0.62, -r * 0.12);
      ctx.lineTo(r * 0.06, -r * 0.12);
      ctx.closePath();
      ctx.fill();
    } else {
      const pts: Array<[number, number]> = [[0, -r * 0.64], [-r * 0.64, r * 0.50], [r * 0.64, r * 0.50]];
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.closePath(); ctx.stroke();
      for (const [px, py] of pts) {
        ctx.beginPath(); ctx.arc(px, py, r * 0.24, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawTitle(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    const ctx = this.ctx;
    const portrait = h > w;
    const topSafe = this.safeArea.top;
    const botSafe = this.safeArea.bottom;
    const leftSafe = this.safeArea.left;
    const rightSafe = this.safeArea.right;
    const nowSec = engine.elapsedSec;
    const s = this.titleScale(w, h);
    this.titleStage(engine, save);

    // ==================== 0. ATMOSPHERIC STAGE FRAMING ====================
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(6, 11, 24, 0.88)');
    grad.addColorStop(0.22, 'rgba(7, 13, 26, 0.36)');
    grad.addColorStop(0.40, 'rgba(7, 13, 26, 0.16)');
    grad.addColorStop(0.58, 'rgba(7, 13, 26, 0.44)');
    grad.addColorStop(0.80, 'rgba(6, 11, 22, 0.88)');
    grad.addColorStop(1, 'rgba(5, 9, 19, 0.96)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // ==================== 1. SLEEK MODERN TOP RESOURCE BAR ====================
    const barY = Math.max(10 * s, topSafe + 8 * s);
    const pillH = Math.round(34 * s);
    const ageX = Math.round(12 * s) + leftSafe;
    ctx.save();
    const setSize = pillH;
    const setX = w - setSize - Math.max(Math.round(12 * s), rightSafe);
    const coinText = this.formatCompactNum(save.coins);
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    const coinW = Math.min(100 * s, Math.max(74 * s, ctx.measureText(coinText).width + 34 * s));
    const coinX = setX - coinW - 7 * s;
    const recX = ageX;
    // Clean Record capsule (clickable -> opens cross-platform Honors / Leaderboard & Achievements!)
    const recText = `最高战绩  第${save.bestDistrict}区 · ${this.formatCompactNum(save.bestScore)}分`;
    ctx.font = `800 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    const recW = Math.min(coinX - recX - 8 * s, 230 * s, ctx.measureText(recText).width + Math.round(30 * s));
    this.drawMattePill(recX, barY, recW, pillH, pillH / 2, 'rgba(13, 22, 38, 0.88)', 'rgba(148, 163, 184, 0.28)');
    this.hitRects.push({ id: 'open_honors', x: recX - 2 * s, y: barY - 4 * s, w: recW + 4 * s, h: pillH + 8 * s });
    const dSz = 4.2 * s;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(recX + 13 * s, barY + pillH / 2 - dSz);
    ctx.lineTo(recX + 13 * s + dSz, barY + pillH / 2);
    ctx.lineTo(recX + 13 * s, barY + pillH / 2 + dSz);
    ctx.lineTo(recX + 13 * s - dSz, barY + pillH / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText(recText, recX + 23 * s, barY + pillH * 0.65, recW - 30 * s);
    ctx.restore();

    // Top-right: Clean circular Settings Gear button + Gold Coin capsule + Honors Trophy button
    this.drawMattePill(setX, barY, setSize, pillH, Math.round(10 * s), 'rgba(15, 25, 45, 0.90)', 'rgba(148, 163, 184, 0.30)');
    this.drawGearIcon(setX + setSize / 2, barY + pillH / 2, 9.2 * s, '#cbd5e1');
    this.hitRects.push({ id: 'open_settings', x: setX - 4 * s, y: barY - 6 * s, w: setSize + 10 * s, h: pillH + 12 * s });

    ctx.save();
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    this.drawMattePill(coinX, barY, coinW, pillH, pillH / 2, 'rgba(30, 23, 10, 0.90)', 'rgba(250, 204, 21, 0.45)');
    const ccx = coinX + 15 * s;
    const ccy = barY + pillH / 2;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.arc(ccx, ccy, 7 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(ccx - 1.8 * s, ccy - 1.8 * s, 2.1 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(coinText, coinX + 26 * s, barY + pillH * 0.66, coinW - 32 * s);
    this.hitRects.push({ id: 'open_upgrades', x: coinX, y: barY - 4 * s, w: coinW, h: pillH + 8 * s });

    ctx.restore();

    // ==================== 2. CLEAN BALANCED HERO TITLE LOGO ====================
    const logoCenterY = barY + pillH + Math.round((portrait ? 54 : 50) * s);
    const floatY = Math.sin(nowSec * 1.8) * 2.5 * s;
    ctx.save();
    const halo = ctx.createRadialGradient(w / 2, logoCenterY, 10 * s, w / 2, logoCenterY, (portrait ? 165 : 215) * s);
    halo.addColorStop(0, 'rgba(251, 191, 36, 0.16)');
    halo.addColorStop(0.55, 'rgba(56, 189, 248, 0.06)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.ellipse(w / 2, logoCenterY, (portrait ? 165 : 215) * s, 56 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    const emblem = spriteRegistry.get('hd_hero_emblem');
    const titleFontPx = Math.round((portrait ? 44 : 54) * s);
    ctx.font = `italic 900 ${titleFontPx}px system-ui, sans-serif`;
    const titleW = ctx.measureText('泰坦巨蟒').width;
    const emblemSize = Math.round((portrait ? 64 : 76) * s);
    const emblemW = emblem ? emblemSize * (emblem.width / Math.max(1, emblem.height)) : 0;
    const gapEmblem = emblem ? Math.round(6 * s) : 0;
    const groupW = emblemW + gapEmblem + titleW;
    const startX = (w - groupW) / 2;
    const textCx = startX + emblemW + gapEmblem + titleW / 2;
    const textBaseY = logoCenterY + floatY + titleFontPx * 0.24;

    if (emblem) {
      ctx.drawImage(emblem, startX, logoCenterY + floatY - emblemSize * 0.56, emblemW, emblemSize);
    }

    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(5, 10, 22, 0.85)';
    ctx.lineWidth = 6.5 * s;
    ctx.strokeText('泰坦巨蟒', textCx, textBaseY + 3.8 * s);
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 5.5 * s;
    ctx.strokeText('泰坦巨蟒', textCx, textBaseY + 2.2 * s);

    const titleGrad = ctx.createLinearGradient(0, textBaseY - titleFontPx * 0.85, 0, textBaseY + 4 * s);
    titleGrad.addColorStop(0, '#fffbeb');
    titleGrad.addColorStop(0.45, '#fde047');
    titleGrad.addColorStop(1, '#f59e0b');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5 * s;
    ctx.strokeText('泰坦巨蟒', textCx, textBaseY);
    ctx.fillStyle = titleGrad;
    ctx.fillText('泰坦巨蟒', textCx, textBaseY);

    // Clean centered subtitle pill
    const subText = '星际核心争夺战';
    ctx.font = `800 ${Math.round((portrait ? 12.5 : 13.5) * s)}px system-ui, sans-serif`;
    const ribW = ctx.measureText(subText).width + Math.round(36 * s);
    const ribH = Math.round(22 * s);
    const ribX = (w - ribW) / 2;
    const ribY = textBaseY + Math.round(12 * s);
    this.drawMattePill(ribX, ribY, ribW, ribH, ribH / 2, 'rgba(11, 19, 34, 0.86)', 'rgba(250, 204, 21, 0.42)');
    ctx.fillStyle = '#fde68a';
    ctx.fillText(subText, w / 2, ribY + ribH * 0.70);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.arc(ribX + 10 * s, ribY + ribH / 2, 2.2 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ribX + ribW - 10 * s, ribY + ribH / 2, 2.2 * s, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    const badgeY = logoCenterY - 20 * s;
    const badgeW = 30 * s;
    this.drawMattePill(ageX, badgeY, badgeW, badgeW, 9 * s, '#102e20', '#41895d');
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#79eca4';
    ctx.font = `900 ${13 * s}px system-ui, sans-serif`;
    ctx.fillText('8+', ageX + badgeW / 2, badgeY + badgeW * 0.66);
    this.hitRects.push({ id: 'open_privacy', x: ageX - 4 * s, y: badgeY - 4 * s, w: badgeW + 8 * s, h: badgeW + 8 * s });

    const bounties = dailyBounties(save);
    const bx = leftSafe + 7 * s, bw = 52 * s, bh = 52 * s;
    for (const honor of [false, true]) {
      const by = this.stageTop + (honor ? 61 : 3) * s;
      const color = honor ? '#ffd375' : '#64ede1';
      const cx = bx + bw / 2;
      this.drawMattePill(bx, by, bw, bh, 12 * s, honor ? 'rgba(38,27,15,.88)' : 'rgba(7,33,44,.9)', color + 'bb');
      if (honor) this.drawTrophyIcon(cx, by + 17 * s, 10 * s, color);
      else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 * s;
        for (const r of [4, 9]) {
          ctx.beginPath(); ctx.arc(cx, by + 17 * s, r * s, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(cx, by + 17 * s); ctx.lineTo(cx + 10 * s, by + 7 * s); ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.font = `900 ${10.8 * s}px system-ui, sans-serif`;
      ctx.fillText(honor ? '荣誉殿堂' : '每日悬赏', cx, by + 43 * s, bw - 5 * s);
      this.hitRects.push({ id: honor ? 'open_honors' : 'open_bounties', x: bx, y: by, w: bw, h: bh });
      if (!honor && BOUNTIES.some((_, i) => canClaim(bounties, i))) {
        ctx.fillStyle = '#ff3548';
        ctx.strokeStyle = '#ffda83';
        ctx.beginPath(); ctx.arc(bx + bw - 3 * s, by + 3 * s, 5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();

    // ==================== 3. BOTTOM DECK GEOMETRY ====================
    const footerH = Math.round(18 * s);
    const dockH = Math.round((portrait ? 72 : 70) * s);
    const dockW = portrait ? w : Math.min(620 * s, w - 32);
    const dockX = (w - dockW) / 2;
    const dockY = h - botSafe - footerH - dockH;

    const rowW = portrait ? Math.min(w - Math.round(32 * s) - leftSafe - rightSafe, Math.round(356 * s)) : 450 * s;
    const rowX = (w - rowW) / 2;
    const ctaH = Math.round((portrait ? 54 : 54) * s);
    const ctaDepth = Math.round(5 * s);
    const ctaY = dockY - Math.round((portrait ? 14 : 14) * s) - ctaH - ctaDepth;

    // Prominent Hero Monster Selector Card right above 开始作战
    const serpH = Math.round((portrait ? 66 : 66) * s);
    const serpW = rowW;
    const serpX = (w - serpW) / 2;
    const serpY = ctaY - Math.round((portrait ? 10 : 10) * s) - serpH;

    // Split Upper Control Bar: Direct Map Switcher (64% left) + Compact Subordinate Difficulty Pill (34% right)
    const ctrlH = Math.round((portrait ? 33 : 34) * s);
    const ctrlGap = Math.round(8 * s);
    const mapW = Math.round(rowW * (portrait ? 0.62 : 0.64));
    const diffW = rowW - mapW - ctrlGap;
    const ctrlY = serpY - Math.round((portrait ? 9 : 10) * s) - ctrlH;
    const mapX = rowX;
    const diffX = mapX + mapW + ctrlGap;

    // ==================== 4. SPLIT DUAL CONTROL BAR (DIRECT MAP SWITCH + SMALL DIFFICULTY PILL) ====================
    const sectorMeta: Record<StartSector, { title: string; short: string; accent: string; tint: string; warn?: boolean }> = {
      1: { title: '简单难度', short: '简单', accent: '#34d399', tint: 'rgba(52, 211, 153, 0.14)' },
      4: { title: '普通难度', short: '普通', accent: '#38bdf8', tint: 'rgba(56, 189, 248, 0.14)' },
      7: { title: '困难难度', short: '困难', accent: '#c084fc', tint: 'rgba(192, 132, 252, 0.18)', warn: true },
      10: { title: '地狱难度', short: '地狱', accent: '#fb7185', tint: 'rgba(251, 113, 133, 0.22)', warn: true },
    };
    const activeSector = engine.armory.selectedStartDistrict;
    const sm = sectorMeta[activeSector];
    const isHighDiff = activeSector >= 7;
    const themeProfile = THEME_PROFILES[engine.displayTheme];
    const biomeName = themeProfile.name.slice(0, 4);
    const themeAccent = engine.displayTheme === 'cyber' ? '#38bdf8' : engine.displayTheme === 'alien' ? '#4ade80' : '#fb923c';
    const mapLocked = !engine.unlockedThemes.includes(engine.displayTheme);
    const skinLocked = !engine.isSerpentUnlocked(engine.displaySerpent);
    const mapLockInfo = (profile: { unlockCoins: number }) => `${profile.unlockCoins.toLocaleString('en-US')} 金币解锁`;
    const skinLockInfo = (profile: { unlockCoins: number }) =>
      this.adsAvailable ? '看 1 次广告永久解锁' : `${profile.unlockCoins.toLocaleString('en-US')} 金币解锁`;
    const activeRun = save.activeRun;
    if (!activeRun && this.titlePrepMode) this.titlePrepMode = false;
    const inResumeMode = Boolean(activeRun) && !this.titlePrepMode;

    if (inResumeMode && activeRun) {
      // ==================== 4-RESUME: CLEAN READ-ONLY ACTIVE RUN DOSSIER CARD (ZERO MISCLICK CLEAR BUTTON!) ====================
      const tierMeta: Record<string, { label: string; color: string; bg: string }> = {
        easy: { label: '简单难度', color: '#34d399', bg: 'rgba(16, 185, 129, 0.20)' },
        normal: { label: '普通难度', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.20)' },
        hard: { label: '困难难度', color: '#c084fc', bg: 'rgba(168, 85, 247, 0.22)' },
        hell: { label: '地狱难度', color: '#fb7185', bg: 'rgba(244, 63, 94, 0.24)' },
      };
      const tm = tierMeta[activeRun.difficultyTier] ?? tierMeta.easy;
      const runSerpId: ThemeId = activeRun.activeSerpent ?? 'industrial';
      const runTheme = THEME_PROFILES[activeRun.themeId] ?? themeProfile;
      const cardH = Math.round((portrait ? 74 : 74) * s);
      const cardY = ctaY - Math.round(12 * s) - cardH;

      ctx.save();
      this.drawMattePill(rowX, cardY, rowW, cardH, Math.round(16 * s), 'rgba(8, 34, 34, 0.95)', '#34d399');
      ctx.save();
      this.traceRoundedPath(rowX, cardY, rowW, cardH, Math.round(16 * s));
      ctx.clip();
      const rGlow = ctx.createRadialGradient(rowX + rowW * 0.5, cardY, 10 * s, rowX + rowW * 0.5, cardY + cardH * 0.5, rowW * 0.62);
      rGlow.addColorStop(0, 'rgba(52, 211, 153, 0.16)');
      rGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rGlow;
      ctx.fillRect(rowX, cardY, rowW, cardH);
      ctx.fillStyle = '#34d399';
      this.fillRounded(rowX + rowW * 0.36, cardY + 1, rowW * 0.28, Math.max(2.5, 2.5 * s), 1.5 * s);
      ctx.restore();

      const headBoxSz = Math.round(44 * s);
      const headCx = rowX + Math.round(14 * s) + headBoxSz / 2;
      const headCy = cardY + cardH / 2;
      ctx.fillStyle = 'rgba(6, 17, 28, 0.88)';
      this.fillRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
      ctx.lineWidth = Math.max(1.2, s);
      this.strokeRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));
      const runHeadSp = spriteRegistry.get(`hd_head_${runSerpId}`);
      if (runHeadSp) {
        ctx.save();
        ctx.translate(headCx, headCy);
        ctx.rotate(Math.PI / 2);
        const drawH = headBoxSz * 0.92;
        const drawW = drawH * (runHeadSp.width / Math.max(1, runHeadSp.height));
        ctx.drawImage(runHeadSp, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }

      const txtLeft = rowX + Math.round(14 * s) + headBoxSz + Math.round(12 * s);
      const txtRight = rowX + rowW - Math.round(14 * s);
      const runSerpName = SERPENTS[runSerpId]?.name ?? '泰坦巨蟒';

      // Row 1: Saved Serpent Name + Difficulty Badge + Right-aligned Biome Name
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round((portrait ? 15.5 : 16.5) * s)}px system-ui, sans-serif`;
      const nameW = Math.min(Math.round(120 * s), ctx.measureText(runSerpName).width);
      ctx.fillText(runSerpName, txtLeft, cardY + Math.round(29 * s), nameW);

      ctx.font = `800 ${Math.round(10.5 * s)}px system-ui, sans-serif`;
      const badgeW = ctx.measureText(tm.label).width + Math.round(12 * s);
      const badgeH = Math.round(18 * s);
      const badgeX = txtLeft + nameW + Math.round(8 * s);
      const badgeY = cardY + Math.round(14 * s);
      ctx.fillStyle = tm.bg;
      this.fillRounded(badgeX, badgeY, badgeW, badgeH, badgeH / 2);
      ctx.strokeStyle = tm.color + '77';
      ctx.lineWidth = Math.max(1, s * 0.8);
      this.strokeRounded(badgeX, badgeY, badgeW, badgeH, badgeH / 2);
      ctx.fillStyle = tm.color;
      ctx.textAlign = 'center';
      ctx.fillText(tm.label, badgeX + badgeW / 2, badgeY + badgeH * 0.72);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `800 ${Math.round(11 * s)}px system-ui, sans-serif`;
      ctx.fillText(runTheme.name, txtRight, cardY + Math.round(28 * s), Math.max(60, txtRight - (badgeX + badgeW + 6 * s)));

      // Row 2: Active run telemetry (District, Segments, Score)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#a7f3d0';
      ctx.font = `800 ${Math.round((portrait ? 11.8 : 12.5) * s)}px system-ui, sans-serif`;
      ctx.fillText(
        `进行中 · 第 ${activeRun.district} 区 · ${activeRun.segments.length} 节 · 能量 ${activeRun.score.toLocaleString('en-US')}`,
        txtLeft,
        cardY + Math.round(54 * s),
        txtRight - txtLeft,
      );
      ctx.restore();
      this.hitRects.push({ id: 'resume_saved_run', x: rowX, y: cardY, w: rowW, h: cardH });

      // ==================== 5-RESUME: PRIMARY CTA ROW (CONTINUE RUN + NEW RUN PREP) ====================
      const newW = portrait ? Math.round(rowW * 0.31) : 136;
      const rowGap = Math.round(10 * s);
      const contW = rowW - newW - rowGap;

      const breathe = 1 + 0.011 * Math.sin(nowSec * 3.0);
      const contCx = rowX + contW / 2;
      const contCy = ctaY + ctaH / 2;
      const sheenPhase = (nowSec * 0.38) % 2.1;
      ctx.save();
      ctx.translate(contCx, contCy);
      ctx.scale(breathe, breathe);
      this.drawModernButton(
        -contW / 2, -ctaH / 2, contW, ctaH, Math.round(14 * s), ctaDepth,
        '#10b981', '#047857', '#064e3b', 'rgba(167, 243, 208, 0.80)',
        sheenPhase,
      );
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(21 * s)}px system-ui, sans-serif`;
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 3.8 * s;
      ctx.lineJoin = 'round';
      ctx.strokeText('▶  继续作战', 0, Math.round(8 * s), contW - 18 * s);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('▶  继续作战', 0, Math.round(8 * s), contW - 18 * s);
      ctx.restore();
      this.hitRects.push({ id: 'resume_saved_run', x: rowX, y: ctaY, w: contW, h: ctaH + ctaDepth });

      const newX = rowX + contW + rowGap;
      this.drawModernButton(
        newX, ctaY, newW, ctaH, Math.round(14 * s), ctaDepth,
        '#334155', '#1e293b', '#0f172a', 'rgba(148, 163, 184, 0.52)',
      );
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(14 * s)}px system-ui, sans-serif`;
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('新开一局', newX + newW / 2, ctaY + ctaH * 0.44, newW - 10 * s);
      ctx.font = `700 ${Math.round(10.5 * s)}px system-ui, sans-serif`;
      ctx.fillStyle = '#c4b5fd';
      ctx.fillText(hasVanguardReady(save) ? '先锋增援已就绪' : this.adsAvailable ? '可选先锋增援' : '切换星域 / 巨蟒', newX + newW / 2, ctaY + ctaH * 0.76, newW - 10 * s);
      ctx.restore();
      this.hitRects.push({ id: 'enter_new_run_prep', x: newX, y: ctaY, w: newW, h: ctaH + ctaDepth });
    } else {
      // ==================== 4-PREP: FULL LOADOUT SELECTION (MAP + DIFFICULTY + SERPENT + START + VANGUARD) ====================
      let topRibbonY = ctrlY;
      if (isHighDiff) {
        const warnH = Math.round((portrait ? 26 : 27) * s);
        const warnY = ctrlY - Math.round(8 * s) - warnH;
        topRibbonY = warnY;
        const pulse = 0.72 + 0.28 * Math.sin(nowSec * 6.5);
        ctx.save();
        this.drawMattePill(
          rowX, warnY, rowW, warnH, warnH / 2,
          activeSector >= 10 ? 'rgba(69, 10, 22, 0.94)' : 'rgba(46, 16, 72, 0.94)',
          sm.accent,
        );
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = sm.accent;
        ctx.lineWidth = Math.max(1.8, 1.8 * s);
        this.strokeRounded(rowX, warnY, rowW, warnH, warnH / 2);
        ctx.globalAlpha = 1;

        const resetW = Math.round((portrait ? 64 : 72) * s);
        const resetH = warnH - Math.round(6 * s);
        const resetX = rowX + rowW - resetW - Math.round(4 * s);
        const resetY = warnY + Math.round(3 * s);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.26)';
        this.fillRounded(resetX, resetY, resetW, resetH, resetH / 2);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = Math.max(1, s * 0.85);
        this.strokeRounded(resetX, resetY, resetW, resetH, resetH / 2);
        ctx.fillStyle = '#a7f3d0';
        ctx.font = `900 ${Math.round(10.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('切回简单', resetX + resetW / 2, resetY + resetH * 0.72);

        ctx.textAlign = 'left';
        ctx.fillStyle = activeSector >= 10 ? '#fecdd3' : '#f3e8ff';
        ctx.font = `900 ${Math.round((portrait ? 10.8 : 11.5) * s)}px system-ui, sans-serif`;
        const warnTxt = activeSector >= 10
          ? '☠ 当前：地狱难度（极限生存）'
          : '⚠ 当前：困难难度（高压挑战）';
        ctx.fillText(warnTxt, rowX + Math.round(12 * s), warnY + warnH * 0.67, resetX - rowX - Math.round(18 * s));
        ctx.restore();

        this.hitRects.push({ id: 'reset_easy_only', x: resetX - 4 * s, y: warnY - 3 * s, w: resetW + 10 * s, h: warnH + 6 * s });
        this.hitRects.push({ id: 'open_difficulty', x: rowX, y: warnY - 2 * s, w: resetX - rowX - 4 * s, h: warnH + 4 * s });
      }

      // 4A-2. Compact "Back to Active Run" return bar when player entered Prep Mode while holding an unfinished run
      if (activeRun) {
        const retH = Math.round((portrait ? 30 : 30) * s);
        const retY = topRibbonY - Math.round(8 * s) - retH;
        ctx.save();
        this.drawMattePill(rowX, retY, rowW, retH, retH / 2, 'rgba(6, 38, 34, 0.94)', 'rgba(52, 211, 153, 0.65)');
        ctx.textAlign = 'left';
        ctx.fillStyle = '#6ee7b7';
        ctx.font = `900 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.fillText('← 返回续战', rowX + Math.round(14 * s), retY + retH * 0.66);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = `700 ${Math.round(10.8 * s)}px system-ui, sans-serif`;
        ctx.fillText(
          `第${activeRun.district}区 · ${activeRun.segments.length}节（旧档已保留）`,
          rowX + rowW - Math.round(14 * s),
          retY + retH * 0.66,
          rowW - Math.round(108 * s),
        );
        ctx.restore();
        this.hitRects.push({ id: 'exit_new_run_prep', x: rowX, y: retY - 4 * s, w: rowW, h: retH + 8 * s });
      }

      // 4B. Left Pill: Direct Map Switcher (`< [swatch] 苍穹重工港 >`) with enlarged mobile 48px-grade arrow hit zones!
      ctx.save();
      this.drawMattePill(mapX, ctrlY, mapW, ctrlH, Math.round(11 * s), 'rgba(11, 19, 34, 0.92)', themeAccent + '66');
      const mStepW = Math.round(30 * s);
      const mArrowHitW = Math.max(46, Math.round(42 * s));
      const mArrowHitPadY = Math.max(6, Math.round((46 - ctrlH) / 2));
      for (const [dir, cx] of [[-1, mapX + Math.round(15 * s)], [1, mapX + mapW - Math.round(15 * s)]] as const) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.1 * s;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const cy = ctrlY + ctrlH / 2;
        ctx.beginPath();
        ctx.moveTo(cx + dir * -2.2 * s, cy - 4.5 * s);
        ctx.lineTo(cx + dir * 2.8 * s, cy);
        ctx.lineTo(cx + dir * -2.2 * s, cy + 4.5 * s);
        ctx.stroke();
      }
      const mapLabel = (mapLocked ? '🔒 ' : '') + themeProfile.name;
      ctx.font = `900 ${Math.round((portrait ? 12 : 12.8) * s)}px system-ui, sans-serif`;
      const mapLabelW = Math.min(mapW - mStepW * 2 - 22 * s, ctx.measureText(mapLabel).width);
      const swSz = Math.round(9 * s);
      const mapGroupW = swSz + Math.round(7 * s) + mapLabelW;
      const mapStart = mapX + (mapW - mapGroupW) / 2;
      ctx.fillStyle = themeAccent;
      this.fillRounded(mapStart, ctrlY + (ctrlH - swSz) / 2, swSz, swSz, 3 * s);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(mapLabel, mapStart + swSz + Math.round(7 * s), ctrlY + ctrlH * (mapLocked ? 0.41 : 0.65), mapW - mStepW * 2 - 22 * s);
      ctx.restore();

      if (mapLocked) {
        ctx.save();
        ctx.fillStyle = '#ffdc8a';
        ctx.textAlign = 'center';
        ctx.font = `800 ${10.5 * s}px system-ui, sans-serif`;
        ctx.fillText(mapLockInfo(themeProfile), mapX + mapW / 2, ctrlY + ctrlH * 0.86, mapW - 70 * s);
        ctx.restore();
      }
      this.hitRects.push({ id: 'theme_step:-1', x: mapX - 4, y: ctrlY - mArrowHitPadY, w: mArrowHitW, h: ctrlH + mArrowHitPadY * 2 });
      this.hitRects.push({ id: 'theme_step:1', x: mapX + mapW - mArrowHitW + 4, y: ctrlY - mArrowHitPadY, w: mArrowHitW, h: ctrlH + mArrowHitPadY * 2 });
      const centerOpenW = Math.max(0, mapW - mArrowHitW * 2);
      if (centerOpenW > 12) {
        this.hitRects.push({ id: mapLocked ? 'armory:exit_preview' : 'open_themes', x: mapX + mArrowHitW, y: ctrlY - 3 * s, w: centerOpenW, h: ctrlH + 6 * s });
      }

      // 4C. Right Pill: Compact Subordinate Difficulty Picker (`● 简单 ▾` / `⚠ 困难 ▾` — opens modal, zero blind misclick!)
      ctx.save();
      this.drawMattePill(
        diffX, ctrlY, diffW, ctrlH, Math.round(11 * s),
        isHighDiff ? (activeSector >= 10 ? 'rgba(69, 10, 22, 0.94)' : 'rgba(46, 16, 72, 0.94)') : 'rgba(11, 19, 34, 0.90)',
        isHighDiff ? sm.accent : sm.accent + '55',
      );
      const diffIcon = activeSector >= 10 ? '☠' : activeSector >= 7 ? '⚠' : '●';
      const diffTxt = `${diffIcon} ${sm.short} ▾`;
      ctx.font = `900 ${Math.round((portrait ? 11.8 : 12.2) * s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = isHighDiff ? sm.accent : '#e2e8f0';
      ctx.fillText(diffTxt, diffX + diffW / 2, ctrlY + ctrlH * 0.65, diffW - 10 * s);
      ctx.restore();

      this.hitRects.push({ id: 'open_difficulty', x: diffX - 2 * s, y: ctrlY - 3 * s, w: diffW + 4 * s, h: ctrlH + 6 * s });

      // ==================== 5. PROMINENT HERO MONSTER SELECTOR CARD (LOWER COMMAND DECK) ====================
      const serpentBadge = {
        industrial: {
          role: '重装攻城', accent: '#fb923c', tint: 'rgba(251, 146, 60, 0.16)', tagBg: 'rgba(251, 146, 60, 0.20)',
          tags: [
            { col: '#ef4444', label: '集束导弹' },
            { col: '#f97316', label: '铝热熔岩' },
            { col: '#38bdf8', label: '棱堡重盾' },
          ],
        },
        cyber: {
          role: '高速破盾', accent: '#38bdf8', tint: 'rgba(56, 189, 248, 0.16)', tagBg: 'rgba(56, 189, 248, 0.20)',
          tags: [
            { col: '#ef4444', label: '量子导轨' },
            { col: '#facc15', label: '磁轨电弧' },
            { col: '#a855f7', label: '量子折射' },
          ],
        },
        alien: {
          role: '续航长蛇', accent: '#4ade80', tint: 'rgba(74, 222, 128, 0.16)', tagBg: 'rgba(74, 222, 128, 0.20)',
          tags: [
            { col: '#ef4444', label: '孢毒弹幕' },
            { col: '#22c55e', label: '共生再生' },
            { col: '#38bdf8', label: '棘刺孢盾' },
          ],
        },
      }[engine.displaySerpent];

      ctx.save();
      this.drawMattePill(serpX, serpY, serpW, serpH, Math.round(16 * s), 'rgba(13, 22, 40, 0.95)', serpentBadge.accent + '88');
      ctx.save();
      this.traceRoundedPath(serpX, serpY, serpW, serpH, Math.round(16 * s));
      ctx.clip();
      const sTint = ctx.createRadialGradient(serpX + serpW * 0.5, serpY, 10 * s, serpX + serpW * 0.5, serpY + serpH * 0.5, serpW * 0.58);
      sTint.addColorStop(0, serpentBadge.tint);
      sTint.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = sTint;
      ctx.fillRect(serpX, serpY, serpW, serpH);
      ctx.fillStyle = serpentBadge.accent;
      this.fillRounded(serpX + serpW * 0.36, serpY + 1, serpW * 0.28, Math.max(2.5, 2.5 * s), 1.5 * s);
      ctx.restore();

      const stepBtn = Math.round(38 * s);
      const stepPad = Math.round(10 * s);
      const stepY = serpY + (serpH - stepBtn) / 2;
      for (const [dir, bx] of [[-1, serpX + stepPad], [1, serpX + serpW - stepPad - stepBtn]] as const) {
        ctx.fillStyle = 'rgba(25, 38, 62, 0.94)';
        this.fillRounded(bx, stepY, stepBtn, stepBtn, Math.round(11 * s));
        ctx.strokeStyle = serpentBadge.accent + '66';
        ctx.lineWidth = Math.max(1.3, s);
        this.strokeRounded(bx, stepY, stepBtn, stepBtn, Math.round(11 * s));

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * s;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const ax = bx + stepBtn / 2;
        const ay = stepY + stepBtn / 2;
        ctx.beginPath();
        ctx.moveTo(ax + dir * -2.8 * s, ay - 5.8 * s);
        ctx.lineTo(ax + dir * 3.8 * s, ay);
        ctx.lineTo(ax + dir * -2.8 * s, ay + 5.8 * s);
        ctx.stroke();
      }

      // Center content: HD Serpent Head portrait + Name + Role Pill + 3 Mutated Traits + 3-segment indicator!
      const innerLeft = serpX + stepPad + stepBtn + Math.round(10 * s);
      const innerRight = serpX + serpW - stepPad - stepBtn - Math.round(10 * s);

      const headBoxSz = Math.round(40 * s);
      const headCx = innerLeft + headBoxSz / 2;
      const headCy = serpY + serpH * 0.45;
      ctx.fillStyle = 'rgba(7, 13, 26, 0.85)';
      this.fillRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));
      ctx.strokeStyle = serpentBadge.accent + '55';
      ctx.lineWidth = Math.max(1.2, s);
      this.strokeRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));

      const activeHeadSp = spriteRegistry.get(`hd_head_${engine.displaySerpent}`);
      if (activeHeadSp) {
        ctx.save();
        ctx.translate(headCx, headCy);
        ctx.rotate(Math.PI / 2);
        const drawH = headBoxSz * 0.92;
        const drawW = drawH * (activeHeadSp.width / Math.max(1, activeHeadSp.height));
        ctx.drawImage(activeHeadSp, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }

      const txtLeft = innerLeft + headBoxSz + Math.round(10 * s);
      const txtMaxW = Math.max(80, innerRight - txtLeft);

      // Row 1: Serpent Name + Role Badge
      const sName = (skinLocked ? '🔒 ' : '') + SERPENTS[engine.displaySerpent].name;
      const nameFontPx = Math.round((portrait ? 16 : 17.5) * s);
      const roleFontPx = Math.round(10.5 * s);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${nameFontPx}px system-ui, sans-serif`;
      const sNameW = Math.min(txtMaxW * 0.65, ctx.measureText(sName).width);
      ctx.fillText(sName, txtLeft, serpY + serpH * 0.39, txtMaxW * 0.65);

      ctx.font = `800 ${roleFontPx}px system-ui, sans-serif`;
      const roleW = ctx.measureText(serpentBadge.role).width + Math.round(13 * s);
      const roleH = Math.round(17 * s);
      const roleX = Math.min(innerRight - roleW, txtLeft + sNameW + Math.round(7 * s));
      const roleY = serpY + serpH * 0.39 - roleH * 0.78;
      ctx.fillStyle = serpentBadge.tagBg;
      this.fillRounded(roleX, roleY, roleW, roleH, roleH / 2);
      ctx.strokeStyle = serpentBadge.accent + '66';
      ctx.lineWidth = Math.max(1, s * 0.8);
      this.strokeRounded(roleX, roleY, roleW, roleH, roleH / 2);
      ctx.fillStyle = serpentBadge.accent;
      ctx.textAlign = 'center';
      ctx.fillText(serpentBadge.role, roleX + roleW / 2, roleY + roleH * 0.72);

      // Row 2: 3 Signature Mutated Core Tags
      const tagFontPx = Math.round((portrait ? 10.2 : 11) * s);
      ctx.font = `700 ${tagFontPx}px system-ui, sans-serif`;
      let curTx = txtLeft;
      const dotY = serpY + serpH * 0.69;
      if (skinLocked) {
        ctx.fillStyle = '#ffe09a';
        ctx.textAlign = 'left';
        ctx.font = `800 ${12 * s}px system-ui, sans-serif`;
        ctx.fillText(skinLockInfo(SERPENTS[engine.displaySerpent]), txtLeft, dotY, txtMaxW);
      } else for (const tag of serpentBadge.tags) {
        const tw = ctx.measureText(tag.label).width;
        if (curTx + tw + 10 * s > innerRight + 4) break;
        ctx.fillStyle = tag.col;
        ctx.beginPath();
        ctx.arc(curTx + 3.2 * s, dotY - 3.2 * s, 3.1 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.textAlign = 'left';
        ctx.fillText(tag.label, curTx + 8.5 * s, dotY);
        curTx += tw + Math.round(15 * s);
      }

      // Bottom 3-segment carousel indicator bar for the 3 playable monsters
      const serpentOrder: readonly ThemeId[] = ['industrial', 'cyber', 'alien'];
      const segW = Math.round(24 * s);
      const segGap = Math.round(6 * s);
      const segTotalW = segW * 3 + segGap * 2;
      const segStartX = serpX + (serpW - segTotalW) / 2;
      const segH = Math.max(3, Math.round(3.2 * s));
      const segY = serpY + serpH - Math.round(7.5 * s);
      serpentOrder.forEach((id, idx) => {
        const sx = segStartX + idx * (segW + segGap);
        ctx.fillStyle = engine.displaySerpent === id ? serpentBadge.accent : 'rgba(148, 163, 184, 0.34)';
        this.fillRounded(sx, segY, segW, segH, segH / 2);
      });
      ctx.restore();

      const stepHitW = stepBtn + stepPad + Math.round(14 * s);
      this.hitRects.push({ id: 'armory:serpent_step:-1', x: serpX, y: serpY, w: stepHitW, h: serpH });
      this.hitRects.push({ id: 'armory:serpent_step:1', x: serpX + serpW - stepHitW, y: serpY, w: stepHitW, h: serpH });
      this.hitRects.push({ id: skinLocked ? 'armory:exit_preview' : 'armory:serpent_step:1', x: serpX + stepHitW, y: serpY, w: serpW - stepHitW * 2, h: serpH });

      // ==================== 6. CLEAN MODERN PRIMARY CTA ROW (PLAY + OPTIONAL VANGUARD) ====================
      if (mapLocked || skinLocked) {
        this.drawUnlock(engine, skinLocked ? engine.displaySerpent : null, rowX, ctaY, rowW, ctaH + ctaDepth, s);
        const backW = 98 * s, backH = 32 * s;
        const backX = w - rightSafe - backW - 10 * s, backY = this.stageTop;
        this.drawMattePill(backX, backY, backW, backH, 11 * s, '#12243c', '#6799be');
        ctx.save();
        ctx.fillStyle = '#d0efff';
        ctx.textAlign = 'center';
        ctx.font = `800 ${12 * s}px system-ui, sans-serif`;
        ctx.fillText('× 退出预览', backX + backW / 2, backY + backH * 0.65);
        ctx.restore();
        this.hitRects.push({ id: 'armory:exit_preview', x: backX, y: backY, w: backW, h: backH });
      } else {
        const ready = hasVanguardReady(save);
        const showVanguard = this.adsAvailable || ready;
        const boostW = showVanguard ? (portrait ? Math.round(rowW * 0.38) : 158 * s) : 0;
        const rowGap = showVanguard ? Math.round(10 * s) : 0;
        const playW = rowW - boostW - rowGap;

        const breathe = 1 + 0.011 * Math.sin(nowSec * 3.0);
        const playCx = rowX + playW / 2;
        const playCy = ctaY + ctaH / 2;
        const sheenPhase = (nowSec * 0.38) % 2.1;
        ctx.save();
        ctx.translate(playCx, playCy);
        ctx.scale(breathe, breathe);
        const ctaTop = activeSector >= 10 ? '#f43f5e' : activeSector >= 7 ? '#a855f7' : '#fbbf24';
        const ctaBot = activeSector >= 10 ? '#be123c' : activeSector >= 7 ? '#7e22ce' : '#ea580c';
        const ctaLip = activeSector >= 10 ? '#881337' : activeSector >= 7 ? '#581c87' : '#9a3412';
        const ctaRim = activeSector >= 10 ? 'rgba(254, 205, 211, 0.80)' : activeSector >= 7 ? 'rgba(243, 232, 255, 0.80)' : 'rgba(254, 240, 138, 0.78)';
        this.drawModernButton(
          -playW / 2, -ctaH / 2, playW, ctaH, Math.round(14 * s), ctaDepth,
          ctaTop, ctaBot, ctaLip, ctaRim,
          sheenPhase,
        );
        ctx.textAlign = 'center';
        const ctaText = activeSector >= 10 ? '☠  挑战地狱' : activeSector >= 7 ? '⚠  挑战困难' : '▶  开始作战';
        ctx.font = `900 ${Math.round(21.5 * s)}px system-ui, sans-serif`;
        ctx.strokeStyle = ctaLip;
        ctx.lineWidth = 3.8 * s;
        ctx.lineJoin = 'round';
        ctx.strokeText(ctaText, 0, Math.round(8 * s), playW - 20 * s);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ctaText, 0, Math.round(8 * s), playW - 20 * s);
        ctx.restore();
        this.hitRects.push({ id: 'start', x: rowX, y: ctaY, w: playW, h: ctaH + ctaDepth });

        if (showVanguard) {
          const boostX = rowX + playW + rowGap;
          this.drawModernButton(
            boostX, ctaY, boostW, ctaH, Math.round(14 * s), ctaDepth,
            ready ? '#10b981' : '#7c3aed',
            ready ? '#047857' : '#5b21b6',
            ready ? '#064e3b' : '#3b0764',
            ready ? '#fde68a' : 'rgba(221, 214, 254, 0.62)',
            ready ? sheenPhase : -1,
          );
          ctx.save();
          ctx.textAlign = 'center';
          ctx.font = `900 ${Math.round(13 * s)}px system-ui, sans-serif`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(ready ? '✓ 先锋增援已就绪' : '▶ 先锋增援', boostX + boostW / 2, ctaY + ctaH * 0.44, boostW - 10 * s);
          ctx.font = `800 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
          ctx.fillStyle = ready ? '#fef08a' : '#fde047';
          ctx.fillText(ready ? '下局 +5 颗 ★2' : '送 5 颗 ★2 核', boostX + boostW / 2, ctaY + ctaH * 0.76, boostW - 18 * s);
          ctx.restore();
          this.hitRects.push({ id: 'armory:vanguard', x: boostX, y: ctaY, w: boostW, h: ctaH + ctaDepth });
        }
      }
    }

    // ==================== 7. SLEEK MODERN FLAT-VECTOR BOTTOM NAVIGATION BAR ====================
    const cheapestUpgrade = getCheapestAvailableCoreUpgrade(save.upgrades);
    const canAffordUpgrade = cheapestUpgrade !== null && save.coins >= cheapestUpgrade;
    const armoryFull = engine.armory.state.unlockedSlots >= ARMORY_NEW_MAX_SLOTS;
    const canAffordArmory = !armoryFull && save.coins >= engine.armory.nextSlotCost;

    ctx.save();
    if (portrait) {
      ctx.fillStyle = 'rgba(10, 17, 30, 0.96)';
      ctx.fillRect(0, dockY, w, h - dockY);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.fillRect(0, dockY, w, Math.max(1, s));
    } else {
      this.drawMattePill(dockX, dockY, dockW, dockH, 16, 'rgba(11, 18, 32, 0.94)', 'rgba(148, 163, 184, 0.24)');
    }

    const dockTabs: ReadonlyArray<{
      id: UiActionId;
      icon: 'themes' | 'armory' | 'upgrades' | 'recipes';
      label: string;
      sub: string;
      accent: string;
      tint: string;
      pip?: boolean;
    }> = [
      { id: 'open_themes', icon: 'themes', label: '星域战场', sub: biomeName, accent: '#38bdf8', tint: 'rgba(56, 189, 248, 0.14)' },
      { id: 'open_armory', icon: 'armory', label: '军械库', sub: `${engine.armory.state.slots.length}/${engine.armory.state.unlockedSlots}节`, accent: '#fb923c', tint: 'rgba(251, 146, 60, 0.14)', pip: canAffordArmory },
      { id: 'open_upgrades', icon: 'upgrades', label: '永久强化', sub: canAffordUpgrade ? '可升级' : '科技树', accent: '#facc15', tint: 'rgba(250, 204, 21, 0.14)', pip: canAffordUpgrade },
      { id: 'open_recipes', icon: 'recipes', label: '武器配方', sub: '6核图鉴', accent: '#2dd4bf', tint: 'rgba(45, 212, 191, 0.14)' },
    ];
    const tabW = dockW / dockTabs.length;
    dockTabs.forEach((tab, idx) => {
      const tx = dockX + idx * tabW;
      const tcx = tx + tabW / 2;
      if (idx > 0) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.10)';
        ctx.fillRect(tx, dockY + 14 * s, Math.max(1, s * 0.8), dockH - 24 * s);
      }

      const highlight = tab.id === 'open_upgrades' && showUpgradeHint(save);
      if (highlight) {
        ctx.save();
        const rim = ctx.createLinearGradient(tx, dockY, tx + tabW, dockY + dockH);
        rim.addColorStop(0, '#64fff4');
        rim.addColorStop(1, '#ffd458');
        ctx.strokeStyle = rim;
        ctx.globalAlpha = 0.68 + 0.28 * Math.sin(nowSec * 3);
        ctx.lineWidth = 2 * s;
        this.strokeRounded(tx + 4 * s, dockY + 2 * s, tabW - 8 * s, dockH - 4 * s, 12 * s);
        ctx.restore();
      }
      const box = Math.round((highlight ? 26 : 32) * s);
      const boxY = dockY + Math.round(7 * s);
      ctx.fillStyle = tab.tint;
      this.fillRounded(tcx - box / 2, boxY, box, box, Math.round(10 * s));
      ctx.strokeStyle = tab.accent + '4d';
      ctx.lineWidth = Math.max(1.2, s * 0.9);
      this.strokeRounded(tcx - box / 2, boxY, box, box, Math.round(10 * s));
      this.drawDockIcon(tab.icon, tcx, boxY + box / 2, box * 0.36, tab.accent);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#f1f5f9';
      ctx.font = `800 ${Math.round(12.2 * s)}px system-ui, sans-serif`;
      ctx.fillText(tab.label, tcx, boxY + box + Math.round(15 * s), tabW - 8 * s);

      ctx.fillStyle = tab.pip ? '#fde047' : 'rgba(148, 163, 184, 0.78)';
      ctx.font = `700 ${Math.round(10.2 * s)}px system-ui, sans-serif`;
      if (highlight) {
        ctx.fillStyle = '#ffe07b';
        this.fillRounded(tcx - 29 * s, dockY + 54 * s, 58 * s, 14 * s, 7 * s);
        ctx.fillStyle = INK;
        ctx.fillText('升级变强', tcx, dockY + 65 * s);
      } else ctx.fillText(tab.sub, tcx, boxY + box + Math.round(28 * s), tabW - 8 * s);

      if (tab.pip && !highlight) {
        const pulse = 1 + 0.14 * Math.sin(nowSec * 6);
        const px = tcx + box * 0.44;
        const py = boxY + 2 * s;
        ctx.fillStyle = '#ef4444';
        ctx.strokeStyle = '#0a111e';
        ctx.lineWidth = 2 * s;
        ctx.beginPath(); ctx.arc(px, py, 4.8 * s * pulse, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      this.hitRects.push({ id: tab.id, x: tx + 2, y: dockY + 2, w: tabW - 4, h: dockH - 2 });
    });
    ctx.restore();

    // Subtle Domestic Compliance Footer (< 健康游戏忠告 >)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.56)';
    ctx.font = `700 ${Math.round(10 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('抵制不良游戏，拒绝盗版游戏 · 适度游戏益脑，合理安排时间', w / 2, h - Math.round(5 * s) - botSafe, w - 20 * s);
  }

  private drawTopHud(engine: GameEngine, w: number, h: number, isMuted: boolean): void {
    const ctx = this.ctx;
    const compact = h > w;
    const bosses = engine.combat.enemies.filter(e => e.kind === 'boss');
    const boss = bosses[0];
    const totalBossHp = bosses.reduce((s, b) => s + b.hp, 0);
    const totalBossMaxHp = bosses.reduce((s, b) => s + b.maxHp, 0);
    const ratio = Math.max(0, Math.min(1, boss ? totalBossHp / Math.max(1, totalBossMaxHp) : engine.destruction / engine.destructionTarget));
    const startSec = engine.armory.selectedStartDistrict;
    const diffTag = startSec >= 10 ? '☠地狱 · ' : startSec >= 7 ? '⚠困难 · ' : startSec >= 4 ? '普通 · ' : '';
    const districtLabel = diffTag + getBiomeDistrictName(engine.combat.layout.id, engine.district) + ' · 第' + engine.district + '区';
    const diffCfg = getDifficultyConfig(engine.district, engine.difficultyTier);
    const bossEta = !boss && engine.destruction >= engine.destructionTarget && engine.combat.districtElapsedSec < diffCfg.minPreBossSec
      ? Math.max(1, Math.ceil(diffCfg.minPreBossSec - engine.combat.districtElapsedSec))
      : 0;
    const bossTierTag = boss ? getBossTierSpec(boss.bossTier ?? 1, true).label : '';
    const multiBoss = bosses.length > 1 || (boss && engine.combat.bossFleetTotal > 1);
    const sameArch = bosses.length > 1 && bosses.every((b) => b.bossArchetype === bosses[0].bossArchetype);
    const fleetName = sameArch
      ? `${boss?.bossName ?? '旗舰'} ×${bosses.length}`
      : bosses.map((b) => (b.bossName ?? '旗舰').split('·')[0]).slice(0, 2).join('+');
    const title = boss
      ? multiBoss
        ? `⚠ 联合舰队 [${bosses.length}/${Math.max(bosses.length, engine.combat.bossFleetTotal)}] · ${fleetName}`
        : `⚠ ${boss.bossName} [${bossTierTag}]`
      : bossEta > 0
        ? `旗舰抵达倒计时 ${bossEta}s`
        : districtLabel;
    const topOff = this.safeArea.top;
    const rightOff = this.safeArea.right;
    const x = compact ? 16 + this.safeArea.left : Math.max(24 + this.safeArea.left, (w - 1160) / 2);

    const amount = engine.score;
    if (amount < this.displayedScore || engine.phase !== 'playing' || engine.elapsedSec < this.displayTime) {
      this.displayedScore = amount;
    }
    const dt = Math.max(0, engine.elapsedSec - this.displayTime);
    this.displayTime = engine.elapsedSec;
    this.displayedScore += Math.ceil((amount - this.displayedScore) * (1 - Math.exp(-dt * 15)));
    const energy = this.displayedScore.toLocaleString('en-US');

    ctx.save();
    ctx.lineJoin = 'round';
    // Sci-fi hexagonal energy-core emblem
    ctx.save();
    ctx.translate(x + 25, 32 + topOff);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 - Math.PI / 2;
      const px = Math.cos(a) * 23;
      const py = Math.sin(a) * 23;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#14233c'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#6ee7ff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(3, -16); ctx.lineTo(-11, 3); ctx.lineTo(-2, 3);
    ctx.lineTo(-5, 16); ctx.lineTo(11, -4); ctx.lineTo(2, -4);
    ctx.closePath();
    ctx.fillStyle = '#ffe066'; ctx.fill();
    ctx.restore();
    ctx.fillStyle = INK;

    const pillW = compact ? 84 : 60;
    const pillH = compact ? 44 : 38;
    const pillGap = compact ? 8 : 6;
    const pauseSize = compact ? 50 : 46;
    const zoomW = compact ? 126 : 102;
    const controlsWidth = pillW * 3 + zoomW + pillGap * 4 + pauseSize + (compact ? 16 : 18) + rightOff;
    const controls = w - controlsWidth;
    const energyWidth = compact ? Math.max(1, controls - x - 20) : 252;
    const barX = x + 60;
    const barW = compact ? Math.max(220, w - barX - 18 - rightOff) : Math.max(160, controls - energyWidth - barX - 36);
    const barY = 15 + topOff;
    const barH = compact ? 26 : 22;

    this.fillRounded(barX, barY, barW, barH, 6);
    ctx.strokeStyle = '#ffffff99'; ctx.lineWidth = 1.6;
    this.strokeRounded(barX, barY, barW, barH, 6);
    const red = ctx.createLinearGradient(0, barY + 3, 0, barY + barH - 3);
    red.addColorStop(0, '#ff9b8d');
    red.addColorStop(0.23, '#f4423d');
    red.addColorStop(0.68, '#d51824');
    red.addColorStop(1, '#890c21');
    ctx.fillStyle = red;
    if (ratio > 0) this.fillRounded(barX + 3, barY + 3, (barW - 6) * ratio, barH - 6, 3);
    ctx.fillStyle = '#fff2';
    this.fillRounded(barX + 4, barY + 3, barW - 8, 6, 3);

    const segCount = engine.serpent.segments.length;
    const nearCap = segCount >= MAX_SEGMENTS - 10;
    const lossFlash = engine.segmentLossFlashTimer > 0 ? Math.min(1, engine.segmentLossFlashTimer / 0.42) : 0;
    // Always display current segment count from segment 1 upward with legible mobile typography
    const showSegBadge = barW >= 160;
    let badgeWidth = 0;
    if (showSegBadge) {
      const full = segCount >= MAX_SEGMENTS;
      const capLabel = full ? `${segCount}/${MAX_SEGMENTS} 满编` : nearCap ? `节段 ${segCount}/${MAX_SEGMENTS}` : `节段 ${segCount}`;
      ctx.font = `900 ${compact ? 20 : 16}px system-ui`;
      badgeWidth = ctx.measureText(capLabel).width + (compact ? 24 : 18);
      const cxCap = barX + barW - badgeWidth;
      const cyCap = barY + barH + 5;
      const badgeH = compact ? 32 : 26;
      const pulseScale = lossFlash > 0 ? 1 + 0.14 * lossFlash : 1;
      ctx.save();
      if (pulseScale !== 1) {
        ctx.translate(cxCap + badgeWidth / 2, cyCap + badgeH / 2);
        ctx.scale(pulseScale, pulseScale);
        ctx.translate(-(cxCap + badgeWidth / 2), -(cyCap + badgeH / 2));
      }
      ctx.fillStyle = lossFlash > 0 ? '#b91c1cf2' : full ? '#713f12f2' : '#0f1d33eb';
      this.fillRounded(cxCap, cyCap, badgeWidth, badgeH, 10);
      ctx.strokeStyle = lossFlash > 0 ? '#fca5a5' : full ? '#fde047' : '#38bdf8';
      ctx.lineWidth = lossFlash > 0 ? 2.6 : 2.0;
      this.strokeRounded(cxCap, cyCap, badgeWidth, badgeH, 10);
      ctx.textAlign = 'center';
      ctx.fillStyle = lossFlash > 0 ? '#fff1f2' : full ? '#fef08a' : '#f0f9ff';
      ctx.fillText(capLabel, cxCap + badgeWidth / 2, cyCap + (compact ? 23 : 18.5));
      ctx.restore();
    }

    const titleMaxW = showSegBadge ? Math.max(80, barW - badgeWidth - 10) : barW * 0.9;
    ctx.textAlign = 'left';
    ctx.font = `900 ${compact ? 24 : 21}px system-ui`;
    ctx.strokeStyle = INK; ctx.lineWidth = 5;
    const titleY = barY + barH + (compact ? 28 : 23);
    ctx.strokeText(title, barX + 3, titleY, titleMaxW);
    ctx.fillStyle = boss || bossEta > 0 ? '#fde047' : '#fff';
    ctx.fillText(title, barX + 3, titleY, titleMaxW);

    ctx.textAlign = 'right';
    const pctLabel = (boss ? 'BOSS ' : '') + Math.ceil(ratio * 100) + '%';
    ctx.font = `italic 900 ${compact ? 19 : 16}px system-ui`;
    ctx.strokeText(pctLabel, barX + barW - 6, barY + barH - 4);
    ctx.fillStyle = '#fff';
    ctx.fillText(pctLabel, barX + barW - 6, barY + barH - 4);

    // Row 2 on Portrait (clean breathing room below larger district/segment row!) vs Row 1 right on Desktop
    const ctrlY = (compact ? 103 : 15) + topOff;
    if (compact) {
      ctx.textAlign = 'left';
      ctx.font = 'italic 900 38px Arial, system-ui';
      ctx.strokeStyle = '#efffff55'; ctx.lineWidth = 10;
      ctx.strokeText(energy, x + 2, ctrlY + 34, energyWidth);
      ctx.strokeStyle = INK; ctx.lineWidth = 8;
      ctx.strokeText(energy, x + 2, ctrlY + 34, energyWidth);
      ctx.fillStyle = '#fff'; ctx.fillText(energy, x + 2, ctrlY + 34, energyWidth);
    } else {
      const cx = controls - 28;
      ctx.textAlign = 'right';
      ctx.font = 'italic 900 34px Arial, system-ui';
      ctx.strokeStyle = '#efffff55'; ctx.lineWidth = 10;
      ctx.strokeText(energy, cx, 44 + topOff, energyWidth);
      ctx.strokeStyle = INK; ctx.lineWidth = 7.5;
      ctx.strokeText(energy, cx, 44 + topOff, energyWidth);
      ctx.fillStyle = '#fff'; ctx.fillText(energy, cx, 44 + topOff, energyWidth);
    }

    const auto = engine.controlMode === 'auto_cruise';
    const pill = (id: UiActionId, px: number, label: string, active: boolean, gold = false, width = pillW) => {
      ctx.fillStyle = gold ? '#5b3908ee' : active ? '#164f69ed' : '#101c2dde';
      this.fillRounded(px, ctrlY, width, pillH, 17);
      ctx.strokeStyle = gold ? '#fde047' : active ? '#76f5ff' : '#e8f4ffbb';
      ctx.lineWidth = 2; this.strokeRounded(px, ctrlY, width, pillH, 17);
      ctx.font = `900 ${compact ? 21 : 17}px system-ui`; ctx.textAlign = 'center';
      ctx.fillStyle = gold ? '#fef08a' : '#fff'; ctx.fillText(label, px + width / 2, ctrlY + pillH * 0.66, width - 10);
      this.hitRects.push({ id, x: px - 3, y: ctrlY - 6, w: width + 6, h: pillH + 14 });
    };
    pill('open_recipes', controls, '配方', false, true);
    pill('toggle_control', controls + pillW + pillGap, auto ? '自动' : '手动', auto);
    pill('toggle_mute', controls + (pillW + pillGap) * 2, isMuted ? '静音' : '音效', false);
    const zoomX = controls + (pillW + pillGap) * 3;
    const zoom = engine.autoZoom ? engine.cameraZoom.toFixed(2) + '×' : zoomLabel(engine.cameraZoomPreset);
    pill('cycle_zoom', zoomX, '视野 ' + zoom, true, false, zoomW);
    const pauseX = zoomX + zoomW + pillGap + 2;
    const pauseY = ctrlY - 3;
    ctx.fillStyle = '#121b2deb'; this.fillRounded(pauseX, pauseY, pauseSize, pauseSize, 10);
    ctx.strokeStyle = '#e8f4ffbb'; ctx.lineWidth = 2; this.strokeRounded(pauseX, pauseY, pauseSize, pauseSize, 10);
    ctx.fillStyle = '#fff';
    ctx.fillRect(pauseX + pauseSize * 0.28, pauseY + pauseSize * 0.22, pauseSize * 0.16, pauseSize * 0.56);
    ctx.fillRect(pauseX + pauseSize * 0.56, pauseY + pauseSize * 0.22, pauseSize * 0.16, pauseSize * 0.56);
    this.hitRects.push({ id: 'pause', x: pauseX - 4, y: pauseY - 4, w: pauseSize + 8, h: pauseSize + 10 });
    ctx.restore();
  }

  private drawDragRecipeRibbon(engine: GameEngine, w: number, h: number): void {
    const drag = engine.drag;
    if (!drag || !drag.active) return;
    const ctx = this.ctx;
    const pal = CORE_PALETTE[drag.color];
    const hint = getColorRecipeHint(drag.color, drag.tier, engine.activeSerpent);
    const barW = Math.min(w - 28, 660);
    const barH = 44;
    const bx = (w - barW) / 2;
    const by = h - 162 - this.safeArea.bottom;

    ctx.save();
    ctx.fillStyle = 'rgba(12, 19, 34, 0.94)';
    this.fillRounded(bx, by, barW, barH, 12);
    ctx.strokeStyle = pal.light;
    ctx.lineWidth = 2.5;
    this.strokeRounded(bx, by, barW, barH, 12);

    ctx.fillStyle = pal.main;
    ctx.beginPath();
    ctx.arc(bx + 20, by + barH / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(hint, bx + 35, by + 27, barW - 48);
    ctx.restore();
  }

  /** Unified combat HUD vertical coordinate system (eliminates hardcoded 142/144/148 overlaps across all mobile/desktop ratios). */
  getCombatHudLayout(w: number, h: number) {
    const portrait = h > w;
    const narrow = w < 640;
    const top = this.safeArea.top;
    const bottom = this.safeArea.bottom;
    const ctrlY = top + (portrait ? 103 : 15);
    const pillH = portrait ? 44 : 38;
    const pauseSize = portrait ? 50 : 46;
    const hudBottomY = Math.max(ctrlY + pillH + 8, ctrlY - 3 + pauseSize + 6, top + (portrait ? 74 : 68));
    const firstPillY = hudBottomY + (portrait ? 32 : 18);
    // Industry-standard upper-clear zone directly beneath top HUD (~46 logical px / ~24px CSS gap on portrait phones)
    const strategicTopY = portrait ? hudBottomY + 46 : 102 + top;
    const bottomControlsTop = h - bottom - (portrait ? 112 : 98);
    return {
      portrait,
      narrow,
      hudBottomY,
      firstPillY,
      pillGap: 18,
      strategicTopY,
      strategicCenterY: strategicTopY + (portrait ? 75 : 87),
      detectionCenterY: Math.round(h * 0.45),
      bottomControlsTop,
    };
  }

  private drawCombatBanner(engine: GameEngine, w: number, h: number): void {
    if (!engine.bannerText || engine.bannerTimer <= 0) return;
    const ctx = this.ctx;
    const layout = this.getCombatHudLayout(w, h);
    const y = layout.firstPillY;
    const text = engine.bannerText.replace(/[\r\n]+/g, ' ');
    ctx.save();
    ctx.globalAlpha = Math.min(1, engine.bannerTimer * 5);
    ctx.font = '800 18px system-ui, sans-serif';
    const width = Math.min(w - 36, ctx.measureText(text).width + 36);
    const x = (w - width) / 2;
    ctx.fillStyle = '#101729ed';
    this.fillRounded(x, y, width, 34, 9);
    ctx.strokeStyle = '#58dfffa6';
    ctx.lineWidth = 1.5;
    this.strokeRounded(x, y, width, 34, 9);
    ctx.fillStyle = '#bafaff';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, y + 23, width - 20);
    ctx.restore();
  }

  /** Shared 4-tier presentation timing profile synced to the 2-wail (~2.0s) high-pitched detect alarm + real-time UI clocks. */
  private getOrbitalUiTiming(lead: import('../core/types').OrbitalStrike) {
    const isBarrage = lead.salvoCount > 1;
    const isFirst = lead.isFirstEncounter !== false;
    const detectDur = Math.max(0.5, lead.detectDuration ?? (isBarrage ? 2.72 : 2.65));
    // Center plate stays locked across BOTH siren wails and fades cleanly with the 2nd wail's reverb tail (~1.72s->2.00s)!
    const stampEnd = isBarrage ? (isFirst ? 1.98 : 1.92) : (isFirst ? 2.00 : 1.95);
    const pillStart = stampEnd - 0.16;
    const fullBannerEnd = isBarrage ? 2.45 : 2.25;
    const detectUiT = Math.max(lead.uiDetectSec ?? 0, Math.max(0, lead.elapsed + detectDur));
    const acquireUiT = Math.max(lead.uiAcquireSec ?? 0, Math.max(0, lead.elapsed));
    return { isBarrage, isFirst, detectDur, stampEnd, pillStart, fullBannerEnd, detectUiT, acquireUiT };
  }

  /**
   * Dedicated High-Urgency Damage Crisis Broadcast Strip:
   * Fires immediately on Orbital Strikes hitting the serpent, rapid >=3-segment losses (3.5s window),
   * or critical head core danger (<30% HP / OSP) without ever being swallowed by `firing` orbital beams!
   */
  private drawDamageCrisisBanner(engine: GameEngine, w: number, h: number): void {
    const crisis = engine.crisisBanner;
    if (!crisis || crisis.timer <= 0) return;
    const strikes = engine.combat.orbitalStrikes;
    // Defer only while the full top Orbital Beat-2 banner is actively occupying the top band;
    // inspect ALL non-firing strikes (not only strikes[0]) so mid-salvo crisis banners NEVER cover remaining countdown pills!
    const pendingStrikes = strikes.filter((s) => s.phase !== 'firing');
    let topOrbitalPillH = 0;
    if (pendingStrikes.length > 0) {
      const lead = strikes[0];
      const tm = this.getOrbitalUiTiming(lead);
      const anyActivePreFire = pendingStrikes.some((s) => s.elapsed >= 0);
      const anyDetecting = pendingStrikes.some((s) => s.elapsed < 0);
      if (anyActivePreFire && tm.acquireUiT < tm.fullBannerEnd) {
        return;
      }
      if (!anyActivePreFire && anyDetecting && tm.detectUiT >= tm.pillStart) {
        topOrbitalPillH = h > w ? 38 : 40;
      } else if (anyActivePreFire && tm.acquireUiT >= tm.fullBannerEnd) {
        topOrbitalPillH = 30;
      }
    }
    const ctx = this.ctx;
    const layout = this.getCombatHudLayout(w, h);
    const portrait = layout.portrait;
    const elapsed = crisis.age ?? (crisis.maxTimer - crisis.timer);
    const enterP = Math.min(1, elapsed / 0.14);
    const exitP = Math.min(1, crisis.timer / 0.28);
    const alpha = enterP * exitP;
    if (alpha <= 0.01) return;

    const baseY = topOrbitalPillH > 0
      ? layout.firstPillY + topOrbitalPillH + layout.pillGap
      : layout.firstPillY;
    const slideY = (1 - enterP) * -10;
    const y = baseY + slideY;
    const hBox = portrait ? 38 : 36;

    const palette = crisis.tone === 'block'
      ? { bg: 'rgba(8, 38, 56, 0.94)', border: '#38f8ff', accent: '#fde047', text: '#ecfeff', notch: '#0ea5e9' }
      : crisis.tone === 'warning'
        ? { bg: 'rgba(64, 24, 8, 0.95)', border: '#fb923c', accent: '#fde047', text: '#fff7ed', notch: '#ea580c' }
        : { bg: 'rgba(68, 8, 18, 0.96)', border: '#f87171', accent: '#ef4444', text: '#fff1f2', notch: '#dc2626' };

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${portrait ? 16 : 17.5}px system-ui, sans-serif`;
    const width = Math.min(w - 28, Math.max(240, ctx.measureText(crisis.text).width + 54));
    const x = (w - width) / 2;

    // Armored dark crisis pill with dual crimson/amber tactical chevron side notches
    ctx.fillStyle = palette.bg;
    this.fillRounded(x, y, width, hBox, 9);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2.2;
    this.strokeRounded(x, y, width, hBox, 9);

    ctx.fillStyle = palette.notch;
    ctx.fillRect(x + 7, y + 7, 5, hBox - 14);
    ctx.fillRect(x + width - 12, y + 7, 5, hBox - 14);

    ctx.fillStyle = palette.text;
    ctx.textAlign = 'center';
    ctx.fillText(crisis.text, w / 2, y + (portrait ? 24.5 : 23.5), width - 34);
    ctx.restore();
  }

  /**
   * Three-Stage Strategic Superweapon Broadcast (GPT P0+P1 Commercial Spec):
   * - Stage 1 (Early Detection, `elapsed < 0`, 0 ground reticles): Armored military threat ID plate at `0.315h`
   *   with 20px deep chamfers, 3 angled hazard stripes, same-source HD reticle emblem & gold `×3` count badge.
   * - Stage 1.5 (Suspense Breath Gap, `detectUiT >= pillStart`): 40px high-legibility tactical radar telemetry pill
   *   with custom rotating radar icon, full 0->100% progress bar, accurate `后瞄准` copy & 180ms handoff flash.
   * - Stage 2 (Target Acquisition, `elapsed >= 0`): Slimmed 136px full-width crimson-black scrolling hazard tapes
   *   with real-time duration cap (immune to 0.18x drag slow-mo!) -> retracts cleanly to accurate countdown pill.
   */
  private drawOrbitalStrategicAlert(
    strikes: readonly import('../core/types').OrbitalStrike[],
    w: number,
    h: number,
    nowSec: number,
    suppressFullBanner = false,
  ): void {
    const lead = strikes[0];
    if (!lead) return;
    const ctx = this.ctx;

    // 1. Restrained crisp impact flash (0.10s, 0.12 peak)
    let maxFlash = 0;
    let flashTheme = lead.theme;
    let anyImploding = false;
    let anyLocked = false;
    let anyPreFire = false;
    let anyDetecting = false;
    let minRemaining = Infinity;
    for (const s of strikes) {
      const fireAt = s.trackDuration + s.calibrateDuration + s.lockDuration + s.implosionDuration;
      if (s.phase === 'firing') {
        const fe = Math.max(s.fireVisualSec ?? 0, Math.max(0, s.elapsed - fireAt));
        if (fe < 0.10) {
          const a = (1 - fe / 0.10) * 0.12;
          if (a > maxFlash) { maxFlash = a; flashTheme = s.theme; }
        }
      } else if (s.elapsed >= 0) {
        anyPreFire = true;
        minRemaining = Math.min(minRemaining, Math.max(0, fireAt - s.elapsed));
        if (s.phase === 'implosion') anyImploding = true;
        if (s.phase === 'locked' || s.phase === 'implosion') anyLocked = true;
      } else {
        anyDetecting = true;
      }
    }
    if (maxFlash > 0.005) {
      const flashCol = flashTheme === 'cyber'
        ? `rgba(165, 243, 252, ${maxFlash.toFixed(3)})`
        : flashTheme === 'alien'
          ? `rgba(187, 247, 208, ${maxFlash.toFixed(3)})`
          : `rgba(255, 247, 214, ${maxFlash.toFixed(3)})`;
      ctx.save();
      ctx.fillStyle = flashCol;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (!anyPreFire && !anyDetecting) return;

    const layout = this.getCombatHudLayout(w, h);
    const compact = w < 640 || h > w;
    const pulse = 0.55 + 0.45 * Math.sin(nowSec * (anyImploding ? 26 : anyLocked ? 14 : anyPreFire ? 8 : 6));
    const tm = this.getOrbitalUiTiming(lead);
    const { isBarrage, detectDur, stampEnd, pillStart, fullBannerEnd, detectUiT, acquireUiT } = tm;
    const accent = lead.theme === 'cyber' ? '#38f8ff' : lead.theme === 'alien' ? '#4ade80' : '#fbbf24';
    const spKey: SpriteKey = lead.theme === 'cyber'
      ? 'hd_orbital_reticle_cyber'
      : lead.theme === 'alien'
        ? 'hd_orbital_reticle_alien'
        : 'hd_orbital_reticle_industrial';
    const reticleSp = spriteRegistry.get(spKey);

    ctx.save();

    // 2. Dramatic Crimson Perimeter Vignette (gentle during early detection -> escalates across lock & implosion)
    const vigPeak = anyImploding ? 0.34 : anyLocked ? 0.25 : anyPreFire ? 0.20 : 0.13;
    const vigEdge = vigPeak * (0.70 + pulse * 0.30);
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.26, w / 2, h / 2, Math.max(w, h) * 0.70);
    vig.addColorStop(0, 'rgba(220, 38, 38, 0)');
    vig.addColorStop(1, `rgba(220, 38, 38, ${vigEdge.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 3A. EARLY-WARNING DETECTION & SUSPENSE GAP (`elapsed < 0`, BEFORE ground reticles drop!)
    if (!anyPreFire && anyDetecting) {
      const toAcquire = Math.max(0, -lead.elapsed);

      if (!suppressFullBanner && detectUiT < stampEnd) {
        // Mechanical spring settle: 0-80ms 108%->98.5%, 80-150ms 98.5%->100%, last 260ms silky lift matching 2nd wail reverb tail!
        const enterAlpha = Math.min(1, detectUiT / 0.08);
        const exitRem = Math.max(0, stampEnd - detectUiT);
        const exitP = Math.min(1, exitRem / 0.26);
        const alpha = enterAlpha * exitP;
        let stampScale = 1;
        if (detectUiT < 0.08) {
          stampScale = 1.08 - (detectUiT / 0.08) * 0.095;
        } else if (detectUiT < 0.15) {
          stampScale = 0.985 + ((detectUiT - 0.08) / 0.07) * 0.015;
        } else if (exitP < 1) {
          stampScale = 0.97 + exitP * 0.03;
        }
        const exitLiftY = exitP < 1 ? -(1 - exitP) * 8 : 0;

        const boxW = Math.min(w - 28, compact ? 364 : 510);
        const boxH = compact ? 74 : 82;
        const rawCy = layout.detectionCenterY;
        const minCy = layout.hudBottomY + boxH / 2 + 22;
        const maxCy = layout.bottomControlsTop - boxH / 2 - 22;
        const cy = Math.max(minCy, Math.min(maxCy, rawCy)) + exitLiftY;
        const bx = -boxW / 2;
        const by = -boxH / 2;
        const cut = compact ? 15 : 20;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(w / 2, cy);
        ctx.scale(stampScale, stampScale);

        // Brief horizontal lock flash on initial 0.22s arrival
        if (detectUiT < 0.22) {
          const flashA = (1 - detectUiT / 0.22) * 0.34;
          const lg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
          lg.addColorStop(0, 'rgba(240, 68, 68, 0)');
          lg.addColorStop(0.5, `rgba(255, 188, 188, ${flashA.toFixed(3)})`);
          lg.addColorStop(1, 'rgba(240, 68, 68, 0)');
          ctx.fillStyle = lg;
          ctx.fillRect(-w / 2, -12, w, 24);
        }

        const tracePlate = () => {
          ctx.beginPath();
          ctx.moveTo(bx + cut, by);
          ctx.lineTo(bx + boxW, by);
          ctx.lineTo(bx + boxW, by + boxH - cut);
          ctx.lineTo(bx + boxW - cut, by + boxH);
          ctx.lineTo(bx, by + boxH);
          ctx.lineTo(bx, by + cut);
          ctx.closePath();
        };

        // Outer heavy industrial black structural frame (matches game's bold mecha outline style)
        tracePlate();
        ctx.strokeStyle = '#100b12';
        ctx.lineWidth = 7;
        ctx.lineJoin = 'miter';
        ctx.stroke();

        // Dark crimson armored plate fill + subtle 4% micro-scanlines + single narrow diagonal sheen sweep (160-420ms)
        tracePlate();
        const plateGrad = ctx.createLinearGradient(bx, by, bx + boxW, by);
        plateGrad.addColorStop(0, 'rgba(37, 7, 17, 0.95)');
        plateGrad.addColorStop(0.5, 'rgba(87, 13, 27, 0.96)');
        plateGrad.addColorStop(1, 'rgba(37, 7, 17, 0.95)');
        ctx.fillStyle = plateGrad;
        ctx.fill();

        ctx.save();
        tracePlate();
        ctx.clip();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        for (let sy = by + 4; sy < by + boxH; sy += 6) {
          ctx.fillRect(bx, sy, boxW, 1.5);
        }
        if (detectUiT >= 0.16 && detectUiT <= 0.42) {
          const sp = (detectUiT - 0.16) / 0.26;
          const sx = bx - 80 + sp * (boxW + 160);
          const sheen = ctx.createLinearGradient(sx - 36, by, sx + 36, by + boxH);
          sheen.addColorStop(0, 'rgba(255, 248, 243, 0)');
          sheen.addColorStop(0.5, 'rgba(255, 248, 243, 0.22)');
          sheen.addColorStop(1, 'rgba(255, 248, 243, 0)');
          ctx.fillStyle = sheen;
          ctx.beginPath();
          ctx.moveTo(sx - 18, by);
          ctx.lineTo(sx + 22, by);
          ctx.lineTo(sx - 8, by + boxH);
          ctx.lineTo(sx - 48, by + boxH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // Crisp 1.6px metallic crimson inner rim + top specular bevel line (rock-steady, zero binary flicker!)
        tracePlate();
        ctx.strokeStyle = '#f04444';
        ctx.lineWidth = 1.7;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 188, 188, 0.55)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(bx + cut + 4, by + 2.5);
        ctx.lineTo(bx + boxW - 6, by + 2.5);
        ctx.stroke();

        // Three angled industrial hazard chevrons on left & right: slide inward over 80-260ms, then gently breathe in sync with the 2 siren wails!
        const chevP = Math.min(1, Math.max(0, (detectUiT - 0.08) / 0.18));
        const chevShift = (1 - chevP) * 14;
        const wailCycle = (detectUiT * (isBarrage ? 1.04 : 1.00)) % 1.0;
        const wailGlow = Math.sin(wailCycle * Math.PI);
        const drawSideChevrons = (startX: number, dir: 1 | -1) => {
          ctx.save();
          ctx.fillStyle = wailGlow > 0.72 ? '#ff8b8b' : '#f04444';
          ctx.globalAlpha = 0.35 + chevP * (0.45 + 0.20 * wailGlow);
          const chH = compact ? 11 : 13;
          const gap = compact ? 15 : 17;
          const topY = -gap - chH / 2;
          for (let k = 0; k < 3; k += 1) {
            const x0 = startX - dir * chevShift;
            const y0 = topY + k * gap;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x0 + dir * 7, y0);
            ctx.lineTo(x0 + dir * 13, y0 + chH);
            ctx.lineTo(x0 + dir * 6, y0 + chH);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        };
        drawSideChevrons(bx + (compact ? 14 : 18), 1);
        drawSideChevrons(bx + boxW - (compact ? 14 : 18), -1);

        // Left same-source HD orbital reticle emblem inside dark octagonal socket (replaces plain ☠!)
        const embSize = compact ? 34 : 38;
        const embCx = bx + (compact ? 56 : 68);
        ctx.fillStyle = '#100b12';
        this.fillRounded(embCx - embSize / 2 - 4, -embSize / 2 - 4, embSize + 8, embSize + 8, 8);
        ctx.strokeStyle = 'rgba(240, 68, 68, 0.72)';
        ctx.lineWidth = 1.3;
        this.strokeRounded(embCx - embSize / 2 - 4, -embSize / 2 - 4, embSize + 8, embSize + 8, 8);
        if (reticleSp) {
          ctx.save();
          ctx.translate(embCx, 0);
          ctx.rotate(nowSec * 1.3);
          ctx.drawImage(reticleSp, -embSize / 2, -embSize / 2, embSize, embSize);
          ctx.restore();
        }

        // Right independent golden `×N` threat count badge for saturation barrages
        const rightReserve = isBarrage ? (compact ? 64 : 84) : (compact ? 30 : 38);
        if (isBarrage) {
          const badgeCx = bx + boxW - (compact ? 48 : 60);
          ctx.save();
          ctx.textAlign = 'center';
          ctx.font = `italic 900 ${compact ? 24 : 30}px system-ui, sans-serif`;
          ctx.strokeStyle = '#100b12';
          ctx.lineWidth = 4;
          ctx.strokeText(`×${lead.salvoCount}`, badgeCx, compact ? 9 : 11);
          ctx.fillStyle = '#ffcc56';
          ctx.fillText(`×${lead.salvoCount}`, badgeCx, compact ? 9 : 11);
          ctx.restore();
        }

        // Crisp title + concise tactical subtitle
        const textLeft = embCx + embSize / 2 + (compact ? 12 : 16);
        const textMaxW = (bx + boxW - rightReserve) - textLeft;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff8f3';
        ctx.font = `italic 900 ${compact ? 21 : 28}px system-ui, sans-serif`;
        ctx.fillText(
          isBarrage ? '侦测到高轨饱和打击' : '侦测到在途天基打击',
          textLeft,
          by + (compact ? 35 : 41),
          textMaxW,
        );

        ctx.fillStyle = '#ffbcbc';
        ctx.font = `800 ${compact ? 12 : 13.5}px system-ui, sans-serif`;
        ctx.fillText(
          isBarrage ? 'ORBITAL BARRAGE // 提前预警 · 准备规避' : 'ORBITAL WARNING // 提前预警 · 准备规避',
          textLeft,
          by + (compact ? 57 : 65),
          textMaxW,
        );
        ctx.restore();
      }

      // 3A-2. High-Legibility 40px Tactical Radar Telemetry Pill (`detectUiT >= pillStart`) with 180ms handoff!
      if (detectUiT >= pillStart) {
        const pillAlpha = Math.min(1, (detectUiT - pillStart) / 0.16);
        const handoff = Math.min(1, Math.max(0, (0.18 - toAcquire) / 0.18));
        const pillW = compact ? 278 : 326;
        const pillH = compact ? 38 : 40;
        const px = (w - pillW) / 2;
        const py = layout.firstPillY;
        // Full 0% -> 100% progress from pill appearance to ground targeting!
        const pillSpan = Math.max(0.25, detectDur - pillStart);
        const prog = Math.min(1, Math.max(0, (detectDur - toAcquire - pillStart) / pillSpan));
        const borderCol = handoff > 0.45 ? '#f04444' : '#f5b942';

        ctx.save();
        ctx.globalAlpha = pillAlpha;

        // 180ms continuous handoff: dual short crimson hazard tabs expand outward right before Beat-2 tapes slam in!
        if (handoff > 0.02) {
          const wingW = handoff * (compact ? 42 : 76);
          ctx.fillStyle = `rgba(240, 68, 68, ${(0.35 + handoff * 0.55).toFixed(3)})`;
          ctx.fillRect(px - wingW - 4, py + pillH / 2 - 4, wingW, 8);
          ctx.fillRect(px + pillW + 4, py + pillH / 2 - 4, wingW, 8);
        }

        // Bold industrial black outline + #100f17 95% tactical chassis + steady amber/crimson rim
        ctx.strokeStyle = '#09080d';
        ctx.lineWidth = 4;
        this.strokeRounded(px, py, pillW, pillH, 10);
        ctx.fillStyle = handoff > 0.45 ? 'rgba(42, 10, 18, 0.96)' : 'rgba(16, 15, 23, 0.95)';
        this.fillRounded(px, py, pillW, pillH, 10);
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 1.7;
        this.strokeRounded(px, py, pillW, pillH, 10);

        // Custom 22px Tactical Radar Icon (NO unreliable emoji!) — concentric rings + rotating sweep wedge (1.2s period)
        const rCx = px + 24;
        const rCy = py + pillH / 2 - 1;
        const rRad = 10.5;
        ctx.save();
        ctx.translate(rCx, rCy);
        ctx.fillStyle = 'rgba(10, 10, 16, 0.95)';
        ctx.beginPath();
        ctx.arc(0, 0, rRad, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.strokeStyle = handoff > 0.45 ? 'rgba(240, 68, 68, 0.45)' : 'rgba(245, 185, 66, 0.45)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(0, 0, rRad * 0.52, 0, Math.PI * 2);
        ctx.stroke();
        const sweepAng = nowSec * ((Math.PI * 2) / 1.2) * (1 + handoff * 1.4);
        ctx.fillStyle = handoff > 0.45 ? 'rgba(240, 68, 68, 0.50)' : 'rgba(245, 185, 66, 0.48)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rRad - 1, sweepAng - 0.85, sweepAng);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff8f3';
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // High-contrast 3-part hierarchy: Label (15px) + Gold Countdown (19px) + Accurate `后瞄准` (14px)
        const baseTextY = py + (compact ? 23 : 24);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fff8f3';
        ctx.font = `900 ${compact ? 14 : 15}px system-ui, sans-serif`;
        const leftLabel = isBarrage ? `高轨齐射 ×${lead.salvoCount}` : '轨道炮调姿';
        ctx.fillText(leftLabel, px + 44, baseTextY);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = `800 ${compact ? 13 : 14}px system-ui, sans-serif`;
        ctx.fillText('后瞄准', px + pillW - 14, baseTextY);
        const suffixW = ctx.measureText('后瞄准').width;

        ctx.fillStyle = handoff > 0.45 ? '#fca5a5' : '#ffcc56';
        ctx.font = `italic 900 ${compact ? 17.5 : 19}px system-ui, sans-serif`;
        ctx.fillText(`${toAcquire.toFixed(1)}s`, px + pillW - 18 - suffixW, baseTextY + 0.5);

        // Full 0% -> 100% 3.5px scan progress bar along bottom edge
        const barX = px + 10;
        const barWFull = pillW - 20;
        const barY = py + pillH - 5.5;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(barX, barY, barWFull, 3.5);
        ctx.fillStyle = borderCol;
        ctx.fillRect(barX, barY, Math.max(0, barWFull * prog), 3.5);

        ctx.restore();
      }

      ctx.restore();
      return;
    }

    // 3B. ACTIVE TARGET ACQUISITION & ORIGINAL FULL-WIDTH HAZARD BANNER (`elapsed >= 0`, ground reticles live!)
    //     Preserves original thick 174px dual-ticker crimson-black hazard tapes + armored weapon card!
    if (!suppressFullBanner && acquireUiT < fullBannerEnd) {
      const enterP = Math.min(1, acquireUiT / 0.22);
      const exitP = Math.min(1, Math.max(0, fullBannerEnd - acquireUiT) / 0.30);
      const alpha = enterP * exitP;
      const slideOff = (1 - enterP) * -34 + (1 - exitP) * 26;

      const tapeH = compact ? 22 : 26;
      const bandH = compact ? 106 : 122;
      const totalH = tapeH * 2 + bandH;
      const topTapeY = layout.portrait
        ? Math.max(layout.hudBottomY + 16, Math.min(layout.bottomControlsTop - totalH - 16, layout.strategicTopY))
        : 102 + this.safeArea.top;
      const bandY = topTapeY + tapeH;
      const botTapeY = bandY + bandH;

      ctx.globalAlpha = alpha;

      // Full-screen atmospheric dark-crimson band between the two 100%-width warning tapes
      const bandGrad = ctx.createLinearGradient(0, bandY, w, bandY);
      bandGrad.addColorStop(0, 'rgba(18, 3, 8, 0.72)');
      bandGrad.addColorStop(0.25, 'rgba(58, 7, 18, 0.86)');
      bandGrad.addColorStop(0.5, 'rgba(76, 8, 22, 0.90)');
      bandGrad.addColorStop(0.75, 'rgba(58, 7, 18, 0.86)');
      bandGrad.addColorStop(1, 'rgba(18, 3, 8, 0.72)');
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, bandY, w, bandH);

      // Full-width (0 -> w) high-urgency crimson-black scrolling hazard tapes with centered alert ticker!
      const drawFullCrimsonTape = (ty: number, dir: number) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, ty, w, tapeH);
        ctx.clip();
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(0, ty, w, tapeH);
        ctx.fillStyle = '#09090b';
        const stripeW = 24;
        const shift = ((nowSec * 170 * dir) % (stripeW * 2) + stripeW * 2) % (stripeW * 2);
        for (let x = -stripeW * 3 + shift; x < w + stripeW * 3; x += stripeW * 2) {
          ctx.beginPath();
          ctx.moveTo(x, ty);
          ctx.lineTo(x + stripeW, ty);
          ctx.lineTo(x + stripeW - 14, ty + tapeH);
          ctx.lineTo(x - 14, ty + tapeH);
          ctx.closePath();
          ctx.fill();
        }
        const ticker = isBarrage
          ? '☠ CODE RED // HIGH-ORBIT SATURATION BARRAGE // 最高级别天基饱和齐射 ☠'
          : '☠ CODE RED // HIGH-ORBIT SUPERWEAPON LOCKED // 最高级别天基轨道打击 ☠';
        ctx.font = `900 ${compact ? 11 : 12.5}px system-ui, sans-serif`;
        const pillW = Math.min(w - 24, ctx.measureText(ticker).width + 28);
        ctx.fillStyle = 'rgba(12, 3, 7, 0.94)';
        ctx.fillRect((w - pillW) / 2, ty + 2, pillW, tapeH - 4);
        ctx.strokeStyle = 'rgba(252, 165, 165, 0.85)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect((w - pillW) / 2, ty + 2, pillW, tapeH - 4);
        ctx.fillStyle = '#fef2f2';
        ctx.textAlign = 'center';
        ctx.fillText(ticker, w / 2, ty + tapeH * 0.72, pillW - 12);
        ctx.restore();
      };

      drawFullCrimsonTape(topTapeY, 1);
      drawFullCrimsonTape(botTapeY, -1);

      // Armored Central Strategic Threat Card (original full visual weight + anti-squeeze portrait card width!)
      const cardW = Math.min(w - 24, compact ? 404 : 620);
      const cardH = bandH - 16;
      const cardX = (w - cardW) / 2 + slideOff;
      const cardY = bandY + 8;

      ctx.fillStyle = 'rgba(14, 5, 12, 0.94)';
      this.fillRounded(cardX, cardY, cardW, cardH, 12);
      ctx.strokeStyle = pulse > 0.65 ? '#fca5a5' : '#ef4444';
      ctx.lineWidth = 2.4;
      this.strokeRounded(cardX, cardY, cardW, cardH, 12);

      // Left tactical scanner frame with rotating HD Orbital Reticle emblem + scanline
      const embBox = compact ? 64 : 80;
      const embX = cardX + 12;
      const embY = cardY + (cardH - embBox) / 2;
      ctx.fillStyle = 'rgba(46, 8, 18, 0.92)';
      this.fillRounded(embX, embY, embBox, embBox, 9);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.75)';
      ctx.lineWidth = 1.6;
      this.strokeRounded(embX, embY, embBox, embBox, 9);

      if (reticleSp) {
        ctx.save();
        ctx.translate(embX + embBox / 2, embY + embBox / 2);
        ctx.rotate(nowSec * 1.9);
        const s = embBox * 0.84;
        ctx.drawImage(reticleSp, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
      const scanY = embY + 4 + ((nowSec * 62) % (embBox - 8));
      ctx.fillStyle = 'rgba(248, 113, 113, 0.45)';
      ctx.fillRect(embX + 3, scanY, embBox - 6, 2);

      // Right live T-minus doomsday countdown box
      const timerW = compact ? 74 : 108;
      const timerH = compact ? 54 : 66;
      const timerX = cardX + cardW - timerW - 12;
      const timerY = cardY + (cardH - timerH) / 2;
      ctx.fillStyle = 'rgba(127, 29, 29, 0.72)';
      this.fillRounded(timerX, timerY, timerW, timerH, 9);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.8;
      this.strokeRounded(timerX, timerY, timerW, timerH, 9);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fecaca';
      ctx.font = `800 ${compact ? 10 : 11.5}px system-ui, sans-serif`;
      ctx.fillText('打击倒计时', timerX + timerW / 2, timerY + (compact ? 18 : 22));
      ctx.fillStyle = '#ffffff';
      ctx.font = `italic 900 ${compact ? 20 : 26}px system-ui, sans-serif`;
      ctx.fillText(`${minRemaining.toFixed(1)}s`, timerX + timerW / 2, timerY + (compact ? 43 : 52));

      // Center strategic callsign, bold title & crisp survival cue (anti-squeeze short copy on narrow portrait)
      const tx = embX + embBox + (compact ? 10 : 14);
      const tMax = Math.max(120, timerX - tx - (compact ? 10 : 12));
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fca5a5';
      ctx.font = `800 ${compact ? 11.5 : 12}px system-ui, sans-serif`;
      ctx.fillText(
        isBarrage
          ? (compact ? `CODE RED // 齐射编队 ×${lead.salvoCount}` : `ORBITAL CODE RED // 齐射编队 ×${lead.salvoCount}`)
          : (compact ? 'CODE RED // 最高危轨道武器' : 'ORBITAL CODE RED // 最高危轨道武器'),
        tx,
        cardY + (compact ? 22 : 26),
        tMax,
      );

      const title = isBarrage
        ? (lead.theme === 'cyber' ? `量子轨道齐射 ×${lead.salvoCount}` : lead.theme === 'alien' ? `虚空湮灭齐射 ×${lead.salvoCount}` : `宙斯天基齐射 ×${lead.salvoCount}`)
        : (lead.theme === 'cyber' ? '量子轨道离子炮' : lead.theme === 'alien' ? '虚空母巢湮灭柱' : '宙斯天基轨道炮');
      ctx.fillStyle = '#ffffff';
      ctx.font = `italic 900 ${compact ? 22 : 28}px system-ui, sans-serif`;
      ctx.fillText(title, tx, cardY + (compact ? 50 : 58), tMax);

      ctx.fillStyle = accent;
      ctx.font = `800 ${compact ? 14 : 13.5}px system-ui, sans-serif`;
      ctx.fillText(
        isBarrage
          ? (tMax < 235 ? '多点锁定 · 沿安全通道撤离！' : '高轨卫星正在多点校准 · 沿安全通道撤离红圈！')
          : (tMax < 235 ? '主炮锁定 · 迅速撤离红圈！' : '高轨主炮正在锁定坐标 · 迅速规避红色核心区！'),
        tx,
        cardY + (compact ? 75 : 86),
        tMax,
      );
    } else if (minRemaining < Infinity && (suppressFullBanner || acquireUiT >= fullBannerEnd)) {
      // 4. Compact persistent top countdown pill after the main banner retracts (original style, unified firstPillY!)
      const pillW = compact ? 186 : 210;
      const pillH = 30;
      const px = (w - pillW) / 2;
      const py = layout.firstPillY;
      ctx.fillStyle = anyImploding ? 'rgba(127, 29, 29, 0.94)' : 'rgba(24, 10, 18, 0.88)';
      this.fillRounded(px, py, pillW, pillH, 10);
      ctx.strokeStyle = anyImploding ? '#ffffff' : '#f87171';
      ctx.lineWidth = anyImploding ? 2.2 : 1.6;
      this.strokeRounded(px, py, pillW, pillH, 10);
      ctx.textAlign = 'center';
      ctx.fillStyle = anyImploding ? '#ffffff' : '#fecaca';
      ctx.font = '900 13.5px system-ui, sans-serif';
      const label = isBarrage
        ? `⚠ 天基齐射 ×${lead.salvoCount} · ${minRemaining.toFixed(1)}s`
        : `⚠ 天基打击 · ${minRemaining.toFixed(1)}s`;
      ctx.fillText(label, w / 2, py + 20, pillW - 14);
    }

    ctx.restore();
  }

  /** Non-intrusive live interactive first-run tutorial overlay (3 crisp steps, zero blocking walls!) */
  private drawTutorialGuide(engine: GameEngine, w: number, h: number): void {
    const step = engine.tutorialStep;
    if (step >= 3) return;
    const ctx = this.ctx;
    const msg = step === 0
      ? '1/3  拖动发光核心，插入蛇身缝隙'
      : step === 1
        ? '2/3  同色 3 连升 ★2 · 同星异色相邻混色炼金'
        : '3/3  划屏控摇杆躲天基炮 · 点目标集火或冲刺加速';
    const skipLabel = step === 2 ? '完成' : '跳过';
    const layout = this.getCombatHudLayout(w, h);
    const y = layout.firstPillY;
    const barW = Math.min(w - 40, step === 0 ? 516 : 680);
    const barH = 56;
    const x = (w - barW) / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 19, 36, 0.92)';
    this.fillRounded(x, y, barW, barH, 12);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.2;
    this.strokeRounded(x, y, barW, barH, 12);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fef08a';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.fillText(msg, x + 16, y + 36, barW - 114);

    const btnW = 80;
    const btnH = 40;
    const bx = x + barW - btnW - 8;
    const by = y + (barH - btnH) / 2;
    ctx.fillStyle = '#334155';
    this.fillRounded(bx, by, btnW, btnH, 7);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    this.strokeRounded(bx, by, btnW, btnH, 7);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.fillText(skipLabel, bx + btnW / 2, by + 27);
    this.hitRects.push({ id: 'skip_tutorial', x: bx - 4, y: by - 4, w: btnW + 8, h: btnH + 8 });
    ctx.restore();
  }

  private drawBottomControls(engine: GameEngine, w: number, h: number): void {
    const ctx = this.ctx;
    const portrait = h > w;
    const s = engine.serpent;
    const nowSec = engine.elapsedSec;
    const active = s.isBoosting;
    const cooling = s.boostCooldown > 0 && !active;

    // Detect 0ms boost activation & cooldown-ready pop transitions for crisp thumb feedback
    if (active && !this.wasBoosting) {
      this.boostTriggerAt = nowSec;
    }
    if (!cooling && !active && this.wasBoostCooling) {
      this.boostReadyAt = nowSec;
    }
    this.wasBoosting = active;
    this.wasBoostCooling = cooling;

    // Portrait mobile ergonomics (Thumb Comfort Arc): lift Boost & Quick-Dock out of the cramped bottom-right corner
    // into the right thumb's natural resting arc, well clear of full-screen rounded corners & gesture bar!
    const boostR = portrait ? 36 : 27;
    const x = portrait ? w - 72 - this.safeArea.right : w - 52 - this.safeArea.right;
    const y = portrait ? h - 145 - this.safeArea.bottom : h - 54 - this.safeArea.bottom;
    const hpY = portrait ? h - 62 - this.safeArea.bottom : y;

    const triggerElapsed = nowSec - this.boostTriggerAt;
    const readyElapsed = nowSec - this.boostReadyAt;
    let btnScale = 1;
    if (triggerElapsed >= 0 && triggerElapsed < 0.24) {
      // Snappy tactile press -> elastic rebound pop (0ms instant acknowledgement!)
      const t = triggerElapsed / 0.24;
      btnScale = t < 0.3 ? 0.86 + (t / 0.3) * 0.28 : 1.14 - ((t - 0.3) / 0.7) * 0.14;
    } else if (active) {
      btnScale = 1.03 + 0.035 * Math.sin(nowSec * 16);
    } else if (readyElapsed >= 0 && readyElapsed < 0.28) {
      const t = readyElapsed / 0.28;
      btnScale = 1 + 0.14 * Math.sin(t * Math.PI);
    }

    ctx.save();
    ctx.translate(x, y);

    // Expanding shockwave ripple on instant boost trigger OR cooldown completion
    if (triggerElapsed >= 0 && triggerElapsed < 0.42) {
      const p = triggerElapsed / 0.42;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(125, 211, 252, ${(1 - p) * 0.92})`;
      ctx.lineWidth = (1 - p) * 7 + 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, boostR * (1 + p * 0.85), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (readyElapsed >= 0 && readyElapsed < 0.45) {
      const p = readyElapsed / 0.45;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - p) * 0.9})`;
      ctx.lineWidth = (1 - p) * 6 + 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, boostR * (1 + p * 0.7), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active electric aura behind button during entire boost duration
    if (active) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const aura = ctx.createRadialGradient(0, 0, boostR * 0.7, 0, 0, boostR * 1.48);
      aura.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
      aura.addColorStop(0.65, 'rgba(34, 211, 238, 0.22)');
      aura.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, boostR * 1.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.scale(btnScale, btnScale);
    const glass = ctx.createLinearGradient(0, -boostR, 0, boostR);
    if (active) {
      glass.addColorStop(0, '#ecfefff5');
      glass.addColorStop(0.45, '#38bdf8f2');
      glass.addColorStop(1, '#0369a1f2');
    } else if (cooling) {
      glass.addColorStop(0, '#475569c4');
      glass.addColorStop(0.5, '#1e293be0');
      glass.addColorStop(1, '#0f172af0');
    } else {
      glass.addColorStop(0, '#fff3a3ee');
      glass.addColorStop(0.48, '#ffb000e8');
      glass.addColorStop(1, '#ed5202de');
    }
    ctx.beginPath(); ctx.arc(0, 0, boostR, 0, Math.PI * 2);
    ctx.fillStyle = glass; ctx.fill();

    // Cooldown radial dark sweep mask + leading edge
    if (cooling) {
      const remRatio = Math.max(0, Math.min(1, s.boostCooldown / Math.max(0.1, s.boostMaxCooldown)));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, boostR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remRatio);
      ctx.closePath();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
      ctx.fill();
      ctx.restore();
    }

    ctx.strokeStyle = INK; ctx.lineWidth = portrait ? 6.5 : 6; ctx.stroke();
    ctx.strokeStyle = active ? '#e0f2fe' : cooling ? '#94a3b8' : '#fff';
    ctx.lineWidth = portrait ? 3.2 : 3; ctx.stroke();

    if (active) {
      // Bright depleting active-duration ring around the orb so player sees remaining boost time at a glance!
      const remFrac = Math.max(0, Math.min(1, s.boostTimer / Math.max(0.1, s.boostDuration)));
      ctx.beginPath();
      ctx.arc(0, 0, boostR + 2.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remFrac);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = portrait ? 6 : 5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Bold live remaining boost countdown (e.g. "2.1s") + faint rushing chevrons behind
      ctx.textAlign = 'center';
      ctx.font = `900 ${portrait ? 22 : 17}px system-ui`;
      ctx.strokeStyle = '#082f49';
      ctx.lineWidth = 4.5;
      const remTxt = s.boostTimer >= 0.95 ? `${s.boostTimer.toFixed(1)}s` : `${s.boostTimer.toFixed(1)}`;
      ctx.strokeText(remTxt, 0, portrait ? 8 : 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(remTxt, 0, portrait ? 8 : 6);
    } else if (cooling) {
      const readyFrac = Math.max(0, Math.min(1, 1 - s.boostCooldown / Math.max(0.1, s.boostMaxCooldown)));
      ctx.beginPath();
      ctx.arc(0, 0, boostR + 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * readyFrac);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = portrait ? 5.5 : 5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = `900 ${portrait ? 23 : 19}px system-ui`;
      ctx.fillStyle = '#e2e8f0';
      const cdTxt = s.boostCooldown < 3 ? `${s.boostCooldown.toFixed(1)}s` : `${Math.ceil(s.boostCooldown)}s`;
      ctx.fillText(cdTxt, 0, portrait ? 8 : 7);
    } else {
      const k = portrait ? 1.24 : 1;
      ctx.fillStyle = '#fff';
      ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 4 * k;
      for (const dx of [-14, 1]) {
        ctx.beginPath(); ctx.moveTo(dx * k, -12 * k); ctx.lineTo((dx + 8) * k, -12 * k); ctx.lineTo((dx + 17) * k, 0);
        ctx.lineTo((dx + 8) * k, 12 * k); ctx.lineTo(dx * k, 12 * k); ctx.lineTo((dx + 8) * k, 0); ctx.closePath();
        ctx.stroke(); ctx.fill();
      }
    }
    ctx.restore();

    if (portrait) {
      ctx.textAlign = 'center';
      ctx.font = '900 14px system-ui';
      ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineWidth = 5.5;
      const lbl = active ? '冲刺中!' : cooling ? '充能中' : '冲刺加速';
      ctx.strokeText(lbl, 0, boostR + 21);
      ctx.fillStyle = active ? '#67e8f9' : cooling ? '#94a3b8' : '#fef08a';
      ctx.fillText(lbl, 0, boostR + 21);
    }
    ctx.restore();
    const hp = s.headCoreHp / s.headCoreMaxHp;
    const shield = s.getHeadShieldSummary();
    const hasHeadShield = shield.hp > 0;
    const hasHeadSuppress = s.headHealSuppressTimer > 0;
    const left = 22 + this.safeArea.left;
    const color = headBarColor(engine);
    const barW = 236;
    const hpScale = portrait ? 1.17 : 1;
    ctx.save();
    ctx.translate(left, hpY);
    ctx.scale(hpScale, hpScale);
    ctx.translate(-left, -hpY);
    ctx.fillStyle = '#101c2ded'; this.fillRounded(left, hpY - 30, barW, 60, 12);
    ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.font = '900 18px system-ui';
    const status = engine.ospGrace > 0 ? '保护' : hp < 0.25 ? '危急' : hp <= 0.5 ? '坚韧' : '头甲';
    const hpText = `${status} ${Math.ceil(s.headCoreHp)}/${s.headCoreMaxHp}`;
    ctx.fillText(hpText, left + 12, hpY - 4, barW - (hasHeadShield || hasHeadSuppress ? 82 : 24));
    if (hasHeadSuppress && !hasHeadShield) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.34)';
      this.fillRounded(left + barW - 54, hpY - 22, 44, 20, 7);
      ctx.fillStyle = '#e9d5ff';
      ctx.font = '900 12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('减疗', left + barW - 32, hpY - 8);
    } else if (hasHeadShield) {
      // Crisp cyan vector shield pill (avoids monochrome system emoji outlines!)
      const spW = 64;
      const spX = left + barW - spW - 10;
      const spY = hpY - 22;
      ctx.fillStyle = 'rgba(14, 116, 144, 0.42)';
      this.fillRounded(spX, spY, spW, 20, 7);
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 1.4;
      this.strokeRounded(spX, spY, spW, 20, 7);
      // Mini vector shield crest
      ctx.fillStyle = '#38e8ff';
      ctx.beginPath();
      ctx.moveTo(spX + 12, spY + 4);
      ctx.lineTo(spX + 18, spY + 6.5);
      ctx.lineTo(spX + 17, spY + 13);
      ctx.lineTo(spX + 12, spY + 16.5);
      ctx.lineTo(spX + 7, spY + 13);
      ctx.lineTo(spX + 6, spY + 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#cffafe';
      ctx.font = '900 12.5px system-ui';
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.ceil(shield.hp)}`, spX + 22, spY + 14.5, spW - 25);
    }
    const innerW = barW - 24;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(left + 12, hpY + 6, innerW, 10);
    ctx.fillStyle = color;
    ctx.fillRect(left + 12, hpY + 6, innerW * Math.max(0, hp), 10);
    // Dedicated cyan Head Shield bar right below HP bar so players always know if Head can tank Orbital Core!
    if (hasHeadShield) {
      const shieldRatio = Math.min(1, shield.hp / shield.maxHp);
      ctx.fillStyle = '#38e8ff';
      ctx.fillRect(left + 12, hpY + 18, innerW * shieldRatio, 5);
    }
    if (engine.ospGrace > 0) {
      ctx.strokeStyle = color; ctx.lineWidth = 4; this.strokeRounded(left, hpY - 30, barW, 60, 12);
    } else if (hasHeadShield) {
      ctx.strokeStyle = '#38e8ff'; ctx.lineWidth = 2.4; this.strokeRounded(left, hpY - 30, barW, 60, 12);
    } else if (hasHeadSuppress) {
      ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 2.4; this.strokeRounded(left, hpY - 30, barW, 60, 12);
    }
    ctx.restore();
    const count = engine.airdrops.length - engine.rewardDrops.ambientCount;
    if (count && !engine.drag && !engine.serpentCollapseTimer) {
      const label = engine.quickDockActive ? '装配中' : '一键装配';
      const pw = portrait ? 204 : 168, ph = portrait ? 64 : 48;
      const dockX = portrait ? w - 26 - this.safeArea.right - pw : x + 34 - pw;
      const dockY = portrait ? y - boostR - 22 - ph : y - ph - 54;
      this.addButton('quick_dock', dockX, dockY, pw, ph, label + ' ×' + count, '#14b8a6', '#115e59', '#fff', portrait ? 25 : 20);
    }
    if (s.overdriveTimer > 0) {
      // Dynamically center Overdrive pill cleanly clear of Head HP bar and Boost orb
      const leftBound = left + barW * hpScale + 10;
      const rightBound = portrait ? w - 26 - this.safeArea.right : x - 44;
      const availW = Math.max(136, rightBound - leftBound);
      const odW = Math.min(220, availW);
      const odCx = leftBound + availW / 2;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `900 ${odW < 185 ? 16 : 19}px system-ui`;
      ctx.fillStyle = INK;
      this.fillRounded(odCx - odW / 2, hpY - 20, odW, 40, 12);
      ctx.fillStyle = '#fde047';
      ctx.fillText('超载  +35%   ' + Math.ceil(s.overdriveTimer) + 's', odCx, hpY + 7, odW - 14);
      ctx.restore();
    }
    const hitR = portrait ? 52 : 40;
    this.hitRects.push({ id: 'boost', x: x - hitR, y: y - hitR, w: hitR * 2, h: hitR * 2 });
  }

  /**
   * Native Heavy-Ink Armored Mecha Floating Virtual Joystick:
   * Matches the game's bold INK outlines, glossy metallic-glass gradient caps (same craft as the Boost orb & pods),
   * cardinal armored bezel ticks, and directional energy wedge — zero thin wireframe look, zero shadowBlur!
   */
  private drawTouchJoystick(engine: GameEngine): void {
    const joy = engine.touchJoystick;
    if (!joy?.active || !joy.everEngaged) return;
    const ctx = this.ctx;
    const isOverride = engine.controlMode === 'auto_cruise';
    const r = joy.radius;
    const ang = Math.atan2(joy.dirY, joy.dirX);
    const pal = isOverride
      ? {
          arc: '#38e8ff',
          wedge: 'rgba(56, 232, 255, 0.28)',
          rim: '#7dd3fc',
          capTop: '#e0f7ff',
          capMid: '#22c7f0',
          capBot: '#075985',
          core: '#ecfeff',
        }
      : {
          arc: '#ffb81c',
          wedge: 'rgba(255, 184, 28, 0.30)',
          rim: '#fde68a',
          capTop: '#fff5b8',
          capMid: '#ffb000',
          capBot: '#c2410c',
          core: '#ffffff',
        };

    ctx.save();

    // 1. Armored translucent steel-glass socket base with heavy game-native INK outer border
    const baseGrad = ctx.createRadialGradient(joy.originX, joy.originY - r * 0.25, r * 0.12, joy.originX, joy.originY, r);
    baseGrad.addColorStop(0, 'rgba(30, 41, 59, 0.44)');
    baseGrad.addColorStop(0.74, 'rgba(15, 23, 42, 0.62)');
    baseGrad.addColorStop(1, 'rgba(9, 13, 24, 0.78)');
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, r, 0, Math.PI * 2);
    ctx.fillStyle = baseGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(9, 13, 22, 0.88)';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // Inner metallic bezel ring + recessed socket ring
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, r - 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(joy.originX, joy.originY, r * 0.42, 0, Math.PI * 2);
    ctx.stroke();

    // 4 cardinal armored bezel notches (N / E / S / W) for crisp industrial gamepad silhouette
    for (let k = 0; k < 4; k += 1) {
      const a = k * (Math.PI / 2);
      ctx.save();
      ctx.translate(joy.originX + Math.cos(a) * (r - 1.5), joy.originY + Math.sin(a) * (r - 1.5));
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.strokeStyle = 'rgba(9, 13, 22, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-4.5, -2.6, 7.5, 5.2);
      ctx.strokeRect(-4.5, -2.6, 7.5, 5.2);
      ctx.restore();
    }

    // 2. Soft energy cone wedge + bold illuminated rim arc showing live steering thrust
    if (joy.magnitude > 0.08) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(joy.originX, joy.originY);
      ctx.arc(joy.originX, joy.originY, r - 4, ang - 0.56, ang + 0.56);
      ctx.closePath();
      ctx.fillStyle = pal.wedge;
      ctx.fill();

      ctx.strokeStyle = 'rgba(9, 13, 22, 0.85)';
      ctx.lineWidth = 7.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(joy.originX, joy.originY, r - 2, ang - 0.52, ang + 0.52);
      ctx.stroke();

      ctx.strokeStyle = pal.arc;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(joy.originX, joy.originY, r - 2, ang - 0.52, ang + 0.52);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Chunky 3D Glossy Armored Mecha Thumb Cap (same glossy gradient + heavy INK + white rim craft as Boost orb!)
    const knobR = Math.round(r * 0.42);
    // Grounded offset dark shadow ring
    ctx.fillStyle = 'rgba(9, 13, 22, 0.50)';
    ctx.beginPath();
    ctx.arc(joy.knobX, joy.knobY + 3.5, knobR + 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(joy.knobX, joy.knobY);
    const capGrad = ctx.createLinearGradient(0, -knobR, 0, knobR);
    capGrad.addColorStop(0, pal.capTop);
    capGrad.addColorStop(0.46, pal.capMid);
    capGrad.addColorStop(1, pal.capBot);
    ctx.beginPath();
    ctx.arc(0, 0, knobR, 0, Math.PI * 2);
    ctx.fillStyle = capGrad;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, knobR - 2.6, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle upper glass specular crescent
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, -knobR * 0.42, knobR * 0.54, knobR * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bold dark-outlined white directional chevron inside the cap (identical line craft to Boost >> arrows!)
    ctx.rotate(joy.magnitude > 0.08 ? ang : 0);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.8;
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-4.5, -8.5);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-4.5, 8.5);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  /** Draws a crisp 1:1 in-game Bespoke Per-Serpent HD Core Pod + Turret unit inside UI blueprints and weapon cards */
  drawCoreUnit(cx: number, cy: number, size: number, color: CoreColor, alpha = 1, skin: ThemeId = 'industrial'): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    const pod = spriteRegistry.get(getPodSpriteKey(skin, color)) ?? spriteRegistry.get(POD_SPRITE_BY_COLOR[color]);
    if (pod) {
      ctx.drawImage(pod, cx - size / 2, cy - size / 2, size, size);
    } else {
      ctx.fillStyle = CORE_PALETTE[color].main;
      ctx.beginPath(); ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2); ctx.fill();
    }
    const turretKey = getTurretSpriteKey(skin, color);
    const turret = turretKey ? (spriteRegistry.get(turretKey) ?? spriteRegistry.get(TURRET_SPRITE_BY_COLOR[color]!)) : undefined;
    if (turret) {
      const tw = size * 0.74;
      const th = size * 0.74;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.35);
      ctx.drawImage(turret, -tw * turretPivot(skin, color, 0.45), -th / 2, tw, th);
      ctx.restore();
    }
    ctx.restore();
  }

  /** Resolves display name, mutation badge, and plain-Chinese stat summary for a core on the active serpent */
  getSerpentCoreDisplay(serpentId: ThemeId, color: CoreColor, tier: CoreTier): {
    name: string;
    cardName: string;
    roleTag: string;
    summary: string;
    mutated: boolean;
  } {
    const spec = getWeaponSpec(color, tier);
    const serp = SERPENTS[serpentId] as Record<string, unknown>;
    const mut = serp[color] as { name?: string; mutated?: boolean } | undefined;
    const mutated = Boolean(mut?.mutated);
    const name = mut?.name ?? spec.name;
    const cardNameMap: Record<CoreColor, string> = {
      red: '重装导弹', yellow: '双联机炮', blue: '电磁电弧', shield: '独立盾核',
      orange: '烈焰喷射', green: '纳米修复', purple: '棱镜激光',
    };
    const cardName = mut?.name
      ? mut.name.replace(/^重装/, '').slice(0, 4)
      : cardNameMap[color];
    let summary = spec.tagline;
    if (spec.kind === 'arc') {
      const extra = serpentId === 'cyber' ? 1 : 0;
      summary = `连锁 ${spec.arcTargets! + extra} 目标 · 减速 25% · 首击 ${spec.damage} 伤害`;
    } else if (spec.role === 'offense') {
      const rate = (1 / Math.max(0.05, spec.cooldown)).toFixed(1).replace(/\.0$/, '');
      summary = `${spec.tagline} · 伤害 ${spec.damage} · ${rate}发/秒`;
    } else if (spec.kind === 'shield') {
      const dome = domeStats(tier, serpentId);
      summary = `${spec.tagline} · 盾值 ${Math.ceil(dome.maxHp)} · 半径 ${dome.radius}`;
    } else if (spec.kind === 'heal') {
      summary = `${spec.tagline} · 每次回血 +${spec.healAmount}`;
    }
    return { name, cardName, roleTag: spec.roleTag, summary, mutated };
  }

  private drawArmory(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.armoryHangar.render(this.ctx, this, engine, save, w, h);
  }

  /** Renders a crisp live miniature battlefield diorama preview using real in-game biome palettes, roads & HD sprites */
  private drawBiomePreview(id: ThemeId, x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const p = THEME_PROFILES[id].palette;
    ctx.save();
    this.traceRoundedPath(x, y, w, h, r);
    ctx.clip();

    // 1. Rich biome ground gradient + tactical tile grid
    const bg = ctx.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, p.grass);
    bg.addColorStop(1, p.concrete);
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    const step = Math.max(14, Math.round(w * 0.16));
    for (let gx = x + step; gx < x + w; gx += step) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
    }
    for (let gy = y + step; gy < y + h; gy += step) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
    }

    // 2. Signature biome landscape feature (harbor canal + coastal greenery / neon maglev / alien acid river)
    if (id === 'industrial') {
      // Coastal green park promenade flanking the harbor canal
      ctx.strokeStyle = '#3b6649';
      ctx.lineWidth = h * 0.42;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 10, y + h * 0.85);
      ctx.quadraticCurveTo(x + w * 0.38, y + h * 0.56, x + w * 0.72, y + h * 1.05);
      ctx.stroke();

      // Curved blue harbor canal
      ctx.strokeStyle = '#1e5b88';
      ctx.lineWidth = h * 0.24;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = h * 0.13;
      ctx.stroke();

      // Tiny coastal park lawn & layered miniature trees
      ctx.fillStyle = '#3c674a';
      this.fillRounded(x + w * 0.62, y + h * 0.06, w * 0.32, h * 0.22, 4);
      for (const [tx, ty, tr] of [
        [x + w * 0.16, y + h * 0.58, 4.5],
        [x + w * 0.45, y + h * 0.50, 5.0],
        [x + w * 0.74, y + h * 0.15, 4.8],
        [x + w * 0.84, y + h * 0.20, 4.0],
      ]) {
        ctx.fillStyle = '#1e422b';
        ctx.beginPath(); ctx.arc(tx, ty, tr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5da35e';
        ctx.beginPath(); ctx.arc(tx - 1, ty - 1, tr * 0.62, 0, Math.PI * 2); ctx.fill();
      }
      // Yellow-dashed steel highway
      ctx.strokeStyle = p.road;
      ctx.lineWidth = h * 0.19;
      ctx.beginPath(); ctx.moveTo(x - 8, y + h * 0.34); ctx.lineTo(x + w + 8, y + h * 0.34); ctx.stroke();
      ctx.strokeStyle = p.laneLine;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (id === 'cyber') {
      // Glowing cyan maglev highway & cross-conduit
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.lineWidth = h * 0.26;
      ctx.beginPath(); ctx.moveTo(x - 8, y + h * 0.74); ctx.lineTo(x + w + 8, y + h * 0.24); ctx.stroke();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = h * 0.16;
      ctx.stroke();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Subtle magenta ambient glow
      const mg = ctx.createRadialGradient(x + w * 0.22, y + h * 0.22, 4, x + w * 0.22, y + h * 0.22, w * 0.5);
      mg.addColorStop(0, 'rgba(217, 70, 239, 0.26)');
      mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mg;
      ctx.fillRect(x, y, w, h);
    } else {
      // Glowing emerald bio-river + violet spore pockets
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.36)';
      ctx.lineWidth = h * 0.28;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w * 0.12, y - 8);
      ctx.bezierCurveTo(x + w * 0.42, y + h * 0.40, x + w * 0.28, y + h * 0.75, x + w * 0.84, y + h + 8);
      ctx.stroke();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = h * 0.12;
      ctx.stroke();
      // Violet bio-road
      ctx.strokeStyle = p.road;
      ctx.lineWidth = h * 0.14;
      ctx.beginPath(); ctx.moveTo(x - 6, y + h * 0.68); ctx.lineTo(x + w + 6, y + h * 0.56); ctx.stroke();
      ctx.strokeStyle = p.laneLine;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3. Real HD Biome Buildings & Iconic Flagship Unit Silhouette!
    const sprites: Record<ThemeId, { b1: SpriteKey; b2: SpriteKey; boss: SpriteKey }> = {
      industrial: { b1: 'hd_bldg_command', b2: 'hd_bldg_reactor', boss: 'hd_boss_helicarrier' },
      cyber: { b1: 'hd_bldg_cyber_command', b2: 'hd_bldg_cyber_reactor', boss: 'hd_cyber_matrix_core' },
      alien: { b1: 'hd_bldg_alien_command', b2: 'hd_bldg_alien_reactor', boss: 'hd_alien_hive_thorax' },
    };
    const sk = sprites[id];
    const b1 = spriteRegistry.get(sk.b1);
    const b2 = spriteRegistry.get(sk.b2);
    const boss = spriteRegistry.get(sk.boss);
    const bSz = Math.min(w, h) * 0.46;
    if (b1) ctx.drawImage(b1, x + w * 0.08, y + h * 0.12, bSz, bSz);
    if (b2) ctx.drawImage(b2, x + w * 0.14, y + h * 0.50, bSz * 0.92, bSz * 0.92);
    if (boss) {
      const bs = Math.min(w, h) * 0.68;
      ctx.save();
      ctx.translate(x + w * 0.70, y + h * 0.52);
      ctx.rotate(id === 'industrial' ? -0.25 : 0.18);
      ctx.drawImage(boss, -bs / 2, -bs / 2, bs, bs);
      ctx.restore();
    }

    // Subtle cinematic vignette inside thumbnail frame
    const vig = ctx.createLinearGradient(x, y, x, y + h);
    vig.addColorStop(0, 'rgba(4, 8, 18, 0.18)');
    vig.addColorStop(0.7, 'rgba(4, 8, 18, 0.04)');
    vig.addColorStop(1, 'rgba(4, 8, 18, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.strokeStyle = p.hudAccent + '88';
    ctx.lineWidth = 1.6;
    this.strokeRounded(x, y, w, h, r);
  }

  private drawThemeModal(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const ctx = this.ctx;
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.72, w / 390)) : 1;
    const availW = w - this.safeArea.left - this.safeArea.right - Math.round((portrait ? 22 : 48) * s);
    const availH = h - this.safeArea.top - this.safeArea.bottom - Math.round((portrait ? 28 : 40) * s);
    const mw = portrait ? Math.min(availW, Math.round(370 * s)) : Math.min(680, availW);
    const mh = portrait ? Math.min(availH, Math.round(620 * s)) : Math.min(548, availH);
    const x = this.safeArea.left + (w - this.safeArea.left - this.safeArea.right - mw) / 2;
    const y = this.safeArea.top + (h - this.safeArea.top - this.safeArea.bottom - mh) / 2;
    const pad = Math.round(14 * s);

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 16, 0.72)';
    this.fillRounded(x, y + 8 * s, mw, mh, Math.round(18 * s));
    ctx.fillStyle = '#0c1526';
    this.fillRounded(x, y, mw, mh, Math.round(18 * s));
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = Math.max(1.6, 1.5 * s);
    this.strokeRounded(x, y, mw, mh, Math.round(18 * s));

    // Clean Header Bar
    const hdrY = y + Math.round(14 * s);
    const hdrH = Math.round(34 * s);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText('三大星域战场', x + pad, hdrY + hdrH * 0.68);

    const closeW = Math.round(54 * s);
    const closeH = Math.round(30 * s);
    const closeX = x + mw - pad - closeW;
    const closeY = hdrY + (hdrH - closeH) / 2;
    this.drawMattePill(closeX, closeY, closeW, closeH, Math.round(9 * s), 'rgba(30, 41, 59, 0.92)', 'rgba(148, 163, 184, 0.36)');
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('关闭', closeX + closeW / 2, closeY + closeH * 0.67);
    this.hitRects.push({ id: 'close_modal', x: closeX - 4 * s, y: closeY - 4 * s, w: closeW + 8 * s, h: closeH + 8 * s });

    const coinText = this.formatCompactNum(save.coins);
    ctx.font = `900 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    const coinW = Math.max(Math.round(68 * s), ctx.measureText(coinText).width + Math.round(28 * s));
    const coinX = closeX - coinW - Math.round(8 * s);
    this.drawMattePill(coinX, closeY, coinW, closeH, closeH / 2, 'rgba(30, 23, 10, 0.92)', 'rgba(250, 204, 21, 0.45)');
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(coinX + 13 * s, closeY + closeH / 2, 5.8 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(coinText, coinX + 23 * s, closeY + closeH * 0.68, coinW - 26 * s);

    // 3 Visual Battlefield Cards with Real-Sprite Diorama Previews!
    const listTop = hdrY + hdrH + Math.round(12 * s);
    const cardGap = Math.round(10 * s);
    const cardH = (y + mh - pad - listTop - cardGap * 2) / 3;
    const cardW = mw - pad * 2;
    const cardX = x + pad;

    (['industrial', 'cyber', 'alien'] as ThemeId[]).forEach((id, i) => {
      const p = THEME_PROFILES[id];
      const ry = listTop + i * (cardH + cardGap);
      const active = engine.themeId === id && !engine.trialThemeId;
      const unlocked = engine.unlockedThemes.includes(id);

      this.drawMattePill(
        cardX, ry, cardW, cardH, Math.round(14 * s),
        active ? 'rgba(14, 34, 48, 0.96)' : 'rgba(15, 24, 42, 0.92)',
        active ? p.palette.hudAccent : 'rgba(148, 163, 184, 0.28)',
      );

      // Left: Live Miniature Battlefield Preview Thumbnail!
      const thumbPad = Math.round(10 * s);
      const thumbH = cardH - thumbPad * 2;
      const thumbW = Math.min(Math.round((portrait ? 114 : 186) * s), cardW * 0.36);
      this.drawBiomePreview(id, cardX + thumbPad, ry + thumbPad, thumbW, thumbH, Math.round(10 * s));

      // Right: Battlefield Info + Action Buttons
      const rx = cardX + thumbPad + thumbW + Math.round(12 * s);
      const rw = cardX + cardW - thumbPad - rx;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(15.5 * s)}px system-ui, sans-serif`;
      ctx.fillText(p.name, rx, ry + Math.round(28 * s), active ? rw - 54 * s : rw);

      if (active) {
        const bw = Math.round(48 * s);
        const bh = Math.round(18 * s);
        const bx = rx + rw - bw;
        const by = ry + Math.round(13 * s);
        ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
        this.fillRounded(bx, by, bw, bh, bh / 2);
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = Math.max(1, s * 0.8);
        this.strokeRounded(bx, by, bw, bh, bh / 2);
        ctx.fillStyle = '#6ee7b7';
        ctx.font = `800 ${Math.round(9.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('当前战场', bx + bw / 2, by + bh * 0.72);
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
      ctx.fillText(p.description, rx, ry + Math.round(50 * s), rw);

      const btnH = Math.round((portrait ? 36 : 36) * s);
      const btnDepth = Math.round(3.5 * s);
      const btnY = ry + cardH - thumbPad - btnH - btnDepth;

      if (unlocked) {
        this.drawModernButton(
          rx, btnY, rw, btnH, Math.round(10 * s), btnDepth,
          active ? '#10b981' : '#fb923c',
          active ? '#047857' : '#ea580c',
          active ? '#064e3b' : '#9a3412',
          active ? 'rgba(167, 243, 208, 0.72)' : 'rgba(254, 240, 138, 0.72)',
        );
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(active ? '✓ 已装备' : '切换该战场', rx + rw / 2, btnY + btnH * 0.65, rw - 10 * s);
        this.hitRects.push({ id: `select_theme:${id}`, x: rx, y: btnY, w: rw, h: btnH + btnDepth });
      } else {
        this.drawModernButton(
          rx, btnY, rw, btnH, Math.round(10 * s), btnDepth,
          '#facc15', '#ca8a04', '#713f12', 'rgba(254, 249, 195, 0.75)',
        );
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 ${Math.round(12.2 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`${p.unlockCoins.toLocaleString('en-US')} 金币解锁战场`, rx + rw / 2, btnY + btnH * 0.65, rw - 10 * s);
        this.hitRects.push({ id: `coin_unlock_theme:${id}`, x: rx, y: btnY, w: rw, h: btnH + btnDepth });
      }
    });
    ctx.restore();
  }

  /** Minimalist, glanceable commercial Difficulty Picker (Brotato / Hades style — zero essay text!) */
  private drawDifficultyModal(engine: GameEngine, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.65, w / 390)) : 1;
    const mw = portrait ? w - Math.round(28 * s) : Math.min(448, w - 40);
    const pad = Math.round(16 * s);
    const cardH = Math.round((portrait ? 60 : 58) * s);
    const cardGap = Math.round(9 * s);
    const hdrH = Math.round(50 * s);
    const mh = Math.min(h - Math.round(28 * s), hdrH + pad + cardH * 4 + cardGap * 3 + Math.round(14 * s));
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    ctx.save();
    this.drawMattePill(x, y, mw, mh, Math.round(18 * s), 'rgba(10, 17, 32, 0.97)', 'rgba(148, 163, 184, 0.34)');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText('选择难度', x + pad, y + Math.round(34 * s));

    const closeW = Math.round(54 * s);
    const closeH = Math.round(28 * s);
    const closeX = x + mw - pad - closeW;
    const closeY = y + Math.round(13 * s);
    this.drawMattePill(closeX, closeY, closeW, closeH, Math.round(9 * s), 'rgba(30, 41, 59, 0.94)', 'rgba(148, 163, 184, 0.42)');
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('关闭', closeX + closeW / 2, closeY + closeH * 0.67);
    this.hitRects.push({ id: 'close_modal', x: closeX - 4 * s, y: closeY - 4 * s, w: closeW + 8 * s, h: closeH + 8 * s });

    const tiers: ReadonlyArray<{
      sector: StartSector;
      name: string;
      stars: number;
      tag: string;
      coins: string;
      accent: string;
      bg: string;
    }> = [
      { sector: 1, name: '简单', stars: 1, tag: '标准节奏', coins: '金币 ×1.0', accent: '#34d399', bg: 'rgba(16, 185, 129, 0.16)' },
      { sector: 4, name: '普通', stars: 2, tag: '敌军强化', coins: '金币 ×1.35', accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)' },
      { sector: 7, name: '困难', stars: 3, tag: '高压挑战', coins: '金币 ×1.75', accent: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)' },
      { sector: 10, name: '地狱', stars: 4, tag: '极限生存', coins: '金币 ×2.3', accent: '#fb7185', bg: 'rgba(244, 63, 94, 0.20)' },
    ];

    const active = engine.armory.selectedStartDistrict;
    tiers.forEach((t, idx) => {
      const cy = y + hdrH + Math.round(4 * s) + idx * (cardH + cardGap);
      const cx = x + pad;
      const cw = mw - pad * 2;
      const unlocked = t.sector <= engine.armory.bestDistrict;
      const selected = active === t.sector;

      this.drawMattePill(
        cx, cy, cw, cardH, Math.round(13 * s),
        selected ? t.bg : unlocked ? 'rgba(15, 23, 42, 0.90)' : 'rgba(15, 23, 42, 0.56)',
        selected ? t.accent : unlocked ? t.accent + '44' : 'rgba(71, 85, 105, 0.35)',
      );

      // Left accent indicator bar
      ctx.fillStyle = unlocked ? t.accent : '#475569';
      this.fillRounded(cx + 2, cy + 10 * s, Math.max(4, 4 * s), cardH - 20 * s, 2 * s);

      const btnW = Math.round((portrait ? 74 : 80) * s);
      const btnH = Math.round(30 * s);
      const btnX = cx + cw - btnW - Math.round(10 * s);
      const btnY = cy + (cardH - btnH) / 2;
      const textLeft = cx + Math.round(16 * s);

      // Row 1: Bold Difficulty Name + Star Rating
      ctx.textAlign = 'left';
      ctx.fillStyle = unlocked ? '#ffffff' : '#64748b';
      ctx.font = `900 ${Math.round((portrait ? 16 : 16.5) * s)}px system-ui, sans-serif`;
      ctx.fillText(t.name, textLeft, cy + Math.round(27 * s));

      const starStr = '★'.repeat(t.stars) + '☆'.repeat(4 - t.stars);
      ctx.fillStyle = unlocked ? t.accent : '#475569';
      ctx.font = `900 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
      ctx.fillText(starStr, textLeft + Math.round(46 * s), cy + Math.round(26 * s));

      // Row 2: Crisp 4-word mood tag + Gold multiplier pill (or short unlock hint)
      if (unlocked) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.fillText(t.tag, textLeft, cy + Math.round(46 * s));

        const coinX = textLeft + Math.round(62 * s);
        ctx.fillStyle = '#fde047';
        ctx.font = `800 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.fillText(`·  ${t.coins}`, coinX, cy + Math.round(46 * s));
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
        ctx.fillText(`🔒 抵达第 ${t.sector} 区解锁`, textLeft, cy + Math.round(46 * s));
      }

      // Right action pill
      if (selected) {
        this.drawMattePill(btnX, btnY, btnW, btnH, Math.round(9 * s), t.accent + '30', t.accent);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('✓ 已选', btnX + btnW / 2, btnY + btnH * 0.66);
      } else if (unlocked) {
        this.drawMattePill(btnX, btnY, btnW, btnH, Math.round(9 * s), 'rgba(30, 41, 59, 0.94)', t.accent + '88');
        ctx.fillStyle = t.accent;
        ctx.font = `900 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('选择', btnX + btnW / 2, btnY + btnH * 0.66);
      } else {
        this.drawMattePill(btnX, btnY, btnW, btnH, Math.round(9 * s), 'rgba(15, 23, 42, 0.75)', 'rgba(71, 85, 105, 0.40)');
        ctx.fillStyle = '#64748b';
        ctx.font = `800 ${Math.round(11 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('未解锁', btnX + btnW / 2, btnY + btnH * 0.66);
      }

      this.hitRects.push({ id: `select_sector:${t.sector}`, x: cx, y: cy, w: cw, h: cardH });
    });
    ctx.restore();
  }

  /** High-Difficulty Pre-Launch Safety Confirmation Modal so players NEVER enter 困难/地狱 unknowingly! */
  private drawHighDiffConfirmModal(engine: GameEngine, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.6, w / 390)) : 1;
    const mw = portrait ? w - Math.round(32 * s) : Math.min(430, w - 40);
    const mh = Math.round((portrait ? 228 : 216) * s);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    const sec = engine.armory.selectedStartDistrict;
    const isHell = sec >= 10;
    const accent = isHell ? '#fb7185' : '#c084fc';
    const diffName = isHell ? '地狱难度' : '困难难度';
    const pad = Math.round(20 * s);

    ctx.save();
    this.drawMattePill(x, y, mw, mh, Math.round(18 * s), 'rgba(18, 13, 28, 0.98)', accent);
    ctx.fillStyle = accent;
    this.fillRounded(x + mw * 0.30, y + 2, mw * 0.40, Math.max(3.5, 3.5 * s), 2 * s);

    // Top-right close
    const cxBtn = x + mw - Math.round(42 * s);
    const cyBtn = y + Math.round(12 * s);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `900 ${Math.round(16 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('✕', cxBtn + 14 * s, cyBtn + 18 * s);
    this.hitRects.push({ id: 'close_modal', x: cxBtn - 4 * s, y: cyBtn - 4 * s, w: 36 * s, h: 36 * s });

    // Warning emblem + concise headline
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `900 ${Math.round(26 * s)}px system-ui, sans-serif`;
    ctx.fillText(isHell ? '☠' : '⚠', x + mw / 2, y + Math.round(44 * s));

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText(`即将进入 ${diffName}`, x + mw / 2, y + Math.round(76 * s), mw - pad * 2);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(13 * s)}px system-ui, sans-serif`;
    ctx.fillText('敌军火力大幅强化，确认直接挑战吗？', x + mw / 2, y + Math.round(108 * s), mw - pad * 2);

    // Dual buttons: Safe Emerald Primary (left) vs Danger Confirm (right)
    const btnGap = Math.round(10 * s);
    const btnW = (mw - pad * 2 - btnGap) / 2;
    const btnH = Math.round(44 * s);
    const btnDepth = Math.round(4 * s);
    const btnY = y + mh - pad - btnH - btnDepth;

    this.drawModernButton(
      x + pad, btnY, btnW, btnH, Math.round(12 * s), btnDepth,
      '#10b981', '#047857', '#064e3b', 'rgba(167, 243, 208, 0.75)',
    );
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(14 * s)}px system-ui, sans-serif`;
    ctx.fillText('切回简单出击', x + pad + btnW / 2, btnY + btnH * 0.65, btnW - 10 * s);
    this.hitRects.push({ id: 'reset_easy_start', x: x + pad, y: btnY, w: btnW, h: btnH + btnDepth });

    const rBtnX = x + pad + btnW + btnGap;
    this.drawModernButton(
      rBtnX, btnY, btnW, btnH, Math.round(12 * s), btnDepth,
      isHell ? '#f43f5e' : '#a855f7',
      isHell ? '#be123c' : '#7e22ce',
      isHell ? '#881337' : '#581c87',
      'rgba(254, 205, 211, 0.72)',
    );
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(14 * s)}px system-ui, sans-serif`;
    ctx.fillText(isHell ? '挑战地狱' : '挑战困难', rBtnX + btnW / 2, btnY + btnH * 0.65, btnW - 10 * s);
    this.hitRects.push({ id: 'start_confirmed', x: rBtnX, y: btnY, w: btnW, h: btnH + btnDepth });
    ctx.restore();
  }

  /** Restart and extraction both require a second tap, with cancel on the right. */
  private drawRunConfirmModal(engine: GameEngine, w: number, h: number, extract: boolean): void {
    this.drawBackdrop(w, h);
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.6, w / 390)) : 1;
    const mw = portrait ? w - Math.round(36 * s) : Math.min(410, w - 40);
    const mh = Math.round((portrait ? 210 : 200) * s);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const pad = Math.round(20 * s);
    const ctx = this.ctx;

    ctx.save();
    const accent = extract ? '#5eead4' : '#fb7185';
    this.drawMattePill(x, y, mw, mh, Math.round(18 * s), extract ? '#082c36' : 'rgba(20, 12, 20, 0.98)', accent);
    ctx.fillStyle = accent;
    this.fillRounded(x + mw * 0.32, y + 2, mw * 0.36, Math.max(3.5, 3.5 * s), 2 * s);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(19 * s)}px system-ui, sans-serif`;
    ctx.fillText(extract ? '确认凯旋撤离？' : '确认重新开始？', x + mw / 2, y + Math.round(52 * s));

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    ctx.fillText(extract ? `本局预计带回 ${engine.runCoins} 金币 · 撤离后本局结束` : `当前第 ${engine.district} 区（${engine.serpent.segments.length} 节）进度将重置`, x + mw / 2, y + Math.round(84 * s), mw - pad * 2);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = `700 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
    ctx.fillText(extract ? (this.adsAvailable && engine.runCoins > 0 && !engine.doubleCoinsClaimed
      ? '撤离后可看广告领取双倍赏金' : '撤离后无法继续本局') : '本局已赚取的金币会自动保留', x + mw / 2, y + Math.round(106 * s), mw - pad * 2);

    const btnGap = Math.round(10 * s);
    const btnW = (mw - pad * 2 - btnGap) / 2;
    const btnH = Math.round(42 * s);
    const btnDepth = Math.round(4 * s);
    const btnY = y + mh - pad - btnH - btnDepth;

    // Keep confirmation on the non-dominant side.
    this.drawModernButton(
      x + pad, btnY, btnW, btnH, Math.round(11 * s), btnDepth,
      extract ? '#0e7490' : '#be123c', extract ? '#155e75' : '#881337', extract ? '#083344' : '#4c0519', 'rgba(254, 205, 211, 0.50)',
    );
    ctx.fillStyle = '#ffe4e6';
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    ctx.fillText(extract ? '确认撤离' : '确认重开', x + pad + btnW / 2, btnY + btnH * 0.65);
    this.hitRects.push({ id: extract ? 'confirm_extract_now' : 'confirm_restart_now', x: x + pad, y: btnY, w: btnW, h: btnH + btnDepth });

    // Right (dominant thumb): Safe Emerald Cancel -> return to Pause!
    const rBtnX = x + pad + btnW + btnGap;
    this.drawModernButton(
      rBtnX, btnY, btnW, btnH, Math.round(11 * s), btnDepth,
      '#10b981', '#047857', '#064e3b', 'rgba(167, 243, 208, 0.78)',
    );
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    ctx.fillText('取消返回', rBtnX + btnW / 2, btnY + btnH * 0.65);
    this.hitRects.push({ id: 'close_modal', x: rBtnX, y: btnY, w: btnW, h: btnH + btnDepth });
    ctx.restore();
  }

  /** Clean 2-button confirmation modal before overwriting an unfinished mid-run checkpoint (Apple HIG / Material standard). */
  private drawConfirmOverwriteRunModal(save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.6, w / 390)) : 1;
    const mw = portrait ? w - Math.round(36 * s) : Math.min(410, w - 40);
    const mh = Math.round((portrait ? 214 : 204) * s);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const pad = Math.round(20 * s);
    const ctx = this.ctx;
    const ar = save.activeRun;
    const diffName = ar ? DIFFICULTY_TIERS[ar.difficultyTier].name : '';

    ctx.save();
    this.drawMattePill(x, y, mw, mh, Math.round(18 * s), 'rgba(15, 21, 34, 0.98)', '#fbbf24');
    ctx.fillStyle = '#fbbf24';
    this.fillRounded(x + mw * 0.32, y + 2, mw * 0.36, Math.max(3.5, 3.5 * s), 2 * s);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(19 * s)}px system-ui, sans-serif`;
    ctx.fillText('放弃旧局并新开？', x + mw / 2, y + Math.round(48 * s));

    ctx.fillStyle = '#fde68a';
    ctx.font = `800 ${Math.round(13 * s)}px system-ui, sans-serif`;
    ctx.fillText(
      ar ? `进行中战局：第 ${ar.district} 区 · ${ar.segments.length} 节（${diffName}）` : '上次战局进度将被替换',
      x + mw / 2,
      y + Math.round(80 * s),
      mw - pad * 2,
    );
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
    ctx.fillText(hasVanguardReady(save) ? '已赚金币与最高战区保留，先锋增援将在新战局生效' : '新开后将替换该断点，已赚金币与最高战区全部保留', x + mw / 2, y + Math.round(104 * s), mw - pad * 2);

    // Clean 2-button row: Left muted destructive confirm | Right safe neutral cancel
    const fullW = mw - pad * 2;
    const btnGap = Math.round(10 * s);
    const btnW = (fullW - btnGap) / 2;
    const btnH = Math.round(44 * s);
    const btnDepth = Math.round(4 * s);
    const btnY = y + mh - pad - btnH - btnDepth;

    this.drawModernButton(
      x + pad, btnY, btnW, btnH, Math.round(11 * s), btnDepth,
      '#be123c', '#881337', '#4c0519', 'rgba(254, 205, 211, 0.50)',
    );
    ctx.fillStyle = '#ffe4e6';
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    ctx.fillText('放弃旧局并新开', x + pad + btnW / 2, btnY + btnH * 0.65, btnW - 10 * s);
    this.hitRects.push({ id: 'confirm_new_run_overwrite', x: x + pad, y: btnY, w: btnW, h: btnH + btnDepth });

    const rBtnX = x + pad + btnW + btnGap;
    this.drawModernButton(
      rBtnX, btnY, btnW, btnH, Math.round(11 * s), btnDepth,
      '#334155', '#1e293b', '#0f172a', 'rgba(148, 163, 184, 0.48)',
    );
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `800 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    ctx.fillText('取消', rBtnX + btnW / 2, btnY + btnH * 0.65);
    this.hitRects.push({ id: 'close_modal', x: rBtnX, y: btnY, w: btnW, h: btnH + btnDepth });
    ctx.restore();
  }

  private drawUpgradeModal(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 22 : Math.min(720, w - 32);
    const mh = Math.min(compact ? 840 : 590, h - 32);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 16);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 16);

    // Header
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${compact ? 26 : 22}px system-ui, sans-serif`;
    ctx.fillText('泰坦科技中心', x + 22, y + (compact ? 42 : 36));
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${compact ? 18 : 14.5}px system-ui, sans-serif`;
    ctx.fillText(`金币 ${save.coins.toLocaleString('en-US')}   ·   最高第 ${save.bestDistrict} 区`, x + 22, y + (compact ? 68 : 58));
    this.addButton('close_modal', x + mw - (compact ? 96 : 80), y + 14, compact ? 78 : 62, compact ? 42 : 34, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 18 : 13);

    // 2-Tab Bar (核心底盘 / 战术科技)
    const tabY = y + (compact ? 82 : 70);
    const tabH = compact ? 46 : 40;
    const tabW = (mw - 44) / 2;
    const coreActive = this.upgradeTab === 'core';
    this.addButton(
      'upgrade_tab:core',
      x + 18,
      tabY,
      tabW - 4,
      tabH,
      '核心底盘（4×Lv.8）',
      coreActive ? '#38bdf8' : '#334155',
      coreActive ? '#0284c7' : '#1e293b',
      coreActive ? '#ffffff' : '#cbd5e1',
      compact ? 17 : 14,
    );
    this.addButton(
      'upgrade_tab:tech',
      x + 22 + tabW,
      tabY,
      tabW - 4,
      tabH,
      '战术科技（4项质变）',
      !coreActive ? '#f59e0b' : '#334155',
      !coreActive ? '#b45309' : '#1e293b',
      !coreActive ? '#ffffff' : '#cbd5e1',
      compact ? 17 : 14,
    );

    const gridTop = tabY + tabH + 14;
    const gridH = mh - (gridTop - y) - 18;
    const cols = compact ? 1 : 2;
    const rows = compact ? 4 : 2;
    const gap = compact ? 12 : 14;
    const cardW = (mw - 36 - gap * (cols - 1)) / cols;
    const cardH = (gridH - gap * (rows - 1)) / rows;

    if (coreActive) {
      CORE_UPGRADE_LIST.forEach((cfg, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = x + 18 + col * (cardW + gap);
        const cy = gridTop + row * (cardH + gap);
        const lv = engine.upgrades[cfg.key] ?? 0;
        const isMax = lv >= cfg.maxLevel;
        const cost = getUpgradeCost(cfg.key, lv + 1);
        const canAfford = !isMax && save.coins >= cost;
        const curVal = cfg.value(lv);
        const nextVal = cfg.value(Math.min(cfg.maxLevel, lv + 1));

        ctx.fillStyle = '#1e293b';
        this.fillRounded(cx, cy, cardW, cardH, 12);
        ctx.strokeStyle = isMax ? '#22c55e' : canAfford ? '#38bdf8' : '#475569';
        ctx.lineWidth = 2;
        this.strokeRounded(cx, cy, cardW, cardH, 12);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${compact ? 21 : 17}px system-ui, sans-serif`;
        ctx.fillText(cfg.name, cx + 16, cy + (compact ? 32 : 28));

        ctx.textAlign = 'right';
        ctx.fillStyle = isMax ? '#4ade80' : '#7dd3fc';
        ctx.font = `900 ${compact ? 18 : 15}px system-ui, sans-serif`;
        ctx.fillText(`Lv.${lv}/${cfg.maxLevel}`, cx + cardW - 16, cy + (compact ? 32 : 28));

        // 8 segmented level pips
        const pipY = cy + (compact ? 42 : 38);
        const pipGap = 4;
        const pipW = (cardW - 32 - pipGap * (cfg.maxLevel - 1)) / cfg.maxLevel;
        for (let p = 0; p < cfg.maxLevel; p += 1) {
          ctx.fillStyle = p < lv ? '#38bdf8' : '#0f172a';
          this.fillRounded(cx + 16 + p * (pipW + pipGap), pipY, pipW, 7, 3);
        }

        ctx.textAlign = 'left';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = `700 ${compact ? 15 : 12.5}px system-ui, sans-serif`;
        ctx.fillText(cfg.description, cx + 16, pipY + (compact ? 28 : 26), cardW - 32);

        const pctCur = Math.round((curVal - 1) * 100);
        const pctNext = Math.round((nextVal - 1) * 100);
        const fmtSupplyPct = (v: number): string => `+${Number(((v - 1) * 100).toFixed(2))}%`;
        const statText = cfg.key === 'supply'
          ? (isMax
              ? `补给提速 ${fmtSupplyPct(curVal)}（已满级）`
              : `当前 ${fmtSupplyPct(curVal)} → 下级 ${fmtSupplyPct(nextVal)}${lv < 2 ? ' · Lv.2解锁战备核心' : ''}`)
          : (isMax ? `满级加成 +${pctCur}%` : `当前 +${pctCur}%  →  下级 +${pctNext}%`);
        ctx.fillStyle = '#4ade80';
        ctx.font = `800 ${compact ? 16 : 13.5}px system-ui, sans-serif`;
        ctx.fillText(statText, cx + 16, pipY + (compact ? 54 : 49), cardW - 32);

        const btnH = compact ? 44 : 40;
        const btnW = compact ? 168 : cardW - 32;
        const btnX = compact ? cx + cardW - btnW - 14 : cx + 16;
        const btnY = cy + cardH - btnH - 12;
        this.addButton(
          `buy_upgrade:${cfg.key}`,
          btnX,
          btnY,
          btnW,
          btnH,
          isMax ? '✓ 已满级' : canAfford ? `升级  ${cost}` : `需金币 ${cost}`,
          isMax ? '#14532d' : canAfford ? '#fb923c' : '#475569',
          isMax ? '#052e16' : canAfford ? '#ea580c' : '#334155',
          isMax ? '#86efac' : canAfford ? '#ffffff' : '#cbd5e1',
          compact ? 16 : 14,
        );
      });
    } else {
      TACTICAL_TECH_LIST.forEach((cfg, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = x + 18 + col * (cardW + gap);
        const cy = gridTop + row * (cardH + gap);
        const owned = Boolean(engine.tech[cfg.key]);
        const prereqMet = cfg.isUnlockedByPrereq(engine.upgrades, engine.tech);
        const canBuy = !owned && prereqMet && save.coins >= cfg.cost;

        ctx.fillStyle = owned ? '#172a24' : '#1e293b';
        this.fillRounded(cx, cy, cardW, cardH, 12);
        ctx.strokeStyle = owned ? '#22c55e' : canBuy ? '#facc15' : '#475569';
        ctx.lineWidth = 2;
        this.strokeRounded(cx, cy, cardW, cardH, 12);

        ctx.textAlign = 'left';
        ctx.fillStyle = owned ? '#86efac' : '#fde047';
        ctx.font = `900 ${compact ? 21 : 17}px system-ui, sans-serif`;
        ctx.fillText(cfg.name, cx + 16, cy + (compact ? 32 : 28));

        ctx.textAlign = 'right';
        ctx.fillStyle = owned ? '#4ade80' : prereqMet ? '#38bdf8' : '#fb923c';
        ctx.font = `800 ${compact ? 15 : 12.5}px system-ui, sans-serif`;
        ctx.fillText(owned ? '✓ 已激活' : prereqMet ? `${cfg.requireText} ✓` : `🔒 ${cfg.requireText}`, cx + cardW - 16, cy + (compact ? 32 : 28));

        ctx.textAlign = 'left';
        ctx.fillStyle = '#f1f5f9';
        ctx.font = `700 ${compact ? 15.5 : 13}px system-ui, sans-serif`;
        const commaIdx = cfg.description.indexOf('，');
        const splitAt = commaIdx > 8 && commaIdx < cfg.description.length - 4 ? commaIdx + 1 : (compact ? 26 : 20);
        const line1 = cfg.description.slice(0, splitAt);
        const line2 = cfg.description.slice(splitAt);
        ctx.fillText(line1, cx + 16, cy + (compact ? 62 : 58), cardW - 32);
        if (line2) ctx.fillText(line2, cx + 16, cy + (compact ? 84 : 78), cardW - 32);

        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 ${compact ? 14 : 12}px system-ui, sans-serif`;
        ctx.fillText(owned ? '永久生效中' : `研发花费：${cfg.cost} 金币`, cx + 16, cy + (compact ? 112 : 108), cardW - 32);

        const btnH = compact ? 44 : 40;
        const btnW = compact ? 168 : cardW - 32;
        const btnX = compact ? cx + cardW - btnW - 14 : cx + 16;
        const btnY = cy + cardH - btnH - 12;
        const btnLabel = owned
          ? '✓ 已研发'
          : !prereqMet
            ? `前置未满足`
            : canBuy
              ? `研发  ${cfg.cost}`
              : `需金币 ${cfg.cost}`;
        this.addButton(
          `buy_tech:${cfg.key}`,
          btnX,
          btnY,
          btnW,
          btnH,
          btnLabel,
          owned ? '#14532d' : canBuy ? '#f59e0b' : '#475569',
          owned ? '#052e16' : canBuy ? '#d97706' : '#334155',
          owned ? '#86efac' : canBuy ? '#ffffff' : '#cbd5e1',
          compact ? 16 : 14,
        );
      });
    }
  }

  private drawStatusModal(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const isPaused = engine.phase === 'paused';
    const extracted = !isPaused && engine.runEndReason === 'extracted';
    const canDouble = this.adsAvailable && !isPaused && !engine.doubleCoinsClaimed && engine.lastRunBattleCoins > 0;
    const reviveRow = this.adsAvailable && !isPaused && engine.runEndReason === 'defeat';
    const canRevive = reviveRow && !engine.reviveUsed;
    const offerExtract = isPaused && engine.canExtract;
    const extraRow = compact ? 72 : 52;
    const mw = isPaused
      ? (compact ? w - 40 : Math.min(410, w - 32))
      : (compact ? w - 34 : Math.min(480, w - 30));
    const mh = isPaused
      ? (compact ? 514 : 386) + Number(offerExtract) * extraRow
      : (compact ? 438 : 348) + (Number(canDouble) + Number(reviveRow)) * (compact ? 72 : 50);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;
    ctx.fillStyle = isPaused ? 'rgba(11, 19, 34, 0.97)' : INK;
    this.fillRounded(x, y, mw, mh, 16);
    ctx.strokeStyle = extracted ? '#5eead4' : engine.phase === 'gameover' ? '#ef4444' : 'rgba(56, 189, 248, 0.58)';
    ctx.lineWidth = isPaused ? 2.2 : 3;
    this.strokeRounded(x, y, mw, mh, 16);
    ctx.textAlign = 'center';
    ctx.fillStyle = extracted ? '#fde68a' : '#fff';
    ctx.font = `900 ${compact ? 30 : 22}px system-ui`;
    ctx.fillText(extracted ? '✦ 凯旋撤离 · 战利品已安全带回' : isPaused ? '战斗暂停' : '作战结算战报',
      w / 2, y + (compact ? 46 : 40), mw - 36);

    if (isPaused) {
      // Compact 3-chip Battle Telemetry Bar (clean roguelite style — no text-wall formula clutter!)
      const pad = 22;
      const tierMap: Record<string, string> = { easy: '简单', normal: '普通', hard: '困难', hell: '地狱' };
      const chipY = y + (compact ? 64 : 56);
      const chipH = compact ? 52 : 44;
      const chipGap = 8;
      const chipW = (mw - pad * 2 - chipGap * 2) / 3;
      const chips: ReadonlyArray<[string, string, string]> = [
        ['当前战区', `第${engine.district}区 · ${tierMap[engine.difficultyTier] ?? '简单'}`, '#7dd3fc'],
        ['蛇身规模', `${engine.serpent.segments.length} 节`, '#a7f3d0'],
        ['本局能量', engine.score.toLocaleString('en-US'), '#fde047'],
      ];
      chips.forEach(([lbl, val, col], idx) => {
        const cx = x + pad + idx * (chipW + chipGap);
        ctx.fillStyle = 'rgba(20, 32, 54, 0.92)';
        this.fillRounded(cx, chipY, chipW, chipH, 10);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.lineWidth = 1.2;
        this.strokeRounded(cx, chipY, chipW, chipH, 10);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 ${compact ? 15 : 10.5}px system-ui`;
        ctx.fillText(lbl, cx + chipW / 2, chipY + (compact ? 18 : 16));
        ctx.fillStyle = col;
        ctx.font = `900 ${compact ? 20 : 13.5}px system-ui`;
        ctx.fillText(val, cx + chipW / 2, chipY + (compact ? 40 : 35), chipW - 10);
      });

      // Subtle auto-save reassurance line
      ctx.textAlign = 'center';
      ctx.fillStyle = '#6ee7b7';
      ctx.font = `700 ${compact ? 16 : 11}px system-ui`;
      ctx.fillText(`✓ 战局已自动保存 · 累计金币 ${save.coins.toLocaleString('en-US')}`, w / 2, chipY + chipH + (compact ? 22 : 19));

      // 1. Dominant Hero CTA: Resume (large emerald button, impossible to miss!)
      const resumeY = chipY + chipH + (compact ? 36 : 30);
      const resumeH = compact ? 66 : 46;
      const fs = compact ? 23 : 15;
      this.drawModernButton(
        x + pad, resumeY, mw - pad * 2, resumeH, 12, 4,
        '#10b981', '#047857', '#064e3b', 'rgba(167, 243, 208, 0.78)',
      );
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${fs + 2}px system-ui`;
      ctx.fillText('▶  继续作战', w / 2, resumeY + resumeH * 0.64);
      this.hitRects.push({ id: 'resume', x: x + pad, y: resumeY, w: mw - pad * 2, h: resumeH + 4 });

      // Keep the optional ad and extraction separate from save-and-return.
      let utilY = resumeY + resumeH + (compact ? 18 : 14);
      if (offerExtract) {
        this.addButton('request_extract', x + pad, utilY, mw - pad * 2, extraRow - 12,
          '✦ 凯旋撤离 · 立即结算', '#0e7490', '#115e59', '#fde68a', fs + 1);
        utilY += extraRow;
      }
      const utilH = compact ? 58 : 38;
      const halfW = (mw - pad * 2 - 10) / 2;
      this.drawMattePill(x + pad, utilY, halfW, utilH, 10, 'rgba(30, 41, 59, 0.94)', 'rgba(250, 204, 21, 0.45)');
      ctx.fillStyle = '#fef08a';
      ctx.font = `800 ${fs - 1}px system-ui`;
      ctx.fillText('武器配方', x + pad + halfW / 2, utilY + utilH * 0.64);
      this.hitRects.push({ id: 'open_recipes', x: x + pad, y: utilY, w: halfW, h: utilH });

      const setX = x + pad + halfW + 10;
      this.drawMattePill(setX, utilY, halfW, utilH, 10, 'rgba(30, 41, 59, 0.94)', 'rgba(56, 189, 248, 0.45)');
      ctx.fillStyle = '#e0f2fe';
      ctx.font = `800 ${fs - 1}px system-ui`;
      ctx.fillText('⚙ 设置与存档', setX + halfW / 2, utilY + utilH * 0.64);
      this.hitRects.push({ id: 'open_settings', x: setX, y: utilY, w: halfW, h: utilH });

      // 3. Safe Suspend-Quit Row: Save & Return Home (preserves mid-run resume card!)
      const homeY = utilY + utilH + (compact ? 14 : 11);
      const homeH = compact ? 58 : 38;
      this.drawMattePill(x + pad, homeY, mw - pad * 2, homeH, 10, 'rgba(22, 36, 58, 0.96)', 'rgba(125, 211, 252, 0.45)');
      ctx.fillStyle = '#bae6fd';
      ctx.font = `800 ${fs - 0.5}px system-ui`;
      ctx.fillText('保存并返回主页（可继续本局）', w / 2, homeY + homeH * 0.64);
      this.hitRects.push({ id: 'home', x: x + pad, y: homeY, w: mw - pad * 2, h: homeH });

      // 4. Isolated Low-Contrast Destructive Footer (separated by hairline + triggers 2-step confirmation!)
      const divY = homeY + homeH + (compact ? 23 : 15);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + pad + 12, divY);
      ctx.lineTo(x + mw - pad - 12, divY);
      ctx.stroke();

      const rstW = compact ? 220 : 138;
      const rstH = compact ? 48 : 30;
      const rstX = (w - rstW) / 2;
      const rstY = divY + (compact ? 14 : 11);
      this.drawMattePill(rstX, rstY, rstW, rstH, 8, 'rgba(30, 18, 24, 0.72)', 'rgba(251, 113, 133, 0.34)');
      ctx.fillStyle = '#fda4af';
      ctx.font = `700 ${compact ? 18 : 12}px system-ui`;
      ctx.fillText('放弃并重新开始', w / 2, rstY + rstH * 0.66);
      this.hitRects.push({ id: 'request_restart', x: rstX, y: rstY, w: rstW, h: rstH });
    } else {
      // Rich 2×3 Commercial Battle Report Grid!
      const gridX = x + 20;
      const gridY = y + (compact ? 70 : 60);
      const cellGap = 8;
      const cellW = (mw - 40 - cellGap) / 2;
      const cellH = compact ? 56 : 46;
      const stats: ReadonlyArray<[string, string, string]> = [
        ['本局能量分', `⚡ ${engine.score.toLocaleString('en-US')}`, '#fef08a'],
        [extracted ? '本局最高区' : '抵达战区', `第 ${engine.district} 战区`, '#7dd3fc'],
        ['击破 Boss', `${engine.runBossesDefeated} 座`, '#fb923c'],
        ['拆毁建筑', `${engine.totalBuildingsDestroyed} 栋`, '#e2e8f0'],
        ['核心合成 / 连合', engine.runMerges > 0 ? `${engine.runMerges} 次 · 最高${Math.max(1, engine.runMaxChain)}连` : '0 次', '#c084fc'],
        [extracted ? '带回金币' : '本局赏金', `+${engine.lastRunCoins} 金币 (累计 ${save.coins})`, '#4ade80'],
      ];
      stats.forEach(([label, val, col], idx) => {
        const colIdx = idx % 2;
        const rowIdx = Math.floor(idx / 2);
        const cx = gridX + colIdx * (cellW + cellGap);
        const cy = gridY + rowIdx * (cellH + cellGap);
        ctx.fillStyle = '#1e293b';
        this.fillRounded(cx, cy, cellW, cellH, 9);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.4;
        this.strokeRounded(cx, cy, cellW, cellH, 9);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `700 ${compact ? 16 : 11}px system-ui`;
        ctx.fillText(label, cx + 10, cy + (compact ? 20 : 16));
        ctx.fillStyle = col;
        ctx.font = `900 ${compact ? 21 : 13.5}px system-ui`;
        ctx.fillText(val, cx + 10, cy + (compact ? 44 : 36), cellW - 20);
      });

      let btnY = gridY + 3 * (cellH + cellGap) + 12;
      const bh = compact ? 60 : 42;
      const step = compact ? 72 : 50;
      const fs = compact ? 23 : 14.5;
      if (canRevive) {
        const previewCnt = engine.revivePreviewSegmentCount;
        const curCnt = engine.serpent.segments.length;
        const reviveLabel = previewCnt > curCnt
          ? `▶ 看广告满编复活（重构至 ${previewCnt} 节 + EMP清场）`
          : '▶ 看广告满血满盾复活（EMP清场 + 3s无敌）';
        this.addButton('revive_ad', x + 32, btnY, mw - 64, bh, reviveLabel, '#fb923c', '#ea580c', '#ffffff', fs);
        btnY += step;
      } else if (reviveRow) {
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.font = `700 ${fs}px system-ui`;
        ctx.fillText('本局复活已用尽 (1/1)', w / 2, btnY + bh / 2 + fs * 0.36);
        btnY += step;
      }
      if (canDouble) {
        this.addButton('double_coins_ad', x + 32, btnY, mw - 64, bh, `看广告再领 +${engine.lastRunBattleCoins} 金币`, '#fde047', '#ca8a04', INK, fs);
        // Draw the coin directly to keep the icon legible on hosts without emoji fonts.
        const coinX = x + 32 + bh * 0.62, coinY = btnY + bh / 2;
        ctx.fillStyle = '#92400e';
        ctx.beginPath(); ctx.arc(coinX, coinY, fs * 0.68, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.arc(coinX, coinY, fs * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#b45309';
        ctx.font = `900 ${fs * 0.85}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText('¥', coinX, coinY + fs * 0.3);
        btnY += step;
      }
      const halfW = (mw - 74) / 2;
      this.addButton('restart', x + 32, btnY, halfW, bh, '再来一局', '#38bdf8', '#1d4ed8', '#ffffff', fs);
      this.addButton('open_upgrades', x + 42 + halfW, btnY, halfW, bh, '永久强化', '#4ade80', '#16a34a', '#ffffff', fs);
      this.addButton('home', x + 32, btnY + step, mw - 64, bh - 4, '返回主页', '#475569', '#1e293b', '#ffffff', fs - 1);
    }
  }

  /** Settings Modal: BGM Volume, SFX Volume, Vibration, Tutorial Replay, Offline Save Code (`RGC1`) & Privacy Notice */
  private drawSettingsModal(save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 28 : Math.min(520, w - 32);
    const mh = compact ? 604 : 534;
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 16);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 16);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${compact ? 25 : 21}px system-ui`;
    ctx.fillText('系统设置与存档管理', x + 22, y + 40);
    this.addButton('close_modal', x + mw - (compact ? 94 : 78), y + 14, compact ? 76 : 60, compact ? 40 : 32, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 16 : 13);

    const drawVolRow = (ry: number, title: string, vol: number, downId: UiActionId, upId: UiActionId, barColor: string) => {
      const rowH = compact ? 86 : 76;
      ctx.fillStyle = '#1e293b';
      this.fillRounded(x + 18, ry, mw - 36, rowH, 10);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      this.strokeRounded(x + 18, ry, mw - 36, rowH, 10);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#f8fafc';
      ctx.font = `900 ${compact ? 17 : 14.5}px system-ui`;
      ctx.fillText(`${title}  ${Math.round(vol * 100)}%`, x + 32, ry + (compact ? 27 : 24));

      const btnW = compact ? 46 : 40;
      const btnH = compact ? 34 : 30;
      const by = ry + (compact ? 42 : 36);
      this.addButton(downId, x + 30, by, btnW, btnH, '－', '#334155', '#0f172a', '#ffffff', 16);
      this.addButton(upId, x + mw - 30 - btnW, by, btnW, btnH, '＋', '#334155', '#0f172a', '#ffffff', 16);

      const barX = x + 38 + btnW;
      const barW = mw - 76 - btnW * 2;
      const barY = by + btnH / 2 - 6;
      ctx.fillStyle = '#0f172a';
      this.fillRounded(barX, barY, barW, 12, 6);
      if (vol > 0.01) {
        ctx.fillStyle = barColor;
        this.fillRounded(barX + 1, barY + 1, (barW - 2) * vol, 10, 5);
      }
    };

    let cy = y + 66;
    const step = compact ? 98 : 86;
    drawVolRow(cy, '背景音乐 (BGM)', save.settings.bgmVolume, 'bgm_down', 'bgm_up', '#38bdf8');
    cy += step;
    drawVolRow(cy, '战斗音效 (SFX)', save.settings.sfxVolume, 'sfx_down', 'sfx_up', '#facc15');
    cy += step + 4;

    const btnH = compact ? 48 : 40;
    const halfW = (mw - 46) / 2;
    this.addButton(
      'toggle_vibration',
      x + 18,
      cy,
      halfW,
      btnH,
      save.settings.vibration ? '震动反馈：已开启' : '震动反馈：已关闭',
      save.settings.vibration ? '#22c55e' : '#475569',
      save.settings.vibration ? '#15803d' : '#1e293b',
      '#ffffff',
      compact ? 16 : 13.5,
    );
    this.addButton('replay_tutorial', x + 28 + halfW, cy, halfW, btnH, '重看新手引导', '#8b5cf6', '#6d28d9', '#ffffff', compact ? 16 : 13.5);
    cy += btnH + 14;

    const preset = save.settings.cameraZoomPreset ?? 'standard';
    const name = { standard: '标准', wide: '广角', panoramic: '全景' }[preset];
    this.addButton('cycle_zoom', x + 18, cy, halfW, btnH, `视野 · ${name} ${zoomLabel(preset)}`,
      '#0e7490', '#164e63', '#fff', compact ? 19 : 14);
    this.addButton('toggle_auto_zoom', x + 28 + halfW, cy, halfW, btnH,
      '自动微缩放 · ' + (save.settings.autoZoom === undefined ? '经典' : save.settings.autoZoom ? '开' : '关'),
      save.settings.autoZoom ? '#059669' : '#475569', '#1e293b', '#fff', compact ? 19 : 14);
    cy += btnH + 14;

    // Cloud Sync + Offline Save Code (RGC1) Cross-Device Backup Section
    const cloudSnap = this.honorsState?.cloudStatus;
    const cloudOn = Boolean(cloudSnap?.supported);
    const saveBoxH = compact ? 116 : 98;
    ctx.fillStyle = '#1e293b';
    this.fillRounded(x + 18, cy, mw - 36, saveBoxH, 10);
    ctx.strokeStyle = cloudOn ? 'rgba(56, 189, 248, 0.65)' : 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1.6;
    this.strokeRounded(x + 18, cy, mw - 36, saveBoxH, 10);
    ctx.textAlign = 'left';
    ctx.fillStyle = cloudOn ? '#7dd3fc' : '#fde047';
    ctx.font = `900 ${compact ? 15 : 13}px system-ui`;
    const cloudLabel = cloudOn
      ? `${this.honorsState?.platformName ?? '云端'}云存档已开启（${cloudSnap?.status === 'synced' ? '已同步' : cloudSnap?.status === 'syncing' ? '同步中' : '自动保护中'}）· 离线码备份`
      : '实时自动存档已开启（刷新不丢战局与金币）· 离线存档码备份';
    ctx.fillText(cloudLabel, x + 30, cy + 26, mw - 60);
    const codeBtnY = cy + (compact ? 48 : 42);
    if (cloudOn) {
      const colW = (mw - 76) / 3;
      this.addButton('cloud_sync_now', x + 30, codeBtnY, colW, btnH - 2, '云同步', '#22c55e', '#15803d', '#ffffff', compact ? 15 : 13);
      this.addButton('export_save_code', x + 38 + colW, codeBtnY, colW, btnH - 2, '导出码', '#fde047', '#ca8a04', INK, compact ? 15 : 13);
      this.addButton('import_save_code', x + 46 + colW * 2, codeBtnY, colW, btnH - 2, '导入码', '#38bdf8', '#1d4ed8', '#ffffff', compact ? 15 : 13);
    } else {
      const codeBtnW = (mw - 70) / 2;
      this.addButton('export_save_code', x + 30, codeBtnY, codeBtnW, btnH - 2, '导出存档码', '#fde047', '#ca8a04', INK, compact ? 16 : 13.5);
      this.addButton('import_save_code', x + 40 + codeBtnW, codeBtnY, codeBtnW, btnH - 2, '导入存档码', '#38bdf8', '#1d4ed8', '#ffffff', compact ? 16 : 13.5);
    }
    cy += saveBoxH + 14;

    const policy = { expand: '扩张优先', merge: '合成优先', free_mix: '自由混色' }[save.settings.quickDockPolicy ?? 'expand'];
    this.addButton('cycle_dock', x + 18, cy, halfW, btnH - 2, '一键装配策略：' + policy, '#14b8a6', '#115e59', '#fff', compact ? 16 : 14);
    this.addButton('open_privacy', x + 28 + halfW, cy, halfW, btnH - 2, '隐私声明与健康忠告', '#334155', '#0f172a', '#cbd5e1', compact ? 15 : 13);
  }

  private drawTrophyIcon(cx: number, cy: number, r: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.5, r * 0.18);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.56, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.56, cy - r * 0.65);
    ctx.lineTo(cx + r * 0.42, cy + r * 0.08);
    ctx.quadraticCurveTo(cx, cy + r * 0.36, cx - r * 0.42, cy + r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - r * 0.58, cy - r * 0.32, r * 0.24, Math.PI * 0.5, Math.PI * 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + r * 0.58, cy - r * 0.32, r * 0.24, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.fillRect(cx - r * 0.12, cy + r * 0.18, r * 0.24, r * 0.38);
    ctx.fillRect(cx - r * 0.45, cy + r * 0.54, r * 0.90, r * 0.20);
    ctx.restore();
  }

  private drawBounties(save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const ctx = this.ctx;
    const b = save.bounties;
    const rem = remainingBountyCoins(b);
    const showAdAll = this.adsAvailable;
    const mw = Math.min(w - 40, 660);
    const mh = Math.min(h - 48, showAdAll ? 748 : 666);
    const x = (w - mw) / 2, y = (h - mh) / 2;
    const left = x + 38, right = x + mw - 38;
    const footerH = showAdAll ? 94 : 0;
    const row = (mh - 108 - footerH) / 3;
    this.drawMattePill(x, y, mw, mh, 24, '#0a1526', '#46d6cf');
    ctx.textAlign = 'left';
    ctx.fillStyle = '#affff4';
    ctx.font = '900 32px system-ui';
    ctx.fillText('每日悬赏', x + 26, y + 46);
    ctx.font = '700 19px system-ui';
    ctx.fillStyle = '#9fb5ce';
    ctx.fillText(showAdAll ? '每日零点刷新 · 完成后免费领 · 或看 1 次广告一键全领' : '每日零点刷新 · 完成后免费领取', x + 26, y + 77, mw - 155);
    this.addButton('close_modal', x + mw - 120, y + 22, 96, 54, '关闭', '#475569', '#26344a', '#fff', 21);
    BOUNTIES.forEach(({ name, coins, target }, i) => {
      const top = y + 98 + i * row;
      const ratio = b.progress[i] / target;
      const claimed = b.claimed[i];
      const ready = canClaim(b, i);
      const tint = ready ? '#ffda68' : '#55eada';
      this.drawMattePill(x + 18, top, mw - 36, row - 14, 16, ready ? '#292a28' : '#13253b', ready ? tint : '#29435d');
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f1f6ff';
      ctx.font = '900 25px system-ui';
      ctx.fillText(name, left, top + 39, right - left - 144);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffdc71';
      ctx.font = '800 21px system-ui';
      ctx.fillText(`+${coins} 金币`, right, top + 39);
      const track = right - left - 106;
      ctx.fillStyle = '#081221';
      this.fillRounded(left, top + 64, track, 12, 6);
      ctx.fillStyle = tint;
      if (ratio) this.fillRounded(left, top + 64, track * ratio, 12, 6);
      ctx.fillText(`${b.progress[i]} / ${target}`, right, top + 77, 96);
      const by = top + row - 84;
      if (ready) {
        this.addButton(`bounty:base:${i}`, left, by, right - left, 54, `免费领取 +${coins} 金币`, '#60eddd', '#29b5b2', INK, 22);
      } else {
        ctx.fillStyle = claimed ? tint : '#a6bad3';
        ctx.textAlign = 'center';
        ctx.fillText(claimed ? `已领取 +${claimed * coins}` : `进行中  ${Math.floor(ratio * 100)}%`, w / 2, by + 35);
        if (claimed) {
          ctx.strokeStyle = tint;
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(w / 2 - 90, by + 27); ctx.lineTo(w / 2 - 83, by + 34);
          ctx.lineTo(w / 2 - 70, by + 20); ctx.stroke();
        }
      }
    });
    if (showAdAll) {
      const fy = y + mh - 84;
      if (rem > 0) {
        this.drawConsoleKey('bounty:claim_all_ad', `▶ 看广告一键全领 (+${rem} 金币)`, '免任务进度 · 立即领取今日全部剩余悬赏',
          'purple', x + 18, fy, mw - 36, 68, 1.45, this.displayTime, true);
      } else {
        this.drawMattePill(x + 18, fy + 6, mw - 36, 56, 14, '#102432', '#2f6a64');
        ctx.fillStyle = '#5eead4';
        ctx.textAlign = 'center';
        ctx.font = '800 22px system-ui';
        ctx.fillText('✓ 今日全部悬赏均已领取', w / 2, fy + 42);
      }
    }
  }

  /** Cross-platform Honors Hall Modal: Leaderboards + 10 Achievements (Native TapTap hooks + built-in fallback) */
  private drawHonorsModal(save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 24 : Math.min(620, w - 32);
    const mh = Math.min(h - 32, compact ? 736 : 586);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;
    const honors = this.honorsState;
    const tab = honors?.tab ?? 'board';
    const boardKey = honors?.boardKey ?? 'bestScore';
    const achState = save.achievements;
    const unlockedMap = achState?.unlocked ?? {};
    const unlockedCount = Object.keys(unlockedMap).length;

    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 16);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 16);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${compact ? 22 : 20}px system-ui`;
    ctx.fillText('荣誉殿堂 · 排行与成就', x + 20, y + 36);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 ${compact ? 12.5 : 12}px system-ui`;
    const subTag = `${honors?.playerName ?? '本地访客'} · 成就 ${unlockedCount}/${ACHIEVEMENTS.length}`;
    ctx.fillText(subTag, x + 20, y + 56, mw - 115);
    this.addButton('close_modal', x + mw - (compact ? 84 : 74), y + 14, compact ? 68 : 58, compact ? 38 : 32, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 15 : 13);

    // 2 Primary Tabs
    const tabY = y + 68;
    const tabH = compact ? 40 : 36;
    const tabW = (mw - 48) / 2;
    this.addButton(
      'honors_tab_board', x + 18, tabY, tabW, tabH, '全服排行榜',
      tab === 'board' ? '#f59e0b' : '#1e293b', tab === 'board' ? '#b45309' : '#0f172a',
      tab === 'board' ? '#0f172a' : '#cbd5e1', compact ? 15.5 : 14,
    );
    this.addButton(
      'honors_tab_ach', x + 30 + tabW, tabY, tabW, tabH, `成就墙 (${unlockedCount}/${ACHIEVEMENTS.length})`,
      tab === 'ach' ? '#38bdf8' : '#1e293b', tab === 'ach' ? '#0369a1' : '#0f172a',
      tab === 'ach' ? '#0f172a' : '#cbd5e1', compact ? 15.5 : 14,
    );

    const bodyY = tabY + tabH + 12;
    const footerBtnH = compact ? 44 : 38;
    const showNativeBtn = tab === 'board' ? Boolean(honors?.nativeBoardSupported) : Boolean(honors?.nativeAchSupported);
    const bodyH = mh - (bodyY - y) - (showNativeBtn ? footerBtnH + 26 : 18);

    if (tab === 'board') {
      // Sub-board switch: Best Score vs Best District
      const subH = compact ? 34 : 30;
      const subW = (mw - 48) / 2;
      this.addButton(
        'honors_board_score', x + 18, bodyY, subW, subH, '最高破坏总分',
        boardKey === 'bestScore' ? '#334155' : '#0f172a', '#1e293b',
        boardKey === 'bestScore' ? '#fde047' : '#94a3b8', compact ? 13.5 : 12.5,
      );
      this.addButton(
        'honors_board_sector', x + 30 + subW, bodyY, subW, subH, '最高推进区域',
        boardKey === 'bestDistrict' ? '#334155' : '#0f172a', '#1e293b',
        boardKey === 'bestDistrict' ? '#7dd3fc' : '#94a3b8', compact ? 13.5 : 12.5,
      );

      // Personal Career Summary Card
      const cardY = bodyY + subH + 10;
      const cardH = compact ? 72 : 62;
      ctx.fillStyle = '#17233a';
      this.fillRounded(x + 18, cardY, mw - 36, cardH, 10);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.40)';
      ctx.lineWidth = 1.5;
      this.strokeRounded(x + 18, cardY, mw - 36, cardH, 10);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fde68a';
      ctx.font = `800 ${compact ? 13.5 : 12.5}px system-ui`;
      ctx.fillText('我的最高战绩', x + 30, cardY + 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${compact ? 18 : 16}px system-ui`;
      const myStat = boardKey === 'bestScore'
        ? `${save.bestScore.toLocaleString()} 分`
        : `第 ${save.bestDistrict} 区`;
      ctx.fillText(myStat, x + 30, cardY + (compact ? 52 : 46));
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${compact ? 13 : 12}px system-ui`;
      ctx.fillText(`出击 ${save.totalRuns} 局 · 摧毁建筑 ${achState?.buildingsDestroyed ?? 0}`, x + mw - 30, cardY + (compact ? 50 : 44));

      // Entries List Box
      const listY = cardY + cardH + 10;
      const listH = Math.max(120, bodyH - (listY - bodyY));
      ctx.fillStyle = '#0f172a';
      this.fillRounded(x + 18, listY, mw - 36, listH, 10);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.2;
      this.strokeRounded(x + 18, listY, mw - 36, listH, 10);

      const entries = honors?.entries ?? [];
      if (honors?.loading) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#94a3b8';
        ctx.font = `800 ${compact ? 15 : 14}px system-ui`;
        ctx.fillText('正在同步全服榜单数据…', x + mw / 2, listY + listH / 2);
      } else if (entries.length === 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#cbd5e1';
        ctx.font = `800 ${compact ? 15.5 : 14}px system-ui`;
        ctx.fillText(
          honors?.nativeBoardSupported ? '暂未拉取到上榜记录，完成一局作战即可冲榜！' : '当前为单机/Web 环境，已记录本地荣誉战绩',
          x + mw / 2,
          listY + listH * 0.44,
          mw - 68,
        );
        ctx.fillStyle = '#64748b';
        ctx.font = `700 ${compact ? 13 : 12}px system-ui`;
        ctx.fillText('在 TapTap / 微信端游玩时自动同步全服排行榜与云存档', x + mw / 2, listY + listH * 0.60, mw - 68);
      } else {
        const rowH = compact ? 38 : 34;
        const maxRows = Math.min(entries.length, Math.floor((listH - 12) / rowH));
        for (let i = 0; i < maxRows; i += 1) {
          const item = entries[i]!;
          const ry = listY + 6 + i * rowH;
          if (i % 2 === 0) {
            ctx.fillStyle = 'rgba(30, 41, 59, 0.55)';
            this.fillRounded(x + 24, ry, mw - 48, rowH - 3, 6);
          }
          const rankCol = item.rank === 1 ? '#facc15' : item.rank === 2 ? '#e2e8f0' : item.rank === 3 ? '#fb923c' : '#94a3b8';
          ctx.textAlign = 'left';
          ctx.fillStyle = rankCol;
          ctx.font = `900 ${compact ? 15 : 13.5}px system-ui`;
          ctx.fillText(`#${item.rank}`, x + 34, ry + rowH * 0.63);
          ctx.fillStyle = '#f8fafc';
          ctx.font = `700 ${compact ? 14 : 13}px system-ui`;
          ctx.fillText(item.nickname, x + 76, ry + rowH * 0.63, mw - 210);
          ctx.textAlign = 'right';
          ctx.fillStyle = boardKey === 'bestScore' ? '#fde047' : '#7dd3fc';
          ctx.font = `900 ${compact ? 14.5 : 13.5}px system-ui`;
          const valStr = boardKey === 'bestScore' ? `${item.score.toLocaleString()} 分` : `第 ${item.score} 区`;
          ctx.fillText(valStr, x + mw - 34, ry + rowH * 0.63);
        }
      }

      if (showNativeBtn) {
        this.addButton('open_native_board', x + 18, y + mh - footerBtnH - 14, mw - 36, footerBtnH, '打开 TapTap 官方全服排行榜', '#f59e0b', '#b45309', '#0f172a', compact ? 16 : 14);
      }
    } else {
      // Achievements Grid (2 columns x 5 rows -> fits cleanly without scrolling on both portrait & landscape!)
      const cols = 2;
      const rows = Math.ceil(ACHIEVEMENTS.length / cols);
      const gapX = 10;
      const gapY = compact ? 9 : 8;
      const cellW = (mw - 36 - gapX) / cols;
      const cellH = Math.min(compact ? 94 : 74, (bodyH - gapY * (rows - 1)) / rows);

      ACHIEVEMENTS.forEach((def, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = x + 18 + col * (cellW + gapX);
        const cy = bodyY + row * (cellH + gapY);
        const unlocked = Boolean(unlockedMap[def.id]);

        ctx.fillStyle = unlocked ? 'rgba(30, 41, 59, 0.96)' : 'rgba(15, 23, 42, 0.84)';
        this.fillRounded(cx, cy, cellW, cellH, 10);
        ctx.strokeStyle = unlocked ? def.accent : 'rgba(100, 116, 139, 0.30)';
        ctx.lineWidth = unlocked ? 2 : 1.2;
        this.strokeRounded(cx, cy, cellW, cellH, 10);

        // Status dot & Title
        ctx.fillStyle = unlocked ? def.accent : '#475569';
        ctx.beginPath();
        ctx.arc(cx + 15, cy + 20, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = 'left';
        ctx.fillStyle = unlocked ? '#ffffff' : '#94a3b8';
        ctx.font = `900 ${compact ? 14 : 13}px system-ui`;
        ctx.fillText(def.title, cx + 26, cy + 25, cellW - 72);

        ctx.textAlign = 'right';
        ctx.fillStyle = unlocked ? '#4ade80' : '#64748b';
        ctx.font = `800 ${compact ? 11.5 : 11}px system-ui`;
        const tag = unlocked
          ? '已达成'
          : def.targetSteps > 1
            ? `${Math.min(def.targetSteps, achState?.buildingsDestroyed ?? 0)}/${def.targetSteps}`
            : '未解锁';
        ctx.fillText(tag, cx + cellW - 10, cy + 24);

        // Description
        ctx.textAlign = 'left';
        ctx.fillStyle = unlocked ? '#cbd5e1' : '#64748b';
        ctx.font = `700 ${compact ? 11.5 : 11}px system-ui`;
        ctx.fillText(def.desc, cx + 12, cy + (def.targetSteps > 1 ? 46 : 50), cellW - 24);

        // Step progress bar for stepped achievement
        if (def.targetSteps > 1) {
          const pct = Math.min(1, (achState?.buildingsDestroyed ?? 0) / def.targetSteps);
          const bx = cx + 12;
          const by = cy + cellH - 16;
          const bw = cellW - 24;
          ctx.fillStyle = '#0f172a';
          this.fillRounded(bx, by, bw, 7, 3.5);
          if (pct > 0) {
            ctx.fillStyle = unlocked ? '#4ade80' : def.accent;
            this.fillRounded(bx, by, Math.max(6, bw * pct), 7, 3.5);
          }
        }
      });

      if (showNativeBtn) {
        this.addButton('open_native_ach', x + 18, y + mh - footerBtnH - 14, mw - 36, footerBtnH, '打开 TapTap 官方成就墙', '#38bdf8', '#0369a1', '#0f172a', compact ? 16 : 14);
      }
    }
  }

  private drawPrivacyModal(w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 28 : Math.min(540, w - 32);
    const mh = compact ? 520 : 420;
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 16);
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 16);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#4ade80';
    ctx.font = `900 ${compact ? 22 : 19}px system-ui`;
    ctx.fillText('隐私说明与适龄合规提示', x + 22, y + 40);
    this.addButton('open_settings', x + mw - (compact ? 94 : 78), y + 14, compact ? 76 : 60, compact ? 40 : 32, '返回', '#475569', '#1e293b', '#ffffff', compact ? 16 : 13);

    const lines = [
      '开发商：逐梦星空工作室（DreamStar Studio）',
      '游戏名称：泰坦巨蟒：星核狂潮（适龄提示：8+）',
      '1. 数据存储：本游戏优先在您的设备本地保存进度，',
      '   在 TapTap/微信端按平台规范同步云存档、排行与成就。',
      '2. 隐私保护：本游戏不收集通讯录、精准定位或相册，',
      '   仅使用匿名进度存档、平台荣誉服务与可选激励视频广告。',
      '3. 健康游戏忠告：抵制不良游戏，拒绝盗版游戏。',
      '   注意自我保护，谨防受骗上当。适度游戏益脑，',
      '   沉迷游戏伤身。合理安排时间，享受健康生活。',
    ];
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `700 ${compact ? 15.5 : 13.5}px system-ui`;
    lines.forEach((line, idx) => {
      ctx.fillText(line, x + 24, y + 86 + idx * (compact ? 38 : 31), mw - 48);
    });
  }

  private drawRecipeModal(w: number, h: number, skin: ThemeId = 'industrial'): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 20 : Math.min(620, w - 28);
    const mh = Math.min(compact ? 860 : 680, h - 32);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    const drawMiniPod = (cx: number, cy: number, size: number, color: CoreColor) => {
      this.drawCoreUnit(cx, cy, size, color, 1, skin);
    };

    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 14);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 14);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${compact ? 25 : 20}px system-ui, sans-serif`;
    ctx.fillText('六色武器 + 独立盾核', x + 20, y + (compact ? 42 : 36), mw - 135);
    this.addButton('close_modal', x + mw - (compact ? 98 : 78), y + 12, compact ? 80 : 60, compact ? 42 : 34, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 18 : 13);

    const titleH = compact ? 64 : 54;
    ctx.save();
    ctx.translate(0, y + titleH);
    ctx.scale(1, (mh - titleH) / ((compact ? 860 : 680) - titleH));
    ctx.translate(0, -y - titleH);
    const ruleH = compact ? 80 : 62;
    const ruleY = y + (compact ? 64 : 54);
    ctx.fillStyle = '#1e293b';
    this.fillRounded(x + 16, ruleY, mw - 32, ruleH, 10);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    this.strokeRounded(x + 16, ruleY, mw - 32, ruleH, 10);
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${compact ? 16 : 13}px system-ui, sans-serif`;
    ctx.fillText('① 同种同星相邻三合一升星，最高 ★3。独立盾核不参与混色。', x + 26, ruleY + (compact ? 30 : 24), mw - 52);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`② 同星异色原色相邻自动融合。蓝色${getSerpentWeaponName(skin, 'blue')}可连锁减速。`, x + 26, ruleY + (compact ? 60 : 48), mw - 52);

    const primTitleY = ruleY + ruleH + (compact ? 30 : 24);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `900 ${compact ? 17 : 13}px system-ui, sans-serif`;
    ctx.fillText(`三原色武器  /  红${getSerpentShortLabel(skin, 'red')} · 黄${getSerpentShortLabel(skin, 'yellow')} · 蓝${getSerpentShortLabel(skin, 'blue')}`, x + 20, primTitleY);
    const prims: PrimaryColor[] = ['red', 'yellow', 'blue'];
    const cardW = (mw - 48) / 3;
    const cardH = compact ? 156 : 126;
    const cardY = primTitleY + 12;
    prims.forEach((c, i) => {
      const spec = getWeaponSpec(c, 1);
      const cx = x + 16 + i * (cardW + 8);
      ctx.fillStyle = '#1e293b';
      this.fillRounded(cx, cardY, cardW, cardH, 10);
      ctx.strokeStyle = CORE_PALETTE[c].main;
      ctx.lineWidth = 2;
      this.strokeRounded(cx, cardY, cardW, cardH, 10);
      drawMiniPod(cx + cardW / 2, cardY + (compact ? 44 : 38), compact ? 64 : 54, c);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${compact ? 18 : 14}px system-ui, sans-serif`;
      const name = getSerpentWeaponName(skin, c);
      ctx.fillText(`${spec.colorLabel}·${name}`, cx + cardW / 2, cardY + (compact ? 100 : 84), cardW - 10);
      ctx.fillStyle = CORE_PALETTE[c].light;
      ctx.font = `800 ${compact ? 15 : 12}px system-ui, sans-serif`;
      ctx.fillText(`[${spec.roleTag}]`, cx + cardW / 2, cardY + (compact ? 122 : 102));
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `700 ${compact ? 14 : 11.5}px system-ui, sans-serif`;
      ctx.fillText(spec.tagline, cx + cardW / 2, cardY + (compact ? 144 : 118), cardW - 10);
    });

    const secTitleY = cardY + cardH + (compact ? 32 : 26);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `900 ${compact ? 17 : 13}px system-ui, sans-serif`;
    ctx.fillText('三大进阶混色合成公式（同级相邻自动融合）', x + 20, secTitleY);
    const rowStep = compact ? 124 : 94;
    const rowH = compact ? 112 : 84;
    MIX_RECIPES.forEach((r, i) => {
      const specA = getWeaponSpec(r.a, 1);
      const specB = getWeaponSpec(r.b, 1);
      const resSpec = getWeaponSpec(r.result, 1);
      const ry = secTitleY + 12 + i * rowStep;
      ctx.fillStyle = '#1e293b';
      this.fillRounded(x + 16, ry, mw - 32, rowH, 10);
      ctx.strokeStyle = CORE_PALETTE[r.result].main;
      ctx.lineWidth = 2;
      this.strokeRounded(x + 16, ry, mw - 32, rowH, 10);

      const podSz = compact ? 50 : 42;
      const resSz = compact ? 64 : 54;
      const midY = ry + rowH / 2;
      drawMiniPod(x + 52, midY, podSz, r.a);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = `900 ${compact ? 22 : 18}px system-ui`;
      ctx.fillText('+', x + 90, midY + 7);
      drawMiniPod(x + 128, midY, podSz, r.b);
      ctx.fillStyle = '#fde047';
      ctx.fillText('→', x + 168, midY + 7);
      drawMiniPod(x + 212, midY, resSz, r.result);

      const tx = x + (compact ? 256 : 244);
      const maxTw = mw - (tx - x) - 22;
      ctx.textAlign = 'left';
      const resName = getSerpentWeaponName(skin, r.result);
      const shortA = getSerpentShortLabel(skin, r.a);
      const shortB = getSerpentShortLabel(skin, r.b);
      ctx.fillStyle = CORE_PALETTE[r.result].light;
      ctx.font = `900 ${compact ? 20 : 16}px system-ui, sans-serif`;
      ctx.fillText(`${resSpec.colorLabel}·${resName}（${resSpec.roleTag}）`, tx, ry + (compact ? 38 : 30), maxTw);
      ctx.fillStyle = '#fde047';
      ctx.font = `800 ${compact ? 16 : 12.5}px system-ui, sans-serif`;
      ctx.fillText(`公式：${specA.colorLabel}(${shortA}) + ${specB.colorLabel}(${shortB})`, tx, ry + (compact ? 68 : 51), maxTw);
      ctx.fillStyle = '#f1f5f9';
      ctx.font = `700 ${compact ? 15 : 12.5}px system-ui, sans-serif`;
      ctx.fillText(resSpec.tagline, tx, ry + (compact ? 94 : 70), maxTw);
    });

    const sy = secTitleY + rowStep * 3 + 12;
    const sh = compact ? 74 : 56;
    ctx.fillStyle = '#10344d';
    this.fillRounded(x + 16, sy, mw - 32, sh, 10);
    drawMiniPod(x + 52, sy + sh / 2, sh * 0.8, 'shield');
    ctx.textAlign = 'left';
    ctx.fillStyle = '#89edff';
    ctx.font = `900 ${compact ? 18 : 15}px system-ui, sans-serif`;
    ctx.fillText(`独立盾核 · ${getSerpentWeaponName(skin, 'shield')}`, x + 93, sy + sh * 0.42, mw - 122);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `700 ${compact ? 15 : 12.5}px system-ui, sans-serif`;
    ctx.fillText('不参与混色 · 同星三合一升星 · 轻点优先护头', x + 93, sy + sh * 0.8, mw - 122);
    ctx.restore();
  }

  /**
   * Hollywood / Arcade Cinematic Boss Entrance & Command Broadcast Overlay:
   * - Pulsing crimson red-alert edge vignette (leaves center battlefield 100% playable!)
   * - Scrolling yellow/black industrial hazard tape strips at upper/lower edges
   * - Tactical Boss Dossier card with live Boss HD emblem, scanlines, threat class, escort manifest & commander quote!
   */
  private drawBossEntranceOverlay(intro: BossEntranceState, w: number, h: number, hasTopOrbitalPill = false): void {
    const ctx = this.ctx;
    const t = intro.elapsed;
    const remain = Math.max(0, intro.duration - t);
    const enterP = Math.min(1, t / 0.28);
    const exitP = Math.min(1, remain / 0.35);
    const alpha = enterP * exitP;
    if (alpha <= 0.01) return;

    const layout = this.getCombatHudLayout(w, h);
    const compact = layout.narrow;
    const pulse = 0.5 + 0.5 * Math.sin(t * 14);
    const rig = bossRig(intro.archetype);
    const accent = intro.archetype === 'alien_matriarch' || intro.archetype === 'alien_leviathan'
      ? '#4ade80'
      : intro.archetype === 'cyber_carrier' || intro.archetype === 'cyber_arbiter'
        ? '#38e8ff'
        : rig === 'helicarrier'
          ? '#38bdf8'
          : rig === 'kaiju_mech'
            ? '#fb923c'
            : '#ff3b30';
    const bossSpriteKey: SpriteKey = rig === 'alien_colossus'
      ? 'hd_alien_rex_head'
      : rig === 'alien_broodmother'
        ? 'hd_alien_hive_thorax'
        : rig === 'cyber_matrix'
          ? 'hd_cyber_matrix_core'
          : rig === 'cyber_arbiter'
            ? 'hd_cyber_arb_head'
            : rig === 'helicarrier'
              ? 'hd_boss_helicarrier'
              : rig === 'kaiju_mech'
                ? 'hd_boss_kaiju_mech'
                : 'hd_boss_train';

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Subtle crimson red-alert vignette framing screen perimeter
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.68);
    vig.addColorStop(0, 'rgba(220, 38, 38, 0)');
    vig.addColorStop(1, `rgba(220, 38, 38, ${(0.22 + pulse * 0.16).toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 2. Kinetic Top & Bottom Scrolling Hazard Warning Tape Strips (upper-clear zone below top HUD + safeArea!)
    const tapeH = compact ? 22 : 26;
    const cardH = compact ? 116 : 128;
    const totalH = tapeH * 2 + 10 + cardH + 8;
    const minTop = hasTopOrbitalPill ? layout.firstPillY + 46 : layout.hudBottomY + 16;
    const topTapeY = layout.portrait
      ? Math.max(minTop, Math.min(layout.bottomControlsTop - totalH - 16, layout.strategicTopY))
      : Math.max(minTop, 108 + this.safeArea.top);
    const drawHazardTape = (ty: number, dir: number) => {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, ty, w, tapeH); ctx.clip();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, ty, w, tapeH);
      ctx.fillStyle = '#111827';
      const stripeW = 22;
      const shift = ((t * 140 * dir) % (stripeW * 2) + stripeW * 2) % (stripeW * 2);
      for (let sx = -stripeW * 4 + shift; sx < w + stripeW * 4; sx += stripeW * 2) {
        ctx.beginPath();
        ctx.moveTo(sx, ty + tapeH);
        ctx.lineTo(sx + stripeW, ty + tapeH);
        ctx.lineTo(sx + stripeW + tapeH, ty);
        ctx.lineTo(sx + tapeH, ty);
        ctx.closePath();
        ctx.fill();
      }
      // Center dark warning ribbon band
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      const pillW = Math.min(w - 40, compact ? 290 : 410);
      ctx.fillRect((w - pillW) / 2, ty + 2, pillW, tapeH - 4);
      ctx.font = `900 ${compact ? 11 : 13}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = pulse > 0.45 ? '#fde047' : '#ff5252';
      ctx.fillText('⚠ WARNING // 特级战略威胁侵入 // EMERGENCY ALERT ⚠', w / 2, ty + tapeH - 7, pillW - 14);
      ctx.restore();
    };
    drawHazardTape(topTapeY, 1);

    // 3. Upper-Center Tactical Boss Dossier & Broadcast Card (slams in horizontally with crisp overshoot!)
    const slideOff = (1 - Math.pow(1 - enterP, 3)) * 0 + (1 - enterP) * -120;
    const cardW = Math.min(w - 24, compact ? 364 : 620);
    const cardX = (w - cardW) / 2 + slideOff;
    const cardY = topTapeY + tapeH + 10;

    // Armored dark tactical backing panel
    ctx.fillStyle = 'rgba(10, 17, 32, 0.92)';
    this.fillRounded(cardX, cardY, cardW, cardH, 12);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3.2;
    this.strokeRounded(cardX, cardY, cardW, cardH, 12);

    // Left Scanner Portrait Frame with real HD Boss sprite preview
    const portSz = compact ? 86 : 100;
    const portX = cardX + 12;
    const portY = cardY + (cardH - portSz) / 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    this.fillRounded(portX, portY, portSz, portSz, 9);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 2;
    this.strokeRounded(portX, portY, portSz, portSz, 9);
    const sp = spriteRegistry.get(bossSpriteKey);
    if (sp) {
      const sc = Math.min((portSz - 12) / Math.max(1, sp.width), (portSz - 12) / Math.max(1, sp.height));
      const dw = sp.width * sc;
      const dh = sp.height * sc;
      ctx.drawImage(sp, portX + (portSz - dw) / 2, portY + (portSz - dh) / 2, dw, dh);
    }
    // Animated holographic radar scanline passing across Boss portrait
    const scanY = portY + ((t * 95) % portSz);
    ctx.fillStyle = accent;
    ctx.globalAlpha = alpha * 0.55;
    ctx.fillRect(portX + 3, scanY, portSz - 6, 2.5);
    ctx.globalAlpha = alpha;

    // Right Boss Classification, Title, Force Manifest & Commander Broadcast Quote
    const tx = portX + portSz + 14;
    const maxTw = cardX + cardW - tx - 14;
    ctx.textAlign = 'left';

    // Threat class pill
    ctx.fillStyle = accent;
    ctx.font = `900 ${compact ? 11 : 12.5}px system-ui, sans-serif`;
    ctx.fillText(intro.callsign, tx, cardY + (compact ? 24 : 26), maxTw);

    // Bold metallic Boss Name
    ctx.font = `900 ${compact ? 22 : 28}px system-ui, sans-serif`;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.strokeText(intro.name, tx, cardY + (compact ? 50 : 58), maxTw);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(intro.name, tx, cardY + (compact ? 50 : 58), maxTw);

    // Fleet / Mech Battalion Escort Manifest
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${compact ? 11.5 : 13.5}px system-ui, sans-serif`;
    ctx.fillText(`编队配置：${intro.manifest}`, tx, cardY + (compact ? 74 : 84), maxTw);

    // Urgent Commander Radio Broadcast Quote
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `700 ${compact ? 11 : 13}px system-ui, sans-serif`;
    ctx.fillText(intro.quote, tx, cardY + (compact ? 98 : 109), maxTw);

    // Bottom hazard tape directly under the dossier card
    drawHazardTape(cardY + cardH + 8, -1);

    ctx.restore();
  }

  private drawBackdrop(w: number, h: number): void {
    this.ctx.fillStyle = 'rgba(15,23,42,0.78)';
    this.ctx.fillRect(0, 0, w, h);
  }

  /** Unmistakable prominent floating alert/confirmation popup card centered in the player's gaze */
  private drawToast(text: string, w: number, h: number, modal: UiModal, phase: GameEngine['phase'], hasStrategicBanner = false): void {
    const ctx = this.ctx;
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.72, w / 390)) : 1;
    const isDanger = text.startsWith('☠');
    const isWarn = text.startsWith('⚠');
    const isSuccess = !isDanger && !isWarn && (text.startsWith('✓') || text.startsWith('✦') || /已保存|已调换|已换装|已切换|已装配|已卖出|已扩编|已解锁|已免费|已到账|抽中|成功|已复制|已将/.test(text));
    const displayText = text.replace(/^[✓⚠☠]\s*/, '');
    const isError = isDanger || (/不足|无法|合成|需先|请先|请检查|失败|损坏|不可用|已满/.test(displayText) && !isSuccess && !isWarn);
    const accent = isSuccess ? '#34d399' : isError ? '#fb7185' : '#fbbf24';
    const bgTint = isSuccess ? 'rgba(6, 46, 38, 0.96)' : isError ? 'rgba(54, 12, 24, 0.97)' : 'rgba(38, 24, 8, 0.97)';

    const fontPx = Math.round((portrait ? 14.5 : 15.5) * s);
    ctx.save();
    ctx.font = `900 ${fontPx}px system-ui, sans-serif`;

    // Wrap cleanly into 1 or 2 crisp lines so long guidance NEVER gets squished!
    const maxCardW = Math.min(w - Math.round(32 * s), Math.round((portrait ? 344 : 490) * s));
    const iconColW = Math.round(36 * s);
    const padX = Math.round(16 * s);
    const maxTextW = maxCardW - iconColW - padX * 2;
    const lines: string[] = [];
    if (ctx.measureText(displayText).width <= maxTextW) {
      lines.push(displayText);
    } else {
      let cur = '';
      for (const ch of displayText) {
        if (ctx.measureText(cur + ch).width > maxTextW && cur.length > 0) {
          lines.push(cur);
          cur = ch;
        } else {
          cur += ch;
        }
      }
      if (cur) lines.push(cur);
    }

    const widestLine = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    const cardW = Math.min(maxCardW, Math.max(Math.round(180 * s), widestLine + iconColW + padX * 2 + Math.round(10 * s)));
    const lineH = Math.round(fontPx * 1.38);
    const cardH = Math.max(Math.round(54 * s), lines.length * lineH + Math.round(24 * s));
    const cx = (w - cardW) / 2;
    const cy = modal === 'bounties' ? (h + 666) / 2 + 12 : modal === 'armory'
      ? Math.round(h * (portrait ? 0.21 : 0.21) - cardH / 2)
      : modal !== 'none'
        ? Math.round(h * 0.34 - cardH / 2)
        : phase === 'title'
          ? Math.round(Math.max(this.safeArea.top, Math.min(this.stageTop + 10 * s, (this.stageTop + this.stageBottom) / 2 - 125 * s) - cardH / 2))
          : Math.round(h * (hasStrategicBanner ? 0.48 : 0.24) - cardH / 2);

    // Bold drop shadow + glowing outer ring so it jumps straight off any busy background!
    ctx.fillStyle = 'rgba(2, 6, 16, 0.78)';
    this.fillRounded(cx, cy + 7 * s, cardW, cardH, Math.round(15 * s));
    ctx.fillStyle = bgTint;
    this.fillRounded(cx, cy, cardW, cardH, Math.round(15 * s));

    // Top bright accent strip
    ctx.fillStyle = accent;
    this.fillRounded(cx + cardW * 0.32, cy + 1.5, cardW * 0.36, Math.max(3, 3 * s), 2 * s);

    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2.2, 2.2 * s);
    this.strokeRounded(cx, cy, cardW, cardH, Math.round(15 * s));

    // Semantic circular icon badge on the left
    const iconR = Math.round(13 * s);
    const iconX = cx + padX + iconR;
    const iconY = cy + cardH / 2;
    ctx.fillStyle = accent + '2e';
    ctx.beginPath(); ctx.arc(iconX, iconY, iconR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.8, 1.8 * s);
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(14 * s)}px system-ui, sans-serif`;
    ctx.fillText(isSuccess ? '✓' : '!', iconX, iconY + Math.round(5 * s));

    // Crisp wrapped message lines
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
    const textX = iconX + iconR + Math.round(12 * s);
    const totalTextH = lines.length * lineH;
    const firstBaseY = cy + (cardH - totalTextH) / 2 + fontPx * 0.88;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, textX, firstBaseY + idx * lineH, maxTextW);
    });
    ctx.restore();
  }
}
