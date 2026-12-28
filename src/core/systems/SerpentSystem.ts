import type { OrbitalPose } from '../save';
import { activateDome, covers, orbitalPower } from './ShieldDomes';
import { ORBITAL_BALANCE, orbitalSegmentDestructionCap } from './OrbitalTargeting';
import { START_CHAIN } from '../data/armory';
import type { TypedEventBus } from '@rgc/game-kit/core';
import { CYBER_BOOST_MULTIPLIER, isOnBoostLane } from '../data/biomes';
import { capIncomingDamage, computeShieldDamage } from '../data/difficulty';
import { SERPENTS, type SerpentId } from '../data/serpents';
import { computeHeadBaseHp, tickTimer } from '../data/survival';
import { MergeHintCache } from './MergeHintCache';
import { findNextMerge, type SegmentSeed } from './MergeResolver';
import { SpineTrail } from './SpineTrail';
import { HEAD_RADIUS, JOINT_GAP, TIER_RADIUS, bestShieldGap } from './ShieldFormation';
import { getWeaponSpec, TIER_SEGMENT_HP } from '../data/weapons';
import type { ActiveShieldDome, PersonalShieldSource, CoreColor, CoreEventMap, CoreTier, MergePreview, OrbitalStrike, QuickDockPolicy, SerpentSegment, SteeringInput, ThemeId } from '../types';
import { CITY_BOUNDS, WORLD_HEIGHT, WORLD_WIDTH } from '../types';

export type { SegmentSeed } from './MergeResolver';
export interface InsertResult { index: number; merged: number; mixed: number; chainDepth: number; }

export { TIER_RADIUS } from './ShieldFormation';
export const MAX_SEGMENTS = 200;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class SerpentSystem {
  headX = WORLD_WIDTH * 0.5;
  headY = WORLD_HEIGHT * 0.54;
  headAngle = -Math.PI / 2;
  headRadius = HEAD_RADIUS;
  headCoreHp = 180;
  headCoreMaxHp = 180;
  headShieldHp = 0;
  headShieldTimer = 0;
  headShieldHitTimer = 0;
  headShieldHitAngle = 0;
  headRepairLock = 0;
  headHealSuppressTimer = 0;
  headRegenPool = 0;
  headRegenTimer = 0;
  healSuppressRatio = 0.55;
  headBiteTimer = 0;
  headJawOpen = 0.08;
  headBreathCooldown = 2.4;
  headBreathCharge = 0;
  headBreathActive = 0;
  boostTimer = 0;
  boostCooldown = 0;
  readonly boostDuration = 2.4;
  get boostMaxCooldown(): number { return 10 + SERPENTS[this.activeSerpent].boostCooldownDelta; }
  private serpentId: SerpentId = 'industrial';
  get activeSerpent(): SerpentId { return this.serpentId; }
  set activeSerpent(id: SerpentId) {
    this.serpentId = id;
    this.syncHeadHealth();
  }
  headBaseHp = 180;
  reviveGrace = 0;
  colorMixUnlocked = true;
  armorHpMult = 1;
  forgeTechEnabled = false;
  declare devInvincible?: boolean;
  segments: SerpentSegment[] = [];

  private nextId = 1;
  combatTime = 0;
  overdriveTimer = 0;
  get offenseFireRate(): number { return this.overdriveTimer > 0 ? 1.35 : 1; }

  activateOverdrive(): void {
    this.overdriveTimer = 8;
    this.events?.emit('serpent:overdrive', { duration: this.overdriveTimer, fireRateMult: this.offenseFireRate });
  }

  private forgeShieldCooldown = 0;
  private readonly trail = new SpineTrail();
  private readonly ahead = { x: 0, y: 0 };
  private readonly behind = { x: 0, y: 0 };
  private readonly hints = new MergeHintCache(MAX_SEGMENTS);
  get chainRevision(): number { return this.hints.chainRevision; }
  get damageRevision(): number { return this.hints.damageRevision; }
  private detached: { segment: SerpentSegment; originalIndex: number } | null = null;
  private baseDistances: number[] = [];
  private currentDistances: number[] = [];
  private partingGapIndex: number | null = null;
  private partingOpenPx = 0;
  private partingVel = 0;
  private partingTargetPx = 0;
  private lastOrbitalSalvoId = -1;
  private salvoHeadCoreResolved = false;
  private salvoHeadHitInSalvo = false;
  private salvoBodyCoreDestroyed = 0;
  private salvoShockGraceTimer = 0;
  private orbitalAvoidHoldTimer = 0;
  private orbitalAvoidHeading = 0;

  constructor(private readonly events?: TypedEventBus<CoreEventMap>, initial?: SegmentSeed[]) {
    this.reset(initial);
  }

  get isBoosting(): boolean { return this.boostTimer > 0; }

  setForgeTechEnabled(enabled: boolean): void {
    this.forgeTechEnabled = enabled;
  }

  reset(initial: SegmentSeed[] = START_CHAIN): void {
    this.nextId = 1;
    this.combatTime = 0;
    this.overdriveTimer = 0;
    this.forgeShieldCooldown = 0;
    this.headX = WORLD_WIDTH * 0.5;
    this.headY = WORLD_HEIGHT * 0.54;
    this.headAngle = -Math.PI / 2;
    this.reviveGrace = 0;
    this.headShieldHp = 0;
    this.headShieldTimer = 0;
    this.headShieldHitTimer = 0;
    this.headShieldHitAngle = 0;
    this.headRepairLock = 0;
    this.headHealSuppressTimer = 0;
    this.headRegenPool = this.headRegenTimer = 0;
    this.headBiteTimer = 0;
    this.headJawOpen = 0.08;
    this.headBreathCooldown = 1.25;
    this.headBreathCharge = 0;
    this.headBreathActive = 0;
    this.boostTimer = 0;
    this.boostCooldown = 0;
    this.detached = null;
    this.partingGapIndex = null;
    this.partingOpenPx = 0;
    this.partingVel = 0;
    this.partingTargetPx = 0;
    this.lastOrbitalSalvoId = -1;
    this.salvoHeadCoreResolved = false;
    this.salvoHeadHitInSalvo = false;
    this.salvoBodyCoreDestroyed = 0;
    this.salvoShockGraceTimer = 0;
    this.orbitalAvoidHoldTimer = 0;
    this.orbitalAvoidHeading = -Math.PI / 2;

    this.trail.reset(this.headX, this.headY, this.headAngle);
    const initChain = initial.slice(0, MAX_SEGMENTS);
    this.segments = initChain.map((seed, idx) => this.createSegment(seed.color, seed.tier, idx));
    this.chainChanged();
    this.positionSegmentsAlongTrail();
  }

  private syncHeadHealth(): void {
    this.headBaseHp = computeHeadBaseHp(this.segments, this.detached?.segment);
    const next = Math.round(this.headBaseHp * this.armorHpMult * SERPENTS[this.activeSerpent].headHpMult);
    if (next !== this.headCoreMaxHp) {
      this.headCoreHp = (this.headCoreHp / this.headCoreMaxHp) * next;
      this.headCoreMaxHp = next;
      this.headRegenPool = Math.min(this.headRegenPool, next * SERPENTS.alien.green.maxRatio);
    }
  }

  private chainChanged(): void {
    this.hints.chainChanged();
    this.syncHeadHealth();
  }

  activateBoost(): boolean {
    if (this.boostTimer > 0 || this.boostCooldown > 0) return false;
    this.boostTimer = this.boostDuration;
    this.boostCooldown = this.boostMaxCooldown;
    return true;
  }

  update(dt: number, input?: SteeringInput, theme: ThemeId = 'industrial'): void {
    if (dt <= 0) return;
    this.combatTime += dt;
    this.overdriveTimer = tickTimer(this.overdriveTimer, dt);
    this.reviveGrace = tickTimer(this.reviveGrace, dt);
    const profile = SERPENTS[this.activeSerpent];
    if (this.forgeShieldCooldown > 0) this.forgeShieldCooldown = Math.max(0, this.forgeShieldCooldown - dt);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (this.headBiteTimer > 0) this.headBiteTimer = Math.max(0, this.headBiteTimer - dt);
    if (this.headRepairLock > 0) this.headRepairLock = tickTimer(this.headRepairLock, dt);
    if (this.headRegenTimer > 0) this.tickRegen(dt);
    if (this.headHealSuppressTimer > 0) this.headHealSuppressTimer = tickTimer(this.headHealSuppressTimer, dt);
    if (this.salvoShockGraceTimer > 0) this.salvoShockGraceTimer = tickTimer(this.salvoShockGraceTimer, dt);
    if (this.orbitalAvoidHoldTimer > 0) this.orbitalAvoidHoldTimer = tickTimer(this.orbitalAvoidHoldTimer, dt);
    if (this.headShieldHitTimer > 0) this.headShieldHitTimer = Math.max(0, this.headShieldHitTimer - dt);
    if (this.headShieldTimer > 0) {
      this.headShieldTimer = Math.max(0, this.headShieldTimer - dt);
      if (this.headShieldTimer === 0) this.headShieldHp = 0;
    }

    const laneMult = isOnBoostLane(theme, this.headX, this.headY) ? CYBER_BOOST_MULTIPLIER : 1;
    const speed = (this.isBoosting ? 290 : 178) * laneMult * profile.speedMult;
    let desiredAngle = this.headAngle;
    const hasManual = Boolean(input?.steerTarget) || Boolean(input?.steerDir && (Math.abs(input.steerDir.x) > 0.01 || Math.abs(input.steerDir.y) > 0.01));
    if (input?.steerTarget) {
      const dx = input.steerTarget.x - this.headX;
      const dy = input.steerTarget.y - this.headY;
      if (Math.hypot(dx, dy) > 12) desiredAngle = Math.atan2(dy, dx);
    } else if (input?.steerDir && (Math.abs(input.steerDir.x) > 0.01 || Math.abs(input.steerDir.y) > 0.01)) {
      desiredAngle = Math.atan2(input.steerDir.y, input.steerDir.x);
    } else if (input?.autoTarget) {
      const base = Math.atan2(input.autoTarget.y - this.headY, input.autoTarget.x - this.headX);
      desiredAngle = base + Math.sin(this.combatTime * 2.1) * 0.24;
    } else {
      desiredAngle = this.headAngle + Math.sin(this.combatTime * 1.4) * 0.35 * dt;
    }

    // Gentle wall steering near city perimeter (tighter curb under manual control so players can dodge cleanly near edges)
    const margin = hasManual ? 52 : 135;
    if (this.headX < CITY_BOUNDS.left + margin || this.headX > CITY_BOUNDS.right - margin
      || this.headY < CITY_BOUNDS.top + margin || this.headY > CITY_BOUNDS.bottom - margin) {
      desiredAngle = Math.atan2(WORLD_HEIGHT * 0.5 - this.headY, WORLD_WIDTH * 0.5 - this.headX);
    }

    // Upgraded 24-direction trajectory-aware auto-cruise orbital avoidance:
    // simulates real turning & speed over upcoming 2.4s, holds chosen escape heading for 0.18s to prevent oscillation,
    // and weights head survival > core loss > front-12 body risk > outer shockwave!
    const threats = !hasManual && input?.orbitalAvoid
      ? input.orbitalAvoid.filter((oa) => oa.lockAge >= 0.25)
      : [];
    if (threats.length > 0) {
      const aheadX = this.headX + Math.cos(this.headAngle) * 185;
      const aheadY = this.headY + Math.sin(this.headAngle) * 185;
      const needsEvade = threats.some((oa) => {
        const dist = Math.hypot(oa.x - this.headX, oa.y - this.headY);
        const aheadDist = Math.hypot(oa.x - aheadX, oa.y - aheadY);
        return dist <= oa.outerRadius + 56 || aheadDist <= oa.outerRadius + 16;
      });
      if (needsEvade) {
        if (this.orbitalAvoidHoldTimer > 0) {
          desiredAngle = this.orbitalAvoidHeading;
        } else {
          const turnCap = (this.isBoosting ? 4.8 : 4.1) * profile.turnRateMult;
          let bestAng = this.headAngle;
          let bestScore = -Infinity;
          const frontBodyCount = Math.min(12, this.segments.length);
          for (let step = 0; step < 24; step += 1) {
            const candAng = (step * Math.PI) / 12;
            let sx = this.headX;
            let sy = this.headY;
            let sang = this.headAngle;
            let penalty = 0;
            let minClear = Infinity;
            const simSteps = 12;
            const simDt = 0.20;
            for (let k = 1; k <= simSteps; k += 1) {
              const tSim = k * simDt;
              const dA = this.shortestAngle(sang, candAng);
              sang += clamp(dA, -turnCap * simDt, turnCap * simDt);
              sx = clamp(sx + Math.cos(sang) * speed * simDt, CITY_BOUNDS.left + 32, CITY_BOUNDS.right - 32);
              sy = clamp(sy + Math.sin(sang) * speed * simDt, CITY_BOUNDS.top + 32, CITY_BOUNDS.bottom - 32);
              for (const oa of threats) {
                const tti = oa.timeToImpact ?? 2.0;
                const d = Math.hypot(sx - oa.x, sy - oa.y);
                const nearImpact = Math.abs(tSim - tti) <= 0.45;
                if (nearImpact && d < minClear) minClear = d;
                const weight = nearImpact ? 2.6 : 0.7;
                if (d < oa.coreRadius + 38) penalty += (oa.coreRadius + 38 - d) * 4.8 * weight;
                else if (d < oa.outerRadius + 24) penalty += (oa.outerRadius + 24 - d) * 1.35 * weight;
              }
            }
            // Account for front-12 body swing risk toward threat cores
            if (frontBodyCount > 0) {
              const bx = this.headX + Math.cos(candAng) * 95;
              const by = this.headY + Math.sin(candAng) * 95;
              for (const oa of threats) {
                const bd = Math.hypot(bx - oa.x, by - oa.y);
                if (bd < oa.coreRadius + 32) penalty += (oa.coreRadius + 32 - bd) * 1.4;
              }
            }
            const wallPad = Math.min(sx - CITY_BOUNDS.left, CITY_BOUNDS.right - sx, sy - CITY_BOUNDS.top, CITY_BOUNDS.bottom - sy);
            const wallScore = wallPad < 90 ? (wallPad - 90) * 3.6 : Math.min(150, wallPad);
            const turnPenalty = Math.abs(this.shortestAngle(this.headAngle, candAng)) * 22;
            const score = Math.min(360, minClear === Infinity ? 360 : minClear) * 1.45 + wallScore - penalty - turnPenalty;
            if (score > bestScore) {
              bestScore = score;
              bestAng = candAng;
            }
          }
          this.orbitalAvoidHeading = bestAng;
          this.orbitalAvoidHoldTimer = 0.18;
          desiredAngle = bestAng;
        }
      }
    }

    const turnRate = (this.isBoosting ? 4.8 : 4.1) * profile.turnRateMult;
    const diff = this.shortestAngle(this.headAngle, desiredAngle);
    this.headAngle += clamp(diff, -turnRate * dt, turnRate * dt);

    this.headX = clamp(this.headX + Math.cos(this.headAngle) * speed * dt, CITY_BOUNDS.left + 32, CITY_BOUNDS.right - 32);
    this.headY = clamp(this.headY + Math.sin(this.headAngle) * speed * dt, CITY_BOUNDS.top + 32, CITY_BOUNDS.bottom - 32);

    const targetJaw = this.headBreathActive > 0
      ? 0.96 + Math.sin(this.combatTime * 38) * 0.08
      : this.headBreathCharge > 0
        ? 0.82
        : this.headBiteTimer > 0
          ? (this.headBiteTimer > 0.09 ? 0.72 : 0.0)
          : 0.1 + Math.sin(this.combatTime * 4.5) * 0.05;
    this.headJawOpen += (targetJaw - this.headJawOpen) * Math.min(1, dt * 20);

    this.trail.advance(this.headX, this.headY);
    this.positionSegmentsAlongTrail();

    for (let i = 0; i < this.segments.length; i += 1) {
      const seg = this.segments[i];
      seg.recoil = Math.max(0, seg.recoil - dt * 5.2);
      seg.mergeFlash = Math.max(0, seg.mergeFlash - dt);
      seg.spawnAnim = Math.max(0, seg.spawnAnim - dt * 2.5);
      seg.hurtFlash = Math.max(0, seg.hurtFlash - dt);
      if (seg.regenTimer) this.tickRegen(dt, seg);
      if (seg.orbitalOverloadTimer) seg.orbitalOverloadTimer = tickTimer(seg.orbitalOverloadTimer, dt);
      if (seg.color !== 'shield' || seg.orbitalOverloadTimer) seg.dome = undefined;
      if (seg.repairLock && seg.repairLock > 0) seg.repairLock = tickTimer(seg.repairLock, dt);
      if (seg.healSuppressTimer && seg.healSuppressTimer > 0) seg.healSuppressTimer = tickTimer(seg.healSuppressTimer, dt);
      if (seg.repairOverloadTimer && seg.repairOverloadTimer > 0) seg.repairOverloadTimer = tickTimer(seg.repairOverloadTimer, dt);
      if (seg.markedTimer && seg.markedTimer > 0) {
        seg.markedTimer = Math.max(0, seg.markedTimer - dt);
        if (seg.markedTimer === 0) seg.markedByEnemyId = undefined;
      }
      if (seg.markImmunity && seg.markImmunity > 0) seg.markImmunity = Math.max(0, seg.markImmunity - dt);
      if (seg.dome) {
        seg.dome.timer = Math.max(0, seg.dome.timer - dt);
        seg.dome.hitTimer = Math.max(0, seg.dome.hitTimer - dt);
        if (!seg.dome.timer) seg.dome = undefined;
      }
      if (seg.shieldHitTimer && seg.shieldHitTimer > 0) seg.shieldHitTimer = Math.max(0, seg.shieldHitTimer - dt);
      if (seg.shieldTimer > 0) {
        seg.shieldTimer = Math.max(0, seg.shieldTimer - dt);
        if (seg.shieldTimer === 0) { seg.shieldHp = 0; seg.shieldSource = undefined; }
      }
      // Carry sub-frame overshoot into the next salvo without banking idle time.
      seg.fireCooldown = seg.fireCooldown > 0 ? seg.fireCooldown - dt : 0;
      if (Math.abs(seg.fireCooldown) < 1e-9) seg.fireCooldown = 0;
      if (seg.fireCooldown > 0.35) {
        const patrol = seg.angle + Math.sin(this.combatTime * 1.8 + i * 1.3) * 0.55;
        seg.turretAngle += this.shortestAngle(seg.turretAngle, patrol) * Math.min(1, dt * 3);
      }
    }
    if (this.detached) {
      const ds = this.detached.segment;
      if (ds.regenTimer) this.tickRegen(dt, ds);
      if (ds.orbitalOverloadTimer) ds.orbitalOverloadTimer = tickTimer(ds.orbitalOverloadTimer, dt);
      if (ds.repairLock && ds.repairLock > 0) ds.repairLock = tickTimer(ds.repairLock, dt);
      if (ds.healSuppressTimer && ds.healSuppressTimer > 0) ds.healSuppressTimer = tickTimer(ds.healSuppressTimer, dt);
      if (ds.repairOverloadTimer && ds.repairOverloadTimer > 0) ds.repairOverloadTimer = tickTimer(ds.repairOverloadTimer, dt);
    }
  }

  setHealSuppressRatio(ratio: number): void {
    this.healSuppressRatio = clamp(ratio, 0, 0.85);
  }

  setArmorMultiplier(mult: number): void {
    this.armorHpMult = Math.max(1, mult);
    this.syncHeadHealth();
  }

  /** Samples world coordinates & forward tangent along the serpent's curved spine at `distance` behind the head. */
  sampleSpine(distance: number): { x: number; y: number; angle: number; distance: number } {
    const p = this.trail.sample(distance);
    return { x: p.x, y: p.y, angle: this.spineAngle(distance), distance };
  }

  private spineAngle(distance: number): number {
    const a = this.trail.sample(distance - 7, this.ahead);
    const b = this.trail.sample(distance + 7, this.behind);
    return Math.atan2(a.y - b.y, a.x - b.x);
  }

  getSegmentSpineDistance(segmentId: number): number | undefined {
    const idx = this.segments.findIndex((s) => s.id === segmentId);
    return idx >= 0 ? this.currentDistances[idx] : undefined;
  }

  /** Requests physical spine parting at `gapIndex` so the dragged core hovers in a clean open docking bay. */
  setPartingTarget(gapIndex: number | null, tier: CoreTier = 1): void {
    if (gapIndex === null || gapIndex < 0 || gapIndex > this.segments.length) {
      this.partingTargetPx = 0;
      return;
    }
    this.partingGapIndex = gapIndex;
    this.partingTargetPx = tier === 3 ? 58 : tier === 2 ? 50 : 44;
  }

  /** Advances critically damped physical spine parting using UNSCALED real dt (~120ms snappy even in slow-mo!). */
  updateParting(realDt: number): void {
    if (realDt <= 0 || (this.partingTargetPx === 0 && this.partingOpenPx === 0)) return;
    const dt = Math.min(0.05, realDt);
    const omega = this.partingTargetPx > this.partingOpenPx ? 40 : 34;
    const y = this.partingOpenPx - this.partingTargetPx;
    const c = this.partingVel + omega * y;
    const e = Math.exp(-omega * dt);
    this.partingOpenPx = this.partingTargetPx + (y + c * dt) * e;
    this.partingVel = (this.partingVel - omega * c * dt) * e;
    if (this.partingTargetPx === 0 && Math.abs(this.partingOpenPx) < 0.4) {
      this.partingOpenPx = 0;
      this.partingVel = 0;
      this.partingGapIndex = null;
    }
    this.positionSegmentsAlongTrail();
  }

  getPartingState(): { gapIndex: number | null; openPx: number; targetPx: number; progress: number; x: number; y: number; angle: number } {
    if (this.partingGapIndex === null || this.partingOpenPx < 1) {
      return { gapIndex: null, openPx: 0, targetPx: 0, progress: 0, x: this.headX, y: this.headY, angle: this.headAngle };
    }
    const pose = this.getGapPose(this.partingGapIndex, true);
    const denom = Math.max(36, this.partingTargetPx || 44);
    return {
      gapIndex: this.partingGapIndex,
      openPx: this.partingOpenPx,
      targetPx: this.partingTargetPx,
      progress: Math.max(0, Math.min(1, this.partingOpenPx / denom)),
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
    };
  }

  private lastTailDist = 0;

  /** Feed the live joints a travelling wave contained between the title and launch controls. */
  poseShowcase(time: number): void {
    this.combatTime = time;
    this.headX = WORLD_WIDTH / 2 + 272;
    const phase = time * 1.65;
    for (let d = Math.max(672, this.segments.length * 80 + 160); d >= 0; d -= 8) {
      this.headY = WORLD_HEIGHT / 2 + 51 * Math.sin(phase - d / 88);
      this.trail.advance(this.headX - d, this.headY);
    }
    this.headAngle = Math.atan(51 / 88 * Math.cos(phase));
    this.positionSegmentsAlongTrail();
    for (const s of this.segments) {
      s.spawnAnim = 0;
      s.turretAngle = s.angle + 0.85 * Math.sin(phase + s.id);
    }
  }

  private positionSegmentsAlongTrail(): void {
    this.baseDistances.length = this.currentDistances.length = 0;
    let accDist = 0;
    let prevR = this.headRadius;
    for (let i = 0; i < this.segments.length; i += 1) {
      const seg = this.segments[i];
      accDist += prevR + seg.radius + JOINT_GAP;
      prevR = seg.radius;
      this.baseDistances.push(accDist);
    }

    const gap = this.partingGapIndex;
    const open = this.partingOpenPx;
    const frontShift = gap !== null && open > 0.2 ? Math.min(open * 0.28, gap * 2.5) : 0;

    for (let i = 0; i < this.segments.length; i += 1) {
      const seg = this.segments[i];
      let d = this.baseDistances[i];
      if (gap !== null && open > 0.2) {
        if (i < gap) {
          d = Math.max(this.headRadius + seg.radius * 0.72, d - frontShift * ((i + 1) / Math.max(1, gap)));
        } else {
          d = d + open - frontShift;
        }
      }
      this.currentDistances.push(d);
      this.trail.sample(d, seg);
      seg.angle = this.spineAngle(d);
    }
    const lastD = this.currentDistances[this.currentDistances.length - 1] ?? 0;
    this.lastTailDist = lastD + prevR;
  }

  /** Returns 3 tapered articulated tail nodes smoothly following the trail behind the last segment. */
  getTailNodes(): Array<{ x: number; y: number; angle: number; radius: number }> {
    const offsets = [
      { extra: 12, radius: 17, sway: 1.6 },
      { extra: 29, radius: 13.5, sway: 3.8 },
      { extra: 47, radius: 11, sway: 6.5 },
    ];
    const wagFreq = this.isBoosting ? 11 : 5.0;
    const wagAmp = this.isBoosting ? 0.45 : 1;
    const out: Array<{ x: number; y: number; angle: number; radius: number }> = [];
    for (let i = 0; i < offsets.length; i += 1) {
      const o = offsets[i];
      const d = this.lastTailDist + o.extra;
      const pos = this.trail.sample(d);
      const ahead = this.trail.sample(d - 14);
      const baseAngle = Math.atan2(ahead.y - pos.y, ahead.x - pos.x);
      const sway = Math.sin(this.combatTime * wagFreq - i * 1.1) * o.sway * wagAmp;
      const nx = -Math.sin(baseAngle);
      const ny = Math.cos(baseAngle);
      out.push({
        x: pos.x + nx * sway,
        y: pos.y + ny * sway,
        angle: baseAngle + Math.cos(this.combatTime * wagFreq - i * 1.1) * 0.1 * wagAmp,
        radius: o.radius,
      });
    }
    return out;
  }

  findSegmentAt(worldX: number, worldY: number, hitRadius = 46): { segment: SerpentSegment; index: number } | null {
    let best = -1, distance = Infinity;
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      const d = Math.hypot(worldX - s.x, worldY - s.y);
      if (d <= Math.max(hitRadius, s.radius + 8) && d < distance) {
        best = i;
        distance = d;
      }
    }
    return best < 0 ? null : { segment: this.segments[best], index: best };
  }

  getGapPose(index: number, useParted = false): { x: number; y: number; angle: number; distance: number } {
    return this.sampleSpine(this.gapDistance(index, useParted));
  }

  private gapDistance(index: number, useParted = false): number {
    const clamped = clamp(index, 0, this.segments.length);
    const dists = useParted ? this.currentDistances : this.baseDistances;
    if (this.segments.length === 0) {
      return this.headRadius + TIER_RADIUS[1] + JOINT_GAP;
    }
    if (clamped === 0) {
      const firstD = dists[0] ?? (this.headRadius + this.segments[0].radius + JOINT_GAP);
      return (this.headRadius * 0.5 + firstD) * 0.5;
    }
    if (clamped >= this.segments.length) {
      const lastIdx = this.segments.length - 1;
      const lastD = dists[lastIdx] ?? (this.headRadius + TIER_RADIUS[1]);
      return lastD + this.segments[lastIdx].radius * 1.65;
    }
    const prevD = dists[clamped - 1] ?? 0;
    const nextD = dists[clamped] ?? prevD + 38;
    return (prevD + nextD) * 0.5;
  }

  getGapPoint(index: number): { x: number; y: number } {
    return this.trail.sample(this.gapDistance(index));
  }

  detachSegment(index: number): SerpentSegment | null {
    if (this.detached || !Number.isInteger(index) || index < 0 || index >= this.segments.length) return null;
    const [seg] = this.segments.splice(index, 1);
    this.detached = { segment: seg, originalIndex: index };
    this.chainChanged();
    this.positionSegmentsAlongTrail();
    return seg;
  }

  restoreDetachedSegment(): void {
    if (!this.detached) return;
    const { segment, originalIndex } = this.detached;
    this.segments.splice(clamp(originalIndex, 0, this.segments.length), 0, segment);
    this.detached = null;
    this.chainChanged();
    this.positionSegmentsAlongTrail();
  }

  clearDetachedSegment(): void {
    this.detached = null;
    this.resolveMerges();
    this.positionSegmentsAlongTrail();
  }

  moveSegment(fromIndex: number, toIndex: number, worldX?: number, worldY?: number): InsertResult {
    const invalid = { index: -1, merged: 0, mixed: 0, chainDepth: 0 };
    if (!Number.isInteger(toIndex)) return invalid;
    if (!this.detached) this.detachSegment(fromIndex);
    if (!this.detached || fromIndex !== this.detached.originalIndex) return invalid;
    const { segment } = this.detached;
    this.detached = null;
    const index = clamp(toIndex, 0, this.segments.length);
    const fromX = Number.isFinite(worldX) ? (worldX as number) : segment.x;
    const fromY = Number.isFinite(worldY) ? (worldY as number) : segment.y;
    segment.x = fromX;
    segment.y = fromY;
    this.segments.splice(index, 0, segment);
    const res = this.resolveMerges();
    this.positionSegmentsAlongTrail();
    if (res.chainDepth === 0) {
      segment.spawnAnim = 1;
      this.events?.emit('core:inserted', {
        index, segmentId: segment.id, color: segment.color, tier: segment.tier,
        x: segment.x, y: segment.y, fromX, fromY, mergedImmediately: false,
      });
    }
    return { ...res, index };
  }

  findSnapSlot(worldX: number, worldY: number, magnetRadius = 140, preferredGap?: number | null): number | null {
    let best: number | null = null;
    let bestScore = magnetRadius;
    for (let i = 0; i <= this.segments.length; i += 1) {
      const a = this.trail.sample(this.gapDistance(i), this.ahead);
      const d = Math.hypot(worldX - a.x, worldY - a.y);
      if (d > magnetRadius) continue;
      // 12px hysteresis keeps the active parted gap rock-solid without flickering between neighbors!
      const score = i === preferredGap ? d - 12 : d;
      if (score <= bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  /** Evaluates a specific gap index and builds its structured merge/insert preview (plus exact first-step participant IDs). */
  evaluateGapPreview(gap: number, color: CoreColor, tier: CoreTier, excludeSegmentId?: number): MergePreview | null {
    const useParted = this.partingGapIndex === gap && this.partingOpenPx > 1;
    const pt = this.getGapPose(gap, useParted);
    const hint = this.hints.preview(this.segments, gap, color, tier, this.colorMixUnlocked, excludeSegmentId, this.activeSerpent);
    return hint ? { ...hint, worldX: pt.x, worldY: pt.y, spineAngle: pt.angle } : null;
  }

  previewInsertion(
    worldX: number,
    worldY: number,
    color: CoreColor,
    tier: CoreTier,
    excludeSegmentId?: number,
    magnetRadius = 140,
    preferredGap?: number | null,
  ): MergePreview | null {
    // Rank all in-range gaps with strong magnetic affinity toward triple-upgrade / chain slots!
    let bestGap = -1;
    let bestScore = Infinity;
    for (let i = 0; i <= this.segments.length; i += 1) {
      const a = this.trail.sample(this.gapDistance(i), this.ahead);
      const d = Math.hypot(worldX - a.x, worldY - a.y);
      if (d > magnetRadius) continue;
      const preview = this.hints.preview(this.segments, i, color, tier, this.colorMixUnlocked, excludeSegmentId, this.activeSerpent);
      if (!preview) continue;
      const priorityBonus = preview.kind === 'chain' ? 75 : preview.kind === 'upgrade' ? 62 : 0;
      const hystBonus = i === preferredGap ? 14 : 0;
      const score = d - priorityBonus - hystBonus;
      if (score < bestScore) { bestGap = i; bestScore = score; }
    }
    return bestGap < 0 ? null : this.evaluateGapPreview(bestGap, color, tier, excludeSegmentId);
  }

  /** Finds the best far-range recommended target slot (prioritizes chain/upgrade/mix over plain insert). */
  findRecommendedGuide(worldX: number, worldY: number, color: CoreColor, tier: CoreTier, maxRadius: number): MergePreview | null {
    let bestGap = -1;
    let bestScore = -Infinity;
    const priority: Record<MergePreview['kind'], number> = { chain: 4000, upgrade: 3000, mix: 2000, insert: 1000 };
    for (let i = 0; i <= this.segments.length; i += 1) {
      const pt = this.trail.sample(this.gapDistance(i), this.ahead);
      const dist = Math.hypot(worldX - pt.x, worldY - pt.y);
      if (dist > maxRadius) continue;
      const preview = this.hints.preview(this.segments, i, color, tier, this.colorMixUnlocked, undefined, this.activeSerpent);
      if (!preview) continue;
      const score = priority[preview.kind] - dist;
      if (score > bestScore) {
        bestScore = score;
        bestGap = i;
      }
    }
    return bestGap < 0 ? null : this.evaluateGapPreview(bestGap, color, tier);
  }

  /** Scan from the tail for weapons. Shield placement considers the displaced formation. */
  findBestAutoDockSlot(color: CoreColor, tier: CoreTier, policy: QuickDockPolicy = 'expand'): number | null {
    if (color === 'shield') {
      return bestShieldGap(this.segments, tier, MAX_SEGMENTS, this.headRadius);
    }
    let best: number | null = null;
    let bestRank = 0;
    for (let i = this.segments.length; i >= 0; i--) {
      const hint = this.hints.preview(this.segments, i, color, tier, this.colorMixUnlocked, undefined, this.activeSerpent);
      if (!hint || (hint.hasMix && policy !== 'free_mix')) continue;
      if (hint.reachesThree) return i;
      let rank = 1;
      if (hint.hasTriple && hint.kind === 'chain') rank = 6;
      else if (hint.hasTriple) {
        const rescue = this.segments.some(s => s.hp < s.maxHp * 0.4 && hint.participantIds?.includes(s.id));
        rank = rescue ? 5 : 4;
      } else if (hint.hasMix) rank = 3;
      else if (policy === 'merge') {
        // On an otherwise safe insert, build a pair for the next upgrade.
        const matches = (seg?: SerpentSegment) => seg?.color === color && seg.tier === tier;
        if (matches(this.segments[i - 1]) || matches(this.segments[i])) rank = 2;
      } else if (color === 'orange' || color === 'green' || color === 'purple') rank = 2;
      if (rank > bestRank) { bestRank = rank; best = i; }
    }
    return best;
  }

  insertCore(index: number, color: CoreColor, tier: CoreTier, worldX = this.headX, worldY = this.headY): InsertResult {
    if (this.segments.length >= MAX_SEGMENTS && !this.evaluateGapPreview(clamp(index, 0, MAX_SEGMENTS), color, tier)) {
      return { index: -1, merged: 0, mixed: 0, chainDepth: 0 };
    }
    const idx = clamp(index, 0, this.segments.length);
    const seg = this.createSegment(color, tier, idx);
    const fromX = Number.isFinite(worldX) ? worldX : this.headX;
    const fromY = Number.isFinite(worldY) ? worldY : this.headY;
    const targetPose = this.getGapPose(idx, true);
    seg.x = targetPose.x;
    seg.y = targetPose.y;
    seg.angle = targetPose.angle;
    this.segments.splice(idx, 0, seg);
    this.currentDistances.splice(idx, 0, targetPose.distance);
    const res = this.resolveMerges(seg.id);
    this.partingTargetPx = 0;
    this.positionSegmentsAlongTrail();
    const mergedImmediately = res.chainDepth > 0;
    if (!mergedImmediately) seg.spawnAnim = 1;
    this.events?.emit('core:inserted', {
      index: idx, segmentId: seg.id, color, tier,
      x: seg.x, y: seg.y, fromX, fromY, mergedImmediately,
    });
    return res.index < 0 ? { ...res, index: idx } : res;
  }

  resolveMerges(incomingSegmentId?: number): InsertResult {
    let merged = 0;
    let mixed = 0;
    let chainDepth = 0;
    let lastIndex = -1;
    let forgeShieldApplied = false;
    for (let step = findNextMerge(this.segments, this.colorMixUnlocked); step; step = findNextMerge(this.segments, this.colorMixUnlocked)) {
      const consumed = this.segments.slice(step.index, step.index + step.count);
      const participants = consumed.map((s, offset) => {
        const d = this.currentDistances[step.index + offset] ?? (this.headRadius + (step.index + offset + 1) * 39);
        return {
          id: s.id, x: s.x, y: s.y, color: s.color, tier: s.tier, radius: s.radius,
          spineDistance: d, angle: s.angle, turretAngle: s.turretAngle,
          isIncoming: s.id === incomingSegmentId,
        };
      });
      const mid = consumed[Math.floor(consumed.length / 2)] ?? consumed[0];
      const midDist = participants[Math.floor(participants.length / 2)]?.spineDistance ?? (this.headRadius + (step.index + 1) * 39);
      const replacement = this.createSegment(step.color, step.tier, step.index);
      // Anti-cleanse guardrail: carry over max remaining suppression, overload & repair-lock timers!
      let maxSuppress = 0;
      let maxOverload = 0;
      let maxLock = 0;
      for (const c of consumed) {
        maxSuppress = Math.max(maxSuppress, c.healSuppressTimer ?? 0);
        maxOverload = Math.max(maxOverload, c.repairOverloadTimer ?? 0);
        maxLock = Math.max(maxLock, c.repairLock ?? 0);
      }
      if (replacement.color === 'shield') {
        replacement.orbitalOverloadTimer = Math.max(...consumed.map(c => c.orbitalOverloadTimer ?? 0));
      }
      if (maxSuppress > 0) replacement.healSuppressTimer = maxSuppress;
      if (maxOverload > 0 && replacement.color === 'green') replacement.repairOverloadTimer = maxOverload;
      if (maxLock > 0) replacement.repairLock = maxLock;
      replacement.x = mid?.x ?? this.headX;
      replacement.y = mid?.y ?? this.headY;
      replacement.angle = mid?.angle ?? this.headAngle;
      replacement.mergeFlash = 0.55;
      replacement.spawnAnim = 1;
      this.segments.splice(step.index, step.count, replacement);
      this.currentDistances.splice(step.index, step.count, midDist);
      lastIndex = step.index;
      chainDepth += 1;
      if (step.count === 3) {
        merged += 1;
        // Tactical Tech — Forge Shield: triple-merge grants 18 shield for 1.2s (12s CD, max once per chain, never overwrites stronger shield)
        if (this.forgeTechEnabled && !forgeShieldApplied && this.forgeShieldCooldown <= 0) {
          const curShield = replacement.shieldTimer > 0 ? replacement.shieldHp : 0;
          if (18 >= curShield) {
            replacement.shieldSource = 'forge';
            replacement.shieldHp = 18;
            replacement.shieldTimer = 1.2;
          }
          forgeShieldApplied = true;
          this.forgeShieldCooldown = 12;
        }
        this.events?.emit('core:merged', {
          chainDepth, segmentId: replacement.id, color: step.color, tier: step.tier,
          x: replacement.x, y: replacement.y, participants,
        });
      } else {
        mixed += 1;
        this.events?.emit('core:mixed', {
          chainDepth, segmentId: replacement.id, color: step.color, tier: step.tier,
          sources: step.sources, x: replacement.x, y: replacement.y, participants,
        });
      }
    }
    this.chainChanged();
    return { index: lastIndex, merged, mixed, chainDepth };
  }

  /** Returns colors that can form a legal adjacent triple/chain merge at the given tier (prioritizing damaged cores!). */
  findLegalTripleColors(tier: 1 | 2): { damagedTriples: CoreColor[]; triples: CoreColor[]; mixes: CoreColor[] } {
    return this.hints.legalColors(this.segments, tier, this.colorMixUnlocked);
  }

  getActiveShieldDomes(): ActiveShieldDome[] {
    const domes: ActiveShieldDome[] = [];
    for (const { color, dome, orbitalOverloadTimer } of this.segments) {
      if (color !== 'shield' || orbitalOverloadTimer) continue;
      if (dome && dome.timer > 0 && dome.hp > 0) domes.push(dome);
    }
    return domes;
  }

  private strongestDomeAt(x: number, y: number): ActiveShieldDome | undefined {
    let best: ActiveShieldDome | undefined;
    for (const { color, dome, orbitalOverloadTimer } of this.segments) {
      if (color !== 'shield' || orbitalOverloadTimer) continue;
      if (dome && dome.timer > 0 && dome.hp > (best?.hp ?? 0) && covers(dome, x, y)) best = dome;
    }
    return best;
  }

  getHeadShieldSummary() {
    const dome = this.strongestDomeAt(this.headX, this.headY);
    const personal = this.headShieldTimer > 0 ? this.headShieldHp : 0;
    return { hp: personal + (dome?.hp ?? 0), maxHp: (dome?.maxHp ?? 0) + (personal ? Math.max(60, personal) : 0) };
  }

  damageDome(d: ActiveShieldDome, damage: number, angle: number): void {
    if (d.hp <= 0 || d.timer <= 0) return;
    d.hitTimer = 0.28;
    d.hitAngle = angle;
    d.hp = Math.max(0, d.hp - damage);
    if (d.hp === 0) {
      d.timer = 0;
      const owner = this.segments.find(s => s.id === d.segmentId);
      if (owner) owner.fireCooldown = getWeaponSpec('shield', owner.tier).cooldown;
      this.events?.emit('segment:shield_break', {
        id: d.segmentId, x: d.x, y: d.y, radius: d.radius, blueCapacity: d.maxHp,
      });
    }
  }

  absorbDomeDamage(x: number, y: number, damage: number): boolean {
    const d = this.strongestDomeAt(x, y);
    if (!d) return false;
    this.damageDome(d, damage, Math.atan2(y - d.y, x - d.x));
    return true;
  }

  private breakPersonalShield(seg: SerpentSegment): void {
    seg.shieldHp = seg.shieldTimer = 0;
    seg.shieldSource = undefined;
    this.events?.emit('segment:shield_break', { id: seg.id, x: seg.x, y: seg.y, radius: seg.radius + 9 });
  }

  damageSegment(segmentId: number, amount: number, shieldBreak = 1, shieldPierce = 0, suppressesHeal = false): boolean {
    if (this.reviveGrace > 0 || (import.meta.env.DEV && this.devInvincible)) return false;
    const idx = this.segments.findIndex((s) => s.id === segmentId);
    if (idx < 0 || amount <= 0) return false;
    const seg = this.segments[idx];
    if (this.absorbDomeDamage(seg.x, seg.y, amount * shieldBreak)) return false;
    const hadShield = seg.shieldTimer > 0 && seg.shieldHp > 0;
    const hist = seg.damageHistory ?? (seg.damageHistory = []);
    const cappedAmount = capIncomingDamage(amount, TIER_SEGMENT_HP[seg.tier], this.combatTime, hist);
    if (cappedAmount <= 0) return false;
    const activeShield = hadShield ? seg.shieldHp : 0;
    const { shieldLoss, hpDamage } = computeShieldDamage(cappedAmount, activeShield, shieldBreak, shieldPierce);
    if (shieldLoss > 0) {
      seg.shieldHp = Math.max(0, seg.shieldHp - shieldLoss);
      if (seg.shieldHp <= 0.01) this.breakPersonalShield(seg);
    }
    // Any active shield pre-hit 100% blocks specialist Heal Suppression & Green Repair Overload!
    if (suppressesHeal && !hadShield) {
      seg.healSuppressTimer = Math.max(seg.healSuppressTimer ?? 0, 4.5);
      if (seg.color === 'green') {
        seg.repairOverloadTimer = Math.max(seg.repairOverloadTimer ?? 0, 2.5);
      }
    }
    if (hpDamage <= 0) { seg.hurtFlash = 0.08; return false; }
    seg.hp = Math.max(0, seg.hp - hpDamage);
    this.hints.damageChanged();
    seg.hurtFlash = 0.16;
    if (seg.hp > 0) return false;
    const frontId = idx > 0 ? this.segments[idx - 1].id : 0;
    const backId = idx + 1 < this.segments.length ? this.segments[idx + 1].id : undefined;
    this.segments.splice(idx, 1);
    this.events?.emit('segment:destroyed', { id: seg.id, index: idx, x: seg.x, y: seg.y, color: seg.color, tier: seg.tier });
    this.events?.emit('segment:severed', { frontId, backId, x: seg.x, y: seg.y, lostCount: 1, fromOrbital: false });
    this.resolveMerges();
    this.positionSegmentsAlongTrail();
    return true;
  }

  /** Exact real-time head orbital defense tier (0..3) using the unified ShieldDomes formula. */
  getHeadOrbitalDefenseTier(): 0 | 1 | 2 | 3 {
    const p = orbitalPower(this.getActiveShieldDomes(), this.headX, this.headY);
    return Math.max(0, Math.min(3, p)) as 0 | 1 | 2 | 3;
  }

  captureOrbitalPose(): OrbitalPose {
    return {
      x: this.headX, y: this.headY, angle: this.headAngle, trail: this.trail.capture(this.lastTailDist + 160),
      salvoId: this.lastOrbitalSalvoId, headResolved: this.salvoHeadCoreResolved, headHit: this.salvoHeadHitInSalvo,
      destroyed: this.salvoBodyCoreDestroyed, shockGrace: this.salvoShockGraceTimer,
    };
  }

  restoreOrbitalPose(p: OrbitalPose): void {
    this.headX = p.x;
    this.headY = p.y;
    this.headAngle = p.angle;
    this.trail.restore(p.x, p.y, p.trail);
    this.positionSegmentsAlongTrail();
    this.lastOrbitalSalvoId = p.salvoId;
    this.salvoHeadCoreResolved = p.headResolved;
    this.salvoHeadHitInSalvo = p.headHit;
    this.salvoBodyCoreDestroyed = p.destroyed;
    this.salvoShockGraceTimer = p.shockGrace;
  }

  applyOrbitalStrike(strike: OrbitalStrike) {
    const outcome = {
      coreDestroyed: 0, outerDestroyed: 0, shieldBlocked: 0, halfSurvived: 0,
      headKilled: false, headBlocked: false, headOuterHit: false, grantHeadOspGrace: false,
      overloadedDomes: 0,
    };
    if (this.reviveGrace > 0 || (import.meta.env.DEV && this.devInvincible)) return outcome;

    if (strike.salvoId !== this.lastOrbitalSalvoId) {
      this.lastOrbitalSalvoId = strike.salvoId;
      this.salvoHeadCoreResolved = false;
      this.salvoHeadHitInSalvo = false;
      this.salvoBodyCoreDestroyed = 0;
    }

    const cap = orbitalSegmentDestructionCap(this.segments.length);
    let strikeBodyCoreDestroyed = 0;

    const dist = (x: number, y: number) => Math.hypot(x - strike.x, y - strike.y);
    const falloff = (distance: number) =>
      clamp((distance - strike.coreRadius) / Math.max(1, strike.outerRadius - strike.coreRadius), 0, 1);
    const domes = this.getActiveShieldDomes();
    const overloaded = new Set<ActiveShieldDome>();
    const spills = new Map<ActiveShieldDome, number>();
    const destroyed = new Set<number>();

    // Keep the chain and coverage fixed until every target has resolved, including
    // owners vaporized by the core and generators standing beyond the shockwave.
    const targets = [...this.segments, null].map((seg, index) => {
      const x = seg?.x ?? this.headX, y = seg?.y ?? this.headY;
      const hp = seg?.hp ?? this.headCoreHp, maxHp = seg?.maxHp ?? this.headCoreMaxHp;
      const timer = seg?.shieldTimer ?? this.headShieldTimer;
      const personal = timer > 0 ? (seg?.shieldHp ?? this.headShieldHp) : 0;
      return { seg, index, x, y, hp, maxHp, personal, distance: dist(x, y) };
    }).filter(t => t.hp > 0 && t.distance <= strike.outerRadius);

    const consume = (seg: SerpentSegment | null, remaining: number) => {
      if (seg) {
        if (remaining <= 0.01) this.breakPersonalShield(seg);
        else seg.shieldHp = remaining;
      } else if (remaining <= 0.01) {
        this.headShieldHp = this.headShieldTimer = 0;
        this.events?.emit('segment:shield_break', { id: 0, x: this.headX, y: this.headY, radius: this.headRadius + 12 });
      } else this.headShieldHp = remaining;
    };

    const hit = ({ seg, hp, maxHp }: typeof targets[number], damage: number, core: boolean, breach = false) => {
      if (damage <= 0 && !core) return;
      if (seg) {
        seg.hp = Math.max(0, hp - damage);
        seg.hurtFlash = 0.22;
        this.hints.damageChanged();
        if (!seg.hp) {
          destroyed.add(seg.id);
          if (core) outcome.coreDestroyed++;
          else outcome.outerDestroyed++;
        }
      } else {
        const floor = !breach && hp >= maxHp * 0.50 ? maxHp * 0.15 : 0;
        this.headCoreHp = Math.max(floor, hp - damage);
        outcome.headKilled = this.headCoreHp <= 0;
        outcome.headOuterHit = !core;
        outcome.grantHeadOspGrace = floor > 0 && (core || this.headCoreHp <= floor + 0.01);
        this.salvoHeadHitInSalvo = true;
      }
    };

    let protectedHeadHp = 0;
    for (const t of targets) {
      if (t.distance > strike.coreRadius) continue;
      // Same-salvo protection: head can only face ONE core lethal resolution per salvo!
      if (!t.seg && this.salvoHeadCoreResolved) {
        if (this.salvoShockGraceTimer <= 0) {
          const reduced = t.maxHp * ORBITAL_BALANCE.outerDamageMax * ORBITAL_BALANCE.sameSalvoOuterMult;
          hit(t, Math.min(reduced, Math.max(0, t.hp - 1)), false);
        }
        continue;
      }
      const power = orbitalPower(domes, t.x, t.y, overloaded);
      if (t.personal > 0) consume(t.seg, 0);
      if (!t.seg) {
        this.salvoHeadCoreResolved = true;
        if (power >= 2) protectedHeadHp = power === 2 ? Math.max(1, t.hp / 2) : t.hp;
      }
      if (power >= 3) {
        outcome.shieldBlocked++;
        if (!t.seg) {
          outcome.headBlocked = true;
          this.salvoShockGraceTimer = Math.max(this.salvoShockGraceTimer, ORBITAL_BALANCE.sameSalvoBlockGraceSec);
        }
        this.events?.emit('orbital:shield_block', { x: t.x, y: t.y, isHead: !t.seg, overloaded: true });
      } else if (power === 2) {
        hit(t, Math.min(t.hp * 0.5, t.hp - 1), true);
        if ((t.seg?.hp ?? this.headCoreHp) > 0) outcome.halfSurvived++;
      } else if (t.seg) {
        // Long-serpent body catastrophe cap (head is NEVER capped — careless head play stays lethal!)
        if (strikeBodyCoreDestroyed < cap.perStrike && this.salvoBodyCoreDestroyed < cap.perSalvo) {
          strikeBodyCoreDestroyed += 1;
          this.salvoBodyCoreDestroyed += 1;
          hit(t, t.hp, true, true);
        } else {
          const surviveHp = Math.max(1, Math.round(t.maxHp * 0.10));
          hit(t, Math.max(0, t.hp - surviveHp), true, false);
          t.seg.hurtFlash = 0.28;
        }
      } else {
        hit(t, t.hp, true, true);
      }
    }

    outcome.overloadedDomes = overloaded.size;
    for (const d of domes) {
      const distance = dist(d.x, d.y);
      const angle = Math.atan2(strike.y - d.y, strike.x - d.x);
      if (overloaded.has(d)) {
        const owner = this.segments.find(s => s.id === d.segmentId);
        if (owner) owner.orbitalOverloadTimer = 6;
        this.damageDome(d, d.hp, angle);
      } else if (distance <= strike.coreRadius) {
        this.damageDome(d, d.hp, angle);
      } else if (distance - d.radius <= strike.outerRadius) {
        const uDome = falloff(distance);
        const damage = d.maxHp * (0.55 - 0.35 * uDome);
        spills.set(d, clamp((damage - d.hp) / Math.max(1, damage), 0, 1));
        this.damageDome(d, damage, angle);
      }
    }

    for (const t of targets) {
      if (t.distance <= strike.coreRadius) continue;
      if (!t.seg && this.salvoShockGraceTimer > 0) continue;
      const u = falloff(t.distance);
      const ratio = ORBITAL_BALANCE.outerDamageMin +
        (ORBITAL_BALANCE.outerDamageMax - ORBITAL_BALANCE.outerDamageMin) * Math.pow(1 - u, ORBITAL_BALANCE.outerFalloffPower);
      const salvoScale = !t.seg && this.salvoHeadHitInSalvo ? ORBITAL_BALANCE.sameSalvoOuterMult : 1;
      const raw = t.maxHp * ratio * salvoScale;
      const suppressSec = ORBITAL_BALANCE.outerHealSuppressMin +
        (ORBITAL_BALANCE.outerHealSuppressMax - ORBITAL_BALANCE.outerHealSuppressMin) * (1 - u);
      let spill = Infinity;
      for (const [d, spillRatio] of spills) {
        if (covers(d, t.x, t.y)) spill = Math.min(spill, spillRatio);
      }
      if (spill !== Infinity) {
        hit(t, raw * spill, false);
      } else if (t.personal > 0) {
        const { shieldLoss, hpDamage } = computeShieldDamage(raw, t.personal, 2.0 - 0.6 * u);
        consume(t.seg, t.personal - shieldLoss);
        hit(t, hpDamage, false);
      } else {
        if (t.seg) {
          t.seg.healSuppressTimer = Math.max(t.seg.healSuppressTimer ?? 0, suppressSec);
          if (t.seg.color === 'green') t.seg.repairOverloadTimer = Math.max(t.seg.repairOverloadTimer ?? 0, ORBITAL_BALANCE.repairOverloadSec);
        } else this.headHealSuppressTimer = Math.max(this.headHealSuppressTimer, suppressSec);
        hit(t, raw, false);
      }
    }

    if (destroyed.size) {
      // Group contiguous destroyed segments into physical severance runs before removing them!
      const oldSegs = this.segments;
      const runs: Array<{ frontId: number; backId?: number; x: number; y: number; lostCount: number }> = [];
      let i = 0;
      while (i < oldSegs.length) {
        if (!destroyed.has(oldSegs[i].id)) { i += 1; continue; }
        const start = i;
        while (i < oldSegs.length && destroyed.has(oldSegs[i].id)) i += 1;
        const end = i - 1;
        const mid = oldSegs[Math.floor((start + end) / 2)];
        runs.push({
          frontId: start > 0 ? oldSegs[start - 1].id : 0,
          backId: i < oldSegs.length ? oldSegs[i].id : undefined,
          x: mid.x,
          y: mid.y,
          lostCount: end - start + 1,
        });
      }
      this.segments = oldSegs.filter(seg => !destroyed.has(seg.id));
      for (const { seg, index } of targets) {
        if (seg && destroyed.has(seg.id)) this.events?.emit('segment:destroyed', {
          id: seg.id, index, x: seg.x, y: seg.y, color: seg.color, tier: seg.tier,
        });
      }
      for (const run of runs) {
        this.events?.emit('segment:severed', { ...run, fromOrbital: true });
      }
      this.resolveMerges();
      this.positionSegmentsAlongTrail();
    }
    // A shortened chain recalculates maximum HP. Preserve the resolved core hit across that change.
    if (protectedHeadHp) this.headCoreHp = Math.min(this.headCoreMaxHp, protectedHeadHp);
    return outcome;
  }

  private storeRegen(excess: number, seg?: SerpentSegment) {
    if (excess <= 0) return;
    const { conversion, seconds, maxRatio } = SERPENTS.alien.green;
    if (seg) {
      seg.regenPool = Math.min(seg.maxHp * maxRatio, (seg.regenPool ?? 0) + excess * conversion);
      seg.regenTimer = seconds;
    } else {
      this.headRegenPool = Math.min(this.headCoreMaxHp * maxRatio, this.headRegenPool + excess * conversion);
      this.headRegenTimer = seconds;
    }
  }

  // Spend the reserve over real time, even while full. Split frames spanning a suppression expiry.
  private tickRegen(dt: number, seg?: SerpentSegment) {
    const timer = seg ? seg.regenTimer! : this.headRegenTimer;
    const pool = seg ? (seg.regenPool ?? 0) : this.headRegenPool;
    const duration = Math.min(dt, timer);
    const remaining = tickTimer(timer, dt);
    const rate = pool / timer;
    const suppressed = Math.min(duration, seg ? seg.healSuppressTimer ?? 0 : this.headHealSuppressTimer);
    const hp = seg?.hp ?? this.headCoreHp;
    const amount = hp > 0 ? Math.min((seg?.maxHp ?? this.headCoreMaxHp) - hp,
      rate * (duration - suppressed * this.healSuppressRatio)) : 0;
    if (seg) {
      seg.regenTimer = remaining;
      seg.regenPool = rate * remaining;
      if (amount > 0) {
        seg.hp += amount;
        this.hints.damageChanged();
      }
    } else {
      this.headRegenTimer = remaining;
      this.headRegenPool = rate * remaining;
      if (amount > 0) this.headCoreHp += amount;
    }
    if (amount > 0 && Math.floor(timer * 3) !== Math.floor(remaining * 3)) {
      this.events?.emit('segment:regenerating', { x: seg?.x ?? this.headX, y: seg?.y ?? this.headY });
    }
  }

  healLowest(amount: number, count: number, symbiosis = false, sourceSegmentId?: number): Array<{ x: number; y: number; healedHp: number }> {
    const out: Array<{ x: number; y: number; healedHp: number }> = [];
    const sourceSeg = sourceSegmentId !== undefined ? this.segments.find((s) => s.id === sourceSegmentId) : undefined;
    const sourceMult = (sourceSeg?.repairOverloadTimer ?? 0) > 0 ? 0.5 : 1;
    const list: Array<{ ratio: number; apply: () => number; x: number; y: number }> = [];
    if (this.headCoreHp > 0 && (symbiosis || this.headCoreHp < this.headCoreMaxHp) && this.headRepairLock <= 0) {
      list.push({
        ratio: this.headCoreHp / Math.max(1, this.headCoreMaxHp),
        x: this.headX, y: this.headY,
        apply: () => {
          const recipMult = this.headHealSuppressTimer > 0 ? (1 - this.healSuppressRatio) : 1;
          const effAmt = amount * sourceMult * recipMult;
          const actual = Math.min(this.headCoreMaxHp - this.headCoreHp, effAmt);
          this.headCoreHp += actual;
          this.headRepairLock = 0.50;
          if (symbiosis) this.storeRegen(effAmt - actual);
          if (actual > 0) this.events?.emit('segment:healed', { id: 0, amount: actual, hp: this.headCoreHp });
          return actual;
        },
      });
    }
    for (const seg of this.segments) {
      if ((seg.hp < seg.maxHp || symbiosis) && (!seg.repairLock || seg.repairLock <= 0)) {
        list.push({
          ratio: seg.hp / Math.max(1, seg.maxHp),
          x: seg.x, y: seg.y,
          apply: () => {
            const recipMult = (seg.healSuppressTimer ?? 0) > 0 ? (1 - this.healSuppressRatio) : 1;
            const effAmt = amount * sourceMult * recipMult;
            const actual = Math.min(seg.maxHp - seg.hp, effAmt);
            if (symbiosis) this.storeRegen(effAmt - actual, seg);
            seg.repairLock = 0.75;
            if (actual <= 0) return 0;
            seg.hp += actual;
            this.hints.damageChanged();
            this.events?.emit('segment:healed', { id: seg.id, amount: actual, hp: seg.hp });
            return actual;
          },
        });
      }
    }
    list.sort((a, b) => a.ratio - b.ratio);
    for (let i = 0; i < Math.min(count, list.length); i += 1) {
      const healedHp = list[i].apply();
      out.push({ x: list[i].x, y: list[i].y, healedHp });
    }
    return out;
  }

  healAll(amount: number, ratio = 0): void {
    if (this.headCoreHp > 0) {
      this.headCoreHp = Math.min(this.headCoreMaxHp, this.headCoreHp + amount + this.headCoreMaxHp * ratio);
    }
    const heal = (seg: SerpentSegment) => {
      seg.hp = Math.min(seg.maxHp, seg.hp + amount + seg.maxHp * ratio);
    };
    for (const seg of this.segments) heal(seg);
    if (this.detached) heal(this.detached.segment);
    this.hints.damageChanged();
  }

  /**
   * Full commercial rewarded-ad revive: reconstructs the serpent back to its peak recent formation
   * in-place (preserving live head pose & trail), restores 100% HP on head + all segments, cleanses
   * all debuffs/overloads, fully recharges every independent shield dome, and grants 3.0s i-frames!
   */
  reviveReconstruct(targetChain: readonly SegmentSeed[]): number {
    const beforeCount = this.segments.length;
    const scoreOf = (list: ReadonlyArray<{ color: CoreColor; tier: CoreTier }>): number =>
      list.reduce((sum, s) => sum + s.tier * 10 + (s.color === 'shield' ? 3 : 0), 0);

    const curScore = scoreOf(this.segments);
    const targetScore = scoreOf(targetChain);
    const shouldRebuild = targetChain.length > 0 && (targetScore > curScore || targetChain.length > this.segments.length);

    if (shouldRebuild) {
      this.detached = null;
      this.partingGapIndex = null;
      this.partingOpenPx = 0;
      this.partingVel = 0;
      this.partingTargetPx = 0;
      this.segments = targetChain.slice(0, MAX_SEGMENTS).map((seed, idx) => {
        const seg = this.createSegment(seed.color, seed.tier, idx);
        seg.spawnAnim = 1;
        seg.mergeFlash = 0.65;
        return seg;
      });
      this.chainChanged();
      this.positionSegmentsAlongTrail();
    }

    for (const seg of this.segments) {
      seg.hp = seg.maxHp;
      seg.healSuppressTimer = 0;
      seg.repairOverloadTimer = 0;
      seg.repairLock = 0;
      seg.orbitalOverloadTimer = 0;
      seg.regenPool = 0;
      seg.regenTimer = 0;
      seg.mergeFlash = Math.max(seg.mergeFlash, 0.55);
      if (seg.color === 'shield') {
        seg.fireCooldown = 0;
        activateDome(seg, this.activeSerpent);
      }
    }

    this.headCoreHp = this.headCoreMaxHp;
    this.headHealSuppressTimer = 0;
    this.headRepairLock = 0;
    this.headRegenPool = 0;
    this.headRegenTimer = 0;
    this.boostCooldown = 0;
    this.reviveGrace = 3.0;
    this.hints.damageChanged();
    return Math.max(0, this.segments.length - beforeCount);
  }

  /** Weak shields CANNOT extend the timer of an existing stronger shield! */
  applyShieldAround(sourceIdx: number, shieldHp: number, duration: number, maxTargets: number, source: PersonalShieldSource = 'forge'): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    for (const idx of [sourceIdx, sourceIdx - 1, sourceIdx + 1, sourceIdx - 2, sourceIdx + 2]) {
      if (out.length >= maxTargets) break;
      if (idx === -1) {
        const cur = this.headShieldTimer > 0 ? this.headShieldHp : 0;
        if (shieldHp >= cur) {
          this.headShieldHp = shieldHp;
          this.headShieldTimer = duration;
          out.push({ x: this.headX, y: this.headY });
        }
        continue;
      }
      const seg = this.segments[idx];
      if (!seg) continue;
      const cur = seg.shieldTimer > 0 ? seg.shieldHp : 0;
      if (shieldHp >= cur) {
        seg.shieldHp = shieldHp;
        seg.shieldTimer = duration;
        seg.shieldSource = source;
        out.push({ x: seg.x, y: seg.y });
      }
    }
    return out;
  }

  private createSegment(color: CoreColor, tier: CoreTier, index: number): SerpentSegment {
    const radius = TIER_RADIUS[tier];
    const maxHp = Math.round(TIER_SEGMENT_HP[tier] * this.armorHpMult);
    return {
      id: this.nextId++,
      color,
      tier,
      x: this.headX,
      y: this.headY + (index + 1) * (2 * radius + JOINT_GAP),
      angle: this.headAngle,
      turretAngle: this.headAngle,
      radius,
      hp: maxHp,
      maxHp,
      regenPool: 0, regenTimer: 0, orbitalOverloadTimer: 0,
      shieldHp: 0,
      shieldTimer: 0,
      fireCooldown: color === 'shield' ? 0 : Math.min(0.42, getWeaponSpec(color, tier).cooldown * 0.5),
      recoil: 0,
      mergeFlash: 0,
      spawnAnim: 0,
      hurtFlash: 0,
      damageHistory: [],
    };
  }

  private shortestAngle(from: number, to: number): number {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }
}
