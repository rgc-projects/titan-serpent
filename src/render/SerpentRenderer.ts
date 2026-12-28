import { POD_SPRITE_BY_COLOR, TURRET_SPRITE_BY_COLOR, getPodSpriteKey, getTurretSpriteKey } from '../core/data/coreSprites';
import { SERPENTS } from '../core/data/serpents';
import { getThemeProfile } from '../core/data/themes';
import type { GameEngine } from '../core/GameEngine';
import type { CoreColor, CoreRitualFx, SerpentSegment, ThemeId } from '../core/types';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';
import { SegmentBreakAnimator } from './SegmentBreakAnimator';

export const CORE_PALETTE: Record<CoreColor, { main: string; light: string; dark: string; rim: string }> = {
  red: { main: '#eb454b', light: '#ff9692', dark: '#941b25', rim: '#ffd1cc' },
  yellow: { main: '#ffd039', light: '#fff2a6', dark: '#a86b08', rim: '#fff9d8' },
  shield: { main: '#27cbeb', light: '#a0f7ff', dark: '#13558a', rim: '#dcffff' },
  blue: { main: '#388cf5', light: '#99e2ff', dark: '#1a4594', rim: '#d9f6ff' },
  orange: { main: '#ff812d', light: '#ffc985', dark: '#a63a0c', rim: '#ffebd1' },
  green: { main: '#35cb7e', light: '#9ff5c4', dark: '#166e43', rim: '#defce9' },
  purple: { main: '#a764f5', light: '#dfc2ff', dark: '#542194', rim: '#f1e3ff' },
};

export { POD_SPRITE_BY_COLOR, TURRET_SPRITE_BY_COLOR, getPodSpriteKey, getTurretSpriteKey };

// Collar centers in the transparent 160px arc-turret cutouts, measured from the left.
export function turretPivot(skin: ThemeId, color: CoreColor, fallback: number) {
  return color !== 'blue' ? fallback : skin === 'cyber' ? 0.5 : skin === 'alien' ? 0.25 : 0.27;
}

const HEAD_SPRITE_BY_THEME: Record<ThemeId, SpriteKey> = {
  industrial: 'hd_head_industrial',
  cyber: 'hd_head_cyber',
  alien: 'hd_head_alien',
};

const INK = '#121b2d';

export function headBarColor(engine: GameEngine): string {
  const ratio = engine.serpent.headCoreHp / engine.serpent.headCoreMaxHp;
  if (engine.ospGrace > 0) return '#67faff';
  if (ratio > 0.5) return '#34d399';
  if (ratio >= 0.25) return '#fbbf24';
  return 'rgb(' + Math.round(220 + 35 * Math.sin(engine.elapsedSec * 13)) + ',30,65)';
}

export class SerpentRenderer {
  private skin: ThemeId = 'industrial';
  private bounds!: GameEngine['visibleWorldRect'];
  private readonly breakAnim = new SegmentBreakAnimator();

  private visible({ x, y }: { x: number; y: number }): boolean {
    const b = this.bounds;
    return x >= b.left - 90 && x <= b.right + 90 && y >= b.top - 90 && y <= b.bottom + 90;
  }

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  render(engine: GameEngine, nowSec: number): void {
    const serpent = engine.serpent;
    this.bounds = engine.visibleWorldRect;
    if (engine.phase === 'title') this.bounds.left = -Infinity;
    const themeId = this.skin = engine.displaySerpent;
    const theme = getThemeProfile(themeId);
    const segs = serpent.segments;
    this.breakAnim.update(engine, nowSec);

    const offsets = this.breakAnim.computeVisualOffsets(segs);
    const visualPos = new Map<number, { x: number; y: number; angle: number }>();
    let renderSegs: readonly SerpentSegment[] = segs;
    let tail = serpent.getTailNodes();
    if (offsets) {
      const shifted: SerpentSegment[] = [];
      for (let i = 0; i < segs.length; i += 1) {
        const seg = segs[i];
        const off = offsets[i];
        if (Math.abs(off) > 0.2) {
          const baseDist = serpent.getSegmentSpineDistance(seg.id);
          if (baseDist !== undefined) {
            const pose = serpent.sampleSpine(Math.max(serpent.headRadius + 8, baseDist + off));
            visualPos.set(seg.id, { x: pose.x, y: pose.y, angle: pose.angle });
            shifted.push({ ...seg, x: pose.x, y: pose.y, angle: pose.angle });
            continue;
          }
        }
        visualPos.set(seg.id, { x: seg.x, y: seg.y, angle: seg.angle });
        shifted.push(seg);
      }
      renderSegs = shifted;
      const lastOff = offsets[offsets.length - 1] ?? 0;
      if (Math.abs(lastOff) > 0.5 && segs.length > 0) {
        const lastBase = serpent.getSegmentSpineDistance(segs[segs.length - 1].id);
        if (lastBase !== undefined) {
          const tailBaseDist = lastBase + segs[segs.length - 1].radius + lastOff;
          tail = tail.map((node, idx) => {
            const extra = [12, 29, 47][idx] ?? 47;
            const pose = serpent.sampleSpine(Math.max(serpent.headRadius + 12, tailBaseDist + extra));
            return { ...node, x: pose.x, y: pose.y, angle: pose.angle };
          });
        }
      }
    }

    const parting = serpent.getPartingState();
    this.drawGroundShadows(serpent.headX, serpent.headY, serpent.headRadius, renderSegs, tail);
    this.drawSpineLinks(serpent.headX, serpent.headY, renderSegs, tail, theme.palette.visor, serpent.isBoosting, parting.gapIndex, parting.openPx, nowSec);
    this.drawArticulatedTail(tail, serpent.isBoosting);

    const pendingBySeg = new Map<number, CoreRitualFx>();
    for (const r of engine.combat.rituals) {
      if (!r.burstFired && r.elapsed >= r.delay) pendingBySeg.set(r.targetSegmentId, r);
    }

    for (let i = renderSegs.length - 1; i >= 0; i -= 1) {
      if (!this.visible(renderSegs[i])) continue;
      this.drawCoreSegment(renderSegs[i], nowSec, pendingBySeg.get(renderSegs[i].id));
    }

    this.drawSerpentHead(engine, themeId, theme.palette, nowSec);
    if (this.breakAnim.hasActiveBreaks()) {
      this.breakAnim.renderOverlay(this.ctx, engine, visualPos, nowSec);
    }
  }

  private drawGroundShadows(
    headX: number,
    headY: number,
    headR: number,
    segs: readonly SerpentSegment[],
    tail: ReadonlyArray<{ x: number; y: number; angle: number; radius: number }>,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(18, 27, 45, 0.34)';
    for (let i = tail.length - 1; i >= 0; i -= 1) {
      const t = tail[i];
      if (!this.visible(t)) continue;
      ctx.beginPath();
      ctx.ellipse(t.x + 10, t.y + 14, t.radius * 1.4, t.radius * 0.85, t.angle, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const s = segs[i];
      if (!this.visible(s)) continue;
      ctx.beginPath();
      ctx.ellipse(s.x + 11, s.y + 15, s.radius * 1.12, s.radius * 0.96, s.angle, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(headX + 14, headY + 18, headR * 1.38, headR * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSpineLinks(
    headX: number,
    headY: number,
    segs: readonly SerpentSegment[],
    tail: ReadonlyArray<{ x: number; y: number; angle: number; radius: number }>,
    energyColor: string,
    boosting: boolean,
    partingGapIndex: number | null,
    partingOpenPx: number,
    nowSec: number,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    const cyber = this.skin === 'cyber', alien = this.skin === 'alien';
    const plate = cyber ? '#384581' : alien ? '#632b84' : '#64748b';
    const vein = cyber ? '#42f5ff' : alien ? '#58ffad' : energyColor;
    const chain: Array<{ x: number; y: number }> = [{ x: headX, y: headY }, ...segs, ...tail];
    for (let i = 1; i < chain.length; i += 1) {
      const a = chain[i - 1];
      const b = chain[i];
      if (!this.visible(a) && !this.visible(b)) continue;
      const isTailLink = i > segs.length;
      if (!isTailLink && this.breakAnim.isSeveredLink(i, segs)) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      // Exposed telescoping chrome hydraulic rail when this spine joint parts open for docking!
      const isPartedJoint = !isTailLink && partingGapIndex === (i - 1) && partingOpenPx > 6;
      if (isPartedJoint) {
        const span = Math.hypot(b.x - a.x, b.y - a.y);
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        const half = Math.max(16, span * 0.5 - 10);

        // Dark mechanical rail cavity
        ctx.fillStyle = '#111d2b';
        ctx.fillRect(-half, -10.5, half * 2, 21);

        // Twin hydraulic cylinders + gleaming chrome piston rods
        for (const side of [-1, 1]) {
          const ry = side * 7.5;
          ctx.fillStyle = '#40536a';
          ctx.fillRect(-half, ry - 2.6, half * 2, 5.2);
          ctx.fillStyle = '#a7bdd1';
          ctx.fillRect(-half + 6, ry - 1.3, (half - 6) * 2, 2.6);
          ctx.fillStyle = '#e4f7ff';
          ctx.fillRect(-half + 8, ry - 1.0, (half - 8) * 2, 0.9);
        }

        // Central insulated plasma conduit + twin opposing energy pulses moving inward!
        ctx.fillStyle = '#09223b';
        ctx.fillRect(-half, -3, half * 2, 6);
        ctx.fillStyle = '#45eeff';
        ctx.fillRect(-half + 2, -1.1, half * 2 - 4, 2.2);

        const pulseP = (nowSec * 1.9) % 1;
        const pulseAlpha = Math.sin(pulseP * Math.PI) * 0.85;
        for (const dir of [-1, 1]) {
          const px = dir * half * (1 - pulseP);
          ctx.fillStyle = `rgba(195, 252, 255, ${pulseAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(px, 0, 5.5, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // End steel docking clamps with rivets
        for (const end of [-1, 1]) {
          const cx = end * (half - 4);
          ctx.fillStyle = '#34465b';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 1.6;
          ctx.fillRect(cx - 4, -12, 8, 24);
          ctx.strokeRect(cx - 4, -12, 8, 24);
          ctx.fillStyle = '#e2f1ff';
          ctx.fillRect(cx - 1.5, -8.5, 3, 3);
          ctx.fillRect(cx - 1.5, 5.5, 3, 3);
        }
        ctx.restore();
        continue;
      }
      if (isTailLink) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        continue;
      }

      ctx.save();
      ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.rotate(ang);
      ctx.fillStyle = INK; ctx.fillRect(-14, -15, 28, 30);
      ctx.fillStyle = cyber ? '#fb54db' : alien ? '#b37ad8' : '#566579';
      for (let k = -12; k <= 10; k += 6) ctx.fillRect(k, -14, 4, 28);
      ctx.restore();

      const nx = -Math.sin(ang) * 11;
      const ny = Math.cos(ang) * 11;

      ctx.strokeStyle = INK;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny);
      ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(b.x - nx, b.y - ny);
      ctx.stroke();

      ctx.strokeStyle = plate;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny);
      ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(b.x - nx, b.y - ny);
      ctx.stroke();

      ctx.strokeStyle = boosting ? '#ffd84c' : vein;
      ctx.lineWidth = boosting ? 5 : 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawArticulatedTail(
    tail: ReadonlyArray<{ x: number; y: number; angle: number; radius: number }>,
    boosting: boolean,
  ): void {
    const ctx = this.ctx;
    const linkSprite = spriteRegistry.get(this.skin === 'industrial' ? 'hd_tail_link' : `hd_tail_${this.skin}_link`);
    const tipSprite = spriteRegistry.get(this.skin === 'industrial' ? 'hd_tail_tip' : `hd_tail_${this.skin}_tip`);

    // Draw from tip -> base so front armored tail vertebrae overlap rear ones cleanly!
    for (let i = tail.length - 1; i >= 0; i -= 1) {
      const node = tail[i];
      if (!this.visible(node)) continue;
      const r = node.radius;
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(node.angle);
      ctx.lineJoin = 'round';

      if (i === tail.length - 1) {
        if (tipSprite) {
          const size = boosting ? 60 : 56;
          ctx.drawImage(tipSprite, -size * 0.56, -size * 0.5, size, size);
        } else {
          // Crisp metallic fallback matching HD kit
          ctx.fillStyle = '#64748b';
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(12, -9);
          ctx.lineTo(-28, 0);
          ctx.lineTo(12, 9);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } else if (linkSprite) {
        const size = i === 0 ? 50 : 40;
        ctx.drawImage(linkSprite, -size * 0.5, -size * 0.5, size, size);
      } else {
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawCoreSegment(seg: SerpentSegment, nowSec: number, pendingRitual?: CoreRitualFx): void {
    const ctx = this.ctx;
    const pal = CORE_PALETTE[seg.color];
    const r = seg.radius;

    // While a ritual is actively sliding in or compressing along the spine, VfxRenderer draws the real source pods!
    if (pendingRitual && !pendingRitual.burstFired) {
      if (pendingRitual.kind === 'insert') {
        // Subtle glowing cyan docking slot clamps waiting to lock the incoming core
        ctx.save();
        ctx.translate(seg.x, seg.y);
        ctx.rotate(seg.angle);
        ctx.strokeStyle = '#5eeeff';
        ctx.lineWidth = 2.6;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.92, side > 0 ? -0.55 : Math.PI - 0.55, side > 0 ? 0.55 : Math.PI + 0.55);
          ctx.stroke();
        }
        ctx.restore();
      }
      return;
    }

    const hpRatio = seg.hp / Math.max(1, seg.maxHp);
    const lowHp = hpRatio < 0.25;
    // Weighted industrial forge spring: compressed (0.74) -> snap expand (1.16) -> settle (0.96 -> 1.0)
    let scaleX = 1;
    let scaleY = 1;
    if (seg.spawnAnim > 0) {
      const u = 1 - Math.max(0, Math.min(1, seg.spawnAnim));
      if (u < 0.22) {
        const k = u / 0.22;
        scaleX = 0.74 + (1.16 - 0.74) * k;
        scaleY = 0.90 + (1.10 - 0.90) * k;
      } else if (u < 0.50) {
        const k = (u - 0.22) / 0.28;
        scaleX = 1.16 + (0.96 - 1.16) * k;
        scaleY = 1.10 + (0.98 - 1.10) * k;
      } else {
        const k = (u - 0.50) / 0.50;
        scaleX = 0.96 + 0.04 * k;
        scaleY = 0.98 + 0.02 * k;
      }
    }

    ctx.save();
    ctx.translate(seg.x, seg.y);
    ctx.scale(scaleX, scaleY);

    // Swept steel shoulders overlap the articulated spine, under the weapon pods.
    ctx.save();
    ctx.rotate(seg.angle);
    ctx.scale(r / 21, r / 21);
    ctx.lineJoin = 'round';
    const chassis = this.skin === 'industrial' ? null : spriteRegistry.get(`hd_chassis_${this.skin}`);
    if (chassis) {
      ctx.drawImage(chassis, -31, -35, 62, 70);
    } else {
      for (const sign of [-1, 1]) {
        ctx.save(); ctx.scale(1, sign);
        ctx.beginPath();
        ctx.moveTo(19, 10); ctx.lineTo(8, 22); ctx.lineTo(-18, 27);
        ctx.lineTo(-9, 19); ctx.lineTo(-24, 18); ctx.lineTo(-14, 9); ctx.closePath();
        ctx.fillStyle = '#536279'; ctx.strokeStyle = '#101a26'; ctx.lineWidth = 2.8;
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#c1d0d9';
        ctx.beginPath(); ctx.moveTo(14, 14); ctx.lineTo(6, 21); ctx.lineTo(-14, 25);
        ctx.lineTo(-4, 19); ctx.closePath(); ctx.fill();
        ctx.fillStyle = pal.main; ctx.fillRect(-7, 18, 12, 3);
        ctx.restore();
      }
    }
    ctx.restore();

    // 1. HD 2x Supersampled Bespoke Per-Serpent Core Chassis Pod
    const podSprite = spriteRegistry.get(getPodSpriteKey(this.skin, seg.color)) ?? spriteRegistry.get(POD_SPRITE_BY_COLOR[seg.color]);
    const podSize = r * (this.skin === 'industrial' ? 2.34 : 2.46);
    ctx.save();
    ctx.rotate(seg.angle);
    if (podSprite) {
      ctx.drawImage(podSprite, -podSize / 2, -podSize / 2, podSize, podSize);
    } else {
      ctx.fillStyle = pal.main;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    const coreTrait = SERPENTS[this.skin][seg.color];
    if ('mutated' in coreTrait && coreTrait.mutated) {
      ctx.save();
      ctx.rotate(seg.angle);
      for (const side of [-1, 1]) {
        const angle = side * Math.PI / 2;
        ctx.beginPath();
        ctx.arc(0, 0, r + 2, angle - 0.36, angle + 0.36);
        ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = pal.light; ctx.lineWidth = 2.4; ctx.stroke();
      }
      ctx.restore();
    }

    // Critical low-HP pulsing red alert rim or white hurt flash
    if (seg.hurtFlash > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (lowHp && Math.sin(nowSec * 18) > 0) {
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.04, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Independently Rotating Bespoke HD Weapon Turret (Offensive roles only; Shield/Green are dedicated support pods!)
    const turretKey = getTurretSpriteKey(this.skin, seg.color);
    if (turretKey) {
      const turretSprite = spriteRegistry.get(turretKey) ?? spriteRegistry.get(TURRET_SPRITE_BY_COLOR[seg.color]!);
      const kick = seg.recoil * 5;
      ctx.save();
      ctx.rotate(seg.turretAngle);
      if (turretSprite) {
        const aspect = turretSprite.width / Math.max(1, turretSprite.height);
        const th = r * (this.skin === 'industrial' ? (seg.color === 'purple' ? 1.56 : 2.15) : 1.98);
        const tw = th * aspect;
        // Anchor turret collar at segment center so barrels extend cleanly forward (+X)!
        const pivot = this.skin === 'industrial' && seg.color === 'purple' ? 0.28 : 0.38;
        const offsetX = -tw * turretPivot(this.skin, seg.color, pivot);
        ctx.drawImage(turretSprite, offsetX - kick, -th / 2, tw, th);
      }
      ctx.restore();
    } else if (seg.color === 'green') {
      // Live orbiting emerald nano-drones / bio-spores above Green Repair Pod
      for (let d = 0; d < 2; d += 1) {
        const a = nowSec * 3.6 + d * Math.PI;
        const dx = Math.cos(a) * (r * 0.78);
        const dy = Math.sin(a) * (r * 0.78);
        ctx.fillStyle = this.skin === 'alien' ? '#a3e635' : this.skin === 'cyber' ? '#2dd4bf' : '#86efac';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(dx, dy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. Stamped Metallic Military-Industrial Tier Crest (★2 / ★3) — zero blown-out white blob!
    if (seg.tier > 1) this.drawTierStars(seg.tier, r);

    // 4. Battle-damage smoke & sparks (<50% HP) + critical red pulse (<25% HP) for rescue urgency!
    if (hpRatio < 0.5) {
      const critical = hpRatio < 0.25;
      const puffCount = critical ? 3 : 2;
      for (let p = 0; p < puffCount; p += 1) {
        const ph = (nowSec * (critical ? 2.4 : 1.6) + p * 0.37 + seg.id * 0.29) % 1;
        const sx = Math.sin(nowSec * 3.5 + seg.id + p * 2.1) * (4 + ph * 8);
        const sy = -6 - ph * (critical ? 26 : 18);
        const sr = (4 + ph * 7) * (critical ? 1.15 : 0.9);
        ctx.fillStyle = `rgba(30, 41, 59, ${(0.58 * (1 - ph)).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
      }
      if (critical) {
        const blink = 0.45 + 0.45 * Math.sin(nowSec * 18 + seg.id);
        ctx.strokeStyle = `rgba(239, 68, 68, ${blink.toFixed(3)})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, r + 4, 0, Math.PI * 2); ctx.stroke();
      } else if (Math.sin(nowSec * 16 + seg.id * 3) > 0.55) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(4, -4); ctx.lineTo(11, -11); ctx.stroke();
      }
    }

    // 5. D5+ Prism Command Tank Focus Mark crosshair reticle
    if (seg.markedTimer && seg.markedTimer > 0) {
      ctx.save();
      ctx.rotate(nowSec * 4.2);
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.arc(0, 0, r + 9, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (let k = 0; k < 4; k += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(r + 5, 0); ctx.lineTo(r + 14, 0); ctx.stroke();
      }
      ctx.restore();
    }

    // 5B. Specialist Heal-Suppression debuff ring (purple fractured hazard halo)
    if (seg.healSuppressTimer && seg.healSuppressTimer > 0) {
      ctx.save();
      ctx.rotate(-nowSec * 2.4);
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(0, 0, r + 5.5, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 5C. Green Repair Overload spark ring (amber jagged discharge on overloaded green module)
    if (seg.color === 'green' && seg.repairOverloadTimer && seg.repairOverloadTimer > 0) {
      ctx.save();
      ctx.rotate(nowSec * 5.2);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.arc(0, 0, r + 9.5, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (seg.color === 'shield' && seg.orbitalOverloadTimer) {
      ctx.save();
      ctx.rotate(nowSec * 2 + seg.id);
      ctx.strokeStyle = '#b5f7ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const k = r + 3 * Math.sin(nowSec * 25 + i);
        ctx.moveTo(k * 0.65, -7); ctx.lineTo(k + 4, -3);
        ctx.lineTo(k - 2, 1); ctx.lineTo(k + 7, 8);
        ctx.rotate(2 * Math.PI / 3);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (seg.shieldSource === 'forge' && seg.shieldTimer > 0 && seg.shieldHp > 0) {
      ctx.save();
      ctx.scale(1 / scaleX, 1 / scaleY);
      const tone = '#ffd474';
      this.personalShield(r + 9, tone, nowSec, seg.shieldHitTimer, seg.shieldHitAngle);
      ctx.restore();
    }

    // 6. Compact HP bar when damaged or shielded
    if (hpRatio < 0.7) {
      const bw = r * 1.55;
      const by = r + 8;
      ctx.fillStyle = INK;
      ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, 7);
      ctx.fillStyle = hpRatio > 0.5 ? '#35cb7e' : hpRatio > 0.25 ? '#ffd039' : '#eb454b';
      ctx.fillRect(-bw / 2, by, bw * Math.max(0, hpRatio), 5);
      if (seg.shieldHp > 0 && seg.shieldTimer > 0) {
        ctx.fillStyle = '#70f6ff';
        ctx.fillRect(-bw / 2, by - 3, bw * Math.min(1, seg.shieldHp / 60), 2.5);
      }
    }

    ctx.restore();
  }

  private personalShield(radius: number, tone: string, time: number, flash = 0, angle = 0) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    // Soft translucent glass highlight arcs (primary volumetric glow comes from GlowBatchRenderer.lightShield!)
    ctx.strokeStyle = tone;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 2; i += 1) {
      const a = time * 0.9 + i * Math.PI;
      ctx.beginPath(); ctx.arc(0, 0, radius - 0.5, a, a + 0.65); ctx.stroke();
    }
    if (flash > 0) {
      ctx.globalAlpha = Math.min(1, flash / 0.28);
      ctx.strokeStyle = '#efffff';
      ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.arc(0, 0, radius, angle - 0.72, angle + 0.72); ctx.stroke();
    }
    ctx.restore();
  }

  private drawTierStars(tier: 1 | 2 | 3, r: number): void {
    const ctx = this.ctx;
    const w = 30;
    const h = 16;
    const x = -w / 2;
    const y = r * 0.58;
    const cut = 3.5;

    ctx.save();
    // Stamped dark-bronze beveled plate
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
    ctx.fillStyle = tier === 3 ? '#5e2308' : '#2a1f16';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner metallic gold trim
    ctx.strokeStyle = tier === 3 ? '#ffe066' : '#facc15';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Embossed gold star + bold numeral
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#fff7c2');
    grad.addColorStop(0.55, '#ffd447');
    grad.addColorStop(1, '#f18c08');
    ctx.fillStyle = grad;
    ctx.font = 'italic 900 11.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`★${tier}`, 0, y + 12.2);
    ctx.restore();
  }

  private drawSerpentHead(engine: GameEngine, themeId: ThemeId, pal: { serpentPrimary: string; serpentDark: string; serpentLight: string; visor: string }, nowSec: number): void {
    const serpent = engine.serpent;
    const ctx = this.ctx;
    const r = serpent.headRadius;
    const jaw = Math.max(0, Math.min(1.1, serpent.headJawOpen));

    // Kinetic head movement: pull back on charge, recoil vibration on breath, snap lunge on bite!
    const lungeX = serpent.headBreathCharge > 0
      ? -7 * (1 - serpent.headBreathCharge / 0.24)
      : serpent.headBreathActive > 0
        ? -3 + Math.sin(nowSec * 58) * 2.4
        : serpent.headBiteTimer > 0
          ? (serpent.headBiteTimer > 0.08 ? 8 : -2)
          : 0;
    const vibY = serpent.headBreathActive > 0 ? Math.cos(nowSec * 64) * 1.8 : 0;

    ctx.save();
    ctx.translate(serpent.headX, serpent.headY);

    if (serpent.overdriveTimer > 0 || engine.ospGrace > 0) {
      ctx.save();
      ctx.rotate(nowSec * 2);
      ctx.strokeStyle = engine.ospGrace > 0 ? '#9cffff' : '#ffd441';
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 7]);
      ctx.beginPath(); ctx.arc(0, 0, r + 14, 0, 2 * Math.PI); ctx.stroke();
      ctx.restore();
    }
    if (serpent.headShieldTimer > 0 && serpent.headShieldHp > 0) {
      this.personalShield(r + 12, '#4bffae', nowSec, serpent.headShieldHitTimer, serpent.headShieldHitAngle);
    }
    if (serpent.headHealSuppressTimer > 0) {
      ctx.save();
      ctx.rotate(-nowSec * 2.6);
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.arc(0, 0, r + 10, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.rotate(serpent.headAngle);
    ctx.translate(lungeX, vibY);

    // 1. Per-Serpent Signature Sustained Head Ultimate (Volcanic Flame / Sustained Orbital Ion-EMP Beam / Bio-Plasma Tendril Lash!)
    if (serpent.headBreathActive > 0) {
      if (themeId === 'cyber') {
        this.drawCyberIonBeam(r * 0.94, nowSec, serpent.headBreathActive);
      } else if (themeId === 'alien') {
        this.drawAlienBioTendrilTorrent(r * 0.92, nowSec, serpent.headBreathActive);
      } else {
        this.drawVolumetricBreath(r * 0.92, nowSec);
      }
    }

    // 2. Twin Rear Exhaust Thrusters + Subtle High-Pressure Steam/Ember Cheek Vents
    const jet = spriteRegistry.get('flame_jet');
    const jetLen = serpent.isBoosting ? 64 + Math.sin(nowSec * 48) * 12 : 28 + Math.sin(nowSec * 28) * 5;
    for (const sy of [-18, 18]) {
      if (jet) {
        ctx.save();
        ctx.translate(-r * 0.88, sy);
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(jet, -12, -jetLen, 24, jetLen);
        ctx.restore();
      }
    }
    if (serpent.headBreathCharge > 0 || serpent.headBreathActive > 0) {
      const ventIntensity = serpent.headBreathActive > 0 ? 1 : 0.65;
      for (const side of [-1, 1]) {
        for (let p = 0; p < 3; p += 1) {
          const ph = (nowSec * 5.2 + p * 0.33 + (side > 0 ? 0.17 : 0)) % 1;
          const vx = -6 - ph * 16;
          const vy = side * (r * 0.78 + ph * 22);
          const vr = (3 + ph * 7) * ventIntensity;
          ctx.fillStyle = ph < 0.35
            ? (themeId === 'cyber' ? `rgba(186,246,255,${0.8 * (1 - ph)})` : `rgba(255,224,130,${0.8 * (1 - ph)})`)
            : `rgba(203,213,225,${0.42 * (1 - ph)})`;
          ctx.beginPath();
          ctx.arc(vx, vy, vr, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Exposed Incandescent Furnace Throat Core (tucked cleanly inside opening jaws)
    if (jaw > 0.22 || serpent.headBreathCharge > 0 || serpent.headBreathActive > 0) {
      const openFactor = Math.max(jaw, serpent.headBreathCharge > 0 ? 0.75 : 0);
      const throatR = 9 + openFactor * 9 + (serpent.headBreathActive > 0 ? Math.sin(nowSec * 54) * 2.5 : 0);
      const throatGrad = ctx.createRadialGradient(r * 0.88, 0, 1, r * 0.88, 0, throatR * 1.25);
      throatGrad.addColorStop(0, '#ffffff');
      throatGrad.addColorStop(0.45, themeId === 'cyber' ? '#67e8f9' : themeId === 'alien' ? '#86efac' : '#fde047');
      throatGrad.addColorStop(0.82, themeId === 'cyber' ? '#9333ea' : themeId === 'alien' ? '#10b981' : '#ea580c');
      throatGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = throatGrad;
      ctx.beginPath();
      ctx.arc(r * 0.88, 0, throatR * 1.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Blended Brushed-Steel Articulated Mandible Jaws (drawn under cranium edges so they fuse naturally!)
    const jawAngle = jaw * 0.54;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(r * 0.34, side * 11);
      ctx.rotate(side * jawAngle);

      if (jaw > 0.28) {
        ctx.strokeStyle = themeId === 'cyber' ? '#38bdf8' : '#fbbf24';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -side * 2);
        ctx.lineTo(r * 0.48, -side * 4);
        ctx.stroke();
      }

      // Metallic shaded mandible blade (matches AI painted brushed-steel finish!)
      const jawGrad = ctx.createLinearGradient(0, -side * 4, r * 0.9, side * 12);
      jawGrad.addColorStop(0, '#475569');
      jawGrad.addColorStop(0.45, '#94a3b8');
      jawGrad.addColorStop(0.75, '#334155');
      jawGrad.addColorStop(1, '#1e293b');
      ctx.fillStyle = jawGrad;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-2, -side * 2);
      ctx.lineTo(r * 0.88, side * 1);
      ctx.lineTo(r * 1.06, -side * 5);
      ctx.lineTo(r * 0.64, side * 11);
      ctx.lineTo(-4, side * 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // War-paint armor panel stripe + rivets
      ctx.fillStyle = pal.serpentDark;
      ctx.fillRect(5, side > 0 ? 3 : -7, r * 0.42, 4);
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(r * 0.26, side * 6.5, 1.8, 0, Math.PI * 2);
      ctx.arc(r * 0.52, side * 6.5, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Serrated metallic fangs
      ctx.fillStyle = '#e2e8f0';
      for (const fx of [0.34, 0.62]) {
        ctx.beginPath();
        ctx.moveTo(r * fx, -side * 0.5);
        ctx.lineTo(r * (fx + 0.11), -side * 6.5);
        ctx.lineTo(r * (fx + 0.2), side * 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. HD Hand-Painted AI Mech Serpent Cranium (natively points UP -Y -> rotate +Math.PI/2!)
    const headSprite = spriteRegistry.get(HEAD_SPRITE_BY_THEME[themeId]);
    const scaleX = serpent.headBreathActive > 0 ? 1.05 : serpent.headBiteTimer > 0 ? 1.09 : 1 + Math.sin(nowSec * 4) * 0.015;
    if (headSprite) {
      ctx.save();
      ctx.rotate(Math.PI / 2);
      ctx.scale(scaleX, scaleX);
      const aspect = headSprite.width / Math.max(1, headSprite.height);
      const drawH = r * 2.52;
      const drawW = drawH * aspect;
      ctx.drawImage(headSprite, -drawW / 2, -drawH * 0.54, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = pal.serpentPrimary;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Non-rotated Head Core HP Bar
    const hpRatio = serpent.headCoreHp / Math.max(1, serpent.headCoreMaxHp);
    if (hpRatio > 0.99) return;
    const bw = 54;
    const by = serpent.headY + r + 14;
    ctx.save();
    ctx.fillStyle = INK;
    ctx.fillRect(serpent.headX - bw / 2 - 1, by - 1, bw + 2, 8);
    ctx.fillStyle = headBarColor(engine);
    ctx.fillRect(serpent.headX - bw / 2, by, bw * Math.max(0, hpRatio), 6);
    ctx.restore();
  }

  /**
   * Volumetric rolling-fireball flamethrower jet:
   * Layer 1: Dark billowing soot & crimson outer curl clouds
   * Layer 2: 24 turbulent expanding fireballs transitioning white -> gold -> orange -> crimson
   * Layer 3: Fast high-velocity ember streaks shooting out along & off the flame plume
   */
  private drawVolumetricBreath(startX: number, nowSec: number): void {
    const ctx = this.ctx;
    const maxLen = 285;
    const colHot = '#fffbe0', colMid = '#facc15', colBody = '#f97316';
    const colEdge = '#b91c1c', colSmoke = '#292128';

    ctx.save();
    ctx.translate(startX, 0);

    // Layer 1: Rolling outer soot/crimson smoke curls at tail end (gives real fluid volume!)
    for (let i = 0; i < 14; i += 1) {
      const t = (nowSec * 3.1 + i / 14) % 1;
      if (t < 0.34) continue;
      const x = t * maxLen + Math.sin(i * 4.1) * 10;
      const spread = (t - 0.25) * 64;
      const y = Math.sin(i * 3.7 + nowSec * 12) * spread;
      const rad = 14 + t * 34;
      ctx.globalAlpha = Math.sin(((t - 0.34) / 0.66) * Math.PI) * 0.44;
      ctx.fillStyle = i % 2 === 0 ? colSmoke : colEdge;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 2: 24 overlapping turbulent expanding fireballs (back-to-front so hot core gleams cleanly!)
    for (let i = 23; i >= 0; i -= 1) {
      const t = (nowSec * 3.9 + i / 24) % 1;
      const easeX = Math.pow(t, 0.88) * (maxLen - 14);
      const wobble = Math.sin(t * 11 + i * 2.3 + nowSec * 16) * (4 + t * 28);
      const y = wobble + Math.cos(i * 5.1) * (t * 18);
      const rad = (7 + Math.sin(t * Math.PI * 0.85) * 34) * (0.84 + 0.32 * Math.sin(i * 6.7));
      const fade = t < 0.12 ? t / 0.12 : Math.pow(1 - (t - 0.12) / 0.88, 1.15);

      // Outer turbulent flame rim
      ctx.globalAlpha = fade * 0.88;
      ctx.fillStyle = t < 0.26 ? colMid : t < 0.6 ? colBody : colEdge;
      ctx.beginPath();
      ctx.arc(easeX, y, rad, 0, Math.PI * 2);
      ctx.fill();

      // Inner bright hot pocket inside each rolling fireball
      if (t < 0.72) {
        ctx.globalAlpha = fade * 0.92;
        ctx.fillStyle = t < 0.28 ? colHot : colMid;
        ctx.beginPath();
        ctx.arc(easeX - rad * 0.16, y * 0.72, rad * (0.64 - t * 0.38), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Layer 3: Tight incandescent plasma jet core right at the mouth
    const coreGrad = ctx.createLinearGradient(0, 0, 115, 0);
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.5, colHot);
    coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.ellipse(42, 0, 56, 11 + Math.sin(nowSec * 48) * 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Layer 4: 16 high-velocity stretched glowing ember sparks flying through & past the plume!
    ctx.lineCap = 'round';
    for (let s = 0; s < 16; s += 1) {
      const t = (nowSec * 5.4 + s * 0.0625) % 1;
      const sx = 12 + t * (maxLen + 36);
      const sy = Math.sin(s * 9.3) * (6 + t * 56) + Math.cos(nowSec * 14 + s) * 6;
      const len = 8 + (1 - t) * 14;
      ctx.globalAlpha = (1 - t) * 0.95;
      ctx.strokeStyle = s % 3 === 0 ? '#ffffff' : colMid;
      ctx.lineWidth = s % 3 === 0 ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - len, sy - Math.sin(s * 9.3) * 3);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * #2 Cyber Serpent Sustained Orbital Ion-EMP Laser Beam (1.35s channel):
   * Deep cyan-violet containment sheath, high-energy white-cyan plasma core,
   * 7 traveling tilted electromagnetic rings, twin crackling lightning helices, and muzzle starburst.
   */
  private drawCyberIonBeam(startX: number, nowSec: number, remaining: number): void {
    const ctx = this.ctx;
    const maxLen = 540;
    const envelope = Math.min(1, remaining / 0.16);
    const pulse = 1 + 0.11 * Math.sin(nowSec * 52);

    ctx.save();
    ctx.translate(startX, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Layer 1: Wide electric cyan-violet atmospheric sheath tapering softly at the far end
    const sheathW = 54 * pulse * envelope;
    const sheathGrad = ctx.createLinearGradient(0, 0, maxLen, 0);
    sheathGrad.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
    sheathGrad.addColorStop(0.55, 'rgba(139, 92, 246, 0.30)');
    sheathGrad.addColorStop(0.92, 'rgba(34, 211, 238, 0.18)');
    sheathGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = sheathGrad;
    ctx.beginPath();
    ctx.moveTo(0, -sheathW * 0.38);
    ctx.lineTo(maxLen, -sheathW * 0.62);
    ctx.lineTo(maxLen, sheathW * 0.62);
    ctx.lineTo(0, sheathW * 0.38);
    ctx.closePath();
    ctx.fill();

    // Layer 2: Main vivid cyan-blue laser body
    const bodyW = 24 * pulse * envelope;
    const bodyGrad = ctx.createLinearGradient(0, -bodyW * 0.5, 0, bodyW * 0.5);
    bodyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
    bodyGrad.addColorStop(0.28, '#22d3ee');
    bodyGrad.addColorStop(0.5, '#e0faff');
    bodyGrad.addColorStop(0.72, '#22d3ee');
    bodyGrad.addColorStop(1, 'rgba(168, 85, 247, 0.25)');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(0, -bodyW * 0.5, maxLen, bodyW, bodyW * 0.4);
    ctx.fill();

    // Layer 3: Blinding incandescent white core rail
    const coreH = (8.5 + Math.sin(nowSec * 68) * 1.8) * envelope;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(0, -coreH * 0.5, maxLen * 0.98, coreH, coreH * 0.5);
    ctx.fill();

    // Layer 4: Twin crackling electromagnetic lightning helices spiraling down the beam!
    const segs = 22;
    for (const [phaseOff, col, lw] of [[0, '#67e8f9', 2.8], [Math.PI, '#e879f9', 2.2]] as const) {
      ctx.beginPath();
      for (let i = 0; i <= segs; i += 1) {
        const u = i / segs;
        const x = u * maxLen;
        const amp = (12 + u * 16) * envelope;
        const jitter = Math.sin(nowSec * 44 + i * 3.7 + phaseOff) * 3.5;
        const y = Math.sin(u * 18 - nowSec * 28 + phaseOff) * amp + jitter;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.88 * envelope;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    // Layer 5: 7 Traveling electromagnetic containment rings surging outward from the jaws!
    for (let r = 0; r < 7; r += 1) {
      const t = (nowSec * 2.4 + r / 7) % 1;
      const rx = 18 + t * (maxLen - 34);
      const radY = (16 + t * 24) * envelope;
      const radX = radY * 0.34;
      const fade = Math.sin(t * Math.PI);
      ctx.globalAlpha = fade * 0.85 * envelope;
      ctx.strokeStyle = r % 2 === 0 ? '#a5f3fc' : '#d8b4fe';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(rx, 0, radX, radY, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Layer 6: High-velocity quantum photon streaks & Emitter Starburst at (0, 0)
    for (let s = 0; s < 14; s += 1) {
      const t = (nowSec * 4.8 + s / 14) % 1;
      const sx = 14 + t * (maxLen + 18);
      const sy = Math.sin(s * 7.1 + nowSec * 12) * (10 + t * 22);
      ctx.globalAlpha = (1 - t) * 0.9 * envelope;
      ctx.strokeStyle = s % 3 === 0 ? '#ffffff' : '#67e8f9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - 24, sy);
      ctx.stroke();
    }

    // Starburst lens flare at jaws
    const sr = 30 * pulse * envelope;
    ctx.globalAlpha = 0.95 * envelope;
    const muzzle = ctx.createRadialGradient(4, 0, 2, 4, 0, sr * 1.4);
    muzzle.addColorStop(0, '#ffffff');
    muzzle.addColorStop(0.36, '#67e8f9');
    muzzle.addColorStop(0.75, 'rgba(168, 85, 247, 0.45)');
    muzzle.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = muzzle;
    ctx.beginPath();
    ctx.arc(4, 0, sr * 1.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(4 - sr * 0.5, 0); ctx.lineTo(4, -sr * 0.95);
    ctx.lineTo(4 + sr * 1.25, 0); ctx.lineTo(4, sr * 0.95);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /**
   * #3 Alien Leviathan Bio-Plasma Tendril Lash & Corrosive Needle Torrent (1.15s channel):
   * ZERO soap bubbles! 5 thick writhing organic emerald-violet bio-tendril whips lashing forward
   * with bioluminescent veins, dark-void plasma surge, and 18 razor-sharp caustic venom needles.
   */
  private drawAlienBioTendrilTorrent(startX: number, nowSec: number, remaining: number): void {
    const ctx = this.ctx;
    const maxLen = 308;
    const envelope = Math.min(1, remaining / 0.16);

    ctx.save();
    ctx.translate(startX, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Layer 1: Dark abyssal violet-emerald corrosive mist plume (subtle depth backdrop, no crisp round bubbles!)
    const mistGrad = ctx.createRadialGradient(85, 0, 12, 130, 0, maxLen * 0.62);
    mistGrad.addColorStop(0, `rgba(134, 239, 172, ${(0.34 * envelope).toFixed(3)})`);
    mistGrad.addColorStop(0.45, `rgba(16, 185, 129, ${(0.22 * envelope).toFixed(3)})`);
    mistGrad.addColorStop(0.78, `rgba(126, 34, 206, ${(0.18 * envelope).toFixed(3)})`);
    mistGrad.addColorStop(1, 'rgba(88, 28, 135, 0)');
    ctx.fillStyle = mistGrad;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.quadraticCurveTo(maxLen * 0.52, -112, maxLen * 1.02, -84);
    ctx.lineTo(maxLen * 1.02, 84);
    ctx.quadraticCurveTo(maxLen * 0.52, 112, 0, 16);
    ctx.closePath();
    ctx.fill();

    // Layer 2: 5 Writhing Organic Bio-Plasma Tendril Whips lashing forward!
    const tendrilConfigs = [
      { fanY: -0.34, lenScale: 0.90, freq: 7.4, speed: 15.5, phase: 0.4, width: 10.5 },
      { fanY: -0.17, lenScale: 0.98, freq: 8.6, speed: 17.2, phase: 1.9, width: 12.0 },
      { fanY: 0.0,   lenScale: 1.05, freq: 9.2, speed: 18.8, phase: 3.1, width: 13.8 },
      { fanY: 0.17,  lenScale: 0.98, freq: 8.4, speed: 16.8, phase: 4.5, width: 12.0 },
      { fanY: 0.34,  lenScale: 0.90, freq: 7.6, speed: 15.0, phase: 5.7, width: 10.5 },
    ];
    const samples = 16;

    for (let tIdx = 0; tIdx < tendrilConfigs.length; tIdx += 1) {
      const cfg = tendrilConfigs[tIdx];
      const len = maxLen * cfg.lenScale * (0.88 + 0.12 * Math.sin(nowSec * 14 + cfg.phase));
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= samples; i += 1) {
        const u = i / samples;
        const x = u * len;
        const whipAmp = (6 + u * u * 38) * envelope;
        const wave = Math.sin(u * cfg.freq - nowSec * cfg.speed + cfg.phase) * whipAmp;
        const y = x * cfg.fanY + wave;
        pts.push({ x, y });
      }

      // Outer dark violet-chitin membrane outline
      ctx.globalAlpha = 0.88 * envelope;
      ctx.strokeStyle = '#3b0764';
      ctx.lineWidth = cfg.width * 1.45 * envelope;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      // Mid vibrant emerald-toxic tendril flesh
      ctx.strokeStyle = tIdx % 2 === 0 ? '#10b981' : '#22c55e';
      ctx.lineWidth = cfg.width * 0.92 * envelope;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      // Inner bioluminescent lime-white spine vein
      ctx.strokeStyle = '#d9f99d';
      ctx.lineWidth = Math.max(2, cfg.width * 0.34 * envelope);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();

      // Razor-sharp glowing venom barb at tendril tip!
      const tip = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      const tipAng = Math.atan2(tip.y - prev.y, tip.x - prev.x);
      ctx.save();
      ctx.translate(tip.x, tip.y);
      ctx.rotate(tipAng);
      ctx.fillStyle = '#ecfccb';
      ctx.strokeStyle = '#4c1d95';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(15 * envelope, 0);
      ctx.lineTo(-4, -5.5 * envelope);
      ctx.lineTo(-1, 0);
      ctx.lineTo(-4, 5.5 * envelope);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Layer 3: 18 High-velocity razor-sharp corrosive bio-needles streaking through the lash cone!
    for (let s = 0; s < 18; s += 1) {
      const t = (nowSec * 4.6 + s / 18) % 1;
      const spreadAng = (((s * 43) % 100) / 100 - 0.5) * 0.96;
      const dist = 16 + t * (maxLen + 24);
      const nx = Math.cos(spreadAng) * dist;
      const ny = Math.sin(spreadAng) * dist + Math.sin(nowSec * 16 + s) * 6;
      const nLen = (14 + (s % 4) * 5) * (1 - t * 0.35);
      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(spreadAng);
      ctx.globalAlpha = (1 - t) * 0.95 * envelope;
      ctx.fillStyle = s % 3 === 0 ? '#e9d5ff' : s % 2 === 0 ? '#a3e635' : '#34d399';
      ctx.beginPath();
      ctx.moveTo(nLen * 0.65, 0);
      ctx.lineTo(-nLen * 0.55, -2.4);
      ctx.lineTo(-nLen * 0.35, 0);
      ctx.lineTo(-nLen * 0.55, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Layer 4: Bioluminescent emerald-violet jaw discharge core
    const jawCore = ctx.createRadialGradient(6, 0, 2, 6, 0, 28 * envelope);
    jawCore.addColorStop(0, '#f7fee7');
    jawCore.addColorStop(0.45, '#4ade80');
    jawCore.addColorStop(0.82, 'rgba(147, 51, 234, 0.55)');
    jawCore.addColorStop(1, 'rgba(88, 28, 135, 0)');
    ctx.globalAlpha = 0.92 * envelope;
    ctx.fillStyle = jawCore;
    ctx.beginPath();
    ctx.arc(6, 0, 28 * envelope, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
