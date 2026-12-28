import type { ActiveRunSnapshot } from '../save';
import { SeededRng, type TypedEventBus } from '@rgc/game-kit/core';
import {
  BIO_ENERGY_BONUS,
  getBiomeLayout,
  roadPoint,
  THERMAL_DAMAGE,
  THERMAL_RADIUS,
} from '../data/biomes';
import { getBossTierSpec } from '../data/bossTiers';
import {
  computeLongSerpentAdaptiveScales,
  computeScaledBossHp,
  getBossFormationPlan,
  getBossPartWorldPosition,
  getContinuousSpawnRate,
  getDifficultyConfig,
  isEliteDue,
  pickPriorityBossPart,
  shouldSpawnBoss,
} from '../data/difficulty';
import { computePlayerOffensePower } from './DifficultyDirector';
import { BOSS_BLUEPRINTS, ENEMY_SPECS, getEnemyEnergy } from '../data/enemies';
import { BIOME_FACTIONS, BOSS_NAMES, bossRig } from '../data/factions';
import { SERPENTS, type SerpentId } from '../data/serpents';
import { assignStrategicPois, POI_SPECS, poiGuards } from '../data/strategicPois';
import { activateDome, firstDomeHit } from './ShieldDomes';
import { hasSafeOrbitalCorridor, ORBITAL_BALANCE, ORBITAL_SALVO_STAGGER, pickOrbitalTargets, simulateEscapeTrajectories } from './OrbitalTargeting';
import { SpatialGrid } from './SpatialGrid';
import { getDistrictConfig } from '../data/waves';
import { getWeaponSpec } from '../data/weapons';
import type {
  AmbientCarrier,
  BeamFx,
  BossArchetype,
  BossComponent,
  BossPartKey,
  Building,
  BuildingKind,
  CoreColor,
  CoreEventMap,
  CoreGrenade,
  CoreRitualFx,
  CoreTier,
  DangerZone,
  DifficultyTierId,
  DyingBossState,
  Enemy,
  EnemyKind,
  GroundDecal,
  LootPickup,
  NonBossEnemyKind,
  OrbitalStrike,
  Projectile,
  RitualParticipant,
  SandboxRules,
  SerpentSegment,
  ThemeId,
  VfxBurst,
  WreckageChunk,
} from '../types';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types';
import { BossEncounterController, spawnVFormationAirWing, type BossEncounterHost } from './BossEncounterController';
import type { DifficultyDirector } from './DifficultyDirector';
import {
  spawnBossLootPinata,
  spawnBossPartDetach,
  spawnEnemyDismantleChunks,
  spawnFriendlySegmentDismantle, spawnPoiDismantle,
  spawnSerpentHeadDismantle,
  stepLootPickups,
  stepWreckagePhysics,
} from './DismantleSystem';
import { enemySpeedFactor, spawnTacticalSquad, stepBossBehavior, stepUnitBehavior, type EnemyAiContext } from './EnemyAiHelper';
import type { SerpentSystem } from './SerpentSystem';

export type OrbitalOutcome = ReturnType<SerpentSystem['applyOrbitalStrike']>;

export interface CombatCallbacks {
  awardScore?: (amount: number) => void;
  onBossDefeated?: () => void;
  onHeadDamage?: (amount: number, shieldBreak?: number, shieldPierce?: number, suppressesHeal?: boolean) => void;
  onOrbitalOutcome?: (outcome: OrbitalOutcome, strike: OrbitalStrike) => void;
  onRitualBurst?: (ritual: CoreRitualFx) => void;
  onBuildingDestroyed?: () => void;
  onEnemyKilled?: (enemy: Enemy) => void;
  onFirstEscortWaveCleared?: () => void;
  onEliteGoldenDrop?: (x: number, y: number) => void;
  isAutoSpawnDisabled?: () => boolean;
}

const CITY_PROGRESS_POOL = 188;
const MILITARY_PROGRESS_CAP = 40;
const ELITE_MIN_GAP_SEC = 6.0;

const BUILDING_SPECS: Record<BuildingKind, { w: number; h: number; hp: number; bounty: number; progress: number }> = {
  tower: { w: 120, h: 116, hp: 78, bounty: 4800, progress: 3 },
  factory: { w: 128, h: 112, hp: 96, bounty: 6200, progress: 4 },
  command: { w: 124, h: 116, hp: 122, bounty: 8800, progress: 5 },
  reactor: { w: 120, h: 116, hp: 136, bounty: 14500, progress: 6 },
  silo: { w: 136, h: 108, hp: 92, bounty: 6800, progress: 4 },
  cargo: { w: 148, h: 110, hp: 76, bounty: 4600, progress: 3 },
  radar: { w: 112, h: 112, hp: 82, bounty: 5100, progress: 3 },
  dome: { w: 126, h: 126, hp: 108, bounty: 7400, progress: 4 },
};

export class CombatSystem {
  layout = getBiomeLayout('industrial');
  buildings: Building[] = [];
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  beams: BeamFx[] = [];
  vfx: VfxBurst[] = [];
  dangerZones: DangerZone[] = [];
  orbitalStrikes: OrbitalStrike[] = [];
  orbitalCooldownTimer = 0;
  orbitalBarrageTimer = 0;
  private nextOrbitalSalvoId = 1;
  difficultyTier: DifficultyTierId = 'easy';
  carriers: AmbientCarrier[] = [];
  decals: GroundDecal[] = [];
  grenades: CoreGrenade[] = [];
  rituals: CoreRitualFx[] = [];
  wreckage: WreckageChunk[] = [];
  loot: LootPickup[] = [];
  dyingBosses: DyingBossState[] = [];
  get dyingBoss(): DyingBossState | null { return this.dyingBosses[0] ?? null; }
  set dyingBoss(v: DyingBossState | null) { this.dyingBosses = v ? [v] : []; }
  bossFleetTotal = 1;
  readonly bossEncounter = new BossEncounterController();
  destruction = 0;
  destructionTarget = 100;
  militaryProgress = 0;
  districtElapsedSec = 0;
  bossElapsedSec = 0;
  districtWallSec = 0;
  bossSpawned = false;
  bossEnraged = false;
  focusTargetId: number | null = null;
  focusPartKey: BossPartKey | null = null;
  focusTimer = 0;

  private nextGameplayId = 1;
  private nextFxId = 1;
  private spawnRng = new SeededRng(1337);
  private spawnCredit = 0.0;
  private batchIndex = 0;
  private nextAirRaidSec = 20.0;
  private lastEliteSpawnSec = -99;
  private districtGoldenDropped = false;
  private buildingProgressScale = 1;
  activeSerpent: SerpentId = 'industrial';
  private readonly enemyGrid = new SpatialGrid<Enemy>();
  private readonly buildingGrid = new SpatialGrid<Building>();
  private readonly segmentGrid = new SpatialGrid<SerpentSegment>();
  private readonly splashEnemies: Enemy[] = [];
  private readonly splashBuildings: Building[] = [];
  private readonly enemyStep: Enemy[] = [];
  private bountyMult = 1;
  private weaponDamageMult = 1;
  private hunterTechEnabled = false;
  private postSectorQuietTimer = 0;
  private bossOrbitalHoldTimer = 0;
  private hasSeenSingleOrbital = false;
  private hasSeenOrbitalBarrage = false;
  private salvoBossDamageRatio = new Map<string, number>();
  private headBreathTickTimer = 0;
  private headBreathSporeFired = false;
  private district = 1;
  private triggeredElites: boolean[] = [];
  private callbacks: CombatCallbacks = {};

  constructor(private readonly events: TypedEventBus<CoreEventMap>) {
    events.on('segment:regenerating', ({ x, y }) => {
      let active = 0;
      for (const f of this.vfx) if (f.kind === 'heal' && ++active >= 6) return;
      this.pushVfx('heal', x, y, 15, '#50f9a7', 0.23);
    });
    events.on('segment:shield_break', ({ x, y, blueCapacity, radius: wallRadius }) => {
      this.pushVfx('shield', x, y, wallRadius ?? 42, '#7dd3fc', 0.34, undefined, 'shield_shatter');
      if (!blueCapacity || this.activeSerpent !== 'alien') return;
      const { radius, damageRatio } = SERPENTS.alien.shield;
      this.enemyShockwave(x, y, radius, blueCapacity * damageRatio, this.bountyMult, '#48efaa');
    });
  }

  private enemyShockwave(x: number, y: number, radius: number, damage: number, bountyMult: number, color: string): void {
    this.pushVfx('shockwave', x, y, radius, color, 0.36);
    // May be triggered recursively by another kill, or during AI movement before grid rebuild.
    for (const enemy of [...this.enemies]) {
      if (Math.hypot(enemy.x - x, enemy.y - y) <= radius + enemy.radius) {
        this.damageEnemy(enemy.id, damage, bountyMult, x, y);
      }
    }
  }

  setWeaponDamageMultiplier(mult: number): void {
    this.weaponDamageMult = Math.max(0.5, mult);
  }

  setHunterTechEnabled(enabled: boolean): void {
    this.hunterTechEnabled = enabled;
  }

  reset(
    district: number,
    callbacks?: CombatCallbacks,
    seed = 1337,
    theme: ThemeId = this.layout.id,
    start?: { x: number; y: number },
    options?: { preserveOrbitals?: boolean },
  ): void {
    const keepOrbitals = Boolean(options?.preserveOrbitals && this.orbitalStrikes.length > 0);
    const carriedOrbitals = keepOrbitals ? this.orbitalStrikes : [];
    this.layout = getBiomeLayout(theme);
    const safeSeed = (Math.floor(seed) >>> 0) || 1337;
    this.district = district;
    this.nextGameplayId = 1;
    this.nextFxId = 1;
    this.spawnRng = new SeededRng((safeSeed ^ Math.imul(district, 1597334677)) >>> 0);
    if (callbacks) this.callbacks = callbacks;
    const diff = getDifficultyConfig(district, this.difficultyTier);
    this.destruction = 0;
    this.destructionTarget = diff.targetDestruction;
    this.militaryProgress = 0;
    this.districtElapsedSec = 0;
    this.bossElapsedSec = 0;
    this.districtWallSec = 0;
    this.bossSpawned = false;
    this.bossEnraged = false;
    this.bossFleetTotal = 1;
    this.focusTargetId = null;
    this.focusPartKey = null;
    this.focusTimer = 0;
    this.enemies = [];
    this.projectiles = [];
    this.beams = [];
    this.vfx = [];
    this.dangerZones = [];
    this.orbitalStrikes = carriedOrbitals;
    this.orbitalCooldownTimer = diff.orbitalEnabled ? Math.max(8, diff.orbitalCooldown * 0.45) : 0;
    this.orbitalBarrageTimer = diff.orbitalBarrageEnabled ? Math.max(24, diff.orbitalBarrageCooldown * 0.62) : 0;
    this.bossOrbitalHoldTimer = 0;
    this.salvoBossDamageRatio.clear();
    if (district <= 1) {
      this.hasSeenSingleOrbital = false;
      this.hasSeenOrbitalBarrage = false;
    }
    this.decals = [];
    this.grenades = [];
    this.rituals = [];
    this.wreckage = [];
    this.loot = [];
    this.dyingBosses = [];
    this.spawnCredit = 0.0;
    this.batchIndex = 0;
    this.nextAirRaidSec = 20.0;
    this.lastEliteSpawnSec = -99;
    this.districtGoldenDropped = false;
    // Opening rampage breather: 3.5s on D1-D2 (2.5s on D3+) before first scout squad rolls in!
    this.postSectorQuietTimer = Math.max(diff.postSectorQuietSec, district <= 2 ? 3.5 : 2.5);
    this.triggeredElites = diff.eliteSchedule.map(() => false);
    this.bossEncounter.reset();
    this.generateCityBlocks(district, safeSeed);
    assignStrategicPois(this.buildings, district, safeSeed, diff.buildingHpMult, start);
    this.spawnInitialCarriers(safeSeed);
  }

  getAutoTarget(headX: number, headY: number): { x: number; y: number } | null {
    let boss: Enemy | null = null;
    let bestBossDist = Infinity;
    for (const e of this.enemies) {
      if (e.kind !== 'boss') continue;
      const d = Math.hypot(e.x - headX, e.y - headY);
      if (d < bestBossDist) { bestBossDist = d; boss = e; }
    }
    if (boss) {
      // Orbit around nearest giant Boss at ~185px standoff so both the Boss rig and combat projectiles shine clearly!
      const dx = headX - boss.x;
      const dy = headY - boss.y;
      const dist = Math.hypot(dx, dy);
      const orbitR = boss.radius + 115;
      if (dist < orbitR + 60) {
        const ang = Math.atan2(dy, dx) + 0.72;
        return { x: boss.x + Math.cos(ang) * orbitR, y: boss.y + Math.sin(ang) * orbitR };
      }
      return { x: boss.x, y: boss.y };
    }
    let bestD = Infinity;
    let best: { x: number; y: number } | null = null;
    for (const b of this.buildings) {
      if (b.destroyed) continue;
      const d = Math.hypot(b.x - headX, b.y - headY);
      // Avoid tight nose-circling loops on a building right beside our turning radius when others exist
      const score = d < 75 ? d + 90 : d;
      if (score < bestD) { bestD = score; best = { x: b.x, y: b.y }; }
    }
    return best;
  }

  launchCoreGrenade(color: CoreColor, tier: 1 | 2 | 3, startX: number, startY: number, targetX: number, targetY: number): void {
    this.grenades.push({
      id: this.nextGameplayId++,
      color, tier, startX, startY, targetX, targetY,
      x: startX, y: startY, elapsed: 0, duration: 0.26,
      damage: [0, 120, 220, 390][tier],
      radius: [0, 112, 144, 180][tier],
    });
  }

  update(
    dt: number,
    serpent: SerpentSystem,
    district: number,
    bountyMult: number,
    armorMult: number,
    devRules?: Readonly<SandboxRules>,
    director?: DifficultyDirector,
  ): void {
    if (dt <= 0) return;
    this.district = district;
    this.activeSerpent = serpent.activeSerpent;
    this.bountyMult = bountyMult;
    this.districtWallSec += dt;
    if (this.bossSpawned) this.bossElapsedSec += dt;
    else this.districtElapsedSec += dt;
    if (this.focusTimer > 0) {
      this.focusTimer = Math.max(0, this.focusTimer - dt);
      if (this.focusTimer === 0) {
        this.focusTargetId = null;
        this.focusPartKey = null;
      }
    }
    this.updateBuildings(dt, serpent, bountyMult);
    this.updateCarriers(dt);
    if (!(import.meta.env.DEV && devRules?.autoSpawn === false)) {
      this.updateWaveSpawner(dt, serpent, director);
    }
    const enemyWeapons = !(import.meta.env.DEV && devRules?.enemyWeapons === false);
    const playerWeapons = !(import.meta.env.DEV && devRules?.playerWeapons === false);
    this.updateEnemies(dt, serpent, bountyMult, armorMult, enemyWeapons, playerWeapons, director);
    if (serpent.headCoreHp <= 0) return;
    this.enemyGrid.rebuild(this.enemies);
    this.buildingGrid.rebuild(this.buildings);
    if (playerWeapons) {
      this.updateSerpentWeapons(serpent, bountyMult);
      this.updateHeadBreath(dt, serpent, bountyMult);
    }
    this.updateProjectiles(dt, serpent, bountyMult);
    if (serpent.headCoreHp <= 0) return;
    this.updateGrenades(dt, bountyMult);
    this.updateDangerZones(dt, serpent);
    if (serpent.headCoreHp <= 0) return;
    const allowAutoOrbital = !(import.meta.env.DEV && devRules?.autoSpawn === false);
    this.updateOrbitalStrikes(dt, serpent, allowAutoOrbital);
    if (serpent.headCoreHp <= 0) return;
    this.updateDyingBoss(dt, serpent);
    this.updateFx(dt, serpent);
    if (!(import.meta.env.DEV && devRules?.autoBoss === false)) {
      this.checkBossSpawn(serpent.headX, serpent.headY, serpent);
    }
  }

  /**
   * Revive EMP Board Reset: clears all enemy projectiles, ground danger zones, and in-flight orbital
   * locks, vaporizes nearby non-boss regular mobs, pushes back elites, and grants orbital breathing room!
   */
  triggerReviveEmpClear(serpent: SerpentSystem): { clearedBullets: number; clearedOrbitals: number; clearedMobs: number } {
    const beforeProj = this.projectiles.length;
    this.projectiles = this.projectiles.filter((p) => p.fromPlayer);
    const clearedBullets = beforeProj - this.projectiles.length;

    const clearedOrbitals = this.orbitalStrikes.length;
    this.orbitalStrikes.length = 0;
    this.dangerZones.length = 0;
    this.orbitalCooldownTimer = Math.max(this.orbitalCooldownTimer, 8.0);
    this.orbitalBarrageTimer = Math.max(this.orbitalBarrageTimer, 12.0);

    let clearedMobs = 0;
    const hx = serpent.headX;
    const hy = serpent.headY;
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      const dx = e.x - hx;
      const dy = e.y - hy;
      const dist = Math.hypot(dx, dy);
      if (e.kind === 'boss') {
        e.fireCooldown = Math.max(e.fireCooldown, 1.5);
        continue;
      }
      if (!e.elite && dist <= 680) {
        this.pushVfx('explosion', e.x, e.y, Math.max(24, e.radius * 1.4), '#38f8ff', 0.32);
        this.enemies.splice(i, 1);
        clearedMobs += 1;
      } else if (dist <= 760) {
        const push = dist > 1 ? 150 / dist : 1;
        e.x = Math.max(100, Math.min(WORLD_WIDTH - 100, e.x + dx * push));
        e.y = Math.max(100, Math.min(WORLD_HEIGHT - 100, e.y + dy * push));
        e.fireCooldown = Math.max(e.fireCooldown, 1.4);
      }
    }

    this.pushVfx('shockwave', hx, hy, 520, '#38f8ff', 0.68);
    this.pushVfx('shockwave', hx, hy, 340, '#fde047', 0.48);
    this.pushVfx('shield', hx, hy, 165, '#7dd3fc', 0.52);
    return { clearedBullets, clearedOrbitals, clearedMobs };
  }

  /**
   * Advances independent unscaled orbital UI & fire visual clocks (even during hitstop or 0.18x drag slow-mo!)
   * so beam detonation never freezes dark and large warning banners never stretch across slow-motion drags.
   */
  advanceOrbitalFireVisuals(dt: number): void {
    if (dt <= 0) return;
    for (const s of this.orbitalStrikes) {
      if (s.phase === 'firing') {
        s.fireVisualSec = (s.fireVisualSec ?? 0) + dt;
      } else if (s.elapsed < 0) {
        s.uiDetectSec = (s.uiDetectSec ?? 0) + dt;
      } else {
        s.uiAcquireSec = (s.uiAcquireSec ?? 0) + dt;
      }
    }
  }

  updateFx(dt: number, serpent?: SerpentSystem): void {
    stepWreckagePhysics(dt, this.wreckage);
    if (serpent) {
      stepLootPickups(dt, this.loot, serpent, (item) => {
        if (item.kind === 'coin') {
          this.pushVfx('floating_text', item.x, item.y - 18, 16, '#fde047', 0.72, `+${item.value} 金币`);
        } else {
          this.pushVfx('heal', serpent.headX, serpent.headY, 36, '#35cb7e', 0.35);
          this.pushVfx('floating_text', item.x, item.y - 18, 16, '#6ee7b7', 0.72, `+${item.value} HP`);
        }
        this.events.emit('loot:collected', { kind: item.kind, value: item.value, x: item.x, y: item.y });
      });
    }
    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      this.beams[i].ttl -= dt;
      if (this.beams[i].ttl <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.vfx.length - 1; i >= 0; i -= 1) {
      this.vfx[i].ttl -= dt;
      if (this.vfx[i].ttl <= 0) this.vfx.splice(i, 1);
    }
    for (let i = this.rituals.length - 1; i >= 0; i -= 1) {
      const r = this.rituals[i];
      r.elapsed += dt;
      // Track live moving segment slot so the ceremony converges precisely onto the slithering snake!
      const liveSeg = serpent?.segments.find((s) => s.id === r.targetSegmentId);
      if (liveSeg) {
        r.x = liveSeg.x;
        r.y = liveSeg.y;
        r.spineAngle = liveSeg.angle;
        const d = serpent?.getSegmentSpineDistance(liveSeg.id);
        if (d !== undefined) r.centerDistance = d;
      }
      if (!r.burstFired && r.elapsed >= r.delay + r.convergeDuration) {
        r.burstFired = true;
        if (liveSeg) {
          liveSeg.spawnAnim = 1;
          liveSeg.mergeFlash = r.kind === 'insert' ? 0.28 : 0.55;
        }
        this.callbacks.onRitualBurst?.(r);
      }
      if (r.elapsed >= r.delay + r.totalDuration) {
        this.rituals.splice(i, 1);
      }
    }
  }

  pushRitual(
    kind: CoreRitualFx['kind'],
    targetSegmentId: number,
    x: number,
    y: number,
    resultColor: CoreColor,
    resultTier: 1 | 2 | 3,
    participants: RitualParticipant[],
    chainDepth = 1,
    label?: string,
    spineAngle = -Math.PI / 2,
    centerDistance = 60,
  ): CoreRitualFx {
    if (this.rituals.length > 16) this.rituals.shift();
    const delay = kind === 'insert' ? 0 : Math.max(0, chainDepth - 1) * 0.24;
    const convergeDuration = kind === 'insert' ? 0.13 : 0.26;
    const totalDuration = kind === 'insert' ? 0.34 : 0.68;
    const ritual: CoreRitualFx = {
      id: this.nextFxId++,
      kind,
      targetSegmentId,
      x,
      y,
      spineAngle,
      centerDistance,
      resultColor,
      resultTier,
      chainDepth,
      elapsed: 0,
      delay,
      convergeDuration,
      totalDuration,
      burstFired: false,
      participants,
      label,
    };
    this.rituals.push(ritual);
    return ritual;
  }

  checkBossSpawn(headX: number, headY: number, serpent?: SerpentSystem): void {
    if (this.bossSpawned) return;
    const diff = getDifficultyConfig(this.district, this.difficultyTier);
    if (shouldSpawnBoss(this.districtElapsedSec, this.destruction, diff)) {
      this.spawnBossFormation(this.district, headX, headY, serpent);
    }
  }

  private pickRandomOrbitalTargets(
    serpent: SerpentSystem,
    count: number,
    forcedTarget?: { x: number; y: number },
  ): Array<{ x: number; y: number }> {
    const profile = SERPENTS[serpent.activeSerpent];
    const stagger = ORBITAL_SALVO_STAGGER[this.difficultyTier] ?? 0.44;
    return pickOrbitalTargets(
      {
        headX: serpent.headX,
        headY: serpent.headY,
        headAngle: serpent.headAngle,
        speed: 178 * profile.speedMult,
        turnRate: 4.1 * profile.turnRateMult,
        segments: serpent.segments,
        buildings: this.buildings,
        enemies: this.enemies,
      },
      count,
      stagger,
      this.spawnRng,
      forcedTarget,
    );
  }

  private buildOrbitalStrike(
    target: { x: number; y: number },
    salvoId: number,
    salvoCount: number,
    salvoIndex: number,
    isFirstEncounter: boolean,
    isForcedTarget = false,
    detectDurationOverride?: number,
  ): OrbitalStrike {
    const sweepAngle = (salvoIndex * 2.25 + this.spawnRng.next() * 1.4) % (Math.PI * 2);
    const sweepDist = 420 + this.spawnRng.next() * 180;
    const startX = Math.max(60, Math.min(WORLD_WIDTH - 60, target.x + Math.cos(sweepAngle) * sweepDist));
    const startY = Math.max(60, Math.min(WORLD_HEIGHT - 60, target.y + Math.sin(sweepAngle) * sweepDist));
    const stagger = ORBITAL_SALVO_STAGGER[this.difficultyTier] ?? 0.44;
    const isBarrage = salvoCount > 1;
    const detectDuration = detectDurationOverride ?? (
      isBarrage
        ? (isFirstEncounter ? ORBITAL_BALANCE.detectDurations.firstBarrage : ORBITAL_BALANCE.detectDurations.repeatBarrage)
        : (isFirstEncounter ? ORBITAL_BALANCE.detectDurations.firstSingle : ORBITAL_BALANCE.detectDurations.repeatSingle)
    );
    return {
      id: this.nextGameplayId++,
      phase: 'detecting',
      x: startX,
      y: startY,
      startX,
      startY,
      targetX: target.x,
      targetY: target.y,
      calibrateStep: 0,
      salvoId,
      salvoCount,
      salvoIndex,
      coreRadius: ORBITAL_BALANCE.coreRadius,
      outerRadius: ORBITAL_BALANCE.outerRadius,
      elapsed: -detectDuration - salvoIndex * stagger,
      detectDuration,
      trackDuration: ORBITAL_BALANCE.trackDuration,
      calibrateDuration: ORBITAL_BALANCE.calibrateDuration,
      lockDuration: ORBITAL_BALANCE.lockDuration,
      implosionDuration: ORBITAL_BALANCE.implosionDuration,
      fireDuration: ORBITAL_BALANCE.fireDuration,
      acquired: isForcedTarget,
      forcedTarget: isForcedTarget,
      acquireNotified: false,
      calibrateNotifiedStep: 0,
      lockedNotified: false,
      implosionNotified: false,
      impacted: false,
      theme: this.layout.id,
      trackDriftPx: 0,
      fireVisualSec: 0,
      uiDetectSec: 0,
      uiAcquireSec: 0,
      isFirstEncounter,
    };
  }

  /**
   * Launches a 6-Phase Strategic Orbital Strike (`天基轨道武器打击`):
   * early-warning detect (1.90s first / 1.55s repeat) -> 1.45s tracking -> 1.65s 3-click calibration -> 1.15s hard lock -> 0.85s implosion -> 1.05s plasma pillar!
   */
  triggerOrbitalStrike(serpent: SerpentSystem, forcedTarget?: { x: number; y: number }): OrbitalStrike {
    const salvoId = this.nextOrbitalSalvoId++;
    const isFirst = !this.hasSeenSingleOrbital;
    this.hasSeenSingleOrbital = true;
    const [target] = this.pickRandomOrbitalTargets(serpent, 1, forcedTarget);
    const strike = this.buildOrbitalStrike(target, salvoId, 1, 0, isFirst, Boolean(forcedTarget));
    this.orbitalStrikes.push(strike);
    this.events.emit('orbital:lock', {
      x: strike.targetX,
      y: strike.targetY,
      theme: strike.theme,
      totalTelegraphSec: strike.trackDuration + strike.calibrateDuration + strike.lockDuration + strike.implosionDuration,
      salvoId,
      salvoCount: 1,
      salvoIndex: 0,
      isBarrage: false,
    });
    return strike;
  }

  /**
   * Launches a Long-CD Multi-Orbital Saturation Barrage (`天基饱和齐射 ×2~3`) using tactical formations
   * and 12-trajectory physically validated safe escape corridors (gracefully downgrades near tight corners).
   */
  triggerOrbitalBarrage(serpent: SerpentSystem, count = 3): OrbitalStrike[] {
    const safeCount = Math.max(2, Math.min(4, Math.floor(count)));
    const salvoId = this.nextOrbitalSalvoId++;
    const isFirst = !this.hasSeenOrbitalBarrage;
    this.hasSeenOrbitalBarrage = true;
    const targets = this.pickRandomOrbitalTargets(serpent, safeCount);
    const actualCount = targets.length;
    const created: OrbitalStrike[] = [];
    for (let i = 0; i < actualCount; i += 1) {
      const s = this.buildOrbitalStrike(targets[i], salvoId, actualCount, i, isFirst);
      this.orbitalStrikes.push(s);
      created.push(s);
    }
    const lead = created[0];
    if (lead) {
      this.events.emit('orbital:lock', {
        x: lead.targetX,
        y: lead.targetY,
        theme: lead.theme,
        totalTelegraphSec: lead.trackDuration + lead.calibrateDuration + lead.lockDuration + lead.implosionDuration,
        salvoId,
        salvoCount: actualCount,
        salvoIndex: 0,
        isBarrage: actualCount > 1,
      });
    }
    return created;
  }

  captureOrbitals() {
    return {
      orbitalCooldownTimer: this.orbitalCooldownTimer, orbitalBarrageTimer: this.orbitalBarrageTimer,
      bossOrbitalHoldTimer: this.bossOrbitalHoldTimer, nextOrbitalSalvoId: this.nextOrbitalSalvoId,
      hasSeenSingleOrbital: this.hasSeenSingleOrbital, hasSeenOrbitalBarrage: this.hasSeenOrbitalBarrage,
      orbitalStrikes: this.orbitalStrikes.map(s => ({ ...s })),
    };
  }

  restoreOrbitals(run: ActiveRunSnapshot): void {
    this.orbitalCooldownTimer = run.orbitalCooldownTimer ?? this.orbitalCooldownTimer;
    this.orbitalBarrageTimer = run.orbitalBarrageTimer ?? this.orbitalBarrageTimer;
    this.bossOrbitalHoldTimer = run.bossOrbitalHoldTimer ?? 0;
    this.hasSeenSingleOrbital = !!run.hasSeenSingleOrbital;
    this.hasSeenOrbitalBarrage = !!run.hasSeenOrbitalBarrage;
    this.nextOrbitalSalvoId = run.nextOrbitalSalvoId ?? 1;
    this.orbitalStrikes = (run.orbitalStrikes ?? []).map(s => ({ ...s }));
    for (const s of this.orbitalStrikes) {
      this.nextOrbitalSalvoId = Math.max(this.nextOrbitalSalvoId, s.salvoId + 1);
      this.nextGameplayId = Math.max(this.nextGameplayId, s.id + 1);
    }
  }

  private updateOrbitalStrikes(dt: number, serpent: SerpentSystem, allowAutoOrbital: boolean): void {
    const diff = getDifficultyConfig(this.district, this.difficultyTier);
    if (this.bossOrbitalHoldTimer > 0) {
      this.bossOrbitalHoldTimer = Math.max(0, this.bossOrbitalHoldTimer - dt);
    }
    const bossEntering = this.enemies.some((e) => e.kind === 'boss' && (e.introTimer ?? 0) > 0);
    const bossClearing = this.dyingBosses.length > 0 && !this.enemies.some((e) => e.kind === 'boss');
    if (allowAutoOrbital && !bossClearing && !bossEntering && this.bossOrbitalHoldTimer <= 0 && this.orbitalStrikes.length === 0) {
      if (diff.orbitalBarrageEnabled) {
        this.orbitalBarrageTimer -= dt;
      }
      if (diff.orbitalEnabled) {
        this.orbitalCooldownTimer -= dt;
      }
      if (diff.orbitalBarrageEnabled && this.orbitalBarrageTimer <= 0) {
        this.orbitalBarrageTimer = diff.orbitalBarrageCooldown;
        // Reset single-strike timer briefly after a saturation barrage so players get breathing room
        this.orbitalCooldownTimer = Math.max(this.orbitalCooldownTimer, Math.min(20, diff.orbitalCooldown * 0.65));
        this.triggerOrbitalBarrage(serpent, diff.orbitalBarrageCount);
      } else if (diff.orbitalEnabled && this.orbitalCooldownTimer <= 0) {
        this.orbitalCooldownTimer = diff.orbitalCooldown;
        this.triggerOrbitalStrike(serpent);
      }
    }

    for (let i = this.orbitalStrikes.length - 1; i >= 0; i -= 1) {
      const s = this.orbitalStrikes[i];
      if (!s) break;
      s.elapsed += dt;
      if (s.elapsed < 0) {
        s.phase = 'detecting';
        continue;
      }

      // When the early-warning detection & suspense gap finishes (elapsed crosses 0), dynamically acquire live ground coordinates
      // for the entire salvo using the serpent's real post-warning pose + 12-trajectory safe corridor check!
      // P0-3 fix: if tight-corner safety downgrades target count, drop excess peers & sync salvoCount (NEVER duplicate target[0]!)
      if (!s.acquireNotified) {
        const salvoPeers = this.orbitalStrikes
          .filter((peer) => peer.salvoId === s.salvoId)
          .sort((a, b) => a.salvoIndex - b.salvoIndex);
        let keptPeers = salvoPeers;
        const shouldReacquire = salvoPeers.some((peer) => !peer.acquired && !peer.forcedTarget);
        if (shouldReacquire) {
          const freshTargets = this.pickRandomOrbitalTargets(serpent, salvoPeers.length);
          const safeKeepCount = Math.max(1, Math.min(salvoPeers.length, freshTargets.length));
          if (safeKeepCount < salvoPeers.length) {
            const dropIds = new Set(salvoPeers.slice(safeKeepCount).map((peer) => peer.id));
            this.orbitalStrikes = this.orbitalStrikes.filter((item) => !dropIds.has(item.id));
            keptPeers = salvoPeers.slice(0, safeKeepCount);
            // Keep loop index synchronized after pruning excess peers
            i = Math.min(i, this.orbitalStrikes.length - 1);
            if (!this.orbitalStrikes.includes(s)) continue;
          }
          for (let k = 0; k < keptPeers.length; k += 1) {
            const peer = keptPeers[k];
            const tgt = freshTargets[k];
            peer.salvoCount = keptPeers.length;
            peer.salvoIndex = k;
            if (tgt && !peer.forcedTarget) {
              const sweepAngle = (k * 2.25 + this.spawnRng.next() * 1.4) % (Math.PI * 2);
              const sweepDist = 420 + this.spawnRng.next() * 180;
              peer.targetX = tgt.x;
              peer.targetY = tgt.y;
              peer.startX = Math.max(60, Math.min(WORLD_WIDTH - 60, tgt.x + Math.cos(sweepAngle) * sweepDist));
              peer.startY = Math.max(60, Math.min(WORLD_HEIGHT - 60, tgt.y + Math.sin(sweepAngle) * sweepDist));
              peer.x = peer.startX;
              peer.y = peer.startY;
            }
            peer.acquired = true;
          }
        }
        for (const peer of keptPeers) {
          peer.acquireNotified = true;
        }
        const leadPeer = keptPeers[0] ?? s;
        this.events.emit('orbital:acquire', {
          x: leadPeer.targetX,
          y: leadPeer.targetY,
          theme: leadPeer.theme,
          salvoId: leadPeer.salvoId,
          salvoCount: keptPeers.length,
          isBarrage: keptPeers.length > 1,
        });
      }

      const calEnd = s.trackDuration + s.calibrateDuration;
      const lockEnd = calEnd + s.lockDuration;
      const fireAt = lockEnd + s.implosionDuration;
      const endAt = fireAt + s.fireDuration;

      if (s.elapsed < s.trackDuration) {
        s.phase = 'tracking';
        // Single-strike light acquisition drift (<= 90px/s, <= 100px total, skipped on forcedTarget & corridor-guarded!)
        if (s.salvoCount === 1 && !s.forcedTarget && (s.trackDriftPx ?? 0) < ORBITAL_BALANCE.trackCorrectionMaxPx) {
          const leadX = serpent.headX + Math.cos(serpent.headAngle) * 260;
          const leadY = serpent.headY + Math.sin(serpent.headAngle) * 260;
          const dx = leadX - s.targetX;
          const dy = leadY - s.targetY;
          const d = Math.hypot(dx, dy);
          if (d > 24 && d < 460) {
            const rem = ORBITAL_BALANCE.trackCorrectionMaxPx - (s.trackDriftPx ?? 0);
            const step = Math.min(rem, ORBITAL_BALANCE.trackCorrectionSpeed * dt, d * 0.35);
            const pad = ORBITAL_BALANCE.mapTargetPad;
            const nextX = Math.max(pad, Math.min(WORLD_WIDTH - pad, s.targetX + (dx / d) * step));
            const nextY = Math.max(pad, Math.min(WORLD_HEIGHT - pad, s.targetY + (dy / d) * step));
            const fireAt = s.trackDuration + s.calibrateDuration + s.lockDuration + s.implosionDuration;
            const remSec = Math.max(0.4, fireAt - s.elapsed);
            const prof = SERPENTS[serpent.activeSerpent];
            const traj = simulateEscapeTrajectories(serpent.headX, serpent.headY, serpent.headAngle, 178 * prof.speedMult, 4.1 * prof.turnRateMult, remSec + 0.4);
            if (hasSafeOrbitalCorridor(traj, [{ x: nextX, y: nextY }], [remSec])) {
              s.targetX = nextX;
              s.targetY = nextY;
              s.trackDriftPx = (s.trackDriftPx ?? 0) + step;
            }
          }
        }
        // Damped spring acquisition curve onto the target coordinates
        const u = Math.min(1, s.elapsed / Math.max(0.1, s.trackDuration));
        const c1 = 1.18;
        const c3 = c1 + 1;
        const inv = u - 1;
        const eased = 1 + c3 * inv * inv * inv + c1 * inv * inv;
        s.x = s.startX + (s.targetX - s.startX) * eased;
        s.y = s.startY + (s.targetY - s.startY) * eased;
        s.calibrateStep = 0;
      } else if (s.elapsed < calEnd) {
        s.phase = 'calibrating';
        s.x = s.targetX;
        s.y = s.targetY;
        const calU = (s.elapsed - s.trackDuration) / Math.max(0.1, s.calibrateDuration);
        const step = Math.min(3, Math.floor(calU * 3) + 1);
        s.calibrateStep = step;
        if ((s.calibrateNotifiedStep ?? 0) < step) {
          s.calibrateNotifiedStep = step;
          this.events.emit('orbital:calibrate', {
            x: s.x,
            y: s.y,
            theme: s.theme,
            step,
            salvoId: s.salvoId,
            salvoIndex: s.salvoIndex,
            salvoCount: s.salvoCount,
          });
        }
      } else if (s.elapsed < lockEnd) {
        s.phase = 'locked';
        s.x = s.targetX;
        s.y = s.targetY;
        s.calibrateStep = 3;
        if (!s.lockedNotified) {
          s.lockedNotified = true;
          this.events.emit('orbital:calibrate', {
            x: s.x,
            y: s.y,
            theme: s.theme,
            step: 4,
            salvoId: s.salvoId,
            salvoIndex: s.salvoIndex,
            salvoCount: s.salvoCount,
          });
        }
      } else if (s.elapsed < fireAt) {
        s.phase = 'implosion';
        s.x = s.targetX;
        s.y = s.targetY;
        if (!s.implosionNotified) {
          s.implosionNotified = true;
          this.events.emit('orbital:implosion', {
            x: s.x,
            y: s.y,
            theme: s.theme,
            duration: s.implosionDuration,
            salvoId: s.salvoId,
            salvoIndex: s.salvoIndex,
            salvoCount: s.salvoCount,
          });
        }
      } else {
        s.phase = 'firing';
        s.x = s.targetX;
        s.y = s.targetY;
        s.fireVisualSec = (s.fireVisualSec ?? 0) + dt;
        if (!s.impacted) {
          s.impacted = true;
          const outcome = serpent.applyOrbitalStrike(s);
          const beamColor = s.theme === 'cyber' ? '#38f8ff' : s.theme === 'alien' ? '#4ade80' : '#ffcf56';
          // Persistent scorched orbital crater scar stamped using districtWallSec (keeps cooling during Boss fights!)
          this.pushDecal(s.x, s.y, 126, 'orbital_crater', s.theme);

          let bldgDestroyed = 0;
          let enemyKilled = 0;
          let orbitalBounty = 0;
          for (const b of [...this.buildings]) {
            if (b.destroyed) continue;
            const bd = Math.hypot(b.x - s.x, b.y - s.y);
            if (bd <= s.coreRadius + 58) {
              const dmg = b.poi ? b.maxHp * 0.55 : b.maxHp * 2.2;
              this.damageBuilding(b.id, dmg, 1);
              if (b.destroyed) { bldgDestroyed += 1; orbitalBounty += b.bounty; }
            } else if (bd <= s.outerRadius + 24) {
              this.damageBuilding(b.id, b.maxHp * 0.45, 1);
              if (b.destroyed) { bldgDestroyed += 1; orbitalBounty += b.bounty; }
            }
          }
          for (const e of [...this.enemies]) {
            if (e.hp <= 0) continue;
            const ed = Math.hypot(e.x - s.x, e.y - s.y);
            if (ed > s.outerRadius + e.radius) continue;
            if (e.kind === 'boss') {
              const capKey = `${s.salvoId}:${e.id}`;
              const used = this.salvoBossDamageRatio.get(capKey) ?? 0;
              const rawRatio = ed <= s.coreRadius + e.radius * 0.5
                ? ORBITAL_BALANCE.bossCoreDamageRatio
                : ORBITAL_BALANCE.bossOuterDamageRatio;
              const allow = Math.max(0, Math.min(rawRatio, ORBITAL_BALANCE.bossSalvoDamageCap - used));
              if (allow > 0.001) {
                this.salvoBossDamageRatio.set(capKey, used + allow);
                this.damageEnemy(e.id, Math.round(e.maxHp * allow), 1, s.x, s.y);
              }
            } else if (ed <= s.coreRadius + 30) {
              this.damageEnemy(e.id, Math.max(e.maxHp * 1.25, 600), 1, s.x, s.y);
              if (e.hp <= 0) { enemyKilled += 1; orbitalBounty += e.bounty; }
            } else {
              this.damageEnemy(e.id, e.maxHp * 0.45, 1, s.x, s.y);
              if (e.hp <= 0) { enemyKilled += 1; orbitalBounty += e.bounty; }
            }
          }
          this.pushVfx('explosion', s.x, s.y, s.coreRadius * 1.55, beamColor, 0.78);
          this.pushVfx('shockwave', s.x, s.y, s.coreRadius, '#ff4d4f', 0.52);
          this.pushVfx('shockwave', s.x, s.y, s.outerRadius, beamColor, 0.72);

          if (outcome.headBlocked) {
            this.pushVfx('floating_text', serpent.headX, serpent.headY - 40, 20, '#7dd3fc', 1.35, '完美格挡 · 护盾过载');
          } else if (outcome.headKilled) {
            this.pushVfx('floating_text', serpent.headX, serpent.headY - 40, 20, '#ff6b6b', 1.35, '天基击穿头甲!');
          } else if (outcome.halfSurvived > 0) {
            this.pushVfx('floating_text', s.x, s.y - 34, 18, '#fbbf24', 1.25, '屏障承压 · 保留半血!');
          } else if (outcome.coreDestroyed > 0) {
            this.pushVfx('floating_text', s.x, s.y - 34, 20, '#ff6b6b', 1.35, `核心击穿 · 损失${outcome.coreDestroyed}节!`);
          } else if (outcome.shieldBlocked > 0) {
            this.pushVfx('floating_text', s.x, s.y - 34, 18, '#7dd3fc', 1.25, `完美格挡 ×${outcome.shieldBlocked} · 护盾过载`);
          } else if (outcome.outerDestroyed > 0 || outcome.headOuterHit) {
            this.pushVfx('floating_text', s.x, s.y - 34, 18, '#fbbf24', 1.25, '天基冲击波擦伤!');
          }

          // Aggregated "Bait-the-Beam" battlefield kill/demolition report!
          if (bldgDestroyed > 0 || enemyKilled > 0) {
            const cleanBait = !outcome.headKilled && !outcome.headOuterHit && outcome.coreDestroyed === 0 && (bldgDestroyed >= 2 || enemyKilled >= 4);
            const parts: string[] = [];
            if (bldgDestroyed > 0) parts.push(`建筑×${bldgDestroyed}`);
            if (enemyKilled > 0) parts.push(`敌军×${enemyKilled}`);
            const prefix = cleanBait ? '完美诱导 · 借炮拆城' : '借炮拆城';
            const scoreTag = orbitalBounty > 0 ? ` +${orbitalBounty.toLocaleString('en-US')}` : '';
            this.pushVfx('floating_text', s.x, s.y - 68, 17, cleanBait ? '#fde047' : '#fbbf24', 1.55, `${prefix} ${parts.join(' ')}${scoreTag}`);
          }

          const distToHead = Math.hypot(serpent.headX - s.x, serpent.headY - s.y);
          this.events.emit('orbital:impact', {
            x: s.x,
            y: s.y,
            theme: s.theme,
            salvoId: s.salvoId,
            salvoIndex: s.salvoIndex,
            salvoCount: s.salvoCount,
            distanceToHead: Math.round(distToHead),
            coreDestroyed: outcome.coreDestroyed,
            shieldBlocked: outcome.shieldBlocked,
            headKilled: outcome.headKilled,
            headBlocked: outcome.headBlocked,
          });
          this.callbacks.onOrbitalOutcome?.(outcome, s);
          if (serpent.headCoreHp <= 0) return;
        }
      }

      if (s.elapsed >= endAt) {
        this.orbitalStrikes.splice(i, 1);
      }
    }
  }

  allocId(): number {
    return this.nextGameplayId++;
  }

  private buildEncounterHost(): BossEncounterHost {
    return {
      enemies: this.enemies,
      allocGameplayId: () => this.nextGameplayId++,
      pushVfx: (k, x, y, r, c, d, t) => this.pushVfx(k, x, y, r, c, d, t),
      onFirstEscortWaveCleared: () => this.callbacks.onFirstEscortWaveCleared?.(),
      onAirWingLaunched: (count, source, x, y) => {
        this.events.emit('raid:air_wing', { count, source, x, y });
      },
    };
  }

  private computeBossSpawnPoints(
    headX: number,
    headY: number,
    count: number,
    existing: ReadonlyArray<{ x: number; y: number }>,
  ): Array<{ x: number; y: number }> {
    const baseAng = Math.atan2(WORLD_HEIGHT * 0.5 - headY, WORLD_WIDTH * 0.5 - headX);
    const arcStep = count >= 3 ? 0.78 : 0.92;
    const radius = count >= 3 ? 540 : 480;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const offset = (i - (count - 1) / 2) * arcStep;
      let chosen = {
        x: Math.max(250, Math.min(WORLD_WIDTH - 250, headX + Math.cos(baseAng + offset) * radius)),
        y: Math.max(250, Math.min(WORLD_HEIGHT - 250, headY + Math.sin(baseAng + offset) * radius)),
      };
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const clash = [...existing, ...pts].some((p) => Math.hypot(p.x - chosen.x, p.y - chosen.y) < 320);
        if (!clash) break;
        const altAng = baseAng + offset + (attempt + 1) * 0.62 * (attempt % 2 === 0 ? 1 : -1);
        const altR = radius + (attempt % 3) * 65;
        chosen = {
          x: Math.max(250, Math.min(WORLD_WIDTH - 250, headX + Math.cos(altAng) * altR)),
          y: Math.max(250, Math.min(WORLD_HEIGHT - 250, headY + Math.sin(altAng) * altR)),
        };
      }
      pts.push(chosen);
    }
    return pts;
  }

  /** Spawns a 1–3 Boss Fleet Formation with non-overlapping arc placement, staggered specials, and Long-Serpent HP scaling! */
  spawnBossFormation(
    district: number,
    headX: number,
    headY: number,
    serpent?: SerpentSystem,
    forcedArchetypes?: readonly BossArchetype[],
    deployEscorts?: boolean,
    hpMultOverride = 1,
  ): Enemy[] {
    const cfg = getDistrictConfig(district, this.layout.id, this.difficultyTier);
    const diff = getDifficultyConfig(district, this.difficultyTier);
    const tierSpec = getBossTierSpec(diff.bossTier, true);
    const plan = forcedArchetypes && forcedArchetypes.length > 0
      ? {
        archetypes: forcedArchetypes,
        perBossHpRatio: forcedArchetypes.length >= 3 ? 0.46 : forcedArchetypes.length === 2 ? 0.62 : 1,
        label: forcedArchetypes.length >= 3 ? `联合旗舰舰队 ×${forcedArchetypes.length}` : forcedArchetypes.length === 2 ? '双旗舰联合舰队' : '',
      }
      : getBossFormationPlan(district, this.layout.id, cfg.bossArchetype);

    const adaptive = serpent
      ? computeLongSerpentAdaptiveScales(district, serpent.segments)
      : { bossHpScale: 1, enemyHpScale: 1, escortHpScale: 1 };
    const offensePower = serpent ? computePlayerOffensePower(serpent.segments) : 4800;
    const perBossHp = Math.round(
      computeScaledBossHp(cfg.bossHp, plan.archetypes.length, plan.perBossHpRatio, adaptive.bossHpScale, offensePower, district)
      * hpMultOverride,
    );

    const existingBosses = this.enemies.filter((e) => e.kind === 'boss');
    const positions = this.computeBossSpawnPoints(headX, headY, plan.archetypes.length, existingBosses);

    this.bossSpawned = true;
    this.bossEnraged = false;
    this.bossElapsedSec = 0;
    this.bossOrbitalHoldTimer = 3.0;
    this.bossFleetTotal = existingBosses.length + plan.archetypes.length;

    const created: Enemy[] = [];
    for (let i = 0; i < plan.archetypes.length; i += 1) {
      const archetype = plan.archetypes[i];
      const rig = bossRig(archetype);
      const bp = BOSS_BLUEPRINTS[rig];
      const parts = bp.buildParts(perBossHp);
      const bossName = BOSS_NAMES[archetype];
      const pos = positions[i];
      const faceAng = Math.atan2(headY - pos.y, headX - pos.x);
      const introDur = rig === 'dreadnought' ? 1.5 : 2.1;
      const boss: Enemy = {
        id: this.nextGameplayId++,
        kind: 'boss',
        x: pos.x,
        y: pos.y,
        vx: 0, vy: 0, angle: faceAng, bodyAngle: faceAng, animPhase: i * 1.7,
        specialCooldown: tierSpec.specialCooldown + i * 2.6,
        radius: bp.radius,
        hp: perBossHp, maxHp: perBossHp,
        fireCooldown: tierSpec.fireCooldown + i * 0.45,
        recoil: 0, hitFlash: 0, slowTimer: 0, burnTimer: 0, burnDps: 0,
        bounty: Math.round((260 + district * 90) * (plan.archetypes.length > 1 ? 0.78 : 1)),
        bossPhase: 1,
        bossTier: diff.bossTier,
        bossName,
        bossArchetype: archetype,
        bossParts: parts,
        introTimer: introDur,
        introDuration: introDur,
        introLanded: rig === 'dreadnought',
        attackSequence: i,
      };
      this.enemies.push(boss);
      created.push(boss);
    }

    const lead = created[0];
    const shouldDeploy = deployEscorts ?? !(this.callbacks.isAutoSpawnDisabled?.() ?? false);
    if (existingBosses.length === 0) {
      this.bossEncounter.beginEncounter(
        this.buildEncounterHost(),
        lead,
        district,
        headX,
        headY,
        shouldDeploy,
        this.difficultyTier,
        adaptive.escortHpScale,
        created.slice(1).map((b) => b.id),
      );
    } else {
      for (const b of created) this.bossEncounter.registerAdditionalBoss(b.id);
    }

    const sameType = created.length > 1 && created.every((b) => b.bossArchetype === created[0].bossArchetype);
    const fleetLabel = created.length > 1
      ? (sameType ? `${lead.bossName} ×${created.length}` : (plan.label || `联合旗舰舰队 ×${created.length}`))
      : lead.bossName;
    this.events.emit('boss:spawned', {
      district,
      bossId: lead.id,
      name: lead.bossName ?? BOSS_NAMES[lead.bossArchetype ?? 'dreadnought'],
      archetype: lead.bossArchetype,
      tier: diff.bossTier,
      fleetCount: created.length,
      fleetLabel,
    });
    return created;
  }

  spawnBoss(
    district: number,
    headX: number,
    headY: number,
    forcedArchetype?: BossArchetype,
    deployEscorts?: boolean,
    serpent?: SerpentSystem,
  ): Enemy {
    const cfg = getDistrictConfig(district, this.layout.id, this.difficultyTier);
    const arch = forcedArchetype ?? cfg.bossArchetype;
    return this.spawnBossFormation(district, headX, headY, serpent, [arch], deployEscorts)[0];
  }

  damageBuilding(buildingId: number, damage: number, bountyMult = 1): void {
    const b = this.buildings.find((item) => item.id === buildingId);
    if (!b || b.destroyed || damage <= 0 || (b.poi === 'core_vault' && !b.poiActivated)) return;
    b.hp = Math.max(0, b.hp - damage);
    b.hitFlash = 0.14;
    if (b.hp > 0) return;
    b.destroyed = true;
    b.collapseTimer = 0.35;
    const reactor = b.kind === 'reactor';
    const biome = this.layout.id;
    const bioBonus = reactor && biome === 'alien' ? BIO_ENERGY_BONUS : 0;
    const bounty = Math.round(b.bounty * bountyMult) + bioBonus;
    this.callbacks.awardScore?.(bounty);
    this.callbacks.onBuildingDestroyed?.();
    if (!this.bossSpawned) {
      const gain = BUILDING_SPECS[b.kind].progress * this.buildingProgressScale;
      this.destruction = Math.min(this.destructionTarget, this.destruction + gain);
    }
    const rad = Math.max(b.w, b.h);
    if (b.kind === 'silo' && !b.poi) {
      const [color, label] = biome === 'cyber' ? ['#38edff', '超导过载!']
        : biome === 'alien' ? ['#66ff96', '酸池爆裂!'] : ['#ff982e', '油罐殉爆!'];
      const radius = 155;
      const blast = 140 * getDifficultyConfig(this.district, this.difficultyTier).buildingHpMult;
      this.pushVfx('explosion', b.x, b.y, radius, color, 0.6, undefined, biome === 'alien' ? 'acid' : biome === 'cyber' ? 'overload' : undefined);
      this.pushVfx('shockwave', b.x, b.y, radius, color, 0.48);
      this.pushVfx('floating_text', b.x, b.y - 92, 18, color, 1.1, label);
      for (const enemy of [...this.enemies]) {
        if (Math.hypot(enemy.x - b.x, enemy.y - b.y) > radius) continue;
        const damage = enemy.kind === 'boss' ? Math.min(blast, enemy.maxHp * 0.03) : blast;
        this.damageEnemy(enemy.id, damage, bountyMult, b.x, b.y);
      }
    } else {
      this.pushVfx('explosion', b.x, b.y, rad * 0.72, biome === 'alien' && reactor ? '#48efaa' : '#ff882b', 0.55, undefined, b.poi ? 'poi' : undefined);
    }
    if (b.poi) spawnPoiDismantle(b, () => this.nextFxId++, this.wreckage);
    this.pushDecal(b.x, b.y, rad * 0.52, 'crater');
    if (reactor && biome === 'industrial') {
      this.pushVfx('explosion', b.x, b.y, THERMAL_RADIUS, '#ff691e', 0.62);
      this.pushVfx('shockwave', b.x, b.y, THERMAL_RADIUS, '#ffbf55', 0.5);
      this.events.emit('biome:pulse', { theme: 'industrial', kind: 'thermal', x: b.x, y: b.y });
      const radSq = THERMAL_RADIUS * THERMAL_RADIUS;
      for (const enemy of [...this.enemies]) {
        const dx = enemy.x - b.x;
        const dy = enemy.y - b.y;
        if (dx * dx + dy * dy > radSq) continue;
        this.damageEnemy(enemy.id, THERMAL_DAMAGE, bountyMult, b.x, b.y);
      }
    }
    if (b.poi && !b.poiRewarded) {
      b.poiRewarded = true;
      this.events.emit('poi:destroyed', { id: b.id, poi: b.poi, district: this.district, x: b.x, y: b.y });
    }
    this.events.emit('building:destroyed', { id: b.id, kind: b.poi ?? b.kind, bounty, x: b.x, y: b.y });
  }

  damageEnemy(enemyId: number, damage: number, bountyMult = 1, hitX?: number, hitY?: number): boolean {
    const idx = this.enemies.findIndex((e) => e.id === enemyId);
    if (idx < 0 || damage <= 0) return false;
    const enemy = this.enemies[idx];
    enemy.hitFlash = 0.14;

    const hunterMult = this.hunterTechEnabled && enemy.escortBossId !== undefined ? 1.10 : 1;
    // High-speed strafe-entry protection: first 0.50s takes 35% damage (65% DR) so V-wings cross into view & strafe cleanly
    const entryMult = enemy.swarm && enemy.kind === 'fighter_jet' && (enemy.airAge ?? Infinity) < 0.50 ? 0.35 : 1;
    const appliedDamage = damage * entryMult * hunterMult * (enemy.vulnerableTimer ? 1.15
      : enemy.arcVulnerableTimer ? 1 + SERPENTS.alien.blue.vulnerableRatio : 1);

    if (enemy.kind === 'boss' && enemy.bossParts) {
      const liveParts = enemy.bossParts.filter((p) => !p.destroyed);
      let chosen: BossComponent | undefined;
      if (hitX !== undefined && hitY !== undefined) {
        let bestD = Infinity;
        for (const p of liveParts) {
          const wp = getBossPartWorldPosition(enemy, p);
          const d = Math.hypot(wp.x - hitX, wp.y - hitY);
          if (d < bestD) { bestD = d; chosen = p; }
        }
      } else if (this.focusTargetId === enemy.id && this.focusPartKey) {
        chosen = liveParts.find((p) => p.key === this.focusPartKey) ?? liveParts[0];
      } else {
        chosen = liveParts[0];
      }
      if (chosen && appliedDamage > 0) {
        chosen.hp = Math.max(0, chosen.hp - appliedDamage);
        chosen.hitFlash = 0.14;
        if (chosen.hp <= 0 && !chosen.destroyed) {
          chosen.destroyed = true;
          const wp = getBossPartWorldPosition(enemy, chosen);
          spawnBossPartDetach(enemy, chosen.key, wp.x, wp.y, () => this.nextFxId++, this.wreckage);
          this.pushVfx('explosion', wp.x, wp.y, 68, '#ff882b', 0.52);
          this.pushVfx('floating_text', wp.x, wp.y - 22, 18, '#ffd84c', 0.95, `${chosen.label}摧毁!`);
          this.events.emit('boss:part_destroyed', { bossId: enemy.id, part: chosen.key, x: wp.x, y: wp.y });
          if (this.focusTargetId === enemy.id && this.focusPartKey === chosen.key) {
            this.focusPartKey = pickPriorityBossPart(enemy)?.key ?? null;
          }
        }
      }
      enemy.hp = enemy.bossParts.reduce((sum, p) => sum + p.hp, 0);
      if (enemy.hp <= enemy.maxHp * 0.35 && !this.bossEnraged) {
        this.bossEnraged = true;
        enemy.bossPhase = 2;
        this.events.emit('boss:enraged', { district: this.district, bossId: enemy.id });
      }
    } else {
      const mitigated = enemy.shieldAura && enemy.shieldAura > 0 ? appliedDamage * 0.72 : appliedDamage;
      enemy.hp = Math.max(0, enemy.hp - mitigated);
    }

    if (enemy.hp > 0) return false;
    this.enemies.splice(idx, 1);
    if (this.focusTargetId === enemy.id) {
      this.focusTargetId = null;
      this.focusPartKey = null;
    }
    this.bossEncounter.notifyEscortKilled(this.buildEncounterHost(), enemy);

    const bounty = enemy.retreating ? 0 : Math.round(getEnemyEnergy(enemy.kind) * bountyMult);
    if (!enemy.retreating) {
      this.callbacks.awardScore?.(bounty);
      this.callbacks.onEnemyKilled?.(enemy);
      if (!this.bossSpawned && this.militaryProgress < MILITARY_PROGRESS_CAP) {
        const rawGain = enemy.elite ? 2.0 : 0.35;
        const nextMil = Math.min(MILITARY_PROGRESS_CAP, this.militaryProgress + rawGain);
        const delta = nextMil - this.militaryProgress;
        this.militaryProgress = nextMil;
        if (delta > 0) {
          this.destruction = Math.min(this.destructionTarget, this.destruction + delta);
        }
      }
      // At most 1 guaranteed golden ★2 drop per district, strictly from natural district elites (never Boss escorts!)
      if (!this.districtGoldenDropped && enemy.elite && enemy.escortBossId === undefined) {
        this.districtGoldenDropped = true;
        this.callbacks.onEliteGoldenDrop?.(enemy.x, enemy.y);
      }
    }
    const isBoss = enemy.kind === 'boss';
    if (isBoss) {
      // NEVER wipe in-flight orbitalStrikes when a Boss dies! Keep active salvos completing seamlessly!
      const remainingBosses = this.enemies.filter((e) => e.kind === 'boss').length;
      if (remainingBosses === 0) {
        this.projectiles = this.projectiles.filter((p) => p.fromPlayer);
        this.dangerZones = [];
      }
      for (const rem of this.enemies) {
        if (rem.escortBossId === enemy.id) rem.retreating = true;
      }
      this.dyingBosses.push({
        boss: { ...enemy, vx: 0, vy: 0 },
        elapsed: 0,
        duration: 2.15,
        nextBlastAt: 0.04,
        shattered: false,
        lootSpawned: false,
      });
      const totalBosses = Math.max(this.bossFleetTotal, remainingBosses + this.dyingBosses.length);
      this.pushVfx('explosion', enemy.x, enemy.y, 115, '#ff882b', 0.65);
      this.pushVfx('shockwave', enemy.x, enemy.y, 160, '#fde047', 0.52);
      if (remainingBosses > 0) {
        this.pushVfx('floating_text', enemy.x, enemy.y - 46, 20, '#6ee7b7', 1.35, `✓ 击沉旗舰 (${totalBosses - remainingBosses}/${totalBosses})!`);
      }
      this.events.emit('boss:dying', {
        district: this.district,
        bossId: enemy.id,
        archetype: enemy.bossArchetype,
        x: enemy.x,
        y: enemy.y,
        remainingBosses,
        totalBosses,
      });
    } else {
      const scale = spawnEnemyDismantleChunks(enemy, () => this.nextFxId++, this.wreckage, this.loot, this.district, this.layout.id);
      const expRadius = scale === 'medium' ? (enemy.elite ? 92 : 66) : 44;
      const expDur = scale === 'medium' ? 0.56 : 0.36;
      this.pushVfx('explosion', enemy.x, enemy.y, expRadius, '#ff882b', expDur);
      if (scale === 'medium') {
        this.pushVfx('shockwave', enemy.x, enemy.y, expRadius * 1.15, enemy.elite ? '#fde047' : '#fb923c', 0.38);
      }
      this.pushDecal(enemy.x, enemy.y, scale === 'medium' ? 34 : 20, 'scorch');
      this.events.emit('enemy:dismantled', { kind: enemy.kind, scale, x: enemy.x, y: enemy.y });
    }
    if (enemy.thermiteBurst && enemy.burnTimer > 0) {
      const { blastRadius, blastRatio } = SERPENTS.industrial.orange;
      this.enemyShockwave(enemy.x, enemy.y, blastRadius, enemy.thermiteBurst * blastRatio, bountyMult, '#ff882b');
    }
    // Shooting down a Boom Truck triggers a scaling chain detonation (120 at D1; capped at 1.5% Boss HP)!
    if (enemy.kind === 'boom_truck') {
      const chainDmg = Math.round(120 * Math.pow(getDifficultyConfig(this.district, this.difficultyTier).enemyHpMult, 0.85));
      this.pushVfx('shockwave', enemy.x, enemy.y, 128, '#ffd84c', 0.42);
      this.applySplash(enemy.x, enemy.y, 128, chainDmg, bountyMult, { capBossChain: true });
    }
    this.events.emit('enemy:killed', { id: enemy.id, kind: enemy.kind, bounty, x: enemy.x, y: enemy.y });
    return true;
  }

  spawnSegmentDismantle(x: number, y: number, color: CoreColor, tier: CoreTier, angle = 0): void {
    spawnFriendlySegmentDismantle(x, y, color, tier, () => this.nextFxId++, this.wreckage, angle, this.activeSerpent);
    this.pushVfx('explosion', x, y, 42 + tier * 10, '#ff882b', 0.42);
    this.pushVfx('shockwave', x, y, 52 + tier * 12, '#7dd3fc', 0.32);
  }

  spawnHeadCollapse(x: number, y: number, theme: import('../types').ThemeId = 'industrial', angle = 0): void {
    spawnSerpentHeadDismantle(x, y, () => this.nextFxId++, this.wreckage, theme, angle);
    this.pushVfx('explosion', x, y, 118, '#ff882b', 0.72);
    this.pushVfx('shockwave', x, y, 160, '#ef4444', 0.55);
    this.pushDecal(x, y, 52, 'crater');
  }

  private updateDyingBoss(dt: number, serpent: SerpentSystem): void {
    if (this.dyingBosses.length === 0) return;
    let completedAny = false;
    for (let i = this.dyingBosses.length - 1; i >= 0; i -= 1) {
      const db = this.dyingBosses[i];
      db.elapsed += dt;
      const b = db.boss;

      // Phase 1 (0.0 -> 1.05s): Staggered hull chain explosions!
      if (!db.shattered && db.elapsed >= db.nextBlastAt) {
        db.nextBlastAt += 0.16;
        const ang = (db.elapsed * 19.7 + i * 1.4) % (Math.PI * 2);
        const rad = b.radius * (0.25 + ((Math.floor(db.elapsed * 10) % 4) * 0.22));
        const bx = b.x + Math.cos(ang) * rad;
        const by = b.y + Math.sin(ang) * rad;
        this.pushVfx('explosion', bx, by, 58 + (Math.floor(db.elapsed * 8) % 3) * 18, '#ff9f1c', 0.46);
      }

      // Phase 2 (1.05s): Catastrophic flagship breakup + 18 tumbling giant wreckage pieces + Boss Loot Piñata!
      if (!db.shattered && db.elapsed >= 1.05) {
        db.shattered = true;
        db.lootSpawned = true;
        spawnEnemyDismantleChunks(b, () => this.nextFxId++, this.wreckage, this.loot, this.district, this.layout.id);
        spawnBossLootPinata(b.x, b.y, this.district, () => this.nextFxId++, this.loot);
        this.pushVfx('explosion', b.x, b.y, 175, '#ff882b', 0.88);
        this.pushVfx('shockwave', b.x, b.y, 240, '#fde047', 0.65);
        this.pushVfx('floating_text', b.x, b.y - 44, 22, '#fde047', 1.25, '旗舰击沉 · 战利品爆发!');
        this.pushDecal(b.x, b.y, 68, 'crater');
        this.events.emit('enemy:dismantled', { kind: 'boss', scale: 'boss', x: b.x, y: b.y });
      }

      // Phase 3 (2.15s): Remove dismantled Boss; advance district ONLY when entire fleet is defeated!
      if (db.elapsed >= db.duration) {
        this.dyingBosses.splice(i, 1);
        completedAny = true;
      }
    }

    if (completedAny && this.dyingBosses.length === 0 && !this.enemies.some((e) => e.kind === 'boss')) {
      for (const item of this.loot) {
        if (!item.collected) {
          item.collected = true;
          this.events.emit('loot:collected', { kind: item.kind, value: item.value, x: serpent.headX, y: serpent.headY });
        }
      }
      this.loot = [];
      this.callbacks.onBossDefeated?.();
    }
  }

  pushVfx(kind: VfxBurst['kind'], x: number, y: number, radius: number, color: string, duration: number, text?: string, effect?: VfxBurst['effect']): void {
    if (this.vfx.length > 72) this.vfx.shift();
    this.vfx.push({ id: this.nextFxId++, kind, x, y, radius, color, ttl: duration, maxTtl: duration, text, effect });
  }

  private pushDecal(x: number, y: number, radius: number, kind: GroundDecal['kind'], theme?: ThemeId): void {
    if (this.decals.length >= 64) {
      const evictIdx = this.decals.findIndex((d) => d.kind !== 'orbital_crater');
      this.decals.splice(evictIdx >= 0 ? evictIdx : 0, 1);
    }
    const id = this.nextFxId++;
    this.decals.push({
      id,
      x,
      y,
      radius,
      angle: (id * 1.1) % (Math.PI * 2),
      kind,
      createdAtSec: kind === 'orbital_crater' ? this.districtWallSec : undefined,
      theme,
    });
  }

  private generateCityBlocks(district: number, seed: number): void {
    this.buildings = [];
    const rng = new SeededRng((seed ^ (district * 9187)) >>> 0);
    const hpMult = getDistrictConfig(district, this.layout.id, this.difficultyTier).hpMultiplier;
    // Only roll unique sprites. Cooling towers and pools must always signal a hazard.
    const pool = (Object.keys(BUILDING_SPECS) as BuildingKind[]).filter(kind =>
      (kind !== 'dome' || this.layout.id === 'industrial') && (kind !== 'radar' || this.layout.id !== 'alien'));
    const lots = this.layout.lots;
    const neighbors = lots.map(p => lots.flatMap((q, i) =>
      p !== q && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 <= 320 ** 2 ? [i] : []));
    // Color the most constrained lots first. Preserve lot order for gameplay IDs and POIs.
    const kinds: BuildingKind[] = [];
    const used = lots.map(() => new Set<BuildingKind>());
    const counts = new Map<BuildingKind, number>();
    const pending = new Set(lots.keys());
    while (pending.size) {
      let index = -1;
      for (const i of pending) {
        if (index < 0 || used[i].size > used[index].size ||
            (used[i].size === used[index].size && neighbors[i].length > neighbors[index].length)) index = i;
      }
      let best = Infinity;
      for (const kind of pool) {
        const score = (used[index].has(kind) ? 100 : 0) + (counts.get(kind) ?? 0) + rng.next() * 2;
        if (score < best) { kinds[index] = kind; best = score; }
      }
      const kind = kinds[index];
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      for (const i of neighbors[index]) used[i].add(kind);
      pending.delete(index);
    }
    let rawProgressSum = 0;
    for (const [i, { x, y }] of lots.entries()) {
      const kind = kinds[i];
      const sp = BUILDING_SPECS[kind];
      rawProgressSum += sp.progress;
      const hp = Math.round(sp.hp * hpMult);
      this.buildings.push({
        id: this.nextGameplayId++, x, y, w: sp.w, h: sp.h, hp, maxHp: hp, kind,
        destroyed: false, collapseTimer: 0, hitFlash: 0, ramCooldown: 0,
        bounty: sp.bounty, seed: Math.floor(rng.next() * 99999),
      });
    }
    this.buildingProgressScale = CITY_PROGRESS_POOL / Math.max(1, rawProgressSum);
  }

  private spawnInitialCarriers(seed: number): void {
    this.carriers = [];
    const rng = new SeededRng((seed + 77) >>> 0);
    const routes = this.layout.traffic;
    if (routes.length === 0) return;
    for (let i = 0; i < 24; i++) {
      const route = i % routes.length;
      const path = routes[route];
      const dir = path.loop || i % 12 < 6 ? 1 : -1;
      const carrier: AmbientCarrier = {
        id: this.nextGameplayId++,
        kind: i % 2 === 0 ? 'heavy' : 'light',
        route,
        distance: rng.next() * path.length,
        speed: dir * (95 + rng.next() * 55),
        x: 0, y: 0, vx: 0, vy: 0, angle: 0,
        phase: rng.next() * Math.PI * 2,
      };
      this.advanceCarrier(carrier, 0);
      this.carriers.push(carrier);
    }
  }

  private advanceCarrier(carrier: AmbientCarrier, dt: number): void {
    const route = this.layout.traffic[carrier.route];
    if (!route || route.length <= 0) return;
    const dist = carrier.distance + carrier.speed * dt;
    carrier.distance = ((dist % route.length) + route.length) % route.length;
    const offset = route.loop ? (carrier.id % 3 - 1) * 23 : Math.sign(carrier.speed) * 20;
    const pt = roadPoint(route, carrier.distance, offset);
    carrier.x = pt.x;
    carrier.y = pt.y;
    carrier.angle = pt.angle + (carrier.speed < 0 ? Math.PI : 0);
    carrier.vx = Math.cos(pt.angle) * carrier.speed;
    carrier.vy = Math.sin(pt.angle) * carrier.speed;
  }

  updateCarriers(dt: number): void {
    for (const c of this.carriers) {
      c.phase += dt * 3;
      this.advanceCarrier(c, dt);
    }
  }

  private activatePoi(b: Building, serpent: SerpentSystem): void {
    if (!b.poi || b.poiActivated) return;
    b.poiActivated = true;
    const count = this.enemies.filter(e => e.kind !== 'boss' && !e.retreating).length;
    const capacity = Math.max(0, getDifficultyConfig(this.district, this.difficultyTier).maxNonBossEnemies - count);
    const away = Math.atan2(b.y - serpent.headY, b.x - serpent.headX);
    const guards = poiGuards(this.district).slice(0, capacity);
    guards.forEach((kind, i) => {
      const angle = away + (i - (guards.length - 1) / 2) * 1.25;
      const x = Math.max(100, Math.min(WORLD_WIDTH - 100, b.x + Math.cos(angle) * 114));
      const y = Math.max(100, Math.min(WORLD_HEIGHT - 100, b.y + Math.sin(angle) * 114));
      this.spawnEnemy(kind, x, y, serpent).elite = false;
    });
    this.events.emit('poi:activated', { id: b.id, poi: b.poi, district: this.district, x: b.x, y: b.y });
  }

  private updateBuildings(dt: number, serpent: SerpentSystem, bountyMult: number): void {
    const hx = serpent.headX;
    const hy = serpent.headY;
    const hr = serpent.headRadius + 6;
    for (const b of this.buildings) {
      if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
      if (b.ramCooldown > 0) b.ramCooldown = Math.max(0, b.ramCooldown - dt);
      // Crucially decay collapseTimer to 0 so destroyed rubble stops shaking cleanly!
      if (b.collapseTimer > 0) b.collapseTimer = Math.max(0, b.collapseTimer - dt);
      if (b.destroyed) continue;
      if (b.poi && !b.poiActivated && Math.hypot(hx - b.x, hy - b.y) <= POI_SPECS[b.poi].radius) {
        this.activatePoi(b, serpent);
      }
      if (b.ramCooldown > 0) continue;

      if (Math.abs(hx - b.x) < b.w * 0.5 + hr && Math.abs(hy - b.y) < b.h * 0.5 + hr) {
        b.ramCooldown = 0.28;
        serpent.headBiteTimer = 0.16;
        const dmg = (serpent.isBoosting ? 120 : 54) * SERPENTS[this.activeSerpent].structureAndBossArmorBonus;
        this.events.emit('building:rammed', { id: b.id, damage: dmg, bounty: 6, x: b.x, y: b.y });
        this.damageBuilding(b.id, dmg, bountyMult);
      }
    }
  }

  private buildAiContext(serpent: SerpentSystem, director?: DifficultyDirector): EnemyAiContext {
    const sbMult = getDifficultyConfig(this.district, this.difficultyTier).shieldBreakMult;
    return {
      layout: this.layout,
      district: this.district,
      difficultyTier: this.difficultyTier,
      bossEnraged: this.bossEnraged,
      burstRespite: director?.isInBurstRespite() ?? false,
      allowEscortReinforce: !(this.callbacks.isAutoSpawnDisabled?.() ?? false),
      enemies: this.enemies,
      projectiles: this.projectiles,
      dangerZones: this.dangerZones,
      allocGameplayId: () => this.nextGameplayId++,
      spawnEnemy: (kind, x, y, s) => this.spawnEnemy(kind, x, y, s),
      damageEnemy: (id, dmg, bm, hx, hy) => this.damageEnemy(id, dmg, bm, hx, hy),
      pushVfx: (k, x, y, r, c, d, t) => this.pushVfx(k, x, y, r, c, d, t),
      pushBeam: (x1, y1, x2, y2, color, width, ttl) => {
        this.beams.push({ id: this.nextFxId++, x1, y1, x2, y2, color, width, ttl, maxTtl: ttl });
      },
      damageSerpentArea: (x, y, radius, damage, shieldBreak = 1, shieldPierce = 0, suppressesHeal = false) => {
        const effSb = shieldBreak * sbMult;
        for (const seg of [...serpent.segments]) {
          if (Math.hypot(seg.x - x, seg.y - y) <= radius + seg.radius) {
            serpent.damageSegment(seg.id, damage, effSb, shieldPierce, suppressesHeal);
          }
        }
        if (Math.hypot(serpent.headX - x, serpent.headY - y) <= radius + serpent.headRadius) {
          this.callbacks.onHeadDamage?.(damage, effSb, shieldPierce, suppressesHeal);
        }
      },
      onBeamCharge: (enemyId, x, y) => this.events.emit('enemy:beam_charge', { enemyId, x, y }),
      onBoomLock: (enemyId, x, y) => this.events.emit('enemy:boom_lock', { enemyId, x, y }),
    };
  }

  private updateWaveSpawner(dt: number, serpent: SerpentSystem, director?: DifficultyDirector): void {
    const diff = getDifficultyConfig(this.district, this.difficultyTier);
    const inRespite = director?.isInBurstRespite() ?? false;

    // Boss phase: pause regular spawner & delegate strictly to unified BossEncounterController!
    if (this.bossSpawned) {
      this.bossEncounter.update(
        this.buildEncounterHost(),
        dt,
        this.district,
        serpent.headX,
        serpent.headY,
        !(this.callbacks.isAutoSpawnDisabled?.() ?? false),
        inRespite,
        this.difficultyTier,
      );
      return;
    }

    // Post-sector finale 2.5s quiet reorganization breather
    if (this.postSectorQuietTimer > 0) {
      this.postSectorQuietTimer = Math.max(0, this.postSectorQuietTimer - dt);
      return;
    }

    // District elite milestones (time OR destruction trigger, >= 6s gap, only marked triggered after spawn succeeds!)
    const ratio = this.destruction / Math.max(1, this.destructionTarget);
    const timeRatio = this.districtElapsedSec / Math.max(1, diff.minPreBossSec);
    if (this.triggeredElites.length !== diff.eliteSchedule.length) {
      this.triggeredElites = diff.eliteSchedule.map(() => false);
    }
    for (let i = 0; i < diff.eliteSchedule.length; i += 1) {
      const node = diff.eliteSchedule[i];
      if (this.triggeredElites[i]) continue;
      if (!isEliteDue(node.ratio, timeRatio, ratio)) continue;
      if (this.districtElapsedSec - this.lastEliteSpawnSec < ELITE_MIN_GAP_SEC) break;

      let spawnedCount = 0;
      const baseAng = this.spawnRng.next() * Math.PI * 2;
      for (let u = 0; u < node.units.length; u += 1) {
        const nonBossCount = this.enemies.filter((e) => e.kind !== 'boss' && !e.retreating).length;
        if (nonBossCount >= diff.maxNonBossEnemies) break;
        const kind = node.units[u];
        const a = baseAng + u * 0.65;
        const ex = Math.max(160, Math.min(WORLD_WIDTH - 160, serpent.headX + Math.cos(a) * 390));
        const ey = Math.max(160, Math.min(WORLD_HEIGHT - 160, serpent.headY + Math.sin(a) * 390));
        this.spawnEnemy(kind, ex, ey, serpent);
        this.events.emit('elite:spawned', { kind, name: BIOME_FACTIONS[this.layout.id].enemies[kind], x: ex, y: ey });
        spawnedCount += 1;
      }
      if (spawnedCount > 0) {
        this.triggeredElites[i] = true;
        this.lastEliteSpawnSec = this.districtElapsedSec;
        break;
      }
    }

    if (inRespite) return;

    // District D2+ Spectacle: Periodic V-Formation Air-Wing Flyover Raids (every ~22s!)
    if (this.district >= 2 && this.districtElapsedSec >= this.nextAirRaidSec) {
      this.nextAirRaidSec = this.districtElapsedSec + 22.0;
      const activeSwarm = this.enemies.filter((e) => e.swarm && !e.retreating).length;
      if (activeSwarm < 6) {
        const sideSign = this.batchIndex % 2 === 0 ? 1 : -1;
        const sideAng = serpent.headAngle + sideSign * 1.15;
        const ox = Math.max(140, Math.min(WORLD_WIDTH - 140, serpent.headX + Math.cos(sideAng) * 520));
        const oy = Math.max(140, Math.min(WORLD_HEIGHT - 140, serpent.headY + Math.sin(sideAng) * 520));
        // Slight ±0.18 rad flank offset prevents head-on suicide straight into serpent breath!
        const heading = Math.atan2(serpent.headY - oy, serpent.headX - ox) + sideSign * 0.18;
        const wingCount = this.district >= 6 ? 8 : 6;
        spawnVFormationAirWing(this.buildEncounterHost(), this.district, ox, oy, heading, wingCount, 'district', undefined, this.difficultyTier);
      }
    }

    const phaseRate = getContinuousSpawnRate(
      this.districtElapsedSec,
      ratio,
      diff,
      director?.getSpawnRateMultiplier(this.district) ?? 1,
    );
    const squadsPerSec = phaseRate / Math.max(0.5, diff.spawnInterval);
    this.spawnCredit = Math.min(2.5, this.spawnCredit + squadsPerSec * dt);
    const phase = Math.max(ratio, Math.min(1, timeRatio));
    while (this.spawnCredit >= 1.0) {
      const nonBoss = this.enemies.filter((e) => e.kind !== 'boss' && !e.retreating).length;
      if (nonBoss >= diff.maxNonBossEnemies) {
        this.spawnCredit = Math.min(this.spawnCredit, 1.0);
        break;
      }
      spawnTacticalSquad(this.buildAiContext(serpent, director), this.spawnRng, serpent, 0, phase, this.batchIndex, this.districtElapsedSec);
      this.batchIndex += 1;
      this.spawnCredit -= 1.0;
    }
  }

  spawnEnemy(kind: NonBossEnemyKind, x: number, y: number, serpent: SerpentSystem): Enemy {
    const spec = ENEMY_SPECS[kind];
    const mult = getDistrictConfig(this.district, this.layout.id, this.difficultyTier).enemyMultiplier;
    const adaptive = computeLongSerpentAdaptiveScales(this.district, serpent.segments);
    const hp = Math.round(spec.baseHp * mult * adaptive.enemyHpScale);
    const angle = Math.atan2(serpent.headY - y, serpent.headX - x);
    const enemy: Enemy = {
      id: this.nextGameplayId++,
      kind, x, y, vx: 0, vy: 0, angle, bodyAngle: angle, animPhase: 0,
      elite: spec.elite,
      radius: spec.radius,
      hp, maxHp: hp,
      fireCooldown: Math.min(1.4, spec.fireCooldown * 0.7),
      recoil: 0, hitFlash: 0, slowTimer: 0, burnTimer: 0, burnDps: 0,
      bounty: spec.bounty,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  private updateEnemies(
    dt: number,
    serpent: SerpentSystem,
    bountyMult: number,
    _armorMult: number,
    allowEnemyWeapons = true,
    allowPlayerRam = true,
    director?: DifficultyDirector,
  ): void {
    const aiCtx = this.buildAiContext(serpent, director);
    // Clear any Prism Tank focus marks whose source enemy is no longer alive
    for (const seg of serpent.segments) {
      if (seg.markedTimer && seg.markedTimer > 0 && seg.markedByEnemyId !== undefined) {
        if (!this.enemies.some((e) => e.id === seg.markedByEnemyId)) {
          seg.markedTimer = 0;
          seg.markedByEnemyId = undefined;
        }
      }
    }
    // A thermite chain or shield retaliation can remove several enemies during one AI step.
    this.enemyStep.length = 0;
    for (const enemy of this.enemies) this.enemyStep.push(enemy);
    for (let i = this.enemyStep.length - 1; i >= 0 && serpent.headCoreHp > 0; i -= 1) {
      const e = this.enemyStep[i];
      if (e.hp <= 0) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.recoil > 0) e.recoil = Math.max(0, e.recoil - dt * 5);
      if (e.arcVulnerableTimer) e.arcVulnerableTimer = Math.max(0, e.arcVulnerableTimer - dt);
      if (e.arcSlowTimer) e.arcSlowTimer = Math.max(0, e.arcSlowTimer - dt);
      if (e.vulnerableTimer) e.vulnerableTimer = Math.max(0, e.vulnerableTimer - dt);
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.chargeTimer && e.chargeTimer > 0) e.chargeTimer = Math.max(0, e.chargeTimer - dt);
      if (e.burnTimer > 0) {
        if (this.damageEnemy(e.id, e.burnDps * Math.min(dt, e.burnTimer), bountyMult)) continue;
        e.burnTimer = Math.max(0, e.burnTimer - dt);
        if (e.burnTimer === 0) { e.burnDps = 0; e.thermiteBurst = undefined; }
      }

      if (e.kind === 'boss') {
        const rig = bossRig(e.bossArchetype);
        if (e.introTimer && e.introTimer > 0) {
          e.introTimer = Math.max(0, e.introTimer - dt);
          if ((rig === 'kaiju_mech' || rig === 'cyber_arbiter' || rig === 'alien_colossus') && !e.introLanded && e.introTimer <= 0.75) {
            e.introLanded = true;
            this.pushVfx('explosion', e.x, e.y, 130, rig === 'cyber_arbiter' ? '#f454d8' : rig === 'alien_colossus' ? '#4ade80' : '#ff882b', 0.6);
            this.pushVfx('shockwave', e.x, e.y, 185, rig === 'cyber_arbiter' ? '#56e7ff' : rig === 'alien_colossus' ? '#86efac' : '#ffd84c', 0.55);
            this.pushDecal(e.x, e.y, 82, 'crater');
          } else if ((rig === 'helicarrier' || rig === 'cyber_matrix' || rig === 'alien_broodmother') && !e.introLanded && e.introTimer <= 0.8) {
            e.introLanded = true;
            const col = rig === 'alien_broodmother' ? '#4ade80' : rig === 'cyber_matrix' ? '#56e7ff' : '#7dd3fc';
            this.pushVfx('shockwave', e.x, e.y, 210, col, 0.55);
          }
        }
        if (e.bossRootTimer && e.bossRootTimer > 0) e.bossRootTimer = Math.max(0, e.bossRootTimer - dt);
        if (e.bossDashTimer && e.bossDashTimer > 0) e.bossDashTimer = Math.max(0, e.bossDashTimer - dt);
        if (e.bossStaggerTimer && e.bossStaggerTimer > 0) e.bossStaggerTimer = Math.max(0, e.bossStaggerTimer - dt);

        const dx = serpent.headX - e.x;
        const dy = serpent.headY - e.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const targetAng = Math.atan2(dy, dx);
        const phaseT = e.animPhase ?? 0;

        // Colossal siege walkers (Broodmother & Cyber Spider-Matrix) march along autonomous territorial patrol routes
        // instead of chasing the player like an oversized grunt!
        let desiredHeading = targetAng;
        let patrolDx = 0;
        let patrolDy = 0;
        let patrolDist = 0;
        if (rig === 'alien_broodmother') {
          // Territorial figure-8 hive crawl across the heart of the arena (ignores player kiting!)
          const anchorX = WORLD_WIDTH * 0.5 + Math.cos(phaseT * 0.055 + e.id) * 420;
          const anchorY = WORLD_HEIGHT * 0.5 + Math.sin(phaseT * 0.11 + e.id) * 280;
          // Gently pull anchor if serpent drifts > 820px away so battle stays in theater without chasing
          const pull = dist > 820 ? 0.35 : 0;
          const goalX = anchorX * (1 - pull) + serpent.headX * pull;
          const goalY = anchorY * (1 - pull) + serpent.headY * pull;
          patrolDx = goalX - e.x;
          patrolDy = goalY - e.y;
          patrolDist = Math.max(1, Math.hypot(patrolDx, patrolDy));
          desiredHeading = Math.atan2(patrolDy, patrolDx);
        } else if (rig === 'cyber_matrix') {
          // Implacable Halo-Scarab 4-corner geometric fortress patrol loop through the cyber grid!
          const corners: ReadonlyArray<[number, number]> = [
            [820, 820], [1580, 820], [1580, 1580], [820, 1580],
          ];
          const wpIdx = Math.floor((phaseT * 0.065 + e.id) % corners.length);
          const [wx, wy] = corners[wpIdx];
          const pull = dist > 860 ? 0.32 : 0;
          const goalX = wx * (1 - pull) + serpent.headX * pull;
          const goalY = wy * (1 - pull) + serpent.headY * pull;
          patrolDx = goalX - e.x;
          patrolDy = goalY - e.y;
          patrolDist = Math.max(1, Math.hypot(patrolDx, patrolDy));
          desiredHeading = Math.atan2(patrolDy, patrolDx);
        }

        // Distinct angular inertia per Boss anatomy (glacial yaw on 500-ton walkers; zero instant U-turns!)
        const isRooted = Boolean(e.bossRootTimer && e.bossRootTimer > 0);
        const turnSpeed = isRooted
          ? (rig === 'cyber_matrix' ? 0.08 : 0.12)
          : rig === 'alien_broodmother'
            ? 0.22
            : rig === 'cyber_matrix'
              ? 0.26
              : rig === 'helicarrier'
                ? 0.42
                : rig === 'dreadnought'
                  ? 0.72
                  : rig === 'cyber_arbiter'
                    ? 2.8
                    : rig === 'alien_colossus'
                      ? 1.95
                      : 1.85;
        const angDiff = ((desiredHeading - e.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        e.angle += Math.max(-turnSpeed * dt, Math.min(turnSpeed * dt, angDiff));

        const bp = BOSS_BLUEPRINTS[rig];
        let speed = bp.speed;
        if (rig === 'helicarrier') {
          const destroyedTurbines = (e.bossParts ?? []).filter((p) => (p.key === 'turbine_fl' || p.key === 'turbine_fr') && p.destroyed).length;
          speed *= 1 - destroyedTurbines * 0.28;
        } else if (rig === 'alien_broodmother' && e.bossPhase === 2) {
          speed = 23; // Enraged Broodmother still lumbers monumentally on land!
        } else if (rig === 'cyber_matrix' && e.bossPhase === 2) {
          speed = 30; // Enraged Spider-Fortress marches slightly firmer, still massive & deliberate!
        }

        const introMoveScale = e.introTimer && e.introTimer > 0.75 ? 0.18 : 1;
        let targetVx = 0;
        let targetVy = 0;

        if (isRooted) {
          // Ground-rooted Broodmother deep nesting OR Siege-Anchored Cyber Prism Laser Grid!
          targetVx = 0;
          targetVy = 0;
        } else if (e.bossDashTimer && e.bossDashTimer > 0 && e.bossDashAngle !== undefined) {
          // Explosive pounce lunge (Alien Colossus) or Quantum Iaido Dash (Cyber Arbiter)!
          const dashSpd = e.bossDashSpeed ?? 260;
          targetVx = Math.cos(e.bossDashAngle) * dashSpd;
          targetVy = Math.sin(e.bossDashAngle) * dashSpd;
        } else {
          const staggerScale = (e.bossStaggerTimer && e.bossStaggerTimer > 0)
            ? (rig === 'alien_colossus' ? 0.18 : 0.30)
            : 1;
          const effSpeed = speed * introMoveScale * staggerScale * enemySpeedFactor(e);
          if (rig === 'cyber_matrix') {
            // Implacable heavy 4-legged hydraulic Scarab march along patrol heading (does NOT chase player!)
            const stepCadence = 0.70 + 0.38 * Math.sin(phaseT * 2.4);
            const moveFactor = patrolDist > 40 ? 1 : 0.25;
            targetVx = Math.cos(e.angle) * effSpeed * stepCadence * moveFactor;
            targetVy = Math.sin(e.angle) * effSpeed * stepCadence * moveFactor;
          } else if (rig === 'alien_broodmother') {
            // Glacial 6-legged living hive lumbering along territorial patrol curve (does NOT chase player!)
            const crawlCadence = 0.62 + 0.45 * Math.sin(phaseT * 2.1);
            const moveFactor = patrolDist > 40 ? 1 : 0.20;
            targetVx = Math.cos(e.angle) * effSpeed * crawlCadence * moveFactor;
            targetVy = Math.sin(e.angle) * effSpeed * crawlCadence * moveFactor;
          } else if (dist > bp.desiredDist + 36) {
            targetVx = (dx / dist) * effSpeed;
            targetVy = (dy / dist) * effSpeed;
          } else if (dist < bp.desiredDist - 56) {
            targetVx = -(dx / dist) * effSpeed * 0.62;
            targetVy = -(dy / dist) * effSpeed * 0.62;
          } else {
            const orbitMult = rig === 'cyber_arbiter' ? 0.86 : rig === 'alien_colossus' ? 0.70 : 0.56;
            targetVx = (-dy / dist) * effSpeed * orbitMult;
            targetVy = (dx / dist) * effSpeed * orbitMult;
          }
        }

        const accelLambda = (e.bossDashTimer && e.bossDashTimer > 0) ? 14 : (rig === 'alien_broodmother' ? 2.4 : 3.6);
        const accel = 1 - Math.exp(-accelLambda * dt);
        e.vx += (targetVx - e.vx) * accel;
        e.vy += (targetVy - e.vy) * accel;

        let nextX = Math.max(140, Math.min(WORLD_WIDTH - 140, e.x + e.vx * dt));
        let nextY = Math.max(140, Math.min(WORLD_HEIGHT - 140, e.y + e.vy * dt));
        // Land-bound Bosses (Broodmother, Colossus, Arbiter, Dreadnought, Kaiju) respect deep river channels!
        if (!bp.air && this.layout.isOnWater(nextX, nextY, 18) && !this.layout.isOnRoad(nextX, nextY, 14)) {
          const moveAng = Math.atan2(e.vy, e.vx);
          const spdNow = Math.hypot(e.vx, e.vy);
          for (const delta of [1.05, -1.05, 1.57, -1.57]) {
            const tx = Math.max(140, Math.min(WORLD_WIDTH - 140, e.x + Math.cos(moveAng + delta) * spdNow * dt));
            const ty = Math.max(140, Math.min(WORLD_HEIGHT - 140, e.y + Math.sin(moveAng + delta) * spdNow * dt));
            if (!this.layout.isOnWater(tx, ty, 16) || this.layout.isOnRoad(tx, ty, 14)) {
              nextX = tx;
              nextY = ty;
              break;
            }
          }
        }
        e.x = nextX;
        e.y = nextY;
        if (Math.hypot(e.vx, e.vy) > 6) e.bodyAngle = Math.atan2(e.vy, e.vx);

        stepBossBehavior(aiCtx, e, dt, serpent, allowEnemyWeapons);
        if (allowPlayerRam && (!e.introTimer || e.introTimer <= 0.75) && dist < e.radius + serpent.headRadius) {
          serpent.headBiteTimer = 0.16;
          this.damageEnemy(e.id, (serpent.isBoosting ? 120 : 60) * dt * 4 * SERPENTS[this.activeSerpent].structureAndBossArmorBonus, bountyMult, serpent.headX, serpent.headY);
        }
        continue;
      }

      stepUnitBehavior(aiCtx, e, dt, serpent, bountyMult, allowEnemyWeapons, allowPlayerRam);
    }
  }

  private updateSerpentWeapons(serpent: SerpentSystem, bountyMult: number): void {
    const profile = SERPENTS[this.activeSerpent];
    for (let idx = 0; idx < serpent.segments.length; idx += 1) {
      const seg = serpent.segments[idx];
      if (seg.fireCooldown > 0) continue;
      const spec = getWeaponSpec(seg.color, seg.tier);

      if (spec.kind === 'shield') {
        if (seg.color !== 'shield' || seg.orbitalOverloadTimer) continue;
        const refreshing = seg.dome && seg.dome.timer > 0;
        const dome = activateDome(seg, this.activeSerpent);
        if (!refreshing) this.pushVfx('shield', seg.x, seg.y, dome.radius, '#388cf5', 0.4);
        seg.fireCooldown = spec.cooldown;
        this.events.emit('weapon:fired', { segmentId: seg.id, color: 'shield', kind: 'plasma', x: seg.x, y: seg.y });
        continue;
      }

      if (spec.kind === 'heal') {
        const greenTrait = profile.green;
        const bio = 'healMult' in greenTrait;
        const healed = serpent.healLowest(spec.healAmount * (bio ? greenTrait.healMult : 1), spec.supportTargets, bio, seg.id);
        if (healed.length === 0) {
          seg.fireCooldown = 0.18;
          continue;
        }
        // Crisp local heal pulses on both emitter & healed segments (zero cross-screen green spiderwebs, 60FPS-capped!)
        let activeHealVfx = 0;
        for (const f of this.vfx) if (f.kind === 'heal') activeHealVfx += 1;
        const maxHealVfx = serpent.segments.length >= 40 ? 8 : 14;
        if (activeHealVfx < maxHealVfx) {
          this.pushVfx('heal', seg.x, seg.y, 26, '#6ee7b7', 0.36);
          activeHealVfx += 1;
        }
        for (const t of healed) {
          if (t.healedHp <= 0 || activeHealVfx >= maxHealVfx) continue;
          this.pushVfx('heal', t.x, t.y, 31, '#34d399', 0.46);
          activeHealVfx += 1;
        }
        seg.fireCooldown = spec.cooldown;
        this.events.emit('weapon:fired', { segmentId: seg.id, color: 'green', kind: 'plasma', x: seg.x, y: seg.y });
        continue;
      }

      const arcTarget = spec.kind === 'arc' ? this.findArcTarget(seg, spec.range) : null;
      const tgt = spec.kind === 'arc' ? arcTarget : this.findOffenseTarget(seg, spec.range);
      if (!tgt) continue;
      const a = Math.atan2(tgt.y - seg.y, tgt.x - seg.x);
      seg.turretAngle = a;
      seg.recoil = 1;
      const salvo = serpent.segments.length > 80 && idx > 40 && (spec.kind === 'bullet' || spec.kind === 'flame') ? 2 : 1;
      const redCdMult = spec.kind === 'shell' && 'cooldownMult' in profile.red ? profile.red.cooldownMult : 1;
      seg.fireCooldown += spec.cooldown * redCdMult * salvo / serpent.offenseFireRate;
      const damage = Math.round(spec.damage * this.weaponDamageMult) * profile.weaponDmgMult;
      const scaledDamage = damage * salvo;

      if (spec.kind === 'arc') {
        this.fireArc(seg, arcTarget!, scaledDamage, bountyMult);
        continue;
      }

      if (spec.kind === 'laser') {
        const ex = seg.x + Math.cos(a) * spec.range;
        const ey = seg.y + Math.sin(a) * spec.range;
        this.beams.push({ id: this.nextFxId++, x1: seg.x, y1: seg.y, x2: ex, y2: ey, playerLaser: true, color: 'purple', width: 6 + seg.tier * 2.5, ttl: 0.24, maxTtl: 0.24 });
        const quantum = 'extraPierce' in profile.purple ? profile.purple : undefined;
        this.applyLineDamage(seg.x, seg.y, ex, ey, scaledDamage, spec.pierce + (quantum?.extraPierce ?? 0),
          bountyMult, spec.bossArmorBonus * profile.structureAndBossArmorBonus, quantum?.shieldMult);
        this.events.emit('weapon:fired', { segmentId: seg.id, color: 'purple', kind: 'plasma', x: seg.x, y: seg.y });
        continue;
      }

      const mx = seg.x + Math.cos(a) * (seg.radius + 8);
      const my = seg.y + Math.sin(a) * (seg.radius + 8);
      const rail = spec.kind === 'bullet' && 'arcEvery' in profile.yellow ? profile.yellow : undefined;
      const speed = spec.projectileSpeed * (rail?.speedMult ?? 1);
      const splash = spec.splashRadius * (spec.kind === 'shell' && 'splashMult' in profile.red ? profile.red.splashMult : 1);
      // Count logical shots, so compressed packets retain every fourth arc and normal burn strength.
      let arcDamage: number | undefined;
      if (rail) {
        const shots = (seg.railShots ?? 0) + salvo;
        if (shots >= rail.arcEvery) arcDamage = damage * rail.arcRatio;
        seg.railShots = shots % rail.arcEvery;
      }
      const burnDps = spec.kind === 'flame'
        ? Math.max(24, Math.round(damage * 0.88)) * ('burnMult' in profile.orange ? profile.orange.burnMult : 1)
        : undefined;
      const count = seg.color === 'red' && seg.tier === 3 ? 2 : 1;
      const perShotDamage = count === 2 ? Math.round(scaledDamage * 0.62) : scaledDamage;
      for (let shot = 0; shot < count; shot += 1) {
        const ang = a + (count === 2 ? (shot === 0 ? -0.09 : 0.09) : 0);
        this.projectiles.push({
          id: this.nextGameplayId++, fromPlayer: true, color: seg.color, kind: spec.kind,
          x: mx, y: my, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
          radius: spec.kind === 'shell' ? 9 : spec.kind === 'flame' ? 12 : 5,
          damage: perShotDamage, splashRadius: splash, pierceLeft: spec.pierce, arcDamage, burnDps,
          structureMult: profile.structureAndBossArmorBonus,
          hitEnemyIds: [],
          ttl: spec.range / Math.max(120, speed), maxTtl: spec.range / Math.max(120, speed),
        });
      }
      this.events.emit('weapon:fired', { segmentId: seg.id, color: seg.color, kind: spec.kind, x: mx, y: my });
    }
  }

  private readonly arcVisited = new Set<Enemy | Building>();

  private findArcTarget(origin: { x: number; y: number }, range: number, bounce = false) {
    const { x, y } = origin;
    if (!bounce && this.focusTargetId !== null) {
      const focused = this.enemies.find(e => e.id === this.focusTargetId);
      if (focused && (focused.x - x) ** 2 + (focused.y - y) ** 2 <= range ** 2) return focused;
    }
    const visited = bounce ? this.arcVisited : undefined;
    return this.enemyGrid.nearest(x, y, range, undefined, visited)
      ?? this.buildingGrid.nearest(x, y, range, undefined, visited);
  }

  private fireArc(seg: SerpentSegment, initial: Enemy | Building, damage: number, bounty: number) {
    const profile = SERPENTS[this.activeSerpent], trait = profile.blue;
    const spec = getWeaponSpec('blue', seg.tier);
    const count = spec.arcTargets! + ('extraTargets' in trait ? trait.extraTargets : 0);
    const duration = spec.slowSeconds! * ('slowMult' in trait ? trait.slowMult : 1);
    let x = seg.x + Math.cos(seg.turretAngle) * seg.radius;
    let y = seg.y + Math.sin(seg.turretAngle) * seg.radius;
    let target: Enemy | Building | null = initial;
    this.arcVisited.clear();
    this.events.emit('weapon:fired', { segmentId: seg.id, color: 'blue', kind: 'plasma', x, y });
    for (let i = 0; target && i < count; i++) {
      this.arcVisited.add(target);
      this.beams.push({ id: this.nextFxId++, arc: true, color: 'blue', x1: x, y1: y,
        x2: target.x, y2: target.y, width: i ? 3 : 4.5, ttl: 0.19, maxTtl: 0.19 });
      x = target.x;
      y = target.y;
      const first = i === 0 && 'armorFirst' in trait ? trait.armorFirst : 1;
      if ('slowTimer' in target) {
        const armored = target.kind === 'boss' || target.shieldAura || target.kind.includes('tank') || target.kind.endsWith('_mech');
        const mult = (armored ? first : 1) * (target.kind === 'boss' ? profile.structureAndBossArmorBonus : 1);
        this.damageEnemy(target.id, damage * mult, bounty, x, y);
        target.arcSlowTimer = Math.max(target.arcSlowTimer ?? 0, duration);
        if (target.kind !== 'boss') target.slowTimer = Math.max(target.slowTimer, duration);
        if ('vulnerableSeconds' in trait) {
          target.arcVulnerableTimer = Math.max(target.arcVulnerableTimer ?? 0, trait.vulnerableSeconds);
        }
      } else {
        this.damageBuilding(target.id, damage * first * profile.structureAndBossArmorBonus, bounty);
      }
      damage *= 0.78;
      if (i + 1 < count) target = this.findArcTarget(target, 185, true);
    }
    this.arcVisited.clear();
  }

  private updateHeadBreath(dt: number, serpent: SerpentSystem, bountyMult: number): void {
    serpent.headBreathCooldown = Math.max(0, serpent.headBreathCooldown - dt);
    const profile = SERPENTS[this.activeSerpent];
    if (serpent.headBreathActive > 0) {
      serpent.headBreathActive = Math.max(0, serpent.headBreathActive - dt);
      this.headBreathTickTimer -= dt;
      const dx = Math.cos(serpent.headAngle);
      const dy = Math.sin(serpent.headAngle);
      const mx = serpent.headX + dx * (serpent.headRadius * 1.15);
      const my = serpent.headY + dy * (serpent.headRadius * 1.15);

      if (profile.breath === 'emp') {
        // #2 Cyber Sustained Orbital Ion-EMP Laser (1.35s continuous piercing beam + chain lightning!)
        const beamLen = 540;
        const ex = mx + dx * beamLen;
        const ey = my + dy * beamLen;
        const dps = 90 * dt * this.weaponDamageMult * profile.weaponDmgMult;
        this.applyLineDamage(mx, my, ex, ey, dps, Infinity, bountyMult, 1, 1.40, true);
        if (this.headBreathTickTimer <= 0) {
          this.headBreathTickTimer = 0.22;
          // Jump crackling EMP chain-lightning off up to 2 hit enemies along the beam!
          let arcs = 0;
          for (const e of [...this.enemies]) {
            if (arcs >= 2) break;
            const proj = ((e.x - mx) * dx + (e.y - my) * dy);
            if (proj < 20 || proj > beamLen) continue;
            const perp = Math.abs((e.x - mx) * -dy + (e.y - my) * dx);
            if (perp > e.radius + 26) continue;
            const hop = this.enemies.find(o => o.id !== e.id && Math.hypot(o.x - e.x, o.y - e.y) <= 145);
            if (hop) {
              hop.slowTimer = Math.max(hop.slowTimer, 1.5);
              this.damageEnemy(hop.id, 18 * this.weaponDamageMult, bountyMult, hop.x, hop.y);
              this.beams.push({ id: this.nextFxId++, x1: e.x, y1: e.y, x2: hop.x, y2: hop.y, color: 'blue', width: 4.5, ttl: 0.16, maxTtl: 0.16 });
              arcs += 1;
            }
          }
        }
        return;
      }

      if (profile.breath === 'acid') {
        // #3 Alien Bio-Plasma Tendril Lash + Homing Hunter-Spore Volley + Bio-Leech Siphon (1.15s!)
        const range = 340;
        const halfCone = 0.56;
        const dps = 92 * dt * this.weaponDamageMult * profile.weaponDmgMult;
        let hitAny = false;
        for (const e of [...this.enemies]) {
          const ex = e.x - serpent.headX; const ey = e.y - serpent.headY;
          if (Math.hypot(ex, ey) <= range + e.radius && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(ey, ex))) <= halfCone) {
            e.vulnerableTimer = Math.max(e.vulnerableTimer ?? 0, 3.2);
            e.burnTimer = Math.max(e.burnTimer, 2.0);
            e.burnDps = Math.max(e.burnDps, 16);
            this.damageEnemy(e.id, dps, bountyMult, e.x, e.y);
            hitAny = true;
          }
        }
        for (const b of this.buildings) {
          if (b.destroyed) continue;
          const bx = b.x - serpent.headX; const by = b.y - serpent.headY;
          if (Math.hypot(bx, by) <= range + Math.max(b.w, b.h) * 0.5 && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(by, bx))) <= halfCone) {
            this.damageBuilding(b.id, dps * 1.15, bountyMult);
          }
        }
        // Bio-leech siphon heal + second wave of hunter-spores mid-channel!
        if (this.headBreathTickTimer <= 0) {
          this.headBreathTickTimer = 0.28;
          if (hitAny) {
            serpent.healLowest(5, 1, true);
            this.pushVfx('heal', serpent.headX, serpent.headY, 26, '#4ade80', 0.30);
          }
        }
        if (!this.headBreathSporeFired && serpent.headBreathActive <= 0.60) {
          this.headBreathSporeFired = true;
          this.spawnAlienHunterSpores(mx, my, serpent.headAngle, 22 * this.weaponDamageMult);
        }
        return;
      }

      // #1 Industrial Heavy Molten Lava Breath (0.95s)
      const range = 290;
      const halfCone = 0.52;
      const dps = 105 * dt * this.weaponDamageMult;
      const siege = profile.structureAndBossArmorBonus;
      for (const e of [...this.enemies]) {
        const ex = e.x - serpent.headX; const ey = e.y - serpent.headY;
        if (Math.hypot(ex, ey) <= range + e.radius && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(ey, ex))) <= halfCone) {
          e.burnTimer = Math.max(e.burnTimer, 1.8); e.burnDps = Math.max(e.burnDps, 14);
          this.damageEnemy(e.id, dps * (e.kind === 'boss' ? siege : 1), bountyMult, e.x, e.y);
        }
      }
      for (const b of this.buildings) {
        if (b.destroyed) continue;
        const bx = b.x - serpent.headX; const by = b.y - serpent.headY;
        if (Math.hypot(bx, by) <= range + Math.max(b.w, b.h) * 0.5 && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(by, bx))) <= halfCone) {
          this.damageBuilding(b.id, dps * 1.2 * siege, bountyMult);
        }
      }
      return;
    }
    if (serpent.headBreathCharge > 0) {
      serpent.headBreathCharge = Math.max(0, serpent.headBreathCharge - dt);
      if (serpent.headBreathCharge === 0) {
        this.headBreathTickTimer = 0.08;
        this.headBreathSporeFired = false;
        const mx = serpent.headX + Math.cos(serpent.headAngle) * (serpent.headRadius * 1.15);
        const my = serpent.headY + Math.sin(serpent.headAngle) * (serpent.headRadius * 1.15);
        if (profile.breath === 'emp') {
          serpent.headBreathActive = 1.35;
          serpent.headBreathCooldown = 2.1;
        } else if (profile.breath === 'acid') {
          serpent.headBreathActive = 1.15;
          serpent.headBreathCooldown = 2.0;
          this.spawnAlienHunterSpores(mx, my, serpent.headAngle, 22 * this.weaponDamageMult);
        } else {
          serpent.headBreathActive = 0.95;
          serpent.headBreathCooldown = 1.9;
        }
        this.events.emit('head:breath', { x: serpent.headX, y: serpent.headY, angle: serpent.headAngle });
      }
      return;
    }
    if (serpent.headBreathCooldown <= 0) {
      const scanRange = profile.breath === 'emp' ? 470 : 320;
      const hasFrontal = this.enemies.some((e) => Math.hypot(e.x - serpent.headX, e.y - serpent.headY) < scanRange && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(e.y - serpent.headY, e.x - serpent.headX))) < 0.82)
        || this.buildings.some((b) => !b.destroyed && Math.hypot(b.x - serpent.headX, b.y - serpent.headY) < Math.min(310, scanRange) && Math.abs(this.angleDiff(serpent.headAngle, Math.atan2(b.y - serpent.headY, b.x - serpent.headX))) < 0.82);
      if (hasFrontal) serpent.headBreathCharge = 0.24;
    }
  }

  private spawnAlienHunterSpores(mx: number, my: number, headAngle: number, damage: number): void {
    const targets = [...this.enemies]
      .sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my))
      .slice(0, 2);
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? -1 : 1;
      const tgt = targets[i] ?? targets[0];
      const aim = tgt ? Math.atan2(tgt.y - my, tgt.x - mx) : headAngle + side * 0.28;
      const ang = aim + side * 0.16;
      const speed = 440;
      this.projectiles.push({
        id: this.nextGameplayId++, fromPlayer: true, color: 'green', kind: 'shell',
        x: mx, y: my, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        radius: 8, damage, splashRadius: 68, pierceLeft: 0, burnDps: 18,
        structureMult: 1, hitEnemyIds: [], ttl: 0.95, maxTtl: 0.95,
      });
    }
  }

  private shrapnel(p: Projectile, bountyMult: number): void {
    if (p.kind !== 'shell') return;
    if (this.activeSerpent === 'industrial') {
      const radius = p.splashRadius * 0.55;
      const angle = Math.atan2(p.vy, p.vx);
      for (const side of [-1, 1]) {
        const x = p.x - Math.sin(angle) * side * 20, y = p.y + Math.cos(angle) * side * 20;
        this.applySplash(x, y, radius, p.damage * SERPENTS.industrial.red.shrapnelRatio, bountyMult, { structureMult: p.structureMult });
        this.pushVfx('explosion', x, y, radius, '#ffbf55', 0.24);
      }
    } else if (this.activeSerpent === 'cyber') {
      // Cyber Red Ion Micro-Missiles apply 1.2s EMP slow to splashed enemies!
      const slow = SERPENTS.cyber.red.slowSeconds;
      for (const e of this.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) <= p.splashRadius + e.radius) {
          e.slowTimer = Math.max(e.slowTimer, slow);
        }
      }
    } else if (this.activeSerpent === 'alien') {
      // Alien Red Bio-Mortar Spore Nest applies 2.2s corrosive vulnerability!
      const vuln = SERPENTS.alien.red.vulnerableSeconds;
      for (const e of this.enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y) <= p.splashRadius + e.radius) {
          e.vulnerableTimer = Math.max(e.vulnerableTimer ?? 0, vuln);
        }
      }
    }
  }

  private arc(p: Projectile, source: Enemy, bountyMult: number): void {
    if (!p.arcDamage) return;
    const target = this.enemyGrid.nearest(source.x, source.y, SERPENTS.cyber.yellow.arcRange, source);
    if (target) {
      this.beams.push({ id: this.nextFxId++, x1: source.x, y1: source.y, x2: target.x, y2: target.y,
        color: 'blue', width: 4, ttl: 0.18, maxTtl: 0.18 });
      this.damageEnemy(target.id, p.arcDamage, bountyMult, target.x, target.y);
      p.arcDamage = undefined;
    }
  }

  private updateProjectiles(dt: number, serpent: SerpentSystem, bountyMult: number): void {
    let indexedRevision = -1;
    let domes: ReturnType<SerpentSystem['getActiveShieldDomes']> = [];
    // Boss death can filter hostile fire mid-loop. Keep the original order until compaction.
    const shots = this.projectiles;
    const sbMult = getDifficultyConfig(this.district, this.difficultyTier).shieldBreakMult;
    for (let i = shots.length - 1; i >= 0 && serpent.headCoreHp > 0; i -= 1) {
      const p = shots[i];
      if (shots !== this.projectiles && !p.fromPlayer) continue;
      p.ttl -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.ttl <= 0) continue;

      if (p.fromPlayer) {
        let hit = false;
        const alreadyHit = p.hitEnemyIds ?? (p.hitEnemyIds = []);
        for (const e of this.enemyGrid.collisions(p.x, p.y, p.radius)) {
          if (e.hp <= 0 || alreadyHit.includes(e.id)) continue;
          if (Math.hypot(e.x - p.x, e.y - p.y) <= e.radius + p.radius) {
            alreadyHit.push(e.id);
            if (p.kind === 'flame') {
              const burn = p.burnDps ?? Math.max(24, Math.round(p.damage * 0.88));
              if (this.activeSerpent === 'industrial') e.thermiteBurst = Math.max(e.thermiteBurst ?? 0, burn);
              e.burnTimer = Math.max(e.burnTimer, 2.2);
              e.burnDps = Math.max(e.burnDps, burn);
            }
            const boss = e.kind === 'boss';
            this.damageEnemy(e.id, p.damage * (boss ? p.structureMult ?? 1 : 1), bountyMult, p.x, p.y);
            if (boss) this.shrapnel(p, bountyMult);
            if (p.arcDamage) this.arc(p, e, bountyMult);
            if (p.splashRadius > 0) this.applySplash(p.x, p.y, p.splashRadius, p.damage * 0.5, bountyMult, { skipEnemyId: e.id, structureMult: p.structureMult });
            hit = true;
            if (p.pierceLeft > 0) { p.pierceLeft -= 1; hit = false; } else break;
          }
        }
        if (!hit) {
          for (const b of this.buildingGrid.collisions(p.x, p.y, p.radius)) {
            if (!b.destroyed && Math.abs(p.x - b.x) <= b.w * 0.5 + p.radius && Math.abs(p.y - b.y) <= b.h * 0.5 + p.radius) {
              this.damageBuilding(b.id, p.damage * (p.structureMult ?? 1), bountyMult);
              this.shrapnel(p, bountyMult);
              if (p.splashRadius > 0) this.applySplash(p.x, p.y, p.splashRadius, p.damage * 0.45, bountyMult, { skipBuildingId: b.id, structureMult: p.structureMult });
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          if (p.splashRadius > 0) this.pushVfx('explosion', p.x, p.y, p.splashRadius * 0.65, '#ff882b', 0.34);
          else this.pushVfx('explosion', p.x, p.y, 18, '#ffd84c', 0.18);
          p.ttl = 0;
        }
      } else {
        let hit = false;
        let blockedByShield = false;
        let impactX = p.x;
        let impactY = p.y;
        if (indexedRevision !== serpent.chainRevision) {
          this.segmentGrid.rebuild(serpent.segments);
          domes = serpent.getActiveShieldDomes();
          indexedRevision = serpent.chainRevision;
        }
        const SHIELD_PAD = 9;
        // Account for projectile's rendered forward nose tip (~9px ahead of center) so not even a single pixel enters the shield!
        const pSpd = Math.hypot(p.vx, p.vy);
        const noseLead = p.kind === 'enemy_missile' ? 12 : 9;
        const dome = firstDomeHit(domes, p, dt, noseLead, pSpd);
        if (dome) {
          const angle = Math.atan2(p.y - dome.y, p.x - dome.x);
          this.pushVfx('shield', dome.x + Math.cos(angle) * dome.radius, dome.y + Math.sin(angle) * dome.radius,
            22, '#38e8ff', 0.22, undefined, 'shield_hit');
          serpent.damageDome(dome, p.damage * (p.shieldBreak ?? 1), angle);
          p.ttl = 0;
          continue;
        }
        const tipX = pSpd > 0 ? p.x + (p.vx / pSpd) * noseLead : p.x;
        const tipY = pSpd > 0 ? p.y + (p.vy / pSpd) * noseLead : p.y;
        for (const seg of this.segmentGrid.collisions(p.x, p.y, p.radius + SHIELD_PAD + noseLead)) {
          const hasShield = seg.shieldTimer > 0 && seg.shieldHp > 0;
          const hitRadius = seg.radius + (hasShield ? SHIELD_PAD : 0) + p.radius;
          const distCenter = Math.hypot(seg.x - p.x, seg.y - p.y);
          const distTip = hasShield ? Math.hypot(seg.x - tipX, seg.y - tipY) : distCenter;
          if (distCenter <= hitRadius || distTip <= hitRadius) {
            if (hasShield) {
              const ang = Math.atan2(tipY - seg.y, tipX - seg.x);
              seg.shieldHitTimer = 0.28;
              seg.shieldHitAngle = ang;
              impactX = seg.x + Math.cos(ang) * (seg.radius + SHIELD_PAD);
              impactY = seg.y + Math.sin(ang) * (seg.radius + SHIELD_PAD);
              blockedByShield = true;
            }
            serpent.damageSegment(seg.id, p.damage, sbMult, 0, Boolean(p.suppressesHeal));
            hit = true;
            break;
          }
        }
        if (!hit) {
          const headHasShield = serpent.headShieldTimer > 0 && serpent.headShieldHp > 0;
          const headHitR = serpent.headRadius + (headHasShield ? 12 : 0) + p.radius;
          const headDistCenter = Math.hypot(serpent.headX - p.x, serpent.headY - p.y);
          const headDistTip = headHasShield ? Math.hypot(serpent.headX - tipX, serpent.headY - tipY) : headDistCenter;
          if (headDistCenter <= headHitR || headDistTip <= headHitR) {
            if (headHasShield) {
              const ang = Math.atan2(tipY - serpent.headY, tipX - serpent.headX);
              serpent.headShieldHitTimer = 0.28;
              serpent.headShieldHitAngle = ang;
              impactX = serpent.headX + Math.cos(ang) * (serpent.headRadius + 12);
              impactY = serpent.headY + Math.sin(ang) * (serpent.headRadius + 12);
              blockedByShield = true;
            }
            this.callbacks.onHeadDamage?.(p.damage, sbMult, 0, Boolean(p.suppressesHeal));
            hit = true;
          }
        }
        if (hit) {
          if (blockedByShield) {
            // Deflected cleanly at outer shield wall with cyan energy ripple (NEVER red hull fire!)
            this.pushVfx('shield', impactX, impactY, 22, '#38e8ff', 0.22, undefined, 'shield_hit');
          } else {
            this.pushVfx('explosion', p.x, p.y, 24, '#ef4935', 0.24);
          }
          p.ttl = 0;
        }
      }
    }
    let live = 0;
    for (const p of this.projectiles) {
      if (p.ttl > 0) this.projectiles[live++] = p;
    }
    this.projectiles.length = live;
  }

  private updateGrenades(dt: number, bountyMult: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i -= 1) {
      const g = this.grenades[i];
      if (!g) break;
      g.elapsed += dt;
      const t = Math.min(1, g.elapsed / Math.max(0.05, g.duration));
      g.x = g.startX + (g.targetX - g.startX) * t;
      g.y = g.startY + (g.targetY - g.startY) * t - Math.sin(t * Math.PI) * 64;
      if (t >= 1) {
        this.applySplash(g.targetX, g.targetY, g.radius, g.damage, bountyMult, { structureMult: SERPENTS[this.activeSerpent].structureAndBossArmorBonus });
        this.pushVfx('explosion', g.targetX, g.targetY, g.radius * 0.85, '#ff882b', 0.55);
        this.pushVfx('shockwave', g.targetX, g.targetY, g.radius, '#ffd84c', 0.45);
        this.pushVfx('floating_text', g.targetX, g.targetY - 24, 20, '#ff8a80', 0.95, '核心爆破!');
        this.grenades.splice(i, 1);
      }
    }
  }

  private updateDangerZones(dt: number, serpent: SerpentSystem): void {
    for (let i = this.dangerZones.length - 1; i >= 0; i -= 1) {
      const z = this.dangerZones[i];
      if (!z || serpent.headCoreHp <= 0) break;
      if (z.sourceEnemyId !== undefined) {
        const src = this.enemies.find((e) => e.id === z.sourceEnemyId);
        if (!src) { this.dangerZones.splice(i, 1); continue; }
        // Anchor mega laser directly to the Boss's real painted weapon emitter (smooth turn — NEVER instant snap!)
        if (z.kind === 'laser_sweep') {
          const srcRig = bossRig(src.bossArchetype);
          if (srcRig === 'helicarrier') {
            const diff = ((z.angle - src.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
            src.angle += Math.max(-0.85 * dt, Math.min(0.85 * dt, diff));
            z.x = src.x + Math.cos(src.angle) * 132;
            z.y = src.y + Math.sin(src.angle) * 132;
          } else if (srcRig === 'kaiju_mech') {
            z.x = src.x + Math.cos(src.angle) * 14;
            z.y = src.y + Math.sin(src.angle) * 14;
          } else {
            z.x = src.x;
            z.y = src.y;
          }
        } else {
          z.x = src.x;
          z.y = src.y;
        }
      }
      if (!z.fired) {
        z.charge += dt;
        if (z.charge >= z.maxCharge) {
          z.fired = true;
          if (z.kind === 'airstrike' || z.kind === 'mech_slam') {
            this.pushVfx('explosion', z.x, z.y, z.radius * 0.92, z.kind === 'mech_slam' ? '#ff9f1c' : '#ef4935', 0.52);
            if (z.kind === 'mech_slam') this.pushVfx('shockwave', z.x, z.y, z.radius * 1.15, '#ffd84c', 0.42);
            // Boss heavy telegraphed attacks deal 2.0x*sbMult shield break, 20% shield pierce & specialist Heal Suppression!
            const sbMult = getDifficultyConfig(this.district, this.difficultyTier).shieldBreakMult;
            for (const seg of [...serpent.segments]) {
              if (Math.hypot(seg.x - z.x, seg.y - z.y) <= z.radius + seg.radius) {
                serpent.damageSegment(seg.id, z.damage, 2.0 * sbMult, 0.20, true);
              }
            }
            if (Math.hypot(serpent.headX - z.x, serpent.headY - z.y) <= z.radius + serpent.headRadius) {
              this.callbacks.onHeadDamage?.(z.damage, 2.0 * sbMult, 0.20, true);
            }
          }
        }
      } else {
        if (z.kind === 'laser_sweep') {
          z.angle += (z.sweepSpeed ?? 0.72) * dt;
          const x2 = z.x + Math.cos(z.angle) * z.length;
          const y2 = z.y + Math.sin(z.angle) * z.length;
          const dx = x2 - z.x;
          const dy = y2 - z.y;
          const lenSq = Math.max(1, dx * dx + dy * dy);
          const tickDmg = z.damage * dt * 2.2;
          const sbMult = getDifficultyConfig(this.district, this.difficultyTier).shieldBreakMult;
          for (const seg of [...serpent.segments]) {
            const t = Math.max(0, Math.min(1, ((seg.x - z.x) * dx + (seg.y - z.y) * dy) / lenSq));
            if (Math.hypot(seg.x - (z.x + dx * t), seg.y - (z.y + dy * t)) <= z.radius + seg.radius) {
              serpent.damageSegment(seg.id, tickDmg, 1.0 * sbMult, 0, true);
            }
          }
          const ht = Math.max(0, Math.min(1, ((serpent.headX - z.x) * dx + (serpent.headY - z.y) * dy) / lenSq));
          if (Math.hypot(serpent.headX - (z.x + dx * ht), serpent.headY - (z.y + dy * ht)) <= z.radius + serpent.headRadius) {
            this.callbacks.onHeadDamage?.(tickDmg, 1.0 * sbMult, 0, true);
          }
        }
        z.activeTimer -= dt;
        if (z.activeTimer <= 0) this.dangerZones.splice(i, 1);
      }
    }
  }

  private applySplash(
    x: number,
    y: number,
    radius: number,
    damage: number,
    bountyMult: number,
    options: { skipEnemyId?: number; skipBuildingId?: number; capBossChain?: boolean; structureMult?: number } = {},
  ): void {
    const { skipEnemyId, skipBuildingId, capBossChain, structureMult = 1 } = options;
    // Boom trucks can chain recursively during AI movement, outside the projectile grid's lifetime.
    const enemies = capBossChain ? [...this.enemies] : this.enemyGrid.collisions(x, y, radius, this.splashEnemies);
    for (const e of enemies) {
      if (e.hp <= 0 || e.id === skipEnemyId) continue;
      if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
        const finalDmg = capBossChain && e.kind === 'boss' ? Math.min(damage, Math.round(e.maxHp * 0.015)) : damage;
        this.damageEnemy(e.id, finalDmg * (e.kind === 'boss' ? structureMult : 1), bountyMult, x, y);
      }
    }
    const buildings = capBossChain ? this.buildings : this.buildingGrid.collisions(x, y, radius, this.splashBuildings);
    for (const b of buildings) {
      if (b.id === skipBuildingId) continue;
      if (!b.destroyed && Math.hypot(b.x - x, b.y - y) <= radius + Math.max(b.w, b.h) * 0.45) {
        this.damageBuilding(b.id, damage * structureMult, bountyMult);
      }
    }
  }

  private applyLineDamage(x1: number, y1: number, x2: number, y2: number, damage: number, maxPierce: number, bountyMult: number,
    armorBonus = 1, shieldBonus = 1, emp = false): void {
    let hits = 0;
    const dx = x2 - x1; const dy = y2 - y1; const lenSq = Math.max(1, dx * dx + dy * dy);
    for (const e of [...this.enemies]) {
      if (hits >= maxPierce) break;
      const t = Math.max(0, Math.min(1, ((e.x - x1) * dx + (e.y - y1) * dy) / lenSq));
      if (Math.hypot(e.x - (x1 + dx * t), e.y - (y1 + dy * t)) <= e.radius + 14) {
        const mult = (e.kind === 'boss' ? armorBonus : 1) * (e.shieldAura ? shieldBonus : 1);
        if (emp) e.slowTimer = Math.max(e.slowTimer, 1.5);
        this.damageEnemy(e.id, damage * mult, bountyMult, x1 + dx * t, y1 + dy * t);
        hits += 1;
      }
    }
    for (const b of this.buildings) {
      if (hits >= maxPierce || b.destroyed) continue;
      const t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.y - y1) * dy) / lenSq));
      if (Math.hypot(b.x - (x1 + dx * t), b.y - (y1 + dy * t)) <= Math.max(b.w, b.h) * 0.5) {
        this.damageBuilding(b.id, damage * armorBonus, bountyMult);
        hits += 1;
      }
    }
  }

  private findOffenseTarget(seg: SerpentSegment, range: number): { x: number; y: number } | null {
    if (this.focusTargetId !== null) {
      const focused = this.enemies.find((e) => e.id === this.focusTargetId);
      if (focused && Math.hypot(focused.x - seg.x, focused.y - seg.y) <= range * 1.15) {
        if (focused.kind === 'boss' && focused.bossParts && this.focusPartKey) {
          const part = focused.bossParts.find((p) => p.key === this.focusPartKey && !p.destroyed);
          if (part) return getBossPartWorldPosition(focused, part);
        }
        return { x: focused.x, y: focused.y };
      }
    }
    return this.enemyGrid.nearest(seg.x, seg.y, range) ?? this.buildingGrid.nearest(seg.x, seg.y, range);
  }

  private pickSerpentTarget(serpent: SerpentSystem, ex: number, ey: number): { x: number; y: number } {
    let bx = serpent.headX; let by = serpent.headY; let bd = Math.hypot(bx - ex, by - ey);
    for (const s of serpent.segments) {
      const d = Math.hypot(s.x - ex, s.y - ey);
      if (d < bd) { bd = d; bx = s.x; by = s.y; }
    }
    return { x: bx, y: by };
  }

  private angleDiff(a: number, b: number): number {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
}
