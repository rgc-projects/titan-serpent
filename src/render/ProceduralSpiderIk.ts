import type { BossPartKey, Enemy } from '../core/types';
import { spriteRegistry, type SpriteLike } from './SpriteRegistry';

export interface SpiderLegSpec {
  /** Hip socket in Boss local space (aligned to rot = boss.angle - PI/2, where +Y = forward). */
  hipX: number;
  hipY: number;
  /** Ideal resting foothold in Boss local space. */
  homeX: number;
  homeY: number;
  /** Upper segment length (Hip -> Knee). */
  femurLen: number;
  /** Lower segment length (Knee -> Foot). */
  tibiaLen: number;
  /** Alternating gait group (0 or 1: Hexapod tripod / Quadruped diagonal). */
  group: 0 | 1;
  /** Consistent 2D pole vector sign (+1 or -1) to keep knee arch natural & prevent flipping. */
  bendSign: 1 | -1;
  /** Extra upward pseudo-3D knee arch height in pixels. */
  kneeArch?: number;
  /** Optional destructible BossComponent key; if destroyed, this leg renders as a severed socket. */
  partKey?: BossPartKey;
}

export interface SpiderIkConfig {
  legs: readonly SpiderLegSpec[];
  stepThreshold: number;
  stepDuration: number;
  stepLiftPx: number;
  leadTimeSec: number;
  groupStaggerSec: number;
  maxSimultaneous?: number;
  organicJitterPx?: number;
  style: 'alien' | 'cyber';
  femurSprite: `hd_${string}`;
  tibiaSprite: `hd_${string}`;
  femurThickness: number;
  tibiaThickness: number;
  kneeCapRadius: number;
  footprintColor: string;
  footprintRimColor: string;
}

interface LegRuntime {
  footX: number;
  footY: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  stepT: number; // 1 = firmly planted on world ground; 0..1 = swinging through air
  lift: number;  // 0 on ground, peaks 1 at mid-step arc
  stepCount: number;
}

interface FootPrint {
  x: number;
  y: number;
  angle: number;
  age: number;
  maxAge: number;
  siege: boolean;
}

interface SpiderRigState {
  lastAnimPhase: number;
  lastBossX: number;
  lastBossY: number;
  sameGroupCooldown: number;
  bodyOffsetX: number;
  bodyOffsetY: number;
  bodyHeave: number;
  bodyScalePop: number;
  legs: LegRuntime[];
  footprints: FootPrint[];
}

export interface SpiderBodyMotion {
  /** Subtle world-space chassis offset from foot support & stomp weight-shift (in Boss unrotated frame). */
  offsetX: number;
  offsetY: number;
  /** Vertical bounce/heave offset from footsteps. */
  heaveY: number;
  /** Subtle scale pulse when heavy limbs slam down. */
  scalePulse: number;
  /** Fraction of legs currently mid-step (0..1). */
  airborneRatio: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(cur: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return cur;
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function toWorld(bossX: number, bossY: number, cosR: number, sinR: number, lx: number, ly: number): [number, number] {
  return [
    bossX + lx * cosR - ly * sinR,
    bossY + lx * sinR + ly * cosR,
  ];
}

/**
 * Analytical 2-Bone Inverse Kinematics solver (Law of Cosines).
 * Returns world-space knee position and safely clamped foot position so limbs never detach.
 */
export function solve2BoneIK(
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  l1: number,
  l2: number,
  bendSign: 1 | -1,
): { kx: number; ky: number; cfx: number; cfy: number } {
  const dx = fx - hx;
  const dy = fy - hy;
  const rawDist = Math.hypot(dx, dy);
  const minReach = Math.max(8, Math.abs(l1 - l2) + 4);
  const maxReach = (l1 + l2) * 0.992;
  const d = clamp(rawDist < 0.001 ? minReach : rawDist, minReach, maxReach);
  const baseAng = rawDist < 0.001 ? 0 : Math.atan2(dy, dx);

  const cosAlpha = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const hipAng = baseAng + bendSign * alpha;

  const kx = hx + Math.cos(hipAng) * l1;
  const ky = hy + Math.sin(hipAng) * l1;
  const cfx = hx + Math.cos(baseAng) * d;
  const cfy = hy + Math.sin(baseAng) * d;
  return { kx, ky, cfx, cfy };
}

/**
 * Reusable World-Space 2-Bone Procedural IK Crawler Engine (Factorio Spidertron × Rain World × Tachikoma style).
 *
 * Feet remain pinned to exact world coordinates while the Boss body advances/turns; legs lift one-by-one
 * in alternating tripod/diagonal gaits, arc upward off their ground shadow, and stomp down with world-space
 * footprint ripples and heavy chassis weight-shift heave.
 */
export class ProceduralSpiderIk {
  private readonly states = new Map<number, SpiderRigState>();

  /** Advance world-space foot targets, alternating gait scheduler, stomp footprints, and body heave. */
  update(boss: Enemy, cfg: SpiderIkConfig, spreadScale = 1, siegeMode = false): SpiderBodyMotion {
    const rot = boss.angle - Math.PI / 2;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const curPhase = boss.animPhase ?? 0;

    let st = this.states.get(boss.id);
    if (!st || st.legs.length !== cfg.legs.length) {
      const legs: LegRuntime[] = cfg.legs.map((spec) => {
        const [wx, wy] = toWorld(boss.x, boss.y, cosR, sinR, spec.homeX * spreadScale, spec.homeY * spreadScale);
        return { footX: wx, footY: wy, startX: wx, startY: wy, targetX: wx, targetY: wy, stepT: 1, lift: 0, stepCount: 0 };
      });
      st = {
        lastAnimPhase: curPhase,
        lastBossX: boss.x,
        lastBossY: boss.y,
        sameGroupCooldown: 0,
        bodyOffsetX: 0,
        bodyOffsetY: 0,
        bodyHeave: 0,
        bodyScalePop: 0,
        legs,
        footprints: [],
      };
      this.states.set(boss.id, st);
      if (this.states.size > 20) {
        const first = this.states.keys().next().value;
        if (first !== undefined) this.states.delete(first);
      }
      return { offsetX: 0, offsetY: 0, heaveY: 0, scalePulse: 0, airborneRatio: 0 };
    }

    const rawDt = curPhase - st.lastAnimPhase;
    const dt = rawDt >= 0 && rawDt < 0.25 ? rawDt : 0;
    st.lastAnimPhase = curPhase;

    // Detect Lab teleport / respawn jump and re-plant feet cleanly
    if (Math.hypot(boss.x - st.lastBossX, boss.y - st.lastBossY) > 220) {
      for (let i = 0; i < cfg.legs.length; i += 1) {
        const spec = cfg.legs[i];
        const [wx, wy] = toWorld(boss.x, boss.y, cosR, sinR, spec.homeX * spreadScale, spec.homeY * spreadScale);
        const leg = st.legs[i];
        leg.footX = wx; leg.footY = wy; leg.startX = wx; leg.startY = wy; leg.targetX = wx; leg.targetY = wy;
        leg.stepT = 1; leg.lift = 0;
      }
      st.footprints.length = 0;
    }
    st.lastBossX = boss.x;
    st.lastBossY = boss.y;

    if (st.sameGroupCooldown > 0) st.sameGroupCooldown = Math.max(0, st.sameGroupCooldown - dt);

    // 1. Advance active swinging legs & emit stomp footprints on landing
    let activeAirborne = 0;
    const groupBusy: [boolean, boolean] = [false, false];
    for (let i = 0; i < cfg.legs.length; i += 1) {
      const leg = st.legs[i];
      const spec = cfg.legs[i];
      if (leg.stepT < 1) {
        const prevT = leg.stepT;
        leg.stepT = Math.min(1, leg.stepT + dt / Math.max(0.08, cfg.stepDuration));
        // Ease-in-out with crisp stomp landing
        const t = leg.stepT;
        const u = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) * 0.5;
        leg.footX = leg.startX + (leg.targetX - leg.startX) * u;
        leg.footY = leg.startY + (leg.targetY - leg.startY) * u;
        leg.lift = Math.sin(Math.PI * t);

        if (prevT < 1 && leg.stepT >= 1) {
          leg.footX = leg.targetX;
          leg.footY = leg.targetY;
          leg.lift = 0;
          leg.stepCount += 1;
          // Heavy footstep stomp ripple & subtle chassis recoil!
          const [hx, hy] = toWorld(boss.x, boss.y, cosR, sinR, spec.hipX, spec.hipY);
          st.footprints.push({
            x: leg.footX,
            y: leg.footY,
            angle: Math.atan2(leg.footY - hy, leg.footX - hx),
            age: 0,
            maxAge: siegeMode ? 1.35 : 0.95,
            siege: siegeMode,
          });
          if (st.footprints.length > 26) st.footprints.shift();
          st.bodyHeave = Math.min(6.5, st.bodyHeave + (cfg.style === 'cyber' ? 3.2 : 2.6));
          st.bodyScalePop = Math.min(0.032, st.bodyScalePop + 0.016);
        } else {
          activeAirborne += 1;
          if (leg.stepT < 0.72) groupBusy[spec.group] = true;
        }
      }
    }

    // 2. Score planted legs by drift from ideal world-space home & trigger alternating gait steps
    const candidates: Array<{ idx: number; score: number; emergency: boolean; hx: number; hy: number; homeX: number; homeY: number }> = [];
    for (let i = 0; i < cfg.legs.length; i += 1) {
      const leg = st.legs[i];
      if (leg.stepT < 1) continue;
      const spec = cfg.legs[i];
      if (spec.partKey && boss.bossParts?.find((p) => p.key === spec.partKey)?.destroyed) continue;

      const [hx, hy] = toWorld(boss.x, boss.y, cosR, sinR, spec.hipX, spec.hipY);
      const [homeX, homeY] = toWorld(boss.x, boss.y, cosR, sinR, spec.homeX * spreadScale, spec.homeY * spreadScale);
      const homeDrift = Math.hypot(homeX - leg.footX, homeY - leg.footY);
      const hipDist = Math.hypot(leg.footX - hx, leg.footY - hy);
      const maxReach = (spec.femurLen + spec.tibiaLen) * 0.94;
      const overStretched = hipDist > maxReach || hipDist < Math.max(22, Math.abs(spec.femurLen - spec.tibiaLen) + 12);
      const emergency = overStretched || homeDrift > cfg.stepThreshold * 1.78;
      const score = emergency ? 2.5 + homeDrift / Math.max(1, cfg.stepThreshold) : homeDrift / Math.max(1, cfg.stepThreshold);

      if (score >= 1.0) {
        candidates.push({ idx: i, score, emergency, hx, hy, homeX, homeY });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const maxAir = cfg.maxSimultaneous ?? Math.max(1, Math.floor(cfg.legs.length / 2));

    for (const c of candidates) {
      const spec = cfg.legs[c.idx];
      const oppGroup: 0 | 1 = spec.group === 0 ? 1 : 0;
      if (!c.emergency) {
        if (groupBusy[oppGroup]) continue;
        if (activeAirborne >= maxAir) continue;
        if (st.sameGroupCooldown > 0) continue;
      }

      const leg = st.legs[c.idx];
      leg.startX = leg.footX;
      leg.startY = leg.footY;

      // Predict foothold ahead of body velocity (Factorio Spidertron lead-ahead!)
      let leadX = boss.vx * cfg.leadTimeSec;
      let leadY = boss.vy * cfg.leadTimeSec;
      const leadMag = Math.hypot(leadX, leadY);
      const maxLead = cfg.stepThreshold * 0.88;
      if (leadMag > maxLead && leadMag > 0.001) {
        leadX = (leadX / leadMag) * maxLead;
        leadY = (leadY / leadMag) * maxLead;
      }

      const jitter = cfg.organicJitterPx ?? 0;
      const jSeed = boss.id * 17 + c.idx * 31 + leg.stepCount * 13;
      const jx = jitter > 0 ? Math.sin(jSeed * 1.7) * jitter : 0;
      const jy = jitter > 0 ? Math.cos(jSeed * 2.3) * jitter : 0;

      let tx = c.homeX + leadX + jx;
      let ty = c.homeY + leadY + jy;
      // Keep foothold safely inside ergonomic reach radius of the hip socket
      const hdx = tx - c.hx;
      const hdy = ty - c.hy;
      const hd = Math.hypot(hdx, hdy);
      const safeMax = (spec.femurLen + spec.tibiaLen) * 0.90;
      if (hd > safeMax && hd > 0.001) {
        tx = c.hx + (hdx / hd) * safeMax;
        ty = c.hy + (hdy / hd) * safeMax;
      }

      leg.targetX = tx;
      leg.targetY = ty;
      leg.stepT = 0;
      leg.lift = 0;
      activeAirborne += 1;
      groupBusy[spec.group] = true;
      st.sameGroupCooldown = cfg.groupStaggerSec;
    }

    // 3. Age world-space footprints
    for (let i = st.footprints.length - 1; i >= 0; i -= 1) {
      st.footprints[i].age += dt;
      if (st.footprints[i].age >= st.footprints[i].maxAge) st.footprints.splice(i, 1);
    }

    // 4. Subtle chassis weight-shift toward center of planted feet + damped footstep heave
    let sumX = 0;
    let sumY = 0;
    let planted = 0;
    for (let i = 0; i < cfg.legs.length; i += 1) {
      const leg = st.legs[i];
      if (leg.stepT >= 1) {
        sumX += leg.footX - boss.x;
        sumY += leg.footY - boss.y;
        planted += 1;
      }
    }
    const wantOffX = planted > 0 ? clamp((sumX / planted) * 0.14, -8, 8) : 0;
    const wantOffY = planted > 0 ? clamp((sumY / planted) * 0.14, -8, 8) : 0;
    st.bodyOffsetX = damp(st.bodyOffsetX, wantOffX, 7.0, dt);
    st.bodyOffsetY = damp(st.bodyOffsetY, wantOffY, 7.0, dt);
    st.bodyHeave = damp(st.bodyHeave, 0, 12.0, dt);
    st.bodyScalePop = damp(st.bodyScalePop, 0, 11.0, dt);

    return {
      offsetX: st.bodyOffsetX,
      offsetY: st.bodyOffsetY,
      heaveY: st.bodyHeave,
      scalePulse: st.bodyScalePop,
      airborneRatio: activeAirborne / Math.max(1, cfg.legs.length),
    };
  }

  /**
   * Render world-space footprints, ground shadows, and articulated 2-bone HD spider/mech legs.
   * Assumes canvas origin (0, 0) is currently translated to (boss.x, boss.y) in UNROTATED world space!
   */
  render(
    ctx: CanvasRenderingContext2D,
    boss: Enemy,
    cfg: SpiderIkConfig,
    time: number,
    siegeMode = false,
  ): void {
    const st = this.states.get(boss.id);
    if (!st) return;

    const rot = boss.angle - Math.PI / 2;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);

    // 1. World-space lingering footprints / stomp impact ripples on ground
    for (const fp of st.footprints) {
      const p = fp.age / Math.max(0.01, fp.maxAge);
      const a = (1 - p) * (1 - p);
      const lx = fp.x - boss.x;
      const ly = fp.y - boss.y;
      ctx.save();
      ctx.translate(lx, ly);
      if (cfg.style === 'alien') {
        // Heavy bio-creep claw imprint + slow expanding spore shock-dust ring
        ctx.fillStyle = `rgba(34, 197, 94, ${(0.28 * a).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(0, 0, 12 + p * 18, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(134, 239, 172, ${(0.56 * a).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(0, 0, 14 + p * 30, 0, Math.PI * 2); ctx.stroke();
      } else {
        // Heavy hydraulic pillar stomp shock-ring + clamp flash
        ctx.strokeStyle = `rgba(56, 232, 255, ${(0.68 * a).toFixed(3)})`;
        ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.arc(0, 0, 15 + p * 32, 0, Math.PI * 2); ctx.stroke();
        if (p < 0.35) {
          ctx.fillStyle = `rgba(244, 84, 216, ${(0.45 * (1 - p / 0.35)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }

    // Pre-solve 2-bone IK for all alive legs
    const solved: Array<{
      idx: number;
      spec: SpiderLegSpec;
      leg: LegRuntime;
      hx: number; hy: number;
      kx: number; ky: number;
      fx: number; fy: number;
    }> = [];

    for (let i = 0; i < cfg.legs.length; i += 1) {
      const spec = cfg.legs[i];
      const leg = st.legs[i];
      if (!leg) continue;
      if (spec.partKey && boss.bossParts?.find((p) => p.key === spec.partKey)?.destroyed) continue;
      const [whx, why] = toWorld(boss.x, boss.y, cosR, sinR, spec.hipX, spec.hipY);
      const ik = solve2BoneIK(whx, why, leg.footX, leg.footY, spec.femurLen, spec.tibiaLen, spec.bendSign);
      solved.push({
        idx: i,
        spec,
        leg,
        hx: whx - boss.x + st.bodyOffsetX,
        hy: why - boss.y + st.bodyOffsetY,
        kx: ik.kx - boss.x,
        ky: ik.ky - boss.y,
        fx: ik.cfx - boss.x,
        fy: ik.cfy - boss.y,
      });
    }

    // 2. Ground shadow pass (stays flat on floor so lifted legs visibly separate from their shadow!)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of solved) {
      const shA = 0.42 - s.leg.lift * 0.16;
      ctx.strokeStyle = `rgba(8, 12, 24, ${shA.toFixed(3)})`;
      ctx.lineWidth = cfg.femurThickness * 0.44;
      ctx.beginPath();
      ctx.moveTo(s.hx + 8, s.hy + 12);
      ctx.lineTo(s.kx + 8, s.ky + 12);
      ctx.lineTo(s.fx + 6, s.fy + 10);
      ctx.stroke();

      // Ground contact foot shadow oval
      ctx.fillStyle = `rgba(6, 10, 22, ${(0.52 - s.leg.lift * 0.24).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(s.fx + 4, s.fy + 6, 11 + s.leg.lift * 4, 7 + s.leg.lift * 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Siege anchor lock-clamp ring beneath planted feet
      if (siegeMode && s.leg.stepT >= 1) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 9 + s.idx);
        ctx.strokeStyle = cfg.style === 'cyber'
          ? `rgba(56, 232, 255, ${(0.72 * pulse).toFixed(3)})`
          : `rgba(74, 222, 128, ${(0.68 * pulse).toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(s.fx, s.fy, 15 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 3. Articulated 2-Bone HD Sprite Pass (Tibia -> Femur -> Armored Knee Joint Cap)
    const femurSp = spriteRegistry.get(cfg.femurSprite);
    const tibiaSp = spriteRegistry.get(cfg.tibiaSprite);

    for (const s of solved) {
      const lift = s.leg.lift;
      const footLiftY = lift * cfg.stepLiftPx;
      const kneeArch = (s.spec.kneeArch ?? 12) + lift * cfg.stepLiftPx * 0.78;
      const liftScale = 1 + lift * 0.16;

      const visHx = s.hx;
      const visHy = s.hy + st.bodyHeave * 0.35;
      const visKx = s.kx;
      const visKy = s.ky - kneeArch;
      const visFx = s.fx;
      const visFy = s.fy - footLiftY;

      // Draw Lower Leg (Tibia + Claw/Foot): kneeVis -> footVis
      if (tibiaSp) {
        this.drawBoneSprite(ctx, tibiaSp, visKx, visKy, visFx, visFy, cfg.tibiaThickness * liftScale, s.spec.bendSign < 0);
      }

      // Draw Upper Leg (Femur): hipVis -> kneeVis
      if (femurSp) {
        this.drawBoneSprite(ctx, femurSp, visHx, visHy, visKx, visKy, cfg.femurThickness * (1 + lift * 0.1), s.spec.bendSign < 0);
      }

      // Draw Armored Recessed Joint Socket & Subtle Bevel (lets hand-painted knee hub shine without flat circle sticker!)
      this.drawKneeCap(ctx, visKx, visKy, cfg.kneeCapRadius * (1 + lift * 0.08), cfg.style, lift, time + s.idx);
    }
  }

  private drawBoneSprite(
    ctx: CanvasRenderingContext2D,
    sp: CanvasImageSource & SpriteLike,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness: number,
    flipY: boolean,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.max(10, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    // Horizontal sprites span proximal joint (~11% from left) to distal joint (~89% from left)
    const drawW = len / 0.78;
    const drawH = thickness;
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(ang);
    if (flipY) ctx.scale(1, -1);
    ctx.drawImage(sp, -drawW * 0.11, -drawH * 0.50, drawW, drawH);
    ctx.restore();
  }

  private drawKneeCap(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    style: 'alien' | 'cyber',
    lift: number,
    phase: number,
  ): void {
    // Subtle dark recessed collar + soft energy pulse ONLY (never covers the hand-painted knee armor with a bright dot!)
    ctx.save();
    ctx.translate(x, y);
    const glow = 0.22 + 0.16 * Math.sin(phase * 3.5) + lift * 0.2;
    ctx.fillStyle = style === 'alien'
      ? `rgba(74, 222, 128, ${Math.min(0.45, glow).toFixed(3)})`
      : `rgba(56, 232, 255, ${Math.min(0.48, glow).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
