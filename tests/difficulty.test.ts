import { describe, expect, it } from 'vitest';
import {
  computeShieldDamage,
  getBossPartWorldPosition,
  getDifficultyConfig,
  getSquadWeights,
} from '../src/core/data/difficulty';
import { getWeaponSpec } from '../src/core/data/weapons';
import { getSwarmHp, spawnVFormationAirWing } from '../src/core/systems/BossEncounterController';
import { SeededRng } from '@rgc/game-kit/core';
import { GameEngine } from '../src/core/GameEngine';
import { ORBITAL_BALANCE, hasSafeOrbitalCorridor, pickOrbitalTargets, simulateEscapeTrajectories } from '../src/core/systems/OrbitalTargeting';
import { createDefaultSave, migrateGameSave } from '../src/core/save';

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

    // Apply strong personal shield (150 HP, 1.8s), tick down to 0.8s, then try weak 10 HP shield -> MUST NOT extend timer!
    engine.serpent.applyShieldAround(0, 150, 1.8, 1);
    red.shieldTimer = 0.8;
    engine.serpent.applyShieldAround(0, 10, 2.2, 1);
    expect(red.shieldHp).toBe(150);
    expect(red.shieldTimer).toBeCloseTo(0.8, 3);

    // Only independent shield cores retain dome HP
    expect(getWeaponSpec('green', 1).emergencyShield).toBeLessThan(getWeaponSpec('shield', 1).shieldHp);
    expect(getWeaponSpec('purple', 1).emergencyShield).toBeLessThan(getWeaponSpec('shield', 1).shieldHp);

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

  it('scales 4 independent global difficulty tiers + D13+ endless HP cleanly without stray-bullet oneshot inflation', () => {
    const d1Easy = getDifficultyConfig(1, 'easy');
    const d1Hell = getDifficultyConfig(1, 'hell');
    const d4Hell = getDifficultyConfig(4, 'hell');
    const d12Easy = getDifficultyConfig(12, 'easy');
    const d12Hell = getDifficultyConfig(12, 'hell');
    const d24Hell = getDifficultyConfig(24, 'hell');
    const d36Hell = getDifficultyConfig(36, 'hell');

    // Smooth D1 -> D4 enemy HP ramp on Hell (1.90x -> 3.00x) and restrained building HP (1.20x -> 1.40x)
    expect(d1Hell.enemyHpMult / d1Easy.enemyHpMult).toBeCloseTo(1.9, 2);
    expect(d4Hell.enemyHpMult / getDifficultyConfig(4, 'easy').enemyHpMult).toBeCloseTo(3.0, 2);
    expect(d1Hell.buildingHpMult / d1Easy.buildingHpMult).toBeCloseTo(1.2, 2);
    expect(d4Hell.buildingHpMult / getDifficultyConfig(4, 'easy').buildingHpMult).toBeCloseTo(1.4, 2);

    // Shield break, coin multipliers, heal suppression, and Orbital Strike thresholds match V2.1 spec
    expect(d1Easy.coinMult).toBe(1.0);
    expect(getDifficultyConfig(1, 'normal').coinMult).toBe(1.35);
    expect(getDifficultyConfig(1, 'hard').coinMult).toBe(1.75);
    expect(d1Hell.coinMult).toBe(2.3);
    expect(d1Easy.healSuppressRatio).toBe(0.55);
    expect(d1Hell.healSuppressRatio).toBe(0.65);

    expect(getDifficultyConfig(5, 'easy').orbitalEnabled).toBe(false);
    expect(getDifficultyConfig(6, 'easy').orbitalEnabled).toBe(true);
    expect(getDifficultyConfig(4, 'normal').orbitalEnabled).toBe(false);
    expect(getDifficultyConfig(5, 'normal').orbitalEnabled).toBe(true);
    expect(getDifficultyConfig(3, 'hard').orbitalEnabled).toBe(false);
    expect(getDifficultyConfig(4, 'hard').orbitalEnabled).toBe(true);
    expect(getDifficultyConfig(2, 'hell').orbitalEnabled).toBe(false);
    expect(getDifficultyConfig(3, 'hell').orbitalEnabled).toBe(true);

    // D13+ endless mode: HP climbs exponentially while enemyDmgMult remains hyperbolically soft-capped (<1.5x of D12 even at D99!)
    const d99Hell = getDifficultyConfig(99, 'hell');
    expect(d24Hell.enemyHpMult).toBeGreaterThan(d12Hell.enemyHpMult * 2.0);
    expect(d36Hell.bossHp).toBeGreaterThan(d24Hell.bossHp * 1.8);
    expect(d99Hell.enemyDmgMult).toBeLessThan(d12Hell.enemyDmgMult * 1.50);
    expect(d36Hell.orbitalCooldown).toBeGreaterThanOrEqual(18);
  });

  it('enforces specialist Heal Suppression, shield immunity, Green Repair Overload, and anti-cleanse merge', () => {
    const engine = new GameEngine();
    engine.startRun(88);
    engine.serpent.reset([
      { color: 'red', tier: 2 },
      { color: 'green', tier: 1 },
      { color: 'green', tier: 1 },
    ]);
    const [red, green1, green2] = engine.serpent.segments;

    // 1. Active shield 100% blocks specialist Heal Suppression even when shield shatters!
    engine.serpent.applyShieldAround(0, 10, 3.0, 1);
    engine.serpent.damageSegment(red.id, 30, 1.0, 0, true);
    expect(red.healSuppressTimer ?? 0).toBe(0);

    // 2. Unshielded specialist hit applies 4.5s Heal Suppression (-55% on Easy -> 45% received!)
    red.shieldHp = 0;
    red.shieldTimer = 0;
    red.hp = 60;
    engine.serpent.damageSegment(red.id, 10, 1.0, 0, true);
    expect(red.healSuppressTimer).toBeCloseTo(4.5, 2);
    const hpBeforeHeal = red.hp;
    engine.serpent.healLowest(100, 1, false, green1.id);
    expect(red.hp - hpBeforeHeal).toBeCloseTo(45, 1);

    // 3. Unshielded Green hit applies 2.5s Repair Overload (-50% outgoing ONLY on that green segment!)
    green1.hp = green1.maxHp;
    engine.serpent.damageSegment(green1.id, 10, 1.0, 0, true);
    expect(green1.repairOverloadTimer).toBeCloseTo(2.5, 2);
    expect(green2.repairOverloadTimer ?? 0).toBe(0);

    red.repairLock = 0;
    red.healSuppressTimer = 0;
    red.hp = 20;
    engine.serpent.healLowest(40, 1, false, green1.id);
    expect(red.hp).toBeCloseTo(40, 1); // green1 overloaded -> +20 instead of +40!

    red.repairLock = 0;
    red.hp = 20;
    engine.serpent.healLowest(40, 1, false, green2.id);
    expect(red.hp).toBeCloseTo(60, 1); // healthy green2 still heals full +40!

    // 4. Merging 3 suppressed cores carries over max healSuppressTimer (no instant merge-cleanse!)
    engine.serpent.reset([
      { color: 'red', tier: 1 },
      { color: 'red', tier: 1 },
    ]);
    engine.serpent.segments[0].healSuppressTimer = 3.8;
    engine.serpent.insertCore(2, 'red', 1);
    expect(engine.serpent.segments.length).toBe(1);
    expect(engine.serpent.segments[0].tier).toBe(2);
    expect(engine.serpent.segments[0].healSuppressTimer).toBeCloseTo(3.8, 2);
  });

  it('resolves Dual-Zone Orbital Strike with strict center-point kill core, light-shield breach, outer falloff, and healthy-head floor', () => {
    const engine = new GameEngine();
    engine.startRun(91);
    engine.serpent.reset([
      { color: 'red', tier: 2 },
      { color: 'yellow', tier: 2 },
      { color: 'orange', tier: 2 },
    ]);
    const [segCoreUnshielded, segCoreShielded, segOuter] = engine.serpent.segments;
    const strikeX = 1200;
    const strikeY = 1200;

    // Position segments & shielded head precisely at center-point distances
    engine.serpent.headX = strikeX + 20;
    engine.serpent.headY = strikeY;
    engine.serpent.headShieldHp = 35;
    engine.serpent.headShieldTimer = 2.0;

    segCoreUnshielded.x = strikeX + 50;
    segCoreUnshielded.y = strikeY;
    segCoreUnshielded.shieldHp = 0;
    segCoreUnshielded.shieldTimer = 0;

    segCoreShielded.x = strikeX - 60;
    segCoreShielded.y = strikeY;
    segCoreShielded.shieldHp = 25;
    segCoreShielded.shieldTimer = 2.0;

    segOuter.x = strikeX + 148; // ~midway in outer ring (82..215) -> ~45% max HP damage + heal suppress!
    segOuter.y = strikeY;
    segOuter.shieldHp = 0;
    segOuter.shieldTimer = 0;
    const outerHpBefore = segOuter.hp;

    const strike = {
      id: 999,
      phase: 'firing' as const,
      x: strikeX,
      y: strikeY,
      startX: strikeX - 400,
      startY: strikeY - 300,
      targetX: strikeX,
      targetY: strikeY,
      calibrateStep: 3,
      salvoId: 1,
      salvoCount: 1,
      salvoIndex: 0,
      coreRadius: 82,
      outerRadius: 215,
      elapsed: 6.0,
      trackDuration: 1.85,
      calibrateDuration: 2.10,
      lockDuration: 1.05,
      implosionDuration: 0.95,
      fireDuration: 1.25,
      impacted: true,
      theme: 'industrial' as const,
    };

    const res = engine.serpent.applyOrbitalStrike(strike);
    expect(res.coreDestroyed).toBe(2);
    expect(res.headBlocked).toBe(false);
    expect(res.headKilled).toBe(true);
    expect(res.shieldBlocked).toBe(0);
    expect(engine.serpent.headShieldHp).toBe(0);
    expect(engine.serpent.headCoreHp).toBe(0);
    expect(engine.serpent.segments.some((s) => s.id === segCoreUnshielded.id)).toBe(false);
    expect(segCoreShielded.hp).toBe(0);
    expect(segCoreShielded.shieldHp).toBe(0);
    expect(segOuter.hp).toBeLessThan(outerHpBefore);
    expect(segOuter.hp).toBeGreaterThan(0);
    expect(segOuter.healSuppressTimer).toBeGreaterThanOrEqual(1.5);
    expect(segOuter.healSuppressTimer).toBeLessThanOrEqual(3.0);

    // Healthy head (>=50%) clipped near inner edge of outer ring survives at >= 15% floor with OSP grace!
    engine.serpent.headCoreHp = engine.serpent.headCoreMaxHp * 0.55;
    engine.serpent.headShieldHp = 0;
    engine.serpent.headShieldTimer = 0;
    engine.serpent.headX = strikeX + 86; // just outside 82px core -> ~53% max HP raw blast
    engine.serpent.headY = strikeY;
    const outerRes = engine.serpent.applyOrbitalStrike({ ...strike, salvoId: strike.salvoId + 1 });
    expect(outerRes.headKilled).toBe(false);
    expect(outerRes.headOuterHit).toBe(true);
    expect(outerRes.grantHeadOspGrace).toBe(true);
    expect(engine.serpent.headCoreHp).toBeCloseTo(engine.serpent.headCoreMaxHp * 0.15, 1);

    // Unshielded head inside 82px lethal core suffers instant lethal kill!
    engine.serpent.headCoreHp = engine.serpent.headCoreMaxHp;
    engine.serpent.headX = strikeX + 10;
    engine.serpent.headY = strikeY;
    const lethalRes = engine.serpent.applyOrbitalStrike({ ...strike, salvoId: strike.salvoId + 2 });
    expect(lethalRes.headKilled).toBe(true);
    expect(engine.serpent.headCoreHp).toBe(0);
  });

  it('runs 5-phase 5.10s Orbital sequence (tracking -> 3-click calibrating -> locked -> implosion -> firing) and preserves mid-run auto-save across reload', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false, playerInvincible: true };
    const save = { ...createDefaultSave(), bestDistrict: 10, unlockedThemes: ['industrial', 'cyber'] as ('industrial' | 'cyber')[] };
    engine.hydrateFromSave(save);
    engine.setDifficultyTier('hard');
    engine.setActiveTheme('cyber');
    engine.startRun(77);
    engine.combat.buildings = []; // Ramming hitstop must not pause this timing test.

    const calSteps: number[] = [];
    let sawAcquire = false;
    let sawImplosion = false;
    let sawImpact = false;
    engine.events.on('orbital:acquire', () => { sawAcquire = true; });
    engine.events.on('orbital:calibrate', ({ step }) => { calSteps.push(step); });
    engine.events.on('orbital:implosion', () => { sawImplosion = true; });
    engine.events.on('orbital:impact', () => { sawImpact = true; });

    const s = engine.combat.triggerOrbitalStrike(engine.serpent);
    expect(s.phase).toBe('detecting');
    expect(s.elapsed).toBeCloseTo(-ORBITAL_BALANCE.detectDurations.firstSingle, 2);
    expect(s.coreRadius).toBe(ORBITAL_BALANCE.coreRadius);
    expect(s.outerRadius).toBe(ORBITAL_BALANCE.outerRadius);
    expect(s.trackDuration + s.calibrateDuration + s.lockDuration + s.implosionDuration).toBeCloseTo(5.10, 2);

    // Advance 1.80s inside 2-wail early-warning detection & suspense gap -> still detecting, no ground reticle acquired yet!
    for (let i = 0; i < 108; i += 1) engine.update(1 / 60);
    expect(s.phase).toBe('detecting');
    expect(sawAcquire).toBe(false);

    // Advance remaining 0.95s (2.75s total) -> crosses 2.65s firstSingle detect lead-in, acquires live ground coordinates & starts tracking!
    for (let i = 0; i < 57; i += 1) engine.update(1 / 60);
    expect(s.phase).toBe('tracking');
    expect(sawAcquire).toBe(true);

    // Advance 1.50s -> calibrating step 1; once calibrating begins, coordinates MUST hard-lock!
    for (let i = 0; i < 90; i += 1) engine.update(1 / 60);
    expect(s.phase).toBe('calibrating');
    const lockedTargetX = s.targetX;
    const lockedTargetY = s.targetY;
    expect(s.trackDriftPx ?? 0).toBeLessThanOrEqual(ORBITAL_BALANCE.trackCorrectionMaxPx + 0.1);
    expect(calSteps).toContain(1);
    expect(sawImplosion).toBe(false);

    // Move serpent far away after calibration begins -> locked coordinates NEVER move!
    engine.serpent.headX += 500;
    engine.serpent.headY -= 350;

    // Advance another 1.65s (2.60s total) -> locked phase after all 3 calibration clicks!
    for (let i = 0; i < 99; i += 1) engine.update(1 / 60);
    expect(s.phase).toBe('locked');
    expect(s.targetX).toBe(lockedTargetX);
    expect(s.targetY).toBe(lockedTargetY);
    expect(calSteps).toEqual([1, 2, 3, 4]);
    expect(sawImplosion).toBe(false);

    // Advance another 1.15s (3.75s total) -> implosion phase
    for (let i = 0; i < 69; i += 1) engine.update(1 / 60);
    expect(s.phase).toBe('implosion');
    expect(sawImplosion).toBe(true);
    expect(sawImpact).toBe(false);

    // Advance another 0.85s (4.60s total) -> firing & impacted!
    for (let i = 0; i < 51; i += 1) engine.update(1 / 60);
    expect(sawImpact).toBe(true);
    expect(engine.combat.decals.some((d) => d.kind === 'orbital_crater' && d.radius >= 120)).toBe(true);

    // Orbital strike also obliterates buildings inside its core radius!
    engine.combat.reset(6, undefined, 77, 'industrial');
    const bTarget = engine.combat.buildings.find((b) => !b.destroyed && !b.poi)!;
    const bStrike = engine.combat.triggerOrbitalStrike(engine.serpent, { x: bTarget.x, y: bTarget.y });
    bStrike.elapsed = bStrike.trackDuration + bStrike.calibrateDuration + bStrike.lockDuration + bStrike.implosionDuration - 0.02;
    engine.update(1 / 30);
    expect(bTarget.destroyed).toBe(true);

    // Simulate mid-run progress + checkpoint auto-save (as if user refreshed browser mid-battle!)
    engine.district = 5;
    engine.score = 123456;
    engine.combat.destruction = 64;
    engine.serpent.reset([
      { color: 'red', tier: 2 },
      { color: 'blue', tier: 2 },
      { color: 'purple', tier: 3 },
    ]);
    engine.serpent.headCoreHp = 188;
    engine.serpent.segments[0].hp = 77;
    engine.economy.recordBuildingDestroyed();
    engine.economy.recordEnemyKilled(true, false, false);
    const expectedCoinsAtCheckpoint = engine.economy.getTotalEarnedCoins(save.upgrades.bounty);
    expect(expectedCoinsAtCheckpoint).toBeGreaterThan(0);

    engine.applyToSave(save, true, 'checkpoint');
    expect(save.coins).toBe(expectedCoinsAtCheckpoint);
    expect(save.totalRuns).toBe(0); // Checkpoint must NOT prematurely count as a finished run!
    expect(save.bestDistrict).toBe(10);
    expect(save.bestScore).toBe(123456);
    expect(save.activeRun).toBeTruthy();

    // Round-trip serialize through JSON + migrateGameSave (simulating full page reload!)
    const reloadedSave = migrateGameSave(JSON.parse(JSON.stringify(save)));
    expect(reloadedSave.activeRun).toBeTruthy();
    const freshEngine = new GameEngine();
    freshEngine.hydrateFromSave(reloadedSave);
    expect(freshEngine.resumeRun(reloadedSave.activeRun!)).toBe(true);
    expect(freshEngine.district).toBe(5);
    expect(freshEngine.difficultyTier).toBe('hard');
    expect(freshEngine.themeId).toBe('cyber');
    expect(freshEngine.score).toBe(123456);
    expect(freshEngine.serpent.headCoreHp).toBeCloseTo(188, 1);
    expect(freshEngine.serpent.reviveGrace).toBe(engine.serpent.reviveGrace);
    expect(freshEngine.serpent.segments.length).toBe(3);
    expect(freshEngine.serpent.segments[0].hp).toBeCloseTo(77, 1);
    expect(freshEngine.serpent.segments[2].color).toBe('purple');
    expect(freshEngine.serpent.segments[2].tier).toBe(3);

    // Final gameover settlement must NOT double-pay already checkpoint-banked coins, and clears activeRun!
    const coinsBeforeFinal = reloadedSave.coins;
    freshEngine.economy.addBonusLootCoins(10); // +10 base -> +17 at 1.75x Hard
    freshEngine.applyToSave(reloadedSave, true, 'gameover');
    expect(reloadedSave.activeRun).toBeNull();
    expect(reloadedSave.totalRuns).toBe(1);
    expect(reloadedSave.coins).toBeGreaterThanOrEqual(coinsBeforeFinal + 17);
    expect(reloadedSave.coins).toBeLessThan(coinsBeforeFinal + expectedCoinsAtCheckpoint + 200);
  });

  it('intercepts enemy projectiles at outer shield boundary with directional shield_hit ripple and shatter burst', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(303);
    engine.serpent.reset([{ color: 'red', tier: 2 }]);
    const seg = engine.serpent.segments[0];
    seg.shieldHp = 40;
    seg.shieldTimer = 2.0;

    // Place enemy bullet at seg.radius + 9px (inside outer shield wall r+9, OUTSIDE inner hull r!)
    engine.combat.vfx = [];
    engine.combat.projectiles.push({
      id: 7001,
      fromPlayer: false,
      color: 'orange',
      kind: 'enemy_shell',
      x: seg.x + seg.radius + 9,
      y: seg.y,
      vx: -10,
      vy: 0,
      radius: 5,
      damage: 18,
      splashRadius: 0,
      pierceLeft: 0,
      ttl: 1.0,
      maxTtl: 1.0,
    });
    engine.update(1 / 60);

    // Shield intercepts bullet cleanly -> hull untouched, directional shieldHitTimer set, cyan shield_hit ripple spawned (no red explosion!)
    expect(seg.hp).toBe(seg.maxHp);
    expect(seg.shieldHp).toBeCloseTo(22, 1);
    expect(seg.shieldHitTimer).toBeGreaterThan(0.2);
    expect(engine.combat.vfx.some((f) => f.effect === 'shield_hit')).toBe(true);
    expect(engine.combat.vfx.some((f) => f.kind === 'explosion')).toBe(false);

    // Next heavy shot shatters remaining shield -> triggers shield_shatter hex burst!
    engine.combat.vfx = [];
    engine.combat.projectiles.push({
      id: 7002,
      fromPlayer: false,
      color: 'orange',
      kind: 'enemy_shell',
      x: seg.x + seg.radius + 9,
      y: seg.y,
      vx: -10,
      vy: 0,
      radius: 5,
      damage: 30,
      splashRadius: 0,
      pierceLeft: 0,
      ttl: 1.0,
      maxTtl: 1.0,
    });
    engine.update(1 / 60);
    expect(seg.shieldHp).toBe(0);
    expect(engine.combat.vfx.some((f) => f.effect === 'shield_shatter')).toBe(true);
  });

  it('auto-cruise orbitalAvoid steers outward from locked orbital strike and weaves safely around 3-beam saturation barrage', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(404);
    engine.combat.buildings = [];
    engine.serpent.headX = 1200;
    engine.serpent.headY = 900;
    engine.serpent.headAngle = 0;

    // Trigger an orbital strike directly ahead of the serpent and let all 5 phases run on auto-cruise!
    const strike = engine.combat.triggerOrbitalStrike(engine.serpent, { x: 1360, y: 900 });
    for (let i = 0; i < Math.ceil(6.4 * 60); i += 1) {
      engine.update(1 / 60);
    }

    // Auto-cruise must curve cleanly OUTSIDE the 82px lethal core and survive with Head intact!
    const distFromStrike = Math.hypot(engine.serpent.headX - strike.targetX, engine.serpent.headY - strike.targetY);
    expect(engine.phase).toBe('playing');
    expect(engine.serpent.headCoreHp).toBeGreaterThan(0);
    expect(distFromStrike).toBeGreaterThan(strike.coreRadius + 30);

    // Trigger long-CD 3-beam Saturation Barrage: 3 staggered strikes spaced >= 290px apart (Easy stagger = 0.50s) after detectDuration!
    const barrage = engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(barrage).toHaveLength(3);
    expect(barrage.every((b) => b.salvoCount === 3)).toBe(true);
    expect(barrage[0].elapsed).toBeCloseTo(-ORBITAL_BALANCE.detectDuration, 2);
    expect(barrage[1].elapsed).toBeCloseTo(-ORBITAL_BALANCE.detectDuration - 0.50, 2);
    expect(barrage[2].elapsed).toBeCloseTo(-ORBITAL_BALANCE.detectDuration - 1.00, 2);
    for (let i = 0; i < barrage.length; i += 1) {
      for (let j = i + 1; j < barrage.length; j += 1) {
        expect(Math.hypot(barrage[i].targetX - barrage[j].targetX, barrage[i].targetY - barrage[j].targetY)).toBeGreaterThanOrEqual(ORBITAL_BALANCE.minTargetSpacing - 1e-6);
      }
    }
    for (let i = 0; i < Math.ceil((ORBITAL_BALANCE.detectDuration + 6.4) * 60); i += 1) {
      engine.update(1 / 60);
    }
    expect(engine.phase).toBe('playing');
    expect(engine.serpent.headCoreHp).toBeGreaterThan(0);
  });
});

describe('V2.3 physical shields and orbital coverage', () => {
  function setup(tiers: (1 | 2 | 3)[], skin: 'alien' | 'industrial' | 'cyber' = 'cyber') {
    const engine = new GameEngine();
    engine.activeSerpent = skin;
    engine.startRun(123);
    const { serpent: s, combat: c } = engine;
    c.buildings = [];
    s.reset([...tiers.map(tier => ({ color: 'shield' as const, tier })), { color: 'green', tier: 3 }]);
    const target = s.segments[tiers.length];
    for (const seg of s.segments) {
      seg.x = s.headX;
      seg.y = s.headY;
      seg.fireCooldown = seg === target ? 10 : 0;
    }
    const step = () => c.update(1 / 60, s, 1, 1, 1, { autoSpawn: false, autoBoss: false, enemyWeapons: false });
    step();
    const domes = s.getActiveShieldDomes();
    const strike = { ...c.triggerOrbitalStrike(s), x: s.headX, y: s.headY };
    c.orbitalStrikes = [];
    c.vfx = [];
    function shoot(offset: number, damage: number, missile = false, vx = -60) {
      c.projectiles.push({
        id: 1, fromPlayer: false, color: 'red', kind: missile ? 'enemy_missile' : 'enemy_shell',
        x: s.headX + offset, y: s.headY, vx, vy: 0, damage, radius: 4, shieldBreak: 2,
        suppressesHeal: true, ttl: 1, maxTtl: 1, splashRadius: 0, pierceLeft: 0,
      });
      step();
    }
    return { s, c, engine, target, domes, strike, step, shoot };
  }

  it.each([[1, 72, 70], [2, 92, 150], [3, 114, 280]] as const)(
    'stops the rendered nose at the tier %i wall and bursts at its exact radius', (tier, radius, hp) => {
      const { s, c, domes: [d], shoot } = setup([tier]);
      expect(d).toMatchObject({ tier, radius, hp, maxHp: hp, timer: 2.45 });
      expect(s.headShieldHp).toBe(0);
      expect(s.segments.every(seg => !seg.shieldHp)).toBe(true);
      shoot(radius + 14, 8);
      expect(c.projectiles).toHaveLength(0);
      expect(d).toMatchObject({ hp: hp - 16, hitTimer: 0.28, hitAngle: 0 });
      expect(c.vfx.find(f => f.effect === 'shield_hit')).toMatchObject({ x: d.x + radius, y: d.y });
      shoot(radius + 17, hp, true);
      expect(d.hp + d.timer).toBe(0);
      expect(s.getActiveShieldDomes()).toHaveLength(0);
      expect(c.vfx.find(f => f.effect === 'shield_shatter')?.radius).toBe(radius);
      expect(c.vfx.some(f => f.kind === 'explosion')).toBe(false);
      expect(s.headHealSuppressTimer).toBe(0);
      expect(s.segments.every(seg => seg.hp === seg.maxHp && !seg.healSuppressTimer)).toBe(true);
    });

  it('sweeps the outermost wall first even across both domes in one step', () => {
    const { shoot, domes: [inner, outer], s } = setup([1, 2], 'industrial');
    shoot(180, 5, false, -9000);
    expect(inner.hp).toBeCloseTo(70 * 1.15);
    expect(outer.hp).toBeCloseTo(150 * 1.15 - 10);
    s.headShieldHp = 21;
    s.headShieldTimer = 1;
    expect(s.getHeadShieldSummary().hp).toBeCloseTo(outer.hp + 21);
  });

  it('refreshes intact higher tiers without a gap and restores live shields through save migration', () => {
    const { engine, s, step } = setup([2, 3], 'alien');
    for (let i = 0; i < 320; i++) {
      s.update(1 / 60);
      step();
      expect(s.getActiveShieldDomes()).toHaveLength(2);
    }
    const d = s.getActiveShieldDomes()[0];
    expect(d.maxTimer).toBeCloseTo(2.85);
    s.damageDome(d, 42, 0);
    const save = createDefaultSave();
    save.activeRun = engine.captureRunSnapshot();
    const snapshot = migrateGameSave(JSON.parse(JSON.stringify(save))).activeRun!;
    const fresh = new GameEngine();
    expect(fresh.resumeRun(snapshot)).toBe(true);
    expect(fresh.serpent.getActiveShieldDomes()[0]).toMatchObject({ hp: 108, timer: d.timer });
    expect(fresh.serpent.segments[0].fireCooldown).toBe(s.segments[0].fireCooldown);
  });

  it.each([
    [[], 0, 0], [[], 10, 0], [[], 18, 0], [[], 40, 0], [[], 70, 0], [[1], 69, 0],
    [[1], 0, 0], [[2], 0, 0.5], [[1, 1], 0, 0.5], [[1], 70, 0],
    [[3], 0, 1], [[2, 1], 0, 1], [[2], 70, 0.5],
  ] as [(1 | 2 | 3)[], number, number][])('resolves stars %j and personal HP %i to %f health',
    (tiers, armor, fraction) => {
      const { s, engine, target, strike, domes } = setup(tiers, 'alien');
      target.shieldHp = s.headShieldHp = armor;
      target.shieldTimer = s.headShieldTimer = 2;
      const breaks: number[] = [];
      engine.events.on('segment:shield_break', e => { if (e.blueCapacity) breaks.push(e.blueCapacity); });
      const result = s.applyOrbitalStrike(strike);
      expect(result.headKilled).toBe(fraction === 0);
      expect(result.headBlocked).toBe(fraction === 1);
      expect(result.grantHeadOspGrace).toBe(fraction === 0.5);
      expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp * fraction);
      expect(target.hp).toBeCloseTo(target.maxHp * fraction);
      expect(s.headShieldHp + target.shieldHp).toBe(0);
      expect(s.getActiveShieldDomes()).toHaveLength(0);
      expect(breaks).toEqual(domes.map(d => d.maxHp));
      if (fraction === 1) expect(result.shieldBlocked).toBe(armor ? 2 : tiers.length + 2);
    });

  it('does not count alien regeneration towards orbital resistance', () => {
    const { s, target, strike } = setup([2], 'alien');
    for (let i = 0; i < 2; i++) {
      s.healLowest(55 * 1.18, 5, true);
      s.headRepairLock = target.repairLock = 0;
    }
    expect(target.shieldHp).toBe(0);
    expect(s.headShieldHp).toBe(0);
    expect(s.applyOrbitalStrike(strike).headBlocked).toBe(false);
    expect(target.hp).toBe(target.maxHp * 0.5);
  });

  it('halves remaining HP for wounded heads and segments, and isolates remote domes', () => {
    const { s, target, strike, domes } = setup([2, 3]);
    s.segments[1].x += 350;
    s.headCoreHp *= 0.50;
    target.hp *= 0.50;
    expect(s.applyOrbitalStrike(strike).grantHeadOspGrace).toBe(true);
    expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp * 0.25);
    expect(target.hp).toBe(target.maxHp * 0.25);
    expect(domes[1].hp).toBe(280);
  });

  it('overloads a generator outside the core while resolving its hull in the outer ring', () => {
    const { s, strike, domes: [d] } = setup([3]);
    const owner = s.segments[0];
    owner.x += 100;
    const u = (100 - strike.coreRadius) / (strike.outerRadius - strike.coreRadius);
    const expectedDmgRatio = ORBITAL_BALANCE.outerDamageMin + (ORBITAL_BALANCE.outerDamageMax - ORBITAL_BALANCE.outerDamageMin) * Math.pow(1 - u, ORBITAL_BALANCE.outerFalloffPower);
    const expectedSuppress = ORBITAL_BALANCE.outerHealSuppressMin + (ORBITAL_BALANCE.outerHealSuppressMax - ORBITAL_BALANCE.outerHealSuppressMin) * (1 - u);
    expect(s.applyOrbitalStrike(strike).headBlocked).toBe(true);
    expect(d.hp).toBe(0);
    expect(owner.hp / owner.maxHp).toBeCloseTo(1 - expectedDmgRatio, 3);
    expect(owner.healSuppressTimer).toBeCloseTo(expectedSuppress, 3);
  });

  it.each([[1, 0.2, 0], [0.25, 0.75, 0.25], [0.5, 0.5, 0.5]])(
    'charges each wall once, using the minimum spill for the head and pods', (a, b, spill) => {
      const { s, strike, domes, target } = setup([1, 2]);
      const midDist = (strike.coreRadius + strike.outerRadius) * 0.5;
      strike.x -= midDist;
      const u = 0.5;
      const domeLossRatio = 0.55 - 0.35 * u;
      const rawRatio = ORBITAL_BALANCE.outerDamageMin + (ORBITAL_BALANCE.outerDamageMax - ORBITAL_BALANCE.outerDamageMin) * Math.pow(1 - u, ORBITAL_BALANCE.outerFalloffPower);
      const loss = domes.map(d => d.maxHp * domeLossRatio);
      domes[0].hp = a === 1 ? domes[0].maxHp : loss[0] * a;
      domes[1].hp = loss[1] * b;
      s.applyOrbitalStrike(strike);
      expect(domes[0].hp).toBeCloseTo(a === 1 ? 70 - loss[0] : 0);
      expect(domes[1].timer).toBe(0);
      expect(target.hp / target.maxHp).toBeCloseTo(1 - rawRatio * spill, 3);
      expect(s.headCoreHp / s.headCoreMaxHp).toBeCloseTo(1 - rawRatio * spill, 3);
      expect(s.headHealSuppressTimer).toBe(0);
      expect(target.healSuppressTimer ?? 0).toBe(0);
    });

  it('checks actual target coordinates even when two circles intersect', () => {
    const { s, target, strike } = setup([1, 2]);
    s.headX -= 80;
    target.x += 80;
    s.segments[0].x -= 80;
    s.segments[1].x += 80;
    // The domes overlap by four pixels, but neither center lies in the other dome.
    const result = s.applyOrbitalStrike(strike);
    expect(result.headKilled).toBe(true);
    expect(result.shieldBlocked).toBe(0);
    expect(target.hp).toBe(target.maxHp / 2);
  });

  it('keeps personal absorption and suppression immunity when a wave misses all domes', () => {
    const { s, target, strike } = setup([]);
    strike.x -= strike.outerRadius;
    target.shieldTimer = s.headShieldTimer = 1;
    target.shieldHp = s.headShieldHp = 15;
    s.applyOrbitalStrike(strike);
    // At exact outerRadius edge (u=1): raw damage = 8% maxHp, shieldBreak = 1.4 -> 15 shield absorbs 15/1.4 = 10.714 HP!
    const expectedHpLoss = (maxHp: number) => Math.max(0, maxHp * ORBITAL_BALANCE.outerDamageMin - 15 / 1.4);
    expect(target.hp).toBeCloseTo(target.maxHp - expectedHpLoss(target.maxHp), 1);
    expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp - expectedHpLoss(s.headCoreMaxHp), 1);
    expect(target.shieldHp + s.headShieldHp).toBe(0);
    expect(target.healSuppressTimer ?? 0).toBe(0);
    expect(s.headHealSuppressTimer).toBe(0);
  });

  it('expires all ordinary walls quietly, and restores only the remaining cooldown after a break', () => {
    const { engine, s, c, step } = setup([1, 2]);
    for (let i = 0; i < 150; i++) {
      s.update(1 / 60);
      step();
      if (i < 145) expect(s.segments[1].dome?.timer).toBeGreaterThan(0);
    }
    expect(s.getActiveShieldDomes().map(d => d.tier)).toEqual([]);
    s.update(0.31);
    step();
    expect(c.vfx.some(f => f.effect === 'shield_shatter')).toBe(false);
    const d = s.getActiveShieldDomes()[1];
    s.damageDome(d, d.hp, 0);
    const next = new GameEngine();
    expect(next.resumeRun(engine.captureRunSnapshot()!)).toBe(true);
    expect(next.serpent.getActiveShieldDomes().map(d => d.tier)).toEqual([1]);
    expect(next.serpent.segments[1].fireCooldown).toBeCloseTo(s.segments[1].fireCooldown);
  });

  it('hits an intersecting rim even with its owner beyond outerRadius', () => {
    const { s, strike, domes: [d] } = setup([1]);
    strike.x -= (strike.outerRadius + d.radius);
    s.applyOrbitalStrike(strike);
    expect(d.hp).toBeCloseTo(70 * (1 - 0.20), 2);
  });

  it('guarantees >= 290px spacing and a physically reachable 220px safe corridor across 100 seeds including corners', () => {
    const positions = [
      { x: 1200, y: 1200, ang: 0 },
      { x: 160, y: 1200, ang: Math.PI },
      { x: 160, y: 160, ang: -Math.PI * 0.75 },
      { x: 2240, y: 2240, ang: Math.PI * 0.25 },
    ];
    for (const pos of positions) {
      for (let seed = 1; seed <= 25; seed += 1) {
        const rng = new SeededRng(seed * 97 + Math.round(pos.x));
        const targets = pickOrbitalTargets(
          { headX: pos.x, headY: pos.y, headAngle: pos.ang, speed: 178, turnRate: 4.1, segments: [], buildings: [], enemies: [] },
          3,
          0.44,
          rng,
        );
        expect(targets.length).toBeGreaterThanOrEqual(1);
        for (let i = 0; i < targets.length; i += 1) {
          for (let j = i + 1; j < targets.length; j += 1) {
            expect(Math.hypot(targets[i].x - targets[j].x, targets[i].y - targets[j].y)).toBeGreaterThanOrEqual(ORBITAL_BALANCE.minTargetSpacing - 1e-6);
          }
        }
        const trajs = simulateEscapeTrajectories(pos.x, pos.y, pos.ang, 178, 4.1, 7.0);
        const times = targets.map((_, idx) => 5.1 + idx * 0.44);
        expect(hasSafeOrbitalCorridor(trajs, targets, times, ORBITAL_BALANCE.outerRadius + ORBITAL_BALANCE.safeMargin)).toBe(true);
      }
    }
  });

  it('enforces same-salvo head protection, long-serpent body destruction cap, and Boss-safe crater cooling clock', () => {
    const { s, strike, engine } = setup([3]);
    // 1. Same-salvo protection: head blocks first strike -> 0.45s shockwave grace shields head from immediate sibling wave!
    const s1 = { ...strike, salvoId: 99, salvoIndex: 0, salvoCount: 3 };
    const s2 = { ...strike, salvoId: 99, salvoIndex: 1, salvoCount: 3 };
    expect(s.applyOrbitalStrike(s1).headBlocked).toBe(true);
    const res2 = s.applyOrbitalStrike(s2);
    expect(res2.headKilled).toBe(false);
    expect(s.headCoreHp).toBe(s.headCoreMaxHp);

    // 2. Long-serpent body destruction cap: 20 unshielded segments inside core -> capped at perStrike=4 (rest survive at 10% HP), head still lethal if inside!
    s.reset(Array.from({ length: 20 }, (_, i) => ({ color: (i % 2 === 0 ? 'orange' : 'purple') as 'orange' | 'purple', tier: 3 as const })));
    for (const seg of s.segments) { seg.x = 1200; seg.y = 1200; }
    s.headX = 1200;
    s.headY = 1200;
    const capRes = s.applyOrbitalStrike({ ...strike, salvoId: 101, x: 1200, y: 1200 });
    expect(capRes.coreDestroyed).toBe(4);
    expect(capRes.headKilled).toBe(true);
    expect(s.segments.length).toBe(16);
    expect(s.segments[0].hp).toBeGreaterThanOrEqual(1);

    // 3. Boss-safe crater cooling clock: districtWallSec keeps advancing after Boss spawns!
    engine.combat.reset(6, undefined, 77, 'industrial');
    engine.combat.spawnBoss(6, 1200, 1200);
    const beforeWall = engine.combat.districtWallSec;
    const beforeDist = engine.combat.districtElapsedSec;
    engine.combat.update(1.0, engine.serpent, 6, 1, 1, { autoSpawn: false, autoBoss: false, enemyWeapons: false, playerWeapons: false });
    expect(engine.combat.districtWallSec).toBeCloseTo(beforeWall + 1.0, 2);
    expect(engine.combat.districtElapsedSec).toBe(beforeDist);
  });
});
