import { PARTICLE_LIMIT, type FrameVisuals } from './VisualBudget';
import { BASE_UNITS, BIOME_FACTIONS } from '../core/data/factions';
import type { GameEngine } from '../core/GameEngine';
import type { CoreColor } from '../core/types';
import { CORE_PALETTE, turretPivot, POD_SPRITE_BY_COLOR as POD_SPRITE, TURRET_SPRITE_BY_COLOR as TURRET_SPRITE, getPodSpriteKey, getTurretSpriteKey } from './SerpentRenderer';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';
import type { ThemeId } from '../core/types';

const WRECK_KIND = new Map<string, keyof typeof BASE_UNITS>(
  (Object.keys(BASE_UNITS) as Array<keyof typeof BASE_UNITS>).map((kind) => [BASE_UNITS[kind], kind]),
);

const EXP_FRAMES: readonly SpriteKey[] = ['exp_1', 'exp_2', 'exp_3', 'exp_4', 'exp_5'];
const SMOKE_FRAMES: readonly SpriteKey[] = ['smoke_1', 'smoke_2', 'smoke_3', 'smoke_4', 'smoke_5'];
const PUFF_FRAMES: readonly SpriteKey[] = ['puff_0', 'puff_2', 'puff_4'];
export class VfxRenderer {
  private particles = Infinity;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Shared commercial beam renderer with per-serpent faction styling (Industrial siege / Cyber refracted rails / Alien void-eye tendrils)! */
  renderBeams(beams: FrameVisuals['beams'], skin: ThemeId = 'industrial'): void {
    const ctx = this.ctx;
    for (const beam of beams) {
      const a = Math.max(0, Math.min(1, beam.ttl / Math.max(0.01, beam.maxTtl)));
      const pal = CORE_PALETTE[beam.color];
      const dx = beam.x2 - beam.x1;
      const dy = beam.y2 - beam.y1;
      const len = Math.hypot(dx, dy);
      if (len < 2) continue;
      const ang = Math.atan2(dy, dx);
      const nx = -dy / len;
      const ny = dx / len;
      const isPurple = beam.color === 'purple';
      const outerCol = isPurple ? (skin === 'alien' ? '#a855f7' : skin === 'cyber' ? '#c084fc' : '#da30fa') : beam.color === 'blue' ? '#22d3ee' : pal.main;
      const w = beam.width * (0.85 + a * 0.45);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = a;

      if (beam.arc) {
        const steps = Math.max(4, Math.min(16, Math.ceil(len / 22)));
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const jitter = Math.sin(beam.id * 17 + i * 9.1 + Math.floor(a * 4)) * Math.min(10, len / 9);
          ctx.lineTo(beam.x1 + dx * t + nx * jitter, beam.y1 + dy * t + ny * jitter);
        }
        ctx.lineTo(beam.x2, beam.y2);
        ctx.strokeStyle = '#1267fb'; ctx.lineWidth = w * 1.55; ctx.stroke();
        ctx.strokeStyle = '#6deaff'; ctx.lineWidth = w * 0.9; ctx.stroke();
        ctx.strokeStyle = '#f2ffff'; ctx.lineWidth = w * 0.4; ctx.stroke();
        ctx.restore();
        continue;
      }

      // 1. Wide translucent outer energy sheath
      ctx.strokeStyle = outerCol;
      ctx.lineWidth = w * (isPurple && skin === 'cyber' ? 1.45 : 1.95);
      ctx.globalAlpha = a * 0.34;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // 2. Main colored plasma beam body
      ctx.globalAlpha = a * 0.92;
      ctx.strokeStyle = outerCol;
      ctx.lineWidth = w * (isPurple && skin === 'cyber' ? 0.82 : 1.05);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // 3. Faction-specific beam signature layer
      if (isPurple && skin === 'cyber') {
        // Cyber Quantum Refractor: crisp parallel cyan-violet holographic refraction rails!
        ctx.save();
        ctx.setLineDash([12, 8]);
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = Math.max(1.4, w * 0.24);
        ctx.globalAlpha = a * 0.82;
        for (const side of [-1, 1]) {
          const off = side * (w * 0.92 + 3.5);
          ctx.beginPath();
          ctx.moveTo(beam.x1 + nx * off, beam.y1 + ny * off);
          ctx.lineTo(beam.x2 + nx * off, beam.y2 + ny * off);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      } else if (isPurple && skin === 'alien') {
        // Alien Void-Eye Beam: twin sinuous dark-violet & neon-lime organic bio-filaments coiling the core!
        const steps = Math.max(8, Math.min(18, Math.floor(len / 24)));
        for (const [phase, col, lw] of [[0, '#c084fc', 2.4], [Math.PI, '#4ade80', 1.8]] as const) {
          ctx.beginPath();
          ctx.moveTo(beam.x1, beam.y1);
          for (let s = 1; s < steps; s += 1) {
            const t = s / steps;
            const env = Math.sin(t * Math.PI);
            const wave = Math.sin(t * 14 + phase + beam.id * 3) * (w * 1.15 + 5) * env;
            ctx.lineTo(beam.x1 + dx * t + nx * wave, beam.y1 + dy * t + ny * wave);
          }
          ctx.lineTo(beam.x2, beam.y2);
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          ctx.globalAlpha = a * 0.88;
          ctx.stroke();
        }
      } else {
        // Industrial Siege Beam / EMP Arc: crackling helical plasma line + muzzle shock ring
        const steps = Math.max(5, Math.min(14, Math.floor(len / 32)));
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        for (let s = 1; s < steps; s += 1) {
          const t = s / steps;
          const env = Math.sin(t * Math.PI);
          const amp = (beam.color === 'blue' ? 10 : 7) * env;
          const jitter = Math.sin(beam.id * 11 + s * 15 + a * 18) * amp;
          ctx.lineTo(beam.x1 + dx * t + nx * jitter, beam.y1 + dy * t + ny * jitter);
        }
        ctx.lineTo(beam.x2, beam.y2);
        ctx.strokeStyle = pal.light;
        ctx.lineWidth = Math.max(1.8, w * 0.38);
        ctx.stroke();
      }

      // 4. Hot white inner beam core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, w * 0.46);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      if (beam.emp) {
        ctx.save();
        ctx.translate(beam.x1, beam.y1); ctx.rotate(ang);
        ctx.strokeStyle = '#cbffff'; ctx.lineWidth = 2.6;
        for (let i = 0; i < 5; i++) {
          const x = (i + 1 - a) * len / 5;
          const r = 16 + (1 - a) * 30;
          ctx.beginPath(); ctx.ellipse(x, 0, r * 0.35, r, 0, 0, 2 * Math.PI); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(x, r); ctx.lineTo(x + 14, r + 6);
          ctx.moveTo(x, -r); ctx.lineTo(x - 14, -r - 6); ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Emitter nozzle flare + Impact plasma starburst & sparks at (x2, y2)!
      for (const [px, py, scale] of [[beam.x1, beam.y1, 0.72], [beam.x2, beam.y2, 1.0]] as const) {
        const sr = (w * 1.65 + 5) * scale;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang + a * 4);
        ctx.fillStyle = outerCol;
        ctx.globalAlpha = a * 0.65;
        ctx.beginPath();
        for (let k = 0; k < 8; k += 1) {
          const rad = k % 2 === 0 ? sr * 1.35 : sr * 0.35;
          const ka = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(ka) * rad, Math.sin(ka) * rad);
          else ctx.lineTo(Math.cos(ka) * rad, Math.sin(ka) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(0, 0, sr * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  renderLabels(engine: GameEngine): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const fx of engine.combat.vfx) {
      if (fx.kind !== 'floating_text' || !fx.text) continue;
      const life = fx.ttl / fx.maxTtl;
      const energy = fx.text.startsWith('+');
      const y = fx.y - (1 - life) * (energy ? 60 : 36);
      ctx.globalAlpha = Math.min(1, life * 2.2);
      ctx.font = energy ? 'italic 900 25px Arial, system-ui' : '900 18px system-ui, sans-serif';
      ctx.strokeStyle = '#17253a';
      ctx.lineWidth = 5;
      ctx.strokeText(fx.text, fx.x, y);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, fx.x, y);
    }
    ctx.restore();
  }

  /** Renders authentic HD sprite-part & jagged armor-fracture wreckage (actual dismantled models, never crude rectangles!) */
  renderWreckage(engine: GameEngine, left: number, right: number, top: number, bottom: number): void {
    const ctx = this.ctx;
    const smokeSp = spriteRegistry.get('smoke_2');
    const faction = BIOME_FACTIONS[engine.combat.layout.id];
    const art = faction.enemySprites;
    const sub = faction.subSprites;
    const resolveBiomeWreck = (key?: string): (CanvasImageSource & { width: number; height: number }) | null => {
      if (!key) return null;
      const kind = WRECK_KIND.get(key);
      if (kind) return spriteRegistry.get(art[kind]) ?? spriteRegistry.get(key as SpriteKey);
      if (key === 'hd_enemy_tank_turret') return spriteRegistry.get(sub.tankTurret ?? art.tank) ?? spriteRegistry.get(key);
      if (key === 'hd_enemy_turret_gun') return spriteRegistry.get(sub.turretGun ?? art.turret) ?? spriteRegistry.get(key);
      if (key === 'hd_enemy_frigate_turret') return spriteRegistry.get(sub.frigateTurret ?? art.sky_frigate) ?? spriteRegistry.get(key);
      if (key === 'hd_enemy_heavy_mech_foot') return spriteRegistry.get(sub.mechFoot ?? art.heavy_mech) ?? spriteRegistry.get(key);
      if (key === 'hd_enemy_humvee_turret') return sub.humveeTurret ? spriteRegistry.get(sub.humveeTurret) : spriteRegistry.get(art.humvee);
      return spriteRegistry.get(key as SpriteKey);
    };
    for (const w of engine.combat.wreckage) {
      const cullPad = Math.max(80, (w.drawW ?? w.size) + 32);
      if (w.x + cullPad < left || w.x - cullPad > right || w.y + cullPad < top || w.y - cullPad > bottom) continue;
      const life = Math.max(0, Math.min(1, w.ttl / Math.max(0.05, w.maxTtl)));
      const fade = life < 0.26 ? life / 0.26 : 1;
      const dw = w.drawW ?? w.size;
      const dh = w.drawH ?? w.size;
      const sp = resolveBiomeWreck(w.spriteKey);

      ctx.save();
      ctx.globalAlpha = fade;

      // Grounded shadow accurately proportioned to the real dismantled part & offset by parabolic height z!
      ctx.fillStyle = `rgba(10, 17, 30, ${(0.26 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        w.x + 6 + w.z * 0.18,
        w.y + 8 + w.z * 0.24,
        Math.max(8, dw * 0.34),
        Math.max(6, dh * 0.24),
        w.angle * 0.45,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      // Hot curling dark smoke trail behind tumbling medium/Boss/turret wreckage
      if (w.smokeTrail && smokeSp && (w.z > 3 || life > 0.45)) {
        const sm = Math.max(24, Math.min(72, Math.max(dw, dh) * 0.85));
        ctx.globalAlpha = fade * 0.42;
        ctx.drawImage(smokeSp, w.x - w.vx * 0.04 - sm / 2, w.y - w.z - w.vy * 0.04 - sm / 2, sm, sm);
        ctx.globalAlpha = fade;
      }

      ctx.translate(w.x, w.y - w.z);
      ctx.rotate(w.angle);

      if (sp) {
        const sx = w.crop ? w.crop.u * sp.width : 0;
        const sy = w.crop ? w.crop.v * sp.height : 0;
        const sw = w.crop ? Math.max(1, w.crop.uw * sp.width) : sp.width;
        const sh = w.crop ? Math.max(1, w.crop.vh * sp.height) : sp.height;

        if (w.fractureVariant && w.fractureVariant > 0) {
          // Jagged torn-metal clip cuts straight through the painted sprite while keeping transparent margins 100% crystal-clear!
          this.traceFracturePolygon(dw, dh, w.fractureVariant);
          ctx.save();
          ctx.clip();
          ctx.drawImage(sp, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        } else {
          // Intact articulated HD component (Kaiju Gatling arm, Plasma Claw, Head, Missile Pod, Mech Foot, Tank Turret!)
          ctx.drawImage(sp, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
        }

        // Subtle cooling molten ember spark right at the sheared metallic break core (zero opaque box over transparent alpha!)
        const heat = (w.burnGlow ?? 0.72) * Math.max(0, (life - 0.30) / 0.70);
        if (heat > 0.06) {
          const er = Math.max(4, Math.min(18, Math.min(dw, dh) * 0.22));
          const eg = ctx.createRadialGradient(0, 0, 1, 0, 0, er);
          eg.addColorStop(0, `rgba(255, 240, 180, ${(heat * 0.78).toFixed(3)})`);
          eg.addColorStop(0.5, `rgba(255, 128, 32, ${(heat * 0.45).toFixed(3)})`);
          eg.addColorStop(1, 'rgba(255, 128, 32, 0)');
          ctx.fillStyle = eg;
          ctx.beginPath();
          ctx.arc(0, 0, er, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // Fallback only if sprite image is not loaded yet
      const s = w.size;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#121b2d';
      ctx.lineWidth = w.scale === 'boss' ? 2.6 : 1.9;
      ctx.fillStyle = w.color;
      ctx.fillRect(-s * 0.42, -s * 0.32, s * 0.84, s * 0.64);
      ctx.strokeRect(-s * 0.42, -s * 0.32, s * 0.84, s * 0.64);
      ctx.restore();
    }
  }

  private traceFracturePolygon(w: number, h: number, variant: number): void {
    const ctx = this.ctx;
    const hw = w * 0.5;
    const hh = h * 0.5;
    // 4 deterministic jagged torn-steel contours (each covers ~82-92% of the crop so real painted detail shines through!)
    const pts: ReadonlyArray<readonly [number, number]> = variant === 1
      ? [[-0.92, -0.78], [-0.12, -1.0], [0.84, -0.82], [1.0, 0.08], [0.76, 0.92], [-0.18, 0.86], [-0.96, 0.58], [-0.82, -0.12]]
      : variant === 2
        ? [[-0.86, -0.94], [0.22, -0.82], [0.96, -0.54], [0.84, 0.34], [0.46, 0.98], [-0.56, 0.92], [-1.0, 0.14], [-0.74, -0.44]]
        : variant === 3
          ? [[-0.96, -0.62], [-0.28, -0.98], [0.68, -0.90], [0.94, -0.12], [0.88, 0.78], [0.06, 0.96], [-0.78, 0.74], [-0.90, 0.04]]
          : [[-0.78, -0.92], [0.14, -0.96], [0.92, -0.64], [0.96, 0.26], [0.58, 0.94], [-0.34, 0.90], [-0.96, 0.42], [-0.92, -0.28]];
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = pts[i][0] * hw;
      const py = pts[i][1] * hh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /** Renders Boss & Elite battlefield spoils (spinning golden bounty coins & glowing emerald repair orbs!) */
  renderLoot(engine: GameEngine, nowSec: number): void {
    const ctx = this.ctx;
    for (const item of engine.combat.loot) {
      ctx.save();
      // Ground shadow
      ctx.fillStyle = 'rgba(12, 19, 34, 0.34)';
      ctx.beginPath();
      ctx.ellipse(item.x + 3, item.y + 8, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(item.x, item.y - item.z);
      if (item.kind === 'coin') {
        const spin = Math.max(0.32, Math.abs(Math.cos(nowSec * 9 + item.id)));
        ctx.scale(spin, 1);
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#713f12';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(-2, -2, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const pulse = 1 + Math.sin(nowSec * 12 + item.id) * 0.12;
        ctx.scale(pulse, pulse);
        ctx.fillStyle = '#22c55e';
        ctx.strokeStyle = '#121b2d';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-5, -1.8, 10, 3.6);
        ctx.fillRect(-1.8, -5, 3.6, 10);
      }
      ctx.restore();
    }
  }

  renderBursts(engine: GameEngine, left: number, right: number, top: number, bottom: number, dense: boolean): void {
    // Reserve one slot per burst. Smoke motes, bubbles and sparks share the rest.
    this.particles = dense ? Math.max(0, PARTICLE_LIMIT - engine.combat.vfx.length) : Infinity;
    const ctx = this.ctx;
    for (const fx of engine.combat.vfx) {
      if (fx.kind === 'floating_text') continue;
      if (fx.x < left - 180 || fx.x > right + 180 || fx.y < top - 180 || fx.y > bottom + 180) continue;
      const p = 1 - fx.ttl / Math.max(0.01, fx.maxTtl);
      ctx.save();

      if (fx.effect === 'overload') {
        ctx.translate(fx.x, fx.y);
        const r = fx.radius * (0.42 + 0.65 * Math.sqrt(p));
        ctx.globalAlpha = 1 - p;
        ctx.lineJoin = 'round';
        for (let k = 0; k < 9 && this.particles > 0; k++, this.particles--) {
          ctx.rotate(2 * Math.PI / 9);
          ctx.beginPath(); ctx.moveTo(0, 0);
          for (let i = 1; i <= 6; i++) ctx.lineTo(i * r / 6, 14 * Math.sin(i * 8 + k + p * 46));
          ctx.strokeStyle = '#0085ff'; ctx.lineWidth = 6; ctx.stroke();
          ctx.strokeStyle = '#bfffff'; ctx.lineWidth = 2.5; ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      if (fx.effect === 'acid') {
        // Sharp corrosive bio-tendril splatter & violet-emerald fractures (ZERO cartoonish soap bubbles!)
        const r = fx.radius * (0.42 + 0.58 * Math.sqrt(p));
        const fade = Math.max(0, 1 - p);
        const mist = ctx.createRadialGradient(fx.x, fx.y, 0, fx.x, fx.y, r);
        mist.addColorStop(0, 'rgba(163, 230, 53, 0.55)');
        mist.addColorStop(0.55, 'rgba(16, 185, 129, 0.35)');
        mist.addColorStop(0.85, 'rgba(139, 92, 246, 0.22)');
        mist.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = mist;
        ctx.globalAlpha = fade;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2); ctx.fill();

        ctx.lineCap = 'round';
        for (let i = 0; i < 10 && this.particles > 0; i += 1, this.particles -= 1) {
          const ang = (i / 10) * Math.PI * 2 + p * 0.8 + (fx.id % 5) * 0.4;
          const len = r * (0.65 + 0.35 * Math.sin(i * 3.1));
          const midX = fx.x + Math.cos(ang + 0.22) * len * 0.55;
          const midY = fx.y + Math.sin(ang + 0.22) * len * 0.55;
          const endX = fx.x + Math.cos(ang) * len;
          const endY = fx.y + Math.sin(ang) * len;
          ctx.strokeStyle = i % 2 === 0 ? '#a3e635' : '#a855f7';
          ctx.lineWidth = (4.5 - p * 3.2) * (i % 2 === 0 ? 1 : 0.8);
          ctx.beginPath();
          ctx.moveTo(fx.x, fx.y);
          ctx.quadraticCurveTo(midX, midY, endX, endY);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }
      if (fx.effect === 'shield_hit') {
        // Directional Protoss/Halo energy deflection ripple + crisp cyan micro-sparks at outer shield surface!
        const fade = Math.max(0, 1 - p);
        const r = fx.radius * (0.35 + p * 0.95);
        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.2 * fade + 1;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r * 0.65, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.4 * fade + 0.8;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineCap = 'round';
        for (let k = 0; k < 5 && this.particles > 0; k += 1, this.particles -= 1) {
          const a = fx.id * 1.9 + (k / 5) * Math.PI * 2;
          const d0 = r * 0.55;
          const d1 = r * 1.25;
          ctx.strokeStyle = k % 2 === 0 ? '#e0faff' : '#38e8ff';
          ctx.lineWidth = 2.0 * fade + 0.6;
          ctx.beginPath();
          ctx.moveTo(fx.x + Math.cos(a) * d0, fx.y + Math.sin(a) * d0);
          ctx.lineTo(fx.x + Math.cos(a) * d1, fx.y + Math.sin(a) * d1);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      if (fx.effect === 'shield_shatter') {
        // Shattering hexagonal energy barrier fragments flying outward on shield depletion!
        const fade = Math.max(0, 1 - p);
        const r = fx.radius * (1 + p * 0.48);
        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 3.5 * fade + 1;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.stroke();

        const pieces = fx.radius >= 72 ? 16 : 6;
        for (let k = 0; k < pieces && this.particles > 0; k++, this.particles--) {
          const a = fx.id * 0.7 + (k / pieces) * Math.PI * 2;
          const distance = r * (1 - p * (k % 3) * 0.19);
          const sz = (fx.radius >= 72 ? 10 : 6) * (1 - p * 0.62);
          ctx.save();
          ctx.translate(fx.x + Math.cos(a) * distance, fx.y + Math.sin(a) * distance);
          ctx.rotate(a + p * 5);
          ctx.fillStyle = k % 2 === 0 ? '#e0faff' : '#38e8ff';
          ctx.beginPath();
          for (let j = 0; j < 6; j++) ctx.lineTo(sz * Math.cos(j * Math.PI / 3), sz * Math.sin(j * Math.PI / 3));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        continue;
      }

      if (fx.kind === 'shockwave' || fx.kind === 'shield' || fx.kind === 'heal') {
        const skin = engine.activeSerpent;
        const rad = fx.radius * (0.28 + p * 0.92);
        const fade = Math.max(0, 1 - p);
        ctx.globalAlpha = fade;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.kind === 'shockwave' ? 6 * fade + 2 : 3.4;

        if (fx.kind === 'shield' && skin === 'cyber') {
          // Cyber Phase Shield: crisp hexagonal holographic pulse
          ctx.beginPath();
          for (let k = 0; k < 6; k += 1) {
            const a = (k * Math.PI) / 3 + p * 0.45;
            const px = fx.x + Math.cos(a) * rad;
            const py = fx.y + Math.sin(a) * rad;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        } else if ((fx.kind === 'shield' || fx.kind === 'shockwave') && skin === 'alien') {
          // Alien Spore Shield / Thorn Retaliation Wave: cellular ring with radiating chitin thorns!
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, rad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = fx.kind === 'shockwave' ? '#a3e635' : '#67e8f9';
          const thorns = fx.kind === 'shockwave' ? 10 : 6;
          for (let k = 0; k < thorns && this.particles > 0; k += 1, this.particles -= 1) {
            const a = (k / thorns) * Math.PI * 2 + p * 0.6;
            const tx = fx.x + Math.cos(a) * rad;
            const ty = fx.y + Math.sin(a) * rad;
            ctx.beginPath();
            ctx.moveTo(tx + Math.cos(a) * 11 * fade, ty + Math.sin(a) * 11 * fade);
            ctx.lineTo(tx - Math.sin(a) * 3.5, ty + Math.cos(a) * 3.5);
            ctx.lineTo(tx + Math.sin(a) * 3.5, ty - Math.cos(a) * 3.5);
            ctx.closePath();
            ctx.fill();
          }
        } else if (fx.kind === 'heal' && skin === 'cyber') {
          // Cyber Nano-Grid Reassembly: translucent cyan-mint converging brackets + rising micro-sparks + luminous vector cross
          const cr = fx.radius * (0.98 - p * 0.44);
          const rot = p * 0.55;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#5eead4';
          ctx.lineWidth = 1.8;
          ctx.globalAlpha = fade * 0.82;
          for (let k = 0; k < 4; k += 1) {
            const a = rot + (k * Math.PI) / 2 + Math.PI / 4;
            ctx.beginPath();
            ctx.arc(fx.x, fx.y, cr, a - 0.30, a + 0.30);
            ctx.stroke();
          }
          ctx.fillStyle = '#ccfbf1';
          ctx.globalAlpha = fade * 0.9;
          for (let k = 0; k < 3 && this.particles > 0; k += 1, this.particles -= 1) {
            const sx = fx.x + (k - 1) * fx.radius * 0.34;
            const sy = fx.y + 5 - p * (16 + k * 5);
            ctx.fillRect(sx - 1.2, sy - 1.2, 2.4, 2.4);
          }
          this.drawVectorHealCross(ctx, fx.x, fx.y - 6 - p * 20, 5.2, '#2dd4bf', '#f0fdfa', fade);
          ctx.restore();
        } else if (fx.kind === 'heal' && skin === 'alien') {
          // Alien Symbiont Regeneration: delicate cellular shimmer + inward bio-spores + luminous vector cross
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineCap = 'round';
          const ar = fx.radius * (0.94 - p * 0.38);
          ctx.strokeStyle = '#86efac';
          ctx.lineWidth = 1.5;
          ctx.globalAlpha = fade * 0.52;
          for (let k = 0; k < 2; k += 1) {
            const a = p * 1.4 + k * Math.PI;
            ctx.beginPath();
            ctx.arc(fx.x, fx.y, ar, a, a + 1.15);
            ctx.stroke();
          }
          for (let k = 0; k < 5 && this.particles > 0; k += 1, this.particles -= 1) {
            const a = (k / 5) * Math.PI * 2 + p * 2.5;
            const dist = fx.radius * (0.92 - p * 0.68);
            const mx = fx.x + Math.cos(a) * dist;
            const my = fx.y + Math.sin(a) * dist;
            ctx.globalAlpha = fade * 0.85;
            ctx.fillStyle = '#bef264';
            ctx.beginPath();
            ctx.arc(mx, my, 2.3 * fade + 1.0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f7fee7';
            ctx.beginPath();
            ctx.arc(mx, my, 1.0, 0, Math.PI * 2);
            ctx.fill();
          }
          this.drawVectorHealCross(ctx, fx.x, fx.y - 6 - p * 20, 5.0, '#4ade80', '#f0fdf4', fade);
          ctx.restore();
        } else {
          if (fx.kind === 'heal') {
            // Industrial Nano-Weld Repair: segmented glass-like calibration arcs + weld-spark motes + luminous vector cross
            const ir = fx.radius * (0.96 - p * 0.40);
            const rot = -p * 0.85;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';
            ctx.strokeStyle = '#6ee7b7';
            ctx.lineWidth = 1.7;
            ctx.globalAlpha = fade * 0.76;
            for (let k = 0; k < 3; k += 1) {
              const a = rot + (k * Math.PI * 2) / 3;
              ctx.beginPath();
              ctx.arc(fx.x, fx.y, ir, a, a + 0.72);
              ctx.stroke();
              // Bright specular leading tip matching the blue shield's translucent glass highlight language
              const tx = fx.x + Math.cos(a + 0.72) * ir;
              const ty = fx.y + Math.sin(a + 0.72) * ir;
              ctx.fillStyle = '#ecfdf5';
              ctx.globalAlpha = fade * 0.92;
              ctx.beginPath();
              ctx.arc(tx, ty, 1.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = fade * 0.76;
            }
            for (let k = 0; k < 3 && this.particles > 0; k += 1, this.particles -= 1) {
              const a = (k * Math.PI * 2) / 3 + 0.5 + p * 1.1;
              const dist = fx.radius * (0.78 - p * 0.46);
              const mx = fx.x + Math.cos(a) * dist;
              const my = fx.y + Math.sin(a) * dist - p * 10;
              ctx.fillStyle = '#a7f3d0';
              ctx.globalAlpha = fade * 0.84;
              ctx.beginPath();
              ctx.arc(mx, my, 1.8 * fade + 0.7, 0, Math.PI * 2);
              ctx.fill();
            }
            this.drawVectorHealCross(ctx, fx.x, fx.y - 6 - p * 20, 5.2, '#34d399', '#ecfdf5', fade);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(fx.x, fx.y, rad, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.restore();
        continue;
      }

      // Faction-accented impact geometry on small/medium player explosions (0 extra textures!)
      const activeSkin = engine.activeSerpent;
      if (fx.radius < 74 && activeSkin === 'cyber') {
        const cr = fx.radius * (1.05 - p * 0.45);
        ctx.globalAlpha = Math.max(0, (1 - p) * 0.85);
        ctx.strokeStyle = '#38e8ff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let k = 0; k < 6; k += 1) {
          const a = (k * Math.PI) / 3 + p * 0.9;
          const px = fx.x + Math.cos(a) * cr;
          const py = fx.y + Math.sin(a) * cr;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else if (fx.radius < 74 && activeSkin === 'alien') {
        ctx.globalAlpha = Math.max(0, (1 - p) * 0.82);
        ctx.fillStyle = '#a3e635';
        for (let k = 0; k < 6 && this.particles > 0; k += 1, this.particles -= 1) {
          const a = fx.id * 1.7 + (k / 6) * Math.PI * 2;
          const d = fx.radius * (0.35 + p * 0.88);
          ctx.save();
          ctx.translate(fx.x + Math.cos(a) * d, fx.y + Math.sin(a) * d);
          ctx.rotate(a);
          ctx.beginPath();
          ctx.ellipse(0, 0, 5.5 * (1 - p * 0.5), 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 5-Frame Kenney Comic Explosion + Smoke Puff + Debris Shards
      const expIdx = Math.min(EXP_FRAMES.length - 1, Math.floor(p * EXP_FRAMES.length));
      const smokeIdx = Math.min(SMOKE_FRAMES.length - 1, Math.floor(p * SMOKE_FRAMES.length));
      const puffIdx = Math.min(PUFF_FRAMES.length - 1, Math.floor(p * PUFF_FRAMES.length));
      const expSprite = spriteRegistry.get(EXP_FRAMES[expIdx]);
      const smokeSprite = spriteRegistry.get(SMOKE_FRAMES[smokeIdx]);
      const puffSprite = spriteRegistry.get(PUFF_FRAMES[puffIdx]);

      const size = fx.radius * (1.2 + p * 0.95);
      // Expanding ground concrete dust wave on heavy building/Boss collapses!
      if (fx.radius >= 52 && p < 0.85) {
        const dp = p / 0.85;
        ctx.globalAlpha = (1 - dp) * 0.42;
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = (1 - dp) * 18 + 3;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (0.45 + dp * 1.48), 0, Math.PI * 2);
        ctx.stroke();
      }
      // Soot rolls outward behind the incandescent front.
      for (let i = 0; i < 8 && this.particles > 0; i++, this.particles--) {
        const a = fx.id * 3 + i * Math.PI / 4;
        const x = fx.x + Math.cos(a) * size * 0.31;
        const y = fx.y + Math.sin(a) * size * 0.31 - p * 24;
        const r = size * (0.18 + 0.047 * Math.sin(i * 7 + fx.id));
        ctx.globalAlpha = Math.min(0.82, (1 - p) * 1.5);
        ctx.fillStyle = i % 2 ? '#2d2733' : '#493c3d';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = (1 - p) ** 1.7;
        ctx.fillStyle = i % 2 ? '#f43b0c' : '#ff8213';
        ctx.beginPath(); ctx.arc(x, y + r * 0.22, r * 0.94, 0, Math.PI * 2); ctx.fill();
      }
      if (smokeSprite && p > 0.2) {
        ctx.globalAlpha = Math.max(0, (1 - p) * 0.78);
        ctx.drawImage(smokeSprite, fx.x - size * 0.65, fx.y - size * 0.65 - p * 18, size * 1.3, size * 1.3);
      }
      if (expSprite) {
        ctx.globalAlpha = Math.max(0, 1 - p * 0.72);
        ctx.drawImage(expSprite, fx.x - size * 0.55, fx.y - size * 0.55, size * 1.1, size * 1.1);
      } else {
        ctx.globalAlpha = Math.max(0, 1 - p);
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (0.35 + p * 0.7), 0, Math.PI * 2);
        ctx.fill();
      }
      if (puffSprite && fx.radius >= 48) {
        ctx.globalAlpha = Math.max(0, (1 - p) * 0.65);
        const ps = size * 0.45;
        ctx.drawImage(puffSprite, fx.x + size * 0.24 - ps / 2, fx.y - size * 0.22 - ps / 2, ps, ps);
      }

      // Flying comic rubble/spark shards
      ctx.globalAlpha = Math.max(0, 1 - p);
      for (let i = 0; fx.effect !== 'poi' && i < 13 && this.particles > 0; i++, this.particles--) {
        const a = fx.id + i * 2.4;
        const d = fx.radius * (0.3 + Math.sqrt(p) * (1.1 + i % 3 * 0.28));
        ctx.save();
        ctx.translate(fx.x + Math.cos(a) * d, fx.y + Math.sin(a) * d + (p * p - p) * 120);
        ctx.rotate(a + p * (i % 2 ? 8 : -6));
        const wood = i % 3 === 0;
        ctx.fillStyle = wood ? '#884522' : '#384650';
        ctx.fillRect(-4, -3, wood ? 17 : 9, wood ? 4 : 8);
        ctx.fillStyle = wood ? '#ffca7a' : '#d4d9db';
        ctx.fillRect(-4, -3, wood ? 16 : 7, 2);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  /** Renders along-spine hydraulic compression, perpendicular forge lens blades, welding sparks, steel shards & stamped metallic ★2/★3 crests! */
  renderRituals(engine: GameEngine, nowSec: number): void {
    const ctx = this.ctx;
    const skin = engine.activeSerpent;
    for (const r of engine.combat.rituals) {
      if (r.elapsed < r.delay) continue;
      const localT = r.elapsed - r.delay;
      const resPal = CORE_PALETTE[r.resultColor];

      if (localT < r.convergeDuration) {
        const p = Math.max(0, Math.min(1, localT / Math.max(0.01, r.convergeDuration)));

        if (r.kind === 'insert') {
          const src = r.participants[0];
          if (!src) continue;
          // Direct crisp magnetic slide into the parted open docking bay (no silly upward lob)
          const ease = 1 - Math.pow(1 - p, 3);
          const cx = src.x + (r.x - src.x) * ease;
          const cy = src.y + (r.y - src.y) * ease;

          ctx.save();
          ctx.strokeStyle = resPal.light;
          ctx.lineWidth = 4 * (1 - p * 0.5);
          ctx.lineCap = 'round';
          ctx.globalAlpha = 0.65 * (1 - p * 0.4);
          ctx.beginPath();
          ctx.moveTo(src.x + (cx - src.x) * 0.35, src.y + (cy - src.y) * 0.35);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          this.drawRitualPod(cx, cy, 46, src.color, r.spineAngle, 1 + 0.06 * (1 - p), 1 - 0.04 * (1 - p), skin);
          ctx.restore();
          continue;
        }

        // UPGRADE / MIX Phase 1: Along-Spine Overload Charge (0..0.38) -> Real Spine Hydraulic Compression (0.38..1.0)!
        const isUpgrade = r.kind === 'upgrade';
        const charge = Math.min(1, p / 0.38);
        const squeeze = p < 0.38 ? 0 : Math.pow((p - 0.38) / 0.62, 2.65);
        const centerDist = r.centerDistance;
        const poses: Array<{ x: number; y: number; angle: number; color: CoreColor; radius: number }> = [];

        ctx.save();
        for (let idx = 0; idx < r.participants.length; idx += 1) {
          const part = r.participants[idx];
          const baseDist = part.spineDistance ?? (centerDist + (idx - (r.participants.length - 1) * 0.5) * 39);
          // Slight 3px outward wind-up during charge, then violent compression along the curved spine rail!
          const windup = p < 0.38 ? Math.sign(baseDist - centerDist) * 3.5 * Math.sin(charge * Math.PI * 0.5) : 0;
          const d = centerDist + (baseDist - centerDist + windup) * (1 - squeeze);
          const pose = engine.serpent.sampleSpine(d);
          const nx = -Math.sin(pose.angle);
          const ny = Math.cos(pose.angle);
          const vib = Math.sin(nowSec * 165 + idx * 2.1) * 0.9 * charge * (1 - squeeze * 0.5);
          const px = pose.x + nx * vib;
          const py = pose.y + ny * vib;
          poses.push({ x: px, y: py, angle: pose.angle, color: part.color, radius: part.radius });
        }

        // Draw outer pods first, center pod on top so outer plates slide mechanically beneath the central forge!
        const midIdx = Math.floor(poses.length / 2);
        const order = poses.map((_, i) => i).sort((a, b) => (a === midIdx ? 1 : b === midIdx ? -1 : 0));
        for (const i of order) {
          const ps = poses[i];
          const isOuter = i !== midIdx;
          const sx = isOuter ? 1 - squeeze * 0.38 : 1 - squeeze * 0.14;
          const sy = isOuter ? 1 + squeeze * 0.08 : 1 + squeeze * 0.10;
          this.drawRitualPod(ps.x, ps.y, ps.radius * 2.3, ps.color, ps.angle, sx, sy, skin);

          // Silhouette-preserving hot-seam rim glow (never covers the steel pod with a white circle!)
          ctx.save();
          ctx.translate(ps.x, ps.y);
          ctx.rotate(ps.angle);
          ctx.strokeStyle = isUpgrade ? '#ffe066' : CORE_PALETTE[ps.color].light;
          ctx.lineWidth = 2.4 + charge * 1.4;
          ctx.globalAlpha = 0.45 + charge * 0.45;
          ctx.beginPath();
          ctx.arc(0, 0, ps.radius * 0.92, -0.7, 0.7);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, ps.radius * 0.92, Math.PI - 0.7, Math.PI + 0.7);
          ctx.stroke();
          ctx.restore();
        }

        // Crackling 3-layer plasma arcs jumping between adjacent compressing joints!
        for (let i = 0; i + 1 < poses.length; i += 1) {
          const a = poses[i];
          const b = poses[i + 1];
          this.drawJointLightning(a.x, a.y, b.x, b.y, isUpgrade ? '#ffd43b' : resPal.light, r.id + i, nowSec);
        }

        // For Color Mix: twin counter-swirling source-color plasma ribbons reacting into the explicit result color!
        if (!isUpgrade && poses.length >= 2) {
          const reaction = Math.max(0, Math.min(1, (p - 0.32) / 0.65));
          const colA = CORE_PALETTE[poses[0].color].light;
          const colB = CORE_PALETTE[poses[poses.length - 1].color].light;
          ctx.save();
          ctx.translate(r.x, r.y);
          ctx.rotate(r.spineAngle);
          for (const side of [0, 1]) {
            const col = reaction > 0.75 ? resPal.light : (side === 0 ? colA : colB);
            ctx.beginPath();
            for (let s = 0; s <= 12; s += 1) {
              const u = s / 12;
              const ph = side * Math.PI + u * Math.PI * 1.3 + p * Math.PI * 1.4;
              const rad = 28 * (1 - u) * (1 - p * 0.62);
              const vx = Math.cos(ph) * rad;
              const vy = Math.sin(ph) * rad * 0.82;
              if (s === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
            }
            ctx.strokeStyle = col;
            ctx.lineWidth = 4.2 * (1 - p * 0.25);
            ctx.globalAlpha = 0.82;
            ctx.stroke();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.3;
            ctx.globalAlpha = 0.68;
            ctx.stroke();
          }
          ctx.restore();
        }

        ctx.restore();
        continue;
      }

      // Phase 2: Post-Compression Impact — Perpendicular Forge Lens Blade, Welding Sparks, Steel Shards & Stamped Star Crest!
      const postDur = Math.max(0.05, r.totalDuration - r.convergeDuration);
      const age = localT - r.convergeDuration;
      const q = Math.max(0, Math.min(1, age / postDur));
      ctx.save();
      ctx.translate(r.x, r.y);

      if (r.kind === 'insert') {
        // Restrained mechanical lock-in: crisp brief cyan seam flash + 6 small welding sparks (no giant blast!)
        if (q < 0.28) {
          const fa = 1 - q / 0.28;
          ctx.save();
          ctx.rotate(r.spineAngle + Math.PI / 2);
          ctx.globalAlpha = fa * 0.85;
          ctx.fillStyle = '#91f6ff';
          this.drawLensBlade(30 * (0.6 + 0.4 * (1 - fa)), 2.6 * fa);
          ctx.restore();
        }
        this.drawWeldingSparks(r.id, r.spineAngle, age, 6, '#91f6ff', 155);
        ctx.restore();
        continue;
      }

      const isUpgrade = r.kind === 'upgrade';
      const bladeColor = isUpgrade ? '#ffd03a' : resPal.light;
      const outerBladeColor = isUpgrade ? 'rgba(255, 130, 18, 0.24)' : `${resPal.main}44`;

      // 1. Perpendicular Curved-Lens Forge Energy Blade (85ms sharp mechanical compression seam flash!)
      if (age < 0.11) {
        const bp = Math.min(1, age / 0.11);
        const lenScale = 1 - Math.pow(1 - bp, 4);
        const alpha = Math.pow(1 - bp, 1.35);
        const halfLen = (isUpgrade ? 64 + r.resultTier * 14 : 58) * lenScale;
        ctx.save();
        ctx.rotate(r.spineAngle + Math.PI / 2);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = outerBladeColor;
        this.drawLensBlade(halfLen * 1.22, 8.5 * alpha);
        ctx.fillStyle = bladeColor;
        this.drawLensBlade(halfLen, 3.4 * alpha);
        ctx.fillStyle = '#fff9d8';
        this.drawLensBlade(halfLen * 0.72, 1.3 * alpha);
        ctx.restore();
      }

      // 2. Asymmetric high-energy arc fragments riding the shockwave perimeter
      if (q < 0.62) {
        const arcQ = q / 0.62;
        const rad = 22 + (isUpgrade ? 82 + r.resultTier * 14 : 68) * (1 - Math.pow(1 - arcQ, 3));
        ctx.save();
        ctx.globalAlpha = (1 - arcQ) * 0.88;
        ctx.strokeStyle = bladeColor;
        ctx.lineCap = 'round';
        for (let k = 0; k < 3; k += 1) {
          const a0 = r.spineAngle + k * 2.1 + r.id * 0.7;
          ctx.lineWidth = (2.6 - k * 0.45) * (1 - arcQ * 0.6);
          ctx.beginPath();
          ctx.arc(0, 0, rad, a0, a0 + 0.48 + (k % 2) * 0.28);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Directional Welding Sparks ejecting from the compressed spine seam!
      this.drawWeldingSparks(
        r.id,
        r.spineAngle,
        age,
        isUpgrade ? (r.resultTier === 3 ? 20 : 14) : 10,
        isUpgrade ? '#ffd447' : resPal.light,
        isUpgrade ? 295 : 225,
      );

      // 4. Non-glowing 3-Tone Beveled Steel Shards (dark metallic weight contrasting bright plasma!)
      this.drawBeveledSteelShards(r.id, r.spineAngle, age, isUpgrade ? (r.resultTier === 3 ? 9 : 6) : 5, resPal.main);

      // 5. Popping Stamped Metallic ★2 / ★3 Crest (rises crisply upward then snaps cleanly onto the upgraded pod!)
      if (isUpgrade && age >= 0.05 && age < 0.42) {
        this.drawPoppingStarCrest(r.resultTier, (age - 0.05) / 0.37);
      }

      ctx.restore();
    }
  }

  private drawLensBlade(halfLength: number, halfWidth: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(-halfLength, 0);
    ctx.quadraticCurveTo(-halfLength * 0.15, -halfWidth * 2, halfLength, 0);
    ctx.quadraticCurveTo(halfLength * 0.15, halfWidth * 2, -halfLength, 0);
    ctx.closePath();
    ctx.fill();
  }

  private drawJointLightning(x1: number, y1: number, x2: number, y2: number, color: string, seed: number, nowSec: number): void {
    const ctx = this.ctx;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 6) return;
    const nx = -dy / dist;
    const ny = dx / dist;
    const bucket = Math.floor(nowSec * 16);
    const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
    for (let k = 1; k < 5; k += 1) {
      const u = k / 5;
      const jitter = Math.sin(seed * 19 + bucket * 7 + k * 13) * Math.sin(Math.PI * u) * 5.2;
      pts.push({ x: x1 + dx * u + nx * jitter, y: y1 + dy * u + ny * jitter });
    }
    pts.push({ x: x2, y: y2 });

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    };
    ctx.strokeStyle = color; ctx.lineWidth = 4.2; ctx.globalAlpha = 0.28; trace();
    ctx.strokeStyle = color; ctx.lineWidth = 2.1; ctx.globalAlpha = 0.88; trace();
    ctx.strokeStyle = '#fffbe0'; ctx.lineWidth = 0.9; ctx.globalAlpha = 0.95; trace();
    ctx.restore();
  }

  private drawWeldingSparks(seed: number, spineAngle: number, age: number, count: number, color: string, baseSpeed: number): void {
    if (age > 0.25) return;
    const ctx = this.ctx;
    ctx.save();
    for (let i = 0; i < count; i += 1) {
      const life = 0.13 + ((seed + i * 37) % 10) * 0.012;
      if (age >= life) continue;
      if (this.particles <= 0) break;
      this.particles--;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = ((((seed * 13 + i * 29) % 100) / 100) - 0.5) * 1.15;
      const ang = spineAngle + side * (Math.PI / 2) + spread;
      const spd = baseSpeed * (0.62 + ((seed + i * 17) % 10) * 0.07);
      const travel = (spd * (1 - Math.exp(-5.5 * age))) / 5.5;
      const x = Math.cos(ang) * travel;
      const y = Math.sin(ang) * travel + 95 * age * age;
      const a = 1 - age / life;
      const len = (9 + (i % 4) * 3.5) * a;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.globalAlpha = a;
      ctx.fillStyle = i % 3 === 0 ? '#fff9d6' : color;
      ctx.beginPath();
      ctx.moveTo(len * 0.55, 0);
      ctx.lineTo(-len * 0.55, -1.6 * a);
      ctx.lineTo(-len * 0.55, 1.6 * a);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawBeveledSteelShards(seed: number, spineAngle: number, age: number, count: number, accentColor: string): void {
    if (age > 0.40) return;
    const ctx = this.ctx;
    ctx.save();
    for (let i = 0; i < count; i += 1) {
      const life = 0.24 + ((seed + i * 23) % 8) * 0.02;
      if (age >= life) continue;
      if (this.particles <= 0) break;
      this.particles--;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = ((((seed * 7 + i * 41) % 100) / 100) - 0.5) * 1.4;
      const ang = spineAngle + side * (Math.PI / 2) + spread;
      const spd = 95 + ((seed + i * 31) % 90);
      const travel = (spd * (1 - Math.exp(-3.4 * age))) / 3.4;
      const x = Math.cos(ang) * travel;
      const y = Math.sin(ang) * travel + 140 * age * age;
      const rot = ang + age * (side * (9 + (i % 4) * 2.5));
      const sz = 4.2 + (i % 3) * 1.6;
      const a = Math.min(1, (1 - age / life) * 2.2);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = a;
      // 3-tone non-glowing industrial steel shard (shadow thickness + steel body + silver edge)
      ctx.fillStyle = '#233448';
      ctx.fillRect(-sz, -sz * 0.5 + 1.5, sz * 2, sz);
      ctx.fillStyle = i % 3 === 0 ? accentColor : '#657c92';
      ctx.fillRect(-sz, -sz * 0.5, sz * 2, sz * 0.8);
      ctx.fillStyle = '#d2e5ef';
      ctx.fillRect(-sz, -sz * 0.5, sz * 1.7, 1.4);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPoppingStarCrest(tier: 1 | 2 | 3, u: number): void {
    const ctx = this.ctx;
    // Keyframes: pop up (-8 -> -44px, scale 0.4 -> 1.24 -> 1.0) then settle smoothly onto pod (+18px, scale 0.68)!
    let oy = -42;
    let sc = 1;
    let alpha = 1;
    if (u < 0.22) {
      const k = u / 0.22;
      oy = -8 - 36 * (1 - Math.pow(1 - k, 3));
      sc = 0.42 + 0.82 * k;
    } else if (u < 0.42) {
      const k = (u - 0.22) / 0.20;
      oy = -44 + 5 * k;
      sc = 1.24 - 0.24 * k;
    } else if (u < 0.72) {
      oy = -39;
      sc = 1.0;
    } else {
      const k = (u - 0.72) / 0.28;
      oy = -39 + 56 * (k * k);
      sc = 1.0 - 0.34 * k;
      alpha = 1 - k * 0.65;
    }

    const w = 48;
    const h = 28;
    const cut = 5.5;
    ctx.save();
    ctx.translate(0, oy);
    ctx.scale(sc, sc);
    ctx.globalAlpha = alpha;

    // Beveled drop-thickness base
    const trace = (dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(-w / 2 + cut + dx, -h / 2 + dy);
      ctx.lineTo(w / 2 + dx, -h / 2 + dy);
      ctx.lineTo(w / 2 + dx, h / 2 - cut + dy);
      ctx.lineTo(w / 2 - cut + dx, h / 2 + dy);
      ctx.lineTo(-w / 2 + dx, h / 2 + dy);
      ctx.lineTo(-w / 2 + dx, -h / 2 + cut + dy);
      ctx.closePath();
    };
    trace(0, 3);
    ctx.fillStyle = '#8b480b';
    ctx.fill();

    trace(0, 0);
    const body = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    body.addColorStop(0, tier === 3 ? '#7c2d12' : '#3b2414');
    body.addColorStop(1, '#1c1410');
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const textGrad = ctx.createLinearGradient(0, -10, 0, 10);
    textGrad.addColorStop(0, '#fff7c2');
    textGrad.addColorStop(0.5, '#ffd447');
    textGrad.addColorStop(1, '#f18c08');
    ctx.font = 'italic 900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#1c120b';
    ctx.lineWidth = 3.5;
    ctx.strokeText(`★ ${tier}`, 0, 6.5);
    ctx.fillStyle = textGrad;
    ctx.fillText(`★ ${tier}`, 0, 6.5);
    ctx.restore();
  }

  private drawVectorHealCross(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    arm: number,
    glowColor: string,
    coreColor: string,
    fade: number,
  ): void {
    // Crisp luminous two-pass vector cross (outer soft glow + white-mint core), zero heavy cartoon font outlines
    ctx.beginPath();
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 4.0;
    ctx.globalAlpha = fade * 0.42;
    ctx.stroke();

    ctx.strokeStyle = coreColor;
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = fade * 0.92;
    ctx.stroke();
  }

  private drawRitualPod(x: number, y: number, size: number, color: CoreColor, rot: number, scaleX = 1, scaleY = 1, skin: ThemeId = 'industrial'): void {
    const ctx = this.ctx;
    const pod = spriteRegistry.get(getPodSpriteKey(skin, color)) ?? spriteRegistry.get(POD_SPRITE[color]);
    const tk = getTurretSpriteKey(skin, color);
    const tur = tk ? (spriteRegistry.get(tk) ?? spriteRegistry.get(TURRET_SPRITE[color]!)) : null;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);
    if (pod) {
      ctx.drawImage(pod, -size / 2, -size / 2, size, size);
      if (tur) ctx.drawImage(tur, -size * turretPivot(skin, color, 0.44), -size * 0.5, size, size);
    } else {
      ctx.fillStyle = CORE_PALETTE[color].main;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
