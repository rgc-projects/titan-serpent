import { getDifficultyConfig, getEscortHp } from '../data/difficulty';
import { ENEMY_SPECS } from '../data/enemies';
import { bossRig } from '../data/factions';
import type { DifficultyTierId, Enemy, NonBossEnemyKind } from '../types';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types';

export const ESCORT_INTERCEPT_RATIO = 0;
export const ESCORT_REWARD_GAP_SEC = 1.5;
export const CARRIER_WAVE_INTERVAL_SEC = 3.5;
export const CARRIER_DECK_BROKEN_INTERVAL_SEC = 5.2;
export const BROOD_SPAWN_INTERVAL_SEC = 3.6;
export const MAX_ACTIVE_SWARM_UNITS = 26;

export interface BossEncounterHost {
  enemies: Enemy[];
  allocGameplayId: () => number;
  pushVfx: (kind: 'explosion' | 'shockwave' | 'floating_text', x: number, y: number, radius: number, color: string, duration: number, text?: string) => void;
  onFirstEscortWaveCleared?: () => void;
  onAirWingLaunched?: (count: number, source: 'district' | 'carrier', x: number, y: number) => void;
}

const AIR_WING_HP_RATIO: readonly [number, number, number, number] = [0.40, 0.44, 0.46, 0.46];

/**
 * Computes sector-calibrated swarm unit HP (survives high-speed entry long enough to strafe
 * cleanly while remaining crisp and satisfying to shoot down across all builds).
 */
export function getSwarmHp(kind: NonBossEnemyKind, district: number, tier: DifficultyTierId = 'easy'): number {
  const cfg = getDifficultyConfig(district, tier);
  const ratio = kind === 'fighter_jet'
    ? AIR_WING_HP_RATIO[Math.min(3, Math.max(0, cfg.sector - 1))]
    : 0.44;
  return Math.max(18, Math.round(ENEMY_SPECS[kind].baseHp * cfg.enemyHpMult * ratio));
}

/**
 * Spawns a razor-sharp V-chevron / echelon wing of lightweight swarm fighter jets
 * sweeping across the target point from `(originX, originY)`.
 */
export function spawnVFormationAirWing(
  host: BossEncounterHost,
  district: number,
  originX: number,
  originY: number,
  heading: number,
  count: number,
  source: 'district' | 'carrier',
  bossId?: number,
  tier: DifficultyTierId = 'easy',
): number {
  const activeSwarm = host.enemies.filter((e) => e.swarm && e.hp > 0 && !e.retreating).length;
  const budget = Math.max(0, MAX_ACTIVE_SWARM_UNITS - activeSwarm);
  const actual = Math.min(count, budget);
  if (actual <= 0) return 0;

  const spec = ENEMY_SPECS.fighter_jet;
  const hp = getSwarmHp('fighter_jet', district, tier);
  const bounty = Math.max(5, Math.round(spec.bounty * 0.32));
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const rx = -fy;
  const ry = fx;

  for (let i = 0; i < actual; i += 1) {
    const rank = Math.ceil(i / 2);
    const side = i === 0 ? 0 : (i % 2 === 1 ? -1 : 1);
    const backOff = -rank * 72;
    const latOff = side * rank * 76;
    const ex = Math.max(100, Math.min(WORLD_WIDTH - 100, originX + fx * backOff + rx * latOff));
    const ey = Math.max(100, Math.min(WORLD_HEIGHT - 100, originY + fy * backOff + ry * latOff));
    host.enemies.push({
      id: host.allocGameplayId(),
      kind: 'fighter_jet',
      x: ex,
      y: ey,
      vx: fx * spec.speed,
      vy: fy * spec.speed,
      angle: heading,
      bodyAngle: heading,
      animPhase: i * 0.4,
      elite: false,
      radius: Math.round(spec.radius * 0.9),
      hp,
      maxHp: hp,
      fireCooldown: 0.50 + i * 0.09,
      recoil: 0,
      hitFlash: 0,
      slowTimer: 0,
      burnTimer: 0,
      burnDps: 0,
      bounty,
      escortBossId: bossId,
      isFirstEscortWave: false,
      swarm: true,
      airAge: 0,
      swarmShotsLeft: 2,
      formationPassTimer: 2.5 + rank * 0.12,
      attackSequence: i,
    });
  }

  host.onAirWingLaunched?.(actual, source, originX, originY);
  return actual;
}

/**
 * Unified Boss Escort, Endless Multi-Angle Air Armada & Broodmother Swarm Coordinator:
 * - Helicarrier: relentless multi-angle V-formation fighter squadrons from all directions as long as Boss lives!
 *   (Destroying `flight_deck` slows cadence from 3.5s -> 5.2s & trims wing size without killing the epic sky spectacle)
 * - Cyber Matrix: continuous orbital warp-in drone fighter squadrons while active
 * - Alien Broodmother: rooted ground egg-sac gestation -> endless crawling beetle + sky-wing bio-swarms!
 */
export class BossEncounterController {
  bossIds: number[] = [];
  get bossId(): number | null { return this.bossIds[0] ?? null; }
  set bossId(id: number | null) { this.bossIds = id === null ? [] : [id]; }
  bossElapsed = 0;
  firstWaveCleared = false;
  firstWaveEscortTotal = 0;
  lastEscortDeathSec = -99;
  private escortHpScale = 1;
  private reinforceTriggered: boolean[] = [];
  private endlessWaveTimer = 0;
  private endlessWaveIndex = 0;
  private broodPendingRelease = false;
  private deckBrokenNotified = false;

  reset(): void {
    this.bossIds = [];
    this.bossElapsed = 0;
    this.firstWaveCleared = false;
    this.firstWaveEscortTotal = 0;
    this.lastEscortDeathSec = -99;
    this.escortHpScale = 1;
    this.reinforceTriggered = [];
    this.endlessWaveTimer = 0;
    this.endlessWaveIndex = 0;
    this.broodPendingRelease = false;
    this.deckBrokenNotified = false;
  }

  registerAdditionalBoss(bossId: number): void {
    if (!this.bossIds.includes(bossId)) this.bossIds.push(bossId);
  }

  beginEncounter(
    host: BossEncounterHost,
    boss: Enemy,
    district: number,
    targetX: number,
    targetY: number,
    deployEscorts: boolean,
    tier: DifficultyTierId = 'easy',
    escortHpScale = 1,
    extraBossIds: readonly number[] = [],
  ): void {
    this.reset();
    this.bossIds = [boss.id, ...extraBossIds.filter((id) => id !== boss.id)];
    this.escortHpScale = Math.max(1, escortHpScale);
    const cfg = getDifficultyConfig(district, tier);
    this.reinforceTriggered = cfg.reinforcementSchedule.map(() => false);
    this.endlessWaveTimer = 2.8;

    let keptElite = false;
    let keptRegular = 0;
    for (const e of host.enemies) {
      if (e.kind === 'boss') continue;
      if (e.elite) {
        if (!keptElite) {
          keptElite = true;
          continue;
        }
        e.retreating = true;
        continue;
      }
      if (keptRegular < 5) {
        keptRegular += 1;
        continue;
      }
      e.retreating = true;
    }

    if (!deployEscorts) {
      this.firstWaveCleared = true;
      return;
    }

    // 1. Deploy heavy tactical escort anchors (`isFirstEscortWave: true`)
    this.spawnFormationWave(host, boss, district, cfg.escortComposition, targetX, targetY, true, tier);
    this.firstWaveEscortTotal = cfg.escortComposition.length;

    // 2. Deploy cinematic opening swarm armada matched to each Boss's identity!
    this.spawnOpeningSwarmArmada(host, boss, district, targetX, targetY, tier);

    const rig = bossRig(boss.bossArchetype);
    if (rig === 'helicarrier') {
      host.pushVfx('shockwave', boss.x, boss.y, 210, '#7dd3fc', 0.65);
    } else if (rig === 'cyber_matrix') {
      host.pushVfx('shockwave', boss.x, boss.y, 200, '#56e7ff', 0.65);
    } else if (rig === 'alien_broodmother') {
      host.pushVfx('shockwave', boss.x, boss.y, 195, '#4ade80', 0.65);
    }
  }

  notifyEscortKilled(host: BossEncounterHost, killed: Enemy): void {
    if (killed.escortBossId === undefined || !this.bossIds.includes(killed.escortBossId)) return;
    if (killed.swarm) return;
    this.lastEscortDeathSec = this.bossElapsed;
    if (this.firstWaveCleared || !killed.isFirstEscortWave) return;
    const remainingFirstWave = host.enemies.some(
      (e) => e.id !== killed.id && e.escortBossId !== undefined && this.bossIds.includes(e.escortBossId) && e.isFirstEscortWave && e.hp > 0,
    );
    if (remainingFirstWave) return;
    this.firstWaveCleared = true;
    host.onFirstEscortWaveCleared?.();
  }

  update(
    host: BossEncounterHost,
    dt: number,
    district: number,
    targetX: number,
    targetY: number,
    allowReinforce: boolean,
    inBurstRespite: boolean,
    tier: DifficultyTierId = 'easy',
  ): void {
    if (this.bossIds.length === 0) return;
    // Prune dead bosses & seamlessly promote next surviving flagship to lead!
    this.bossIds = this.bossIds.filter((id) => host.enemies.some((e) => e.id === id && e.hp > 0));
    if (this.bossIds.length === 0) {
      this.reset();
      return;
    }
    const boss = host.enemies.find((e) => e.id === this.bossIds[0]);
    if (!boss) {
      this.reset();
      return;
    }
    this.bossElapsed += dt;
    if (!allowReinforce || inBurstRespite) return;

    const cfg = getDifficultyConfig(district, tier);
    const rig = bossRig(boss.bossArchetype);

    // 1. EARTH HELICARRIER: Endless multi-angle V-formation fighter waves as long as Boss lives!
    if (rig === 'helicarrier') {
      const deckDestroyed = Boolean(boss.bossParts?.find((p) => p.key === 'flight_deck')?.destroyed);
      if (deckDestroyed && !this.deckBrokenNotified) {
        this.deckBrokenNotified = true;
        host.pushVfx('floating_text', boss.x, boss.y - boss.radius - 26, 17, '#7dd3fc', 1.35, '弹射甲板重创！空援减速！');
      }
      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0) {
        this.endlessWaveTimer = deckDestroyed ? CARRIER_DECK_BROKEN_INTERVAL_SEC : CARRIER_WAVE_INTERVAL_SEC;
        this.endlessWaveIndex += 1;
        const fromDeck = !deckDestroyed && (this.endlessWaveIndex % 2 === 1);
        const wingSize = deckDestroyed ? 4 : (district >= 7 ? 7 : 6);
        let ox: number;
        let oy: number;
        if (fromDeck) {
          const deckHeading = Math.atan2(targetY - boss.y, targetX - boss.x);
          ox = boss.x + Math.cos(deckHeading) * 48;
          oy = boss.y + Math.sin(deckHeading) * 48;
          const launched = spawnVFormationAirWing(host, district, ox, oy, deckHeading, wingSize, 'carrier', boss.id, tier);
          if (launched > 0) {
            host.pushVfx('shockwave', boss.x, boss.y, 120, '#7dd3fc', 0.38);
          }
        } else {
          // Multi-angle perimeter air-armada: sweeps in from rotating 8-direction bearings around the serpent!
          const bearing = ((this.endlessWaveIndex * 2.39996) % (Math.PI * 2));
          ox = Math.max(120, Math.min(WORLD_WIDTH - 120, targetX + Math.cos(bearing) * 560));
          oy = Math.max(120, Math.min(WORLD_HEIGHT - 120, targetY + Math.sin(bearing) * 560));
          const heading = Math.atan2(targetY - oy, targetX - ox);
          spawnVFormationAirWing(host, district, ox, oy, heading, wingSize, 'carrier', boss.id, tier);
        }
      }
    }

    // 2. CYBER PRISM MATRIX: Endless perimeter cyber interceptor warp-waves while active!
    if (rig === 'cyber_matrix') {
      const bayDestroyed = Boolean(boss.bossParts?.find((p) => p.key === 'wing_rl')?.destroyed);
      if (bayDestroyed && !this.deckBrokenNotified) {
        this.deckBrokenNotified = true;
        host.pushVfx('floating_text', boss.x, boss.y - boss.radius - 26, 17, '#56e7ff', 1.35, '后置无人机港受损！增援放缓！');
      }
      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0) {
        this.endlessWaveTimer = bayDestroyed ? 5.4 : 3.7;
        this.endlessWaveIndex += 1;
        const bearing = ((this.endlessWaveIndex * 1.92) % (Math.PI * 2));
        const ox = Math.max(120, Math.min(WORLD_WIDTH - 120, targetX + Math.cos(bearing) * 520));
        const oy = Math.max(120, Math.min(WORLD_HEIGHT - 120, targetY + Math.sin(bearing) * 520));
        const heading = Math.atan2(targetY - oy, targetX - ox);
        const launched = spawnVFormationAirWing(host, district, ox, oy, heading, bayDestroyed ? 4 : 6, 'carrier', boss.id, tier);
        if (launched > 0) {
          host.pushVfx('shockwave', ox, oy, 92, '#56e7ff', 0.4);
        }
      }
    }

    // 3. ALIEN BROODMOTHER: Ground-rooted gestation pulse -> endless crawling beetles + sky-wing bug swarms!
    if (rig === 'alien_broodmother') {
      const leftAlive = !boss.bossParts?.find((p) => p.key === 'sac_left')?.destroyed;
      const rightAlive = !boss.bossParts?.find((p) => p.key === 'sac_right')?.destroyed;
      const sacsAlive = (leftAlive ? 1 : 0) + (rightAlive ? 1 : 0);

      // Step 2 of gestation: root timer completes -> burst out crawling beetles + flying sky-wings!
      if (this.broodPendingRelease && (!boss.bossRootTimer || boss.bossRootTimer <= 0.12)) {
        this.broodPendingRelease = false;
        const groundCount = sacsAlive === 2 ? 5 : sacsAlive === 1 ? 3 : 2;
        const airCount = sacsAlive === 2 ? 3 : sacsAlive === 1 ? 2 : 1;
        this.spawnGroundSwarmRing(host, boss, district, 'humvee', groundCount, targetX, targetY, tier);
        const heading = Math.atan2(targetY - boss.y, targetX - boss.x);
        spawnVFormationAirWing(host, district, boss.x, boss.y, heading, airCount, 'carrier', boss.id, tier);
        host.pushVfx('shockwave', boss.x, boss.y, 165, '#4ade80', 0.52);
        host.pushVfx('floating_text', boss.x, boss.y - boss.radius - 20, 15, '#86efac', 1.05, `虫群孵化 ×${groundCount + airCount}！`);
      }

      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0 && !this.broodPendingRelease) {
        const enragedMult = boss.bossPhase === 2 ? 0.82 : 1;
        const sacInterval = sacsAlive === 2 ? BROOD_SPAWN_INTERVAL_SEC : sacsAlive === 1 ? 4.8 : 6.2;
        this.endlessWaveTimer = sacInterval * enragedMult;
        // Root firmly to the ground for 1.5s while egg sacs visibly swell & emerald creep ripples!
        boss.bossRootDuration = 1.5;
        boss.bossRootTimer = 1.5;
        this.broodPendingRelease = true;
        host.pushVfx('shockwave', boss.x, boss.y, 130, '#22c55e', 0.65);
      }
    }

    const activeHeavyEscorts = host.enemies.filter((e) => e.escortBossId !== undefined && this.bossIds.includes(e.escortBossId) && !e.swarm && e.hp > 0).length;

    for (let i = 0; i < cfg.reinforcementSchedule.length; i += 1) {
      if (this.reinforceTriggered[i]) continue;
      const scheduledAt = cfg.reinforcementSchedule[i];
      if (this.bossElapsed > scheduledAt + 4.0) {
        this.reinforceTriggered[i] = true;
        continue;
      }
      const canReinforce =
        this.bossElapsed >= scheduledAt
        && activeHeavyEscorts === 0
        && (this.bossElapsed - this.lastEscortDeathSec) >= ESCORT_REWARD_GAP_SEC
        && boss.hp > boss.maxHp * 0.20;
      if (!canReinforce) continue;

      this.reinforceTriggered[i] = true;
      this.spawnFormationWave(host, boss, district, cfg.reinforcementComposition, targetX, targetY, false, tier);
      if (rig === 'kaiju_mech' || rig === 'cyber_arbiter' || rig === 'alien_colossus') {
        this.spawnGroundSwarmRing(host, boss, district, 'scout_mech', 5, targetX, targetY, tier);
      } else if (rig === 'dreadnought') {
        this.spawnGroundSwarmRing(host, boss, district, 'humvee', 5, targetX, targetY, tier);
      }
      host.pushVfx('floating_text', boss.x, boss.y - boss.radius - 18, 16, '#fde047', 1.15, '⚠ 敌方护卫增援抵达！');
      break;
    }
  }

  private spawnOpeningSwarmArmada(
    host: BossEncounterHost,
    boss: Enemy,
    district: number,
    targetX: number,
    targetY: number,
    tier: DifficultyTierId = 'easy',
  ): void {
    const rig = bossRig(boss.bossArchetype);
    const heading = Math.atan2(targetY - boss.y, targetX - boss.x);
    const rx = -Math.sin(heading);
    const ry = Math.cos(heading);

    if (rig === 'helicarrier') {
      // Massive Multi-Angle Sky Armada: Twin flanking V-wings + cross-angle overhead squadron (14-16 jets!)
      const perWing = district >= 7 ? 7 : 6;
      spawnVFormationAirWing(host, district, boss.x + rx * 175, boss.y + ry * 175, heading, perWing, 'carrier', boss.id, tier);
      spawnVFormationAirWing(host, district, boss.x - rx * 175, boss.y - ry * 175, heading, perWing, 'carrier', boss.id, tier);
    } else if (rig === 'cyber_matrix') {
      // Twin Cyber Interceptor Wings flanking the Prism Fortress (10-12 jets!)
      const perWing = district >= 7 ? 6 : 5;
      spawnVFormationAirWing(host, district, boss.x + rx * 165, boss.y + ry * 165, heading, perWing, 'carrier', boss.id, tier);
      spawnVFormationAirWing(host, district, boss.x - rx * 165, boss.y - ry * 165, heading, perWing, 'carrier', boss.id, tier);
    } else if (rig === 'alien_broodmother') {
      // Living Zerg Brood Swarm: Crawling ground beetles + airborne bio-flyers erupting around the Hive!
      this.spawnGroundSwarmRing(host, boss, district, 'humvee', 7, targetX, targetY, tier);
      spawnVFormationAirWing(host, district, boss.x + rx * 130, boss.y + ry * 130, heading, 5, 'carrier', boss.id, tier);
    } else if (rig === 'kaiju_mech' || rig === 'cyber_arbiter' || rig === 'alien_colossus') {
      this.spawnGroundSwarmRing(host, boss, district, 'scout_mech', district >= 6 ? 7 : 6, targetX, targetY, tier);
      spawnVFormationAirWing(host, district, boss.x + rx * 150, boss.y + ry * 150, heading, district >= 6 ? 5 : 4, 'carrier', boss.id, tier);
    } else {
      this.spawnGroundSwarmRing(host, boss, district, 'humvee', 6, targetX, targetY, tier);
      if (district >= 2) {
        spawnVFormationAirWing(host, district, boss.x - rx * 150, boss.y - ry * 150, heading, 5, 'carrier', boss.id, tier);
      }
    }
  }

  private spawnGroundSwarmRing(
    host: BossEncounterHost,
    boss: Enemy,
    district: number,
    kind: 'humvee' | 'scout_mech',
    count: number,
    targetX: number,
    targetY: number,
    tier: DifficultyTierId = 'easy',
  ): void {
    const activeSwarm = host.enemies.filter((e) => e.swarm && e.hp > 0 && !e.retreating).length;
    const actual = Math.min(count, Math.max(0, MAX_ACTIVE_SWARM_UNITS - activeSwarm));
    if (actual <= 0) return;

    const spec = ENEMY_SPECS[kind];
    const hp = getSwarmHp(kind, district, tier);
    const bounty = Math.max(4, Math.round(spec.bounty * 0.35));
    const baseAng = Math.atan2(targetY - boss.y, targetX - boss.x);

    for (let i = 0; i < actual; i += 1) {
      const spread = (i - (actual - 1) / 2) * 0.42;
      const dist = 128 + (i % 2) * 44;
      const ex = Math.max(110, Math.min(WORLD_WIDTH - 110, boss.x + Math.cos(baseAng + spread) * dist));
      const ey = Math.max(110, Math.min(WORLD_HEIGHT - 110, boss.y + Math.sin(baseAng + spread) * dist));
      const ang = Math.atan2(targetY - ey, targetX - ex);
      host.enemies.push({
        id: host.allocGameplayId(),
        kind,
        x: ex,
        y: ey,
        vx: 0,
        vy: 0,
        angle: ang,
        bodyAngle: ang,
        animPhase: i * 0.55,
        elite: false,
        radius: Math.round(spec.radius * 0.92),
        hp,
        maxHp: hp,
        fireCooldown: 0.75 + (i % 4) * 0.16,
        recoil: 0,
        hitFlash: 0,
        slowTimer: 0,
        burnTimer: 0,
        burnDps: 0,
        bounty,
        escortBossId: boss.id,
        isFirstEscortWave: false,
        swarm: true,
        attackSequence: i,
      });
    }
  }

  private spawnFormationWave(
    host: BossEncounterHost,
    boss: Enemy,
    district: number,
    units: readonly NonBossEnemyKind[],
    targetX: number,
    targetY: number,
    isFirstWave: boolean,
    tier: DifficultyTierId = 'easy',
  ): void {
    const cfg = getDifficultyConfig(district, tier);
    const fwd = boss.angle;
    const fx = Math.cos(fwd);
    const fy = Math.sin(fwd);
    const rx = -fy;
    const ry = fx;

    for (let slot = 0; slot < units.length; slot += 1) {
      const kind = units[slot];
      const spec = ENEMY_SPECS[kind];
      const side = slot % 2 === 0 ? -1 : 1;
      const rank = Math.floor(slot / 2);
      const lateral = (115 + rank * 64) * side;
      const forwardOff = kind === 'fighter_jet'
        ? 155 + rank * 42
        : kind === 'sky_frigate' || kind === 'assault_corvette'
          ? 40 + rank * 58
          : 90 + rank * 38;
      const ex = Math.max(120, Math.min(WORLD_WIDTH - 120, boss.x + fx * forwardOff + rx * lateral));
      const ey = Math.max(120, Math.min(WORLD_HEIGHT - 120, boss.y + fy * forwardOff + ry * lateral));
      const hp = getEscortHp(kind, cfg, this.escortHpScale);
      const ang = Math.atan2(targetY - ey, targetX - ex);
      host.enemies.push({
        id: host.allocGameplayId(),
        kind,
        x: ex,
        y: ey,
        vx: 0,
        vy: 0,
        angle: ang,
        bodyAngle: ang,
        animPhase: slot * 0.65,
        elite: spec.elite,
        radius: spec.radius,
        hp,
        maxHp: hp,
        fireCooldown: 0.8 + slot * 0.1,
        recoil: 0,
        hitFlash: 0,
        slowTimer: 0,
        burnTimer: 0,
        burnDps: 0,
        bounty: spec.bounty,
        escortBossId: boss.id,
        escortSlot: slot,
        isFirstEscortWave: isFirstWave,
        attackSequence: 0,
      });
      if (!isFirstWave) {
        host.pushVfx('shockwave', ex, ey, 56, '#fb923c', 0.35);
      }
    }
  }
}
