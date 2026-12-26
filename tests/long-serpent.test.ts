import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { getWeaponSpec } from '../src/core/data/weapons';
import { findNextMerge, hasAutoMergeConflict, simulateMerges } from '../src/core/systems/MergeResolver';
import { MAX_SEGMENTS, SerpentSystem, type SegmentSeed } from '../src/core/systems/SerpentSystem';
import { SpatialGrid } from '../src/core/systems/SpatialGrid';
import { SpineTrail } from '../src/core/systems/SpineTrail';

const chain = (length: number): SegmentSeed[] => Array.from({ length }, () => ({ color: 'green', tier: 3 }));

describe('long serpent', () => {
  it('interpolates fractional steps, large steps and ring wrap without a tail discontinuity', () => {
    const trail = new SpineTrail();
    trail.reset(0, 0, 0);
    trail.advance(20002.5, 0);
    for (const d of [0, 0.5, 2.5, 4, 1000, 12247.75, 16380]) {
      expect(trail.sample(d).x).toBeCloseTo(20002.5 - d);
    }
    trail.advance(20002.5, 9.5);
    expect(trail.sample(4).y).toBeCloseTo(5.5);
    expect(trail.sample(12).x).toBeCloseTo(20000);
  });

  it('simulates 200 tier-three segments through a full trail wrap', () => {
    const e = new GameEngine();
    e.devRules = { autoBoss: false, autoSpawn: false, autoSupply: false, playerWeapons: false };
    e.startRun(9);
    e.combat.buildings = [];
    e.serpent.reset(chain(210));
    expect(e.serpent.segments).toHaveLength(200);
    for (let frame = 0; frame < 6000; frame++) e.update(1 / 60);
    const tail = e.serpent.segments[MAX_SEGMENTS - 1];
    expect(e.serpent.getSegmentSpineDistance(tail.id)).toBeGreaterThan(12000);
    expect(e.serpent.segments.every(s => Number.isFinite(s.angle + s.x + s.y))).toBe(true);
    expect(e.serpent.getTailNodes()).toHaveLength(3);
    expect(e.serpent.combatTime).toBeCloseTo(100);
  });

  it('shares triple-first ordering and recursive mix rules without mutating seeds', () => {
    const red = { color: 'red', tier: 1 } as const;
    const seeds = [{ color: 'yellow', tier: 2 } as const, red, red, red];
    expect(hasAutoMergeConflict(seeds)).toBe(true);
    expect(findNextMerge(seeds)?.count).toBe(3);
    const result = simulateMerges(seeds);
    expect(result.steps.map(s => s.count)).toEqual([3, 2]);
    expect(result.segments[0]).toMatchObject({ color: 'orange', tier: 2 });
    expect(seeds).toHaveLength(4);
    const s = new SerpentSystem(undefined, seeds.slice(0, 3));
    const preview = s.evaluateGapPreview(3, 'red', 1);
    expect(preview).toMatchObject({ kind: 'chain', resultColor: 'orange', participantIds: [2, 3] });
    expect(s.insertCore(3, 'red', 1).chainDepth).toBe(2);
    expect(hasAutoMergeConflict(s.segments)).toBe(false);
  });

  it('keeps live poses, caches legality across motion and refreshes injury rankings', () => {
    const s = new SerpentSystem();
    const rank = s.findLegalTripleColors(1);
    expect(rank.triples).toContain('red');
    const before = s.evaluateGapPreview(1, 'red', 1)!;
    const revision = s.chainRevision;
    s.update(0.1);
    expect(s.findLegalTripleColors(1)).toBe(rank);
    const after = s.evaluateGapPreview(1, 'red', 1)!;
    expect(after.worldY).not.toBe(before.worldY);
    expect(after.participantIds).toBe(before.participantIds);
    s.damageSegment(1, 90);
    s.damageSegment(1, 10);
    expect(s.damageRevision).toBeGreaterThan(0);
    expect(s.chainRevision).toBe(revision);
    expect(s.findLegalTripleColors(1).damagedTriples).toEqual(['red']);
    s.healAll(50);
    expect(s.findLegalTripleColors(1).damagedTriples).toEqual([]);
    s.detachSegment(0);
    expect(s.chainRevision).toBeGreaterThan(revision);
    expect(s.findLegalTripleColors(1).triples).not.toContain('red');
    s.restoreDetachedSegment();
    expect(s.findLegalTripleColors(1).triples).toContain('red');
  });

  it('permits a mix at a full 201st gap and rejects a plain insertion', () => {
    const s = new SerpentSystem(undefined, [...chain(199), { color: 'red', tier: 1 }]);
    expect(s.evaluateGapPreview(200, 'red', 1)).toBeNull();
    expect(s.evaluateGapPreview(200, 'yellow', 1)?.kind).toBe('mix');
    expect(s.insertCore(200, 'yellow', 1).mixed).toBe(1);
    expect(s.segments).toHaveLength(200);
  });

  it('emits each milestone once per run even after losing and regaining length', () => {
    const e = new GameEngine();
    const reached: number[] = [];
    e.events.on('serpent:milestone', p => reached.push(p.length));
    e.startRun(4);
    e.serpent.reset(chain(49));
    for (let n = 50; n <= 200; n++) e.serpent.insertCore(0, 'green', 3);
    expect(e.bannerText).toContain('200');
    e.serpent.detachSegment(0);
    e.serpent.clearDetachedSegment();
    e.serpent.insertCore(0, 'green', 3);
    expect(reached).toEqual([50, 100, 150, 200]);
    e.startRun(5);
    e.serpent.reset(chain(50));
    e.update(1 / 60);
    expect(reached).toEqual([50, 100, 150, 200, 50]);
  });

  it('includes oversized hitboxes across cells and preserves targeting and collision tie order', () => {
    const grid = new SpatialGrid();
    const a = { x: 260, y: 126, radius: 140, hp: 20 };
    const b = { x: 0, y: 126, radius: 140, hp: 20 };
    grid.rebuild([a, b]);
    expect(grid.nearest(130, 126, 130)).toBe(b);
    expect(grid.collisions(125, 126, 2)).toEqual([a, b]);
    b.hp = 0;
    expect(grid.nearest(130, 126, 130)).toBe(a);
    grid.rebuild([{ x: 2399, y: 2380, w: 128, h: 112, hp: 1 }]);
    expect(grid.collisions(2465, 2380, 3)).toHaveLength(1);
    expect(grid.nearest(130, 126, 130)).toBeNull();
  });

  it.each(['yellow', 'orange'] as const)('halves rear %s packets at 81+ while preserving integrated direct damage at 60Hz', color => {
    function fire(length: number, index: number) {
      const e = new GameEngine();
      e.startRun(10);
      const s = e.serpent, c = e.combat;
      const seeds = chain(length);
      seeds[index] = { color, tier: 1 };
      s.reset(seeds);
      s.headBreathCooldown = 100;
      for (const seg of s.segments) seg.fireCooldown = 100;
      const gun = s.segments[index];
      gun.fireCooldown = 0;
      c.buildings = [];
      const target = c.spawnEnemy('turret', 800, 800, s);
      let packets = 0, damage = 0, burn = 0;
      for (let frame = 0; frame < 360; frame++) {
        s.update(1 / 60);
        target.x = gun.x + 200;
        target.y = gun.y;
        c.update(1 / 60, s, 1, 1, 1, { autoSpawn: false, autoBoss: false, enemyWeapons: false });
        for (const shot of c.projectiles) {
          packets++;
          damage += shot.damage;
          burn = shot.burnDps ?? 0;
        }
        c.projectiles.length = 0;
      }
      return { packets, damage, burn };
    }
    const regular = fire(80, 41);
    expect(regular.packets).toBe(6 / getWeaponSpec(color, 1).cooldown);
    expect(fire(81, 40)).toEqual(regular);
    expect(fire(200, 199)).toEqual({ ...regular, packets: regular.packets / 2 });
  });
});
