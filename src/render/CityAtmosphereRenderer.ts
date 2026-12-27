import { getBiomeLayout, roadPoint } from '../core/data/biomes';
import type { GameEngine } from '../core/GameEngine';
import type { DangerZone, OrbitalStrike } from '../core/types';
import { spriteRegistry, type SpriteKey } from './SpriteRegistry';

export class CityAtmosphereRenderer {
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  renderWorldProps(engine: GameEngine, left: number, right: number, top: number, bottom: number, nowSec: number): void {
    this.drawLivingBiomeAmbience(engine, left, right, top, bottom, nowSec);
    this.drawCarriers(engine, left, right, top, bottom);
  }

  /**
   * Viewport-culled 0-KB living environmental animations across all 3 biomes:
   * - Earth Harbor: flowing canal water glints, central radar sweep, drifting coastal cloud shadows
   * - Cyber Skyway: racing cyan/magenta neon data packets along magnetic expressways & rings
   * - Alien Hive: expanding/popping bioluminescent acid-river bubbles + drifting spore motes
   */
  private drawLivingBiomeAmbience(
    engine: GameEngine,
    left: number,
    right: number,
    top: number,
    bottom: number,
    nowSec: number,
  ): void {
    const ctx = this.ctx;
    const theme = engine.trialThemeId ?? engine.themeId;
    const layout = getBiomeLayout(theme);
    const inView = (x: number, y: number, pad = 48): boolean =>
      x >= left - pad && x <= right + pad && y >= top - pad && y <= bottom + pad;

    ctx.save();
    if (theme === 'industrial') {
      // 1. Flowing sunlit harbor canal currents & animated water glints
      ctx.lineCap = 'round';
      for (let ri = 0; ri < layout.channels.length; ri++) {
        const route = layout.channels[ri];
        const spacing = 92;
        const shift = (nowSec * 46 + ri * 31) % spacing;
        for (let d = shift; d < route.length; d += spacing) {
          const laneOff = Math.sin(d * 0.025 + ri * 2.1) * (layout.channelHalf * 0.56);
          const pt = roadPoint(route, d, laneOff);
          if (!inView(pt.x, pt.y, 40)) continue;
          const shimmer = 0.28 + 0.24 * Math.sin(nowSec * 3.4 + d * 0.04);
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.angle);
          ctx.strokeStyle = `rgba(186, 236, 255, ${shimmer.toFixed(3)})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(-18, 0);
          ctx.lineTo(18, 0);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 255, 255, ${(shimmer * 0.72).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(-6, -2.5);
          ctx.lineTo(10, -2.5);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Central Harbor Power Hub subtle rotating radar sweep
      if (inView(1200, 1180, 170)) {
        const sweep = nowSec * 0.9;
        ctx.save();
        ctx.translate(1200, 1180);
        ctx.rotate(sweep);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 148, -0.34, 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(148, 0);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Soft high-altitude drifting coastal cloud shadow bands (subtle sunlight depth)
      const cloudSpan = 900;
      const cloudX = left - 300 + ((nowSec * 22) % cloudSpan);
      ctx.fillStyle = 'rgba(10, 18, 32, 0.065)';
      for (let c = -1; c <= 2; c++) {
        const cx = cloudX + c * cloudSpan;
        ctx.beginPath();
        ctx.ellipse(cx, (top + bottom) * 0.5 + (c % 2) * 180, 260, 95, -0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme === 'cyber') {
      // Racing neon cyan & magenta data packets along magnetic highways & orbital rings
      const routes = [...layout.loops, ...layout.roads];
      ctx.lineCap = 'round';
      for (let ri = 0; ri < routes.length; ri++) {
        const route = routes[ri];
        const isMagenta = route.loop && ri === 1;
        const col = isMagenta ? '#ff66d9' : '#5ef2ff';
        const spacing = route.loop ? 190 : 240;
        const spd = route.loop ? 165 : 220;
        const dir = ri % 2 === 0 ? 1 : -1;
        const shift = (((dir * nowSec * spd) % spacing) + spacing) % spacing;
        for (let d = shift; d < route.length; d += spacing) {
          const laneOff = (ri % 2 === 0 ? 1 : -1) * (layout.roadHalf * 0.42);
          const pt = roadPoint(route, d, laneOff);
          if (!inView(pt.x, pt.y, 44)) continue;
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.angle);
          ctx.strokeStyle = col + '44';
          ctx.lineWidth = 7;
          ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(14, 0); ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(14, 0); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(14, 0, 2.4, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    } else {
      // Alien Acid Delta: expanding & popping bioluminescent bubbles + floating spore motes
      for (let ri = 0; ri < layout.channels.length; ri++) {
        const route = layout.channels[ri];
        for (let d = 48; d < route.length; d += 112) {
          const cycle = (nowSec * 0.55 + d * 0.017 + ri * 0.37) % 1;
          const off = Math.sin(d * 0.09 + ri) * (layout.channelHalf * 0.52);
          const pt = roadPoint(route, d, off);
          if (!inView(pt.x, pt.y, 32)) continue;
          const rad = 3 + cycle * 14;
          const alpha = cycle < 0.75 ? 0.55 : (1 - cycle) * 2.2;
          ctx.strokeStyle = `rgba(142, 255, 214, ${(alpha * 0.85).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
          ctx.stroke();
          if (cycle < 0.65) {
            ctx.fillStyle = `rgba(110, 245, 195, ${(alpha * 0.25).toFixed(3)})`;
            ctx.fill();
          }
        }
      }
      // Gently drifting glowing spore motes inside viewport
      const cell = 220;
      const sx0 = Math.floor(left / cell) * cell;
      const sy0 = Math.floor(top / cell) * cell;
      for (let gx = sx0; gx <= right + cell; gx += cell) {
        for (let gy = sy0; gy <= bottom + cell; gy += cell) {
          const hash = Math.abs((gx / cell) * 73 + (gy / cell) * 137);
          const px = gx + ((hash * 37) % cell) + Math.sin(nowSec * 0.9 + hash) * 22;
          const py = gy + ((hash * 61) % cell) + Math.cos(nowSec * 0.7 + hash) * 18;
          if (!inView(px, py, 20)) continue;
          const pulse = 0.22 + 0.28 * Math.abs(Math.sin(nowSec * 1.8 + hash));
          ctx.fillStyle = hash % 2 === 0
            ? `rgba(116, 255, 198, ${pulse.toFixed(3)})`
            : `rgba(216, 148, 255, ${(pulse * 0.85).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 2.2 + (hash % 3), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /** Ground-level telegraph shadows/zones drawn beneath units */
  renderDangerZones(zones: readonly DangerZone[], nowSec: number): void {
    const ctx = this.ctx;
    for (const z of zones) {
      if (z.kind === 'laser_sweep' && z.fired) continue; // Active mega beam renders above units!
      const p = Math.min(1, z.charge / Math.max(0.05, z.maxCharge));
      ctx.save();
      ctx.translate(z.x, z.y);

      if (z.kind === 'laser_sweep') {
        ctx.rotate(z.angle);
        const halfW = z.radius * (0.58 + p * 0.42);
        // Soft thermal corridor gradient (fades smoothly at far end — zero hard ruler cut!)
        const laneGrad = ctx.createLinearGradient(0, 0, z.length, 0);
        laneGrad.addColorStop(0, `rgba(239, 68, 68, ${(0.24 + p * 0.24).toFixed(3)})`);
        laneGrad.addColorStop(0.84, `rgba(239, 68, 68, ${(0.12 + p * 0.18).toFixed(3)})`);
        laneGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = laneGrad;
        ctx.fillRect(0, -halfW, z.length, halfW * 2);

        // Animated tactical warning chevrons scrolling down the firing corridor
        const step = 64;
        const offset = (nowSec * 240) % step;
        ctx.strokeStyle = p > 0.72 ? 'rgba(254, 240, 138, 0.78)' : 'rgba(255, 96, 96, 0.62)';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let cx = 24 + offset; cx < z.length - 18; cx += step) {
          const fade = 1 - Math.max(0, (cx - z.length * 0.78) / (z.length * 0.22));
          ctx.globalAlpha = fade * (0.45 + p * 0.45);
          ctx.beginPath();
          ctx.moveTo(cx - 10, -halfW * 0.56);
          ctx.lineTo(cx + 6, 0);
          ctx.lineTo(cx - 10, halfW * 0.56);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // Crisp dashed boundary rails
        ctx.strokeStyle = p > 0.75 ? '#fef08a' : '#ff5252';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([14, 8]);
        ctx.beginPath();
        ctx.moveTo(0, -halfW); ctx.lineTo(z.length, -halfW);
        ctx.moveTo(0, halfW); ctx.lineTo(z.length, halfW);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        continue;
      }

      const isSlam = z.kind === 'mech_slam';
      // Radial gradient fill (denser near rim, clean readable center)
      const zoneGrad = ctx.createRadialGradient(0, 0, z.radius * 0.15, 0, 0, z.radius);
      if (z.fired) {
        zoneGrad.addColorStop(0, 'rgba(255, 224, 130, 0.45)');
        zoneGrad.addColorStop(0.6, 'rgba(255, 110, 32, 0.34)');
        zoneGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      } else if (isSlam) {
        zoneGrad.addColorStop(0, `rgba(251, 146, 60, ${(0.08 + p * 0.18).toFixed(3)})`);
        zoneGrad.addColorStop(0.75, `rgba(249, 115, 22, ${(0.22 + p * 0.28).toFixed(3)})`);
        zoneGrad.addColorStop(1, `rgba(234, 88, 12, ${(0.32 + p * 0.24).toFixed(3)})`);
      } else {
        zoneGrad.addColorStop(0, `rgba(239, 68, 68, ${(0.06 + p * 0.16).toFixed(3)})`);
        zoneGrad.addColorStop(0.75, `rgba(239, 68, 68, ${(0.18 + p * 0.25).toFixed(3)})`);
        zoneGrad.addColorStop(1, `rgba(220, 38, 38, ${(0.34 + p * 0.24).toFixed(3)})`);
      }
      ctx.fillStyle = zoneGrad;
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();

      // Rotating segmented outer danger ring
      ctx.save();
      ctx.rotate(nowSec * (isSlam ? -1.4 : 1.6));
      ctx.strokeStyle = isSlam ? '#fb923c' : '#ff3b30';
      ctx.lineWidth = 3.4;
      ctx.setLineDash([12, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (!z.fired) {
        // Contracting inner lock ring + 4 sharp rotating tactical bracket ticks
        const innerR = Math.max(8, z.radius * (1 - p));
        ctx.strokeStyle = p > 0.72 ? '#fffbeb' : '#ffd84c';
        ctx.lineWidth = 2.8 + p * 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, innerR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(nowSec * 2.2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        for (let i = 0; i < 4; i += 1) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(z.radius - 14, 0);
          ctx.lineTo(z.radius + 7, 0);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  /**
   * High-visibility active beams, molten claw slashes & incoming artillery streaks rendered ABOVE bosses & serpent.
   * Aligned 1:1 with commercial player VFX standards (tapered plasma ribbons, helical lightning, Mach rings,
   * nozzle starbursts, terminal sparks & curved-lens slash blades — ZERO blunt fillRect bars!).
   */
  renderActiveHazards(zones: readonly DangerZone[], nowSec: number): void {
    const ctx = this.ctx;
    for (const z of zones) {
      const p = Math.min(1, z.charge / Math.max(0.05, z.maxCharge));
      ctx.save();
      ctx.translate(z.x, z.y);

      if (z.kind === 'laser_sweep') {
        ctx.rotate(z.angle);
        if (!z.fired) {
          this.drawLaserCharge(z.length, z.radius, p, nowSec);
        } else {
          this.drawCommercialMegaBeam(z.length, z.radius, z.activeTimer, z.id, nowSec);
        }
        ctx.restore();
        continue;
      }

      if (z.kind === 'mech_slam') {
        if (!z.fired) {
          this.drawSlamCharge(z.radius, p, z.id, nowSec);
        } else {
          this.drawCommercialSlamImpact(z.radius, z.angle, z.activeTimer, z.id);
        }
        ctx.restore();
        continue;
      }

      if (z.kind === 'airstrike') {
        if (!z.fired && p > 0.52) {
          // Screaming incandescent artillery shell plummeting from the sky right into the target crosshair!
          const drop = (p - 0.52) / 0.48;
          const dist = (1 - drop) * 240;
          const sx = dist * 0.46;
          const sy = -dist * 0.92;
          const tailX = sx + 44;
          const tailY = sy - 88;
          const g = ctx.createLinearGradient(sx, sy, tailX, tailY);
          g.addColorStop(0, '#fffbeb');
          g.addColorStop(0.32, '#fb923c');
          g.addColorStop(0.75, 'rgba(239, 68, 68, 0.55)');
          g.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 7 + drop * 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sy, 6 + drop * 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (z.fired) {
          const fade = Math.max(0, Math.min(1, z.activeTimer / 0.28));
          const rad = z.radius * (0.45 + (1 - fade) * 0.72);
          ctx.globalAlpha = fade;
          ctx.strokeStyle = '#ffd84c';
          ctx.lineWidth = 5 * fade + 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.stroke();
          // Radial scorching impact spikes
          ctx.strokeStyle = '#fffbeb';
          ctx.lineWidth = 2.6 * fade;
          for (let k = 0; k < 8; k += 1) {
            const a = k * (Math.PI / 4) + z.id * 0.5;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * rad * 0.35, Math.sin(a) * rad * 0.35);
            ctx.lineTo(Math.cos(a) * rad * 1.12, Math.sin(a) * rad * 1.12);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }
  }

  /** Converging plasma aperture charge & pulsing sightline beads before mega laser release */
  private drawLaserCharge(length: number, radius: number, p: number, nowSec: number): void {
    const ctx = this.ctx;
    // Crisp aiming sightline fading naturally toward the end
    const lineGrad = ctx.createLinearGradient(0, 0, length, 0);
    lineGrad.addColorStop(0, '#fffbeb');
    lineGrad.addColorStop(0.18, p > 0.72 ? '#fef08a' : '#38bdf8');
    lineGrad.addColorStop(0.85, p > 0.72 ? 'rgba(255, 96, 64, 0.82)' : 'rgba(255, 82, 82, 0.55)');
    lineGrad.addColorStop(1, 'rgba(255, 82, 82, 0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.8 + p * 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(length, 0);
    ctx.stroke();

    // Converging suction energy arcs pulling inward toward the nozzle
    const ringR = Math.max(8, radius * (2.2 - p * 1.65));
    ctx.save();
    ctx.rotate(nowSec * (4 + p * 7));
    ctx.strokeStyle = p > 0.7 ? '#fef08a' : '#7dd3fc';
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, a, a + 0.72);
      ctx.stroke();
    }
    ctx.restore();

    // Radial plasma core buildup at nozzle (smooth gradient, zero flat circle!)
    const coreR = 14 + p * 22;
    const cg = ctx.createRadialGradient(0, 0, 1, 0, 0, coreR);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.38, p > 0.75 ? 'rgba(254, 240, 138, 0.92)' : 'rgba(56, 189, 248, 0.88)');
    cg.addColorStop(0.75, 'rgba(239, 68, 68, 0.45)');
    cg.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * 6-Layer Commercial Mega Particle Beam (NO blunt fillRect!):
   * 1. Wave-modulated tapered outer crimson/ion plasma sheath
   * 2. Wave-modulated high-energy cyan mantle
   * 3. Undulating white-hot tapered plasma lance core
   * 4. Twin counter-phased helical plasma coils / crackling electric arcs along shaft
   * 5. High-speed parabolic Mach shock cones racing down the beam
   * 6. Rotating 8-point nozzle aperture starburst + scorching terminal plasma bloom & flying sparks
   */
  private drawCommercialMegaBeam(length: number, radius: number, activeTimer: number, seed: number, nowSec: number): void {
    const ctx = this.ctx;
    const fade = Math.min(1, activeTimer / 0.22);
    const pulse = 0.92 + Math.sin(nowSec * 46 + seed) * 0.1;
    const baseW = radius * pulse * (0.45 + fade * 0.55);
    const segs = 22;

    const traceWaveRibbon = (widthScale: number, amp: number, freq: number, speed: number) => {
      ctx.beginPath();
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const x = t * length;
        // Flare slightly at nozzle (t < 0.08), taper smoothly into a spear tip at endpoint (t > 0.88)!
        const env = t < 0.08
          ? 0.82 + (t / 0.08) * 0.26
          : t > 0.88
            ? Math.max(0.08, 1 - ((t - 0.88) / 0.12) * 0.92)
            : 1.0;
        const ripple = Math.sin(t * freq - nowSec * speed + seed) * amp;
        const y = -(baseW * widthScale * env + ripple);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = segs; i >= 0; i -= 1) {
        const t = i / segs;
        const x = t * length;
        const env = t < 0.08
          ? 0.82 + (t / 0.08) * 0.26
          : t > 0.88
            ? Math.max(0.08, 1 - ((t - 0.88) / 0.12) * 0.92)
            : 1.0;
        const ripple = Math.sin(t * freq - nowSec * speed + seed + 1.9) * amp;
        const y = baseW * widthScale * env + ripple;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    };

    ctx.save();
    ctx.globalAlpha = fade;

    // Layer 1: Outer crimson-magenta danger plasma sheath (soft edge + wave motion)
    const outerGrad = ctx.createLinearGradient(0, -baseW * 1.8, 0, baseW * 1.8);
    outerGrad.addColorStop(0, 'rgba(239, 68, 68, 0)');
    outerGrad.addColorStop(0.22, 'rgba(239, 68, 68, 0.42)');
    outerGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.65)');
    outerGrad.addColorStop(0.78, 'rgba(239, 68, 68, 0.42)');
    outerGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = outerGrad;
    traceWaveRibbon(1.72, 4.2, 18, 34);

    // Layer 2: Electric cyan high-energy plasma mantle
    const midGrad = ctx.createLinearGradient(0, 0, length, 0);
    midGrad.addColorStop(0, '#bae6fd');
    midGrad.addColorStop(0.25, '#38bdf8');
    midGrad.addColorStop(0.82, '#0ea5e9');
    midGrad.addColorStop(1, 'rgba(56, 189, 248, 0.15)');
    ctx.fillStyle = midGrad;
    traceWaveRibbon(0.94, 2.8, 26, 44);

    // Layer 3: Incandescent pure-white inner lance core
    ctx.fillStyle = '#ffffff';
    traceWaveRibbon(0.44, 1.4, 32, 54);

    // Layer 4: Twin counter-phased crackling helical plasma arcs wrapping down the shaft!
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 26; i += 1) {
        const t = i / 26;
        const x = t * length;
        const env = t > 0.9 ? (1 - t) * 10 : 1;
        const helix = Math.sin(t * 24 - nowSec * 36 + side * Math.PI * 0.5) * baseW * 1.08 * env;
        const jitter = Math.sin(i * 17 + Math.floor(nowSec * 24) * 5 + side) * 2.8 * env;
        const y = helix + jitter;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = side === 1 ? 'rgba(255, 118, 96, 0.85)' : 'rgba(186, 230, 253, 0.92)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }

    // Layer 5: High-speed Mach plasma shock rings racing down the beam shaft (0 -> length)
    const ringSpacing = 96;
    const travel = (nowSec * 640) % ringSpacing;
    for (let rx = 28 + travel; rx < length - 28; rx += ringSpacing) {
      const t = rx / length;
      const ringAlpha = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.82;
      const rw = baseW * (1.28 - t * 0.35);
      ctx.strokeStyle = `rgba(224, 248, 255, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(rx, 0, 7, rw, 0, -Math.PI * 0.55, Math.PI * 0.55);
      ctx.stroke();
    }

    // Layer 6A: Emitter Muzzle Aperture Starburst & Shock Collar at (0, 0)
    const muzzleGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, baseW * 2.3);
    muzzleGrad.addColorStop(0, '#ffffff');
    muzzleGrad.addColorStop(0.32, 'rgba(186, 230, 253, 0.92)');
    muzzleGrad.addColorStop(0.68, 'rgba(239, 68, 68, 0.45)');
    muzzleGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = muzzleGrad;
    ctx.beginPath();
    ctx.arc(0, 0, baseW * 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Crisp perpendicular anamorphic lens flare blade at nozzle
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.moveTo(0, -baseW * 2.4);
    ctx.quadraticCurveTo(5, 0, 0, baseW * 2.4);
    ctx.quadraticCurveTo(-5, 0, 0, -baseW * 2.4);
    ctx.closePath();
    ctx.fill();

    // 8-point rotating energy star at nozzle
    ctx.save();
    ctx.rotate(nowSec * 9);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const r = i % 2 === 0 ? baseW * 1.45 : baseW * 0.38;
      const a = (i * Math.PI) / 8;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Layer 6B: Terminal Plasma Discharge Flare & Flying Sparks at beam endpoint (length, 0)!
    const tipR = baseW * 1.65;
    const tipGrad = ctx.createRadialGradient(length, 0, 1, length, 0, tipR);
    tipGrad.addColorStop(0, '#ffffff');
    tipGrad.addColorStop(0.35, 'rgba(125, 211, 252, 0.85)');
    tipGrad.addColorStop(0.7, 'rgba(239, 68, 68, 0.38)');
    tipGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = tipGrad;
    ctx.beginPath();
    ctx.arc(length, 0, tipR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#fef08a';
    ctx.lineCap = 'round';
    for (let s = 0; s < 8; s += 1) {
      const spPhase = (nowSec * 6.5 + s * 0.125) % 1;
      const ang = (s - 3.5) * 0.45 + Math.sin(seed + s * 5) * 0.25;
      const d0 = 6 + spPhase * 34;
      const d1 = d0 + (1 - spPhase) * 16;
      ctx.globalAlpha = fade * (1 - spPhase);
      ctx.lineWidth = s % 2 === 0 ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(length + Math.cos(ang) * d0, Math.sin(ang) * d0);
      ctx.lineTo(length + Math.cos(ang) * d1, Math.sin(ang) * d1);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawSlamCharge(radius: number, p: number, seed: number, nowSec: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = `rgba(254, 215, 170, ${(0.52 + p * 0.42).toFixed(3)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * (1 - p * 0.84), 0, Math.PI * 2);
    ctx.stroke();

    // Rising incandescent heat sparks inside the slam target zone
    for (let i = 0; i < 6; i += 1) {
      const ph = (nowSec * 3.2 + i * 0.166) % 1;
      const ang = i * 1.05 + seed;
      const dist = radius * (0.2 + ((i * 37) % 65) / 100);
      const sx = Math.cos(ang) * dist;
      const sy = Math.sin(ang) * dist - ph * 26;
      ctx.fillStyle = ph < 0.4 ? '#fffbeb' : '#fb923c';
      ctx.globalAlpha = (1 - ph) * (0.4 + p * 0.6);
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2 + p * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Dramatic molten triple-claw curved-lens slash + radial shock cracks + sparks & beveled debris! */
  private drawCommercialSlamImpact(radius: number, angle: number, activeTimer: number, seed: number): void {
    const ctx = this.ctx;
    const fade = Math.max(0, Math.min(1, activeTimer / 0.34));
    const expand = 1 - fade;
    ctx.save();
    ctx.rotate(angle);

    // 1. Dark radial fracture cracks seared into impact center
    ctx.globalAlpha = fade * 0.78;
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 3.2;
    for (let k = 0; k < 7; k += 1) {
      const a = k * (Math.PI * 2 / 7) + seed * 0.4;
      const len = radius * (0.45 + (k % 3) * 0.18);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a + 0.1) * len * 0.55, Math.sin(a + 0.1) * len * 0.55);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }

    // 2. Expanding dual-layer molten crescent shock arc
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 12 * fade + 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius * (0.68 + expand * 0.48), -1.18, 1.18);
    ctx.stroke();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 4.5 * fade + 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius * (0.65 + expand * 0.45), -1.02, 1.02);
    ctx.stroke();

    // 3. Three tapered curved-lens molten claw blades (same commercial blade aesthetic as VfxRenderer!)
    for (const [oy, scale] of [[-28, 0.88], [0, 1.08], [28, 0.88]] as const) {
      const halfLen = radius * 0.72 * scale * (0.55 + expand * 0.55);
      const halfW = (6.5 * fade + 1.4) * scale;
      ctx.save();
      ctx.translate(expand * 18, oy);
      ctx.rotate(oy * 0.004);
      // Outer magma blade
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(-halfLen, 0);
      ctx.quadraticCurveTo(0, -halfW * 2.1, halfLen, 0);
      ctx.quadraticCurveTo(0, halfW * 2.1, -halfLen, 0);
      ctx.closePath();
      ctx.fill();
      // White-hot inner blade spine
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.moveTo(-halfLen * 0.78, 0);
      ctx.quadraticCurveTo(0, -halfW * 0.85, halfLen * 0.78, 0);
      ctx.quadraticCurveTo(0, halfW * 0.85, -halfLen * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4. Radial flying molten sparks & dark concrete chunks
    for (let i = 0; i < 12; i += 1) {
      const a = (i * Math.PI * 2) / 12 + seed * 0.7;
      const dist = radius * (0.28 + expand * (0.85 + (i % 3) * 0.2));
      const sx = Math.cos(a) * dist;
      const sy = Math.sin(a) * dist;
      if (i % 3 === 0) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a + expand * 6);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-5, -3.5, 10, 7);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(-5, -3.5, 8, 2);
        ctx.restore();
      } else {
        ctx.strokeStyle = i % 2 === 0 ? '#fffbeb' : '#fb923c';
        ctx.lineWidth = 2.4 * fade + 0.8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - Math.cos(a) * (14 * fade + 4), sy - Math.sin(a) * (14 * fade + 4));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawCarriers(engine: GameEngine, left: number, right: number, top: number, bottom: number): void {
    const ctx = this.ctx;
    const theme = engine.combat.layout.id;

    const part = (key: SpriteKey, x: number, y: number, width: number, height: number, angle = 0): void => {
      const sprite = spriteRegistry.get(key);
      if (!sprite) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.drawImage(sprite, -width / 2, -height / 2, width, height);
      ctx.restore();
    };

    const lamp = (x: number, y: number, radius: number, color: string): void => {
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.24, color);
      gradient.addColorStop(1, color + '00');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };

    for (const carrier of engine.combat.carriers) {
      if (carrier.x < left - 60 || carrier.x > right + 60 || carrier.y < top - 60 || carrier.y > bottom + 60) continue;
      const heavy = carrier.kind === 'heavy';
      const beat = Math.sin(carrier.phase);

      ctx.save();
      ctx.translate(carrier.x, carrier.y);
      ctx.rotate(carrier.angle);
      if (!heavy) ctx.scale(0.78, 0.78);

      ctx.fillStyle = '#0c0a1e70';
      ctx.beginPath();
      ctx.ellipse(3, 5, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      if (theme === 'industrial') {
        if (heavy) {
          part('hd_enemy_tank_hull', 0, 0, 48, 31);
          part('hd_enemy_turret_base', -6, 0, 28, 26);
          for (const side of [-1, 1]) part('hd_pod_orange', -7, side * 5, 15, 14);
        } else {
          for (const side of [-1, 1]) part('hd_enemy_heavy_mech_foot', 0, side * 9, 46, 10);
          part('hd_pod_orange', 0, 0, 26, 25, carrier.phase * 0.25);
        }
        lamp(14, 0, 8 + beat * 2, '#ffae16');
      } else if (theme === 'cyber') {
        ctx.translate(0, beat * 2);
        for (const side of [-1, 1]) {
          const y = side * (heavy ? 9 : 14 + beat * 2);
          part('hd_tail_tip', -4, y, 32, 11, Math.PI);
          lamp(-20, y, 12 + beat * 2, '#30faff');
        }
        part('hd_enemy_turret_base', 1, 0, heavy ? 47 : 25, 23);
        part('hd_pod_purple', 4, 0, heavy ? 31 : 21, 17);
        lamp(6, 0, 10, '#ff54df');
        lamp(heavy ? 20 : 13, 0, 7, '#43efff');
      } else {
        ctx.translate(0, beat * 2);
        for (const side of [-1, 1]) {
          if (heavy) {
            for (let j = -1; j <= 1; j++) {
              const stride = Math.sin(carrier.phase * 1.5 + j * 1.9);
              part('hd_enemy_heavy_mech_foot', j * 11, side * 13, 17, 7, side * (1 + j * 0.45 + stride * 0.24));
            }
          } else {
            part('hd_pod_purple', -4, side * 12, 32, 14, side * (0.48 + beat * 0.22));
          }
        }
        part('hd_pod_purple', 0, 0, 40, heavy ? 30 : 20);
        for (const side of [-1, 1]) lamp(7, side * 5, 8 + beat * 2, '#54ffae');
        lamp(-10, 0, 11 + beat * 3, '#41ffc4');
      }
      ctx.restore();
    }
  }

  /**
   * Ground-layer 3-Biome HD Orbital Strike Reticle (`tracking`, `locked`, & `implosion` phases):
   * - Bespoke 320px HD holographic reticle WebP per biome (Earth Zeus / Cyber Quantum / Alien Void)
   * - Sky-to-ground satellite laser designator wire descending onto target center
   * - Counter-rotating inner precision lock ring + converging countdown ring
   * - Gravitational inward particle suction & scorching ground fissures during `locked` / `implosion`!
  /**
   * Ground-layer 5-Phase Cinematic Satellite Targeting Reticle (`tracking` -> `calibrating` -> `locked` -> `implosion`):
   * - `tracking`: Full-arena intersecting X/Y satellite laser axis crosshairs sweeping onto random map coordinates
   * - `calibrating`: 3 discrete mechanical corner-bracket snap-clicks (`amber -> orange-red -> crimson`) + HD reticle lock-in
   * - `locked`: Clamped crimson kill core, thermal ground fissures, and atmospheric telemetry wire
   * - `implosion`: Gravitational inward vortex suction + thickening pilot laser + singularity compression
   */
  /**
   * Ground-layer 5-Phase Strategic Orbital Reticle visuals (drawn under buildings & serpent):
   * - Sweeping X/Y satellite acquisition laser axes
   * - Bespoke 3-Biome HD reticle sprite with continuous phase integration (zero jump on phase change!)
   * - Scorched ground cracks & 16 inward gravitational suction motes
   */
  renderOrbitalReticles(strikes: readonly OrbitalStrike[], nowSec: number): void {
    if (strikes.length === 0) return;
    const ctx = this.ctx;
    for (const s of strikes) {
      if (s.elapsed < 0 || s.phase === 'firing') continue;
      const calEnd = s.trackDuration + s.calibrateDuration;
      const lockEnd = calEnd + s.lockDuration;
      const fireAt = lockEnd + s.implosionDuration;
      const totalProg = Math.min(1, s.elapsed / Math.max(0.1, fireAt));
      const isTracking = s.phase === 'tracking';
      const isCalibrating = s.phase === 'calibrating';
      const isLocked = s.phase === 'locked' || s.phase === 'implosion';
      const isImploding = s.phase === 'implosion';
      const calProg = isCalibrating ? Math.min(1, (s.elapsed - s.trackDuration) / Math.max(0.1, s.calibrateDuration)) : isLocked ? 1 : 0;
      const lockProg = isLocked ? Math.min(1, (s.elapsed - calEnd) / Math.max(0.1, s.lockDuration + s.implosionDuration)) : 0;
      const impProg = isImploding ? Math.min(1, (s.elapsed - lockEnd) / Math.max(0.1, s.implosionDuration)) : 0;
      const pulse = 0.76 + 0.24 * Math.sin(nowSec * (isImploding ? 28 : isLocked ? 14 : 9));

      // Continuous phase integral across stages so reticle rotation NEVER jumps on phase transition!
      const tTrack = Math.min(s.elapsed, s.trackDuration);
      const tCal = Math.max(0, Math.min(s.elapsed - s.trackDuration, s.calibrateDuration));
      const tLock = Math.max(0, Math.min(s.elapsed - calEnd, s.lockDuration));
      const tImp = Math.max(0, s.elapsed - lockEnd);
      const rotPhase = s.id * 0.7 + tTrack * 1.45 + tCal * 0.85 + tLock * 0.36 + tImp * 0.75;
      const innerRotPhase = -(s.id * 0.5 + tCal * 0.95); // Stops cleanly once locked!

      const stageColor = isImploding ? '#ffffff' : isLocked ? '#ff4d4f' : '#fbbf24';

      ctx.save();
      ctx.translate(s.x, s.y);

      // 0. Satellite X/Y Full-Battlefield Acquisition Laser Axes (crisp during tracking, fading once locked)
      const axisAlpha = isTracking ? 0.52 : isCalibrating ? Math.max(0.10, 0.38 * (1 - calProg * 0.8)) : 0;
      if (axisAlpha > 0.02) {
        ctx.save();
        ctx.strokeStyle = stageColor;
        ctx.globalAlpha = axisAlpha * 0.62;
        ctx.lineWidth = isTracking ? 1.5 : 1.1;
        ctx.setLineDash(isTracking ? [16, 10] : [8, 8]);
        ctx.beginPath();
        ctx.moveTo(-1600, 0); ctx.lineTo(-s.coreRadius * 0.55, 0);
        ctx.moveTo(s.coreRadius * 0.55, 0); ctx.lineTo(1600, 0);
        ctx.moveTo(0, -1400); ctx.lineTo(0, -s.coreRadius * 0.55);
        ctx.moveTo(0, s.coreRadius * 0.55); ctx.lineTo(0, 1400);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 1. Subtle ground danger tint (unified crimson core + amber outer — NEVER confuses with green heal / cyan shield!)
      const outerAlpha = isTracking ? 0.03 + 0.02 * (tTrack / Math.max(0.1, s.trackDuration)) : 0.06 + totalProg * 0.08;
      ctx.fillStyle = `rgba(245, 158, 11, ${outerAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, s.outerRadius, 0, Math.PI * 2);
      ctx.fill();

      const coreAlphaCenter = isTracking ? 0.12 : 0.20 + calProg * 0.14 + lockProg * 0.22 + impProg * 0.18;
      const coreGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, s.coreRadius * 1.06);
      coreGrad.addColorStop(0, `rgba(239, 68, 68, ${coreAlphaCenter.toFixed(3)})`);
      coreGrad.addColorStop(0.72, `rgba(220, 38, 38, ${(coreAlphaCenter * 0.52).toFixed(3)})`);
      coreGrad.addColorStop(1, 'rgba(185, 28, 28, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, s.coreRadius * 1.06, 0, Math.PI * 2);
      ctx.fill();

      // 2. Bespoke 3-Biome HD Reticle Texture (capped at 0.52 alpha once locked so tactical overlay stays crisp!)
      const spriteKey: SpriteKey = s.theme === 'cyber'
        ? 'hd_orbital_reticle_cyber'
        : s.theme === 'alien'
          ? 'hd_orbital_reticle_alien'
          : 'hd_orbital_reticle_industrial';
      const reticleSp = spriteRegistry.get(spriteKey);
      if (reticleSp) {
        const retScale = isTracking
          ? 1.18 - 0.12 * (tTrack / Math.max(0.1, s.trackDuration))
          : isCalibrating
            ? 1.06 - (s.calibrateStep / 3) * 0.06
            : 1.0;
        const size = s.outerRadius * 2.16 * retScale;
        ctx.save();
        ctx.rotate(rotPhase);
        ctx.globalAlpha = isTracking ? 0.44 : isLocked ? 0.52 : 0.58;
        ctx.drawImage(reticleSp, -size / 2, -size / 2, size, size);
        ctx.restore();

        if (isCalibrating) {
          const innerSize = s.coreRadius * (2.65 - calProg * 0.25);
          ctx.save();
          ctx.rotate(innerRotPhase);
          ctx.globalAlpha = 0.24 + calProg * 0.18;
          ctx.drawImage(reticleSp, -innerSize / 2, -innerSize / 2, innerSize, innerSize);
          ctx.restore();
        }
      }

      // 3. Gravitational Inward Suction Motes (trimmed to 16) & Ground Fissures during locked/implosion
      if (isLocked) {
        const moteCount = isImploding ? 16 : 12;
        const speed = isImploding ? 2.2 : 1.1;
        ctx.lineCap = 'round';
        for (let m = 0; m < moteCount; m += 1) {
          const ph = (nowSec * speed + m / moteCount + s.id * 0.13) % 1;
          const dist = s.outerRadius * (1 - ph * ph);
          const ang = m * 2.39996 + ph * (isImploding ? 1.4 : 0.5);
          const tail = dist + (isImploding ? 22 : 12) * (1 - ph * 0.6);
          ctx.strokeStyle = m % 3 === 0 ? '#ffffff' : m % 2 === 0 ? '#ff6b6b' : '#fbbf24';
          ctx.globalAlpha = Math.sin(ph * Math.PI) * (isImploding ? 0.88 : 0.52);
          ctx.lineWidth = isImploding ? 2.4 : 1.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * dist, Math.sin(ang) * dist);
          ctx.lineTo(Math.cos(ang) * tail, Math.sin(ang) * tail);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        const crackAlpha = (0.24 + lockProg * 0.45 + impProg * 0.22) * pulse;
        ctx.strokeStyle = isImploding ? '#fffbeb' : '#ff4d4f';
        ctx.globalAlpha = Math.min(0.92, crackAlpha);
        ctx.lineWidth = isImploding ? 2.4 : 1.5;
        for (let c = 0; c < 6; c += 1) {
          const a = c * (Math.PI / 3) + s.id * 0.5;
          const len = s.coreRadius * (0.35 + lockProg * 0.52);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a + 0.14) * len * 0.52, Math.sin(a + 0.14) * len * 0.52);
          ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Blinding singularity compression bloom in final implosion
      if (isImploding) {
        const singR = 14 + impProg * 36;
        const sg = ctx.createRadialGradient(0, 0, 2, 0, 0, singR);
        sg.addColorStop(0, '#ffffff');
        sg.addColorStop(0.45, '#ff4d4f');
        sg.addColorStop(1, 'rgba(255, 77, 79, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(0, 0, singR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  /**
   * Above-battle tactical reticle overlay (drawn ABOVE serpent/shields/explosions, BELOW HUD):
   * - Unified dark-outlined red lethal core ring (`92px`) + amber dashed outer ring (`188px`)
   * - Crisp mechanical calibration corner brackets, white converging timing arc, sky pilot lance
   * - Exact countdown (`扫描中` / `校准 1/3` / `锁定 1.8s` / `0.6s`, `IMPACT` ONLY on detonation!)
   * - Salvo sequence badge (`①②③`) + Live 3-State Head Defense Badge (`☠ 击穿` / `◐ 半伤` / `◆ 可格挡`)!
   */
  renderOrbitalReticlesOverlay(
    strikes: readonly OrbitalStrike[],
    headInfo: { x: number; y: number; defenseTier: 0 | 1 | 2 | 3 } | null,
    nowSec: number,
  ): void {
    if (strikes.length === 0) return;
    const ctx = this.ctx;
    const salvoIcons = ['①', '②', '③', '④'];
    let anyActiveThreat = false;

    for (const s of strikes) {
      if (s.elapsed < 0) continue;
      const calEnd = s.trackDuration + s.calibrateDuration;
      const lockEnd = calEnd + s.lockDuration;
      const fireAt = lockEnd + s.implosionDuration;

      // On firing: lethal red ring disappears IMMEDIATELY; show brief 0.28s IMPACT stamp only!
      if (s.phase === 'firing') {
        const fv = s.fireVisualSec ?? Math.max(0, s.elapsed - fireAt);
        if (fv < 0.28) {
          const a = 1 - fv / 0.28;
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.globalAlpha = a;
          ctx.font = '900 18px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.strokeStyle = '#0b101b';
          ctx.lineWidth = 5;
          ctx.strokeText('IMPACT!', 0, -s.coreRadius - 12);
          ctx.fillStyle = '#ffffff';
          ctx.fillText('IMPACT!', 0, -s.coreRadius - 12);
          ctx.restore();
        }
        continue;
      }

      anyActiveThreat = true;
      const isTracking = s.phase === 'tracking';
      const isCalibrating = s.phase === 'calibrating';
      const isLocked = s.phase === 'locked' || s.phase === 'implosion';
      const isImploding = s.phase === 'implosion';
      const remaining = Math.max(0, fireAt - s.elapsed);
      const calProg = isCalibrating ? Math.min(1, (s.elapsed - s.trackDuration) / Math.max(0.1, s.calibrateDuration)) : isLocked ? 1 : 0;
      const impProg = isImploding ? Math.min(1, (s.elapsed - lockEnd) / Math.max(0.1, s.implosionDuration)) : 0;
      const stepSpan = s.calibrateDuration / 3;
      const stepLocalT = isCalibrating ? ((s.elapsed - s.trackDuration) % Math.max(0.05, stepSpan)) : 1;
      const snapFlash = isCalibrating && stepLocalT < 0.16 ? 1 - stepLocalT / 0.16 : 0;

      ctx.save();
      ctx.translate(s.x, s.y);

      // 1. Exact Outer Shockwave Boundary (`r = 188px`, unified amber short-dash + dark backing)
      ctx.setLineDash([12, 9]);
      ctx.strokeStyle = 'rgba(11, 16, 27, 0.72)';
      ctx.lineWidth = isTracking ? 3.8 : 4.8;
      ctx.globalAlpha = isTracking ? 0.55 : 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, s.outerRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = isTracking ? 2.0 : 2.6;
      ctx.globalAlpha = isTracking ? 0.55 : 0.88;
      ctx.beginPath();
      ctx.arc(0, 0, s.outerRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // 2. Crisp White Converging Timing Ring (outerRadius -> coreRadius -> 0)
      if (!isTracking) {
        const sweepR = isImploding
          ? s.coreRadius * (1 - impProg * 0.88)
          : s.outerRadius - (s.outerRadius - s.coreRadius) * Math.min(1, (s.elapsed - s.trackDuration) / Math.max(0.1, s.calibrateDuration + s.lockDuration));
        ctx.strokeStyle = isImploding ? '#ffffff' : 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = isImploding ? 3.4 : 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(4, sweepR), 0, Math.PI * 2);
        ctx.stroke();
      }

      // 3. Exact Lethal Core Boundary (`r = 92px`, unified high-contrast crimson over heavy ink outline!)
      if (isTracking) ctx.setLineDash([8, 8]);
      ctx.strokeStyle = 'rgba(11, 16, 27, 0.88)';
      ctx.lineWidth = isLocked ? 6.6 : 5.0;
      ctx.globalAlpha = isTracking ? 0.65 : 0.96;
      ctx.beginPath();
      ctx.arc(0, 0, s.coreRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = isImploding ? '#fff1f2' : '#ff4d4f';
      ctx.lineWidth = isImploding ? 4.4 : isLocked ? 3.8 : 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, s.coreRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      // Inward danger chevrons on locked core so colorblind players immediately distinguish lethal core vs outer ring
      if (isLocked) {
        ctx.strokeStyle = '#ff4d4f';
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 8; k += 1) {
          const a = (k * Math.PI) / 4;
          const rOut = s.coreRadius - 1;
          const rIn = s.coreRadius - 9;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
          ctx.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
          ctx.stroke();
        }
      }

      // 4. 4-Corner Mechanical Calibration Brackets (snap inward step 1 -> 2 -> 3)
      const bracketDist = isTracking
        ? s.outerRadius * 0.86
        : isCalibrating
          ? s.coreRadius + (s.outerRadius * 0.72 - s.coreRadius) * (1 - s.calibrateStep / 3) + 10 + snapFlash * 8
          : s.coreRadius + (isImploding ? 4 * (1 - impProg) : 8);
      const bLen = isTracking ? 24 : 20;
      ctx.strokeStyle = snapFlash > 0.35 ? '#ffffff' : isLocked ? '#ff6b6b' : '#fde047';
      ctx.lineWidth = isLocked ? 3.4 : 2.6 + snapFlash * 1.4;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const bx = sx * bracketDist;
          const by = sy * bracketDist;
          ctx.beginPath();
          ctx.moveTo(bx - sx * bLen, by);
          ctx.lineTo(bx, by);
          ctx.lineTo(bx, by - sy * bLen);
          ctx.stroke();
        }
      }
      if (snapFlash > 0.05) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = snapFlash * 0.78;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, bracketDist + (1 - snapFlash) * 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 5. Sky-to-Ground Satellite Designator Pilot Wire
      if (!isTracking) {
        const wireW = isImploding ? 3.6 + impProg * 10 : isLocked ? 2.4 : 1.4 + snapFlash * 1.6;
        ctx.fillStyle = isImploding ? '#ffffff' : isLocked ? '#ff6b6b' : '#fde047';
        ctx.globalAlpha = isImploding ? 0.85 : isLocked ? 0.50 : 0.32 + snapFlash * 0.25;
        ctx.fillRect(-wireW * 0.5, -1400, wireW, 1400);
        ctx.globalAlpha = 1;
      }

      // 6. High-Contrast Countdown & Salvo Sequence Stamp (`① 锁定 1.6s`, `0.5s`!)
      const seqPrefix = s.salvoCount > 1 ? `${salvoIcons[s.salvoIndex] ?? ''} ` : '';
      const tag = isTracking
        ? `${seqPrefix}扫描中`
        : isCalibrating
          ? `${seqPrefix}校准 ${s.calibrateStep}/3 · ${remaining.toFixed(1)}s`
          : isImploding
            ? `${seqPrefix}${remaining.toFixed(2)}s`
            : `${seqPrefix}锁定 ${remaining.toFixed(1)}s`;
      const fontPx = isImploding ? 21 : isLocked ? 18 : 15;
      ctx.font = `900 ${fontPx}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0b101b';
      ctx.lineWidth = 5;
      const tagY = -s.coreRadius - 14;
      ctx.strokeText(tag, 0, tagY);
      ctx.fillStyle = isImploding ? '#ffffff' : isLocked ? '#ff6b6b' : '#fde047';
      ctx.fillText(tag, 0, tagY);

      ctx.restore();
    }

    // 7. Live 3-State Head Defense Indicator (`☠ 击穿` / `◐ 半伤` / `◆ 可格挡`) during active orbital threat!
    if (anyActiveThreat && headInfo) {
      const pulse = 0.86 + 0.14 * Math.sin(nowSec * 14);
      const tier = headInfo.defenseTier;
      const [label, fg, bg, border] = tier >= 3
        ? ['◆ 可格挡', '#a5f3fc', 'rgba(8, 47, 73, 0.88)', '#38bdf8']
        : tier === 2
          ? ['◐ 半伤', '#fde68a', 'rgba(69, 26, 3, 0.90)', '#f59e0b']
          : ['☠ 击穿', '#fecdd3', 'rgba(76, 5, 25, 0.92)', '#f43f5e'];
      ctx.save();
      ctx.translate(headInfo.x, headInfo.y - 46);
      ctx.globalAlpha = pulse;
      ctx.font = '900 13.5px system-ui, sans-serif';
      const w = Math.max(76, ctx.measureText(label).width + 18);
      const h = 24;
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect?.(-w / 2, -h / 2, w, h, 8) ?? ctx.rect(-w / 2, -h / 2, w, h);
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = fg;
      ctx.fillText(label, 0, 5);
      ctx.restore();
    }
  }

  /**
   * Above-serpent 3-Biome AAA Orbital Annihilation Plasma Pillar (`firing` phase, 1.05s spectacle, ZERO shadowBlur!):
   * - Independent `fireVisualSec` clock so hitstop NEVER stalls the detonation dark
   * - Balanced 4-layer plasma structure (controlled `lighter` alpha preserves orange/cyan sheath without whitewash!)
   * - TRUE downward kinetic ion torrent & descending 3D Mach compression collars slamming from orbit to ground!
   * - Rapidly narrows after 0.35s so combat readability recovers immediately!
   */
  renderOrbitalBeams(strikes: readonly OrbitalStrike[], nowSec: number): void {
    if (strikes.length === 0) return;
    const ctx = this.ctx;
    for (const s of strikes) {
      if (s.phase !== 'firing') continue;
      const fireAt = s.trackDuration + s.calibrateDuration + s.lockDuration + s.implosionDuration;
      const fireElapsed = Math.max(s.fireVisualSec ?? 0, Math.max(0, s.elapsed - fireAt));
      const u = Math.min(1, fireElapsed / Math.max(0.1, s.fireDuration));
      // Crisp 140ms peak blast -> smooth taper after 0.35s so battlefield recovers quickly!
      const fade = fireElapsed < 0.045
        ? fireElapsed / 0.045
        : fireElapsed < 0.14
          ? 1
          : Math.max(0, 1 - (fireElapsed - 0.14) / Math.max(0.1, s.fireDuration - 0.14));
      const slimFactor = fireElapsed < 0.14
        ? 1.08
        : fireElapsed < 0.35
          ? 1.08 - ((fireElapsed - 0.14) / 0.21) * 0.26
          : Math.max(0.22, 0.82 - ((fireElapsed - 0.35) / Math.max(0.1, s.fireDuration - 0.35)) * 0.60);
      const widthPulse = 1 + 0.06 * Math.sin(nowSec * 52 + s.id);
      const beamW = s.coreRadius * slimFactor * widthPulse;
      const skyH = 1520;

      const [outerCol, midCol, hotCol, accentArc] = s.theme === 'cyber'
        ? ['#a21caf', '#22d3ee', '#e0f2fe', '#f0abfc']
        : s.theme === 'alien'
          ? ['#7e22ce', '#22c55e', '#ecfccb', '#c084fc']
          : ['#dc2626', '#f97316', '#fef9c3', '#fde047'];

      ctx.save();
      ctx.translate(s.x, s.y);

      // 1. Source-over dark soot shock collar & rising ash clouds (grounds the column with crisp contrast!)
      ctx.globalAlpha = fade * 0.72;
      const darkRim = ctx.createRadialGradient(0, 0, s.coreRadius * 0.42, 0, 0, s.outerRadius * 1.06);
      darkRim.addColorStop(0, 'rgba(8, 10, 18, 0.70)');
      darkRim.addColorStop(0.55, 'rgba(15, 23, 42, 0.48)');
      darkRim.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = darkRim;
      ctx.beginPath();
      ctx.arc(0, 0, s.outerRadius * 1.06, 0, Math.PI * 2);
      ctx.fill();

      for (let sm = 0; sm < 8; sm += 1) {
        const ang = (sm * Math.PI * 2) / 8 + s.id * 0.4;
        const dist = s.coreRadius * 0.58 + u * s.outerRadius * 0.84;
        const sx = Math.cos(ang) * dist;
        const sy = Math.sin(ang) * dist - u * 34;
        ctx.fillStyle = `rgba(22, 28, 42, ${(0.38 * fade * (1 - u * 0.35)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 16 + u * 24, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Source-over structured colored plasma sheath (preserves deep crimson/orange/cyan body without whitewash!)
      const segs = 32;
      const traceColumn = (wScale: number, amp: number, freq: number, speed: number) => {
        ctx.beginPath();
        for (let i = 0; i <= segs; i += 1) {
          const t = i / segs;
          const py = -t * skyH;
          const baseFlare = t < 0.09 ? 1.28 - (t / 0.09) * 0.28 : 1.0;
          const ripple = Math.sin(t * freq + nowSec * speed + s.id) * amp;
          const px = -(beamW * wScale * baseFlare + ripple);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        for (let i = segs; i >= 0; i -= 1) {
          const t = i / segs;
          const py = -t * skyH;
          const baseFlare = t < 0.09 ? 1.28 - (t / 0.09) * 0.28 : 1.0;
          const ripple = Math.sin(t * freq + nowSec * speed + s.id + 2.1) * amp;
          const px = beamW * wScale * baseFlare + ripple;
          ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };

      const bodyGrad = ctx.createLinearGradient(-beamW * 1.25, 0, beamW * 1.25, 0);
      bodyGrad.addColorStop(0, 'rgba(0,0,0,0)');
      bodyGrad.addColorStop(0.18, outerCol);
      bodyGrad.addColorStop(0.5, midCol);
      bodyGrad.addColorStop(0.82, outerCol);
      bodyGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.72;
      ctx.fillStyle = bodyGrad;
      traceColumn(1.22, 6, 16, 42);

      // 3. Controlled `lighter` additive plasma highlights (tuned to keep orange/cyan mantle readable!)
      ctx.globalCompositeOperation = 'lighter';

      const drawWave = (progress: number, col: string, lw: number) => {
        if (progress <= 0 || progress >= 1) return;
        const r = s.coreRadius * 0.35 + (s.outerRadius * 1.18 - s.coreRadius * 0.35) * (1 - Math.pow(1 - progress, 2.2));
        const wa = (1 - progress) * fade;
        ctx.strokeStyle = col;
        ctx.globalAlpha = wa * 0.82;
        ctx.lineWidth = lw * (1 - progress * 0.65) + 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      };
      drawWave(u * 2.2, '#ffffff', 9);
      drawWave(u * 1.55, midCol, 14);

      // Restrained outer atmospheric ionization halo (0.30 alpha vs old 0.52)
      const haloGrad = ctx.createLinearGradient(-beamW * 1.95, 0, beamW * 1.95, 0);
      haloGrad.addColorStop(0, 'rgba(0,0,0,0)');
      haloGrad.addColorStop(0.28, outerCol);
      haloGrad.addColorStop(0.5, midCol);
      haloGrad.addColorStop(0.72, outerCol);
      haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.30;
      ctx.fillStyle = haloGrad;
      traceColumn(1.90, 9, 12, 32);

      // Energetic mid-mantle (0.66 alpha)
      const mantleGrad = ctx.createLinearGradient(-beamW * 1.12, 0, beamW * 1.12, 0);
      mantleGrad.addColorStop(0, 'rgba(0,0,0,0)');
      mantleGrad.addColorStop(0.25, midCol);
      mantleGrad.addColorStop(0.5, hotCol);
      mantleGrad.addColorStop(0.75, midCol);
      mantleGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.66;
      ctx.fillStyle = mantleGrad;
      traceColumn(1.06, 5, 18, 46);

      // Focused incandescent white-hot lance core (0.38 width, 0.82 after peak so sheath pops!)
      ctx.globalAlpha = fade * (fireElapsed < 0.14 ? 0.98 : 0.80);
      ctx.fillStyle = '#ffffff';
      traceColumn(0.38, 2.0, 26, 58);

      // 4. 12 High-Speed DOWNWARD-SLAMMING Orbital Ion Streaks (fixed downward phase: -skyH -> 0!)
      ctx.lineCap = 'round';
      for (let st = 0; st < 12; st += 1) {
        const lane = ((st * 37) % 13) / 12 * 2 - 1;
        const sx = lane * beamW * 1.04;
        const speed = 2100 + (st % 4) * 420;
        const yBot = -skyH + ((nowSec * speed + st * 193) % skyH);
        const len = 100 + (st % 4) * 42;
        ctx.strokeStyle = st % 3 === 0 ? '#ffffff' : st % 2 === 0 ? hotCol : midCol;
        ctx.globalAlpha = fade * (0.40 + (1 - Math.abs(lane)) * 0.42);
        ctx.lineWidth = st % 3 === 0 ? 2.8 : 1.8;
        ctx.beginPath();
        ctx.moveTo(sx, yBot);
        ctx.lineTo(sx, yBot - len);
        ctx.stroke();
      }

      // 5. Silky Double-Helix Plasma Ribbons (scrolling downward into ground zero!)
      for (let coil = 0; coil < 2; coil += 1) {
        const phaseOff = coil * Math.PI;
        ctx.beginPath();
        for (let i = 0; i <= 56; i += 1) {
          const t = i / 56;
          const py = -t * 1300;
          const flare = t < 0.08 ? 1.22 - (t / 0.08) * 0.22 : 1.0;
          const px = Math.sin(t * 14 + nowSec * 28 + phaseOff) * beamW * 1.12 * flare;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = coil === 0 ? midCol : accentArc;
        ctx.globalAlpha = fade * 0.46;
        ctx.lineWidth = 6.2;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = fade * 0.72;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // 6. 3 Crackling Branching Lightning Arcs discharging into crater rim
      const boltTick = Math.floor(nowSec * 22);
      for (let b = 0; b < 3; b += 1) {
        const seed = boltTick * 31 + b * 17 + s.id * 13;
        const side = b % 2 === 0 ? 1 : -1;
        const yStart = -((seed * 73) % 480) - 40;
        const xEnd = side * (beamW * 1.32 + ((seed * 29) % 68));
        const yEnd = Math.min(24, yStart + 135 + ((seed * 41) % 110));
        ctx.beginPath();
        ctx.moveTo(side * beamW * 0.45, yStart);
        const hops = 5;
        for (let h = 1; h <= hops; h += 1) {
          const f = h / hops;
          const jx = Math.sin(seed + h * 4.3) * 20 * (1 - f * 0.4);
          const jy = Math.cos(seed + h * 3.1) * 12;
          ctx.lineTo(side * beamW * 0.45 + (xEnd - side * beamW * 0.45) * f + jx, yStart + (yEnd - yStart) * f + jy);
        }
        ctx.strokeStyle = accentArc;
        ctx.globalAlpha = fade * 0.65;
        ctx.lineWidth = 3.6;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = fade * 0.88;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // 7. 3 TRUE DESCENDING 3D Mach Shock Collars (slamming downward from -1300 -> 0!)
      for (let k = 0; k < 3; k += 1) {
        const yOff = -1300 + ((nowSec * 1550 + k * 433) % 1300);
        const depthFade = Math.max(0.22, 1 - Math.abs(yOff) / 1300);
        ctx.strokeStyle = midCol;
        ctx.globalAlpha = fade * depthFade * 0.56;
        ctx.lineWidth = 8.5;
        ctx.beginPath();
        ctx.ellipse(0, yOff, beamW * 1.36, 19, 0, 0.06, Math.PI - 0.06);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = fade * depthFade * 0.85;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(0, yOff, beamW * 1.28, 16, 0, 0.14, Math.PI - 0.14);
        ctx.stroke();
      }

      // 8. Ground-Zero Boiling Plasma Cauldron (1.65× coreRadius — tight & readable!) + 140ms Anamorphic Lens Blade
      const impactR = s.coreRadius * (1.65 - u * 0.45);
      const impactGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, impactR);
      impactGrad.addColorStop(0, '#ffffff');
      impactGrad.addColorStop(0.22, hotCol);
      impactGrad.addColorStop(0.55, midCol);
      impactGrad.addColorStop(0.84, outerCol);
      impactGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.86;
      ctx.fillStyle = impactGrad;
      ctx.beginPath();
      ctx.arc(0, 0, impactR, 0, Math.PI * 2);
      ctx.fill();

      // Snappy 140ms anamorphic horizontal lens blade at detonation peak
      if (fireElapsed < 0.14) {
        const bladeFade = Math.max(0, 1 - fireElapsed / 0.14);
        ctx.globalAlpha = bladeFade * 0.82;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-s.outerRadius * 1.18, 0);
        ctx.quadraticCurveTo(0, -16 * bladeFade, s.outerRadius * 1.18, 0);
        ctx.quadraticCurveTo(0, 16 * bladeFade, -s.outerRadius * 1.18, 0);
        ctx.closePath();
        ctx.fill();
      }

      // Parabolic molten plasma spray streaks blasting outward from ground zero
      for (let p = 0; p < 16; p += 1) {
        const ang = (p * Math.PI * 2) / 16 + s.id * 0.7;
        const speedMult = 0.65 + (p % 5) * 0.18;
        const dist = s.coreRadius * 0.36 + u * s.outerRadius * 1.12 * speedMult;
        const lift = Math.sin(u * Math.PI) * (32 + (p % 3) * 16);
        const px = Math.cos(ang) * dist;
        const py = Math.sin(ang) * dist - lift;
        const tailLen = (20 + (p % 3) * 8) * fade + 5;
        ctx.strokeStyle = p % 3 === 0 ? '#ffffff' : p % 2 === 0 ? hotCol : accentArc;
        ctx.globalAlpha = fade * 0.86;
        ctx.lineWidth = p % 3 === 0 ? 3.0 * fade + 1 : 2.0 * fade + 0.8;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - Math.cos(ang) * tailLen, py - Math.sin(ang) * tailLen + 6);
        ctx.stroke();
      }

      ctx.restore();
    }
  }
}
