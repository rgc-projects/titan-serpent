import type { FrameVisuals } from './VisualBudget';
import type { GameEngine } from '../core/GameEngine';
import type { AirdropCore, CoreColor, ThemeId } from '../core/types';
import { makeSurface, type SurfaceFactory } from './offscreen';

const COLORS = {
  white: '#ffffff', blue: '#188aff', purple: '#d24dff',
  orange: '#ff8a1c', green: '#18fd77', red: '#ff2844',
  gold: '#ffd03a', cyan: '#2ae8ff',
};
type Tint = keyof typeof COLORS;
const tint = (color: CoreColor): Tint => color === 'yellow' ? 'gold' : color;
const TAU = Math.PI * 2;

function bakeShockFilm(outerHex: string, rimHex: string, hotHex: string, factory?: SurfaceFactory): HTMLCanvasElement | null {
  const ctx = makeSurface(128, factory);
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, outerHex + '00');
  g.addColorStop(0.68, outerHex + '00');
  g.addColorStop(0.82, outerHex + '1c');
  g.addColorStop(0.90, rimHex + '6e');
  g.addColorStop(0.95, rimHex + 'd8');
  g.addColorStop(0.97, hotHex + 'f0');
  g.addColorStop(0.99, outerHex + '55');
  g.addColorStop(1.0, outerHex + '00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return ctx.canvas;
}

export function thrusterAngle(drop: AirdropCore, time: number): number {
  return Math.sin(time * 2 + drop.id) * 0.28;
}

function bake(color: string, factory?: SurfaceFactory, glass = false): HTMLCanvasElement | null {
  const ctx = makeSurface(128, factory);
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (glass) {
    g.addColorStop(0, '#003fff05');
    g.addColorStop(0.69, '#003fff14');
    g.addColorStop(0.88, '#006aff52');
    g.addColorStop(0.94, '#008bffad');
    g.addColorStop(0.96, '#5eeeffd9');
    g.addColorStop(1, '#008cff00');
  } else {
    g.addColorStop(0, color);
    g.addColorStop(0.2, color + 'dc');
    g.addColorStop(0.54, color + '56');
    g.addColorStop(1, color + '00');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return ctx.canvas;
}

export class GlowBatchRenderer {
  private brightness = 1;
  private readonly stamps = new Map<Tint, HTMLCanvasElement | null>();
  private readonly shockFilms = new Map<Tint, HTMLCanvasElement | null>();
  private readonly sphere: HTMLCanvasElement | null;

  constructor(private readonly ctx: CanvasRenderingContext2D, factory?: SurfaceFactory) {
    for (const key of Object.keys(COLORS) as Tint[]) this.stamps.set(key, bake(COLORS[key], factory));
    this.sphere = bake(COLORS.blue, factory, true);
    this.shockFilms.set('gold', bakeShockFilm('#ff8a00', '#ffd439', '#fff4b0', factory));
    this.shockFilms.set('orange', bakeShockFilm('#f5410e', '#ff9024', '#ffe6ad', factory));
    this.shockFilms.set('green', bakeShockFilm('#00b968', '#38ff97', '#d6ffeb', factory));
    this.shockFilms.set('purple', bakeShockFilm('#8526ff', '#dc63ff', '#f7dfff', factory));
    this.shockFilms.set('cyan', bakeShockFilm('#087dff', '#31e9ff', '#d8fcff', factory));
  }

  private stamp(color: Tint, x: number, y: number, rx: number, alpha: number, ry = rx) {
    if (alpha <= 0 || rx <= 0 || ry <= 0) return;
    const ctx = this.ctx, image = this.stamps.get(color);
    ctx.globalAlpha = Math.min(1, alpha) * this.brightness;
    if (image) ctx.drawImage(image, x - rx, y - ry, rx * 2, ry * 2);
    else {
      ctx.globalAlpha *= 0.48;
      ctx.fillStyle = COLORS[color];
      ctx.beginPath(); ctx.ellipse(x, y, rx * 0.55, ry * 0.55, 0, 0, TAU); ctx.fill();
    }
  }

  private shield(x: number, y: number, r: number, time: number, densityScale = 1, lite = false, skin: ThemeId = 'industrial') {
    const ctx = this.ctx;
    // Keep resting shield transparency airy so stacked shields never wash out the serpent body!
    const calm = densityScale * 0.72;
    ctx.globalAlpha = (0.76 + 0.08 * Math.sin(time * 5)) * calm;
    const size = r / 0.96;
    if (this.sphere) ctx.drawImage(this.sphere, x - size, y - size, size * 2, size * 2);
    else {
      ctx.fillStyle = 'rgba(0,110,255,.07)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#36afff'; ctx.lineWidth = 3.2; ctx.stroke();
    }
    if (lite) return;

    if (skin === 'cyber') {
      // Cyber Phase Shield: crisp hexagonal holographic lattice + rotating cyan scan arc!
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.56 * calm;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = time * 0.32 + (i * TAU) / 6;
        const px = x + Math.cos(a) * (r - 2);
        const py = y + Math.sin(a) * (r - 2);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.78 * calm;
      const scanA = time * 1.35;
      ctx.beginPath(); ctx.arc(x, y, r - 1, scanA, scanA + 0.75); ctx.stroke();
    } else if (skin === 'alien') {
      // Alien Spore Shield: undulating bio-cellular membrane with outer chitin thorn pips!
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 2.1;
      ctx.globalAlpha = 0.62 * calm;
      ctx.beginPath();
      const pts = 18;
      for (let i = 0; i <= pts; i += 1) {
        const a = (i / pts) * TAU;
        const wobble = Math.sin(a * 6 + time * 4.2) * 2.6;
        const px = x + Math.cos(a) * (r - 2 + wobble);
        const py = y + Math.sin(a) * (r - 2 + wobble);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#a3e635';
      ctx.globalAlpha = 0.72 * calm;
      for (let i = 0; i < 6; i += 1) {
        const a = time * 0.25 + (i * TAU) / 6;
        const bx = x + Math.cos(a) * (r - 1);
        const by = y + Math.sin(a) * (r - 1);
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(a) * 6.5, by + Math.sin(a) * 6.5);
        ctx.lineTo(bx - Math.sin(a) * 2.5, by + Math.cos(a) * 2.5);
        ctx.lineTo(bx + Math.sin(a) * 2.5, by - Math.cos(a) * 2.5);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // Industrial Reactive Armor Shield: segmented heavy barrier arcs + bright anchor nodes
      ctx.strokeStyle = '#8bf5ff';
      ctx.lineWidth = 2.4; ctx.globalAlpha = 0.62 * calm;
      for (let i = 0; i < 3; i++) {
        const a = time * 0.48 + i * TAU / 3;
        ctx.beginPath(); ctx.arc(x, y, r - 2, a, a + 0.48); ctx.stroke();
        this.stamp('blue', x + Math.cos(a) * r, y + Math.sin(a) * r, 22, 0.44 * calm);
      }
    }
    this.stamp('blue', x, y, 22, 0.28 * calm);
  }

  /** Renders a lighter, thinner energy barrier for Blue-mixed cores (Green neighbor shield / Purple self-shield). */
  private lightShield(x: number, y: number, r: number, tone: 'green' | 'purple', time: number) {
    const ctx = this.ctx;
    const film = this.shockFilms.get(tone);
    const pulse = 0.62 + 0.12 * Math.sin(time * 6.5);
    const rimColor = tone === 'green' ? '#6ee7b7' : '#d8b4fe';
    const cyanTint = '#7dd3fc';

    ctx.globalAlpha = pulse * 0.72;
    if (film) {
      const sz = r / 0.94;
      ctx.drawImage(film, x - sz, y - sz, sz * 2, sz * 2);
    } else {
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
    }

    // Subtle crisp blue-inherited segmented barrier rim (distinctly thinner than pure Blue mega dome)
    ctx.strokeStyle = cyanTint;
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = pulse * 0.78;
    const arcs = tone === 'green' ? 3 : 4;
    const span = tone === 'green' ? 0.62 : 0.46;
    const rot = time * (tone === 'green' ? 0.75 : -1.1);
    for (let i = 0; i < arcs; i += 1) {
      const a = rot + (i * TAU) / arcs;
      ctx.beginPath();
      ctx.arc(x, y, r - 1.5, a, a + span);
      ctx.stroke();
    }

    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = pulse * 0.55;
    ctx.beginPath();
    ctx.arc(x, y, r - 4, 0, TAU);
    ctx.stroke();
  }

  private muzzle(x: number, y: number, angle: number, length: number, color: Tint) {
    const ctx = this.ctx;
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.translate(length, 0);
    this.stamp(color, 0, 0, 37, 0.96, 25);
    this.stamp('white', 1, 0, 21, 0.98, 10);
    ctx.fillStyle = '#fff7ca';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i === 0 ? 27 : i % 2 ? 4 : 12;
      ctx.lineTo(Math.cos(i * TAU / 16) * r, Math.sin(i * TAU / 16) * r);
    }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }

  render(engine: GameEngine, time: number, visuals: FrameVisuals): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.brightness = visuals.dense ? 0.46 : engine.phase === 'title' ? 0.7 : 1;
    // Head opening-jaw furnace glow & staggered volumetric flame bloom (never washes out the head face!)
    const sp = engine.serpent;
    const theme = engine.activeSerpent;
    const breathTint: Tint = theme === 'cyber' ? 'blue' : theme === 'alien' ? 'green' : 'orange';
    if (sp.headBreathCharge > 0 || sp.headBreathActive > 0) {
      const mx = sp.headX + Math.cos(sp.headAngle) * (sp.headRadius * 1.18);
      const my = sp.headY + Math.sin(sp.headAngle) * (sp.headRadius * 1.18);
      const intensity = sp.headBreathActive > 0 ? 1 : 0.72;
      this.stamp(breathTint, mx, my, sp.headBreathActive > 0 ? 38 : 34, 0.54 * intensity);
      this.stamp('white', mx, my, sp.headBreathActive > 0 ? 16 : 14, 0.52 * intensity);
      if (sp.headBreathActive > 0) {
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(sp.headAngle);
        if (theme === 'cyber') {
          // Long electric cyan-violet sustained orbital ion laser glow
          this.stamp('blue', 110, 0, 120, 0.46, 36);
          this.stamp('blue', 260, 0, 160, 0.44, 34);
          this.stamp('purple', 410, 0, 140, 0.40, 38);
          this.stamp('white', 190, 0, 180, 0.32, 16);
        } else if (theme === 'alien') {
          // Toxic bio-emerald + void-violet tendril lash glow
          this.stamp('green', 86, 0, 82, 0.46, 48);
          this.stamp('green', 185, 0, 108, 0.44, 64);
          this.stamp('purple', 255, 0, 96, 0.36, 72);
        } else {
          this.stamp(breathTint, 68, 0, 74, 0.44, 42);
          this.stamp(breathTint, 152, 0, 96, 0.42, 62);
          this.stamp('red', 218, 0, 88, 0.34, 68);
        }
        ctx.restore();
      }
    } else if (sp.headBiteTimer > 0.08) {
      const mx = sp.headX + Math.cos(sp.headAngle) * (sp.headRadius * 1.15);
      const my = sp.headY + Math.sin(sp.headAngle) * (sp.headRadius * 1.15);
      this.stamp('orange', mx, my, 42, 0.8);
      this.stamp('white', mx, my, 20, 0.9);
    }

    // Crisp metallic thruster glint at the tail tip ONLY during high-speed Boost
    if (sp.isBoosting) {
      const tailTip = sp.getTailNodes()[2];
      if (tailTip) {
        const tx = tailTip.x - Math.cos(tailTip.angle) * 24;
        const ty = tailTip.y - Math.sin(tailTip.angle) * 24;
        this.stamp(breathTint, tx, ty, 28, 0.55);
        this.stamp('white', tx, ty, 11, 0.62);
      }
    }

    const { left, right, top, bottom } = engine.visibleWorldRect;
    const totalSegs = engine.serpent.segments.length;
    const dense = engine.phase === 'playing' && totalSegs >= 24;
    const ultraDense = engine.phase === 'playing' && totalSegs >= 60;
    const dragDim = engine.drag?.active ? 0.58 : 1;
    const shieldDensity = (ultraDense ? 0.44 : dense ? 0.62 : 1) * dragDim;
    let drawnBlueShields = 0;
    let drawnLightShields = 0;
    for (const s of engine.serpent.segments) {
      if (s.x < left - 90 || s.x > right + 90 || s.y < top - 90 || s.y > bottom + 90) continue;
      const hasShield = s.shieldHp > 0 && s.shieldTimer > 0;
      if (s.color === 'blue' && (engine.phase === 'title' || hasShield)) {
        if (!ultraDense || drawnBlueShields < 8) {
          const sr = engine.phase === 'title'
            ? 61
            : ultraDense
              ? 48 + s.tier * 8
              : dense
                ? 62 + s.tier * 12
                : 92 + s.tier * 20;
          this.shield(s.x, s.y, sr, time, shieldDensity, dense, theme);
          drawnBlueShields += 1;
        }
      } else if (s.color === 'green' && (engine.phase === 'title' || hasShield)) {
        if (!ultraDense || drawnLightShields < 10) {
          this.lightShield(s.x, s.y, (ultraDense ? 38 : dense ? 44 : 52) + s.tier * 6, 'green', time);
          drawnLightShields += 1;
        }
      } else if (s.color === 'purple' && (engine.phase === 'title' || hasShield)) {
        if (!ultraDense || drawnLightShields < 10) {
          this.lightShield(s.x, s.y, s.radius + (dense ? 7 : 11), 'purple', time);
          drawnLightShields += 1;
        }
      }
      if (!ultraDense) {
        if (s.color === 'purple') {
          this.stamp('purple', s.x, s.y, 48 + 6 * Math.sin(time * 7), dense ? 0.40 : 0.65);
          this.stamp('white', s.x, s.y, 13, dense ? 0.42 : 0.68);
        }
        if (s.color === 'green') this.stamp('green', s.x, s.y, 30, dense ? 0.35 : 0.55);
      }
      if (s.recoil > 0.65) this.muzzle(s.x, s.y, s.turretAngle, s.radius * 1.32 - s.recoil * 5, s.color === 'purple' ? 'purple' : 'orange');
    }
    for (const b of visuals.beams) {
      const length = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      const a = b.ttl / Math.max(0.01, b.maxTtl);
      const beamTone: Tint = b.color === 'blue' ? 'cyan' : tint(b.color);
      ctx.save(); ctx.translate(b.x1, b.y1); ctx.rotate(Math.atan2(b.y2 - b.y1, b.x2 - b.x1));
      if (length > 1) {
        this.stamp(beamTone, length / 2, 0, length * 0.62, (b.color === 'purple' || b.color === 'blue') ? a * 0.78 : a * 0.45, b.width * 3.6);
        this.stamp(beamTone, 0, 0, b.width * 2.8, a * 0.85);
        this.stamp(beamTone, length, 0, b.width * 3.2, a * 0.92);
        this.stamp('white', length, 0, b.width * 1.4, a * 0.9);
      }
      if (b.color === 'purple' || b.color === 'blue') {
        for (let x = (1 - a) * 76; x < length; x += 76) {
          this.stamp(beamTone, x, 0, 34, a * 0.92, 22);
          this.stamp('white', x, 0, 14, a * 0.9, 7);
        }
      }
      ctx.restore();
    }
    // Full VFX-parity additive bloom for Boss & enemy DangerZones (laser_sweep, mech_slam, airstrike)!
    for (const z of engine.combat.dangerZones) {
      const p = Math.min(1, z.charge / Math.max(0.05, z.maxCharge));
      if (z.kind === 'laser_sweep') {
        ctx.save();
        ctx.translate(z.x, z.y);
        ctx.rotate(z.angle);
        if (!z.fired) {
          this.stamp(p > 0.72 ? 'gold' : 'cyan', 0, 0, 26 + p * 34, 0.42 + p * 0.48);
          this.stamp('white', 0, 0, 10 + p * 14, 0.5 + p * 0.45);
        } else {
          const fade = Math.min(1, z.activeTimer / 0.22);
          // Broad shaft bloom + intense nozzle flare + racing plasma nodes + terminal explosion bloom
          this.stamp('cyan', z.length * 0.48, 0, z.length * 0.56, fade * 0.56, z.radius * 3.4);
          this.stamp('red', z.length * 0.48, 0, z.length * 0.52, fade * 0.28, z.radius * 4.4);
          this.stamp('cyan', 0, 0, z.radius * 3.4, fade * 0.92);
          this.stamp('white', 0, 0, z.radius * 1.5, fade * 0.96);
          const travel = (time * 640) % 96;
          for (let x = 28 + travel; x < z.length - 18; x += 96) {
            this.stamp('cyan', x, 0, z.radius * 2.1, fade * 0.72, z.radius * 1.4);
            this.stamp('white', x, 0, z.radius * 0.9, fade * 0.76, z.radius * 0.55);
          }
          this.stamp('cyan', z.length, 0, z.radius * 2.8, fade * 0.88);
          this.stamp('orange', z.length, 0, z.radius * 2.0, fade * 0.72);
          this.stamp('white', z.length, 0, z.radius * 1.0, fade * 0.9);
        }
        ctx.restore();
      } else if (z.kind === 'mech_slam' && z.fired) {
        const fade = Math.max(0, Math.min(1, z.activeTimer / 0.34));
        const rad = z.radius * (0.45 + (1 - fade) * 0.88);
        const film = this.shockFilms.get('orange');
        if (film) {
          ctx.globalAlpha = fade * 0.92;
          ctx.drawImage(film, z.x - rad, z.y - rad, rad * 2, rad * 2);
        }
        this.stamp('orange', z.x, z.y, z.radius * 1.15, fade * 0.72);
        this.stamp('white', z.x, z.y, z.radius * 0.52, fade * 0.82);
      } else if (z.kind === 'airstrike' && z.fired) {
        const fade = Math.max(0, Math.min(1, z.activeTimer / 0.28));
        this.stamp('orange', z.x, z.y, z.radius * 1.2, fade * 0.78);
        this.stamp('white', z.x, z.y, z.radius * 0.55, fade * 0.85);
      }
    }
    for (const d of engine.airdrops) {
      if (engine.drag?.source === 'airdrop' && engine.drag.sourceIndexOrId === d.id) continue;
      ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(thrusterAngle(d, time));
      const color = tint(d.color);
      this.stamp(color, 0, 0, 54, 0.34 + 0.08 * Math.sin(time * 6 + d.id));
      for (const x of [-14, 14]) {
        this.stamp(color, x, 31, 15, 0.72, 26);
        this.stamp('white', x, 30, 5, 0.78, 13);
      }
      ctx.restore();
    }
    for (const e of engine.combat.enemies) {
      if (e.recoil > 0.65) this.muzzle(e.x, e.y, e.angle, e.kind === 'chopper' ? 54 : e.kind === 'boss' ? 88 : 29, 'orange');
      if (e.hitFlash > 0) this.stamp('white', e.x, e.y, e.radius * 1.3, e.hitFlash * 2.2);
    }
    for (const b of engine.combat.buildings) {
      if (b.hitFlash > 0 && !b.destroyed) this.stamp('white', b.x, b.y, b.w * 0.7, b.hitFlash * 2.4);
      else if (!b.destroyed && b.hp < b.maxHp * 0.65) {
        this.stamp('orange', b.x + Math.sin(time * 7 + b.id) * 6, b.y - 14, 34, 0.32 + 0.1 * Math.sin(time * 13 + b.id));
      }
    }
    for (const p of visuals.projectiles) {
      // Suppress blinding additive glow ONLY on dense 3+ parallel enemy volleys; keep full luminous glow on player & 1-2 enemy shots!
      if (!p.fromPlayer && p.denseVolley) continue;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
      if (!p.fromPlayer) {
        this.stamp(tint(p.color), -10, 0, p.kind === 'enemy_missile' ? 28 : 24, 0.72, p.radius * 1.45);
        this.stamp('white', -4, 0, 14, 0.56, 3.5);
      } else {
        this.stamp(tint(p.color), -14, 0, 36, 0.84, p.radius * 1.55);
        this.stamp('white', -6, 0, 20, 0.76, 4);
      }
      ctx.restore();
    }
    for (const item of engine.combat.loot) {
      this.stamp(item.kind === 'coin' ? 'gold' : 'green', item.x, item.y - item.z, 20, 0.48);
    }
    for (const f of engine.combat.vfx) {
      const a = f.ttl / f.maxTtl;
      if (f.kind === 'explosion') {
        this.stamp('red', f.x, f.y, f.radius * 1.64, a * 0.78);
        this.stamp('orange', f.x, f.y, f.radius * 1.25, a);
        this.stamp('white', f.x, f.y, f.radius * a * 1.23, a * a * 2);
        this.stamp('white', f.x, f.y, f.radius * 1.63, a ** 4, f.radius * 0.22);
      } else if (f.kind === 'floating_text' && f.text?.startsWith('+')) {
        this.stamp('orange', f.x, f.y - (1 - a) * 60, 72, a * 0.42, 26);
      }
    }
    // Center-transparent thin-film shockwave rings & restrained warm forge afterglow (ZERO white blob!)
    for (const r of engine.combat.rituals) {
      if (r.elapsed < r.delay || r.kind === 'insert') continue;
      const localT = r.elapsed - r.delay;
      const isUpgrade = r.kind === 'upgrade';
      const c: Tint = isUpgrade ? 'gold' : tint(r.resultColor);
      if (localT < r.convergeDuration) {
        const p = localT / Math.max(0.01, r.convergeDuration);
        this.stamp(c, r.x, r.y, 28 + p * 22, 0.16 + p * 0.24);
      } else {
        const age = localT - r.convergeDuration;
        const filmQ = Math.min(1, age / 0.26);
        if (filmQ < 1) {
          const maxR = isUpgrade ? (r.resultTier === 3 ? 128 : 104) : 84;
          const rad = 22 + (maxR - 22) * (1 - Math.pow(1 - filmQ, 3));
          const film = this.shockFilms.get(c) ?? this.shockFilms.get('gold');
          const alpha = 0.86 * Math.pow(1 - filmQ, 1.3);
          ctx.save();
          ctx.translate(r.x, r.y);
          ctx.rotate(r.spineAngle + Math.PI / 2);
          const stretch = 1 + (1 - filmQ) * 0.12;
          ctx.scale(stretch, 1 / Math.sqrt(stretch));
          ctx.globalAlpha = alpha;
          if (film) ctx.drawImage(film, -rad, -rad, rad * 2, rad * 2);
          ctx.restore();
        }
        // Restrained warm afterglow behind evolved pod (preserves crisp HD pod silhouette!)
        const afterglow = 0.36 * Math.exp(-6.5 * age);
        if (afterglow > 0.02) {
          this.stamp(c, r.x, r.y, 44 + r.resultTier * 8, afterglow);
        }
      }
    }
    // Restrained holographic glow on active magnetic docking slot
    if (engine.drag?.active) {
      const tgt = engine.drag.preview ?? engine.drag.guide;
      if (tgt) {
        const locked = engine.drag.preview !== null;
        const c: Tint = tgt.kind === 'insert' ? 'cyan' : tgt.kind === 'upgrade' || tgt.kind === 'chain' ? 'gold' : tint(tgt.resultColor);
        this.stamp(c, tgt.worldX, tgt.worldY, locked ? 34 : 24, locked ? 0.30 : 0.16);
      }
    }
    ctx.restore();
  }
}
