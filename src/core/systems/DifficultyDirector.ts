import { getDifficultyConfig } from '../data/difficulty';
import { getWeaponSpec } from '../data/weapons';
import type { SerpentSegment } from '../types';

export type DirectorStressState = 'normal' | 'pressure' | 'critical';

/**
 * Lightweight, non-cheating Smart Director inspired by Valve's L4D AI Director & Brotato:
 * - NEVER alters Boss HP, weapon damage, merge outcomes, or already-spawned airdrops.
 * - Softly adjusts upcoming squad threat mix, spawn cadence, and rescue airdrop matching.
 * - Includes burst-loss respite (2.5s pause in new reinforcements if >=3 segments die in 2s).
 * - 100% deterministic (driven solely by sim dt + engine state; fully reset on startRun).
 */
export class DifficultyDirector {
  stressState: DirectorStressState = 'normal';
  relativePower = 1;
  burstRespiteTimer = 0;

  private evalTimer = 0;
  private elapsed = 0;
  private strongHoldSec = 0;
  private normalHoldSec = 0;
  private stressHoldSec = 0;
  private burstRespiteCooldown = 0;
  private activeStrongTier = 0; // 0=normal/weak, 1=strong(1.25+), 2=over(1.6+), 3=extreme(2.0+)
  private readonly lossTimestamps: number[] = [];

  reset(): void {
    this.stressState = 'normal';
    this.relativePower = 1;
    this.burstRespiteTimer = 0;
    this.evalTimer = 0;
    this.elapsed = 0;
    this.strongHoldSec = 0;
    this.normalHoldSec = 0;
    this.stressHoldSec = 0;
    this.burstRespiteCooldown = 0;
    this.activeStrongTier = 0;
    this.lossTimestamps.length = 0;
  }

  /** Records combat-inflicted segment destruction (voluntary throws & merges MUST NOT call this!) */
  recordCombatSegmentLoss(): void {
    this.lossTimestamps.push(this.elapsed);
    // Prune older than 5s
    const cutoff5 = this.elapsed - 5;
    while (this.lossTimestamps.length > 0 && this.lossTimestamps[0] < cutoff5) {
      this.lossTimestamps.shift();
    }
    // Anti-avalanche burst-loss protection: >=3 segments lost within 2s -> 2.5s respite (12s CD)
    const recent2s = this.lossTimestamps.filter((t) => this.elapsed - t <= 2.0).length;
    if (recent2s >= 3 && this.burstRespiteCooldown <= 0) {
      this.burstRespiteTimer = 2.5;
      this.burstRespiteCooldown = 12.0;
    }
  }

  update(
    dt: number,
    district: number,
    destructionRatio: number,
    segments: readonly SerpentSegment[],
    headHp: number,
    headMaxHp: number,
  ): void {
    if (dt <= 0) return;
    this.elapsed += dt;
    if (this.burstRespiteTimer > 0) this.burstRespiteTimer = Math.max(0, this.burstRespiteTimer - dt);
    if (this.burstRespiteCooldown > 0) this.burstRespiteCooldown = Math.max(0, this.burstRespiteCooldown - dt);

    const cutoff5 = this.elapsed - 5;
    while (this.lossTimestamps.length > 0 && this.lossTimestamps[0] < cutoff5) {
      this.lossTimestamps.shift();
    }

    this.evalTimer += dt;
    if (this.evalTimer < 0.5) return;
    const step = this.evalTimer;
    this.evalTimer = 0;

    // 1. Evaluate player stress state (pressure / critical enter immediately, stay >=4s to avoid flicker)
    const headRatio = headHp / Math.max(1, headMaxHp);
    const loss5 = this.lossTimestamps.length;
    const criticalCount = segments.filter((s) => s.hp / Math.max(1, s.maxHp) < 0.25).length;
    const critRatio = criticalCount / Math.max(1, segments.length);

    let desiredStress: DirectorStressState = 'normal';
    if (headRatio < 0.30 || loss5 >= 4 || critRatio >= 0.45) {
      desiredStress = 'critical';
    } else if (headRatio < 0.55 || loss5 >= 2 || critRatio >= 0.25) {
      desiredStress = 'pressure';
    }

    const rank: Record<DirectorStressState, number> = { normal: 0, pressure: 1, critical: 2 };
    if (rank[desiredStress] > rank[this.stressState]) {
      this.stressState = desiredStress;
      this.stressHoldSec = 4.0;
    } else if (rank[desiredStress] < rank[this.stressState]) {
      this.stressHoldSec = Math.max(0, this.stressHoldSec - step);
      if (this.stressHoldSec === 0) {
        this.stressState = desiredStress;
        if (desiredStress === 'pressure') this.stressHoldSec = 4.0;
      }
    } else if (this.stressState !== 'normal') {
      this.stressHoldSec = 4.0;
    }

    // 2. Compute relative offense power R (D1 disables strong-player escalation)
    const cfg = getDifficultyConfig(district);
    const pRef = cfg.expectedStartPower + (cfg.expectedBossPower - cfg.expectedStartPower) * Math.max(0, Math.min(1, destructionRatio));
    const power = computePlayerOffensePower(segments);
    this.relativePower = power / Math.max(200, pRef);

    if (district <= 1 || this.stressState !== 'normal') {
      this.activeStrongTier = 0;
      this.strongHoldSec = 0;
      this.normalHoldSec = 0;
      return;
    }

    const desiredStrong =
      this.relativePower >= 2.0 ? 3 :
      this.relativePower >= 1.6 ? 2 :
      this.relativePower >= 1.25 ? 1 : 0;

    if (desiredStrong > this.activeStrongTier) {
      this.strongHoldSec += step;
      this.normalHoldSec = 0;
      if (this.strongHoldSec >= 2.0) {
        this.activeStrongTier = desiredStrong;
        this.strongHoldSec = 0;
      }
    } else if (desiredStrong < this.activeStrongTier) {
      this.normalHoldSec += step;
      this.strongHoldSec = 0;
      if (this.normalHoldSec >= 3.0) {
        this.activeStrongTier = desiredStrong;
        this.normalHoldSec = 0;
      }
    } else {
      this.strongHoldSec = 0;
      this.normalHoldSec = 0;
    }
  }

  isInBurstRespite(): boolean {
    return this.burstRespiteTimer > 0;
  }

  getSpawnRateMultiplier(district: number): number {
    if (this.stressState === 'critical') return 0.80;
    if (this.stressState === 'pressure') return 0.90;
    if (district <= 1) return 1.0;
    if (this.relativePower < 0.75) return 0.95;
    if (this.activeStrongTier === 3) return 1.12;
    if (this.activeStrongTier === 2) return 1.08;
    if (this.activeStrongTier === 1) return 1.04;
    return 1.0;
  }

  getHighThreatWeightShift(district: number): number {
    if (district <= 1) return 0;
    if (this.stressState === 'critical') return -0.08;
    if (this.stressState === 'pressure') return -0.05;
    if (this.relativePower < 0.75) return -0.05;
    return 0;
  }

  /** Probability of preferring a legal adjacent triple-merge color on new airdrops */
  getAirdropHelpChance(): number {
    if (this.stressState === 'critical') return 0.78;
    if (this.stressState === 'pressure') return 0.60;
    return 0.45;
  }
}

export function computePlayerOffensePower(segments: readonly SerpentSegment[]): number {
  let total = 0;
  for (const seg of segments) {
    const spec = getWeaponSpec(seg.color, seg.tier);
    if (spec.role !== 'offense' || spec.damage <= 0 || spec.cooldown <= 0) continue;
    const redTwinMult = seg.color === 'red' && seg.tier === 3 ? 1.24 : 1;
    total += (spec.damage / spec.cooldown) * spec.bossArmorBonus * redTwinMult;
  }
  return total;
}

export function computeCoreValueScore(segments: readonly SerpentSegment[]): number {
  let total = 0;
  for (const seg of segments) {
    total += seg.tier === 3 ? 9 : seg.tier === 2 ? 3 : 1;
  }
  return total;
}
