import type { GameEngine } from '../../../core/GameEngine';
import { spawnVFormationAirWing } from '../../../core/systems/BossEncounterController';
import type { BossArchetype, EnemyKind } from '../../../core/types';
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
  const boss = engine.combat.spawnBoss(district, s.headX, s.headY, archetype, true);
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
  engine.combat.bossSpawned = false;
  if (!keepBuildings) {
    engine.combat.buildings = [];
    engine.combat.carriers = [];
  } else if (engine.combat.buildings.length === 0) {
    engine.combat.reset(engine.district, undefined, seed);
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

export function applyScenarioToEngine(engine: GameEngine, scenario: LabScenario, hooks: ScenarioApplyHooks): void {
  engine.unlockedThemes = ['industrial', 'cyber', 'alien'];
  engine.themeId = scenario.theme;
  engine.trialThemeId = null;
  engine.devRules = { ...scenario.rules };
  engine.startRun(scenario.seed);
  engine.district = scenario.district;

  engine.combat.reset(
    scenario.district,
    {
      awardScore: (amount) => engine.awardPoints(amount),
      onBossDefeated: () => {
        engine.events.emit('district:cleared', { district: engine.district, score: engine.score });
        if (scenario.rules.autoAdvance) {
          engine.district += 1;
        } else {
          engine.combat.bossSpawned = false;
        }
      },
      onHeadDamage: (amount) => {
        if (!scenario.rules.playerInvincible) {
          engine.serpent.headCoreHp = Math.max(0, engine.serpent.headCoreHp - amount);
        }
      },
      onRitualBurst: (ritual) => {
        const isUpgrade = ritual.kind === 'upgrade';
        if (ritual.kind === 'insert') {
          engine.addTrauma(0.12, ritual.x - engine.serpent.headX, ritual.y - engine.serpent.headY);
        } else {
          engine.hitstopTimer = Math.max(engine.hitstopTimer, isUpgrade ? (ritual.resultTier === 3 ? 0.075 : 0.05) : 0.035);
          engine.addTrauma(isUpgrade ? 0.38 + ritual.resultTier * 0.1 : 0.3, ritual.x - engine.serpent.headX, ritual.y - engine.serpent.headY);
        }
      },
      isAutoSpawnDisabled: () => Boolean(import.meta.env.DEV && engine.devRules?.autoSpawn === false),
    },
    scenario.seed,
  );

  if (scenario.arena === 'empty') {
    engine.combat.buildings = [];
    engine.combat.carriers = [];
  }

  engine.serpent.reset(scenario.chain);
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
}
