import type { TypedEventBus } from '@rgc/game-kit/core';
import { CYBER_BOOST_MULTIPLIER, isOnBoostLane } from '../data/biomes';
import { capIncomingDamage, computeShieldDamage } from '../data/difficulty';
import { getWeaponSpec, mixPrimaryColors, TIER_SEGMENT_HP } from '../data/weapons';
import type { CoreColor, CoreEventMap, CoreTier, MergePreview, PrimaryColor, SerpentSegment, SteeringInput, ThemeId } from '../types';
import { CITY_BOUNDS, WORLD_HEIGHT, WORLD_WIDTH } from '../types';

export interface SegmentSeed { color: CoreColor; tier: CoreTier; }
export interface InsertResult { index: number; merged: number; mixed: number; chainDepth: number; }
interface MergeStep { index: number; count: number; color: CoreColor; tier: CoreTier; sources?: [PrimaryColor, PrimaryColor]; }
interface TrailSample { x: number; y: number; dist: number; }

export const TIER_RADIUS: Record<CoreTier, number> = { 1: 21, 2: 26, 3: 32 };
const JOINT_GAP = -3;
const TRAIL_STEP = 4;
// Safe opening formation with zero auto-mix conflicts + instant red triple-merge invitation!
const START_CHAIN: SegmentSeed[] = [
  { color: 'red', tier: 1 }, { color: 'red', tier: 1 }, { color: 'orange', tier: 1 },
  { color: 'green', tier: 1 }, { color: 'blue', tier: 1 },
];
const MIN_TRAIL_DIST = 2400;
export const MAX_SEGMENTS = 60;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class SerpentSystem {
  headX = WORLD_WIDTH * 0.5;
  headY = WORLD_HEIGHT * 0.54;
  headAngle = -Math.PI / 2;
  headRadius = 29;
  headCoreHp = 180;
  headCoreMaxHp = 180;
  headShieldHp = 0;
  headShieldTimer = 0;
  headRepairLock = 0;
  headBiteTimer = 0;
  headJawOpen = 0.08;
  headBreathCooldown = 2.4;
  headBreathCharge = 0;
  headBreathActive = 0;
  boostTimer = 0;
  boostCooldown = 0;
  readonly boostDuration = 2.4;
  readonly boostMaxCooldown = 10;
  colorMixUnlocked = true;
  armorHpMult = 1;
  forgeTechEnabled = false;
  declare devInvincible?: boolean;
  segments: SerpentSegment[] = [];

  private nextId = 1;
  private elapsed = 0;
  private forgeShieldCooldown = 0;
  private totalDist = 0;
  private trail: TrailSample[] = [];
  private detached: { segment: SerpentSegment; originalIndex: number } | null = null;
  private baseDistances: number[] = [];
  private currentDistances: number[] = [];
  private partingGapIndex: number | null = null;
  private partingOpenPx = 0;
  private partingVel = 0;
  private partingTargetPx = 0;

  constructor(private readonly events?: TypedEventBus<CoreEventMap>, initial?: SegmentSeed[]) {
    this.reset(initial);
  }

  get isBoosting(): boolean { return this.boostTimer > 0; }

  setForgeTechEnabled(enabled: boolean): void {
    this.forgeTechEnabled = enabled;
  }

  reset(initial: SegmentSeed[] = START_CHAIN): void {
    this.nextId = 1;
    this.elapsed = 0;
    this.forgeShieldCooldown = 0;
    this.headX = WORLD_WIDTH * 0.5;
    this.headY = WORLD_HEIGHT * 0.54;
    this.headAngle = -Math.PI / 2;
    this.headCoreHp = 180;
    this.headCoreMaxHp = 180;
    this.headShieldHp = 0;
    this.headShieldTimer = 0;
    this.headRepairLock = 0;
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

    // Seed a curved, distance-parametrized spine sized dynamically to fit the initial chain (up to 60 ★3 pods).
    const initChain = initial.slice(0, MAX_SEGMENTS);
    let initChainLen = this.headRadius + 320;
    for (let i = 0; i < initChain.length; i += 1) {
      initChainLen += TIER_RADIUS[initChain[i].tier] * 2 + JOINT_GAP;
    }
    const maxLength = Math.max(MIN_TRAIL_DIST, initChainLen);
    this.totalDist = Math.ceil(maxLength / TRAIL_STEP) * TRAIL_STEP;
    this.trail = [{ x: this.headX, y: this.headY, dist: this.totalDist }];
    let x = this.headX, y = this.headY;
    for (let d = TRAIL_STEP; d <= this.totalDist; d += TRAIL_STEP) {
      const angle = this.headAngle - 0.81 * (1 - Math.cos(d / 79));
      x -= Math.cos(angle) * TRAIL_STEP;
      y -= Math.sin(angle) * TRAIL_STEP;
      this.trail.push({ x, y, dist: this.totalDist - d });
    }
    this.trail.reverse();
    this.segments = initChain.map((seed, idx) => this.createSegment(seed.color, seed.tier, idx));
    this.positionSegmentsAlongTrail();
  }

  activateBoost(): boolean {
    if (this.boostTimer > 0 || this.boostCooldown > 0) return false;
    this.boostTimer = this.boostDuration;
    this.boostCooldown = this.boostMaxCooldown;
    return true;
  }

  update(dt: number, input?: SteeringInput, theme: ThemeId = 'industrial'): void {
    if (dt <= 0) return;
    this.elapsed += dt;
    if (this.forgeShieldCooldown > 0) this.forgeShieldCooldown = Math.max(0, this.forgeShieldCooldown - dt);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (this.headBiteTimer > 0) this.headBiteTimer = Math.max(0, this.headBiteTimer - dt);
    if (this.headRepairLock > 0) this.headRepairLock = Math.max(0, this.headRepairLock - dt);
    if (this.headShieldTimer > 0) {
      this.headShieldTimer = Math.max(0, this.headShieldTimer - dt);
      if (this.headShieldTimer === 0) this.headShieldHp = 0;
    }

    const laneMult = isOnBoostLane(theme, this.headX, this.headY) ? CYBER_BOOST_MULTIPLIER : 1;
    const speed = (this.isBoosting ? 290 : 178) * laneMult;
    let desiredAngle = this.headAngle;
    if (input?.steerTarget) {
      const dx = input.steerTarget.x - this.headX;
      const dy = input.steerTarget.y - this.headY;
      if (Math.hypot(dx, dy) > 12) desiredAngle = Math.atan2(dy, dx);
    } else if (input?.steerDir && (Math.abs(input.steerDir.x) > 0.01 || Math.abs(input.steerDir.y) > 0.01)) {
      desiredAngle = Math.atan2(input.steerDir.y, input.steerDir.x);
    } else if (input?.autoTarget) {
      const base = Math.atan2(input.autoTarget.y - this.headY, input.autoTarget.x - this.headX);
      desiredAngle = base + Math.sin(this.elapsed * 2.1) * 0.24;
    } else {
      desiredAngle = this.headAngle + Math.sin(this.elapsed * 1.4) * 0.35 * dt;
    }

    // Gentle wall steering near city perimeter
    const margin = 135;
    if (this.headX < CITY_BOUNDS.left + margin || this.headX > CITY_BOUNDS.right - margin
      || this.headY < CITY_BOUNDS.top + margin || this.headY > CITY_BOUNDS.bottom - margin) {
      desiredAngle = Math.atan2(WORLD_HEIGHT * 0.5 - this.headY, WORLD_WIDTH * 0.5 - this.headX);
    }

    const turnRate = this.isBoosting ? 4.8 : 4.1;
    const diff = this.shortestAngle(this.headAngle, desiredAngle);
    this.headAngle += clamp(diff, -turnRate * dt, turnRate * dt);

    const prevX = this.headX;
    const prevY = this.headY;
    this.headX = clamp(this.headX + Math.cos(this.headAngle) * speed * dt, CITY_BOUNDS.left + 32, CITY_BOUNDS.right - 32);
    this.headY = clamp(this.headY + Math.sin(this.headAngle) * speed * dt, CITY_BOUNDS.top + 32, CITY_BOUNDS.bottom - 32);
    const stepDist = Math.hypot(this.headX - prevX, this.headY - prevY);

    const targetJaw = this.headBreathActive > 0
      ? 0.96 + Math.sin(this.elapsed * 38) * 0.08
      : this.headBreathCharge > 0
        ? 0.82
        : this.headBiteTimer > 0
          ? (this.headBiteTimer > 0.09 ? 0.72 : 0.0)
          : 0.1 + Math.sin(this.elapsed * 4.5) * 0.05;
    this.headJawOpen += (targetJaw - this.headJawOpen) * Math.min(1, dt * 20);

    // Distance-sampled smooth articulated trail!
    if (stepDist > 0.01) {
      this.totalDist += stepDist;
      const last = this.trail[this.trail.length - 1];
      if (!last || this.totalDist - last.dist >= TRAIL_STEP) {
        this.trail.push({ x: this.headX, y: this.headY, dist: this.totalDist });
        const minDist = this.totalDist - this.getRequiredTrailDist();
        while (this.trail.length > 2 && this.trail[1].dist < minDist) this.trail.shift();
      }
    }
    this.positionSegmentsAlongTrail();

    for (let i = 0; i < this.segments.length; i += 1) {
      const seg = this.segments[i];
      seg.recoil = Math.max(0, seg.recoil - dt * 5.2);
      seg.mergeFlash = Math.max(0, seg.mergeFlash - dt);
      seg.spawnAnim = Math.max(0, seg.spawnAnim - dt * 2.5);
      seg.hurtFlash = Math.max(0, seg.hurtFlash - dt);
      if (seg.repairLock && seg.repairLock > 0) seg.repairLock = Math.max(0, seg.repairLock - dt);
      if (seg.markedTimer && seg.markedTimer > 0) {
        seg.markedTimer = Math.max(0, seg.markedTimer - dt);
        if (seg.markedTimer === 0) seg.markedByEnemyId = undefined;
      }
      if (seg.markImmunity && seg.markImmunity > 0) seg.markImmunity = Math.max(0, seg.markImmunity - dt);
      if (seg.shieldTimer > 0) {
        seg.shieldTimer = Math.max(0, seg.shieldTimer - dt);
        if (seg.shieldTimer === 0) seg.shieldHp = 0;
      }
      seg.fireCooldown = Math.max(0, seg.fireCooldown - dt);
      if (seg.fireCooldown > 0.35) {
        const patrol = seg.angle + Math.sin(this.elapsed * 1.8 + i * 1.3) * 0.55;
        seg.turretAngle += this.shortestAngle(seg.turretAngle, patrol) * Math.min(1, dt * 3);
      }
    }
  }

  setArmorMultiplier(mult: number): void {
    this.armorHpMult = Math.max(1, mult);
  }

  /** Samples world coordinates & forward tangent along the serpent's curved spine at `distance` behind the head. */
  sampleSpine(distance: number): { x: number; y: number; angle: number; distance: number } {
    const d = this.totalDist - Math.max(0, distance);
    const p = this.sampleTrail(d);
    const a = this.sampleTrail(d + 7);
    const b = this.sampleTrail(d - 7);
    return { x: p.x, y: p.y, angle: Math.atan2(a.y - b.y, a.x - b.x), distance };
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
    if (realDt <= 0) return;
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

  private getRequiredTrailDist(): number {
    let chainLen = this.headRadius + 240;
    for (let i = 0; i < this.segments.length; i += 1) {
      chainLen += this.segments[i].radius * 2 + JOINT_GAP;
    }
    return Math.max(MIN_TRAIL_DIST, chainLen + 650);
  }

  private positionSegmentsAlongTrail(): void {
    this.baseDistances = [];
    this.currentDistances = [];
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
      const pose = this.sampleSpine(d);
      seg.x = pose.x;
      seg.y = pose.y;
      seg.angle = pose.angle;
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
      const d = this.totalDist - (this.lastTailDist + o.extra);
      const pos = this.sampleTrail(d);
      const ahead = this.sampleTrail(d + 14);
      const baseAngle = Math.atan2(ahead.y - pos.y, ahead.x - pos.x);
      const sway = Math.sin(this.elapsed * wagFreq - i * 1.1) * o.sway * wagAmp;
      const nx = -Math.sin(baseAngle);
      const ny = Math.cos(baseAngle);
      out.push({
        x: pos.x + nx * sway,
        y: pos.y + ny * sway,
        angle: baseAngle + Math.cos(this.elapsed * wagFreq - i * 1.1) * 0.1 * wagAmp,
        radius: o.radius,
      });
    }
    return out;
  }

  private sampleTrail(targetDist: number): { x: number; y: number } {
    const t = this.trail;
    if (t.length === 0) return { x: this.headX, y: this.headY };
    if (targetDist >= t[t.length - 1].dist) return { x: this.headX, y: this.headY };
    if (targetDist <= t[0].dist) return { x: t[0].x, y: t[0].y };
    let lo = 0;
    let hi = t.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (t[mid].dist <= targetDist) lo = mid;
      else hi = mid;
    }
    const a = t[lo];
    const b = t[hi];
    const r = (targetDist - a.dist) / Math.max(0.001, b.dist - a.dist);
    return { x: a.x + (b.x - a.x) * r, y: a.y + (b.y - a.y) * r };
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
    const clamped = clamp(index, 0, this.segments.length);
    const dists = useParted ? this.currentDistances : this.baseDistances;
    if (this.segments.length === 0) {
      return this.sampleSpine(this.headRadius + TIER_RADIUS[1] + JOINT_GAP);
    }
    if (clamped === 0) {
      const firstD = dists[0] ?? (this.headRadius + this.segments[0].radius + JOINT_GAP);
      return this.sampleSpine((this.headRadius * 0.5 + firstD) * 0.5);
    }
    if (clamped >= this.segments.length) {
      const lastIdx = this.segments.length - 1;
      const lastD = dists[lastIdx] ?? (this.headRadius + TIER_RADIUS[1]);
      return this.sampleSpine(lastD + this.segments[lastIdx].radius * 1.65);
    }
    const prevD = dists[clamped - 1] ?? 0;
    const nextD = dists[clamped] ?? prevD + 38;
    return this.sampleSpine((prevD + nextD) * 0.5);
  }

  getGapPoint(index: number): { x: number; y: number } {
    const p = this.getGapPose(index, false);
    return { x: p.x, y: p.y };
  }

  detachSegment(index: number): SerpentSegment | null {
    if (this.detached || !Number.isInteger(index) || index < 0 || index >= this.segments.length) return null;
    const [seg] = this.segments.splice(index, 1);
    this.detached = { segment: seg, originalIndex: index };
    this.positionSegmentsAlongTrail();
    return seg;
  }

  restoreDetachedSegment(): void {
    if (!this.detached) return;
    const { segment, originalIndex } = this.detached;
    this.segments.splice(clamp(originalIndex, 0, this.segments.length), 0, segment);
    this.detached = null;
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
      const a = this.getGapPose(i, false);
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
    const excluded = this.segments.findIndex((s) => s.id === excludeSegmentId);
    const insertIndex = excluded >= 0 && excluded < gap ? gap - 1 : gap;
    const sim: Array<SegmentSeed & { id?: number }> = this.segments
      .filter((_, i) => i !== excluded)
      .map((s) => ({ color: s.color, tier: s.tier, id: s.id }));
    sim.splice(insertIndex, 0, { color, tier, id: undefined });

    let depth = 0;
    let result: SegmentSeed = { color, tier };
    let kind: MergePreview['kind'] = 'insert';
    let firstStepParticipantIds: number[] = [];
    const baseSpec = getWeaponSpec(color, tier);
    let label = excludeSegmentId === undefined
      ? `接入 · ${baseSpec.name}`
      : `移位 · ${baseSpec.name}`;
    let detail = excludeSegmentId === undefined ? baseSpec.tagline : '调整蛇身火力站位';
    // Clarify immediately if placed beside same-color core of different star tier or max ★3!
    const leftNbr = sim[insertIndex - 1];
    const rightNbr = sim[insertIndex + 1];
    const diffTierSameColor = [leftNbr, rightNbr].find((n) => n && n.color === color && n.tier !== tier);
    if (tier === 3 && ((leftNbr?.color === color && leftNbr.tier === 3) || (rightNbr?.color === color && rightNbr.tier === 3))) {
      detail = '已达最高星级 ★3，无法继续升星';
    } else if (diffTierSameColor) {
      detail = `同色需同星级才可三合一（当前 ★${tier} vs 相邻 ★${diffTierSameColor.tier}）`;
    }
    for (let step = this.nextMerge(sim); step; step = this.nextMerge(sim)) {
      if (depth === 0) {
        firstStepParticipantIds = sim
          .slice(step.index, step.index + step.count)
          .map((item) => item.id)
          .filter((id): id is number => typeof id === 'number');
      }
      sim.splice(step.index, step.count, step);
      result = step;
      depth += 1;
      const spec = getWeaponSpec(step.color, step.tier);
      if (step.count === 3) {
        kind = 'upgrade';
        label = `${spec.colorLabel}×3 → ★${step.tier} ${spec.name}!`;
        detail = step.tier === 3 ? '火力 ×10.7 · 终极重甲' : '火力 ×3.2 · 装甲翻倍';
      } else {
        kind = 'mix';
        label = `${spec.recipeText} → ${spec.colorLabel}·${spec.name}!`;
        detail = spec.tagline;
      }
    }
    if (sim.length > MAX_SEGMENTS) return null;
    if (depth > 1) {
      const finalSpec = getWeaponSpec(result.color, result.tier);
      kind = 'chain';
      label = `连锁 ×${depth} → ★${result.tier} ${finalSpec.name}!`;
      detail = `多段进化 · ${finalSpec.tagline}`;
    }
    return {
      insertIndex, kind, resultColor: result.color, resultTier: result.tier,
      label, detail, worldX: pt.x, worldY: pt.y, spineAngle: pt.angle,
      participantIds: firstStepParticipantIds,
    };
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
    const candidates: Array<{ preview: MergePreview; score: number }> = [];
    for (let i = 0; i <= this.segments.length; i += 1) {
      const a = this.getGapPose(i, false);
      const d = Math.hypot(worldX - a.x, worldY - a.y);
      if (d > magnetRadius) continue;
      const preview = this.evaluateGapPreview(i, color, tier, excludeSegmentId);
      if (!preview) continue;
      const priorityBonus = preview.kind === 'chain' ? 75 : preview.kind === 'upgrade' ? 62 : 0;
      const hystBonus = i === preferredGap ? 14 : 0;
      candidates.push({ preview, score: d - priorityBonus - hystBonus });
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0]?.preview ?? null;
  }

  /** Finds the best far-range recommended target slot (prioritizes chain/upgrade/mix over plain insert). */
  findRecommendedGuide(worldX: number, worldY: number, color: CoreColor, tier: CoreTier, maxRadius: number): MergePreview | null {
    let best: MergePreview | null = null;
    let bestScore = -Infinity;
    const priority: Record<MergePreview['kind'], number> = { chain: 4000, upgrade: 3000, mix: 2000, insert: 1000 };
    for (let i = 0; i <= this.segments.length; i += 1) {
      const pt = this.getGapPoint(i);
      const dist = Math.hypot(worldX - pt.x, worldY - pt.y);
      if (dist > maxRadius) continue;
      const preview = this.evaluateGapPreview(i, color, tier);
      if (!preview) continue;
      const score = priority[preview.kind] - dist;
      if (score > bestScore) {
        bestScore = score;
        best = preview;
      }
    }
    return best;
  }

  insertCore(index: number, color: CoreColor, tier: CoreTier, worldX = this.headX, worldY = this.headY): InsertResult {
    if (this.segments.length >= MAX_SEGMENTS) {
      const sim = this.segments.map((s) => ({ color: s.color, tier: s.tier }));
      sim.splice(clamp(index, 0, sim.length), 0, { color, tier });
      if (!this.nextMerge(sim)) return { index: -1, merged: 0, mixed: 0, chainDepth: 0 };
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
    for (let step = this.nextMerge(this.segments); step; step = this.nextMerge(this.segments)) {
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
    return { index: lastIndex, merged, mixed, chainDepth };
  }

  /** Returns primary colors that can form a legal adjacent triple/chain merge at the given tier (prioritizing damaged cores!). */
  findLegalTripleColors(tier: 1 | 2): { damagedTriples: PrimaryColor[]; triples: PrimaryColor[]; mixes: PrimaryColor[] } {
    const primaries: PrimaryColor[] = ['red', 'yellow', 'blue'];
    const damagedTriples: PrimaryColor[] = [];
    const triples: PrimaryColor[] = [];
    const mixes: PrimaryColor[] = [];

    for (const color of primaries) {
      let hasDamagedTriple = false;
      let hasTriple = false;
      let hasMix = false;
      for (let gap = 0; gap <= this.segments.length; gap += 1) {
        const preview = this.evaluateGapPreview(gap, color, tier);
        if (!preview) continue;
        if (preview.kind === 'upgrade' || preview.kind === 'chain') {
          hasTriple = true;
          const partIds = preview.participantIds ?? [];
          if (partIds.some((id) => {
            const seg = this.segments.find((s) => s.id === id);
            return seg ? seg.hp / Math.max(1, seg.maxHp) < 0.72 : false;
          })) {
            hasDamagedTriple = true;
          }
        } else if (preview.kind === 'mix') {
          hasMix = true;
        }
      }
      if (hasDamagedTriple) damagedTriples.push(color);
      else if (hasTriple) triples.push(color);
      else if (hasMix) mixes.push(color);
    }
    return { damagedTriples, triples, mixes };
  }

  damageSegment(segmentId: number, amount: number, shieldBreak = 1, shieldPierce = 0): boolean {
    if (import.meta.env.DEV && this.devInvincible) return false;
    const idx = this.segments.findIndex((s) => s.id === segmentId);
    if (idx < 0 || amount <= 0) return false;
    const seg = this.segments[idx];
    const hist = seg.damageHistory ?? (seg.damageHistory = []);
    const cappedAmount = capIncomingDamage(amount, seg.maxHp, this.elapsed, hist);
    if (cappedAmount <= 0) return false;
    const activeShield = seg.shieldTimer > 0 ? seg.shieldHp : 0;
    const { shieldLoss, hpDamage } = computeShieldDamage(cappedAmount, activeShield, shieldBreak, shieldPierce);
    if (shieldLoss > 0) {
      seg.shieldHp = Math.max(0, seg.shieldHp - shieldLoss);
      if (seg.shieldHp <= 0.01) {
        seg.shieldHp = 0;
        seg.shieldTimer = 0;
        this.events?.emit('segment:shield_break', { id: seg.id, x: seg.x, y: seg.y });
      }
    }
    if (hpDamage <= 0) { seg.hurtFlash = 0.08; return false; }
    seg.hp = Math.max(0, seg.hp - hpDamage);
    seg.hurtFlash = 0.16;
    if (seg.hp > 0) return false;
    this.segments.splice(idx, 1);
    this.events?.emit('segment:destroyed', { id: seg.id, index: idx, x: seg.x, y: seg.y, color: seg.color, tier: seg.tier });
    this.resolveMerges();
    this.positionSegmentsAlongTrail();
    return true;
  }

  healLowest(amount: number, count: number): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    const list: Array<{ ratio: number; apply: () => void; x: number; y: number }> = [];
    if (this.headCoreHp < this.headCoreMaxHp && this.headRepairLock <= 0) {
      list.push({
        ratio: this.headCoreHp / Math.max(1, this.headCoreMaxHp),
        x: this.headX, y: this.headY,
        apply: () => {
          const actual = Math.min(this.headCoreMaxHp - this.headCoreHp, amount);
          if (actual <= 0) return;
          this.headCoreHp += actual;
          this.headRepairLock = 0.9;
          this.events?.emit('segment:healed', { id: 0, amount: actual, hp: this.headCoreHp });
        },
      });
    }
    for (const seg of this.segments) {
      if (seg.hp < seg.maxHp && (!seg.repairLock || seg.repairLock <= 0)) {
        list.push({
          ratio: seg.hp / Math.max(1, seg.maxHp),
          x: seg.x, y: seg.y,
          apply: () => {
            const actual = Math.min(seg.maxHp - seg.hp, amount);
            if (actual <= 0) return;
            seg.hp += actual;
            seg.repairLock = 0.9;
            this.events?.emit('segment:healed', { id: seg.id, amount: actual, hp: seg.hp });
          },
        });
      }
    }
    list.sort((a, b) => a.ratio - b.ratio);
    for (let i = 0; i < Math.min(count, list.length); i += 1) {
      list[i].apply();
      out.push({ x: list[i].x, y: list[i].y });
    }
    return out;
  }

  healAll(amount: number): void {
    this.headCoreHp = Math.min(this.headCoreMaxHp, this.headCoreHp + amount);
    for (const seg of this.segments) seg.hp = Math.min(seg.maxHp, seg.hp + amount);
  }

  /** Weak shields CANNOT extend the timer of an existing stronger shield! */
  applyShieldAround(sourceIdx: number, shieldHp: number, duration: number, maxTargets: number): Array<{ x: number; y: number }> {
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
      shieldHp: 0,
      shieldTimer: 0,
      fireCooldown: Math.min(0.42, getWeaponSpec(color, tier).cooldown * 0.5),
      recoil: 0,
      mergeFlash: 0,
      spawnAnim: 0,
      hurtFlash: 0,
      damageHistory: [],
    };
  }

  private isPrimary(c: CoreColor): c is PrimaryColor {
    return c === 'red' || c === 'yellow' || c === 'blue';
  }

  private nextMerge(items: readonly SegmentSeed[]): MergeStep | null {
    for (let i = 0; i + 2 < items.length; i += 1) {
      const a = items[i]; const b = items[i + 1]; const c = items[i + 2];
      if (a.color === b.color && b.color === c.color && a.tier === b.tier && b.tier === c.tier && a.tier < 3) {
        return { index: i, count: 3, color: a.color, tier: a.tier === 1 ? 2 : 3 };
      }
    }
    if (!this.colorMixUnlocked) return null;
    for (let i = 0; i + 1 < items.length; i += 1) {
      const a = items[i]; const b = items[i + 1];
      if (!this.isPrimary(a.color) || !this.isPrimary(b.color) || a.tier !== b.tier) continue;
      const mixed = mixPrimaryColors(a.color, b.color);
      if (mixed) return { index: i, count: 2, color: mixed, tier: a.tier, sources: [a.color, b.color] };
    }
    return null;
  }

  private shortestAngle(from: number, to: number): number {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }
}
