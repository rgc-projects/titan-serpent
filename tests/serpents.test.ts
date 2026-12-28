import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { getSerpentShortLabel, type SerpentId } from '../src/core/data/serpents';
import { getWeaponSpec } from '../src/core/data/weapons';
import { createDefaultSave, migrateGameSave } from '../src/core/save';
import { VoiceBudget } from '../src/render/SoundEngine';
import type { CoreColor, CoreTier } from '../src/core/types';

function arena(id: SerpentId, color?: CoreColor, tier: CoreTier = 1) {
  const e = new GameEngine();
  e.activeSerpent = id;
  e.startRun(16);
  const s = e.serpent, c = e.combat;
  s.reset(color ? [{ color, tier }] : []);
  const gun = s.segments[0];
  if (gun) gun.fireCooldown = 0;
  const building = c.buildings[0];
  c.buildings = [];
  const dummy = (x: number, y: number) => {
    const target = c.spawnEnemy('turret', x, y, s);
    target.hp = target.maxHp = 2000;
    return target;
  };
  const step = (dt = 1 / 60) => c.update(dt, s, 1, 1, 1, { autoBoss: false, autoSpawn: false, enemyWeapons: false });
  return { e, s, c, gun, building, dummy, step };
}

describe('independent titan loadouts', () => {
  it('migrates missing and invalid ids, validates unlocks and persists cross-map selection', () => {
    const save = createDefaultSave();
    save.activeTheme = 'alien';
    save.unlockedThemes.push('alien');
    delete save.activeSerpent;
    expect(migrateGameSave(save).activeSerpent).toBe('industrial');
    expect(migrateGameSave({ ...save, serpentDecoupled: undefined }).unlockedSerpents).toContain('alien');
    expect(migrateGameSave({ ...save, schemaVersion: 1 }).activeSerpent).toBe('alien');
    expect(migrateGameSave({ ...save, activeSerpent: 'cyber' }).activeSerpent).toBe('industrial');
    expect(migrateGameSave({ ...save, activeSerpent: 'invalid' }).activeSerpent).toBe('industrial');
    const e = new GameEngine();
    e.hydrateFromSave(save);
    expect(e.activeSerpent).toBe('industrial');
    expect(e.setActiveSerpent('cyber')).toBe(false);
    e.unlockedThemes.push('cyber');
    expect(e.setActiveSerpent('cyber')).toBe(false);
    expect(e.unlockSerpentWithCoins('cyber', 3600)).toBe(true);
    expect(e.setActiveSerpent('cyber')).toBe(true);
    e.startRun(6);
    expect(e.combat.layout.id).toBe('alien');
    expect(e.serpent.activeSerpent).toBe('cyber');
    expect(e.combat.activeSerpent).toBe('cyber');
    expect(migrateGameSave(e.applyToSave(save))).toMatchObject({
      activeSerpent: 'cyber', activeTheme: 'alien', schemaVersion: 2,
    });
  });

  it('applies cyber speed, turn rate, HP and boost independently of map lanes', () => {
    const { s } = arena('cyber');
    const { headX, headY, headAngle } = s;
    s.update(0.1, { steerTarget: null, steerDir: { x: 1, y: 0 } }, 'industrial');
    expect(Math.hypot(s.headX - headX, s.headY - headY)).toBeCloseTo(178 * 0.11);
    expect(s.headAngle - headAngle).toBeCloseTo(4.1 * 0.11);
    expect(s.headCoreMaxHp).toBe(Math.round(180 * 0.92));
    s.activateBoost();
    expect(s.boostCooldown).toBe(8);
  });

  it('channels industrial lava with burn and channels cyber EMP beam continuously through shielded targets', () => {
    const lava = arena('industrial');
    const target = lava.dummy(lava.s.headX, lava.s.headY - 140);
    lava.s.headBreathCharge = 0.01;
    lava.step();
    lava.step();
    expect(lava.s.headBreathActive).toBeGreaterThan(0);
    expect(target.burnTimer).toBe(1.8);
    const { s, c, dummy, step } = arena('cyber');
    const a = dummy(s.headX, s.headY - 130), b = dummy(s.headX, s.headY - 350);
    const hop = dummy(s.headX + 80, s.headY - 140);
    b.shieldAura = 1;
    s.headBreathCharge = 0.01;
    step();
    expect(s.headBreathActive).toBeCloseTo(1.35);
    step();
    expect(a.slowTimer).toBe(1.5);
    expect(b.slowTimer).toBe(1.5);
    expect(b.maxHp - b.hp).toBeCloseTo((a.maxHp - a.hp) * 1.40 * 0.72);
    const hpAfterFrame1 = a.hp;
    // Continues channeling and triggers chain-lightning arc to nearby enemy!
    for (let i = 0; i < 10; i += 1) step();
    expect(a.hp).toBeLessThan(hpAfterFrame1);
    expect(hop.slowTimer).toBeGreaterThan(0);
    expect(c.beams.some(beam => beam.color === 'blue')).toBe(true);
  });

  it('channels alien bio-tendril lash with hunter-spores, vulnerability boost, and expiration', () => {
    const { s, c, dummy, step } = arena('alien');
    const target = dummy(s.headX + 95, s.headY - 190);
    const outside = dummy(s.headX + 290, s.headY - 190);
    s.headBreathCharge = 0.01;
    step();
    expect(s.headBreathActive).toBeCloseTo(1.15);
    expect(c.projectiles.some(p => p.fromPlayer && p.color === 'green' && p.splashRadius >= 60)).toBe(true);
    step();
    expect(target.vulnerableTimer).toBe(3.2);
    expect(outside.vulnerableTimer).toBeUndefined();
    const hp = target.hp;
    c.damageEnemy(target.id, 100);
    expect(hp - target.hp).toBeCloseTo(115);
    s.headBreathActive = 0;
    s.headBreathCooldown = 10;
    c.projectiles = [];
    step(3.3);
    const hpAfterExpire = target.hp;
    c.damageEnemy(target.id, 100);
    expect(hpAfterExpire - target.hp).toBeCloseTo(100);
  });

  it('adds two 22% blasts to industrial structure hits and expands missile splash', () => {
    const { c, gun, building, step } = arena('industrial', 'red');
    building.x = gun.x + 160;
    building.y = gun.y;
    building.hp = 1000;
    c.buildings.push(building);
    step();
    expect(c.projectiles[0].splashRadius).toBeCloseTo(70 * 1.22);
    for (let i = 0; i < 12; i++) step();
    expect(1000 - building.hp).toBeCloseTo(52 * 1.15 * (1 + 2 * 0.22));
    expect(c.vfx.filter(f => f.kind === 'explosion')).toHaveLength(3);
  });

  it('detonates industrial thermite exactly once on death, including a lethal burn tick', () => {
    const { c, gun, dummy, step } = arena('industrial', 'orange');
    const target = dummy(gun.x + 120, gun.y);
    for (let i = 0; i < 15; i++) step();
    expect(target.burnDps).toBeCloseTo(28 * 1.25);
    const nearby = dummy(target.x, target.y + 50);
    const far = dummy(target.x, target.y + 150);
    target.hp = 0.1;
    step();
    c.damageEnemy(target.id, 200);
    expect(nearby.maxHp - nearby.hp).toBeCloseTo(35 * 0.35);
    expect(far.hp).toBe(far.maxHp);
  });

  it('arcs a fast fourth yellow shot only once, even when piercing', () => {
    const { c, gun, dummy, step } = arena('cyber', 'yellow');
    const source = dummy(gun.x + 140, gun.y);
    const neighbor = dummy(source.x, source.y + 120);
    dummy(source.x + 90, source.y);
    for (let i = 0; i < 4; i++) {
      gun.fireCooldown = 0;
      step();
      expect(c.projectiles[0].vx).toBeCloseTo(780 * 1.25);
      if (i < 3) {
        expect(c.projectiles[0].arcDamage).toBeUndefined();
        c.projectiles.length = 0;
      }
    }
    const closer = c.enemies[2];
    for (let i = 0; i < 12; i++) step();
    expect(closer.maxHp - closer.hp).toBeCloseTo(7 + 7 * 0.45);
    expect(neighbor.hp).toBe(neighbor.maxHp);
    expect(c.beams.filter(b => b.color === 'blue')).toHaveLength(1);
  });

  it('pierces an eighth enemy and amplifies only shielded hits with quantum purple', () => {
    const { gun, dummy, step } = arena('cyber', 'purple');
    const targets = Array.from({ length: 9 }, (_, i) => dummy(gun.x + 100 + i * 65, gun.y));
    targets[0].shieldAura = 1;
    step();
    expect(2000 - targets[0].hp).toBeCloseTo(132 * 1.35 * 0.72);
    expect(2000 - targets[7].hp).toBeCloseTo(132);
    expect(targets[8].hp).toBe(2000);
  });

  it('trades direct weapon damage for whole-chain healing on boss and strategic POI kills only', () => {
    const { e, s, c, gun, dummy, step } = arena('alien', 'yellow');
    dummy(gun.x + 160, gun.y);
    step();
    expect(c.projectiles[0].damage).toBeCloseTo(7 * 0.94);
    gun.hp = s.headCoreHp = 10;
    e.events.emit('building:destroyed', { id: 0, kind: 'tower', bounty: 0, x: 0, y: 0 });
    expect(gun.hp).toBe(10);
    e.events.emit('building:destroyed', { id: 1, kind: 'core_vault', bounty: 0, x: 0, y: 0 });
    expect(gun.hp).toBe(19);
    const boss = c.spawnBoss(1, s.headX, s.headY, 'dreadnought', false);
    for (const _part of boss.bossParts!) c.damageEnemy(boss.id, 99999);
    expect(boss.hp).toBe(0);
    expect(gun.hp).toBe(28);
    expect(s.headCoreHp).toBeCloseTo(10 + 0.2 * s.headCoreMaxHp);
  });

  it('converts green overheal into capped regeneration and respects stronger personal shields', () => {
    const { s, gun, step } = arena('alien', 'green', 3);
    s.insertCore(1, 'orange', 1);
    s.insertCore(2, 'blue', 1);
    const [, full, protectedPod] = s.segments;
    s.applyShieldAround(2, 36, 1.8, 1);
    gun.hp -= 12;
    step();
    expect(gun.hp).toBe(gun.maxHp);
    expect(gun.regenPool).toBeCloseTo((55 * 1.18 - 12) * 0.30);
    expect(gun.regenTimer).toBe(3);
    expect(gun.shieldHp).toBe(0);
    expect(full.regenPool).toBeCloseTo(90 * 0.10);
    expect(protectedPod.shieldHp).toBe(36);
    expect(protectedPod.shieldTimer).toBe(1.8);
  });

  it('retaliates for original blue capacity only on an actual hit break', () => {
    const { s, gun, dummy, step } = arena('alien', 'shield');
    step();
    expect(gun.dome?.timer).toBeCloseTo(getWeaponSpec('shield', 1).shieldSeconds + 0.4);
    const enemy = dummy(gun.x + 80, gun.y);
    s.damageSegment(gun.id, 15);
    expect(enemy.hp).toBe(2000);
    s.damageSegment(gun.id, 55);
    expect(2000 - enemy.hp).toBeCloseTo(70 * 0.4);
    s.applyShieldAround(0, 10, 2, 1);
    s.update(0.7);
    s.damageSegment(gun.id, 20);
    expect(2000 - enemy.hp).toBeCloseTo(70 * 0.4);
  });

  it('syncs faction short labels, merge previews, and dedicated head_breath voice budget', () => {
    expect(getSerpentShortLabel('industrial', 'red')).toBe('导弹');
    expect(getSerpentShortLabel('cyber', 'red')).toBe('微导');
    expect(getSerpentShortLabel('alien', 'red')).toBe('噬虫');

    const alien = arena('alien', 'blue');
    const alienMix = alien.s.evaluateGapPreview(0, 'red', 1);
    expect(alienMix?.kind).toBe('mix');
    expect(alienMix?.label).toContain('虚空晶眼射线');

    const cyber = arena('cyber', 'blue');
    const cyberMix = cyber.s.evaluateGapPreview(0, 'red', 1);
    expect(cyberMix?.kind).toBe('mix');
    expect(cyberMix?.label).toContain('量子折射镜');

    // Ordinary flame/laser voices saturating `flame_laser` must never drop `head_breath`!
    const vb = new VoiceBudget();
    expect(vb.reserve('flame_laser', 1000)).toBeDefined();
    expect(vb.reserve('flame_laser', 1200)).toBeDefined();
    expect(vb.reserve('flame_laser', 1400)).toBeUndefined();
    expect(vb.reserve('head_breath', 1400)).toBeDefined();
  });
});
