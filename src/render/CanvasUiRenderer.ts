import { getSerpentShortLabel, getSerpentWeaponName, SERPENTS } from '../core/data/serpents';
import { computeHeadBaseHp } from '../core/data/survival';
import { getBossTierSpec } from '../core/data/bossTiers';
import { getDifficultyConfig } from '../core/data/difficulty';
import { bossRig, getBiomeDistrictName } from '../core/data/factions';
import { getCheapestAvailableCoreUpgrade, getMetaStats, CORE_UPGRADE_LIST, TACTICAL_TECH_LIST } from '../core/data/metaTech';
import { THEME_PROFILES } from '../core/data/themes';
import { getUpgradeCost, UPGRADE_CONFIGS } from '../core/data/waves';
import { getColorRecipeHint, getWeaponSpec, MIX_RECIPES } from '../core/data/weapons';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';
import { findNextMerge } from '../core/systems/MergeResolver';
import { MAX_SEGMENTS } from '../core/systems/SerpentSystem';
import type { BossEntranceState, CoreColor, CoreTier, PrimaryColor, TechKey, ThemeId, UpgradeKey } from '../core/types';
import { ARMORY_MAX_SLOTS, REINFORCEMENTS, START_SECTORS, type ArmoryTemplate, type StartSector } from '../core/data/armory';
import { headBarColor, CORE_PALETTE, getPodSpriteKey, getTurretSpriteKey, POD_SPRITE_BY_COLOR, TURRET_SPRITE_BY_COLOR } from './SerpentRenderer';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';
import { ArmoryHangarRenderer, type ArmoryRitualEffect } from './ArmoryHangarRenderer';

export type UiModal = 'armory' | 'none' | 'themes' | 'upgrades' | 'recipes' | 'settings' | 'privacy' | 'difficulty' | 'confirm_high_diff';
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
  | 'open_difficulty'
  | 'theme_step:-1'
  | 'theme_step:1'
  | `select_sector:${StartSector}`
  | 'armory:reset' | 'armory:toggle_presets' | `armory:scroll:${number}` | `armory:page:${number}`
  | `armory:serpent:${ThemeId}` | `armory:serpent_step:${number}` | `armory:sector_step:${number}`
  | `armory:skin:${ThemeId}` | `armory:ad_unlock_skin:${ThemeId}`
  | 'armory:roll' | 'armory:pending' | `armory:insert_pending:${number}` | `armory:move:${number}:${number}` | `armory:sell:${number}`
  | `armory:save:${number}` | `armory:load:${number}`
  | 'open_armory' | 'quick_dock' | 'cycle_dock'
  | 'armory:expand' | 'armory:fill' | `armory:fill:${CoreColor}` | 'armory:assist' | 'armory:toggle_vanguard' | 'armory:vanguard' | 'armory:purple' | 'armory:upgrade' | 'armory:reinforce'
  | `armory:template:${ArmoryTemplate}` | `armory:slot:${number}` | `armory:swap:${number}:${number}` | `armory:assign:${number}:${CoreColor}` | `armory:sector:${StartSector}` | `armory:color:${CoreColor}`
  | 'open_themes'
  | 'open_upgrades'
  | 'open_recipes'
  | 'open_settings'
  | 'open_privacy'
  | 'close_modal'
  | 'pause'
  | 'resume'
  | 'revive_ad'
  | 'double_coins_ad'
  | 'restart'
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
  | `trial_theme:${ThemeId}`
  | `ad_unlock_theme:${ThemeId}`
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
  armorySlot = 0;
  armoryPage = 0;
  armoryPresetsOpen = false;
  armoryPreviewSkin: ThemeId | null = null;
  armoryDrag: ArmoryDragState | null = null;
  onArmorySfx?: (event: ArmorySfxEvent) => void;
  private armoryEngineRef: GameEngine | null = null;
  private readonly armoryHangar = new ArmoryHangarRenderer();
  conflicts: number[] = [];
  vanguard = false;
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

  render(engine: GameEngine, save: GameSaveV2, modal: UiModal, toastText = '', isMuted = false): void {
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
      if (engine.phase === 'playing') {
        this.drawBottomControls(engine, w, h);
        if (engine.bossEntrance) {
          this.drawBossEntranceOverlay(engine.bossEntrance, w, h);
        } else if (engine.drag?.active && !engine.drag.preview) {
          this.drawDragRecipeRibbon(engine, w, h);
        } else if (!engine.drag?.active && engine.tutorialStep < 3) {
          this.drawTutorialGuide(engine, w, h);
        } else if (!engine.drag?.active) {
          this.drawCombatBanner(engine, w, h);
        }
      }
    }
    if (modal !== 'none' || engine.phase === 'paused' || engine.phase === 'gameover') this.hitRects = [];
    if (modal === 'none' && (engine.phase === 'paused' || engine.phase === 'gameover')) this.drawStatusModal(engine, save, w, h);
    if (modal === 'armory') this.drawArmory(engine, save, w, h);
    if (modal === 'themes') this.drawThemeModal(engine, save, w, h);
    if (modal === 'difficulty') this.drawDifficultyModal(engine, w, h);
    if (modal === 'confirm_high_diff') this.drawHighDiffConfirmModal(engine, w, h);
    if (modal === 'upgrades') this.drawUpgradeModal(engine, save, w, h);
    if (modal === 'recipes') this.drawRecipeModal(w, h, engine.activeSerpent);
    if (modal === 'settings') this.drawSettingsModal(save, w, h);
    if (modal === 'privacy') this.drawPrivacyModal(w, h);
    if (toastText) {
      this.drawToast(toastText, w, h, modal, engine.phase);
    }
    this.ctx.restore();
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
    this.armoryEngineRef = engine;
    const hit = this.hitTest(x, y);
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
    // Normalize portrait logical units (e.g. 640x1385 mapped onto 390x844 CSS) so mobile CSS typography & touch targets hit exact mainstream specs!
    const s = portrait ? Math.max(1, Math.min(1.72, w / 390)) : 1;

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
    const ageW = pillH;

    // Clean 8+ compliance square badge (clickable -> opens age-rating & privacy compliance notice directly!)
    this.drawMattePill(ageX, barY, ageW, pillH, Math.round(10 * s), 'rgba(16, 46, 32, 0.92)', 'rgba(74, 222, 128, 0.50)');
    this.hitRects.push({ id: 'open_privacy', x: ageX - 6 * s, y: barY - 6 * s, w: ageW + 12 * s, h: pillH + 12 * s });
    ctx.save();
    ctx.fillStyle = '#4ade80';
    ctx.font = `900 ${Math.round(13 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('8+', ageX + ageW / 2, barY + pillH * 0.65);

    // Clean Record capsule
    const recX = ageX + ageW + Math.round(8 * s);
    const recText = `第${save.bestDistrict}区 · ${this.formatCompactNum(save.bestScore)}`;
    ctx.font = `800 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    const recW = Math.min(portrait ? w * 0.44 : 210, ctx.measureText(recText).width + Math.round(30 * s));
    this.drawMattePill(recX, barY, recW, pillH, pillH / 2, 'rgba(13, 22, 38, 0.88)', 'rgba(148, 163, 184, 0.28)');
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

    // Top-right: Clean circular Settings Gear button + Gold Coin capsule
    const setSize = pillH;
    const setX = w - setSize - Math.max(Math.round(12 * s), rightSafe);
    this.drawMattePill(setX, barY, setSize, pillH, Math.round(10 * s), 'rgba(15, 25, 45, 0.90)', 'rgba(148, 163, 184, 0.30)');
    this.drawGearIcon(setX + setSize / 2, barY + pillH / 2, 9.2 * s, '#cbd5e1');
    this.hitRects.push({ id: 'open_settings', x: setX - 6 * s, y: barY - 6 * s, w: setSize + 12 * s, h: pillH + 12 * s });

    ctx.save();
    const coinText = this.formatCompactNum(save.coins);
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    const coinW = Math.max(Math.round(82 * s), ctx.measureText(coinText).width + Math.round(36 * s));
    const coinX = setX - coinW - Math.round(8 * s);
    this.drawMattePill(coinX, barY, coinW, pillH, pillH / 2, 'rgba(30, 23, 10, 0.90)', 'rgba(250, 204, 21, 0.45)');
    const ccx = coinX + 16 * s;
    const ccy = barY + pillH / 2;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.arc(ccx, ccy, 7.2 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(ccx - 1.8 * s, ccy - 1.8 * s, 2.2 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(coinText, coinX + 28 * s, barY + pillH * 0.66, coinW - 34 * s);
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

    // ==================== 3. BOTTOM DECK GEOMETRY ====================
    const footerH = Math.round(18 * s);
    const dockH = Math.round((portrait ? 72 : 70) * s);
    const dockW = portrait ? w : Math.min(620, w - 32);
    const dockX = (w - dockW) / 2;
    const dockY = h - botSafe - footerH - dockH;

    const rowW = portrait ? Math.min(w - Math.round(32 * s) - leftSafe - rightSafe, Math.round(356 * s)) : 450;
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
    const themeProfile = THEME_PROFILES[engine.themeId];
    const biomeName = themeProfile.name.slice(0, 4);
    const themeAccent = engine.themeId === 'cyber' ? '#38bdf8' : engine.themeId === 'alien' ? '#4ade80' : '#fb923c';
    const canStepTheme = engine.unlockedThemes.length > 1;

    // 4A. High-Difficulty Safety Warning Ribbon (unmistakably floats above Control Bar whenever 困难/地狱 is active!)
    if (isHighDiff) {
      const warnH = Math.round((portrait ? 26 : 27) * s);
      const warnY = ctrlY - Math.round(8 * s) - warnH;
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
        ? `☠ 高难预警：当前【地狱难度·第10区】`
        : `⚠ 高难预警：当前【困难难度·第7区】`;
      ctx.fillText(warnTxt, rowX + Math.round(12 * s), warnY + warnH * 0.67, resetX - rowX - Math.round(18 * s));
      ctx.restore();

      this.hitRects.push({ id: 'reset_easy_only', x: resetX - 4 * s, y: warnY - 3 * s, w: resetW + 10 * s, h: warnH + 6 * s });
      this.hitRects.push({ id: 'open_difficulty', x: rowX, y: warnY - 2 * s, w: resetX - rowX - 4 * s, h: warnH + 4 * s });
    }

    // 4B. Left Pill: Direct Map Switcher (`< [swatch] 苍穹重工港 >`)
    ctx.save();
    this.drawMattePill(mapX, ctrlY, mapW, ctrlH, Math.round(11 * s), 'rgba(11, 19, 34, 0.92)', themeAccent + '66');
    const mStepW = Math.round(30 * s);
    for (const [dir, cx] of [[-1, mapX + Math.round(15 * s)], [1, mapX + mapW - Math.round(15 * s)]] as const) {
      ctx.strokeStyle = canStepTheme ? '#e2e8f0' : '#475569';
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
    const mapLabel = themeProfile.name;
    ctx.font = `900 ${Math.round((portrait ? 12 : 12.8) * s)}px system-ui, sans-serif`;
    const mapLabelW = Math.min(mapW - mStepW * 2 - 22 * s, ctx.measureText(mapLabel).width);
    const swSz = Math.round(9 * s);
    const mapGroupW = swSz + Math.round(7 * s) + mapLabelW;
    const mapStart = mapX + (mapW - mapGroupW) / 2;
    ctx.fillStyle = themeAccent;
    this.fillRounded(mapStart, ctrlY + (ctrlH - swSz) / 2, swSz, swSz, 3 * s);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(mapLabel, mapStart + swSz + Math.round(7 * s), ctrlY + ctrlH * 0.65, mapW - mStepW * 2 - 22 * s);
    ctx.restore();

    this.hitRects.push({ id: 'theme_step:-1', x: mapX, y: ctrlY - 3 * s, w: mStepW + 6 * s, h: ctrlH + 6 * s });
    this.hitRects.push({ id: 'theme_step:1', x: mapX + mapW - mStepW - 6 * s, y: ctrlY - 3 * s, w: mStepW + 6 * s, h: ctrlH + 6 * s });
    this.hitRects.push({ id: 'open_themes', x: mapX + mStepW + 6 * s, y: ctrlY - 3 * s, w: mapW - (mStepW + 6 * s) * 2, h: ctrlH + 6 * s });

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
          { col: '#22c55e', label: '共生寄生' },
          { col: '#38bdf8', label: '棘刺孢盾' },
        ],
      },
    }[engine.activeSerpent];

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
    const innerW = innerRight - innerLeft;

    const headBoxSz = Math.round(40 * s);
    const headCx = innerLeft + headBoxSz / 2;
    const headCy = serpY + serpH * 0.45;
    ctx.fillStyle = 'rgba(7, 13, 26, 0.85)';
    this.fillRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));
    ctx.strokeStyle = serpentBadge.accent + '55';
    ctx.lineWidth = Math.max(1.2, s);
    this.strokeRounded(headCx - headBoxSz / 2, headCy - headBoxSz / 2, headBoxSz, headBoxSz, Math.round(11 * s));

    const activeHeadSp = spriteRegistry.get(`hd_head_${engine.activeSerpent}`);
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
    const sName = SERPENTS[engine.activeSerpent].name;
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
    for (const tag of serpentBadge.tags) {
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
      ctx.fillStyle = engine.activeSerpent === id ? serpentBadge.accent : 'rgba(148, 163, 184, 0.34)';
      this.fillRounded(sx, segY, segW, segH, segH / 2);
    });
    ctx.restore();

    const stepHitW = stepBtn + stepPad + Math.round(14 * s);
    this.hitRects.push({ id: 'armory:serpent_step:-1', x: serpX, y: serpY, w: stepHitW, h: serpH });
    this.hitRects.push({ id: 'armory:serpent_step:1', x: serpX + serpW - stepHitW, y: serpY, w: stepHitW, h: serpH });
    this.hitRects.push({ id: 'armory:serpent_step:1', x: serpX + stepHitW, y: serpY, w: serpW - stepHitW * 2, h: serpH });

    // ==================== 6. CLEAN MODERN PRIMARY CTA ROW (PLAY + VANGUARD) ====================
    const boostW = portrait ? Math.round(rowW * 0.30) : 132;
    const rowGap = Math.round(10 * s);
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

    const boostX = rowX + playW + rowGap;
    this.drawModernButton(
      boostX, ctaY, boostW, ctaH, Math.round(14 * s), ctaDepth,
      this.vanguard ? '#10b981' : '#7c3aed',
      this.vanguard ? '#047857' : '#5b21b6',
      this.vanguard ? '#064e3b' : '#3b0764',
      this.vanguard ? 'rgba(167, 243, 208, 0.72)' : 'rgba(221, 214, 254, 0.62)',
    );
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = `900 ${Math.round(13 * s)}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(this.vanguard ? '✓ 已启用' : '▶ 先锋增援', boostX + boostW / 2, ctaY + ctaH * 0.44, boostW - 10 * s);
    ctx.font = `800 ${Math.round(11 * s)}px system-ui, sans-serif`;
    ctx.fillStyle = this.vanguard ? '#d1fae5' : '#fde047';
    ctx.fillText('+5核含★2', boostX + boostW / 2, ctaY + ctaH * 0.76, boostW - 10 * s);
    ctx.restore();
    this.hitRects.push({ id: 'armory:toggle_vanguard', x: boostX, y: ctaY, w: boostW, h: ctaH + ctaDepth });

    // ==================== 7. SLEEK MODERN FLAT-VECTOR BOTTOM NAVIGATION BAR ====================
    const cheapestUpgrade = getCheapestAvailableCoreUpgrade(save.upgrades);
    const canAffordUpgrade = cheapestUpgrade !== null && save.coins >= cheapestUpgrade;
    const armoryFull = engine.armory.state.unlockedSlots >= ARMORY_MAX_SLOTS;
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

      const box = Math.round(32 * s);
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
      ctx.fillText(tab.sub, tcx, boxY + box + Math.round(28 * s), tabW - 8 * s);

      if (tab.pip) {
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
    const boss = engine.combat.enemies.find(e => e.kind === 'boss');
    const ratio = Math.max(0, Math.min(1, boss ? boss.hp / boss.maxHp : engine.destruction / engine.destructionTarget));
    const startSec = engine.armory.selectedStartDistrict;
    const diffTag = startSec >= 10 ? '☠地狱 · ' : startSec >= 7 ? '⚠困难 · ' : startSec >= 4 ? '普通 · ' : '';
    const districtLabel = diffTag + getBiomeDistrictName(engine.combat.layout.id, engine.district) + ' · 第' + engine.district + '区';
    const diffCfg = getDifficultyConfig(engine.district);
    const bossEta = !boss && engine.destruction >= engine.destructionTarget && engine.combat.districtElapsedSec < diffCfg.minPreBossSec
      ? Math.max(1, Math.ceil(diffCfg.minPreBossSec - engine.combat.districtElapsedSec))
      : 0;
    const bossTierTag = boss ? getBossTierSpec(boss.bossTier ?? 1, true).label : '';
    const title = boss?.bossName
      ? `⚠ ${boss.bossName} [${bossTierTag}]`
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
    const controlsWidth = pillW * 3 + pillGap * 3 + pauseSize + (compact ? 16 : 18) + rightOff;
    const controls = w - controlsWidth;
    const energyWidth = compact ? Math.max(180, controls - x - 20) : 252;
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
    const showSegBadge = nearCap || (segCount >= 10 && barW >= 220);
    let badgeWidth = 0;
    if (showSegBadge) {
      const full = segCount >= MAX_SEGMENTS;
      const capLabel = full ? `${segCount}/${MAX_SEGMENTS} 满编` : nearCap ? `节段 ${segCount}/${MAX_SEGMENTS}` : `节段 ${segCount}`;
      ctx.font = `900 ${compact ? 15 : 13}px system-ui`;
      badgeWidth = ctx.measureText(capLabel).width + 16;
      const cxCap = barX + barW - badgeWidth;
      const cyCap = barY + barH + 5;
      ctx.fillStyle = full ? '#713f12ee' : '#101c2dde';
      this.fillRounded(cxCap, cyCap, badgeWidth, compact ? 24 : 20, 8);
      ctx.strokeStyle = full ? '#fde047' : '#7dd3fc';
      ctx.lineWidth = 1.6;
      this.strokeRounded(cxCap, cyCap, badgeWidth, compact ? 24 : 20, 8);
      ctx.textAlign = 'center';
      ctx.fillStyle = full ? '#fef08a' : '#e0f2fe';
      ctx.fillText(capLabel, cxCap + badgeWidth / 2, cyCap + (compact ? 17.5 : 14.5));
    }

    const titleMaxW = showSegBadge ? Math.max(80, barW - badgeWidth - 10) : barW * 0.9;
    ctx.textAlign = 'left';
    ctx.font = `900 ${compact ? 24 : 21}px system-ui`;
    ctx.strokeStyle = INK; ctx.lineWidth = 5;
    const titleY = barY + barH + (compact ? 24 : 21);
    ctx.strokeText(title, barX + 3, titleY, titleMaxW);
    ctx.fillStyle = boss || bossEta > 0 ? '#fde047' : '#fff';
    ctx.fillText(title, barX + 3, titleY, titleMaxW);

    ctx.textAlign = 'right';
    const pctLabel = (boss ? 'BOSS ' : '') + Math.ceil(ratio * 100) + '%';
    ctx.font = `italic 900 ${compact ? 19 : 16}px system-ui`;
    ctx.strokeText(pctLabel, barX + barW - 6, barY + barH - 4);
    ctx.fillStyle = '#fff';
    ctx.fillText(pctLabel, barX + barW - 6, barY + barH - 4);

    // Row 2 on Portrait (clean +10px breathing room below district/segment row!) vs Row 1 right on Desktop
    const ctrlY = (compact ? 92 : 15) + topOff;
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
    const pill = (id: UiActionId, px: number, label: string, active: boolean, gold = false) => {
      ctx.fillStyle = gold ? '#5b3908ee' : active ? '#164f69ed' : '#101c2dde';
      this.fillRounded(px, ctrlY, pillW, pillH, 17);
      ctx.strokeStyle = gold ? '#fde047' : active ? '#76f5ff' : '#e8f4ffbb';
      ctx.lineWidth = 2; this.strokeRounded(px, ctrlY, pillW, pillH, 17);
      ctx.font = `900 ${compact ? 21 : 17}px system-ui`; ctx.textAlign = 'center';
      ctx.fillStyle = gold ? '#fef08a' : '#fff'; ctx.fillText(label, px + pillW / 2, ctrlY + pillH * 0.66);
      this.hitRects.push({ id, x: px - 3, y: ctrlY - 6, w: pillW + 6, h: pillH + 14 });
    };
    pill('open_recipes', controls, '配方', false, true);
    pill('toggle_control', controls + pillW + pillGap, auto ? '自动' : '手动', auto);
    pill('toggle_mute', controls + (pillW + pillGap) * 2, isMuted ? '静音' : '音效', false);
    const pauseX = controls + (pillW + pillGap) * 3 + 2;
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

  private drawCombatBanner(engine: GameEngine, w: number, h: number): void {
    if (!engine.bannerText || engine.bannerTimer <= 0) return;
    const ctx = this.ctx;
    const portrait = h > w;
    const y = (portrait ? 149 : 84) + this.safeArea.top;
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

  /** Non-intrusive live interactive first-run tutorial overlay (3 crisp steps, zero blocking walls!) */
  private drawTutorialGuide(engine: GameEngine, w: number, h: number): void {
    const step = engine.tutorialStep;
    if (step >= 3) return;
    const ctx = this.ctx;
    const portrait = h > w;
    const t = engine.elapsedSec;

    // Step 0 live spatial cue: animated pulsing trajectory line from first airdrop directly to serpent!
    if (step === 0 && engine.airdrops.length > 0) {
      const drop = engine.airdrops[0];
      const from = engine.worldToScreen(drop.x, drop.y);
      const tail = engine.serpent.segments[engine.serpent.segments.length - 1];
      const to = engine.worldToScreen(tail ? tail.x : engine.serpent.headX, tail ? tail.y : engine.serpent.headY);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 36 && from.x > 20 && from.x < w - 20 && from.y > 70 && from.y < h - 70) {
        ctx.save();
        // Pulsing beacon ring around the target airdrop
        const pulse = 0.5 + 0.5 * Math.sin(t * 7);
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.55 + pulse * 0.45).toFixed(3)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(from.x, from.y, 32 + pulse * 10, 0, Math.PI * 2);
        ctx.stroke();

        // Marching dashed drag trajectory from drop -> serpent
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.86)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -(t * 60);
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated gliding touch-dot traveling along the drag path
        const prog = (t * 0.85) % 1;
        const gx = from.x + dx * prog;
        const gy = from.y + dy * prog;
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(gx, gy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    const msg = step === 0
      ? '引导 1/3：拖起发光空投核插入蛇身（或轻点智能装配）'
      : step === 1
        ? '引导 2/3：同色 ×3 自动升星 · 异色相邻自动融合进阶武器'
        : '引导 3/3：点击敌军/Boss 部件可集火 · 右下角开启氮气加速';
    const skipLabel = step === 2 ? '完成' : '跳过';
    const y = (portrait ? 148 : 78) + this.safeArea.top;
    const barW = Math.min(w - 28, portrait ? 540 : 620);
    const barH = 42;
    const x = (w - barW) / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 19, 36, 0.92)';
    this.fillRounded(x, y, barW, barH, 12);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.2;
    this.strokeRounded(x, y, barW, barH, 12);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#fef08a';
    ctx.font = `900 ${portrait ? 15 : 14.5}px system-ui, sans-serif`;
    ctx.fillText(msg, x + 16, y + 26, barW - 92);

    const btnW = 62;
    const btnH = 28;
    const bx = x + barW - btnW - 8;
    const by = y + (barH - btnH) / 2;
    ctx.fillStyle = '#334155';
    this.fillRounded(bx, by, btnW, btnH, 7);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    this.strokeRounded(bx, by, btnW, btnH, 7);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 12.5px system-ui, sans-serif';
    ctx.fillText(skipLabel, bx + btnW / 2, by + 19);
    this.hitRects.push({ id: 'skip_tutorial', x: bx - 4, y: by - 4, w: btnW + 8, h: btnH + 8 });
    ctx.restore();
  }

  private drawBottomControls(engine: GameEngine, w: number, h: number): void {
    const ctx = this.ctx;
    const x = w - 52 - this.safeArea.right, y = h - 54 - this.safeArea.bottom;
    const s = engine.serpent;
    const cooling = s.boostCooldown > 0 && !s.isBoosting;
    ctx.save();
    ctx.translate(x, y);
    const glass = ctx.createLinearGradient(0, -27, 0, 27);
    glass.addColorStop(0, cooling ? '#748197bd' : '#fff3a3ee');
    glass.addColorStop(0.48, cooling ? '#334155da' : '#ffb000e8');
    glass.addColorStop(1, cooling ? '#152037ed' : '#ed5202de');
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.fillStyle = glass; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff';
    if (cooling) {
      ctx.beginPath();
      ctx.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - s.boostCooldown / s.boostMaxCooldown));
      ctx.strokeStyle = '#ffb21b'; ctx.lineWidth = 5; ctx.stroke();
      ctx.textAlign = 'center'; ctx.font = '900 20px system-ui';
      ctx.fillText(Math.ceil(s.boostCooldown) + 's', 0, 7);
    } else {
      ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 4;
      for (const dx of [-14, 1]) {
        ctx.beginPath(); ctx.moveTo(dx,-12); ctx.lineTo(dx + 8,-12); ctx.lineTo(dx + 17,0);
        ctx.lineTo(dx + 8,12); ctx.lineTo(dx,12); ctx.lineTo(dx + 8,0); ctx.closePath();
        ctx.stroke(); ctx.fill();
      }
    }
    ctx.restore();
    const hp = s.headCoreHp / s.headCoreMaxHp;
    const left = 22 + this.safeArea.left;
    const color = headBarColor(engine);
    ctx.save();
    ctx.fillStyle = '#101c2ded'; this.fillRounded(left, y - 27, 220, 54, 12);
    ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.font = '900 19px system-ui';
    const status = engine.ospGrace > 0 ? '保护' : hp < 0.25 ? '危急' : hp <= 0.5 ? '坚韧' : '头甲';
    ctx.fillText(status + '  ' + Math.ceil(s.headCoreHp) + ' / ' + s.headCoreMaxHp, left + 12, y - 1, 196);
    ctx.fillRect(left + 12, y + 7, 196 * Math.max(0, hp), 10);
    if (engine.ospGrace > 0) {
      ctx.strokeStyle = color; ctx.lineWidth = 4; this.strokeRounded(left, y - 27, 220, 54, 12);
    }
    ctx.restore();
    const count = engine.airdrops.length - engine.rewardDrops.ambientCount;
    if (count && !engine.drag && !engine.serpentCollapseTimer) {
      const label = engine.quickDockActive ? '装配中' : '一键装配';
      const pw = h > w ? 206 : 168, ph = h > w ? 66 : 48;
      this.addButton('quick_dock', x + 34 - pw, y - ph - 54, pw, ph, label + ' ×' + count, '#14b8a6', '#115e59', '#fff', h > w ? 26 : 20);
    }
    if (s.overdriveTimer > 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '900 19px system-ui';
      ctx.fillStyle = INK;
      this.fillRounded(w / 2 - 110, y - 20, 220, 40, 12);
      ctx.fillStyle = '#fde047';
      ctx.fillText('超载  +35%   ' + Math.ceil(s.overdriveTimer) + 's', w / 2, y + 7);
      ctx.restore();
    }
    this.hitRects.push({ id: 'boost', x: x - 40, y: y - 40, w: 80, h: 80 });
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
      ctx.drawImage(turret, -tw * 0.45, -th / 2, tw, th);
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
      red: '重装导弹', yellow: '双联机炮', blue: '护盾发生',
      orange: '烈焰喷射', green: '纳米修复', purple: '棱镜激光',
    };
    const cardName = mut?.name
      ? mut.name.replace(/^重装/, '').slice(0, 4)
      : cardNameMap[color];
    let summary = spec.tagline;
    if (spec.role === 'offense') {
      const rate = (1 / Math.max(0.05, spec.cooldown)).toFixed(1).replace(/\.0$/, '');
      summary = `${spec.tagline} · 伤害 ${spec.damage} · ${rate}发/秒`;
    } else if (spec.kind === 'shield') {
      summary = `${spec.tagline} · 护盾 +${spec.shieldHp} · 覆及 ${spec.supportTargets} 节`;
    } else if (spec.kind === 'heal') {
      summary = `${spec.tagline} · 每次回血 +${spec.healAmount} · 轻盾 +${spec.emergencyShield}`;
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
        const bGap = Math.round(6 * s);
        const bw = (rw - bGap * 2) / 3;
        const btns: Array<{ id: UiActionId; lbl: string; t: string; b: string; l: string; r: string; tc: string }> = [
          { id: `trial_theme:${id}`, lbl: '试玩', t: '#38bdf8', b: '#1d4ed8', l: '#1e3a8a', r: 'rgba(186,230,253,0.7)', tc: '#ffffff' },
          { id: `ad_unlock_theme:${id}`, lbl: `广告${engine.themeAdProgress[id]}/3`, t: '#a855f7', b: '#6d28d9', l: '#3b0764', r: 'rgba(233,213,255,0.65)', tc: '#ffffff' },
          { id: `coin_unlock_theme:${id}`, lbl: `${p.unlockCoins}币`, t: '#facc15', b: '#ca8a04', l: '#713f12', r: 'rgba(254,249,195,0.75)', tc: '#0f172a' },
        ];
        btns.forEach((bt, bi) => {
          const bx = rx + bi * (bw + bGap);
          this.drawModernButton(bx, btnY, bw, btnH, Math.round(9 * s), btnDepth, bt.t, bt.b, bt.l, bt.r);
          ctx.fillStyle = bt.tc;
          ctx.font = `900 ${Math.round(10.8 * s)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(bt.lbl, bx + bw / 2, btnY + btnH * 0.65, bw - 6 * s);
          this.hitRects.push({ id: bt.id, x: bx, y: btnY, w: bw, h: btnH + btnDepth });
        });
      }
    });
    ctx.restore();
  }

  /** Clean, scannable Difficulty Picker modal preventing accidental blind difficulty switches */
  private drawDifficultyModal(engine: GameEngine, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.65, w / 390)) : 1;
    const mw = portrait ? w - Math.round(24 * s) : Math.min(540, w - 40);
    const pad = Math.round(16 * s);
    const cardH = Math.round((portrait ? 78 : 74) * s);
    const cardGap = Math.round(10 * s);
    const hdrH = Math.round(58 * s);
    const mh = Math.min(h - Math.round(28 * s), hdrH + pad + cardH * 4 + cardGap * 3 + Math.round(22 * s));
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    ctx.save();
    this.drawMattePill(x, y, mw, mh, Math.round(18 * s), 'rgba(10, 17, 32, 0.97)', 'rgba(148, 163, 184, 0.34)');

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText('选择出击难度', x + pad, y + Math.round(31 * s));
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
    ctx.fillText(`当前蛇身 ${engine.armory.state.slots.length} 节 · 最高抵达第 ${engine.armory.bestDistrict} 区`, x + pad, y + Math.round(49 * s));

    const closeW = Math.round(58 * s);
    const closeH = Math.round(30 * s);
    const closeX = x + mw - pad - closeW;
    const closeY = y + Math.round(14 * s);
    this.drawMattePill(closeX, closeY, closeW, closeH, Math.round(9 * s), 'rgba(30, 41, 59, 0.94)', 'rgba(148, 163, 184, 0.42)');
    ctx.fillStyle = '#f1f5f9';
    ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('关闭', closeX + closeW / 2, closeY + closeH * 0.67);
    this.hitRects.push({ id: 'close_modal', x: closeX - 4 * s, y: closeY - 4 * s, w: closeW + 8 * s, h: closeH + 8 * s });

    const tiers: ReadonlyArray<{
      sector: StartSector;
      title: string;
      badge: string;
      desc: string;
      rec: string;
      accent: string;
      bg: string;
    }> = [
      { sector: 1, title: '简单难度 · 第1区起步', badge: '新手推荐', desc: '标准敌军火力与节奏，轻松发育体验合成乐趣', rec: '适合所有编队', accent: '#34d399', bg: 'rgba(16, 185, 129, 0.14)' },
      { sector: 4, title: '普通难度 · 第4区起步', badge: '进阶挑战', desc: '敌方装甲与精英编队提速，高产金币与高阶掉落', rec: '推荐 8+ 节蛇身', accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)' },
      { sector: 7, title: '困难难度 · 第7区起步', badge: '⚠ 高危预警', desc: '重装机甲与密集弹幕压制，走位失误极易暴毙', rec: '推荐 12+ 节含★2', accent: '#c084fc', bg: 'rgba(168, 85, 247, 0.16)' },
      { sector: 10, title: '地狱难度 · 第10区起步', badge: '☠ 极高难度', desc: '开局即迎终极旗舰级火力覆盖，仅限满配老手', rec: '推荐 18+ 节高星', accent: '#fb7185', bg: 'rgba(244, 63, 94, 0.18)' },
    ];

    const active = engine.armory.selectedStartDistrict;
    tiers.forEach((t, idx) => {
      const cy = y + hdrH + Math.round(6 * s) + idx * (cardH + cardGap);
      const cx = x + pad;
      const cw = mw - pad * 2;
      const unlocked = t.sector <= engine.armory.bestDistrict;
      const selected = active === t.sector;

      this.drawMattePill(
        cx, cy, cw, cardH, Math.round(13 * s),
        selected ? t.bg : unlocked ? 'rgba(15, 23, 42, 0.90)' : 'rgba(15, 23, 42, 0.56)',
        selected ? t.accent : unlocked ? t.accent + '44' : 'rgba(71, 85, 105, 0.35)',
      );

      // Left accent bar
      ctx.fillStyle = unlocked ? t.accent : '#475569';
      this.fillRounded(cx + 2, cy + 10 * s, Math.max(3.5, 3.5 * s), cardH - 20 * s, 2 * s);

      const btnW = Math.round((portrait ? 74 : 84) * s);
      const btnH = Math.round(32 * s);
      const btnX = cx + cw - btnW - Math.round(10 * s);
      const btnY = cy + (cardH - btnH) / 2;
      const textLeft = cx + Math.round(16 * s);
      const textMaxW = btnX - textLeft - Math.round(10 * s);

      // Title + Threat Badge
      ctx.textAlign = 'left';
      ctx.fillStyle = unlocked ? '#ffffff' : '#64748b';
      ctx.font = `900 ${Math.round((portrait ? 13.5 : 14.5) * s)}px system-ui, sans-serif`;
      const titleW = Math.min(textMaxW * 0.68, ctx.measureText(t.title).width);
      ctx.fillText(t.title, textLeft, cy + Math.round(25 * s), textMaxW * 0.68);

      ctx.font = `800 ${Math.round(9.8 * s)}px system-ui, sans-serif`;
      const bw = ctx.measureText(t.badge).width + Math.round(12 * s);
      const bh = Math.round(17 * s);
      const bx = Math.min(btnX - bw - Math.round(6 * s), textLeft + titleW + Math.round(7 * s));
      const by = cy + Math.round(11 * s);
      ctx.fillStyle = unlocked ? t.accent + '28' : 'rgba(71, 85, 105, 0.25)';
      this.fillRounded(bx, by, bw, bh, bh / 2);
      ctx.fillStyle = unlocked ? t.accent : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(t.badge, bx + bw / 2, by + bh * 0.72);

      // Desc + Recommendation
      ctx.textAlign = 'left';
      ctx.fillStyle = unlocked ? '#cbd5e1' : '#64748b';
      ctx.font = `700 ${Math.round(10.8 * s)}px system-ui, sans-serif`;
      ctx.fillText(t.desc, textLeft, cy + Math.round(46 * s), textMaxW);

      ctx.fillStyle = unlocked ? '#94a3b8' : '#475569';
      ctx.font = `800 ${Math.round(10 * s)}px system-ui, sans-serif`;
      ctx.fillText(unlocked ? t.rec : `🔒 抵达第 ${t.sector} 区后解锁`, textLeft, cy + Math.round(64 * s), textMaxW);

      // Right action pill
      if (selected) {
        this.drawMattePill(btnX, btnY, btnW, btnH, Math.round(9 * s), t.accent + '30', t.accent);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${Math.round(11.5 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('✓ 已选择', btnX + btnW / 2, btnY + btnH * 0.66);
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
    const mw = portrait ? w - Math.round(32 * s) : Math.min(460, w - 40);
    const mh = Math.round((portrait ? 248 : 236) * s);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    const sec = engine.armory.selectedStartDistrict;
    const isHell = sec >= 10;
    const accent = isHell ? '#fb7185' : '#c084fc';
    const diffName = isHell ? '地狱难度（第10区起步）' : '困难难度（第7区起步）';
    const recSegs = isHell ? 18 : 12;
    const curSegs = engine.armory.state.slots.length;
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

    // Warning emblem + headline
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `900 ${Math.round(28 * s)}px system-ui, sans-serif`;
    ctx.fillText(isHell ? '☠' : '⚠', x + mw / 2, y + Math.round(46 * s));

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText(`即将进入 ${diffName}`, x + mw / 2, y + Math.round(76 * s), mw - pad * 2);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `700 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    ctx.fillText('高难度敌军装甲厚、弹幕极其密集，极易开局战败！', x + mw / 2, y + Math.round(108 * s), mw - pad * 2);

    const underPowered = curSegs < recSegs;
    ctx.fillStyle = underPowered ? '#fde047' : '#a7f3d0';
    ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.fillText(
      underPowered
        ? `当前蛇身仅 ${curSegs} 节（建议 ${recSegs}+ 节含★2），推荐先切回简单难度`
        : `当前蛇身 ${curSegs} 节（已达推荐规模），确认直接挑战吗？`,
      x + mw / 2,
      y + Math.round(134 * s),
      mw - pad * 2,
    );

    // Dual buttons: Safe Emerald Primary (left) vs Danger Confirm (right)
    const btnGap = Math.round(10 * s);
    const btnW = (mw - pad * 2 - btnGap) / 2;
    const btnH = Math.round(46 * s);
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
    ctx.fillText(isHell ? '坚持挑战地狱' : '坚持挑战困难', rBtnX + btnW / 2, btnY + btnH * 0.65, btnW - 10 * s);
    this.hitRects.push({ id: 'start_confirmed', x: rBtnX, y: btnY, w: btnW, h: btnH + btnDepth });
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
    const canDouble = !isPaused && !engine.doubleCoinsClaimed && engine.lastRunCoins > 0;
    const mw = compact ? w - 34 : Math.min(480, w - 30);
    const mh = isPaused
      ? (compact ? 630 : 522)
      : (compact ? (canDouble ? 592 : 528) : (canDouble ? 496 : 444));
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;
    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 14);
    ctx.strokeStyle = engine.phase === 'gameover' ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 14);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${compact ? 30 : 24}px system-ui`;
    ctx.fillText(engine.phase === 'gameover' ? '作战结算战报' : '战斗暂停', w / 2, y + (compact ? 52 : 44));

    if (isPaused) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `800 ${compact ? 18 : 14}px system-ui`;
      ctx.fillText(`能量分 ${engine.score.toLocaleString('en-US')} · 第 ${engine.district} 战区`, w / 2, y + (compact ? 86 : 74));
      ctx.fillText(`当前赏金 +${engine.runCoins || engine.lastRunCoins} · 累计金币 ${save.coins}`, w / 2, y + (compact ? 112 : 96));

      const boxX = x + 20;
      const boxW = mw - 40;
      const boxY = y + (compact ? 132 : 112);
      const boxH = compact ? 142 : 106;
      ctx.fillStyle = '#1e293b';
      this.fillRounded(boxX, boxY, boxW, boxH, 10);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
      ctx.lineWidth = 1.6;
      this.strokeRounded(boxX, boxY, boxW, boxH, 10);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fde047';
      ctx.font = `900 ${compact ? 16 : 12.5}px system-ui, sans-serif`;
      ctx.fillText('⚡ 合成公式速查（同色×3 升星质变）', boxX + 14, boxY + (compact ? 28 : 22), boxW - 28);
      const skin = engine.activeSerpent;
      const rLbl = getSerpentShortLabel(skin, 'red');
      const yLbl = getSerpentShortLabel(skin, 'yellow');
      const bLbl = getSerpentShortLabel(skin, 'blue');
      const oName = getSerpentWeaponName(skin, 'orange');
      const gName = getSerpentWeaponName(skin, 'green');
      const pName = getSerpentWeaponName(skin, 'purple');
      ctx.font = `800 ${compact ? 15.5 : 12}px system-ui, sans-serif`;
      ctx.fillStyle = '#fdba74';
      ctx.fillText(`• 红(${rLbl}) + 黄(${yLbl}) → 橙·${oName}（灼烧清场）`, boxX + 14, boxY + (compact ? 56 : 44), boxW - 28);
      ctx.fillStyle = '#86efac';
      ctx.fillText(`• 黄(${yLbl}) + 蓝(${bLbl}) → 绿·${gName}（回血+邻域轻盾）`, boxX + 14, boxY + (compact ? 84 : 65), boxW - 28);
      ctx.fillStyle = '#d8b4fe';
      ctx.fillText(`• 蓝(${bLbl}) + 红(${rLbl}) → 紫·${pName}（破甲+自保轻盾）`, boxX + 14, boxY + (compact ? 112 : 86), boxW - 28);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${compact ? 13.5 : 11}px system-ui, sans-serif`;
      ctx.fillText('提示：含蓝混色保留轻型护盾（弱于纯蓝团队大盾）', boxX + 14, boxY + (compact ? 134 : 101), boxW - 28);

      const btnTop = boxY + boxH + 16;
      const bh = compact ? 50 : 42;
      const step = compact ? 62 : 52;
      const fs = compact ? 18 : 14.5;
      this.addButton('resume', x + 32, btnTop, mw - 64, bh, '继续作战', '#4ade80', '#16a34a', '#ffffff', fs + 1);
      const halfW = (mw - 74) / 2;
      this.addButton('open_recipes', x + 32, btnTop + step, halfW, bh - 2, '武器配方', '#fde047', '#ca8a04', INK, fs - 1);
      this.addButton('open_settings', x + 42 + halfW, btnTop + step, halfW, bh - 2, '⚙ 设置与存档', '#38bdf8', '#1d4ed8', '#ffffff', fs - 1);
      this.addButton('restart', x + 32, btnTop + step * 2, mw - 64, bh - 2, '再来一局', '#fb923c', '#ea580c', '#ffffff', fs - 1);
      this.addButton('home', x + 32, btnTop + step * 3, mw - 64, bh - 4, '返回主页', '#475569', '#1e293b', '#ffffff', fs - 1);
    } else {
      // Rich 2×3 Commercial Battle Report Grid!
      const gridX = x + 20;
      const gridY = y + (compact ? 70 : 60);
      const cellGap = 8;
      const cellW = (mw - 40 - cellGap) / 2;
      const cellH = compact ? 56 : 46;
      const stats: ReadonlyArray<[string, string, string]> = [
        ['本局能量分', `⚡ ${engine.score.toLocaleString('en-US')}`, '#fef08a'],
        ['抵达战区', `第 ${engine.district} 战区`, '#7dd3fc'],
        ['击破 Boss', `${engine.runBossesDefeated} 座`, '#fb923c'],
        ['拆毁建筑', `${engine.totalBuildingsDestroyed} 栋`, '#e2e8f0'],
        ['核心合成 / 连合', engine.runMerges > 0 ? `${engine.runMerges} 次 · 最高${Math.max(1, engine.runMaxChain)}连` : '0 次', '#c084fc'],
        ['本局赏金', `+${engine.lastRunCoins} 金币 (累计 ${save.coins})`, '#4ade80'],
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
        ctx.font = `700 ${compact ? 12.5 : 11}px system-ui`;
        ctx.fillText(label, cx + 10, cy + (compact ? 20 : 16));
        ctx.fillStyle = col;
        ctx.font = `900 ${compact ? 16 : 13.5}px system-ui`;
        ctx.fillText(val, cx + 10, cy + (compact ? 44 : 36), cellW - 20);
      });

      let btnY = gridY + 3 * (cellH + cellGap) + 12;
      const bh = compact ? 50 : 42;
      const step = compact ? 60 : 50;
      const fs = compact ? 18 : 14.5;
      if (!engine.reviveUsed) {
        this.addButton('revive_ad', x + 32, btnY, mw - 64, bh, '▶ 看广告满血复活（保留蛇身）', '#fb923c', '#ea580c', '#ffffff', fs);
        btnY += step;
      }
      if (canDouble) {
        this.addButton('double_coins_ad', x + 32, btnY, mw - 64, bh, `▶ 看广告本局金币 ×2（+${engine.lastRunCoins}）`, '#fde047', '#ca8a04', INK, fs);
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
    const mh = compact ? 592 : 498;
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

    // Offline Save Code (RGC1) Cross-Device Backup Section
    const saveBoxH = compact ? 116 : 98;
    ctx.fillStyle = '#1e293b';
    this.fillRounded(x + 18, cy, mw - 36, saveBoxH, 10);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1.6;
    this.strokeRounded(x + 18, cy, mw - 36, saveBoxH, 10);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${compact ? 16 : 13.5}px system-ui`;
    ctx.fillText('离线存档码（跨浏览器 / 换设备安全备份进度）', x + 30, cy + 26, mw - 60);
    const codeBtnY = cy + (compact ? 48 : 42);
    const codeBtnW = (mw - 70) / 2;
    this.addButton('export_save_code', x + 30, codeBtnY, codeBtnW, btnH - 2, '导出存档码', '#fde047', '#ca8a04', INK, compact ? 16 : 13.5);
    this.addButton('import_save_code', x + 40 + codeBtnW, codeBtnY, codeBtnW, btnH - 2, '导入存档码', '#38bdf8', '#1d4ed8', '#ffffff', compact ? 16 : 13.5);
    cy += saveBoxH + 14;

    const policy = { expand: '扩张优先', merge: '合成优先', free_mix: '自由混色' }[save.settings.quickDockPolicy ?? 'expand'];
    this.addButton('cycle_dock', x + 18, cy, halfW, btnH - 2, '一键装配策略：' + policy, '#14b8a6', '#115e59', '#fff', compact ? 16 : 14);
    this.addButton('open_privacy', x + 28 + halfW, cy, halfW, btnH - 2, '隐私声明与健康忠告', '#334155', '#0f172a', '#cbd5e1', compact ? 15 : 13);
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
      '   在微信/TapTap 渠道按平台规范提供云存档同步。',
      '2. 隐私保护：本游戏不收集通讯录、精准定位或相册，',
      '   仅使用匿名进度存档与可选激励视频广告服务。',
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
    ctx.fillText('武器图鉴与合成公式', x + 20, y + (compact ? 42 : 36));
    this.addButton('close_modal', x + mw - (compact ? 98 : 78), y + 12, compact ? 80 : 60, compact ? 42 : 34, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 18 : 13);

    const ruleH = compact ? 80 : 62;
    const ruleY = y + (compact ? 64 : 54);
    ctx.fillStyle = '#1e293b';
    this.fillRounded(x + 16, ruleY, mw - 32, ruleH, 10);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    this.strokeRounded(x + 16, ruleY, mw - 32, ruleH, 10);
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${compact ? 16 : 13}px system-ui, sans-serif`;
    ctx.fillText('① 同色同级 ×3 → 升星质变（★2 火力×3.2 / 装甲×2.3 ｜ ★3 火力×10.7 / 装甲×4.2）', x + 26, ruleY + (compact ? 30 : 24), mw - 52);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('② 相邻两同级原色 → 自动融合进阶武器（含蓝混色保留轻型护盾，弱于纯蓝大盾）', x + 26, ruleY + (compact ? 60 : 48), mw - 52);

    const primTitleY = ruleY + ruleH + (compact ? 30 : 24);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `900 ${compact ? 17 : 13}px system-ui, sans-serif`;
    ctx.fillText('基础三原色补给（空投掉落）', x + 20, primTitleY);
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

    ctx.textAlign = 'center';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${compact ? 15 : 12.5}px system-ui, sans-serif`;
    ctx.fillText('提示：拖起空投进入慢动作并高亮可合成节段 · 轻点空投直接接尾 · 拖出蛇身可掷核心手雷', x + mw / 2, y + mh - 18, mw - 32);
  }

  /**
   * Hollywood / Arcade Cinematic Boss Entrance & Command Broadcast Overlay:
   * - Pulsing crimson red-alert edge vignette (leaves center battlefield 100% playable!)
   * - Scrolling yellow/black industrial hazard tape strips at upper/lower edges
   * - Tactical Boss Dossier card with live Boss HD emblem, scanlines, threat class, escort manifest & commander quote!
   */
  private drawBossEntranceOverlay(intro: BossEntranceState, w: number, h: number): void {
    const ctx = this.ctx;
    const t = intro.elapsed;
    const remain = Math.max(0, intro.duration - t);
    const enterP = Math.min(1, t / 0.28);
    const exitP = Math.min(1, remain / 0.35);
    const alpha = enterP * exitP;
    if (alpha <= 0.01) return;

    const compact = w < 640;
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

    // 2. Kinetic Top & Bottom Scrolling Hazard Warning Tape Strips
    const topTapeY = compact ? 154 : 108;
    const tapeH = compact ? 22 : 26;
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
    const cardH = compact ? 116 : 128;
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
  private drawToast(text: string, w: number, h: number, modal: UiModal, phase: GameEngine['phase']): void {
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
    const cy = modal === 'armory'
      ? Math.round(h * (portrait ? 0.21 : 0.21) - cardH / 2)
      : modal !== 'none'
        ? Math.round(h * 0.34 - cardH / 2)
        : phase === 'title'
          ? Math.round(h * 0.46 - cardH / 2)
          : Math.round(h * 0.24 - cardH / 2);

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
