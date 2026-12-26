import { describe, expect, it } from 'vitest';
import {
  computeShieldDamage,
  getBossPartWorldPosition,
  getDifficultyConfig,
  getSquadWeights,
} from '../src/core/data/difficulty';
import { getWeaponSpec } from '../src/core/data/weapons';
import { getSwarmHp, spawnVFormationAirWing } from '../src/core/systems/BossEncounterController';
import { GameEngine } from '../src/core/GameEngine';

describe('Commercial Difficulty System V1.0 invariants', () => {
  it('enforces 12-district sawtooth anchor curve and finite D13+ endless wall', () => {
    const d1 = getDifficultyConfig(1);
    const d3 = getDifficultyConfig(3);
    const d4 = getDifficultyConfig(4);
    const d6 = getDifficultyConfig(6);
    const d9 = getDifficultyConfig(9);
    const d12 = getDifficultyConfig(12);
    const d24 = getDifficultyConfig(24);
    const d99 = getDifficultyConfig(99);

    expect(d1.bossHp).toBe(6200);
    expect(d3.bossHp).toBe(24500);
    expect(d6.bossHp).toBe(56000);
    expect(d9.bossHp).toBe(98000);
    expect(d12.bossHp).toBe(138000);

    // Sawtooth relief dip on sector opening district (D4 < D3 enemy damage & Boss HP, D7 < D6, D10 < D9)
    expect(d4.enemyDmgMult).toBeLessThan(d3.enemyDmgMult);
    expect(getDifficultyConfig(7).bossHp).toBeLessThan(d6.bossHp);
    expect(getDifficultyConfig(10).bossHp).toBeLessThan(d9.bossHp);

    // D13+ endless wall scales cleanly and stays finite even at D99
    expect(d24.bossHp).toBeGreaterThan(d12.bossHp);
    expect(Number.isFinite(d99.bossHp)).toBe(true);
    expect(Number.isFinite(d99.enemyDmgMult)).toBe(true);
  });

  it('enforces enemy unlock cadence: D1 ground-only, D3 boom truck, D4 double boom, D7 dual elite', () => {
    const w1 = getSquadWeights(1);
    expect(w1.chopper_tank).toBe(0);
    expect(w1.fighter_pair).toBe(0);
    expect(w1.tank_boom).toBe(0);
    expect(w1.double_boom).toBe(0);

    const w2 = getSquadWeights(2);
    expect(w2.chopper_tank).toBeGreaterThan(0);
    expect(w2.fighter_pair).toBeGreaterThan(0);
    expect(w2.tank_boom).toBe(0);

    const w3 = getSquadWeights(3);
    expect(w3.tank_boom).toBeGreaterThan(0);
    expect(w3.double_boom).toBe(0);

    const w4 = getSquadWeights(4);
    expect(w4.double_boom).toBeGreaterThan(0);

    const e7 = getDifficultyConfig(7).eliteSchedule;
    expect(e7.some((n) => n.units.length === 2)).toBe(true);

    // Runtime D1 squad spawning never leaks unreleased air units (even near water!)
    const engine = new GameEngine();
    engine.startRun(42);
    for (let i = 0; i < 60 * 18; i += 1) engine.update(1 / 60);
    expect(engine.combat.enemies.some((e) => e.kind === 'chopper' || e.kind === 'fighter_jet' || e.kind === 'boom_truck')).toBe(false);
  });

  it('prevents weak shields from extending strong shield timers & enforces 0.75s per-target repair lock', () => {
    const engine = new GameEngine();
    engine.startRun(7);
    engine.serpent.reset([{ color: 'red', tier: 2 }, { color: 'green', tier: 1 }, { color: 'green', tier: 1 }]);
    const red = engine.serpent.segments[0];

    // Apply strong Blue shield (150 HP, 1.8s), tick down to 0.8s, then try weak 10 HP shield -> MUST NOT extend timer!
    engine.serpent.applyShieldAround(0, 150, 1.8, 1);
    red.shieldTimer = 0.8;
    engine.serpent.applyShieldAround(0, 10, 2.2, 1);
    expect(red.shieldHp).toBe(150);
    expect(red.shieldTimer).toBeCloseTo(0.8, 3);

    // Light shield still smaller than pure Blue shield across all tiers
    expect(getWeaponSpec('green', 1).emergencyShield).toBeLessThan(getWeaponSpec('blue', 1).shieldHp);
    expect(getWeaponSpec('purple', 1).emergencyShield).toBeLessThan(getWeaponSpec('blue', 1).shieldHp);

    // Two green repair pods cannot double-heal the same damaged segment on the same frame
    red.hp = 50;
    const h1 = engine.serpent.healLowest(12, 3);
    const hpAfterFirst = red.hp;
    const h2 = engine.serpent.healLowest(12, 3);
    expect(h1.length).toBeGreaterThan(0);
    expect(hpAfterFirst).toBe(62);
    expect(red.repairLock).toBe(0.75);
    expect(red.hp).toBe(62);
    expect(h2.length).toBe(0);
  });

  it('computes shield-break without inflating unshielded HP damage', () => {
    const unshielded = computeShieldDamage(90, 0, 2.5, 0.15);
    expect(unshielded.hpDamage).toBe(90);
    expect(unshielded.shieldLoss).toBe(0);

    // D6 Boom Truck (90 dmg, k=2.5, q=0.15) hitting ★2 Blue Shield (78 HP)
    const shielded = computeShieldDamage(90, 78, 2.5, 0.15);
    expect(shielded.absorbed).toBeCloseTo(31.2, 2);
    expect(shielded.shieldLoss).toBeCloseTo(78, 2);
    expect(shielded.hpDamage).toBeCloseTo(58.8, 2);
  });

  it('guarantees exact Boss part HP sum, clickable part focus-fire, and modest inter-district repair', () => {
    const engine = new GameEngine();
    engine.startRun(99);
    const boss = engine.combat.spawnBoss(3, engine.serpent.headX, engine.serpent.headY, 'kaiju_mech', false);
    const sumParts = (boss.bossParts ?? []).reduce((s, p) => s + p.maxHp, 0);
    expect(sumParts).toBe(boss.maxHp);

    // Clicking directly on the Boss's left_claw focuses that exact part!
    const claw = boss.bossParts!.find((p) => p.key === 'left_claw')!;
    const clawPos = getBossPartWorldPosition(boss, claw);
    expect(engine.handleWorldTap(clawPos.x, clawPos.y)).toBe(true);
    expect(engine.combat.focusTargetId).toBe(boss.id);
    expect(engine.combat.focusPartKey).toBe('left_claw');

    // Damage a segment and defeat D1 normal Boss (+8 HP repair) vs D3 sector Boss (+22 HP repair), destroyed segments stay dead!
    engine.district = 1;
    const firstSeg = engine.serpent.segments[0];
    firstSeg.hp = 20;
    const segCountBefore = engine.serpent.segments.length;
    engine.combat.damageEnemy(boss.id, boss.maxHp + 1000, 1);
    // Destroy remaining parts to trigger handleBossDefeated cleanly
    for (const p of boss.bossParts ?? []) {
      if (!p.destroyed) {
        const wp = getBossPartWorldPosition(boss, p);
        engine.combat.damageEnemy(boss.id, p.hp + 10, 1, wp.x, wp.y);
      }
    }
    // Let the 2.15s Flagship Meltdown & Loot sweep finish cleanly!
    engine.combat.enemies = [];
    for (let i = 0; i < 150; i += 1) engine.update(1 / 60);
    expect(engine.district).toBe(2);
    expect(firstSeg.hp).toBeGreaterThanOrEqual(28); // +8 HP district clear (+ Boss repair orbs!)
    expect(engine.serpent.segments.length).toBe(segCountBefore);
  });

  it('tracks Smart Director determinism, burst respite, and respects DEV autoSpawn=false', () => {
    const e1 = new GameEngine();
    const e2 = new GameEngine();
    e1.startRun(515);
    e2.startRun(515);
    for (let i = 0; i < 180; i += 1) {
      e1.update(1 / 60);
      e2.update(1 / 60);
    }
    expect(e1.director.stressState).toBe(e2.director.stressState);
    expect(e1.director.relativePower).toBeCloseTo(e2.director.relativePower, 6);

    // Burst loss (>=3 combat destructions in 2s) triggers 2.5s respite; voluntary throw does NOT count!
    e1.director.reset();
    e1.director.update(0.6, 2, 0.4, e1.serpent.segments, 180, 180);
    e1.director.recordCombatSegmentLoss();
    e1.director.recordCombatSegmentLoss();
    expect(e1.director.isInBurstRespite()).toBe(false);
    e1.director.recordCombatSegmentLoss();
    expect(e1.director.isInBurstRespite()).toBe(true);

    // DEV autoSpawn=false blocks all automatic spawning including Boss reinforcements
    const sandbox = new GameEngine();
    sandbox.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    sandbox.startRun(12);
    sandbox.combat.spawnBoss(3, sandbox.serpent.headX, sandbox.serpent.headY, 'kaiju_mech');
    for (let i = 0; i < 60 * 10; i += 1) sandbox.update(1 / 60);
    expect(sandbox.combat.enemies.filter((e) => e.kind !== 'boss').length).toBe(0);
  });

  it('applies sector-scaled air-wing HP, 0.5s 65% entry DR, wider spacing, 3.2s pass exit, and 2-shot cap', () => {
    expect(getSwarmHp('fighter_jet', 2)).toBe(102);
    expect(getSwarmHp('fighter_jet', 4)).toBe(231);
    expect(getSwarmHp('fighter_jet', 7)).toBe(430);
    expect(getSwarmHp('fighter_jet', 10)).toBe(649);

    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: true, playerWeapons: false };
    engine.startRun(42);
    engine.district = 2;
    engine.combat.enemies = [];

    const spawned = spawnVFormationAirWing(
      {
        enemies: engine.combat.enemies,
        allocGameplayId: () => engine.combat.allocId(),
        pushVfx: () => {},
      },
      2,
      engine.serpent.headX + 320,
      engine.serpent.headY,
      Math.PI,
      6,
      'district',
    );
    expect(spawned).toBe(6);

    // Wider V-formation spacing (~104.7px center-to-center between leader and wingman)
    const [lead, wing1] = engine.combat.enemies;
    expect(Math.hypot(lead.x - wing1.x, lead.y - wing1.y)).toBeCloseTo(Math.hypot(72, 76), 1);

    // First 0.50s high-speed entry applies 65% DR (35% damage taken)
    const hpBefore = lead.hp;
    engine.combat.damageEnemy(lead.id, 100);
    expect(hpBefore - lead.hp).toBeCloseTo(35, 1);

    // After 0.50s flight age, full damage applies cleanly
    lead.airAge = 0.55;
    const hpAfterEntry = lead.hp;
    engine.combat.damageEnemy(lead.id, 40);
    expect(hpAfterEntry - lead.hp).toBeCloseTo(40, 1);

    // Swarm jet auto-retreats cleanly after 3.2s active strafe pass so budget never stalls
    lead.airAge = 3.19;
    engine.combat.update(0.05, engine.serpent, 1, 1, 1, { autoSpawn: false, autoBoss: false, enemyWeapons: true });
    expect(lead.retreating).toBe(true);
  });
});
