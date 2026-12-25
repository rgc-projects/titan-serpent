import { getBossTierSpec } from '../core/data/bossTiers';
import { getDifficultyConfig } from '../core/data/difficulty';
import { bossRig, getBiomeDistrictName } from '../core/data/factions';
import { CORE_UPGRADE_LIST, TACTICAL_TECH_LIST } from '../core/data/metaTech';
import { THEME_PROFILES } from '../core/data/themes';
import { getUpgradeCost, UPGRADE_CONFIGS } from '../core/data/waves';
import { getColorRecipeHint, getWeaponSpec, MIX_RECIPES } from '../core/data/weapons';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';
import { MAX_SEGMENTS } from '../core/systems/SerpentSystem';
import type { BossEntranceState, CoreColor, PrimaryColor, TechKey, ThemeId, UpgradeKey } from '../core/types';
import { CORE_PALETTE } from './SerpentRenderer';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';

export type UiModal = 'none' | 'themes' | 'upgrades' | 'recipes' | 'settings' | 'privacy';
export type UpgradeTab = 'core' | 'tech';
export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
export type UiActionId =
  | 'start'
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

const INK = '#121b2d';

export class CanvasUiRenderer {
  private displayedScore = 0;
  private displayTime = 0;
  private upgradeTab: UpgradeTab = 'core';
  private safeArea: SafeAreaInsets = { top: 0, bottom: 0, left: 0, right: 0 };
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
    if (modal === 'themes') this.drawThemeModal(engine, save, w, h);
    if (modal === 'upgrades') this.drawUpgradeModal(engine, save, w, h);
    if (modal === 'recipes') this.drawRecipeModal(w, h);
    if (modal === 'settings') this.drawSettingsModal(save, w, h);
    if (modal === 'privacy') this.drawPrivacyModal(w, h);
    if (toastText) this.drawToast(toastText, w);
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

  /** Glossy Halfbrick-style beveled arcade button with inner highlight & bottom shadow edge */
  private addButton(id: UiActionId, x: number, y: number, w: number, h: number, label: string, fillTop: string, fillBottom: string, textColor = '#fff', fontSize = 14): void {
    const ctx = this.ctx;
    ctx.save();
    // Comic drop shadow
    ctx.fillStyle = 'rgba(10, 15, 28, 0.58)';
    this.fillRounded(x + 3, y + 5, w, h, 10);

    // Metallic body gradient
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, fillTop);
    g.addColorStop(1, fillBottom);
    ctx.fillStyle = g;
    this.fillRounded(x, y, w, h, 10);

    // Glossy upper glass sheen
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    this.fillRounded(x + 4, y + 3, w - 8, h * 0.42, 7);

    // Bottom recessed bevel bar
    ctx.fillStyle = 'rgba(18, 27, 45, 0.28)';
    ctx.fillRect(x + 6, y + h - 6, w - 12, 4);

    // Thick comic ink border
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, w, h, 10);

    ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    if (textColor === '#ffffff' || textColor === '#fff') {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.strokeText(label, x + w / 2, y + h / 2 + fontSize * 0.36);
    }
    ctx.fillStyle = textColor;
    ctx.fillText(label, x + w / 2, y + h / 2 + fontSize * 0.36);
    ctx.restore();
    this.hitRects.push({ id, x, y, w, h });
  }

  private fillRounded(x: number, y: number, w: number, h: number, r: number): void {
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

  private strokeRounded(x: number, y: number, w: number, h: number, r: number): void {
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

  private drawTitle(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    const ctx = this.ctx;
    const portrait = h > w;

    // Subtle cinematic edge vignette letting the vibrant live sunlit downtown city shine!
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.56)');
    grad.addColorStop(0.45, 'rgba(15, 23, 42, 0.08)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.78)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 1. Halfbrick-style Slanted Metallic & Hazard-Stripe Hero Title Banner
    const topSafe = this.safeArea.top;
    const bw = Math.min(520, w - 32);
    const bh = portrait ? 174 : 164;
    const bx = (w - bw) / 2;
    const by = Math.max(24 + topSafe, h * 0.06 + topSafe * 0.5);

    // Top-left 8+ Age Rating Compliance Badge & Top-right Settings Button (clear of WeChat capsule!)
    const badgeY = Math.max(14, topSafe + 8);
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    this.fillRounded(16 + this.safeArea.left, badgeY, 54, 34, 8);
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    this.strokeRounded(16 + this.safeArea.left, badgeY, 54, 34, 8);
    ctx.fillStyle = '#4ade80';
    ctx.font = '900 15px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('8+', 43 + this.safeArea.left, badgeY + 23);
    ctx.restore();

    const setBtnW = portrait ? 78 : 74;
    const setBtnH = 38;
    const setBtnX = w - setBtnW - Math.max(16, this.safeArea.right);
    const setBtnY = Math.max(14, topSafe + 8);
    this.addButton('open_settings', setBtnX, setBtnY, setBtnW, setBtnH, '⚙ 设置', '#334155', '#0f172a', '#f8fafc', 14);

    ctx.save();
    // Heavy comic offset shadow
    ctx.fillStyle = 'rgba(10, 15, 28, 0.75)';
    this.fillRounded(bx + 8, by + 10, bw, bh, 16);

    // Brushed Dark-Steel Metallic Chassis
    const plateGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
    plateGrad.addColorStop(0, '#334155');
    plateGrad.addColorStop(0.5, '#1e293b');
    plateGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = plateGrad;
    this.fillRounded(bx, by, bw, bh, 16);

    // Yellow-Black Industrial Hazard Strip along bottom of banner
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx + 6, by + bh - 18, bw - 12, 12);
    ctx.clip();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx + 6, by + bh - 18, bw - 12, 12);
    ctx.fillStyle = INK;
    for (let sx = bx - 10; sx < bx + bw + 20; sx += 24) {
      ctx.beginPath();
      ctx.moveTo(sx, by + bh - 18); ctx.lineTo(sx + 12, by + bh - 18);
      ctx.lineTo(sx + 4, by + bh - 6); ctx.lineTo(sx - 8, by + bh - 6);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // Chrome Rim Border
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    this.strokeRounded(bx + 2, by + 2, bw - 4, bh - 4, 14);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    this.strokeRounded(bx, by, bw, bh, 16);

    // Hero Hand-Painted Kaiju Mech Emblem bursting out on the left of the title!
    const emblem = spriteRegistry.get('hd_hero_emblem');
    const textCenterX = emblem ? bx + bw * 0.58 : w / 2;
    if (emblem) {
      const es = portrait ? 124 : 136;
      const ew = es * (emblem.width / Math.max(1, emblem.height));
      ctx.drawImage(emblem, bx + 10, by + 32, ew, es);
    }

    // Bold Slanted Gold-to-Flame Comic Title Typography
    const titleGrad = ctx.createLinearGradient(0, by + 48, 0, by + 112);
    titleGrad.addColorStop(0, '#fff7ad');
    titleGrad.addColorStop(0.5, '#facc15');
    titleGrad.addColorStop(1, '#f97316');
    ctx.textAlign = 'center';
    ctx.font = `italic 900 ${portrait ? 44 : 52}px system-ui`;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.strokeText('泰坦巨蟒', textCenterX, by + 104);
    ctx.fillStyle = titleGrad;
    ctx.fillText('泰坦巨蟒', textCenterX, by + 104);

    ctx.font = `900 ${portrait ? 18 : 21}px system-ui`;
    ctx.lineWidth = 5;
    ctx.strokeText('星际核心争夺战', textCenterX, by + 136);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('星际核心争夺战', textCenterX, by + 136);
    ctx.restore();

    // 2. Glossy Arcade Action Buttons (Start + 3 balanced secondary actions incl. Recipe Codex)
    const btnY = h * 0.64;
    const mainW = Math.min(350, w - 56);
    const rowW = Math.min(486, w - 36);
    const gap = 8;
    const subW = Math.floor((rowW - gap * 2) / 3);
    const rowX = (w - (subW * 3 + gap * 2)) / 2;
    this.addButton('start', (w - mainW) / 2, btnY, mainW, 64, '▶  开始作战', '#ff9f1c', '#ea580c', '#ffffff', 25);
    this.addButton('open_themes', rowX, btnY + 78, subW, 48, '星域战场', '#38bdf8', '#1d4ed8', '#ffffff', portrait ? 13 : 14);
    this.addButton('open_recipes', rowX + subW + gap, btnY + 78, subW, 48, '武器配方', '#2dd4bf', '#0f766e', '#ffffff', portrait ? 13 : 14);
    this.addButton('open_upgrades', rowX + (subW + gap) * 2, btnY + 78, subW, 48, '永久强化', '#fde047', '#ca8a04', INK, portrait ? 13 : 14);

    // Metallic Stats Bar
    const statW = subW * 3 + gap * 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    this.fillRounded((w - statW) / 2, btnY + 138, statW, 38, 10);
    this.strokeRounded((w - statW) / 2, btnY + 138, statW, 38, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 13px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(`最高分 ${save.bestScore}   ·   最高战区 ${save.bestDistrict}   ·   金币 ${save.coins}`, w / 2, btnY + 162);

    // Subtle Domestic Compliance Footer (< 健康游戏忠告 >)
    ctx.fillStyle = 'rgba(203, 213, 225, 0.80)';
    ctx.font = `700 ${portrait ? 14 : 11.5}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('抵制不良游戏，拒绝盗版游戏 · 适度游戏益脑，合理安排时间', w / 2, h - 16 - this.safeArea.bottom, w - 28);
  }

  private drawTopHud(engine: GameEngine, w: number, h: number, isMuted: boolean): void {
    const ctx = this.ctx;
    const compact = h > w;
    const boss = engine.combat.enemies.find(e => e.kind === 'boss');
    const ratio = Math.max(0, Math.min(1, boss ? boss.hp / boss.maxHp : engine.destruction / engine.destructionTarget));
    const districtLabel = getBiomeDistrictName(engine.combat.layout.id, engine.district) + ' · 第' + engine.district + '区';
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
    const energy = '⚡ ' + this.displayedScore.toLocaleString('en-US');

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

    // Row 2 on Portrait (clean, zero-collision!) vs Row 1 right on Desktop (with generous 28px clearance before buttons)
    const ctrlY = (compact ? 82 : 15) + topOff;
    if (compact) {
      ctx.textAlign = 'left';
      ctx.font = 'italic 1000 38px Arial, system-ui';
      ctx.strokeStyle = '#efffff55'; ctx.lineWidth = 10;
      ctx.strokeText(energy, x + 2, ctrlY + 34, energyWidth);
      ctx.strokeStyle = INK; ctx.lineWidth = 8;
      ctx.strokeText(energy, x + 2, ctrlY + 34, energyWidth);
      ctx.fillStyle = '#fff'; ctx.fillText(energy, x + 2, ctrlY + 34, energyWidth);
    } else {
      const cx = controls - 28;
      ctx.textAlign = 'right';
      ctx.font = 'italic 1000 34px Arial, system-ui';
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
    const hint = getColorRecipeHint(drag.color, drag.tier);
    const barW = Math.min(w - 28, 660);
    const barH = 44;
    const bx = (w - barW) / 2;
    const by = h - 104;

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
    const y = portrait ? 149 : 84;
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
      ? '引导 1/3：拖起发光空投核插入蛇身（或轻点快速接尾）'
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
    this.hitRects.push({ id: 'boost', x: x - 40, y: y - 40, w: 80, h: 80 });
  }

  private drawThemeModal(engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 24 : Math.min(540, w - 28);
    const mh = Math.min(compact ? 640 : 510, h - 36);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;
    ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, mh, 14);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, mh, 14);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${compact ? 25 : 20}px system-ui`;
    ctx.fillText('三大星域战场', x + 20, y + 38);
    ctx.fillStyle = '#fde047';
    ctx.font = `800 ${compact ? 17 : 13}px system-ui`;
    ctx.fillText(`金币 ${save.coins}`, x + 20, y + 62);
    this.addButton('close_modal', x + mw - (compact ? 94 : 78), y + 14, compact ? 76 : 60, compact ? 40 : 32, '关闭', '#475569', '#1e293b', '#ffffff', compact ? 17 : 13);

    const rowH = (mh - 92) / 3;
    (['industrial', 'cyber', 'alien'] as ThemeId[]).forEach((id, i) => {
      const p = THEME_PROFILES[id];
      const ry = y + 76 + i * rowH;
      const active = engine.themeId === id && !engine.trialThemeId;
      const unlocked = engine.unlockedThemes.includes(id);
      ctx.fillStyle = '#1e293b';
      this.fillRounded(x + 14, ry, mw - 28, rowH - 10, 10);
      ctx.strokeStyle = active ? p.palette.hudAccent : '#475569';
      ctx.lineWidth = 2;
      this.strokeRounded(x + 14, ry, mw - 28, rowH - 10, 10);

      ctx.fillStyle = p.palette.grass;
      ctx.fillRect(x + 26, ry + 14, 18, 22);
      ctx.fillStyle = p.palette.serpentPrimary;
      ctx.fillRect(x + 44, ry + 14, 18, 22);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 26, ry + 14, 36, 22);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${compact ? 21 : 16}px system-ui`;
      ctx.fillText(p.name, x + 72, ry + 32);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `${compact ? 16 : 12.5}px system-ui`;
      ctx.fillText(p.description, x + 26, ry + (compact ? 64 : 58), mw - 56);
      const btnH = compact ? 44 : 38;
      const btnY = ry + rowH - btnH - 18;
      if (unlocked) {
        this.addButton(`select_theme:${id}`, x + 26, btnY, mw - 52, btnH, active ? '✓ 已装备' : '切换该战场', active ? '#22c55e' : '#fb923c', active ? '#15803d' : '#ea580c', '#ffffff', compact ? 18 : 14);
      } else {
        const bw = (mw - 68) / 3;
        this.addButton(`trial_theme:${id}`, x + 26, btnY, bw, btnH, '看广告试玩', '#38bdf8', '#1d4ed8', '#ffffff', compact ? 15 : 12);
        this.addButton(`ad_unlock_theme:${id}`, x + 32 + bw, btnY, bw, btnH, `广告 ${engine.themeAdProgress[id]}/3`, '#c084fc', '#7e22ce', '#ffffff', compact ? 15 : 12);
        this.addButton(`coin_unlock_theme:${id}`, x + 38 + bw * 2, btnY, bw, btnH, `${p.unlockCoins}金币`, '#fde047', '#ca8a04', INK, compact ? 15 : 12);
      }
    });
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
        const statText = cfg.key === 'supply'
          ? (isMax ? `补给加速 ×${curVal.toFixed(2)}` : `当前 ×${curVal.toFixed(2)}  →  下级 ×${nextVal.toFixed(2)}`)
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
      ctx.font = `800 ${compact ? 15.5 : 12}px system-ui, sans-serif`;
      ctx.fillStyle = '#fdba74';
      ctx.fillText('• 红(导弹) + 黄(机炮) → 橙·烈焰（灼烧清场）', boxX + 14, boxY + (compact ? 56 : 44), boxW - 28);
      ctx.fillStyle = '#86efac';
      ctx.fillText('• 黄(机炮) + 蓝(护盾) → 绿·修复（回血+邻域轻盾）', boxX + 14, boxY + (compact ? 84 : 65), boxW - 28);
      ctx.fillStyle = '#d8b4fe';
      ctx.fillText('• 蓝(护盾) + 红(导弹) → 紫·激光（破甲+自保轻盾）', boxX + 14, boxY + (compact ? 112 : 86), boxW - 28);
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
        ['核心合成 / 连合', `${engine.runMerges} 次 · 最高${Math.max(1, engine.runMaxChain)}连`, '#c084fc'],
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
    const mh = compact ? 640 : 536;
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
    ctx.fillText('⚙ 系统设置与存档管理', x + 22, y + 40);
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

    this.addButton('open_privacy', x + 18, cy, mw - 36, btnH - 2, '隐私保护声明、适龄提示与健康忠告', '#334155', '#0f172a', '#cbd5e1', compact ? 15 : 13);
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

  private drawRecipeModal(w: number, h: number): void {
    this.drawBackdrop(w, h);
    const compact = h > w;
    const mw = compact ? w - 20 : Math.min(620, w - 28);
    const mh = Math.min(compact ? 860 : 680, h - 32);
    const x = (w - mw) / 2;
    const y = (h - mh) / 2;
    const ctx = this.ctx;

    const podByColor: Record<CoreColor, SpriteKey> = {
      red: 'hd_pod_red', yellow: 'hd_pod_yellow', blue: 'hd_pod_blue_shield',
      orange: 'hd_pod_orange', green: 'hd_pod_green_repair', purple: 'hd_pod_purple',
    };
    const turretByColor: Partial<Record<CoreColor, SpriteKey>> = {
      red: 'hd_turret_red', yellow: 'hd_turret_yellow', orange: 'hd_turret_orange', purple: 'hd_turret_purple',
    };
    const drawMiniPod = (cx: number, cy: number, size: number, color: CoreColor) => {
      const pod = spriteRegistry.get(podByColor[color]);
      const tk = turretByColor[color];
      const tur = tk ? spriteRegistry.get(tk) : null;
      if (pod) {
        ctx.drawImage(pod, cx - size / 2, cy - size / 2, size, size);
        if (tur) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-0.58);
          ctx.drawImage(tur, -size * 0.44, -size * 0.5, size, size);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = CORE_PALETTE[color].main;
        ctx.beginPath(); ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2); ctx.fill();
      }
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
      ctx.fillText(`${spec.colorLabel}·${spec.name}`, cx + cardW / 2, cardY + (compact ? 100 : 84), cardW - 10);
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
      ctx.fillStyle = CORE_PALETTE[r.result].light;
      ctx.font = `900 ${compact ? 20 : 16}px system-ui, sans-serif`;
      ctx.fillText(`${resSpec.colorLabel}·${resSpec.name}（${resSpec.roleTag}）`, tx, ry + (compact ? 38 : 30), maxTw);
      ctx.fillStyle = '#fde047';
      ctx.font = `800 ${compact ? 16 : 12.5}px system-ui, sans-serif`;
      ctx.fillText(`公式：${specA.colorLabel}(${specA.shortLabel}) + ${specB.colorLabel}(${specB.shortLabel})`, tx, ry + (compact ? 68 : 51), maxTw);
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
    ctx.font = `1000 ${compact ? 22 : 28}px system-ui, sans-serif`;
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

  private drawToast(text: string, w: number): void {
    this.ctx.font = '800 16px system-ui';
    const mw = Math.min(this.ctx.measureText(text).width + 40, w - 36);
    const x = (w - mw) / 2;
    const y = 74;
    this.ctx.fillStyle = INK;
    this.fillRounded(x, y, mw, 42, 10);
    this.ctx.strokeStyle = '#facc15';
    this.ctx.lineWidth = 3;
    this.strokeRounded(x, y, mw, 42, 10);
    this.ctx.fillStyle = '#fde047';
    this.ctx.textAlign = 'center';
    this.ctx.fillText(text, w / 2, y + 27, mw - 16);
  }
}
