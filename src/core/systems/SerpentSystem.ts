import { START_CHAIN } from '../data/armory';
import type { TypedEventBus } from '@rgc/game-kit/core';
import { CYBER_BOOST_MULTIPLIER, isOnBoostLane } from '../data/biomes';
import { capIncomingDamage, computeShieldDamage } from '../data/difficulty';
import { SERPENTS, type SerpentId } from '../data/serpents';
import { computeHeadBaseHp, tickTimer } from '../data/survival';
import { MergeHintCache } from './MergeHintCache';
import { findNextMerge, type SegmentSeed } from './MergeResolver';
import { SpineTrail } from './SpineTrail';
import { getWeaponSpec, TIER_SEGMENT_HP } from '../data/weapons';
import type { CoreColor, CoreEventMap, CoreTier, MergePreview, QuickDockPolicy, SerpentSegment, SteeringInput, ThemeId } from '../types';
import { CITY_BOUNDS, WORLD_HEIGHT, WORLD_WIDTH } from '../types';

export type { SegmentSeed } from './MergeResolver';
export interface InsertResult { index: number; merged: number; mixed: number; chainDepth: number; }

export const TIER_RADIUS: Record<CoreTier, number> = { 1: 21, 2: 26, 3: 32 };
const JOINT_GAP = -3;
export const MAX_SEGMENTS = 200;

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
    if (this.headShieldTimer > 0) {
      this.headShieldTimer = Math.max(0, this.headShieldTimer - dt);
      if (this.headShieldTimer === 0) this.headShieldHp = 0;
    }

    const laneMult = isOnBoostLane(theme, this.headX, this.headY) ? CYBER_BOOST_MULTIPLIER : 1;
    const speed = (this.isBoosting ? 290 : 178) * laneMult * profile.speedMult;
    let desiredAngle = this.headAngle;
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

    // Gentle wall steering near city perimeter
    const margin = 135;
    if (this.headX < CITY_BOUNDS.left + margin || this.headX > CITY_BOUNDS.right - margin
      || this.headY < CITY_BOUNDS.top + margin || this.headY > CITY_BOUNDS.bottom - margin) {
      desiredAngle = Math.atan2(WORLD_HEIGHT * 0.5 - this.headY, WORLD_WIDTH * 0.5 - this.headX);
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
      if (seg.repairLock && seg.repairLock > 0) seg.repairLock = tickTimer(seg.repairLock, dt);
      if (seg.markedTimer && seg.markedTimer > 0) {
        seg.markedTimer = Math.max(0, seg.markedTimer - dt);
        if (seg.markedTimer === 0) seg.markedByEnemyId = undefined;
      }
      if (seg.markImmunity && seg.markImmunity > 0) seg.markImmunity = Math.max(0, seg.markImmunity - dt);
      if (seg.shieldTimer > 0) {
        seg.shieldTimer = Math.max(0, seg.shieldTimer - dt);
        if (seg.shieldTimer === 0) { seg.shieldHp = 0; seg.blueShieldCapacity = undefined; }
      }
      // Carry sub-frame overshoot into the next salvo without banking idle time.
      seg.fireCooldown = seg.fireCooldown > 0 ? seg.fireCooldown - dt : 0;
      if (Math.abs(seg.fireCooldown) < 1e-9) seg.fireCooldown = 0;
      if (seg.fireCooldown > 0.35) {
        const patrol = seg.angle + Math.sin(this.combatTime * 1.8 + i * 1.3) * 0.55;
        seg.turretAngle += this.shortestAngle(seg.turretAngle, patrol) * Math.min(1, dt * 3);
      }
    }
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
    for (let d = 672; d >= 0; d -= 8) {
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

  /** Scan from the tail so ties preserve the existing frontline. Never trade rank for proximity. */
  findBestAutoDockSlot(color: CoreColor, tier: CoreTier, policy: QuickDockPolicy = 'expand'): number | null {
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
    this.chainChanged();
    return { index: lastIndex, merged, mixed, chainDepth };
  }

  /** Returns colors that can form a legal adjacent triple/chain merge at the given tier (prioritizing damaged cores!). */
  findLegalTripleColors(tier: 1 | 2): { damagedTriples: CoreColor[]; triples: CoreColor[]; mixes: CoreColor[] } {
    return this.hints.legalColors(this.segments, tier, this.colorMixUnlocked);
  }

  damageSegment(segmentId: number, amount: number, shieldBreak = 1, shieldPierce = 0): boolean {
    if (this.reviveGrace > 0 || (import.meta.env.DEV && this.devInvincible)) return false;
    const idx = this.segments.findIndex((s) => s.id === segmentId);
    if (idx < 0 || amount <= 0) return false;
    const seg = this.segments[idx];
    const hist = seg.damageHistory ?? (seg.damageHistory = []);
    const cappedAmount = capIncomingDamage(amount, TIER_SEGMENT_HP[seg.tier], this.combatTime, hist);
    if (cappedAmount <= 0) return false;
    const activeShield = seg.shieldTimer > 0 ? seg.shieldHp : 0;
    const { shieldLoss, hpDamage } = computeShieldDamage(cappedAmount, activeShield, shieldBreak, shieldPierce);
    if (shieldLoss > 0) {
      seg.shieldHp = Math.max(0, seg.shieldHp - shieldLoss);
      if (seg.shieldHp <= 0.01) {
        seg.shieldHp = 0;
        seg.shieldTimer = 0;
        const blueCapacity = seg.blueShieldCapacity;
        seg.blueShieldCapacity = undefined;
        this.events?.emit('segment:shield_break', { id: seg.id, x: seg.x, y: seg.y, blueCapacity });
      }
    }
    if (hpDamage <= 0) { seg.hurtFlash = 0.08; return false; }
    seg.hp = Math.max(0, seg.hp - hpDamage);
    this.hints.damageChanged();
    seg.hurtFlash = 0.16;
    if (seg.hp > 0) return false;
    this.segments.splice(idx, 1);
    this.events?.emit('segment:destroyed', { id: seg.id, index: idx, x: seg.x, y: seg.y, color: seg.color, tier: seg.tier });
    this.resolveMerges();
    this.positionSegmentsAlongTrail();
    return true;
  }

  healLowest(amount: number, count: number, bioArmor = false): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    const list: Array<{ ratio: number; apply: () => void; x: number; y: number }> = [];
    if (this.headCoreHp > 0 && this.headCoreHp < this.headCoreMaxHp && this.headRepairLock <= 0) {
      list.push({
        ratio: this.headCoreHp / Math.max(1, this.headCoreMaxHp),
        x: this.headX, y: this.headY,
        apply: () => {
          const actual = Math.min(this.headCoreMaxHp - this.headCoreHp, amount);
          if (actual <= 0) return;
          this.headCoreHp += actual;
          this.headRepairLock = 0.50;
          if (bioArmor) {
            const green = SERPENTS.alien.green;
            const excess = Math.min((amount - actual) * green.conversion, this.headCoreMaxHp * green.maxRatio);
            if (excess > this.headShieldHp) {
              this.headShieldHp = excess;
              this.headShieldTimer = green.seconds;
            }
          }
          this.events?.emit('segment:healed', { id: 0, amount: actual, hp: this.headCoreHp });
        },
      });
    }
    for (const seg of this.segments) {
      if ((seg.hp < seg.maxHp || bioArmor) && (!seg.repairLock || seg.repairLock <= 0)) {
        list.push({
          ratio: seg.hp / Math.max(1, seg.maxHp),
          x: seg.x, y: seg.y,
          apply: () => {
            const actual = Math.min(seg.maxHp - seg.hp, amount);
            if (bioArmor) {
              const green = SERPENTS.alien.green;
              const excess = Math.min((amount - actual) * green.conversion, seg.maxHp * green.maxRatio);
              if (excess > seg.shieldHp) {
                seg.shieldHp = excess;
                seg.shieldTimer = green.seconds;
                seg.blueShieldCapacity = undefined;
              }
            }
            seg.repairLock = 0.75;
            if (actual <= 0) return;
            seg.hp += actual;
            this.hints.damageChanged();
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

  /** Weak shields CANNOT extend the timer of an existing stronger shield! */
  applyShieldAround(sourceIdx: number, shieldHp: number, duration: number, maxTargets: number, blue = false): Array<{ x: number; y: number }> {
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
        seg.blueShieldCapacity = blue ? shieldHp : undefined;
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

  private shortestAngle(from: number, to: number): number {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }
}
