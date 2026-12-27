import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { poiRewards } from '../src/core/data/coreRewards';
import { getDifficultyConfig } from '../src/core/data/difficulty';
import { assignStrategicPois } from '../src/core/data/strategicPois';
import { getWeaponSpec } from '../src/core/data/weapons';
import { createDefaultSave } from '../src/core/save';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../src/core/types';
import type { StartSector } from '../src/core/data/armory';

function run(district: StartSector, seed = 42) {
  const e = new GameEngine();
  e.hydrateFromSave({ ...createDefaultSave(), bestDistrict: 10 });
  e.startRun(seed, { startDistrict: district });
  e.devRules = { autoSpawn: false, playerWeapons: false, enemyWeapons: false };
  return e;
}

function step(e: GameEngine) {
  e.combat.update(1 / 60, e.serpent, e.district, 1, 1, e.devRules);
}

describe('strategic lots', () => {
  it.each(['industrial', 'alien', 'cyber'] as const)('preserves the 72 original %s lots, footprints and reactors D1–25', theme => {
    const e = new GameEngine();
    for (let d = 1; d <= 25; d++) {
      const c = e.combat;
      const seed = 1200 + d;
      c.reset(d, {}, seed, theme);
      const layout = c.buildings.map(b => [b.kind, b.seed, b.w, b.h]);
      expect(c.buildings).toHaveLength(72);
      const pois = c.buildings.filter(b => b.poi);
      expect(pois.filter(b => b.poi === 'core_vault')).toHaveLength(d < 4 ? 1 : d < 13 ? 2 : 3);
      expect(pois.filter(b => b.poi === 'prism_spire')).toHaveLength(d < 4 ? 0 : d < 25 ? 1 : 2);
      c.buildings.forEach((b, i) => {
        expect([b.x, b.y]).toEqual([c.layout.lots[i].x, c.layout.lots[i].y]);
        if (!b.poi) return;
        expect(b.kind).not.toBe('reactor');
        expect(b.hp).toBe(Math.round((b.poi === 'core_vault' ? 220 : 320) * getDifficultyConfig(d).buildingHpMult));
        expect(Math.hypot(b.x - WORLD_WIDTH * 0.5, b.y - WORLD_HEIGHT * 0.54)).toBeGreaterThanOrEqual(420);
        for (const other of pois) if (other !== b) expect(Math.hypot(b.x - other.x, b.y - other.y)).toBeGreaterThanOrEqual(550);
      });
      c.reset(d, {}, seed, theme);
      expect(c.buildings.map(b => [b.kind, b.seed, b.w, b.h])).toEqual(layout);
      expect(c.buildings.filter(b => b.poi).map(b => b.id)).toEqual(pois.map(b => b.id));
    }
    const reactor = e.combat.buildings.find(b => b.kind === 'reactor')!;
    assignStrategicPois([reactor], 25, 44, 10);
    expect(reactor.poi).toBeUndefined();
  });

  it.each([1, 4, 7] as const)('unlocks vault armor once at 260px and spawns the D%i squad', district => {
    const e = run(district);
    const c = e.combat, s = e.serpent;
    const b = c.buildings.find(x => x.poi === 'core_vault')!;
    c.buildings = [b];
    let activated = 0, destroyed = 0;
    e.events.on('poi:activated', () => activated++);
    e.events.on('poi:destroyed', () => destroyed++);
    s.headX = b.x + 261;
    s.headY = b.y;
    step(e);
    c.damageBuilding(b.id, 99999);
    expect(b.hp).toBe(b.maxHp);
    expect(activated).toBe(0);
    s.headX--;
    step(e);
    step(e);
    expect(activated).toBe(1);
    expect(c.enemies.map(x => x.kind)).toEqual(district === 1 ? ['humvee', 'humvee']
      : district === 4 ? ['tank', 'humvee', 'humvee'] : ['tank', 'medium_mech']);
    for (const enemy of c.enemies.slice()) c.damageEnemy(enemy.id, 999999);
    expect(e.airdrops.every(d => !d.golden)).toBe(true);
    e.activeSerpent = 'alien';
    s.headCoreHp = s.segments[0].hp = 10;
    c.damageBuilding(b.id, b.hp);
    c.damageBuilding(b.id, 999999);
    expect(destroyed).toBe(1);
    expect(b.poiRewarded).toBe(true);
    expect(s.headCoreHp).toBeCloseTo(10 + 0.1 * s.headCoreMaxHp);
    expect(s.segments[0].hp).toBeCloseTo(10 + 0.1 * s.segments[0].maxHp);
    const rewards = e.airdrops.filter(d => d.source === 'vault');
    expect([2, 3, 4]).toContain(rewards.length);
    for (const d of rewards) expect(['red', 'yellow', 'blue', 'shield']).toContain(d.color);
  });

  it('respects the guard cap, activates spires at 320px and drops a mixed gold core exactly once', () => {
    const e = run(7);
    const c = e.combat, s = e.serpent;
    const b = c.buildings.find(x => x.poi === 'prism_spire')!;
    c.buildings = [b];
    s.headX = b.x + 320;
    s.headY = b.y;
    const cap = getDifficultyConfig(7).maxNonBossEnemies;
    for (let i = 1; i < cap; i++) c.spawnEnemy('tank', 100, 100, s);
    step(e);
    expect(b.poiActivated).toBe(true);
    expect(c.enemies).toHaveLength(cap);
    c.damageBuilding(b.id, b.maxHp);
    c.damageBuilding(b.id, b.maxHp);
    const rewards = e.airdrops.filter(d => d.source === 'spire');
    expect([1, 2]).toContain(rewards.length);
    expect(rewards[0].tier).toBe(2);
    expect(['purple', 'green', 'orange']).toContain(rewards[0].color);
    if (rewards[1]) expect(rewards[1]).toMatchObject({ color: 'shield', tier: 2 });
  });

  it('applies independent bonus and upgrade thresholds, including D7, D9 and D13', () => {
    const rng = (v: number) => ({ next: () => v });
    const vault = (d: number, roll: number) => poiRewards('core_vault', d, rng(roll)).cores.map(c => c.tier);
    expect(vault(1, 0.35)).toEqual([1, 1]);
    expect(vault(1, 0.25)).toEqual([1, 1, 1]);
    expect(vault(1, 0.1)).toEqual([1, 1, 1, 1]);
    expect(vault(1, 0.099)).toEqual([2, 1, 1, 1]);
    expect(vault(9, 0.19)).toEqual([1, 1, 1, 2]);
    expect(vault(12, 0.21)).toEqual([1, 1, 1, 1]);
    expect(vault(13, 0.14)).toEqual([2, 1, 1, 2]);
    expect(vault(13, 0.21)).toEqual([1, 1, 1, 1]);
    expect(poiRewards('prism_spire', 6, rng(0)).overdrive).toBe(false);
    expect(poiRewards('prism_spire', 7, rng(0.249)).overdrive).toBe(true);
    expect(poiRewards('prism_spire', 7, rng(0.25)).overdrive).toBe(false);
    expect(poiRewards('prism_spire', 7, rng(0.14)).cores).toHaveLength(2);
    expect(poiRewards('prism_spire', 7, rng(0.15)).cores).toHaveLength(1);
  });

  it('routes spire overdrive through events, refreshes to 8s and speeds up guns only', () => {
    const e = run(7);
    const s = e.serpent;
    let count = 0;
    e.events.on('serpent:overdrive', p => {
      expect(p).toEqual({ duration: 8, fireRateMult: 1.35 });
      count++;
    });
    for (let seed = 1; seed <= 64 && !count; seed++) {
      e.startRun(seed, { startDistrict: 7 });
      const tower = e.combat.buildings.find(b => b.poi === 'prism_spire')!;
      tower.poiActivated = true;
      e.combat.damageBuilding(tower.id, tower.hp);
    }
    expect(count).toBe(1);
    s.update(1);
    expect(s.overdriveTimer).toBe(7);
    s.activateOverdrive();
    expect(s.overdriveTimer).toBe(8);
    e.combat.buildings = [];
    e.devRules = { autoSpawn: false, enemyWeapons: false };
    for (const seg of s.segments) { seg.fireCooldown = 0; seg.hp = 1; }
    e.combat.spawnEnemy('tank', s.headX + 130, s.headY + 100, s);
    step(e);
    for (const seg of s.segments) {
      const support = seg.color === 'shield' || seg.color === 'green';
      expect(seg.fireCooldown).toBeCloseTo(getWeaponSpec(seg.color, seg.tier).cooldown / (support ? 1 : 1.35));
    }
    s.update(8);
    expect(s.offenseFireRate).toBe(1);
  });
});
