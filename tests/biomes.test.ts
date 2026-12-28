import { existsSync } from 'node:fs';
import { getDifficultyConfig } from '../src/core/data/difficulty';
import { describe, expect, it } from 'vitest';

import { GameEngine } from '../src/core/GameEngine';

import { migrateGameSave } from '../src/core/save';

import {
  BIO_ENERGY_BONUS,
  CYBER_BOOST_MULTIPLIER,
  THERMAL_DAMAGE,
  getBiomeLayout,
  isOnBoostLane,
} from '../src/core/data/biomes';

import {
  BIOME_FACTIONS,
  bossRig,
} from '../src/core/data/factions';

import {
  BOSS_BLUEPRINTS,
  ENEMY_SPECS,
} from '../src/core/data/enemies';
import { ProceduralSpiderIk, solve2BoneIK } from '../src/render/ProceduralSpiderIk';
import { EnemyMotionHelper } from '../src/render/EnemyMotionHelper';

import type { ThemeId } from '../src/core/types';

const THEMES: ThemeId[] = [
  'industrial',
  'cyber',
  'alien',
];

function createEngine(theme: ThemeId): GameEngine {
  const engine = new GameEngine();

  engine.unlockedThemes = [...THEMES];
  engine.setActiveTheme(theme);

  engine.startRun(71);

  return engine;
}

describe('V3.0 biome topology', () => {
  for (const theme of THEMES) {
    it(`${theme} generates 72 deterministic safe lots`, () => {
      const layout = getBiomeLayout(theme);

      expect(layout.lots).toHaveLength(72);

      expect(
        getBiomeLayout(theme),
      ).toBe(layout);

      for (const point of layout.lots) {
        expect(
          layout.isOnRoad(point.x, point.y, 88),
        ).toBe(false);

        expect(
          layout.isOnWater(point.x, point.y, 88),
        ).toBe(false);

        expect(point.x).toBeGreaterThan(80);
        expect(point.x).toBeLessThan(2320);

        expect(point.y).toBeGreaterThan(80);
        expect(point.y).toBeLessThan(2320);
      }
    });

    it(`${theme} routes ambient carriers on its own lanes`, () => {
      const engine = createEngine(theme);
      const combat = engine.combat;

      expect(combat.layout.id).toBe(theme);
      expect(combat.carriers).toHaveLength(24);

      for (let frame = 0; frame < 420; frame++) {
        combat.updateCarriers(1 / 60);

        if (frame % 15 !== 0) continue;

        for (const carrier of combat.carriers) {
          expect(
            combat.layout.isOnRoad(
              carrier.x,
              carrier.y,
            ),
          ).toBe(true);

          expect(
            ['heavy', 'light'].includes(carrier.kind),
          ).toBe(true);
        }
      }
    });
  }

  it('provides three distinct route networks', () => {
    const industrial = getBiomeLayout('industrial');
    const cyber = getBiomeLayout('cyber');
    const alien = getBiomeLayout('alien');

    expect(industrial.channels).toHaveLength(2);
    expect(industrial.roads).toHaveLength(6);

    expect(cyber.channels).toHaveLength(0);
    expect(cyber.rings).toHaveLength(2);

    expect(alien.channels).toHaveLength(2);
    expect(alien.rings).toHaveLength(3);

    expect(industrial.lots).not.toEqual(cyber.lots);
    expect(cyber.lots).not.toEqual(alien.lots);
  });
});

describe('V3.0 save migration', () => {
  for (const version of [1, 2]) {
    it(`migrates legacy schema ${version} theme ownership`, () => {
      const save = migrateGameSave({
        schemaVersion: version,

        activeTheme: 'tokusatsu',

        unlockedThemes: [
          'industrial',
          'tokusatsu',
          'alien',
        ],

        themeAdProgress: {
          industrial: 0,
          cyber: 1,
          tokusatsu: 2,
          alien: 1,
        },
      });

      expect(save.activeTheme).toBe('alien');

      expect(save.unlockedThemes).toEqual([
        'industrial',
        'alien',
      ]);

      expect(save.themeAdProgress.alien).toBe(4);
      expect(save.themeAdProgress.cyber).toBe(1);

      expect(
        migrateGameSave(save),
      ).toEqual(save);
    });

    it(`unlocks alien from completed legacy ads in V${version}`, () => {
      const save = migrateGameSave({
        schemaVersion: version,

        activeTheme: 'tokusatsu',

        unlockedThemes: ['industrial'],

        themeAdProgress: {
          tokusatsu: 3,
        },
      });

      expect(save.unlockedThemes).toContain('alien');
      expect(save.activeTheme).toBe('alien');
      expect(save.themeAdProgress.alien).toBe(5);
    });
  }
});

describe('V3.0 biome mechanics', () => {
  it('applies an industrial thermal blast at 190 px', () => {
    const engine = createEngine('industrial');

    const combat = engine.combat;

    const reactor = combat.buildings.find(
      building => building.kind === 'reactor',
    )!;

    expect(reactor).toBeDefined();

    const inside = combat.spawnEnemy(
      'tank',
      reactor.x + 190,
      reactor.y,
      engine.serpent,
    );

    const outside = combat.spawnEnemy(
      'tank',
      reactor.x + 191,
      reactor.y,
      engine.serpent,
    );

    inside.hp = 500;
    outside.hp = 500;

    combat.damageBuilding(
      reactor.id,
      reactor.hp,
    );

    expect(inside.hp).toBe(500 - THERMAL_DAMAGE);
    expect(outside.hp).toBe(500);

    combat.damageBuilding(reactor.id, 9999);

    expect(inside.hp).toBe(500 - THERMAL_DAMAGE);
  });

  it('restricts magnetic acceleration to cyber expressways', () => {
    expect(
      isOnBoostLane('cyber', 1200, 660),
    ).toBe(true);

    expect(
      isOnBoostLane('cyber', 660, 1200),
    ).toBe(true);

    expect(
      isOnBoostLane('cyber', 880, 880),
    ).toBe(false);

    expect(
      isOnBoostLane('industrial', 1200, 660),
    ).toBe(false);

    expect(
      isOnBoostLane('alien', 1200, 660),
    ).toBe(false);
  });

  it('accelerates cyber cruise by exactly 18 percent', () => {
    const engine = createEngine('cyber');
    const serpent = engine.serpent;

    serpent.headX = 1200;
    serpent.headY = 660;

    serpent.update(
      1 / 60,
      undefined,
      'cyber',
    );

    const speed = Math.hypot(
      serpent.headX - 1200,
      serpent.headY - 660,
    ) * 60;

    expect(speed).toBeCloseTo(
      178 * CYBER_BOOST_MULTIPLIER,
      5,
    );
  });

  it('awards alien reactor energy once without adding personal shields', () => {
    const engine = createEngine('alien');

    const reactor = engine.combat.buildings.find(
      building => building.kind === 'reactor',
    )!;

    expect(reactor).toBeDefined();

    for (const segment of engine.serpent.segments) {
      segment.shieldHp = 5;
      segment.shieldTimer = 1;
    }

    engine.combat.damageBuilding(
      reactor.id,
      reactor.hp,
    );

    engine.combat.damageBuilding(
      reactor.id,
      9999,
    );

    for (const segment of engine.serpent.segments) {
      expect(segment.shieldHp).toBe(5);
      expect(segment.shieldTimer).toBe(1);
    }

    expect(engine.score).toBe(
      reactor.bounty + BIO_ENERGY_BONUS,
    );
  });
});

describe('V3.0 faction registry', () => {
  for (const theme of THEMES) {
    it(`${theme} supplies every enemy and building category`, () => {
      const faction = BIOME_FACTIONS[theme];

      expect(faction.districts).toHaveLength(3);

      expect(
        Object.keys(faction.enemies).sort(),
      ).toEqual(
        Object.keys(ENEMY_SPECS).sort(),
      );

      expect(
        Object.keys(faction.enemySprites),
      ).toHaveLength(12);

      expect(
        Object.keys(faction.buildings),
      ).toHaveLength(8);

      expect(
        Object.keys(faction.buildingSprites),
      ).toHaveLength(8);

      for (const archetype of faction.bosses) {
        const rig = bossRig(archetype);

        expect(
          BOSS_BLUEPRINTS[rig],
        ).toBeDefined();
      }
    });

    it(`${theme} spawns its own Boss pool`, () => {
      const engine = createEngine(theme);

      const faction = BIOME_FACTIONS[theme];

      for (let district = 1; district <= 6; district++) {
        engine.combat.reset(
          district,
          undefined,
          71,
          theme,
        );

        const boss = engine.combat.spawnBoss(
          district,
          1200,
          1200,
          undefined,
          true,
        );

        const expected = faction.bosses[
          (district - 1) % faction.bosses.length
        ];

        expect(boss.bossArchetype).toBe(expected);
        expect(boss.bossParts).toHaveLength(4);
        expect(boss.hp).toBeGreaterThan(0);
      }
    });
  }
});

describe('V4.0 Differentiated Multi-Part Boss Rigs, Locomotion & Endless Swarms', () => {
  it('deploys continuous multi-angle fighter swarms while Helicarrier lives and slows cadence when flight_deck breaks', () => {
    const engine = createEngine('industrial');
    engine.combat.buildings = [];
    engine.combat.enemies = [];
    engine.combat.spawnBoss(2, 1200, 1200, 'helicarrier', true);

    const swarmJets = engine.combat.enemies.filter((e) => e.swarm && e.kind === 'fighter_jet');
    expect(swarmJets.length).toBeGreaterThanOrEqual(12);

    // Clear initial swarm jets and advance 4s -> continuous multi-angle wave arrives!
    engine.combat.enemies = engine.combat.enemies.filter((e) => !e.swarm);
    const boss = engine.combat.enemies.find((e) => e.kind === 'boss')!;
    for (let i = 0; i < 60 * 4; i += 1) {
      engine.combat.bossEncounter.update(
        {
          enemies: engine.combat.enemies,
          allocGameplayId: () => engine.combat.allocId(),
          pushVfx: () => {},
        },
        1 / 60,
        2,
        1200,
        1200,
        true,
        false,
      );
    }
    expect(engine.combat.enemies.filter((e) => e.swarm && e.kind === 'fighter_jet').length).toBeGreaterThanOrEqual(5);

    // Destroy flight_deck -> Helicarrier still gets slower outer-wing waves (4 jets) while alive!
    const deck = boss.bossParts!.find((p) => p.key === 'flight_deck')!;
    deck.destroyed = true;
    deck.hp = 0;
    engine.combat.enemies = engine.combat.enemies.filter((e) => !e.swarm);
    for (let i = 0; i < 60 * 6; i += 1) {
      engine.combat.bossEncounter.update(
        {
          enemies: engine.combat.enemies,
          allocGameplayId: () => engine.combat.allocId(),
          pushVfx: () => {},
        },
        1 / 60,
        2,
        1200,
        1200,
        true,
        false,
      );
    }
    const slowedWave = engine.combat.enemies.filter((e) => e.swarm && e.kind === 'fighter_jet');
    expect(slowedWave.length).toBe(4);
  });

  it('keeps Alien Broodmother strictly land-bound with rooted gestation spawning crawling + flying swarms', () => {
    expect(BOSS_BLUEPRINTS.alien_broodmother.air).toBe(false);
    expect(BOSS_BLUEPRINTS.alien_broodmother.speed).toBeLessThan(45);
    expect(BOSS_BLUEPRINTS.alien_colossus.air).toBe(false);
    expect(BOSS_BLUEPRINTS.cyber_matrix.air).toBe(true);
    expect(BOSS_BLUEPRINTS.cyber_arbiter.air).toBe(false);

    const engine = createEngine('alien');
    engine.combat.buildings = [];
    engine.combat.enemies = [];
    const brood = engine.combat.spawnBoss(1, 1200, 1200, 'alien_leviathan', true);
    expect(bossRig(brood.bossArchetype)).toBe('alien_broodmother');
    expect(engine.combat.enemies.some((e) => e.swarm && e.kind === 'humvee')).toBe(true);
    expect(engine.combat.enemies.some((e) => e.swarm && e.kind === 'fighter_jet')).toBe(true);

    // Clear initial swarm & advance 6s -> enters rooted stance and births a fresh amphibious wave!
    engine.combat.enemies = engine.combat.enemies.filter((e) => !e.swarm);
    let sawRooted = false;
    let peakSwarm = 0;
    for (let i = 0; i < 60 * 6; i += 1) {
      engine.update(1 / 60);
      if (brood.bossRootTimer && brood.bossRootTimer > 0) sawRooted = true;
      peakSwarm = Math.max(peakSwarm, engine.combat.enemies.filter((e) => e.swarm).length);
    }
    expect(sawRooted).toBe(true);
    expect(peakSwarm).toBeGreaterThanOrEqual(4);
  });

  it('keeps Map 1 grounded as Earth Heavy Industrial Harbor', () => {
    expect(BIOME_FACTIONS.industrial.name).toBe('苍穹重工港');
    expect(BIOME_FACTIONS.industrial.districts).toEqual(['港湾前沿', '重载船坞', '八角电枢']);
  });

  it('solves 2-bone IK accurately and steps spider/mech feet cleanly in world space', () => {
    const ik = solve2BoneIK(0, 0, 100, 0, 70, 70, 1);
    expect(Math.hypot(ik.kx, ik.ky)).toBeCloseTo(70, 3);
    expect(Math.hypot(ik.cfx - ik.kx, ik.cfy - ik.ky)).toBeCloseTo(70, 3);
    expect(ik.ky).toBeGreaterThan(0);

    const solver = new ProceduralSpiderIk();
    const cfg = {
      legs: [
        { hipX: -50, hipY: 40, homeX: -140, homeY: 100, femurLen: 75, tibiaLen: 85, group: 0 as const, bendSign: -1 as const },
        { hipX: 50, hipY: 40, homeX: 140, homeY: 100, femurLen: 75, tibiaLen: 85, group: 1 as const, bendSign: 1 as const },
        { hipX: -50, hipY: -40, homeX: -140, homeY: -100, femurLen: 75, tibiaLen: 85, group: 1 as const, bendSign: 1 as const },
        { hipX: 50, hipY: -40, homeX: 140, homeY: -100, femurLen: 75, tibiaLen: 85, group: 0 as const, bendSign: -1 as const },
      ],
      stepThreshold: 40,
      stepDuration: 0.25,
      stepLiftPx: 24,
      leadTimeSec: 0.3,
      groupStaggerSec: 0.08,
      maxSimultaneous: 2,
      style: 'cyber' as const,
      femurSprite: 'hd_cyber_leg_femur' as const,
      tibiaSprite: 'hd_cyber_leg_tibia' as const,
      femurThickness: 30,
      tibiaThickness: 30,
      kneeCapRadius: 11,
      footprintColor: '#38e8ff',
      footprintRimColor: '#f454d8',
    };

    const dummyBoss = {
      id: 999,
      kind: 'boss' as const,
      x: 500,
      y: 500,
      vx: 60,
      vy: 0,
      angle: 0,
      bodyAngle: 0,
      animPhase: 0,
      radius: 108,
      hp: 1000,
      maxHp: 1000,
      fireCooldown: 1,
      recoil: 0,
      hitFlash: 0,
      slowTimer: 0,
      burnTimer: 0,
      burnDps: 0,
      bounty: 300,
    };

    let sawAirborne = false;
    let sawHeave = false;
    for (let i = 0; i < 120; i += 1) {
      dummyBoss.animPhase = i / 60;
      dummyBoss.x = 500 + (i / 60) * 60;
      const m = solver.update(dummyBoss, cfg, 1, false);
      if (m.airborneRatio > 0) sawAirborne = true;
      if (m.heaveY > 0.2) sawHeave = true;
    }
    expect(sawAirborne).toBe(true);
    expect(sawHeave).toBe(true);
  });

  it('provides shared biome sub-sprites and displacement-coupled motion/banking/hit-squash', () => {
    expect(BIOME_FACTIONS.alien.subSprites.mobLeg).toBe('hd_alien_mob_leg');
    expect(BIOME_FACTIONS.alien.subSprites.mobWing).toBe('hd_alien_mob_wing');
    expect(BIOME_FACTIONS.alien.subSprites.turretGun).toBe('hd_alien_turret_gun');
    expect(BIOME_FACTIONS.cyber.subSprites.tankTurret).toBe('hd_cyber_turret_rail');
    expect(BIOME_FACTIONS.cyber.subSprites.humveeTurret).toBe('hd_cyber_scout_turret');

    const helper = new EnemyMotionHelper();
    const mob = {
      id: 777, kind: 'humvee' as const, x: 400, y: 400, vx: 0, vy: 0, angle: 0, bodyAngle: 0, animPhase: 0,
      radius: 22, hp: 100, maxHp: 100, fireCooldown: 1, recoil: 0, hitFlash: 0, slowTimer: 0, burnTimer: 0, burnDps: 0, bounty: 20,
    };
    const s0 = helper.step(mob, 0, false);
    const p0 = s0.distPhase;
    mob.animPhase = 0.2;
    const sIdle = helper.step(mob, 0.2, false);
    expect(sIdle.distPhase).toBeCloseTo(p0, 5); // Stationary bug never skates legs!

    mob.vx = 110;
    mob.bodyAngle = 0.45;
    mob.hitFlash = 0.14;
    mob.animPhase = 0.3;
    const sMove = helper.step(mob, 0.3, false);
    expect(sMove.distPhase).toBeGreaterThan(p0 + 1);
    expect(Math.abs(sMove.bank)).toBeGreaterThan(0.15);
    expect(sMove.hitSquash).toBe(1);
  });

  it('runs interactive first-run tutorial, settings save migration, and one-shot double-coins battle report', () => {
    const migrated = migrateGameSave({ schemaVersion: 2, coins: 120, totalRuns: 0, settings: { bgmVolume: 0.6, sfxVolume: 0.8, vibration: false } });
    expect(migrated.settings).toEqual({ bgmVolume: 0.6, sfxVolume: 0.8, vibration: false });
    expect(migrated.tutorialCompleted).toBe(false);

    const engine = new GameEngine();
    engine.hydrateFromSave(migrated);
    engine.startRun(2026);
    expect(engine.tutorialStep).toBe(0);

    // Start with a primary behind the repair pod so yellow can mix with it.
    const nextColor = 'yellow';
    engine.serpent.insertCore(engine.serpent.segments.length, 'red', 1);
    expect(engine.tutorialStep).toBe(1);

    // Step 1 -> Step 2 on merge/mix
    engine.serpent.insertCore(engine.serpent.segments.length, nextColor, 1);
    expect(engine.tutorialStep).toBe(2);
    expect(engine.runMerges).toBeGreaterThanOrEqual(1);

    // Step 2 -> Done on boost
    engine.activateBoost();
    expect(engine.tutorialStep).toBe(3);
    expect(engine.tutorialCompleted).toBe(true);

    // GameOver double-coins reward strictly one-shot
    engine.phase = 'gameover';
    engine.lastRunCoins = 45;
    const before = migrated.coins;
    expect(engine.claimDoubleCoinsWithAd(migrated)).toBe(45);
    expect(migrated.coins).toBe(before + 45);
    expect(engine.lastRunCoins).toBe(90);
    expect(engine.claimDoubleCoinsWithAd(migrated)).toBe(0);
  });
});

describe('V2.3 city districts', () => {
  it.each(THEMES)('uses balanced, distinct, locally spaced %s art', theme => {
    const { combat: c } = createEngine(theme);
    const sprites = BIOME_FACTIONS[theme].buildingSprites;
    const unique = new Set(Object.values(sprites));
    expect(unique.size).toBe({ industrial: 8, cyber: 7, alien: 6 }[theme]);
    for (const sprite of unique) {
      expect(existsSync(`public/sprites/hd/${sprite.slice(3)}.webp`)).toBe(true);
    }
    for (let seed = 1; seed <= 12; seed++) {
      c.reset(5, {}, seed, theme);
      const lots = c.buildings.filter(b => !b.poi);
      expect(new Set(lots.map(b => sprites[b.kind]))).toEqual(unique);
      for (const sprite of unique) {
        const matches = lots.filter(b => sprites[b.kind] === sprite);
        expect(matches.length).toBeLessThan(17);
        for (const b of matches) {
          expect(matches.some(o => o !== b && Math.hypot(o.x - b.x, o.y - b.y) <= 320)).toBe(false);
        }
      }
    }
  });

  it.each(THEMES)('detonates %s silos once, ignores POIs, and caps damage to a boss', theme => {
    const { combat: c, serpent: s } = createEngine(theme);
    const silo = c.buildings.find(b => b.kind === 'silo' && !b.poi)!;
    const { x, y } = silo;
    s.headX = x;
    s.headY = y;
    const before = s.headCoreHp;
    const near = c.spawnEnemy('tank', x + 155, y, s);
    const far = c.spawnEnemy('tank', x + 156, y, s);
    const boss = c.spawnBoss(1, x, y, undefined, false);
    boss.x = x; boss.y = y;
    near.hp = far.hp = 1000;
    c.damageBuilding(silo.id, silo.maxHp);
    c.damageBuilding(silo.id, silo.maxHp);
    expect(near.hp).toBeCloseTo(1000 - 140 * getDifficultyConfig(1).buildingHpMult);
    expect(far.hp).toBe(1000);
    expect(s.headCoreHp).toBe(before);
    expect(boss.hp).toBeLessThan(boss.maxHp);
    expect(boss.hp).toBeGreaterThanOrEqual(boss.maxHp * 0.97 - 1e-6);
    const label = { industrial: '油罐殉爆!', cyber: '超导过载!', alien: '酸池爆裂!' }[theme];
    expect(c.vfx.filter(f => f.text === label)).toHaveLength(1);
    expect(c.vfx.some(f => f.kind === 'shockwave' && f.radius === 155)).toBe(true);
    const poi = c.buildings.find(b => b.poi)!;
    poi.kind = 'silo';
    poi.poiActivated = true;
    c.damageBuilding(poi.id, poi.maxHp);
    expect(c.vfx.filter(f => f.text === label)).toHaveLength(1);
  });
});
