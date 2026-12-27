import { describe, expect, it } from 'vitest';
import { enemySpeedFactor } from '../src/core/systems/EnemyAiHelper';
import { GameEngine } from '../src/core/GameEngine';
import { normalizeArmory, START_CHAIN } from '../src/core/data/armory';
import { bossCoreShower, canDropShield, poiRewards, shieldLimit } from '../src/core/data/coreRewards';
import { getPodSpriteKey, getTurretSpriteKey } from '../src/core/data/coreSprites';
import { getWeaponSpec } from '../src/core/data/weapons';
import { createDefaultSave, migrateGameSave } from '../src/core/save';
import { ArmorySystem } from '../src/core/systems/ArmorySystem';
import { hasAutoMergeConflict, simulateMerges, type SegmentSeed } from '../src/core/systems/MergeResolver';
import { activateDome, orbitalPower } from '../src/core/systems/ShieldDomes';
import type { CoreColor, CoreTier, ThemeId } from '../src/core/types';
import { BUILTIN_SCENARIOS, validateScenarioJson } from '../src/dev/lab/scenarios/presets';
import { selectVisuals } from '../src/render/VisualBudget';
import { VoiceBudget } from '../src/render/SoundEngine';

const seed = (color: CoreColor, tier: CoreTier = 1): SegmentSeed => ({ color, tier });
const shield = (tier: CoreTier = 1) => seed('shield', tier);
const rules = { autoSpawn: false, autoBoss: false, enemyWeapons: false };

function arena(chain: SegmentSeed[], skin: ThemeId = 'industrial') {
  const engine = new GameEngine();
  engine.activeSerpent = skin;
  engine.startRun(102);
  const { serpent: s, combat: c } = engine;
  s.reset(chain);
  s.headCoreHp = s.headCoreMaxHp;
  c.buildings = [];
  for (const seg of s.segments) seg.fireCooldown = 0;
  const step = () => c.update(1 / 60, s, 1, 1, 1, rules);
  const dummy = (dx: number) => {
    const t = c.spawnEnemy('turret', s.segments[0].x + dx, s.segments[0].y, s);
    t.hp = t.maxHp = 5000;
    return t;
  };
  return { engine, c, s, step, dummy };
}

describe('V2.5 independent shield supply and synthesis', () => {
  it('separates all primaries and synthesizes only three equal tiers', () => {
    for (const color of ['red', 'yellow', 'blue'] as const) {
      expect(simulateMerges([seed(color), shield(), seed(color)]).steps).toEqual([]);
    }
    for (const tier of [1, 2, 3] as const) {
      const result = simulateMerges(Array(3).fill(shield(tier)));
      expect(result.steps.length).toBe(tier < 3 ? 1 : 0);
      expect(result.segments[0].tier).toBe(Math.min(3, tier + 1));
      expect(getWeaponSpec('shield', tier).cooldown).toBe(2.8);
      expect(getWeaponSpec('green', tier).emergencyShield + getWeaponSpec('purple', tier).emergencyShield).toBe(0);
    }
    expect(hasAutoMergeConflict([shield(1), shield(2), shield(1)])).toBe(false);
  });

  it('retains pity through failed rolls and reload, with 7% natural shield draws and ★2 shield in gold jackpot', () => {
    const a = new ArmorySystem();
    expect(START_CHAIN[0]).toEqual(shield());
    expect(a.state.slots.filter(c => c.color === 'shield')).toHaveLength(1);
    for (let i = 0; i < 10; i++) expect(a.rollCore(200, () => 0.7).core?.color).not.toBe('shield');
    expect(a.rollCore(0).ok).toBe(false);
    const save = createDefaultSave();
    a.applyToSave(save);
    const b = new ArmorySystem();
    b.hydrate(migrateGameSave(save));
    expect(b.rollCore(200, () => 0.01).core).toEqual(shield());
    expect(b.state.shieldPity).toBe(0);
    let hits = 0;
    for (let i = 0; i < 100; i++) {
      b.state = normalizeArmory();
      const c = b.rollCore(200, () => i / 100).core;
      if (c?.color === 'shield' && c.tier === 1) hits++;
    }
    expect(hits).toBe(7);
    // 4% gold jackpot pool includes ★2 shield (7th of 7 equal colors)
    b.state = normalizeArmory();
    let idx = 0;
    const goldSeq = [0.01, 0.99];
    const goldShield = b.rollCore(200, () => goldSeq[idx++] ?? 0.99).core;
    expect(goldShield).toEqual(shield(2));
  });

  it('scales soft cap cleanly, reserves only legal adjacent triples, and respects 200-cap & detached shields', () => {
    expect([1, 19, 20, 49, 50, 71, 100, 120, 140, 200].map(shieldLimit)).toEqual([3, 3, 4, 6, 7, 9, 12, 14, 16, 16]);
    const field1 = [{ color: 'shield', tier: 1 }] as const;
    // Below cap (length 2 -> cap 3): 2 shields total -> allowed; 3 shields total -> blocked unless adjacent pair!
    expect(canDropShield([shield(), shield(2)], [], [], 1)).toBe(true);
    expect(canDropShield([shield(), shield(2)], field1, [], 1)).toBe(false);
    // At cap with ADJACENT pair [shield(1), shield(1)] -> allowed once, blocked once 1 pending drop reserves it!
    expect(canDropShield([shield(), shield(), shield(2)], [], [], 1)).toBe(true);
    expect(canDropShield([shield(), shield(), shield(2)], field1, [], 1)).toBe(false);
    // Scattered non-adjacent pair at cap -> blocked!
    expect(canDropShield([shield(), seed('red'), shield(), shield(2)], [], [], 1)).toBe(false);
    // Detached dragged shield counts toward total
    expect(canDropShield([shield(), shield(2)], [], [], 1, shield())).toBe(false);
    // At 200 physical cap: only legal adjacent triple allowed!
    const full200 = [...Array.from({ length: 198 }, () => seed('orange', 3)), shield(2), shield(2)];
    expect(canDropShield(full200, [], [], 2, null, 200)).toBe(true);
    expect(canDropShield(full200, [], [], 1, null, 200)).toBe(false);

    const rng = { next: () => 0.24 };
    expect(bossCoreShower(4, rng, false).at(-1)).toMatchObject({ tier: 2 });
    expect(poiRewards('core_vault', 2, rng).cores.at(-1)).toEqual(shield());
    expect(poiRewards('core_vault', 2, rng, false).cores.at(-1)).toMatchObject({ tier: 2 });
  });

  it('prioritizes triple, baseline head protection (without cheesing P3), active pairing, and weapon coverage', () => {
    const { s } = arena([seed('orange'), seed('green'), shield(), shield()]);
    expect(s.findLegalTripleColors(1).triples).toContain('shield');
    expect(s.findBestAutoDockSlot('shield', 1)).toBe(2);
    s.reset([seed('red'), seed('orange'), seed('purple', 3)]);
    expect(s.findBestAutoDockSlot('shield', 1)).toBe(0);
    s.reset([shield(3), seed('green'), seed('orange'), seed('purple', 3), seed('green')]);
    // Gap 4 also covers the exposed repair pod, while the left neighbor is already protected.
    expect(s.findBestAutoDockSlot('shield', 1)).toBe(4);
    // With 3 shields (>= pairThreshold) and head already at baseline P2, auto-dock actively forms a pair along the body!
    s.reset([
      shield(2), seed('orange', 2), seed('red', 2), seed('purple', 2),
      shield(1), seed('green', 2), seed('yellow', 2), shield(1), seed('orange', 2),
    ]);
    const pairSlot = s.findBestAutoDockSlot('shield', 1);
    expect(pairSlot).not.toBeNull();
    expect(s.segments[pairSlot! - 1]?.color === 'shield' || s.segments[pairSlot!]?.color === 'shield').toBe(true);
  });

  it('triggers ambient shortage pity after 12 misses and persists pity across save/resume', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(321);
    engine.serpent.reset(Array.from({ length: 30 }, () => seed('orange', 2)));
    engine.ambientShieldPity = 12;
    const snap = engine.captureRunSnapshot()!;
    const migrated = migrateGameSave({ ...createDefaultSave(), activeRun: snap });
    const fresh = new GameEngine();
    expect(fresh.resumeRun(migrated.activeRun!)).toBe(true);
    expect(fresh.ambientShieldPity).toBe(12);
    const drop = fresh.spawnBattlefieldAirdrop();
    expect(drop.color).toBe('shield');
    expect(fresh.ambientShieldPity).toBe(0);
  });

  it('keeps every lab preset conflict free through JSON import', () => {
    for (const scenario of BUILTIN_SCENARIOS) {
      expect(hasAutoMergeConflict(scenario.chain), scenario.id).toBe(false);
      const parsed = validateScenarioJson(JSON.stringify(scenario));
      expect(parsed.ok && parsed.scenario.chain).toEqual(scenario.chain);
    }
  });
});

describe('V2.5 electromagnetic combat', () => {
  it.each([1, 2, 3] as const)('chains once per target with geometric falloff at tier %i', tier => {
    const { c, s, dummy, step } = arena([seed('blue', tier)]);
    const targets = Array.from({ length: 8 }, (_, i) => dummy(110 + i * 135));
    step();
    const count = tier * 2 + 1;
    expect(c.beams.filter(b => b.arc)).toHaveLength(count);
    expect(s.getActiveShieldDomes()).toHaveLength(0);
    expect(s.segments[0].fireCooldown).toBeCloseTo([1.45, 1.25, 1.05][tier - 1]);
    for (const [i, target] of targets.entries()) {
      expect(5000 - target.hp).toBeCloseTo(i < count ? getWeaponSpec('blue', tier).damage * 0.78 ** i : 0);
      expect(target.slowTimer).toBeCloseTo(i < count ? [0.6, 0.9, 1.2][tier - 1] : 0);
    }
  });

  it('enforces range, jump distance and cyber duration without stacking', () => {
    const { c, dummy, step } = arena([seed('blue'), seed('blue')], 'cyber');
    const first = dummy(110);
    dummy(295); dummy(410); dummy(530);
    const far = dummy(716);
    step();
    expect(c.beams).toHaveLength(8);
    expect(first.slowTimer).toBeCloseTo(0.75);
    expect(far.slowTimer).toBe(0);
    const remote = arena([seed('blue')]);
    remote.dummy(461);
    remote.step();
    expect(remote.c.beams).toHaveLength(0);
    const gap = arena([seed('blue')]);
    gap.dummy(150);
    gap.dummy(336);
    gap.step();
    expect(gap.c.beams).toHaveLength(1);
  });

  it('amplifies industrial first contact against armor, with independent alien vulnerability', () => {
    const a = arena([seed('blue')]);
    const tank = a.dummy(120);
    tank.kind = 'tank';
    const next = a.dummy(240);
    next.kind = 'tank';
    a.step();
    expect(5000 - tank.hp).toBeCloseTo(32 * 1.25);
    expect(5000 - next.hp).toBeCloseTo(32 * 0.78);
    const b = arena([seed('blue')], 'alien');
    const enemy = b.dummy(120);
    b.step();
    expect(enemy.arcVulnerableTimer).toBe(2);
    const hp = enemy.hp;
    b.c.damageEnemy(enemy.id, 100);
    expect(hp - enemy.hp).toBeCloseTo(112);
  });

  it('limits arc slow to 10% on bosses, without multiplying existing EMP slow', () => {
    const a = arena([seed('blue', 2)]);
    const boss = a.c.spawnBoss(1, a.s.headX, a.s.headY, 'dreadnought', false);
    boss.x = a.s.headX + 220;
    boss.y = a.s.headY;
    a.step();
    expect(boss.arcSlowTimer).toBeCloseTo(0.9);
    expect(enemySpeedFactor(boss)).toBe(0.9);
    boss.slowTimer = 1;
    expect(enemySpeedFactor(boss)).toBe(0.75);
  });

  it('limits arc rendering and sound independently of simulation on a 200-pod chain', () => {
    const { engine, c, step, dummy } = arena(Array.from({ length: 200 }, () => seed('blue', 3)));
    for (let i = 0; i < 8; i++) dummy(120 + i * 60);
    step();
    expect(c.beams.length).toBeGreaterThan(12);
    expect(selectVisuals(engine).beams.length).toBeLessThanOrEqual(12);
    const budget = new VoiceBudget();
    expect(budget.reserve('arc', 1000)).toBeDefined();
    expect(budget.reserve('arc', 1010)).toBeUndefined();
    expect(budget.reserve('support', 1010)).toBeDefined();
    expect(budget.reserve('arc', 1200)).toBeDefined();
    expect(budget.reserve('arc', 1400)).toBeUndefined();
  });
});

describe('V2.5 recovery and orbital snapshots', () => {
  it('stores capped excess, drains over three seconds and applies suppression to both recipients', () => {
    const { s, step } = arena([seed('green', 3), seed('purple')], 'alien');
    step();
    const pod = s.segments[1];
    expect(pod.regenPool).toBeCloseTo(9);
    const pool = 55 * 1.18 * 0.3;
    expect(s.headRegenPool).toBeCloseTo(pool);
    expect(s.headShieldHp + pod.shieldHp).toBe(0);
    s.headCoreHp = pod.hp = 20;
    s.headHealSuppressTimer = pod.healSuppressTimer = 1;
    s.update(1);
    expect(s.headCoreHp).toBeCloseTo(20 + pool / 3 * 0.45);
    expect(pod.hp).toBeCloseTo(20 + 3 * 0.45);
    s.update(2);
    expect(pod.hp).toBeCloseTo(20 + 3 * 2.45);
    expect(s.headRegenPool + pod.regenPool!).toBe(0);
  });

  it('migrates raw and checkpoint cores once, preserving dome state and forge shields', () => {
    const { engine, s } = arena([shield(2), seed('green'), seed('purple'), seed('orange')]);
    const d = activateDome(s.segments[0], 'industrial');
    d.hp = 97.5; d.timer = 1.21;
    s.segments[0].fireCooldown = 1.56;
    const save = createDefaultSave();
    delete save.shieldMigrated;
    save.armory!.slots = [seed('red'), seed('blue', 2)];
    save.armory!.presets = [[seed('blue', 3), seed('orange')], null];
    save.armory!.pendingCore = seed('blue');
    save.activeRun = engine.captureRunSnapshot()!;
    save.activeRun.segments[0].color = 'blue';
    save.activeRun.headShieldHp = 30;
    save.activeRun.headShieldTimer = 2;
    for (const [index, source] of (['green','purple','forge'] as const).entries()) {
      Object.assign(save.activeRun.segments[index + 1], { shieldSource: source, shieldHp: 15, shieldTimer: 1 });
    }
    const migrated = migrateGameSave(save);
    expect(migrated.shieldMigrated).toBe(true);
    expect(migrated.armory).toMatchObject({ slots: [seed('red'), shield(2)], presets: [[shield(3), seed('orange')], null], pendingCore: shield() });
    const fresh = new GameEngine();
    fresh.hydrateFromSave(save);
    expect(save.shieldMigrated).toBe(true);
    expect(fresh.resumeRun(save.activeRun)).toBe(true);
    expect(fresh.serpent.getActiveShieldDomes()[0]).toMatchObject({ hp: 97.5, timer: 1.21 });
    expect(fresh.serpent.segments[0].fireCooldown).toBe(1.56);
    expect(fresh.serpent.segments.map(p => p.shieldHp)).toEqual([0, 0, 0, 15]);
    expect(fresh.serpent.headShieldHp).toBe(0);
    migrated.armory!.pendingCore = seed('blue');
    migrated.activeRun!.segments[1].color = 'blue';
    const twice = migrateGameSave(JSON.parse(JSON.stringify(migrated)));
    expect(twice.armory!.pendingCore).toEqual(seed('blue'));
    expect(twice.activeRun!.segments[1].color).toBe('blue');
  });

  it('uses only two covering stars, floors fractional damage and persists the six-second lock', () => {
    const { engine, s, c, step } = arena([shield(), shield(), shield()]);
    step();
    for (const seg of s.segments) { seg.x = s.headX; seg.y = s.headY; }
    expect(orbitalPower(s.getActiveShieldDomes(), s.headX, s.headY)).toBe(2);
    s.headCoreHp = 1.2;
    s.headShieldHp = 100;
    s.headShieldTimer = 2;
    s.segments[0].hp = 17;
    const result = s.applyOrbitalStrike({ ...c.triggerOrbitalStrike(s), x: s.headX, y: s.headY });
    expect(result.headBlocked).toBe(false);
    expect(s.headCoreHp).toBe(1);
    expect(s.segments[0].hp).toBe(8.5);
    expect(s.segments.map(p => p.orbitalOverloadTimer)).toEqual([6, 6, 0]);
    const fresh = new GameEngine();
    fresh.resumeRun(engine.captureRunSnapshot()!);
    const next = fresh.serpent;
    next.update(5.99);
    fresh.combat.update(0.01, next, 1, 1, 1, rules);
    expect(next.segments[0].dome).toBeUndefined();
    next.update(0.01);
    fresh.combat.update(0.01, next, 1, 1, 1, rules);
    expect(next.segments[0].dome?.hp).toBeCloseTo(70 * 1.15);
  });

  it('maps all three skins to independent pods, rotating arc turrets and turret-free shields', () => {
    for (const skin of ['industrial', 'cyber', 'alien'] as const) {
      const arc = skin === 'industrial' ? 'arc_industrial' : skin + '_arc';
      expect(getPodSpriteKey(skin, 'blue')).toBe('hd_pod_' + arc);
      expect(getTurretSpriteKey(skin, 'blue')).toBe('hd_turret_' + arc);
      expect(getPodSpriteKey(skin, 'shield')).toBe(skin === 'industrial' ? 'hd_pod_blue_shield' : 'hd_pod_' + skin + '_blue');
      expect(getTurretSpriteKey(skin, 'shield')).toBeUndefined();
    }
  });
});
