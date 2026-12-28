import { formationPower } from '../core/systems/ShieldFormation';
import {
  ARMORY_EXPAND_STEP, ARMORY_NEW_MAX_SLOTS, ARMORY_MIN_SLOTS, CORE_ROLL_COST, DAILY_AD_ROLL_LIMIT, getCoreSellValue,
} from '../core/data/armory';
import { getMetaStats } from '../core/data/metaTech';
import { getSerpentWeaponName, SERPENTS } from '../core/data/serpents';
import { computeHeadBaseHp } from '../core/data/survival';
import { getWeaponSpec } from '../core/data/weapons';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';
import type { CoreColor, CoreTier, ThemeId } from '../core/types';
import { CORE_PALETTE, turretPivot, getPodSpriteKey, getTurretSpriteKey, POD_SPRITE_BY_COLOR, TURRET_SPRITE_BY_COLOR } from './SerpentRenderer';
import { spriteRegistry } from './SpriteRegistry';
import type { ArmoryDragState, HitRect, SafeAreaInsets, UiActionId } from './CanvasUiRenderer';

export interface ArmoryHangarHost {
  armorySlot: number;
  armoryPreviewSkin: ThemeId | null;
  armoryDrag: ArmoryDragState | null;
  adsAvailable: boolean;
  conflicts: number[];
  hitRects: HitRect[];
  safeArea: SafeAreaInsets;
  formatCompactNum(n: number): string;
  drawCoreUnit(cx: number, cy: number, size: number, color: CoreColor, alpha?: number, skin?: ThemeId): void;
  getSerpentCoreDisplay(serpentId: ThemeId, color: CoreColor, tier: CoreTier): {
    name: string; cardName: string; roleTag: string; summary: string; mutated: boolean;
  };
  drawMattePill(x: number, y: number, w: number, h: number, r: number, bg?: string, border?: string): void;
  fillRounded(x: number, y: number, w: number, h: number, r: number): void;
  strokeRounded(x: number, y: number, w: number, h: number, r: number): void;
}

export interface ArmoryRitualEffect {
  id: number;
  kind: 'insert' | 'mix' | 'upgrade' | 'chain' | 'sell' | 'roll';
  slotIndex: number;
  x?: number;
  y?: number;
  color: CoreColor;
  tier: CoreTier;
  refund?: number;
  startedAt: number;
  duration: number;
}

const INK = '#121b2d';

const STARS: ReadonlyArray<{ rx: number; ry: number; sz: number; phase: number; speed: number }> = Array.from({ length: 54 }, (_, i) => {
  const h1 = Math.sin(i * 127.1 + 31.7) * 43758.5453;
  const h2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  const h3 = Math.sin(i * 419.2 + 71.1) * 43758.5453;
  return {
    rx: h1 - Math.floor(h1),
    ry: h2 - Math.floor(h2),
    sz: 0.9 + (h3 - Math.floor(h3)) * 1.7,
    phase: i * 1.37,
    speed: 0.012 + (i % 5) * 0.008,
  };
});

/**
 * Full-screen Deep-Space Core Forge & Skin Hangar:
 * - Blind-box Core Draw pedestal with 1:1 live-combat drag, hydraulic gap parting,
 *   curved flowing Tactical Tether, candidate brackets, chamfered telemetry preview,
 *   vertical forge lens-blade + welding sparks + popping ★2/★3 crest VFX,
 * - +5 slot expansion packs, drag-or-tap Recycle Furnace sell refund,
 * - Built-in 3-skin Serpent Switcher with live preview & rewarded-ad unlock!
 */
export class ArmoryHangarRenderer {
  scrollX = 0;
  scrollTargetX = 0;
  scrollMax = 0;
  panning: { startX: number; startScroll: number; moved: boolean } | null = null;
  stageBounds = { top: 0, bottom: 0, width: 0 };
  slotCenters = new Map<number, { cx: number; cy: number; r: number }>();
  gapCenters: Array<{ gap: number; x: number; y: number; angle: number }> = [];
  pedestalCenter = { cx: 0, cy: 0, r: 34 };
  recycleZone = { x: 0, y: 0, w: 0, h: 0 };
  private holoCardTop = 0;
  private rollCardCenter = { x: 0, y: 0 };
  private rollLaunchAt = -10;

  private partingGap: number | null = null;
  private partingOpen = 0;
  private lastNow = 0;
  private nextRitualId = 1;
  private rituals: ArmoryRitualEffect[] = [];

  triggerRitual(
    kind: ArmoryRitualEffect['kind'],
    slotIndex: number,
    color: CoreColor,
    tier: CoreTier,
    opts?: { x?: number; y?: number; refund?: number },
  ): void {
    if (kind === 'roll') {
      this.rollLaunchAt = this.lastNow;
    }
    const duration = kind === 'upgrade' || kind === 'chain' ? 0.72 : kind === 'mix' ? 0.62 : 0.50;
    this.rituals.push({
      id: this.nextRitualId++,
      kind,
      slotIndex,
      x: opts?.x,
      y: opts?.y,
      color,
      tier,
      refund: opts?.refund,
      startedAt: this.lastNow,
      duration,
    });
    if (this.rituals.length > 10) this.rituals.shift();
  }

  scrollBy(delta: number): void {
    // Snake faces RIGHT (scrollX=0 shows head on right, scrollX=scrollMax shows tail on left):
    // delta < 0 ('«' left chevron) pans view left toward tail (+scrollX); delta > 0 ('»') pans right toward head (-scrollX).
    this.scrollTargetX = Math.max(0, Math.min(this.scrollMax, this.scrollTargetX - delta));
  }

  slotAt(x: number, y: number, radiusMult = 1.32): number | null {
    let best: number | null = null;
    let bestD = Infinity;
    for (const [idx, pos] of this.slotCenters.entries()) {
      const d = Math.hypot(x - pos.cx, y - pos.cy);
      if (d <= pos.r * radiusMult && d < bestD) {
        best = idx;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * Finds nearest on-screen spine gap (`0..slots.length`) using horizontal-weighted distance so
   * dragging comfortably below or above the cruising serpent sweeps smoothly across every gap
   * with a live curved Tactical Tether (1:1 live-combat feel!).
   */
  gapAt(x: number, y: number, maxDist = Infinity): number | null {
    let best: number | null = null;
    let bestScore = Infinity;
    const maxX = this.stageBounds.width > 0 ? this.stageBounds.width - 12 : Infinity;
    for (const g of this.gapCenters) {
      if (g.x < 12 || g.x > maxX) continue;
      const euclid = Math.hypot(x - g.x, y - g.y);
      if (euclid > maxDist) continue;
      // Weight horizontal alignment strongly so aiming from below the snake feels like a laser pointer
      const score = Math.hypot(x - g.x, (y - g.y) * 0.30);
      if (score < bestScore) {
        best = g.gap;
        bestScore = score;
      }
    }
    return best;
  }

  isInRecycleZone(x: number, y: number): boolean {
    const z = this.recycleZone;
    return z.w > 0 && x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
  }

  /** Returns true when a dragged pending core is dropped back on its origin ring or over the bottom cards to cancel cleanly. */
  isInPendingCancelZone(x: number, y: number): boolean {
    if (this.holoCardTop > 0 && y >= this.holoCardTop - 8) return true;
    const pc = this.pedestalCenter;
    return pc.r > 0 && Math.hypot(x - pc.cx, y - pc.cy) <= Math.max(36, pc.r * 0.85);
  }

  beginPan(x: number, y: number): boolean {
    if (y < this.stageBounds.top || y > this.stageBounds.bottom) return false;
    this.panning = { startX: x, startScroll: this.scrollTargetX, moved: false };
    return true;
  }

  movePan(x: number): void {
    if (!this.panning) return;
    const dx = x - this.panning.startX;
    if (Math.abs(dx) > 6) this.panning.moved = true;
    const next = Math.max(0, Math.min(this.scrollMax, this.panning.startScroll + dx));
    this.scrollTargetX = next;
    this.scrollX = next;
  }

  endPan(): void {
    this.panning = null;
  }

  private drawChamferedFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number): void {
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w - cut, y);
    ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
  }

  private drawHoloChevron(ctx: CanvasRenderingContext2D, cx: number, cy: number, dir: -1 | 1, size: number, active: boolean): void {
    ctx.save();
    ctx.strokeStyle = active ? '#38bdf8' : 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = Math.max(2.6, size * 0.14);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const offset of [-size * 0.24, size * 0.22]) {
      const ox = cx + offset * dir;
      ctx.beginPath();
      ctx.moveTo(ox - dir * size * 0.24, cy - size * 0.48);
      ctx.lineTo(ox + dir * size * 0.22, cy);
      ctx.lineTo(ox - dir * size * 0.24, cy + size * 0.48);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHoloCardGlyph(
    ctx: CanvasRenderingContext2D,
    kind: 'roll' | 'expand' | 'sell' | 'ad' | 'skin',
    cx: number,
    cy: number,
    r: number,
    color: string,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color + '28';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.12);
    const bw = r * 1.48;
    const bh = r * 1.06;
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, r * 0.24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color + '66';
    ctx.fillRect(-bw / 2 - r * 0.20, -bh * 0.24, r * 0.20, bh * 0.48);
    ctx.fillRect(bw / 2, -bh * 0.24, r * 0.20, bh * 0.48);

    ctx.textAlign = 'center';
    if (kind === 'roll') {
      ctx.fillStyle = '#fde047';
      ctx.font = `900 ${Math.round(r * 0.95)}px system-ui, sans-serif`;
      ctx.fillText('?', 0, r * 0.35);
    } else if (kind === 'expand') {
      ctx.fillStyle = '#e0f2fe';
      ctx.font = `900 ${Math.round(r * 0.88)}px system-ui, sans-serif`;
      ctx.fillText('+5', 0, r * 0.33);
    } else if (kind === 'sell') {
      ctx.fillStyle = '#fca5a5';
      ctx.font = `900 ${Math.round(r * 0.82)}px system-ui, sans-serif`;
      ctx.fillText('¥', 0, r * 0.32);
    } else if (kind === 'skin') {
      ctx.fillStyle = '#fde047';
      ctx.font = `900 ${Math.round(r * 0.84)}px system-ui, sans-serif`;
      ctx.fillText('★', 0, r * 0.32);
    } else {
      ctx.beginPath();
      ctx.moveTo(-r * 0.26, -r * 0.34);
      ctx.lineTo(r * 0.38, 0);
      ctx.lineTo(-r * 0.26, r * 0.34);
      ctx.closePath();
      ctx.fillStyle = '#fde047';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawArticulatedSegment(
    ctx: CanvasRenderingContext2D,
    skin: ThemeId,
    cx: number,
    cy: number,
    angle: number,
    radius: number,
    color: CoreColor,
    tier: CoreTier,
    alpha = 1,
  ): void {
    const pal = CORE_PALETTE[color];
    const r = radius * (tier === 3 ? 1.24 : tier === 2 ? 1.13 : 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // 1. Armored Exoskeleton Chassis (1:1 match with in-game SerpentRenderer!)
    ctx.save();
    ctx.scale(r / 21, r / 21);
    ctx.lineJoin = 'round';
    const chassis = skin === 'industrial' ? null : spriteRegistry.get(`hd_chassis_${skin}`);
    if (chassis) {
      ctx.drawImage(chassis, -31, -35, 62, 70);
    } else {
      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.scale(1, sign);
        ctx.beginPath();
        ctx.moveTo(19, 10); ctx.lineTo(8, 22); ctx.lineTo(-18, 27);
        ctx.lineTo(-9, 19); ctx.lineTo(-24, 18); ctx.lineTo(-14, 9); ctx.closePath();
        ctx.fillStyle = tier >= 2 ? '#68593a' : '#536279';
        ctx.strokeStyle = '#0e1726';
        ctx.lineWidth = 2.8;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = tier >= 2 ? '#fde68a' : '#c1d0d9';
        ctx.beginPath();
        ctx.moveTo(14, 14); ctx.lineTo(6, 21); ctx.lineTo(-14, 25);
        ctx.lineTo(-4, 19); ctx.closePath();
        ctx.fill();
        ctx.fillStyle = pal.main;
        ctx.fillRect(-7, 18, 12, 3);
        ctx.restore();
      }
    }
    ctx.restore();

    // 2. ★2 / ★3 Golden Outer Shoulder Collar
    if (tier >= 2) {
      ctx.strokeStyle = tier === 3 ? '#fb7185' : '#facc15';
      ctx.lineWidth = Math.max(2.4, r * (tier === 3 ? 0.14 : 0.11));
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.14, 0, Math.PI * 2);
      ctx.stroke();
      if (tier === 3) {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = Math.max(1.8, r * 0.07);
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 3. Bespoke Per-Serpent HD Core Pod Sprite
    const pod = spriteRegistry.get(getPodSpriteKey(skin, color)) ?? spriteRegistry.get(POD_SPRITE_BY_COLOR[color]);
    const podSize = r * (skin === 'industrial' ? 2.28 : 2.40);
    if (pod) {
      ctx.drawImage(pod, -podSize / 2, -podSize / 2, podSize, podSize);
    } else {
      ctx.fillStyle = pal.main;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    }

    // 4. Bespoke Per-Serpent HD Rotating Turret Sprite
    const turretKey = getTurretSpriteKey(skin, color);
    const turret = turretKey ? (spriteRegistry.get(turretKey) ?? spriteRegistry.get(TURRET_SPRITE_BY_COLOR[color]!)) : undefined;
    if (turret) {
      ctx.save();
      ctx.rotate(-0.22);
      const tSize = r * (skin === 'industrial' ? 1.65 : 1.76);
      ctx.drawImage(turret, -tSize * turretPivot(skin, color, 0.45), -tSize / 2, tSize, tSize);
      ctx.restore();
    }

    ctx.restore();
  }

  /** Renders 1:1 in-game telescoping hydraulic chrome docking rail inside a parted spine gap! */
  private drawPartedHydraulicRail(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, nowSec: number): void {
    const span = Math.hypot(x2 - x1, y2 - y1);
    if (span < 18) return;
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const half = Math.max(16, span * 0.5 - 10);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.fillStyle = '#0f1b2b';
    ctx.fillRect(-half, -10.5, half * 2, 21);

    for (const side of [-1, 1]) {
      const ry = side * 7.5;
      ctx.fillStyle = '#40536a';
      ctx.fillRect(-half, ry - 2.6, half * 2, 5.2);
      ctx.fillStyle = '#a7bdd1';
      ctx.fillRect(-half + 6, ry - 1.3, (half - 6) * 2, 2.6);
      ctx.fillStyle = '#e4f7ff';
      ctx.fillRect(-half + 8, ry - 1.0, (half - 8) * 2, 0.9);
    }

    ctx.fillStyle = '#09223b';
    ctx.fillRect(-half, -3, half * 2, 6);
    ctx.fillStyle = '#45eeff';
    ctx.fillRect(-half + 2, -1.1, half * 2 - 4, 2.2);

    const pulseP = (nowSec * 2.0) % 1;
    const pulseAlpha = Math.sin(pulseP * Math.PI) * 0.9;
    for (const dir of [-1, 1]) {
      const px = dir * half * (1 - pulseP);
      ctx.fillStyle = `rgba(195, 252, 255, ${pulseAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, 0, 5.5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 1:1 live-combat curved glowing flowing dashed tether */
  private drawTacticalTether(
    ctx: CanvasRenderingContext2D,
    x1: number, y1: number, x2: number, y2: number,
    baseColor: string, accent: string, nowSec: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 20) return;
    const ux = dx / dist;
    const uy = dy / dist;
    const trimA = Math.min(22, dist * 0.28);
    const trimB = Math.min(18, dist * 0.24);
    const sx = x1 + ux * trimA;
    const sy = y1 + uy * trimA;
    const ex = x2 - ux * trimB;
    const ey = y2 - uy * trimB;
    const span = Math.hypot(ex - sx, ey - sy);
    if (span < 6) return;

    const nx = -uy;
    const ny = ux;
    const bowDir = ny < 0 ? 1 : -1;
    const bow = Math.min(54, Math.max(10, span * 0.18)) * bowDir;
    const cx = (sx + ex) * 0.5 + nx * bow;
    const cy = (sy + ey) * 0.5 + ny * bow;

    ctx.save();
    ctx.lineCap = 'round';
    // Wide outer bloom halo
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 12;
    ctx.globalAlpha = 0.28;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();

    // High-contrast ink backing
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -nowSec * 82;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6.6;
    ctx.globalAlpha = 0.78;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();

    // Bright flowing plasma energy core
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3.8;
    ctx.globalAlpha = 0.98;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();

    // Crisp white inner filament
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();
    ctx.setLineDash([]);

    // Docking arrowhead diamond right at target spine gap
    const tangX = ex - cx;
    const tangY = ey - cy;
    const tAng = Math.atan2(tangY, tangX);
    ctx.translate(ex, ey);
    ctx.rotate(tAng);
    ctx.fillStyle = accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-5, -5.5);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** 1:1 live-combat candidate merge brackets around participating segments */
  private drawCandidateBracket(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, accent: string, nowSec: number): void {
    const rad = r + Math.sin(nowSec * 9) * 1.8;
    ctx.save();
    ctx.translate(x, y);
    ctx.lineCap = 'round';
    for (let k = 0; k < 4; k += 1) {
      ctx.save();
      ctx.rotate(k * (Math.PI / 2) + Math.PI / 4);
      ctx.beginPath(); ctx.arc(0, 0, rad, -0.32, 0.32);
      ctx.strokeStyle = INK; ctx.lineWidth = 4.6; ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** 1:1 live-combat chamfered telemetry preview card with real bespoke HD weapon icon */
  private drawTacticalPreviewCard(
    ctx: CanvasRenderingContext2D,
    host: ArmoryHangarHost,
    skin: ThemeId,
    anchorX: number,
    anchorY: number,
    w: number,
    s: number,
    resultColor: CoreColor,
    headline: string,
    subline: string,
    baseColor: string,
    accent: string,
  ): void {
    ctx.save();
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    const w1 = ctx.measureText(headline).width;
    ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
    const w2 = ctx.measureText(subline).width;
    const iconBox = Math.round(36 * s);
    const tw = Math.min(w - 24, Math.max(Math.round(170 * s), iconBox + Math.max(w1, w2) + Math.round(24 * s)));
    const th = Math.round(46 * s);
    const cut = Math.round(8 * s);
    const x = Math.max(12, Math.min(w - tw - 12, anchorX - tw / 2));
    const y = Math.max(66 * s, anchorY - Math.round(90 * s));

    const trace = (ox: number, oy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + tw - cut, y + oy);
      ctx.lineTo(x + ox + tw, y + oy + cut);
      ctx.lineTo(x + ox + tw, y + oy + th);
      ctx.lineTo(x + ox + cut, y + oy + th);
      ctx.lineTo(x + ox, y + oy + th - cut);
      ctx.closePath();
    };

    trace(2, 4);
    ctx.fillStyle = 'rgba(4, 9, 20, 0.68)';
    ctx.fill();

    trace(0, 0);
    ctx.fillStyle = 'rgba(11, 22, 39, 0.96)';
    ctx.fill();

    ctx.fillStyle = baseColor;
    ctx.fillRect(x + 2, y + 3, Math.max(3.5, 3.5 * s), th - 10);

    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.6, 1.5 * s);
    trace(0, 0);
    ctx.stroke();

    host.drawCoreUnit(x + Math.round(22 * s), y + th / 2, Math.round(28 * s), resultColor, 1, skin);

    const tx = x + iconBox + Math.round(6 * s);
    const maxW = tw - iconBox - Math.round(14 * s);
    ctx.textAlign = 'left';
    ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
    ctx.fillStyle = accent;
    ctx.fillText(headline, tx, y + Math.round(20 * s), maxW);

    ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(subline, tx, y + Math.round(37 * s), maxW);
    ctx.restore();
  }

  /** Renders 1:1 live-combat forge ritual VFX (curved lens blade, welding sparks, steel shards, popping ★2/★3 crest, coin refund burst) */
  private drawRitualEffects(ctx: CanvasRenderingContext2D, nowSec: number, s: number): void {
    this.rituals = this.rituals.filter(r => nowSec - r.startedAt <= r.duration);
    for (const r of this.rituals) {
      const age = Math.max(0, nowSec - r.startedAt);
      const q = Math.min(1, age / r.duration);
      const pos = r.x !== undefined && r.y !== undefined
        ? { cx: r.x, cy: r.y }
        : this.slotCenters.get(r.slotIndex) ?? this.pedestalCenter;
      const pal = CORE_PALETTE[r.color];
      const isUpgrade = r.kind === 'upgrade' || r.kind === 'chain';
      const isSell = r.kind === 'sell';
      const bladeCol = isSell ? '#fbbf24' : isUpgrade ? '#ffd03a' : r.kind === 'mix' ? pal.light : '#67e8f9';

      ctx.save();
      ctx.translate(pos.cx, pos.cy);

      // 1. Sharp vertical forge lens-blade flash (first 0.14s)
      if (age < 0.14) {
        const bp = age / 0.14;
        const alpha = Math.pow(1 - bp, 1.3);
        const halfLen = (isUpgrade ? 74 : 54) * s * (1 - Math.pow(1 - bp, 4));
        const halfW = (isUpgrade ? 9 : 6) * s * alpha;
        ctx.save();
        ctx.rotate(Math.PI / 2);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = bladeCol;
        ctx.beginPath();
        ctx.moveTo(-halfLen, 0);
        ctx.quadraticCurveTo(-halfLen * 0.15, -halfW * 2, halfLen, 0);
        ctx.quadraticCurveTo(halfLen * 0.15, halfW * 2, -halfLen, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-halfLen * 0.72, 0);
        ctx.quadraticCurveTo(-halfLen * 0.12, -halfW * 0.8, halfLen * 0.72, 0);
        ctx.quadraticCurveTo(halfLen * 0.12, halfW * 0.8, -halfLen * 0.72, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 2. Asymmetric expanding plasma shockwave arcs
      if (q < 0.65) {
        const aq = q / 0.65;
        const rad = (20 + (isUpgrade ? 82 : 58) * (1 - Math.pow(1 - aq, 3))) * s;
        ctx.globalAlpha = (1 - aq) * 0.90;
        ctx.strokeStyle = bladeCol;
        ctx.lineCap = 'round';
        for (let k = 0; k < 3; k += 1) {
          const a0 = k * 2.1 + r.id * 0.7;
          ctx.lineWidth = (3.0 - k * 0.5) * s * (1 - aq * 0.6);
          ctx.beginPath(); ctx.arc(0, 0, rad, a0, a0 + 0.55); ctx.stroke();
        }
      }

      // 3. Directional welding sparks + 3-tone beveled steel shards (or gold coin burst on sell!)
      const count = isUpgrade ? 18 : isSell ? 12 : 10;
      for (let i = 0; i < count; i += 1) {
        const life = 0.24 + ((r.id + i * 29) % 10) * 0.025;
        if (age >= life) continue;
        const a = 1 - age / life;
        const ang = (i / count) * Math.PI * 2 + (r.id % 7) * 0.3;
        const spd = (isUpgrade ? 250 : 185) * s * (0.65 + ((r.id + i * 17) % 8) * 0.08);
        const dist = (spd * (1 - Math.exp(-4.5 * age))) / 4.5;
        const px = Math.cos(ang) * dist;
        const py = Math.sin(ang) * dist + 110 * s * age * age;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.globalAlpha = a;
        if (isSell) {
          ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#fef08a';
          ctx.beginPath(); ctx.arc(0, 0, 4.2 * s * a + 1.5, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = i % 3 === 0 ? '#ffffff' : bladeCol;
          const len = (10 + (i % 3) * 4) * s * a;
          ctx.beginPath();
          ctx.moveTo(len * 0.55, 0); ctx.lineTo(-len * 0.55, -1.8 * s); ctx.lineTo(-len * 0.55, 1.8 * s);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }

      // 4. Popping metallic ★2 / ★3 Star Crest or +XX 金币 floating pill!
      if (isUpgrade && age >= 0.04 && age < 0.62) {
        const u = (age - 0.04) / 0.58;
        const oy = (-16 - 42 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5)) * s;
        const sc = u < 0.25 ? 0.5 + (u / 0.25) * 0.72 : 1.22 - Math.min(0.22, (u - 0.25) * 0.45);
        ctx.save();
        ctx.translate(0, oy);
        ctx.scale(sc, sc);
        ctx.globalAlpha = u > 0.75 ? (1 - u) / 0.25 : 1;
        const bw = 54 * s;
        const bh = 26 * s;
        ctx.fillStyle = r.tier === 3 ? '#7c2d12' : '#3b2414';
        ctx.strokeStyle = '#ffd447';
        ctx.lineWidth = 2.2 * s;
        ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 6 * s); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.font = `italic 900 ${Math.round(16 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`★${r.tier}`, 0, 6 * s);
        ctx.restore();
      } else if (isSell && r.refund) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - q);
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4 * s;
        ctx.font = `italic 900 ${Math.round(18 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        const ty = (-14 - q * 48) * s;
        ctx.strokeText(`+${r.refund} 金币`, 0, ty);
        ctx.fillText(`+${r.refund} 金币`, 0, ty);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  render(ctx: CanvasRenderingContext2D, host: ArmoryHangarHost, engine: GameEngine, save: GameSaveV2, w: number, h: number): void {
    this.slotCenters.clear();
    this.gapCenters = [];
    const armory = engine.armory;
    const a = armory.state;
    const portrait = h > w;
    const s = portrait ? Math.max(1, Math.min(1.72, w / 390)) : 1;
    const nowSec = engine.elapsedSec;
    this.lastNow = nowSec;
    const { top: topSafe, bottom: botSafe, left: leftSafe, right: rightSafe } = host.safeArea;

    host.armorySlot = Math.max(0, Math.min(host.armorySlot, a.slots.length - 1));
    const selected = a.slots[host.armorySlot];
    const skin: ThemeId = host.armoryPreviewSkin ?? engine.activeSerpent;
    const skinUnlocked = engine.isSerpentUnlocked(skin);
    const skinAds = engine.serpentAdProgress[skin] ?? 0;
    const serpentAccent = { industrial: '#fb923c', cyber: '#38bdf8', alien: '#4ade80' }[skin];

    // Smoothly lerp hydraulic gap opening when dragging near any gap!
    const drag = host.armoryDrag;
    const wantGap = drag?.moved && !drag.overRecycle ? drag.hoverGap : null;
    if (wantGap !== null) {
      if (this.partingGap !== wantGap) {
        this.partingGap = wantGap;
        this.partingOpen = Math.min(this.partingOpen, 0.35);
      }
      this.partingOpen = Math.min(1, this.partingOpen + 0.22);
    } else {
      this.partingOpen = Math.max(0, this.partingOpen - 0.20);
      if (this.partingOpen <= 0.01) this.partingGap = null;
    }

    // ==================== 1. DEEP-SPACE NEBULA & WARP STREAKS BACKDROP ====================
    ctx.save();
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#040816');
    bg.addColorStop(0.38, '#0b1028');
    bg.addColorStop(0.70, '#071124');
    bg.addColorStop(1, '#030712');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const neb1 = ctx.createRadialGradient(w * 0.24, h * 0.24, 10, w * 0.24, h * 0.24, Math.max(w, h) * 0.45);
    neb1.addColorStop(0, 'rgba(139, 92, 246, 0.20)');
    neb1.addColorStop(0.55, 'rgba(88, 28, 135, 0.08)');
    neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(w * 0.78, h * 0.34, 10, w * 0.78, h * 0.34, Math.max(w, h) * 0.42);
    neb2.addColorStop(0, 'rgba(14, 165, 233, 0.16)');
    neb2.addColorStop(0.6, 'rgba(30, 58, 138, 0.06)');
    neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < STARS.length; i += 1) {
      const st = STARS[i];
      const sx = ((st.rx - nowSec * st.speed) % 1 + 1) % 1 * w;
      const sy = st.ry * h * 0.80;
      const tw = 0.42 + 0.58 * Math.abs(Math.sin(nowSec * 2.1 + st.phase));
      ctx.fillStyle = `rgba(224, 242, 254, ${(tw * 0.75).toFixed(3)})`;
      ctx.fillRect(sx, sy, st.sz * s, st.sz * s);
      if (i % 7 === 0) {
        const streakLen = (26 + (i % 4) * 18) * s;
        const sg = ctx.createLinearGradient(sx, sy, sx + streakLen, sy);
        sg.addColorStop(0, `rgba(186, 230, 253, ${(tw * 0.24).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(186, 230, 253, 0)');
        ctx.fillStyle = sg;
        ctx.fillRect(sx, sy, streakLen, Math.max(1, s * 0.9));
      }
    }

    // ==================== 2. TOP METALLIC SCI-FI HEADER ====================
    const hdrY = topSafe;
    const hdrH = Math.round(46 * s);
    const padX = Math.round((portrait ? 12 : 24) * s);
    const hdrBg = ctx.createLinearGradient(0, hdrY, 0, hdrY + hdrH);
    hdrBg.addColorStop(0, 'rgba(18, 29, 49, 0.96)');
    hdrBg.addColorStop(1, 'rgba(9, 16, 30, 0.92)');
    ctx.fillStyle = hdrBg;
    ctx.fillRect(0, 0, w, hdrY + hdrH);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.fillRect(0, hdrY + hdrH - Math.max(1.5, 1.5 * s), w, Math.max(1.5, 1.5 * s));

    const lx = padX + leftSafe;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 ${Math.round(17 * s)}px system-ui, sans-serif`;
    ctx.fillText('泰坦军械库', lx, hdrY + hdrH * 0.65);
    const titleW = ctx.measureText('泰坦军械库').width;

    // Capacity pill (Current / Unlocked Limit)
    const capText = `${a.slots.length}/${a.unlockedSlots}节`;
    ctx.font = `800 ${Math.round(11 * s)}px system-ui, sans-serif`;
    const capW = ctx.measureText(capText).width + Math.round(16 * s);
    const capH = Math.round(22 * s);
    const capX = lx + titleW + Math.round(8 * s);
    const capY = hdrY + (hdrH - capH) / 2;
    const atCap = a.slots.length >= a.unlockedSlots;
    ctx.fillStyle = atCap ? 'rgba(251, 113, 133, 0.22)' : 'rgba(56, 189, 248, 0.18)';
    host.fillRounded(capX, capY, capW, capH, capH / 2);
    ctx.strokeStyle = atCap ? '#fb7185' : '#38bdf8';
    ctx.lineWidth = Math.max(1, s * 0.85);
    host.strokeRounded(capX, capY, capW, capH, capH / 2);
    ctx.fillStyle = atCap ? '#fecdd3' : '#bae6fd';
    ctx.textAlign = 'center';
    ctx.fillText(capText, capX + capW / 2, capY + capH * 0.72);

    // Right side of Top Bar: Coin Capsule + 完成 button
    const doneW = Math.round((portrait ? 54 : 62) * s);
    const doneH = Math.round(30 * s);
    const doneX = w - padX - rightSafe - doneW;
    const doneY = hdrY + (hdrH - doneH) / 2;
    host.drawMattePill(doneX, doneY, doneW, doneH, Math.round(9 * s), 'rgba(25, 38, 62, 0.94)', 'rgba(148, 163, 184, 0.44)');
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('完成', doneX + doneW / 2, doneY + doneH * 0.67);
    host.hitRects.push({ id: 'close_modal', x: doneX - 4 * s, y: doneY - 4 * s, w: doneW + 8 * s, h: doneH + 8 * s });

    const coinText = host.formatCompactNum(save.coins);
    ctx.font = `900 ${Math.round(12.5 * s)}px system-ui, sans-serif`;
    const coinW = Math.max(Math.round(74 * s), ctx.measureText(coinText).width + Math.round(32 * s));
    const coinX = doneX - coinW - Math.round(8 * s);
    host.drawMattePill(coinX, doneY, coinW, doneH, doneH / 2, 'rgba(30, 23, 10, 0.92)', 'rgba(250, 204, 21, 0.48)');
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(coinX + 14 * s, doneY + doneH / 2, 6 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(coinText, coinX + 25 * s, doneY + doneH * 0.67, coinW - 28 * s);

    // ==================== 3. BUILT-IN SERPENT SKIN SWITCHER BAR (+ LIVE STATS!) ====================
    const skinBarY = hdrY + hdrH + Math.round(8 * s);
    const skinBarH = Math.round(34 * s);
    const consoleMaxW = Math.min(w - padX * 2 - leftSafe - rightSafe, portrait ? w : 960);
    const cx0 = (w - consoleMaxW) / 2;

    const meta = getMetaStats(save.upgrades);
    const headHp = Math.round(computeHeadBaseHp(a.slots) * meta.armorMult * SERPENTS[skin].headHpMult);
    const power = a.slots.reduce((acc, sl) => acc + Math.round(getWeaponSpec(sl.color, sl.tier).damage / Math.max(0.1, getWeaponSpec(sl.color, sl.tier).cooldown)), 0);

    const skins: ReadonlyArray<{ id: ThemeId; name: string; accent: string }> = [
      { id: 'industrial', name: '赤铁巨蟒', accent: '#fb923c' },
      { id: 'cyber', name: '量子灵蛇', accent: '#38bdf8' },
      { id: 'alien', name: '星核利维坦', accent: '#4ade80' },
    ];
    const skinGap = Math.round(8 * s);
    const skinGroupW = portrait ? consoleMaxW : Math.min(480, consoleMaxW * 0.58);
    const skinBtnW = (skinGroupW - skinGap * 2) / 3;
    const skinStartX = portrait ? cx0 : (w - skinGroupW) / 2;

    skins.forEach((sk, idx) => {
      const sx = skinStartX + idx * (skinBtnW + skinGap);
      const isSelected = skin === sk.id;
      const unlocked = engine.isSerpentUnlocked(sk.id);
      const ads = engine.serpentAdProgress[sk.id] ?? 0;

      host.drawMattePill(
        sx, skinBarY, skinBtnW, skinBarH, Math.round(10 * s),
        isSelected ? sk.accent + '2b' : 'rgba(12, 22, 42, 0.88)',
        isSelected ? sk.accent : 'rgba(148, 163, 184, 0.28)',
      );

      const hSp = spriteRegistry.get(`hd_head_${sk.id}`);
      const hSz = Math.round(22 * s);
      if (hSp) {
        ctx.save();
        ctx.translate(sx + Math.round(16 * s), skinBarY + skinBarH / 2);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(hSp, -hSz / 2, -hSz / 2, hSz, hSz);
        ctx.restore();
      }
      ctx.textAlign = 'left';
      const labelX = sx + Math.round(30 * s);
      const labelMaxW = skinBtnW - Math.round(36 * s);
      ctx.fillStyle = isSelected ? '#ffffff' : unlocked ? '#cbd5e1' : '#94a3b8';
      ctx.font = `900 ${Math.round(11.2 * s)}px system-ui, sans-serif`;
      const txt = unlocked ? sk.name : host.adsAvailable ? `${sk.name} 🔒${ads}/${SERPENTS[sk.id].unlockAdsRequired}` : `${sk.name} 🔒`;
      ctx.fillText(txt, labelX, skinBarY + skinBarH * 0.64, labelMaxW);

      host.hitRects.push({ id: `armory:skin:${sk.id}`, x: sx, y: skinBarY, w: skinBtnW, h: skinBarH });
    });

    // Desktop stats pills cleanly on the left of the skin bar
    if (!portrait) {
      const chips: ReadonlyArray<[string, string]> = [[`头甲 ${headHp}`, '#34d399'], [`火力 ${power}`, '#fb923c']];
      let stX = cx0;
      for (const [label, col] of chips) {
        ctx.font = '800 11.5px system-ui, sans-serif';
        const cw = ctx.measureText(label).width + 16;
        host.drawMattePill(stX, skinBarY + 4, cw, 26, 8, 'rgba(12, 22, 42, 0.86)', col + '55');
        ctx.fillStyle = col;
        ctx.textAlign = 'center';
        ctx.fillText(label, stX + cw / 2, skinBarY + 21);
        stX += cw + 8;
      }
    }

    // ==================== 4. BOTTOM CONSOLE & FLOATING PEDESTAL GEOMETRY ====================
    const botPad = Math.max(Math.round(10 * s), botSafe + Math.round(6 * s));
    const holoCardH = Math.round((portrait ? 92 : 96) * s);
    const holoCardY = h - botPad - holoCardH;
    this.holoCardTop = holoCardY;

    // Recycle Furnace / Selected Segment bar sits right above the 4 holo cards (hidden when a drawn core is free-floating!)
    const pedH = Math.round((portrait ? 78 : 76) * s);
    const pedY = holoCardY - Math.round(10 * s) - pedH;
    const pedW = Math.min(consoleMaxW, Math.round((portrait ? 356 : 520) * s));
    const pedX = (w - pedW) / 2;
    this.recycleZone = { x: pedX - 24 * s, y: pedY - 12 * s, w: pedW + 48 * s, h: pedH + holoCardH + 24 * s };
    const cardCount = host.adsAvailable ? 5 : 4;
    const hcGap = Math.round((portrait ? 6 : 14) * s);
    const hcW = (consoleMaxW - hcGap * (cardCount - 1)) / cardCount;
    this.rollCardCenter = { x: cx0 + hcW / 2, y: holoCardY + holoCardH * 0.45 };

    const stageTop = skinBarY + skinBarH + Math.round(8 * s);
    const stageBot = pedY - Math.round(8 * s);
    this.stageBounds = { top: stageTop, bottom: stageBot, width: w };

    // ==================== 5. CRUISING GIANT TITAN SERPENT IN DEEP SPACE ====================
    const stageCy = stageTop + (stageBot - stageTop) * 0.44;
    const segRadius = Math.round((portrait ? 26 : 30) * s);
    const segStep = Math.round(segRadius * 1.88);
    const headLead = Math.round(segRadius * 2.18);
    const totalUnits = a.slots.length;
    const padSide = Math.round((portrait ? 48 : 88) * s);
    const partGapPx = this.partingGap !== null ? this.partingOpen * segStep * 0.88 : 0;
    const totalSnakeW = headLead + Math.max(1, totalUnits) * segStep + segStep * 1.3 + partGapPx;
    const visibleSpan = w - padSide * 2;
    this.scrollMax = Math.max(0, totalSnakeW - visibleSpan);
    this.scrollTargetX = Math.max(0, Math.min(this.scrollMax, this.scrollTargetX));
    this.scrollX += (this.scrollTargetX - this.scrollX) * 0.22;

    // Face LEFT -> RIGHT to match Home Lobby cruising orientation seamlessly!
    // Head leads on the right; segments 1..N trail behind to the left; tail terminates on the far left.
    const baseHeadX = this.scrollMax <= 0
      ? (w + totalSnakeW) / 2 - headLead * 0.52
      : w - padSide - headLead * 0.52 + this.scrollX;
    const waveAmp = Math.round((portrait ? 11 : 16) * s);

    // Segment center positions with smooth hydraulic parting around `this.partingGap`!
    const segPos = (slotIdx: number): { x: number; y: number; angle: number } => {
      const shift = this.partingGap !== null && slotIdx >= this.partingGap ? partGapPx : 0;
      const x = baseHeadX - headLead - slotIdx * segStep - shift;
      const phase = (slotIdx + 1) * 0.56 - nowSec * 1.65;
      const y = stageCy + Math.sin(phase) * waveAmp;
      const dy = Math.cos(phase) * waveAmp * 0.56;
      const angle = Math.atan2(-dy, segStep);
      return { x, y, angle };
    };
    const headPos = (): { x: number; y: number; angle: number } => {
      const x = baseHeadX;
      const phase = -nowSec * 1.65;
      const y = stageCy + Math.sin(phase) * waveAmp;
      const dy = Math.cos(phase) * waveAmp * 0.56;
      return { x, y, angle: Math.atan2(-dy, segStep) };
    };

    // Precompute all physical gap docking points `0..a.slots.length`!
    const hP = headPos();
    for (let g = 0; g <= a.slots.length; g += 1) {
      let gx: number;
      let gy: number;
      let ga: number;
      if (g === 0) {
        const p0 = segPos(0);
        gx = (hP.x + p0.x) * 0.5;
        gy = (hP.y + p0.y) * 0.5;
        ga = p0.angle;
      } else if (g === a.slots.length) {
        const plast = segPos(a.slots.length - 1);
        gx = plast.x - segStep * 0.85;
        gy = plast.y;
        ga = plast.angle;
      } else {
        const pa = segPos(g - 1);
        const pb = segPos(g);
        gx = (pa.x + pb.x) * 0.5;
        gy = (pa.y + pb.y) * 0.5;
        ga = (pa.angle + pb.angle) * 0.5;
      }
      this.gapCenters.push({ gap: g, x: gx, y: gy, angle: ga });
    }

    // Subtle skin preview badge floating above the snake when viewing a locked skin!
    if (!skinUnlocked) {
      const bannerTxt = host.adsAvailable
        ? `预览皮肤 · ${SERPENTS[skin].name}（金币或广告 ${skinAds}/${SERPENTS[skin].unlockAdsRequired}）`
        : `预览皮肤 · ${SERPENTS[skin].name}（${SERPENTS[skin].unlockCoins} 金币解锁）`;
      ctx.save();
      ctx.font = `800 ${Math.round(12 * s)}px system-ui, sans-serif`;
      const bw = ctx.measureText(bannerTxt).width + Math.round(24 * s);
      const bh = Math.round(24 * s);
      const bx = (w - bw) / 2;
      const by = stageTop + Math.round(6 * s);
      host.drawMattePill(bx, by, bw, bh, bh / 2, 'rgba(88, 28, 135, 0.88)', '#e879f9');
      ctx.fillStyle = '#fae8ff';
      ctx.textAlign = 'center';
      ctx.fillText(bannerTxt, w / 2, by + bh * 0.69);
      ctx.restore();
    }

    // Draw Spine Links + Telescoping Hydraulic Rail in parted gap!
    ctx.save();
    ctx.lineCap = 'round';
    const veinCol = skin === 'cyber' ? '#38bdf8' : skin === 'alien' ? '#4ade80' : '#fb923c';
    for (let i = 0; i < a.slots.length; i += 1) {
      const prev = i === 0 ? hP : segPos(i - 1);
      const cur = segPos(i);
      if (prev.x < -segStep * 2 || cur.x > w + segStep * 2) continue;
      if (this.partingGap === i && this.partingOpen > 0.12) {
        this.drawPartedHydraulicRail(ctx, cur.x, cur.y, prev.x, prev.y, nowSec);
      } else {
        ctx.strokeStyle = '#0c1526';
        ctx.lineWidth = Math.max(10, segRadius * 0.52);
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(cur.x, cur.y); ctx.stroke();
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = Math.max(5, segRadius * 0.28);
        ctx.stroke();
        ctx.strokeStyle = veinCol;
        ctx.lineWidth = Math.max(2.5, segRadius * 0.11);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Draw Articulated HD Tail behind the last segment (on the left)!
    const lastSegP = segPos(a.slots.length - 1);
    const tailLink = spriteRegistry.get(skin === 'industrial' ? 'hd_tail_link' : `hd_tail_${skin}_link`);
    const tailTip = spriteRegistry.get(skin === 'industrial' ? 'hd_tail_tip' : `hd_tail_${skin}_tip`);
    for (let t = 2; t >= 1; t -= 1) {
      const tx = lastSegP.x - t * segStep * 0.62 - (this.partingGap === a.slots.length ? partGapPx : 0);
      if (tx < -segStep || tx > w + segStep) continue;
      const tPhase = (a.slots.length + t) * 0.56 - nowSec * 1.65;
      const ty = stageCy + Math.sin(tPhase) * waveAmp;
      const tAng = Math.atan2(-Math.cos(tPhase) * waveAmp * 0.56, segStep);
      const sp = t === 2 ? tailTip : tailLink;
      if (sp) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(tAng);
        const ts = t === 2 ? segRadius * 1.78 : segRadius * 1.48;
        ctx.drawImage(sp, -ts / 2, -ts / 2, ts, ts);
        ctx.restore();
      }
    }

    // Highlight merge-ready candidate segments when a pendingCore is sitting in the pedestal!
    const pendingHighlightIndices = new Set<number>();
    if (a.pendingCore && !drag?.moved) {
      const pc = a.pendingCore;
      for (let i = 0; i < a.slots.length; i += 1) {
        const sl = a.slots[i];
        if (sl.tier === pc.tier && (
          sl.color === pc.color
          || ((sl.color === 'red' || sl.color === 'yellow' || sl.color === 'blue')
            && (pc.color === 'red' || pc.color === 'yellow' || pc.color === 'blue')
            && sl.color !== pc.color)
        )) {
          pendingHighlightIndices.add(i);
        }
      }
    }

    // Draw Articulated Snake Segments (tail -> front so front overlaps rear cleanly!)
    for (let i = a.slots.length - 1; i >= 0; i -= 1) {
      const slot = a.slots[i];
      const p = segPos(i);
      const hitR = segRadius * 1.18;
      this.slotCenters.set(i, { cx: p.x, cy: p.y, r: hitR });
      if (p.x < -segStep * 1.5 || p.x > w + segStep * 1.5) continue;

      const isSel = host.armorySlot === i;
      const isDragOrigin = drag?.moved && drag.kind === 'slot' && drag.sourceSlot === i;
      const isPendingMatch = pendingHighlightIndices.has(i);

      ctx.save();
      if (isDragOrigin) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
        ctx.beginPath(); ctx.arc(p.x, p.y, segRadius * 1.05, 0, Math.PI * 2); ctx.fill();
        ctx.setLineDash([5 * s, 4 * s]);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(2.2, 2.2 * s);
        ctx.stroke();
        ctx.setLineDash([]);
        this.drawArticulatedSegment(ctx, skin, p.x, p.y, p.angle, segRadius, slot.color, slot.tier, 0.24);
      } else {
        if (isSel) {
          const pulse = 1 + 0.05 * Math.sin(nowSec * 5.5);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
          ctx.beginPath(); ctx.arc(p.x, p.y, (hitR + 5 * s) * pulse, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = Math.max(2.5, 2.6 * s);
          ctx.stroke();
        }
        this.drawArticulatedSegment(ctx, skin, p.x, p.y, p.angle, segRadius, slot.color, slot.tier, 1);
        if (isPendingMatch) {
          this.drawCandidateBracket(ctx, p.x, p.y, hitR + 3 * s, '#fde047', nowSec);
        }
      }

      // Micro index pill above segment + ★2/★3 badge below
      const nw = Math.round((i >= 9 ? 20 : 16) * s);
      const nh = Math.round(14 * s);
      const nx = p.x - nw / 2;
      const ny = p.y - hitR - nh - Math.round(4 * s);
      ctx.fillStyle = isSel ? '#facc15' : 'rgba(9, 17, 32, 0.88)';
      host.fillRounded(nx, ny, nw, nh, Math.round(5 * s));
      ctx.strokeStyle = isSel ? '#fef08a' : 'rgba(148, 163, 184, 0.30)';
      ctx.lineWidth = Math.max(1, s * 0.8);
      host.strokeRounded(nx, ny, nw, nh, Math.round(5 * s));
      ctx.fillStyle = isSel ? '#0f172a' : '#cbd5e1';
      ctx.font = `900 ${Math.round(9 * s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${i + 1}`, p.x, ny + nh * 0.78);

      if (slot.tier >= 2 && !isDragOrigin) {
        const bw = Math.round(24 * s);
        const bh = Math.round(14 * s);
        const bx = p.x - bw / 2;
        const by = p.y + hitR + Math.round(3 * s);
        ctx.fillStyle = slot.tier === 3 ? '#9f1239' : '#854d0e';
        host.fillRounded(bx, by, bw, bh, Math.round(5 * s));
        ctx.strokeStyle = slot.tier === 3 ? '#fda4af' : '#fde047';
        ctx.lineWidth = Math.max(1, s * 0.8);
        host.strokeRounded(bx, by, bw, bh, Math.round(5 * s));
        ctx.fillStyle = '#fef08a';
        ctx.font = `900 ${Math.round(9 * s)}px system-ui, sans-serif`;
        ctx.fillText(`★${slot.tier}`, p.x, by + bh * 0.78);
      }
      ctx.restore();

      host.hitRects.push({
        id: `armory:slot:${i}`,
        x: p.x - hitR * 1.05,
        y: p.y - hitR * 1.15,
        w: hitR * 2.10,
        h: hitR * 2.30,
      });
    }

    // Draw Live Articulated HD Serpent Head leading front of chain
    if (hP.x > -segStep * 1.8 && hP.x < w + segStep * 1.8) {
      const headSprite = spriteRegistry.get(`hd_head_${skin}`);
      if (headSprite) {
        ctx.save();
        ctx.translate(hP.x, hP.y);
        ctx.rotate(hP.angle + Math.PI / 2);
        const hs = segRadius * 3.15;
        ctx.drawImage(headSprite, -hs / 2, -hs / 2, hs, hs);
        ctx.restore();
      }
    }

    // Glowing Cyan Double-Chevrons « and » + Cosmic Scroll Rail when snake overflows viewport
    const navY = stageBot - Math.round((portrait ? 18 : 20) * s);
    const chevSz = Math.round((portrait ? 24 : 30) * s);
    if (this.scrollMax > 0) {
      const lChevX = padX + leftSafe + Math.round(16 * s);
      const rChevX = w - padX - rightSafe - Math.round(16 * s);
      this.drawHoloChevron(ctx, lChevX, navY, -1, chevSz, this.scrollTargetX < this.scrollMax - 4);
      this.drawHoloChevron(ctx, rChevX, navY, 1, chevSz, this.scrollTargetX > 4);
      host.hitRects.push({ id: 'armory:scroll:-1', x: lChevX - chevSz, y: navY - chevSz * 0.85, w: chevSz * 2, h: chevSz * 1.7 });
      host.hitRects.push({ id: 'armory:scroll:1', x: rChevX - chevSz, y: navY - chevSz * 0.85, w: chevSz * 2, h: chevSz * 1.7 });

      const railW = Math.min(Math.round(180 * s), rChevX - lChevX - chevSz * 2.4);
      if (railW > 40) {
        const railX = (w - railW) / 2;
        const railH = Math.max(4, Math.round(4 * s));
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        host.fillRounded(railX, navY - railH / 2, railW, railH, railH / 2);
        const thumbW = railW * Math.max(0.22, Math.min(1, visibleSpan / totalSnakeW));
        const thumbX = railX + (railW - thumbW) * (1 - this.scrollX / Math.max(1, this.scrollMax));
        ctx.fillStyle = '#38bdf8';
        host.fillRounded(thumbX, navY - railH / 2, thumbW, railH, railH / 2);
      }
    }

    // ==================== 6. FREE-FLOATING DRAWN CORE OR RECYCLE FURNACE DROP ZONE ====================
    const draggingSegment = drag?.moved && drag.kind === 'slot' && drag.sourceSlot !== undefined;
    if (draggingSegment) {
      const srcSlot = a.slots[drag.sourceSlot!];
      const refund = srcSlot ? getCoreSellValue(srcSlot.color, srcSlot.tier) : 0;
      const canSell = a.slots.length > ARMORY_MIN_SLOTS;
      const hot = drag.overRecycle;
      ctx.save();
      host.drawMattePill(
        pedX, pedY, pedW, pedH, Math.round(14 * s),
        hot ? 'rgba(153, 27, 27, 0.92)' : 'rgba(69, 10, 10, 0.78)',
        hot ? '#fb7185' : 'rgba(248, 113, 113, 0.55)',
      );
      ctx.textAlign = 'center';
      ctx.fillStyle = hot ? '#ffffff' : '#fecaca';
      ctx.font = `900 ${Math.round(15 * s)}px system-ui, sans-serif`;
      ctx.fillText(
        canSell ? (hot ? `松手销毁卖出 · 返还 +${refund} 金币` : `拖至此处销毁卖出（返还 +${refund} 金币）`) : `最少需保留 ${ARMORY_MIN_SLOTS} 节蛇身`,
        pedX + pedW / 2,
        pedY + pedH * 0.48,
        pedW - 24 * s,
      );
      ctx.fillStyle = '#fde68a';
      ctx.font = `700 ${Math.round(11 * s)}px system-ui, sans-serif`;
      ctx.fillText('或拖回蛇身任意缝隙调整站位 / 触发合成升星', pedX + pedW / 2, pedY + pedH * 0.78, pedW - 24 * s);
      ctx.restore();
    } else if (a.pendingCore) {
      // FREE-FLOATING ZERO-GRAVITY DRAWN CORE hovering prominently right below the cruising serpent (1:1 in-game drop!)
      const pc = a.pendingCore;
      const pPal = CORE_PALETTE[pc.color];
      const pName = getSerpentWeaponName(skin, pc.color);
      const isDraggingPending = drag?.moved && drag.kind === 'pending';
      const isGold = pc.tier >= 2;
      const ringCol = isGold ? '#facc15' : pPal.main;
      const lightCol = isGold ? '#fef08a' : pPal.light;

      // Natural zero-gravity floating anchor in the open deep-space arena directly beneath the serpent!
      const anchorX = w * 0.5;
      const lowerLimit = this.scrollMax > 0 ? navY - Math.round(36 * s) : holoCardY - Math.round(58 * s);
      const anchorY = Math.round(stageCy + Math.max(segRadius * 3.1, (lowerLimit - stageCy) * 0.52));
      const driftX = isDraggingPending ? 0 : Math.sin(nowSec * 1.45) * Math.round((portrait ? 12 : 22) * s);
      const bobY = isDraggingPending ? 0 : Math.sin(nowSec * 2.85) * Math.round(9 * s);

      // Spring-arc launch entrance right out of the 抽取星核 button whenever a new core is drawn!
      const launchAge = Math.max(0, nowSec - this.rollLaunchAt);
      const launchDur = 0.40;
      let orbCx = anchorX + driftX;
      let orbCy = anchorY + bobY;
      let popScale = 1;
      if (!isDraggingPending && launchAge < launchDur) {
        const u = launchAge / launchDur;
        const easeOut = 1 - Math.pow(1 - u, 3);
        const startX = this.rollCardCenter.x || anchorX;
        const startY = this.rollCardCenter.y || holoCardY;
        const arcLift = Math.sin(u * Math.PI) * Math.round(44 * s);
        orbCx = startX + (orbCx - startX) * easeOut;
        orbCy = startY + (orbCy - startY) * easeOut - arcLift;
        popScale = u < 0.72
          ? 0.42 + (u / 0.72) * 0.78
          : 1.20 - ((u - 0.72) / 0.28) * 0.20;
      }

      const orbR = Math.round(segRadius * (isGold ? 1.24 : 1.12));
      this.pedestalCenter = { cx: anchorX, cy: anchorY, r: Math.round(orbR * 1.28) };

      ctx.save();
      if (!isDraggingPending) {
        ctx.save();
        ctx.translate(orbCx, orbCy);
        ctx.scale(popScale, popScale);

        // 1. Wide pulsing energy aura halo (makes the drawn core impossible to miss!)
        const auraR = orbR * (2.25 + 0.16 * Math.sin(nowSec * 4.5));
        const aura = ctx.createRadialGradient(0, 0, orbR * 0.35, 0, 0, auraR);
        aura.addColorStop(0, ringCol + '77');
        aura.addColorStop(0.50, ringCol + '28');
        aura.addColorStop(1, ringCol + '00');
        ctx.fillStyle = aura;
        ctx.beginPath(); ctx.arc(0, 0, auraR, 0, Math.PI * 2); ctx.fill();

        // 2. Subtle 4-point plasma flare rays rotating slowly behind the core
        ctx.save();
        ctx.rotate(nowSec * 0.55);
        ctx.globalAlpha = 0.42 + 0.14 * Math.sin(nowSec * 5.2);
        ctx.fillStyle = lightCol;
        for (let k = 0; k < 4; k += 1) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(orbR * 0.55, 0);
          ctx.lineTo(orbR * 1.72, -3.2 * s);
          ctx.lineTo(orbR * 1.98, 0);
          ctx.lineTo(orbR * 1.72, 3.2 * s);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // 3. Dual counter-rotating holographic docking rings
        ctx.save();
        ctx.rotate(nowSec * 1.35);
        ctx.strokeStyle = lightCol;
        ctx.lineWidth = Math.max(2.2, 2.4 * s);
        ctx.lineCap = 'round';
        for (let a0 = 0; a0 < 3; a0 += 1) {
          const st = a0 * ((Math.PI * 2) / 3);
          ctx.beginPath(); ctx.arc(0, 0, orbR * 1.38, st, st + 0.95); ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        ctx.rotate(-nowSec * 0.9);
        ctx.strokeStyle = ringCol;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = Math.max(1.5, 1.5 * s);
        ctx.setLineDash([5 * s, 5 * s]);
        ctx.beginPath(); ctx.arc(0, 0, orbR * 1.56, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // 4. In-game supply-drop dark backing disc + permanent color ring + full-size bespoke HD pod & turret!
        ctx.fillStyle = 'rgba(7, 15, 29, 0.94)';
        ctx.beginPath(); ctx.arc(0, 0, orbR * 1.06, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = Math.max(3.2, 3.4 * s);
        ctx.stroke();

        // Draw full-size articulated core pod + turret (1:1 match with live game drops!)
        this.drawArticulatedSegment(ctx, skin, 0, 0, -Math.PI / 2, orbR * 0.92, pc.color, pc.tier, 1);

        // ★2 gold badge pill when jackpot drawn
        if (isGold) {
          const bw = Math.round(32 * s);
          const bh = Math.round(16 * s);
          ctx.fillStyle = '#854d0e';
          host.fillRounded(-bw / 2, -orbR - bh * 0.65, bw, bh, 6 * s);
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = Math.max(1.4, 1.4 * s);
          host.strokeRounded(-bw / 2, -orbR - bh * 0.65, bw, bh, 6 * s);
          ctx.fillStyle = '#fef08a';
          ctx.font = `900 ${Math.round(10.5 * s)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`★${pc.tier}`, 0, -orbR + bh * 0.14);
        }

        // 5. Subtle pulsing upward drag chevrons guiding the player straight up toward the snake!
        const chevOffset = (nowSec * 16) % (12 * s);
        ctx.strokeStyle = lightCol;
        ctx.lineWidth = Math.max(2, 2 * s);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let ci = 0; ci < 2; ci += 1) {
          const cyOff = -orbR * 1.56 - ci * 9 * s - chevOffset * 0.55;
          ctx.globalAlpha = Math.max(0.18, 0.85 - ci * 0.34 - (chevOffset / (12 * s)) * 0.35);
          ctx.beginPath();
          ctx.moveTo(-8 * s, cyOff + 4 * s);
          ctx.lineTo(0, cyOff - 2 * s);
          ctx.lineTo(8 * s, cyOff + 4 * s);
          ctx.stroke();
        }
        ctx.restore();

        // 6. Compact floating nameplate pill right underneath the floating orb (NO bulky full-width rectangle!)
        const tagTxt = isGold ? `★${pc.tier} 惊喜 · ${pName}` : `${pName} ★${pc.tier}`;
        ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
        const tagW = Math.max(Math.round(126 * s), ctx.measureText(tagTxt).width + Math.round(24 * s));
        const tagH = Math.round(26 * s);
        const tagX = orbCx - tagW / 2;
        const tagY = orbCy + orbR * 1.24 + Math.round(6 * s);
        host.drawMattePill(tagX, tagY, tagW, tagH, tagH / 2, 'rgba(8, 18, 36, 0.92)', ringCol);
        ctx.textAlign = 'center';
        ctx.fillStyle = isGold ? '#fef08a' : '#ffffff';
        ctx.fillText(tagTxt, orbCx, tagY + tagH * 0.69);

        ctx.fillStyle = 'rgba(125, 211, 252, 0.90)';
        ctx.font = `700 ${Math.round(10.5 * s)}px system-ui, sans-serif`;
        ctx.fillText('按住拖上蛇身装配（轻点自动装入）· 不满意可重抽', orbCx, tagY + tagH + Math.round(15 * s), w - 24 * s);

        // Generous circular + nameplate hit target so grabbing the floating orb feels effortless!
        const hitPad = Math.round(orbR * 1.65);
        host.hitRects.push({
          id: 'armory:pending',
          x: orbCx - Math.max(hitPad, tagW / 2),
          y: orbCy - hitPad,
          w: Math.max(hitPad * 2, tagW),
          h: hitPad + orbR * 1.24 + tagH + Math.round(14 * s),
        });
      } else {
        // While actively dragging the pending core: leave a faint dashed orbital return ring at its hover spot
        const cancelHot = this.isInPendingCancelZone(drag.x, drag.y);
        ctx.setLineDash([6 * s, 5 * s]);
        ctx.strokeStyle = cancelHot ? '#fbbf24' : lightCol + '99';
        ctx.lineWidth = Math.max(2, 2.2 * s);
        ctx.beginPath(); ctx.arc(anchorX, anchorY, orbR * 1.05, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = cancelHot ? '#fde047' : 'rgba(148, 163, 184, 0.72)';
        ctx.font = `800 ${Math.round(11 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(cancelHot ? '松手放回原位' : '拖回此处可取消', anchorX, anchorY + Math.round(4 * s));
      }
      ctx.restore();
    } else {
      // Selected segment compact readout + draw prompt
      const selInfo = host.getSerpentCoreDisplay(skin, selected.color, selected.tier);
      const selPal = CORE_PALETTE[selected.color];
      const refund = getCoreSellValue(selected.color, selected.tier);
      this.pedestalCenter = { cx: w * 0.5, cy: Math.round(stageCy + segRadius * 3.4), r: Math.round(34 * s) };

      ctx.save();
      host.drawMattePill(pedX, pedY, pedW, pedH, Math.round(14 * s), 'rgba(9, 19, 38, 0.88)', selPal.main + '77');
      host.drawCoreUnit(pedX + Math.round(38 * s), pedY + pedH / 2, Math.round(42 * s), selected.color, 1, skin);

      const ix = pedX + Math.round(68 * s);
      const iw = pedX + pedW - ix - Math.round(14 * s);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(13.5 * s)}px system-ui, sans-serif`;
      const resistance = formationPower(a.slots);
      const protection = resistance === 3 ? '格挡' : resistance === 2 ? '半伤' : '击穿';
      ctx.fillText(`蛇头天基 P${resistance}·${protection}  |  第${host.armorySlot + 1}节 · ${selInfo.name} ★${selected.tier}${selInfo.mutated ? ' [本命]' : ''} · 回收价 ${refund}`, ix, pedY + pedH * 0.40, iw);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `700 ${Math.round(10.8 * s)}px system-ui, sans-serif`;
      ctx.fillText(`独立盾核 7% · ${(a.shieldPity ?? 0) >= 10 ? '下抽必出盾核' : '保底进度 ' + (a.shieldPity ?? 0) + '/10'} · 同星三合一，不混色 · 下拖回收`, ix, pedY + pedH * 0.73, iw);
      ctx.restore();
    }

    // ==================== 7. CHAMFERED HOLO-CARDS ====================
    const fullCap = a.unlockedSlots >= ARMORY_NEW_MAX_SLOTS;
    const expandCost = armory.nextExpandPackCost;
    const sellRefund = selected ? getCoreSellValue(selected.color, selected.tier) : 0;
    const canSellSelected = a.slots.length > ARMORY_MIN_SLOTS;
    const freeRolls = a.freeRolls ?? 0;

    const card4 = !skinUnlocked
      ? {
          id: `armory:coin_unlock_skin:${skin}` as UiActionId,
          title: `解锁 ${SERPENTS[skin].name}`,
          price: `${SERPENTS[skin].unlockCoins} 金币`,
          glyph: 'skin' as const,
          accent: '#e879f9',
          priceCol: '#fde047',
        }
      : {
          id: 'armory:assist' as UiActionId,
          title: host.adsAvailable ? '每日广告助力' : '每日军械补给',
          price: a.adDiscountPack
            ? (portrait ? '✓ 7折生效中' : '✓ 7折券生效中')
            : fullCap
              ? (portrait ? (host.adsAvailable ? '▶ 领2次免费抽' : '领2次免费抽') : (host.adsAvailable ? '▶ 领 2 次免费抽' : '免费领 2 次抽核'))
              : (portrait ? (host.adsAvailable ? '▶ 免费抽+7折' : '免费抽+7折') : (host.adsAvailable ? '▶ 免费抽 + 7折扩编' : '免费抽 + 7折扩编')),
          glyph: 'ad' as const,
          accent: a.adDiscountPack ? '#34d399' : '#a855f7',
          priceCol: a.adDiscountPack ? '#6ee7b7' : '#fde047',
        };

    const holoCards = [
      {
        id: 'armory:roll' as UiActionId,
        title: a.pendingCore ? '重新抽取星核' : '抽取星核',
        price: freeRolls > 0 ? `免费抽取 ×${freeRolls}` : `🪙 ${CORE_ROLL_COST}`,
        glyph: 'roll' as const,
        accent: '#38bdf8',
        priceCol: freeRolls > 0 ? '#6ee7b7' : '#fbbf24',
      },
      {
        id: 'armory:expand' as UiActionId,
        title: fullCap ? '扩编已满' : `扩编 +${ARMORY_EXPAND_STEP} 节`,
        price: fullCap ? `上限 ${a.unlockedSlots} 节` : a.adDiscountPack ? `🪙 ${host.formatCompactNum(expandCost)} (7折)` : `🪙 ${host.formatCompactNum(expandCost)}`,
        glyph: fullCap ? 'skin' as const : 'expand' as const,
        accent: fullCap ? '#34d399' : '#fb923c',
        priceCol: fullCap ? '#6ee7b7' : '#fde047',
      },
      {
        id: `armory:sell:${host.armorySlot}` as UiActionId,
        title: `卖出第 ${host.armorySlot + 1} 节`,
        price: canSellSelected ? `+${sellRefund} 金币` : `最少保留${ARMORY_MIN_SLOTS}节`,
        glyph: 'sell' as const,
        accent: canSellSelected ? '#fb7185' : '#64748b',
        priceCol: canSellSelected ? '#fecdd3' : '#94a3b8',
      },
      card4,
    ];

    if (host.adsAvailable && !skinUnlocked) {
      holoCards.splice(1, 0, {
        id: `armory:ad_unlock_skin:${skin}`, title: '广告解锁', glyph: 'ad',
        price: `▶ ${skinAds}/${SERPENTS[skin].unlockAdsRequired}`, accent: '#c084fc', priceCol: '#fde047',
      });
    } else if (host.adsAvailable) {
      const { remaining, cooldown } = armory.adRollStatus();
      const ready = remaining && !cooldown;
      holoCards.splice(1, 0, {
        id: 'armory:ad_roll', title: '免费广告抽核', glyph: 'ad',
        price: (!remaining ? '今日 ' : cooldown ? cooldown + 's · ' : '▶ 剩余 ') + remaining + '/' + DAILY_AD_ROLL_LIMIT,
        accent: ready ? '#2dd4bf' : '#64748b', priceCol: ready ? '#fde047' : '#cbd5e1',
      });
    }
    const cut = Math.round(11 * s);
    holoCards.forEach((card, i) => {
      const x = cx0 + i * (hcW + hcGap);
      const y = holoCardY;
      ctx.save();
      this.drawChamferedFrame(ctx, x, y + Math.round(14 * s), hcW, holoCardH - Math.round(14 * s), cut);
      const cg = ctx.createLinearGradient(x, y + 14 * s, x, y + holoCardH);
      cg.addColorStop(0, 'rgba(11, 30, 58, 0.88)');
      cg.addColorStop(1, 'rgba(6, 15, 32, 0.96)');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = card.accent;
      ctx.lineWidth = Math.max(1.8, 1.8 * s);
      ctx.stroke();

      ctx.font = `800 ${Math.round((portrait ? 10 : 11.2) * s)}px system-ui, sans-serif`;
      const tw = Math.min(hcW - Math.round(8 * s), ctx.measureText(card.title).width + Math.round(16 * s));
      ctx.fillStyle = '#071124';
      ctx.fillRect(x + (hcW - tw) / 2, y + Math.round(5 * s), tw, Math.round(16 * s));
      ctx.fillStyle = '#bae6fd';
      ctx.textAlign = 'center';
      ctx.fillText(card.title, x + hcW / 2, y + Math.round(16 * s), hcW - Math.round(10 * s));

      this.drawHoloCardGlyph(ctx, card.glyph, x + hcW / 2, y + holoCardH * 0.54, Math.round((portrait ? 15 : 19) * s), card.accent);

      ctx.fillStyle = card.priceCol;
      ctx.font = `italic 900 ${Math.round((portrait ? 11 : 14) * s)}px system-ui, sans-serif`;
      ctx.fillText(card.price, x + hcW / 2, y + holoCardH - Math.round(9 * s), hcW - Math.round(12 * s));
      ctx.restore();

      if (card.id !== 'armory:expand' || !fullCap) host.hitRects.push({ id: card.id, x, y, w: hcW, h: holoCardH });
    });

    // ==================== 8. FORGE RITUAL VFX (BLADE / SPARKS / POPPING ★ CREST / COINS) ====================
    this.drawRitualEffects(ctx, nowSec, s);

    // ==================== 9. 1:1 LIVE-COMBAT DRAG PREVIEW (TETHER + GHOST + TELEMETRY CARD) ====================
    if (drag?.moved) {
      const hoverGap = !drag.overRecycle ? drag.hoverGap : null;
      const gapInfo = hoverGap !== null ? this.gapCenters[hoverGap] : undefined;

      if (gapInfo && hoverGap !== null) {
        const preview = armory.previewGap(
          { color: drag.color, tier: drag.tier },
          hoverGap,
          drag.kind === 'slot' ? drag.sourceSlot : undefined,
        );
        const lastStep = preview.steps[preview.steps.length - 1];
        const resColor: CoreColor = lastStep ? lastStep.color : drag.color;
        const resTier: CoreTier = lastStep ? lastStep.tier : drag.tier;
        const resPal = CORE_PALETTE[resColor];
        const resSpec = getWeaponSpec(resColor, resTier);
        const resName = getSerpentWeaponName(skin, resColor);

        let accent = '#5eeeff';
        let baseCol = resPal.main;
        let headline = `接入 · ${resName}`;
        let subline = resSpec.tagline;

        if (preview.overLimit) {
          accent = '#fb7185';
          baseCol = '#ef4444';
          headline = `已达 ${a.unlockedSlots}/${a.unlockedSlots} 节上限！`;
          subline = fullCap ? '可拖至合成位或卖出旧节' : '可拖至合成位、扩编 +5 节或卖出旧节';
        } else if (preview.noOffense) {
          accent = '#fb7185';
          baseCol = '#ef4444';
          headline = '至少需保留 1 枚进攻核心';
          subline = '请保留红/黄/橙/紫进攻节段';
        } else if (preview.steps.length > 1) {
          accent = '#ffd84c';
          headline = `连锁 ×${preview.steps.length} → ★${resTier} ${resName}!`;
          subline = `多段进化 · ${resSpec.tagline}`;
        } else if (lastStep && lastStep.count === 3) {
          accent = '#ffd84c';
          headline = `${resSpec.colorLabel}×3 → ★${resTier} ${resName}!`;
          subline = resTier === 3 ? '火力 ×10.7 · 终极重甲' : '火力 ×3.2 · 装甲翻倍';
        } else if (lastStep) {
          accent = resPal.light;
          headline = `${resSpec.recipeText} → ${resSpec.colorLabel}·${resName}!`;
          subline = resSpec.tagline;
        } else if (drag.kind === 'slot') {
          headline = `移位 · ${resName}`;
          subline = '调整蛇身火力与护盾站位';
        }

        // 1. Curved glowing flowing tether
        this.drawTacticalTether(ctx, drag.x, drag.y, gapInfo.x, gapInfo.y, baseCol, accent, nowSec);

        // 2. Holographic ghost pod inside the parted hydraulic gap
        ctx.save();
        ctx.globalAlpha = 0.72;
        host.drawCoreUnit(gapInfo.x, gapInfo.y, segRadius * 1.85, drag.color, 0.78, skin);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.4 * s;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(gapInfo.x, gapInfo.y, segRadius * 0.96, side > 0 ? -0.68 : Math.PI - 0.68, side > 0 ? 0.68 : Math.PI + 0.68);
          ctx.stroke();
        }
        ctx.restore();

        // 3. Highlight candidate neighbor segments if this gap triggers synthesis!
        if (preview.steps.length > 0 && !preview.overLimit) {
          for (const nbr of [hoverGap - 1, hoverGap]) {
            const np = this.slotCenters.get(nbr);
            if (np) this.drawCandidateBracket(ctx, np.cx, np.cy, np.r + 3 * s, accent, nowSec);
          }
        }

        // 4. Chamfered Mecha Telemetry Preview Card (1:1 match with live combat!)
        this.drawTacticalPreviewCard(ctx, host, skin, gapInfo.x, gapInfo.y, w, s, resColor, headline, subline, baseCol, accent);
      }

      // Elevated dragged core following cursor/finger
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 16, 0.50)';
      ctx.beginPath(); ctx.ellipse(drag.x + 8, drag.y + 16, segRadius * 0.95, segRadius * 0.55, 0, 0, Math.PI * 2); ctx.fill();
      this.drawArticulatedSegment(ctx, skin, drag.x, drag.y, 0, segRadius * 1.10, drag.color, drag.tier, 0.96);
      ctx.restore();
    }

    ctx.restore();
  }
}
