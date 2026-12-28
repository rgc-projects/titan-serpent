import type { FrameVisuals } from './VisualBudget';
import type { GameEngine } from '../core/GameEngine';
import type { ActiveShieldDome, AirdropCore, CoreColor, ThemeId } from '../core/types';
import { makeSurface, type SurfaceFactory } from './offscreen';

const COLORS = {
  white: '#ffffff', blue: '#188aff', purple: '#d24dff',
  orange: '#ff8a1c', green: '#18fd77', red: '#ff2844',
  gold: '#ffd03a', cyan: '#2ae8ff',
};
type Tint = keyof typeof COLORS;
const tint = (color: CoreColor): Tint => color === 'yellow' ? 'gold' : color === 'shield' ? 'cyan' : color;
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

function bakeDomeSphere(innerHex: string, midHex: string, rimHex: string, hotHex: string, factory?: SurfaceFactory): HTMLCanvasElement | null {
  const ctx = makeSurface(128, factory);
  if (!ctx) return null;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, innerHex + '06');
  g.addColorStop(0.62, innerHex + '14');
  g.addColorStop(0.84, midHex + '52');
  g.addColorStop(0.92, rimHex + 'b4');
  g.addColorStop(0.955, hotHex + 'ec');
  g.addColorStop(0.985, rimHex + '66');
  g.addColorStop(1.0, rimHex + '00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return ctx.canvas;
}

export class GlowBatchRenderer {
  private brightness = 1;
  private readonly stamps = new Map<Tint, HTMLCanvasElement | null>();
  private readonly shockFilms = new Map<Tint, HTMLCanvasElement | null>();
  private readonly domeSpheres = new Map<ThemeId, HTMLCanvasElement | null>();

  constructor(private readonly ctx: CanvasRenderingContext2D, factory?: SurfaceFactory) {
    for (const key of Object.keys(COLORS) as Tint[]) this.stamps.set(key, bake(COLORS[key], factory));
    // Classic luminous Fresnel glass-plasma dome spheres tailored per serpent skin (1:1 rim at 0.955!)
    this.domeSpheres.set('industrial', bakeDomeSphere('#003fff', '#006aff', '#1ba4ff', '#7af4ff', factory));
    this.domeSpheres.set('cyber', bakeDomeSphere('#0678ff', '#00b4ff', '#22efff', '#ccfaff', factory));
    this.domeSpheres.set('alien', bakeDomeSphere('#007a6e', '#00b89c', '#20e8c8', '#a6ffec', factory));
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

  private drawDome(d: ActiveShieldDome, time: number, density: number, dense: boolean, skin: ThemeId, resonant: boolean, overlapFillScale = 1) {
    const ctx = this.ctx;
    const { x, y, radius: r, tier } = d;
    const warning = d.hp < d.maxHp * 0.30;
    const sphere = this.domeSpheres.get(skin) ?? this.domeSpheres.get('industrial');
    const calm = density * (tier === 1 ? 0.74 : tier === 2 ? 0.86 : 0.94);
    const size = r / 0.955;

    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    // 1. Primary luminous Fresnel glass-plasma bubble (exact 1:1 physical interception radius r!)
    const breathe = 0.86 + 0.06 * Math.sin(time * 4.8 + d.segmentId);
    ctx.globalAlpha = Math.min(0.96, breathe * calm * overlapFillScale);
    if (sphere) {
      ctx.drawImage(sphere, -size, -size, size * 2, size * 2);
    } else {
      ctx.fillStyle = 'rgba(0,110,255,.08)';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#36afff'; ctx.lineWidth = 3; ctx.stroke();
    }

    // 2. Glossy 3D spherical glass specular highlight on upper-left rim
    ctx.strokeStyle = 'rgba(215, 250, 255, 0.48)';
    ctx.lineWidth = Math.max(2.4, r * 0.040);
    ctx.globalAlpha = Math.min(0.92, 0.64 * calm);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.89, -Math.PI * 0.82, -Math.PI * 0.44);
    ctx.stroke();

    // 3. Low-HP overload plasma flicker (<30% HP) OR ★3 / Multi-Dome Resonance golden-cyan harmonic corona!
    if (warning) {
      const warnFilm = this.shockFilms.get('orange');
      const pulse = 0.52 + 0.42 * Math.sin(time * 15);
      if (warnFilm) {
        ctx.globalAlpha = pulse * 0.85;
        const wSize = r / 0.96;
        ctx.drawImage(warnFilm, -wSize, -wSize, wSize * 2, wSize * 2);
      }
      ctx.strokeStyle = '#ffd06b';
      ctx.lineWidth = 2.0;
      ctx.globalAlpha = pulse * 0.78;
      for (let i = 0; i < 3; i += 1) {
        const a = time * 1.4 + i * (TAU / 3);
        ctx.beginPath();
        ctx.arc(0, 0, r - 1.5, a, a + 0.34);
        ctx.stroke();
      }
    } else if (resonant) {
      // Soft luminous golden-cyan overshield harmonic aura (never a harsh flat wireframe ring!)
      const goldFilm = this.shockFilms.get('gold');
      if (goldFilm) {
        ctx.globalAlpha = (0.34 + 0.08 * Math.sin(time * 6.5)) * calm;
        const gSize = (r - 2) / 0.96;
        ctx.drawImage(goldFilm, -gSize, -gSize, gSize * 2, gSize * 2);
      }
      for (let i = 0; i < 2; i += 1) {
        const a = -time * 0.72 + i * Math.PI;
        this.stamp('gold', Math.cos(a) * r, Math.sin(a) * r, 18, 0.46 * calm);
        this.stamp('white', Math.cos(a) * r, Math.sin(a) * r, 7, 0.50 * calm);
      }
    }

    // 4. Airy biome-signature luminous energy details (restored from original beloved plasma aesthetic!)
    if (!dense) {
      if (skin === 'cyber') {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.42 * calm;
        ctx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const a = time * 0.32 + (i * TAU) / 6;
          const px = Math.cos(a) * (r - 2);
          const py = Math.sin(a) * (r - 2);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.globalAlpha = 0.72 * calm;
        ctx.lineWidth = 2.2;
        const scanA = time * 1.35 + d.segmentId;
        ctx.beginPath(); ctx.arc(0, 0, r - 1, scanA, scanA + 0.75); ctx.stroke();
      } else if (skin === 'alien') {
        ctx.strokeStyle = '#67ffe0';
        ctx.lineWidth = 1.9;
        ctx.globalAlpha = 0.52 * calm;
        ctx.beginPath();
        const pts = 24;
        for (let i = 0; i <= pts; i += 1) {
          const a = (i / pts) * TAU;
          const wobble = Math.sin(a * 6 + time * 4.2 + d.segmentId) * 2.2;
          const px = Math.cos(a) * (r - 2 + wobble);
          const py = Math.sin(a) * (r - 2 + wobble);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
        for (let i = 0; i < 3; i += 1) {
          const a = time * 0.55 + (i * TAU) / 3;
          this.stamp('green', Math.cos(a) * r, Math.sin(a) * r, 16, 0.36 * calm);
        }
      } else {
        ctx.strokeStyle = '#8bf5ff';
        ctx.lineWidth = tier >= 2 ? 2.4 : 1.8;
        ctx.globalAlpha = 0.58 * calm;
        const arcs = tier >= 2 ? 3 : 2;
        for (let i = 0; i < arcs; i += 1) {
          const a = time * 0.48 + (i * TAU) / arcs + d.segmentId * 0.7;
          ctx.beginPath(); ctx.arc(0, 0, r - 1.5, a, a + 0.52); ctx.stroke();
          this.stamp('blue', Math.cos(a) * r, Math.sin(a) * r, 22, 0.42 * calm);
        }
      }
      this.stamp(skin === 'alien' ? 'green' : 'blue', 0, 0, 24, 0.22 * calm);
    }

    // 5. Directional bullet interception plasma flare right on the outer perimeter!
    if (d.hitTimer > 0) {
      const a = d.hitAngle;
      const t = Math.min(1, d.hitTimer / 0.28);
      this.stamp('cyan', Math.cos(a) * r, Math.sin(a) * r, 38, t * 0.92);
      this.stamp('white', Math.cos(a) * r, Math.sin(a) * r, 16, t * 0.96);
      ctx.globalAlpha = t * 0.92;
      ctx.lineWidth = 2.6 + t * 3.8;
      ctx.strokeStyle = '#e0ffff';
      ctx.beginPath(); ctx.arc(0, 0, r, a - 0.52 * t, a + 0.52 * t); ctx.stroke();
    }
    ctx.restore();
  }

  private lightShield(x: number, y: number, r: number, tone: 'green' | 'purple' | 'gold', time: number) {
    const ctx = this.ctx;
    const film = this.shockFilms.get(tone);
    if (!film) return;
    ctx.globalAlpha = 0.58 + 0.08 * Math.sin(time * 5);
    const size = r / 0.96;
    ctx.drawImage(film, x - size, y - size, size * 2, size * 2);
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
    const theme = engine.displaySerpent;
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
    const dragDim = engine.drag?.active ? 0.62 : 1;
    const domes = sp.getActiveShieldDomes();
    const domeCount = domes.length;
    const domeDense = domeCount > 8;
    const domeUltraDense = domeCount > 16;
    const domeIntensity = domeUltraDense ? 0.65 : domeDense ? 0.82 : 1.0;
    for (const d of domes) {
      const pad = d.radius + 10;
      if (d.x < left - pad || d.x > right + pad || d.y < top - pad || d.y > bottom + pad) continue;
      let overlaps = 0;
      for (const other of domes) {
        if (other === d) continue;
        if ((d.x - other.x) ** 2 + (d.y - other.y) ** 2 <= (d.radius + other.radius) ** 2) overlaps += 1;
      }
      const resonant = d.tier === 3 || overlaps > 0;
      // Keep interior sphere crisp without blowing out white when >=3 domes coil on top of each other
      const overlapFillScale = overlaps >= 2 ? 0.75 : 1.0;
      this.drawDome(d, time, domeIntensity * dragDim, domeDense, theme, resonant, overlapFillScale);
    }
    if (sp.headShieldTimer > 0 && sp.headShieldHp > 0) this.lightShield(sp.headX, sp.headY, sp.headRadius + 12, 'green', time);
    for (const s of sp.segments) {
      if (s.x < left - 90 || s.x > right + 90 || s.y < top - 90 || s.y > bottom + 90) continue;
      if (s.shieldSource === 'forge' && s.shieldHp > 0 && s.shieldTimer > 0) {
        this.lightShield(s.x, s.y, s.radius + 9, 'gold', time);
      }
      if (s.orbitalOverloadTimer) this.stamp('cyan', s.x, s.y, 32, 0.3 + 0.15 * Math.sin(time * 19));
      if (!ultraDense) {
        if (s.color === 'purple') {
          this.stamp('purple', s.x, s.y, 48 + 6 * Math.sin(time * 7), dense ? 0.40 : 0.65);
          this.stamp('white', s.x, s.y, 13, dense ? 0.42 : 0.68);
        }
        if (s.color === 'green') this.stamp('green', s.x, s.y, 30, dense ? 0.35 : 0.55);
      }
      if (s.recoil > 0.65) this.muzzle(s.x, s.y, s.turretAngle, s.radius * 1.32 - s.recoil * 5, s.color === 'purple' ? 'purple' : s.color === 'blue' ? 'cyan' : 'orange');
    }
    for (const b of visuals.beams) {
      const length = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      const a = b.ttl / Math.max(0.01, b.maxTtl);
      const beamTone: Tint = b.arc ? 'blue' : b.color === 'blue' ? 'cyan' : tint(b.color);
      ctx.save(); ctx.translate(b.x1, b.y1); ctx.rotate(Math.atan2(b.y2 - b.y1, b.x2 - b.x1));
      if (length > 1) {
        this.stamp(beamTone, length / 2, 0, length * 0.62, (b.color === 'purple' || b.color === 'blue') ? a * 0.78 : a * 0.45, b.width * 3.6);
        this.stamp(beamTone, 0, 0, b.width * 2.8, a * 0.85);
        this.stamp(beamTone, length, 0, b.width * 3.2, a * 0.92);
        this.stamp('white', length, 0, b.width * 1.4, a * 0.9);
      }
      if (!b.arc && (b.color === 'purple' || b.color === 'blue')) {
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
        const tone = f.effect === 'overload' ? 'cyan' : f.effect === 'acid' ? 'green' : 'orange';
        if (tone !== 'orange') {
          this.stamp(tone, f.x, f.y, f.radius * 1.3, a * 0.45);
          this.stamp('white', f.x, f.y, f.radius * 0.46, a * a * 0.65);
          continue;
        }
        this.stamp('red', f.x, f.y, f.radius * 1.64, a * 0.78);
        this.stamp(tone, f.x, f.y, f.radius * 1.25, a);
        this.stamp('white', f.x, f.y, f.radius * a * 1.23, a * a * 2);
        this.stamp('white', f.x, f.y, f.radius * 1.63, a ** 4, f.radius * 0.22);
      } else if (f.kind === 'heal') {
        const tone: Tint = engine.activeSerpent === 'cyber' ? 'cyan' : 'green';
        this.stamp(tone, f.x, f.y, f.radius * (0.86 + (1 - a) * 0.16), a * 0.30);
        this.stamp('white', f.x, f.y, f.radius * 0.30, a * a * 0.24);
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
