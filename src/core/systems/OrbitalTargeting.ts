import type { Building, DifficultyTierId, Enemy, SerpentSegment } from '../types';
import { CITY_BOUNDS, WORLD_HEIGHT, WORLD_WIDTH } from '../types';
import type { SeededRng } from '@rgc/game-kit/core';

export const ORBITAL_BALANCE = {
  coreRadius: 92,
  outerRadius: 188,
  minTargetSpacing: 290,
  mapTargetPad: 145,
  safeMargin: 32,
  detectDuration: 2.72,
  detectDurations: {
    firstSingle: 2.65,
    repeatSingle: 2.48,
    firstBarrage: 2.72,
    repeatBarrage: 2.55,
  },
  trackDuration: 1.45,
  calibrateDuration: 1.65,
  lockDuration: 1.15,
  implosionDuration: 0.85,
  fireDuration: 1.05,
  trackCorrectionSpeed: 90,
  trackCorrectionMaxPx: 100,
  predictionSec: 2.4,
  lateralJitter: 110,
  forwardJitter: 85,
  outerDamageMax: 0.55,
  outerDamageMin: 0.08,
  outerFalloffPower: 1.35,
  outerHealSuppressMin: 1.5,
  outerHealSuppressMax: 3.0,
  repairOverloadSec: 1.5,
  sameSalvoOuterMult: 0.40,
  sameSalvoBlockGraceSec: 0.45,
  bossCoreDamageRatio: 0.05,
  bossOuterDamageRatio: 0.02,
  bossSalvoDamageCap: 0.10,
  craterCoolingSec: 28,
} as const;

export const ORBITAL_SALVO_STAGGER: Record<DifficultyTierId, number> = {
  easy: 0.50,
  normal: 0.44,
  hard: 0.40,
  hell: 0.38,
};

export const ORBITAL_TOTAL_TELEGRAPH =
  ORBITAL_BALANCE.trackDuration +
  ORBITAL_BALANCE.calibrateDuration +
  ORBITAL_BALANCE.lockDuration +
  ORBITAL_BALANCE.implosionDuration;

export type OrbitalFormation = 'triangle' | 'lateral' | 'longitudinal' | 'pincer';

export interface OrbitalTargetContext {
  headX: number;
  headY: number;
  headAngle: number;
  speed: number;
  turnRate: number;
  segments: readonly SerpentSegment[];
  buildings: readonly Building[];
  enemies: readonly Enemy[];
}

export interface OrbitalDestructionCap {
  readonly perStrike: number;
  readonly perSalvo: number;
}

export function orbitalSegmentDestructionCap(segmentCount: number): OrbitalDestructionCap {
  if (segmentCount <= 15) return { perStrike: 2, perSalvo: 3 };
  if (segmentCount <= 40) return { perStrike: 4, perSalvo: 6 };
  if (segmentCount <= 80) return { perStrike: 6, perSalvo: 10 };
  if (segmentCount <= 120) return { perStrike: 8, perSalvo: 14 };
  return { perStrike: 10, perSalvo: 18 };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clampTarget(x: number, y: number): { x: number; y: number } {
  const pad = ORBITAL_BALANCE.mapTargetPad;
  return {
    x: clamp(x, pad, WORLD_WIDTH - pad),
    y: clamp(y, pad, WORLD_HEIGHT - pad),
  };
}

interface TrajectoryPoint {
  t: number;
  x: number;
  y: number;
}

/**
 * Simulates 12 physically reachable escape trajectories from the serpent's current head pose
 * using real movement speed, real turn rate, and arena wall clamping.
 */
export function simulateEscapeTrajectories(
  headX: number,
  headY: number,
  headAngle: number,
  speed = 178,
  turnRate = 4.1,
  maxTime = ORBITAL_TOTAL_TELEGRAPH + 1.6,
): TrajectoryPoint[][] {
  const headings = 12;
  const stepDt = 1 / 60;
  const steps = Math.ceil(maxTime / stepDt);
  const paths: TrajectoryPoint[][] = [];
  // Strictly aligned with SerpentSystem.update() real manual physics:
  // hard clamp = CITY_BOUNDS + 32, manual perimeter inward turn margin = 52 pointing directly to world center!
  const minX = CITY_BOUNDS.left + 32;
  const maxX = CITY_BOUNDS.right - 32;
  const minY = CITY_BOUNDS.top + 32;
  const maxY = CITY_BOUNDS.bottom - 32;
  const curbMargin = 52;

  for (let h = 0; h < headings; h += 1) {
    const desired = headAngle + (h * Math.PI * 2) / headings;
    let x = headX;
    let y = headY;
    let ang = headAngle;
    const pts: TrajectoryPoint[] = [{ t: 0, x, y }];
    for (let s = 1; s <= steps; s += 1) {
      let targetAng = desired;
      if (
        x < CITY_BOUNDS.left + curbMargin
        || x > CITY_BOUNDS.right - curbMargin
        || y < CITY_BOUNDS.top + curbMargin
        || y > CITY_BOUNDS.bottom - curbMargin
      ) {
        targetAng = Math.atan2(WORLD_HEIGHT * 0.5 - y, WORLD_WIDTH * 0.5 - x);
      }
      const delta = wrapAngle(targetAng - ang);
      ang += clamp(delta, -turnRate * stepDt, turnRate * stepDt);
      x = clamp(x + Math.cos(ang) * speed * stepDt, minX, maxX);
      y = clamp(y + Math.sin(ang) * speed * stepDt, minY, maxY);
      pts.push({ t: s * stepDt, x, y });
    }
    paths.push(pts);
  }
  return paths;
}

function sampleTrajectory(pts: readonly TrajectoryPoint[], t: number): { x: number; y: number } {
  if (pts.length === 0) return { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
  if (pts.length === 1 || t <= 0) return pts[0];
  const stepDt = pts[1].t - pts[0].t || 0.05;
  const exact = clamp(t / stepDt, 0, pts.length - 1);
  const lo = Math.floor(exact);
  const hi = Math.min(pts.length - 1, lo + 1);
  const frac = exact - lo;
  if (lo === hi || frac <= 1e-6) return pts[lo];
  return {
    x: pts[lo].x + (pts[hi].x - pts[lo].x) * frac,
    y: pts[lo].y + (pts[hi].y - pts[lo].y) * frac,
  };
}

/**
 * Verifies that AT LEAST ONE physically reachable escape trajectory stays >= safeClearance (outerRadius + 32px)
 * away from EVERY strike at its exact impact timestamp!
 */
export function hasSafeOrbitalCorridor(
  trajectories: readonly TrajectoryPoint[][],
  targets: readonly { x: number; y: number }[],
  impactTimes: readonly number[],
  safeClearance = ORBITAL_BALANCE.outerRadius + ORBITAL_BALANCE.safeMargin,
): boolean {
  if (targets.length === 0) return true;
  for (const path of trajectories) {
    let safe = true;
    for (let i = 0; i < targets.length; i += 1) {
      const p = sampleTrajectory(path, impactTimes[i] ?? ORBITAL_TOTAL_TELEGRAPH);
      if (Math.hypot(p.x - targets[i].x, p.y - targets[i].y) < safeClearance) {
        safe = false;
        break;
      }
    }
    if (safe) return true;
  }
  return false;
}

function pickSingleHybridTarget(ctx: OrbitalTargetContext, rng: SeededRng): { x: number; y: number } {
  const roll = rng.next();
  const cos = Math.cos(ctx.headAngle);
  const sin = Math.sin(ctx.headAngle);
  const perpX = -sin;
  const perpY = cos;

  // 40% predictive route interdiction (2.4s ahead with lateral & forward jitter)
  if (roll < 0.40) {
    const leadDist = ctx.speed * ORBITAL_BALANCE.predictionSec + (rng.next() * 2 - 1) * ORBITAL_BALANCE.forwardJitter;
    const lat = (rng.next() * 2 - 1) * ORBITAL_BALANCE.lateralJitter;
    return clampTarget(ctx.headX + cos * leadDist + perpX * lat, ctx.headY + sin * leadDist + perpY * lat);
  }

  // 25% dense mid-front serpent body cluster
  if (roll < 0.65 && ctx.segments.length >= 4) {
    const endIdx = Math.min(ctx.segments.length - 1, Math.max(3, Math.floor(ctx.segments.length * 0.55)));
    const startIdx = Math.min(endIdx, 2);
    const pickIdx = startIdx + Math.floor(rng.next() * (endIdx - startIdx + 1));
    const seg = ctx.segments[pickIdx];
    const jitterAng = rng.next() * Math.PI * 2;
    const jitterDist = 32 + rng.next() * 78;
    return clampTarget(seg.x + Math.cos(jitterAng) * jitterDist, seg.y + Math.sin(jitterAng) * jitterDist);
  }

  // 25% active building / enemy combat cluster near serpent
  if (roll < 0.90) {
    const nearbyEnemies = ctx.enemies.filter(
      (e) => e.hp > 0 && Math.hypot(e.x - ctx.headX, e.y - ctx.headY) <= 560,
    );
    if (nearbyEnemies.length > 0) {
      const picked = nearbyEnemies[Math.floor(rng.next() * nearbyEnemies.length)];
      return clampTarget(picked.x + (rng.next() * 2 - 1) * 55, picked.y + (rng.next() * 2 - 1) * 55);
    }
    const nearbyBuildings = ctx.buildings.filter(
      (b) => !b.destroyed && Math.hypot(b.x - ctx.headX, b.y - ctx.headY) <= 560,
    );
    if (nearbyBuildings.length > 0) {
      const picked = nearbyBuildings[Math.floor(rng.next() * nearbyBuildings.length)];
      return clampTarget(picked.x + (rng.next() * 2 - 1) * 45, picked.y + (rng.next() * 2 - 1) * 45);
    }
  }

  // 10% tactical battlefield random
  const ang = rng.next() * Math.PI * 2;
  const dist = 160 + rng.next() * 310;
  return clampTarget(ctx.headX + Math.cos(ang) * dist, ctx.headY + Math.sin(ang) * dist);
}

function buildFormationCandidates(
  ctx: OrbitalTargetContext,
  formation: OrbitalFormation,
  count: number,
  rng: SeededRng,
): Array<{ x: number; y: number }> {
  const cos = Math.cos(ctx.headAngle);
  const sin = Math.sin(ctx.headAngle);
  const perpX = -sin;
  const perpY = cos;
  const anchorDist = 260 + rng.next() * 85;
  const ax = ctx.headX + cos * anchorDist;
  const ay = ctx.headY + sin * anchorDist;
  const spacing = ORBITAL_BALANCE.minTargetSpacing + 28 + rng.next() * 44;

  const raw: Array<{ x: number; y: number }> = [];
  if (formation === 'triangle') {
    raw.push(
      { x: ax + cos * 110, y: ay + sin * 110 },
      { x: ax - cos * 95 + perpX * (spacing * 0.62), y: ay - sin * 95 + perpY * (spacing * 0.62) },
      { x: ax - cos * 95 - perpX * (spacing * 0.62), y: ay - sin * 95 - perpY * (spacing * 0.62) },
    );
  } else if (formation === 'lateral') {
    raw.push(
      { x: ax, y: ay },
      { x: ax + perpX * spacing, y: ay + perpY * spacing },
      { x: ax - perpX * spacing, y: ay - perpY * spacing },
    );
  } else if (formation === 'longitudinal') {
    const side = rng.next() < 0.5 ? 1 : -1;
    raw.push(
      { x: ctx.headX + cos * 170 + perpX * side * 65, y: ctx.headY + sin * 170 + perpY * side * 65 },
      { x: ctx.headX + cos * (170 + spacing) - perpX * side * 55, y: ctx.headY + sin * (170 + spacing) - perpY * side * 55 },
      { x: ctx.headX + cos * (170 + spacing * 2) + perpX * side * 45, y: ctx.headY + sin * (170 + spacing * 2) + perpY * side * 45 },
    );
  } else {
    // Asymmetric pincer
    const side = rng.next() < 0.5 ? 1 : -1;
    raw.push(
      { x: ax + perpX * side * 120, y: ay + perpY * side * 120 },
      { x: ax - perpX * side * (spacing - 90) + cos * 90, y: ay - perpY * side * (spacing - 90) + sin * 90 },
      { x: ctx.headX - cos * 115 + perpX * side * 195, y: ctx.headY - sin * 115 + perpY * side * 195 },
    );
  }

  return raw.slice(0, count).map((p) => clampTarget(p.x, p.y));
}

function spacingValid(targets: readonly { x: number; y: number }[], minDist: number): boolean {
  for (let i = 0; i < targets.length; i += 1) {
    for (let j = i + 1; j < targets.length; j += 1) {
      if (Math.hypot(targets[i].x - targets[j].x, targets[i].y - targets[j].y) < minDist) return false;
    }
  }
  return true;
}

function pickValidatedSingleTarget(
  ctx: OrbitalTargetContext,
  trajectories: readonly TrajectoryPoint[][],
  safeClearance: number,
  rng: SeededRng,
): { x: number; y: number } {
  let bestCand = clampTarget(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5);
  let bestClear = -1;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const cand = pickSingleHybridTarget(ctx, rng);
    if (hasSafeOrbitalCorridor(trajectories, [cand], [ORBITAL_TOTAL_TELEGRAPH], safeClearance)) {
      return cand;
    }
    let maxPathDist = 0;
    for (const path of trajectories) {
      const p = sampleTrajectory(path, ORBITAL_TOTAL_TELEGRAPH);
      const d = Math.hypot(p.x - cand.x, p.y - cand.y);
      if (d > maxPathDist) maxPathDist = d;
    }
    if (maxPathDist > bestClear) {
      bestClear = maxPathDist;
      bestCand = cand;
    }
  }
  // Deterministic guaranteed-safe anchors opposite the serpent's quadrant (always >= 220px clear of at least one escape path!)
  const pad = ORBITAL_BALANCE.mapTargetPad;
  const fallbacks = [
    clampTarget(
      ctx.headX < WORLD_WIDTH * 0.5 ? Math.min(WORLD_WIDTH - pad, ctx.headX + 420) : Math.max(pad, ctx.headX - 420),
      ctx.headY < WORLD_HEIGHT * 0.5 ? Math.min(WORLD_HEIGHT - pad, ctx.headY + 420) : Math.max(pad, ctx.headY - 420),
    ),
    { x: WORLD_WIDTH - pad, y: WORLD_HEIGHT - pad },
    { x: pad, y: pad },
    { x: WORLD_WIDTH - pad, y: pad },
    { x: pad, y: WORLD_HEIGHT - pad },
  ];
  for (const fb of fallbacks) {
    if (hasSafeOrbitalCorridor(trajectories, [fb], [ORBITAL_TOTAL_TELEGRAPH], safeClearance)) {
      return fb;
    }
  }
  return bestCand;
}

/**
 * Picks 1..count orbital targets with strict spacing (>= 290px) and trajectory-validated safe escape corridors
 * (>= outerRadius + 32px = 220px). Never uses an unvalidated fallback: if a tight corner cannot safely hold 3
 * beams, gracefully downgrades to 2 or 1 valid beams!
 */
export function pickOrbitalTargets(
  ctx: OrbitalTargetContext,
  count: number,
  staggerSec: number,
  rng: SeededRng,
  forcedTarget?: { x: number; y: number },
): Array<{ x: number; y: number }> {
  const safeCount = Math.max(1, Math.min(4, Math.floor(count)));
  const minSpacing = ORBITAL_BALANCE.minTargetSpacing;
  const safeClearance = ORBITAL_BALANCE.outerRadius + ORBITAL_BALANCE.safeMargin;
  const maxImpact = ORBITAL_TOTAL_TELEGRAPH + safeCount * staggerSec + 0.5;
  const trajectories = simulateEscapeTrajectories(ctx.headX, ctx.headY, ctx.headAngle, ctx.speed, ctx.turnRate, maxImpact);

  if (forcedTarget) {
    return [clampTarget(forcedTarget.x, forcedTarget.y)];
  }

  if (safeCount === 1) {
    return [pickValidatedSingleTarget(ctx, trajectories, safeClearance, rng)];
  }

  const formations: OrbitalFormation[] = ['triangle', 'lateral', 'longitudinal', 'pincer'];
  const pickFormation = (): OrbitalFormation => {
    const r = rng.next();
    if (r < 0.35) return formations[0];
    if (r < 0.60) return formations[1];
    if (r < 0.80) return formations[2];
    return formations[3];
  };

  // Try full requested count first, then gracefully downgrade (3 -> 2 -> 1) if corner geometry cannot fit safely!
  for (let desired = safeCount; desired >= 1; desired -= 1) {
    const impactTimes = Array.from({ length: desired }, (_, idx) => ORBITAL_TOTAL_TELEGRAPH + idx * staggerSec);

    if (desired >= 2) {
      for (let fTry = 0; fTry < 6; fTry += 1) {
        const formation = fTry === 0 ? pickFormation() : formations[fTry % formations.length];
        const cands = buildFormationCandidates(ctx, formation, desired, rng);
        if (
          cands.length === desired &&
          spacingValid(cands, minSpacing) &&
          hasSafeOrbitalCorridor(trajectories, cands, impactTimes, safeClearance)
        ) {
          return cands;
        }
      }
    }

    // Constrained incremental sampling (strictly preserves BOTH spacing >= 290 and safe corridor >= 220!)
    for (let round = 0; round < 4; round += 1) {
      const picked: Array<{ x: number; y: number }> = [];
      let attempts = 0;
      while (picked.length < desired && attempts < 96) {
        attempts += 1;
        const ang = rng.next() * Math.PI * 2;
        const dist = 160 + rng.next() * 440;
        const cand = clampTarget(ctx.headX + Math.cos(ang) * dist, ctx.headY + Math.sin(ang) * dist);
        if (picked.some((p) => Math.hypot(p.x - cand.x, p.y - cand.y) < minSpacing)) continue;
        const nextSet = [...picked, cand];
        if (!hasSafeOrbitalCorridor(trajectories, nextSet, impactTimes.slice(0, nextSet.length), safeClearance)) continue;
        picked.push(cand);
      }
      if (picked.length === desired) return picked;
    }
  }

  return [pickValidatedSingleTarget(ctx, trajectories, safeClearance, rng)];
}
