import { SeededRng } from '@rgc/game-kit/core';
import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { bossCoreShower, rareCore, type RewardBatch } from '../src/core/data/coreRewards';
import { SerpentSystem } from '../src/core/systems/SerpentSystem';

function run() {
  const e = new GameEngine();
  e.devRules = { autoSupply: false, autoSpawn: false, playerWeapons: false };
  e.startRun(123);
  e.combat.buildings = [];
  return e;
}

function batch(id: string, n: number): RewardBatch {
  return { id, source: 'spire', committed: false, cores: Array.from({ length: n }, () => ({ color: 'purple', tier: 2 })) };
}

function advance(e: GameEngine, frames: number) {
  for (let i = 0; i < frames; i++) e.update(1 / 60);
}

describe('dual-pool drops', () => {
  it('isolates pools, preserves held cores and starts queued TTL only on delivery', () => {
    const e = run();
    const b = batch('a', 8);
    expect(e.rewardDrops.commit(b)).toBe(true);
    expect(b.committed).toBe(true);
    expect(e.rewardDrops.commit({ ...b, committed: false })).toBe(false);
    e.rewardDrops.commit(batch('b', 24));
    expect(e.rewardDrops.commit(batch('c', 1))).toBe(false);
    expect(e.rewardQueue).toHaveLength(24);
    const held = e.airdrops[0];
    e.beginDragFromAirdrop(held.id);
    for (let i = 0; i < 10; i++) expect(e.spawnBattlefieldAirdrop().ttl).toBe(18);
    expect(e.airdrops).toContain(held);
    expect(e.airdrops).toHaveLength(11);
    e.cancelDrag();
    advance(e, 60);
    expect(e.airdrops.filter(d => d.rewardBatchId === 'a')).toHaveLength(8);
    const first = e.airdrops.find(d => d.source === 'spire')!;
    expect(first.ttl).toBeCloseTo(31);
    expect(e.tapAirdrop(first.id)).toBe(true);
    expect(e.airdrops.at(-1)).toMatchObject({ rewardBatchId: 'b', ttl: 32, color: 'purple', tier: 2 });
    e.airdrops.at(-1)!.ttl = 0.01;
    advance(e, 1);
    expect(e.rewardQueue).toHaveLength(22);
    expect(e.airdrops.at(-1)?.ttl).toBe(32);
  });

  it('separates two rows, clamps to the safe viewport and does not perturb the ambient stream', () => {
    const e = run();
    e.setViewport(680, 1360);
    e.rewardDrops.commit(batch('arc', 8));
    const drops = e.airdrops.filter(d => d.source === 'spire');
    const radii = new Set<number>();
    for (const d of drops) {
      radii.add(Math.round(Math.hypot(d.x - e.serpent.headX, d.y - e.serpent.headY)));
      const pt = e.worldToScreen(d.x, d.y);
      expect(pt.x).toBeGreaterThanOrEqual(74);
      expect(pt.y).toBeGreaterThanOrEqual(168);
      for (const other of e.airdrops) if (d !== other) expect(Math.hypot(d.x - other.x, d.y - other.y)).toBeGreaterThanOrEqual(72);
    }
    expect([...radii].sort()).toEqual([165, 245]);
    const boosted = new GameEngine();
    boosted.startRun(123, { vanguardAdBoost: true });
    expect(e.rng.next()).toBe(boosted.rng.next());
  });

  it('allows mixed drag and tap, including exact screen-space boundaries, independent of the camera', () => {
    const e = run();
    const caught: string[] = [];
    e.events.on('airdrop:caught', p => caught.push(p.color + ':' + p.source));
    e.rewardDrops.commit(batch('mixed', 3));
    const [a, b, c] = e.airdrops.filter(d => d.source === 'spire');
    e.beginDragFromAirdrop(a.id, 0, 0);
    e.cameraX += 120;
    e.updateDrag(12, 0);
    advance(e, 15);
    expect(e.endDrag()).toBe(true);
    e.beginDragFromAirdrop(b.id, 0, 0);
    e.updateDrag(13, 0);
    e.updateDrag(0, 0);
    expect(e.endDrag()).toBe(false);
    e.beginDragFromAirdrop(b.id, 0, 0);
    advance(e, 16);
    expect(e.endDrag()).toBe(false);
    e.beginDragFromAirdrop(c.id);
    const p = e.serpent.getGapPoint(1);
    e.updateDrag(120, 30, p.x, p.y);
    expect(e.endDrag()).toBe(true);
    expect(caught).toEqual(['purple:spire', 'purple:spire']);
    expect(e.tapAirdrop(c.id)).toBe(false);
  });

  it('measures tap tolerance in screen pixels even on a scaled portrait viewport', () => {
    const e = run();
    e.setViewport(748, 1520, 374, 760);
    const [a, b] = e.airdrops;
    e.beginDragFromAirdrop(a.id, 0, 0);
    e.updateDrag(24, 0);
    expect(e.endDrag()).toBe(true);
    e.beginDragFromAirdrop(b.id, 0, 0);
    e.updateDrag(25, 0);
    expect(e.endDrag()).toBe(false);
  });

  it('weights rare colors and gives exact showers for every tier', () => {
    for (const [roll, color] of [[0, 'orange'], [0.35, 'green'], [0.7, 'purple']] as const) {
      expect(rareCore({ next: () => roll }).color).toBe(color);
    }
    const rng = new SeededRng(231);
    for (let d = 1; d <= 100; d++) {
      const cores = bossCoreShower(d, rng);
      const expectedShieldTier = d >= 12 || (d >= 6 && d % 2 === 0) ? 2 : 1;
      expect(cores.pop()).toEqual({ color: 'shield', tier: expectedShieldTier });
      expect(cores).toHaveLength(d < 4 ? 3 : d < 7 ? 4 : d < 10 ? 5 : 6);
      expect(cores.map(c => c.tier)).toEqual([1, 1, 2, 2, 2, 2].slice(0, cores.length));
      for (const c of cores.slice(0, 4)) expect(['red', 'blue', 'yellow']).toContain(c.color);
      for (const c of cores.slice(4)) expect(['orange', 'green', 'purple']).toContain(c.color);
      if (d >= 10) expect(cores[4].color).not.toBe(cores[5].color);
    }
    // Odd D7 with an active ★2 shield pair upgrades the Boss shield reward to ★2!
    expect(bossCoreShower(7, rng, true, true).at(-1)).toEqual({ color: 'shield', tier: 2 });
  });

  it('issues one batch only at dismantle completion across pause, revive and district reset', () => {
    const e = run();
    e.rewardDrops.commit(batch('keep', 6));
    const boss = e.combat.spawnBoss(1, e.serpent.headX, e.serpent.headY, undefined, false);
    for (const part of boss.bossParts!) e.combat.damageEnemy(boss.id, 999999, 1, boss.x + part.offsetX, boss.y + part.offsetY);
    advance(e, 70);
    e.phase = 'paused';
    advance(e, 150);
    expect(e.airdrops.some(d => d.source === 'boss')).toBe(false);
    e.phase = 'gameover';
    expect(e.reviveWithAd()).toBe(true);
    advance(e, 140);
    expect(e.district).toBe(2);
    expect(e.airdrops.filter(d => d.rewardBatchId === 'keep')).toHaveLength(6);
    expect([...e.airdrops, ...e.rewardQueue].filter(d => d.source === 'boss')).toHaveLength(4);
  });

  it('orders ultimate, chain, injured and ordinary triples, and requires opt-in for mixing', () => {
    const s = new SerpentSystem();
    const r = { color: 'red', tier: 1 } as const, gold = { color: 'red', tier: 2 } as const;
    const g = { color: 'green', tier: 1 } as const;
    s.reset([r, r, g, r, r]);
    s.segments[0].hp = s.segments[0].maxHp * 0.4;
    expect(s.findBestAutoDockSlot('red', 1)).toBe(5);
    s.segments[0].hp--;
    expect(s.findBestAutoDockSlot('red', 1)).toBe(2);
    s.reset([gold, gold, r, r, g, r, r]);
    s.segments[6].hp = 1;
    expect(s.findBestAutoDockSlot('red', 1)).toBe(4);
    s.reset([r, r, { color: 'yellow', tier: 2 }, g, r, r]);
    expect(s.findBestAutoDockSlot('red', 1, 'free_mix')).toBe(2);
    expect(s.findBestAutoDockSlot('red', 1, 'expand')).toBe(6);
    s.reset([r, g]);
    expect(s.findBestAutoDockSlot('red', 1, 'expand')).toBe(2);
    expect(s.findBestAutoDockSlot('red', 1, 'merge')).toBe(1);
    s.reset([r]);
    expect(s.findBestAutoDockSlot('blue', 1)).toBeNull();
    expect(s.findBestAutoDockSlot('blue', 1, 'free_mix')).toBe(1);
    expect(s.findBestAutoDockSlot('orange', 2)).toBe(1);
  });

  it('reserves the entire batch before notifying listeners and retries rejected overflow exactly once', () => {
    const e = run();
    const overflow = batch('retry', 1);
    let attempted = false;
    e.events.on('airdrop:spawned', d => {
      if (attempted || d.rewardBatchId !== 'full') return;
      attempted = true;
      expect(e.rewardDrops.commit(overflow)).toBe(false);
    });
    expect(e.rewardDrops.commit(batch('full', 32))).toBe(true);
    expect(attempted).toBe(true);
    expect(overflow.committed).toBe(false);
    e.tapAirdrop(e.airdrops.find(d => d.source === 'spire')!.id);
    expect(e.rewardDrops.commit(overflow)).toBe(true);
    expect(e.rewardDrops.commit(overflow)).toBe(false);
    expect(e.rewardQueue).toHaveLength(24);
  });

  it('takes a legal upgrade first at capacity and then resumes the blocked insertion', () => {
    const e = run();
    const seeds = Array.from({ length: 198 }, () => ({ color: 'green', tier: 3 } as const));
    e.serpent.reset([...seeds, { color: 'red', tier: 1 }, { color: 'red', tier: 1 }]);
    e.rewardDrops.commit({ id: 'cap', source: 'boss', committed: false,
      cores: [{ color: 'purple', tier: 2 }, { color: 'red', tier: 1 }] });
    expect(e.startQuickDockAll()).toBe(true);
    advance(e, 11);
    expect(e.serpent.segments).toHaveLength(199);
    expect(e.quickDockActive).toBe(true);
    advance(e, 11);
    expect(e.serpent.segments).toHaveLength(200);
    expect(e.quickDockActive).toBe(false);
    expect(e.airdrops.every(d => d.source === 'ambient')).toBe(true);
  });

  it('stagger-docks only the active rewards and cancels immediately for manual drag, pause, collapse or cap', () => {
    const e = run();
    e.rewardDrops.commit(batch('dock', 10));
    expect(e.startQuickDockAll()).toBe(true);
    advance(e, 10);
    expect(e.rewardQueue).toHaveLength(2);
    advance(e, 1);
    expect(e.rewardQueue).toHaveLength(1);
    advance(e, 11);
    expect(e.rewardQueue).toHaveLength(0);
    e.beginDragFromAirdrop(e.airdrops[0].id);
    expect(e.quickDockActive).toBe(false);
    e.cancelDrag();
    e.startQuickDockAll();
    e.phase = 'paused';
    e.phase = 'playing';
    expect(e.quickDockActive).toBe(false);
    e.serpent.reset(Array.from({ length: 200 }, () => ({ color: 'green', tier: 3 })));
    expect(e.startQuickDockAll()).toBe(false);
    e.serpent.reset();
    e.startQuickDockAll();
    e.serpent.headCoreHp = 0;
    advance(e, 1);
    expect(e.quickDockActive).toBe(false);
    expect(e.rewardDrops.ambientCount).toBe(2);
  });
});
