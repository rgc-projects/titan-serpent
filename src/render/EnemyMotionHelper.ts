import type { Enemy } from '../core/types';
import type { SpriteLike } from './SpriteRegistry';

export interface EnemyMotionState {
  lastAnimPhase: number;
  lastAngle: number;
  lastSeenTime: number;
  /** Displacement-coupled stride phase (advances strictly with real ground travel!). */
  distPhase: number;
  /** Smooth [0..1] movement weight for leg/foot gait amplitude. */
  moveBlend: number;
  /** Smoothed [-1..1] aircraft banking roll derived from turn angular velocity. */
  bank: number;
  /** Smooth recoil spring offset for juicy mechanical/bio kickback. */
  smoothRecoil: number;
  /** Brief [0..1] volume-preserving impact squash when hitFlash triggers. */
  hitSquash: number;
  /** Track previous hitFlash to catch fresh hit impulses cleanly. */
  prevHitFlash: number;
}

interface GroundDustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  radius: number;
  color: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(cur: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return cur;
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function wrapAngleDiff(target: number, prev: number): number {
  return ((target - prev + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
}

/**
 * Lightweight, zero-GC procedural motion & secondary-animation helper for all 36 non-Boss mobs.
 * Provides:
 * - Displacement-coupled stride integration (bugs & mechs never skate in place!)
 * - Angular-velocity-driven 2.5D aircraft Wing Banking
 * - Volume-preserving Squash & Stretch (breathing, recoil, hit-impact bounce)
 * - Shared hand-painted Alien scuttling legs, Alien high-frequency fluttering wings, Cyber hover glow
 * - LOD-capped lightweight ground dust / spore puffs
 */
export class EnemyMotionHelper {
  private readonly states = new Map<number, EnemyMotionState>();
  private readonly dust: GroundDustPuff[] = [];
  private lastPruneTime = 0;

  step(e: Enemy, time: number, allowDust = true, dustColor = 'rgba(180, 174, 160, 0.42)'): EnemyMotionState {
    const curPhase = e.animPhase ?? time;
    let st = this.states.get(e.id);
    if (!st) {
      st = {
        lastAnimPhase: curPhase,
        lastAngle: e.bodyAngle ?? e.angle,
        lastSeenTime: time,
        distPhase: (e.id * 1.73) % (Math.PI * 2),
        moveBlend: 0,
        bank: 0,
        smoothRecoil: 0,
        hitSquash: 0,
        prevHitFlash: 0,
      };
      this.states.set(e.id, st);
    }

    const rawDt = curPhase - st.lastAnimPhase;
    const dt = rawDt >= 0 && rawDt < 0.25 ? rawDt : 0;
    st.lastAnimPhase = curPhase;
    st.lastSeenTime = time;

    const spd = Math.hypot(e.vx, e.vy);
    const wantMove = clamp(spd / 45, 0, 1);
    st.moveBlend = damp(st.moveBlend, wantMove, 8.0, dt);

    // Displacement-coupled gait accumulation (fast tiny bugs scuttle briskly; heavy units step deliberately)
    const strideScale = e.radius > 28 ? 0.14 : 0.23;
    st.distPhase += spd * dt * strideScale;

    // Aircraft / vehicle banking derived from turning angular velocity
    const curAng = e.bodyAngle ?? e.angle;
    if (dt > 0.0001) {
      const angVel = wrapAngleDiff(curAng, st.lastAngle) / dt;
      const wantBank = clamp(angVel * 0.48, -1, 1);
      st.bank = damp(st.bank, wantBank, 7.5, dt);
    } else {
      st.bank = damp(st.bank, 0, 5.0, dt);
    }
    st.lastAngle = curAng;

    st.smoothRecoil = damp(st.smoothRecoil, e.recoil, 16.0, dt);

    // Trigger juicy impact squash when a fresh hitFlash arrives!
    if (e.hitFlash > st.prevHitFlash + 0.015) {
      st.hitSquash = 1.0;
    } else {
      st.hitSquash = damp(st.hitSquash, 0, 18.0, dt);
    }
    st.prevHitFlash = e.hitFlash;

    // Lightweight LOD-throttled ground dust / spore trail behind moving ground vehicles/beasts
    if (allowDust && dt > 0 && spd > 28 && this.dust.length < 44) {
      const prevBeat = Math.floor((st.distPhase - spd * dt * strideScale) / Math.PI);
      const curBeat = Math.floor(st.distPhase / Math.PI);
      if (curBeat !== prevBeat) {
        const backX = -Math.cos(curAng) * (e.radius * 0.65);
        const backY = -Math.sin(curAng) * (e.radius * 0.65);
        this.dust.push({
          x: e.x + backX + (((e.id + curBeat) % 3) - 1) * 6,
          y: e.y + backY + (((e.id * 3 + curBeat) % 3) - 1) * 6,
          vx: -e.vx * 0.12,
          vy: -e.vy * 0.12,
          age: 0,
          maxAge: 0.46,
          radius: Math.max(4.5, e.radius * 0.24),
          color: dustColor,
        });
      }
    }

    // Periodic lazy prune of dead enemy IDs so the map stays compact
    if (time - this.lastPruneTime > 2.5) {
      this.lastPruneTime = time;
      for (const [id, entry] of this.states) {
        if (time - entry.lastSeenTime > 3.0) this.states.delete(id);
      }
    }

    return st;
  }

  /** Step & draw pooled world-space ground dust / spore footsteps under ground units. */
  renderGroundDust(ctx: CanvasRenderingContext2D, dt: number, left: number, right: number, top: number, bottom: number): void {
    const safeDt = dt > 0 && dt < 0.15 ? dt : 0;
    for (let i = this.dust.length - 1; i >= 0; i -= 1) {
      const p = this.dust[i];
      p.age += safeDt;
      if (p.age >= p.maxAge) {
        this.dust.splice(i, 1);
        continue;
      }
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      if (p.x < left - 40 || p.x > right + 40 || p.y < top - 40 || p.y > bottom + 40) continue;
      const t = p.age / p.maxAge;
      const a = (1 - t) * (1 - t);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * (0.7 + t * 0.9), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /** Volume-preserving squash & stretch helper (scaleX * scaleY === 1). */
  applySquash(ctx: CanvasRenderingContext2D, scaleX: number): void {
    const sx = clamp(scaleX, 0.78, 1.26);
    ctx.scale(sx, 1 / sx);
  }

  /** Crisp zero-shadowBlur hit-flash feedback ring + bright impact glint when e.hitFlash > 0. */
  drawHitFeedback(ctx: CanvasRenderingContext2D, radius: number, hitFlash: number, color = '#fffbeb'): void {
    if (hitFlash <= 0.01) return;
    const a = clamp(hitFlash * 5.2, 0, 0.85);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = a;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius * (0.92 + (1 - a) * 0.22), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.globalAlpha = a * 0.26;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Compact, stout hand-painted alternating scuttling chitin legs for Alien ground insects!
   * Mounted neatly along the left/right carapace flanks in body-aligned local space (+X = forward).
   */
  drawAlienCrawlLegs(
    ctx: CanvasRenderingContext2D,
    legSp: (CanvasImageSource & SpriteLike) | null,
    pairs: 2 | 3,
    distPhase: number,
    moveBlend: number,
    spreadX: number,
    flankY: number,
    legLen: number,
    time: number,
    id: number,
  ): void {
    if (!legSp) return;
    const aspect = legSp.height / Math.max(1, legSp.width);
    const legH = legLen * aspect;
    const xSlots = pairs === 3 ? [spreadX, 0, -spreadX] : [spreadX * 0.72, -spreadX * 0.72];

    for (let p = 0; p < xSlots.length; p += 1) {
      const lx = xSlots[p];
      // Natural insect fanning angle: front pair angles slightly forward, rear pair slightly back
      const fanOffset = pairs === 3 ? (1 - p) * 0.28 : (p === 0 ? 0.22 : -0.24);

      for (const side of [-1, 1] as const) {
        // Alternating tripod / diagonal phase so opposite sides never row in unison!
        const phase = distPhase + p * 2.15 + (side === 1 ? Math.PI : 0) + (p % 2) * Math.PI;
        const scuttle = Math.sin(phase) * (0.28 * moveBlend) + Math.sin(time * 4.5 + id + p) * 0.04 * (1 - moveBlend);
        const reach = 1 + Math.cos(phase) * 0.09 * moveBlend;
        // Point leg cleanly outward along +/-Y in +X-forward body space
        const baseOutAng = side * (Math.PI * 0.5 - fanOffset);
        const rot = baseOutAng + side * scuttle;

        ctx.save();
        ctx.translate(lx, side * flankY);
        ctx.rotate(rot);
        if (side < 0) ctx.scale(1, -1);
        ctx.drawImage(legSp, -legLen * 0.14, -legH * 0.5, legLen * reach, legH);
        ctx.restore();
      }
    }
  }

  /**
   * High-frequency translucent insect wing flutter with motion-blur ghost layer for Alien flyers!
   * Mounted in +X-forward flyer space; wings sweep outward along +/-Y.
   */
  drawAlienFlutterWings(
    ctx: CanvasRenderingContext2D,
    wingSp: (CanvasImageSource & SpriteLike) | null,
    wingLen: number,
    rootX: number,
    rootY: number,
    time: number,
    id: number,
    freq = 36,
    doublePair = false,
  ): void {
    if (!wingSp) return;
    const aspect = wingSp.height / Math.max(1, wingSp.width);
    const wingH = wingLen * aspect;
    const pairs = doublePair ? [0, 1] : [0];

    for (const pairIdx of pairs) {
      const rx = rootX - pairIdx * (wingLen * 0.22);
      const len = pairIdx === 0 ? wingLen : wingLen * 0.78;
      const h = len * aspect;
      const baseSweep = pairIdx === 0 ? 1.82 : 2.12; // Swept back gracefully behind wing root

      for (const side of [-1, 1] as const) {
        const ph = time * freq + id * 1.9 + pairIdx * 1.3;
        const flap = Math.sin(ph);
        const ghostFlap = Math.sin(ph - 0.75);

        // Pass 1: Translucent high-speed wingbeat motion-blur ghost
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.translate(rx, side * rootY);
        ctx.rotate(side * (baseSweep + ghostFlap * 0.24));
        ctx.scale(1, (side < 0 ? -1 : 1) * (0.72 + 0.26 * Math.abs(ghostFlap)));
        ctx.drawImage(wingSp, -len * 0.10, -h * 0.5, len, h);
        ctx.restore();

        // Pass 2: Primary crisp translucent vibrating wing
        ctx.save();
        ctx.globalAlpha = 0.86;
        ctx.translate(rx, side * rootY);
        ctx.rotate(side * (baseSweep + flap * 0.24));
        ctx.scale(1, (side < 0 ? -1 : 1) * (0.76 + 0.24 * Math.abs(flap)));
        ctx.drawImage(wingSp, -len * 0.10, -h * 0.5, len, h);
        ctx.restore();
      }
    }
  }

  /** Anti-gravity neon magnetic hover ring under Cyber vehicles. */
  drawCyberHoverGlow(ctx: CanvasRenderingContext2D, radius: number, time: number, id: number, magentaAccent = false): void {
    const pulse = 0.55 + 0.45 * Math.sin(time * 6.5 + id * 1.3);
    const r = radius * (1.04 + pulse * 0.08);
    const g = ctx.createRadialGradient(0, 0, radius * 0.25, 0, 0, r);
    g.addColorStop(0, magentaAccent ? `rgba(244, 84, 216, ${(0.28 * pulse).toFixed(3)})` : `rgba(56, 232, 255, ${(0.28 * pulse).toFixed(3)})`);
    g.addColorStop(0.7, `rgba(56, 232, 255, ${(0.18 * pulse).toFixed(3)})`);
    g.addColorStop(1, 'rgba(56, 232, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
}
