import { getCheapestAvailableCoreUpgrade } from '../data/metaTech';
import type { MetaLevels } from '../types';

export interface DistrictEconomyStats {
  buildings: number;
  regularKills: number;
  eliteKills: number;
  firstEscortCleared: boolean;
  bossKilled: boolean;
}

export interface RunSettlement {
  baseCoinsEarned: number;
  creditedCoins: number;
  runCountRecorded: boolean;
  starterGuaranteeAwarded: boolean;
}

export interface RunEconomySnapshot {
  committedDistrictBaseCoins: number;
  bonusLootCoins: number;
  currentDistrict: number;
  difficultyCoinMult: number;
  currentStats: DistrictEconomyStats;
  settlement: RunSettlement;
}

export function createDistrictEconomyStats(): DistrictEconomyStats {
  return {
    buildings: 0,
    regularKills: 0,
    eliteKills: 0,
    firstEscortCleared: false,
    bossKilled: false,
  };
}

/**
 * Single-district base coin formula (capped milestones — prevents horde-size coin inflation!):
 * - Buildings: up to 50 (at 32 destroyed)
 * - Army kills: up to 50 (at 100 + 8*(d-1) kills)
 * - Elites: 10 each, max 2 (= 20)
 * - First escort wave wipe: 10
 * - Boss kill: 50 + 20*(d-1) (up to 270 at D12+)
 * Total full district base coins: D1=180, D3=220 (cum 600), D6=280 (cum 1,380), D12=400 (cum 3,480).
 */
export function getDistrictCoins(district: number, stats: DistrictEconomyStats): number {
  const stage = Math.min(12, Math.max(1, Math.floor(district)));
  const buildings = Math.floor(50 * Math.min(1, stats.buildings / 32));
  const army = Math.floor(50 * Math.min(1, stats.regularKills / (100 + 8 * (stage - 1))));
  const elite = Math.min(2, stats.eliteKills) * 10;
  const escort = stats.firstEscortCleared ? 10 : 0;
  const boss = stats.bossKilled ? 50 + 20 * (stage - 1) : 0;
  return buildings + army + elite + escort + boss;
}

/**
 * Decoupled per-run coin ledger with strict idempotent settlement across ad-revive retries
 * and first-5-runs anti-stuck starter guarantee.
 */
export class RunEconomy {
  private committedDistrictBaseCoins = 0;
  private bonusLootCoins = 0;
  private currentDistrict = 1;
  private difficultyCoinMult = 1;
  vanguardActive = false;
  private currentStats: DistrictEconomyStats = createDistrictEconomyStats();
  settlement: RunSettlement = {
    baseCoinsEarned: 0,
    creditedCoins: 0,
    runCountRecorded: false,
    starterGuaranteeAwarded: false,
  };

  reset(district = 1, difficultyCoinMult = 1, vanguardActive = false): void {
    this.vanguardActive = vanguardActive;
    this.committedDistrictBaseCoins = 0;
    this.bonusLootCoins = 0;
    this.currentDistrict = Math.max(1, Math.floor(district));
    this.difficultyCoinMult = Math.max(1, difficultyCoinMult);
    this.currentStats = createDistrictEconomyStats();
    this.settlement = {
      baseCoinsEarned: 0,
      creditedCoins: 0,
      runCountRecorded: false,
      starterGuaranteeAwarded: false,
    };
  }

  advanceDistrict(nextDistrict: number): void {
    this.committedDistrictBaseCoins += getDistrictCoins(this.currentDistrict, this.currentStats);
    this.currentDistrict = Math.max(1, Math.floor(nextDistrict));
    this.currentStats = createDistrictEconomyStats();
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  recordBuildingDestroyed(): void {
    this.currentStats.buildings += 1;
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  recordEnemyKilled(isBoss: boolean, isElite: boolean, isEscort: boolean): void {
    if (isBoss) {
      this.currentStats.bossKilled = true;
    } else if (isElite && !isEscort) {
      this.currentStats.eliteKills += 1;
    } else if (!isEscort) {
      this.currentStats.regularKills += 1;
    }
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  recordFirstEscortWaveCleared(): void {
    this.currentStats.firstEscortCleared = true;
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  addBonusLootCoins(amount: number): void {
    const delta = Math.max(0, Math.floor(amount));
    if (delta <= 0) return;
    this.bonusLootCoins += delta;
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  getCurrentStats(): Readonly<DistrictEconomyStats> {
    return this.currentStats;
  }

  getTotalBaseCoins(): number {
    return this.committedDistrictBaseCoins + this.bonusLootCoins + getDistrictCoins(this.currentDistrict, this.currentStats);
  }

  getTotalEarnedCoins(bountyLevel: number): number {
    const lv = Math.max(0, Math.min(8, Math.floor(bountyLevel)));
    const earned = this.getTotalBaseCoins() * (100 + lv * 4) * this.difficultyCoinMult;
    return Math.floor(earned * (this.vanguardActive ? 120 : 100) / 10000 + 1e-9);
  }

  captureSnapshot(): RunEconomySnapshot {
    return {
      committedDistrictBaseCoins: this.committedDistrictBaseCoins,
      bonusLootCoins: this.bonusLootCoins,
      currentDistrict: this.currentDistrict,
      difficultyCoinMult: this.difficultyCoinMult,
      currentStats: { ...this.currentStats },
      settlement: { ...this.settlement },
    };
  }

  restoreSnapshot(snap: RunEconomySnapshot, vanguardActive = false): void {
    this.vanguardActive = vanguardActive;
    this.committedDistrictBaseCoins = Math.max(0, Math.floor(snap.committedDistrictBaseCoins));
    this.bonusLootCoins = Math.max(0, Math.floor(snap.bonusLootCoins));
    this.currentDistrict = Math.max(1, Math.floor(snap.currentDistrict));
    this.difficultyCoinMult = Math.max(1, snap.difficultyCoinMult);
    this.currentStats = { ...snap.currentStats };
    this.settlement = { ...snap.settlement };
    this.settlement.baseCoinsEarned = this.getTotalBaseCoins();
  }

  /**
   * Idempotent wallet credit on gameover/exit/checkpoint:
   * - Never double-pays coins across mid-run checkpoints or ad-revive retries.
   * - Grants starter top-up ONLY on the first natural gameover within the first 5 completed runs.
   * - Increments run count ONLY on final gameover/exit (never on mid-run checkpoint).
   */
  settleIntoWallet(params: {
    walletBefore: number;
    completedRunsBefore: number;
    upgrades: MetaLevels;
    reason: 'gameover' | 'extracted' | 'exit' | 'checkpoint';
  }): { deltaCoins: number; topUp: number; incrementRunCount: boolean } {
    const totalEligible = this.getTotalEarnedCoins(params.upgrades.bounty);
    const baseDelta = Math.max(0, totalEligible - this.settlement.creditedCoins);

    let topUp = 0;
    if (
      params.reason === 'gameover'
      && !this.settlement.starterGuaranteeAwarded
      && params.completedRunsBefore < 5
    ) {
      const cheapest = getCheapestAvailableCoreUpgrade(params.upgrades);
      if (cheapest !== null) {
        topUp = Math.max(0, cheapest - params.walletBefore - baseDelta);
      }
      this.settlement.starterGuaranteeAwarded = true;
    }

    const totalDelta = baseDelta + topUp;
    this.settlement.creditedCoins += baseDelta;
    const incrementRunCount = params.reason !== 'checkpoint' && !this.settlement.runCountRecorded;
    if (incrementRunCount) this.settlement.runCountRecorded = true;
    return { deltaCoins: totalDelta, topUp, incrementRunCount };
  }
}
