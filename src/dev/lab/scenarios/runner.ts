import { getDifficultyConfig } from '../../../core/data/difficulty';
import { POI_SPECS } from '../../../core/data/strategicPois';
import type { GameEngine } from '../../../core/GameEngine';
import { spawnVFormationAirWing } from '../../../core/systems/BossEncounterController';
import type { BossArchetype, EnemyKind, StrategicPoi } from '../../../core/types';
import type { LabScenario } from './types';

export interface ScenarioApplyHooks {
  onBossSpawn: (district: number, hpMult: number, archetype?: BossArchetype) => void;
  onDummySpawn: () => void;
}

export function spawnBossInEngine(engine: GameEngine, district: number, hpMult = 1, archetype?: BossArchetype): void {
  engine.district = district;
  engine.combat.enemies = engine.combat.enemies.filter((e) => e.kind !== 'boss' && e.escortBossId === undefined);
  engine.combat.bossSpawned = false;
  const s = engine.serpent;
  const boss = engine.combat.spawnBoss(district, s.headX, s.headY, archetype, true, s);
  const targetX = Math.max(280, Math.min(2120, s.headX + 245));
  const targetY = Math.max(280, Math.min(2120, s.headY - 145));
  const shiftX = targetX - boss.x;
  const shiftY = targetY - boss.y;
  boss.x = targetX;
  boss.y = targetY;
  // Keep entire escort fleet / mech battalion formation intact around the repositioned Boss!
  for (const esc of engine.combat.enemies) {
    if (esc.escortBossId === boss.id) {
      esc.x = Math.max(120, Math.min(2280, esc.x + shiftX));
      esc.y = Math.max(120, Math.min(2280, esc.y + shiftY));
    }
  }
  if (hpMult !== 1) {
    boss.maxHp = Math.round(boss.maxHp * hpMult);
    boss.hp = boss.maxHp;
    boss.bossParts?.forEach((p) => { p.maxHp = Math.round(p.maxHp * hpMult); p.hp = p.maxHp; });
  }
}

export function spawnBossFormationInEngine(
  engine: GameEngine,
  district: number,
  archetypes: readonly BossArchetype[],
  hpMult = 1,
): void {
  engine.district = district;
  engine.combat.enemies = engine.combat.enemies.filter((e) => e.kind !== 'boss' && e.escortBossId === undefined);
  engine.combat.dyingBosses = [];
  engine.combat.bossSpawned = false;
  const s = engine.serpent;
  engine.combat.spawnBossFormation(district, s.headX, s.headY, s, archetypes, true, hpMult);
}

export function spawnEnemiesInEngine(engine: GameEngine, kind: Exclude<EnemyKind, 'boss'>, count = 1): void {
  const s = engine.serpent;
  if (kind === 'fighter_jet' && count >= 3) {
    const flankAng = s.headAngle - 0.65;
    const ox = Math.max(140, Math.min(2260, s.headX + Math.cos(flankAng) * 440));
    const oy = Math.max(140, Math.min(2260, s.headY + Math.sin(flankAng) * 440));
    const heading = Math.atan2(s.headY - oy, s.headX - ox);
    spawnVFormationAirWing(
      {
        enemies: engine.combat.enemies,
        allocGameplayId: () => engine.combat.allocId(),
        pushVfx: (k, x, y, r, c, d, t) => engine.combat.pushVfx(k, x, y, r, c, d, t),
        onAirWingLaunched: (n, src, x, y) => engine.events.emit('raid:air_wing', { count: n, source: src, x, y }),
      },
      engine.district,
      ox,
      oy,
      heading,
      Math.max(count, 8),
      'district',
    );
    return;
  }
  for (let i = 0; i < count; i += 1) {
    const a = (i / Math.max(1, count)) * Math.PI * 2 + 0.4;
    engine.combat.spawnEnemy(kind, s.headX + Math.cos(a) * 260, s.headY + Math.sin(a) * 240, s);
  }
}

export function spawnDummyInEngine(engine: GameEngine): number {
  const s = engine.serpent;
  const dummy = engine.combat.spawnEnemy('turret', s.headX + 210, s.headY - 60, s);
  dummy.hp = 100000;
  dummy.maxHp = 100000;
  dummy.fireCooldown = 9999;
  return dummy.id;
}

export function clearBattlefieldInEngine(engine: GameEngine, keepBuildings: boolean, seed: number): void {
  engine.combat.enemies = [];
  engine.combat.projectiles = [];
  engine.combat.dangerZones = [];
  engine.combat.orbitalStrikes = [];
  engine.combat.bossSpawned = false;
  if (!keepBuildings) {
    engine.combat.buildings = [];
    engine.combat.carriers = [];
  } else if (engine.combat.buildings.length === 0) {
    engine.combat.reset(engine.district, undefined, seed, engine.themeId);
  }
}

export function triggerAirstrikeInEngine(engine: GameEngine): void {
  const s = engine.serpent;
  engine.combat.dangerZones.push({
    id: Date.now() % 1000000,
    kind: 'airstrike',
    x: s.headX + Math.cos(s.headAngle) * 95,
    y: s.headY + Math.sin(s.headAngle) * 95,
    radius: 74, angle: 0, length: 0, charge: 0, maxCharge: 1.35, damage: 24, activeTimer: 0.25, fired: false,
  });
}

export function triggerOrbitalInEngine(engine: GameEngine, mode: 'single' | 'barrage', count = 3): void {
  if (engine.phase !== 'playing' || engine.serpentCollapseTimer > 0) return;
  if (mode === 'barrage') {
    engine.combat.triggerOrbitalBarrage(engine.serpent, count);
  } else {
    engine.combat.triggerOrbitalStrike(engine.serpent);
  }
}

export function spawnPoiInEngine(engine: GameEngine, kind: StrategicPoi): void {
  const s = engine.serpent;
  const x = s.headX + Math.cos(s.headAngle) * 280;
  const y = s.headY + Math.sin(s.headAngle) * 280;
  const target = engine.combat.buildings
    .filter((b) => !b.destroyed && !b.poi && b.kind !== 'reactor')
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (!target) return;
  const mult = getDifficultyConfig(engine.district, engine.difficultyTier).buildingHpMult;
  const hp = Math.round(POI_SPECS[kind].hp * mult);
  Object.assign(target, {
    poi: kind, poiActivated: false, poiRewarded: false, destroyed: false,
    collapseTimer: 0, hp, maxHp: hp,
  });
}

export function detonateNearestSiloInEngine(engine: GameEngine): boolean {
  const s = engine.serpent;
  const silo = engine.combat.buildings
    .filter((b) => !b.destroyed && !b.poi && b.kind === 'silo')
    .sort((a, b) => Math.hypot(a.x - s.headX, a.y - s.headY) - Math.hypot(b.x - s.headX, b.y - s.headY))[0];
  if (!silo) return false;
  // Spawn 3 showcase enemy targets around the silo if empty so environmental detonation is immediately visible!
  const nearby = engine.combat.enemies.some((e) => Math.hypot(e.x - silo.x, e.y - silo.y) <= 165);
  if (!nearby) {
    for (let i = 0; i < 3; i += 1) {
      const a = i * ((Math.PI * 2) / 3);
      engine.combat.spawnEnemy('humvee', silo.x + Math.cos(a) * 95, silo.y + Math.sin(a) * 95, s);
    }
  }
  engine.combat.damageBuilding(silo.id, silo.hp + 999, 1);
  return true;
}

export function applyScenarioToEngine(engine: GameEngine, scenario: LabScenario, hooks: ScenarioApplyHooks): void {
  engine.unlockedThemes = ['industrial', 'cyber', 'alien'];
  engine.unlockedSerpents = ['industrial', 'cyber', 'alien'];
  engine.armory.bestDistrict = Math.max(engine.armory.bestDistrict, 48);
  engine.themeId = scenario.theme;
  engine.activeSerpent = scenario.serpent ?? scenario.theme;
  engine.trialThemeId = null;
  engine.setDifficultyTier(scenario.difficulty ?? 'easy');

  const lv = Math.max(0, Math.min(8, scenario.upgradeLv ?? 0));
  engine.upgrades = { armor: lv, overclock: lv, supply: lv, bounty: lv };
  engine.tech = {
    starter: lv >= 2,
    forge: lv >= 3,
    repair: lv >= 6,
    hunter: lv >= 6,
  };
  engine.controlMode = scenario.controlMode ?? 'auto_cruise';
  engine.tutorialStep = 3;
  engine.tutorialCompleted = true;
  engine.devRules = { ...scenario.rules };

  // Use genuine GameEngine.startRun() so Guts, OSP, Physical Blue Shield Domes, Orbital Strikes,
  // Silo chain-explosions, Boss advance, and loot all behave 100% identically to real combat!
  engine.startRun(scenario.seed);
  if (scenario.district !== engine.district) {
    engine.district = scenario.district;
    const cfg = getDifficultyConfig(scenario.district, engine.difficultyTier);
    engine.combat.reset(scenario.district, undefined, scenario.seed, scenario.theme);
    engine.destructionTarget = cfg.targetDestruction;
    engine.destruction = 0;
  }

  if (scenario.arena === 'empty') {
    engine.combat.buildings = [];
    engine.combat.carriers = [];
  }

  if (scenario.chain.length > 0) {
    engine.serpent.reset(scenario.chain);
    engine.serpent.headCoreHp = engine.serpent.headCoreMaxHp;
  }
  engine.serpent.devInvincible = scenario.rules.playerInvincible;
  engine.airdrops = [];

  const s = engine.serpent;
  if (scenario.airdrops) {
    for (const a of scenario.airdrops) {
      const drop = engine.spawnBattlefieldAirdrop(s.headX + a.dx, s.headY + a.dy, a.color);
      if (a.tier === 2) { drop.tier = 2; drop.golden = true; }
    }
  }
  if (scenario.spawnBoss) {
    hooks.onBossSpawn(scenario.district, scenario.bossHpMult ?? 1);
  }
  if (scenario.extraEnemies) {
    for (const ex of scenario.extraEnemies) {
      const e = engine.combat.spawnEnemy(ex.kind, s.headX + ex.dx, s.headY + ex.dy, s);
      if (ex.hp) { e.hp = ex.hp; e.maxHp = ex.hp; }
    }
  }
  if (scenario.spawnDummy) {
    hooks.onDummySpawn();
  }
  if (scenario.triggerOrbital) {
    triggerOrbitalInEngine(engine, scenario.triggerOrbital, 3);
  }
}
