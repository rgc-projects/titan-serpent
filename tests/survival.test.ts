import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { getDifficultyConfig } from '../src/core/data/difficulty';
import { computeHeadBaseHp, gutsMultiplier } from '../src/core/data/survival';

function battle() {
  const e = new GameEngine();
  e.devRules = { autoSpawn: false, autoBoss: false, playerWeapons: false };
  e.startRun(7);
  e.combat.buildings = [];
  return e;
}

function advance(e: GameEngine, frames: number) {
  for (let i = 0; i < frames; i++) e.update(1 / 60);
}

describe('structural survival', () => {
  it('preserves fractional HP through mass changes, including a detached pod during combat', () => {
    const e = battle(), s = e.serpent;
    expect(s.headBaseHp).toBe(227);
    expect(s.headCoreMaxHp).toBe(254);
    s.headCoreHp = s.headCoreMaxHp * 0.001;
    const check = (mass: number) => {
      expect(s.headBaseHp).toBe(Math.round(180 + 360 * (1 - Math.exp(-mass / 36))));
      expect(s.headCoreHp / s.headCoreMaxHp).toBeCloseTo(0.001, 12);
    };
    s.insertCore(1, 'red', 1);
    check(5);
    s.insertCore(1, 'yellow', 2);
    check(5);
    s.insertCore(0, 'green', 3);
    check(9);
    s.detachSegment(0);
    check(9);
    const first = s.segments[1];
    first.hp = 1;
    s.damageSegment(first.id, 5);
    check(7);
    s.restoreDetachedSegment();
    check(7);
    s.detachSegment(0);
    s.clearDetachedSegment();
    check(3);
    s.setArmorMultiplier(1.32);
    e.activeSerpent = 'cyber';
    check(3);
    expect(s.headCoreMaxHp).toBe(Math.round(s.headBaseHp * 1.32 * 0.92));
    s.reset([]);
    check(0);
    expect(computeHeadBaseHp(Array(200).fill({ tier: 3 }))).toBe(540);
  });

  it('anchors both caps before armor, freezes on hitstop and scales the window with drag', () => {
    const e = battle(), s = e.serpent;
    s.setArmorMultiplier(1.32);
    s.reset();
    const seg = s.segments[0];
    const hit = () => {
      e['damageHead'](9999);
      s.damageSegment(seg.id, 9999);
    };
    hit();
    expect(s.headCoreMaxHp - s.headCoreHp).toBeCloseTo(227 * 0.28);
    expect(seg.maxHp - seg.hp).toBeCloseTo(90 * 0.28);
    e.hitstopTimer = 0.5;
    advance(e, 30);
    expect(e.combatTime).toBe(0);
    e.hitstopTimer = 0;
    e.timeScale = 0.18;
    advance(e, 100);
    expect(e.combatTime).toBeCloseTo(0.3);
    hit();
    expect(s.headCoreMaxHp - s.headCoreHp).toBeCloseTo(227 * 0.45);
    expect(seg.maxHp - seg.hp).toBeCloseTo(90 * 0.45);
    advance(e, 100);
    hit();
    expect(seg.maxHp - seg.hp).toBeCloseTo(90 * 0.73);
    expect(s.headCoreMaxHp - s.headCoreHp).toBeCloseTo(227 * 0.73);
  });

  it('scales before absorption and applies Guts to HP only', () => {
    const e = battle(), s = e.serpent;
    expect([0.51, 0.50, 0.25, 0.249].map(gutsMultiplier)).toEqual([1, 0.8, 0.8, 0.62]);
    s.headCoreHp = s.headCoreMaxHp / 2;
    s.headShieldTimer = 1;
    s.headShieldHp = 4;
    s.activateBoost();
    e['damageHead'](40, 2);
    expect(s.headShieldHp).toBe(0);
    expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp / 2 - (16 - 2) * 0.8);
    s.reset([]);
    const before = s.headCoreHp;
    e['damageHead'](10);
    expect(before - s.headCoreHp).toBeCloseTo(8);
  });

  it('protects a high-HP burst for 0.35s and keeps cooldown and emergency repair spent through revival', () => {
    const e = battle(), s = e.serpent;
    const burst = () => { e['damageHead'](500); e['damageHead'](500); };
    burst();
    advance(e, 36);
    burst();
    advance(e, 36);
    e['damageHead'](500);
    expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp * 0.15);
    expect(e.ospCooldown).toBe(18);
    expect(e.ospGrace).toBe(0.35);
    e['damageHead'](30);
    expect(s.headCoreHp).toBeCloseTo(s.headCoreMaxHp * 0.15);
    advance(e, 37);
    e.tech.repair = true;
    e['damageHead'](1);
    expect(s.headCoreHp / s.headCoreMaxHp).toBeCloseTo(0.33, 2);
    s.headCoreHp = 1;
    s.segments[0].hp = 10;
    e['damageHead'](10);
    const cooldown = e.ospCooldown;
    expect(e.serpentCollapseTimer).toBeGreaterThan(0);
    advance(e, 70);
    expect(e.phase).toBe('gameover');
    expect(e.reviveWithAd()).toBe(true);
    expect(e.ospCooldown).toBe(cooldown);
    expect(e.ospGrace).toBe(0);
    expect(e['headDamageHistory']).toHaveLength(0);
    expect(s.headCoreHp).toBe(s.headCoreMaxHp);
    expect(s.segments[0].hp).toBe(s.segments[0].maxHp);
    advance(e, 179);
    burst();
    s.damageSegment(s.segments[0].id, 999);
    expect(s.segments[0].hp).toBe(s.segments[0].maxHp);
    expect(s.headCoreHp).toBe(s.headCoreMaxHp);
    advance(e, 1);
    expect(s.reviveGrace).toBe(0);
    s.headCoreHp = 30;
    e['damageHead'](10);
    expect(s.headCoreHp).toBeCloseTo(30 - 8 * 0.62);
  });

  it('does not transfer lethal damage or rescue a low-HP start with emergency repair', () => {
    const e = battle(), s = e.serpent;
    e.tech.repair = true;
    s.headCoreHp = 1;
    e['damageHead'](100);
    expect(s.headCoreHp).toBe(0);
    expect(s.segments[0].hp).toBe(90);
    expect(e['emergencyRepairUsed']).toBe(false);
    expect(e.serpentCollapseTimer).toBeGreaterThan(0);
    s.healLowest(20, 5);
    expect(s.headCoreHp).toBe(0);
  });

  it('allows head repair before segment repair', () => {
    const s = battle().serpent;
    s.headCoreHp = 10;
    s.segments[0].hp = 5;
    s.healLowest(10, 2);
    expect(s.headRepairLock).toBe(0.5);
    expect(s.segments[0].repairLock).toBe(0.75);
    s.update(0.5);
    expect(s.healLowest(10, 2)).toHaveLength(1);
    expect(s.headCoreHp).toBe(30);
  });

  it('retains D12 and asymptotically caps damage at D48 with sector dips', () => {
    const damage = (d: number) => {
      const cfg = getDifficultyConfig(d);
      return [cfg.enemyDmgMult, cfg.bossDmgMult];
    };
    expect(damage(12)).toEqual([6.1, 4]);
    expect(damage(13)).toEqual([5.85, 3.87]);
    expect(damage(48)).toEqual([8.98, 5.8]);
    expect(damage(99)).toEqual(damage(48));
    expect(damage(49)).toEqual([8.35, 5.45]);
  });
});
