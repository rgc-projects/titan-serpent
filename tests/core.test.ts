import { describe, expect, it } from 'vitest';
import { isOnRoad, ROUNDABOUTS } from '../src/core/data/cityLayout';
import { getColorRecipeHint, getWeaponSpec, TIER_SEGMENT_HP } from '../src/core/data/weapons';
import { battlefieldViewport } from '../src/shells/viewport';
import { GameEngine } from '../src/core/GameEngine';
import { createDefaultSave, migrateGameSave } from '../src/core/save';
import { MAX_SEGMENTS, SerpentSystem } from '../src/core/systems/SerpentSystem';
import { CITY_BOUNDS, WORLD_HEIGHT, WORLD_WIDTH } from '../src/core/types';

describe('V10 Titan Serpent', () => {
  it('maintains smooth distance-sampled trail spacing while turning in 360° open city', () => {
    const serpent = new SerpentSystem(undefined, [
      { color: 'red', tier: 1 },
      { color: 'yellow', tier: 2 },
      { color: 'blue', tier: 3 },
    ]);
    for (let i = 0; i < 120; i += 1) {
      const a = i * 0.05;
      serpent.update(1 / 60, {
        steerTarget: null,
        steerDir: { x: Math.cos(a), y: Math.sin(a) },
      });
    }
    expect(serpent.headX).toBeGreaterThanOrEqual(CITY_BOUNDS.left);
    expect(serpent.headX).toBeLessThanOrEqual(CITY_BOUNDS.right);
    expect(serpent.headY).toBeGreaterThanOrEqual(CITY_BOUNDS.top);
    expect(serpent.headY).toBeLessThanOrEqual(CITY_BOUNDS.bottom);

    const headToFirst = Math.hypot(serpent.headX - serpent.segments[0].x, serpent.headY - serpent.segments[0].y);
    expect(headToFirst).toBeGreaterThan(43);
    expect(headToFirst).toBeLessThanOrEqual(47.01);
    const firstToSecond = Math.hypot(serpent.segments[0].x - serpent.segments[1].x, serpent.segments[0].y - serpent.segments[1].y);
    expect(firstToSecond).toBeGreaterThan(40);
    expect(firstToSecond).toBeLessThanOrEqual(44.01);
  });

  it('resolves triple upgrades, hybrid mixing, and matching merge previews accurately', () => {
    const serpent = new SerpentSystem(undefined, [
      { color: 'red', tier: 1 },
      { color: 'red', tier: 1 },
    ]);
    const gap = serpent.getGapPoint(2);
    const preview = serpent.previewInsertion(gap.x, gap.y, 'red', 1);
    expect(preview?.kind).toBe('upgrade');
    expect(preview?.resultColor).toBe('red');
    expect(preview?.resultTier).toBe(2);

    const res = serpent.insertCore(2, 'red', 1, gap.x, gap.y);
    expect(res.merged).toBe(1);
    expect(serpent.segments).toHaveLength(1);
    expect(serpent.segments[0].tier).toBe(2);
    expect(serpent.segments[0].radius).toBe(26);

    serpent.colorMixUnlocked = true;
    serpent.reset([{ color: 'red', tier: 1 }]);
    const mixRes = serpent.insertCore(1, 'yellow', 1);
    expect(mixRes.mixed).toBe(1);
    expect(serpent.segments[0].color).toBe('orange');
  });

  it('decays destroyed building collapseTimer cleanly to 0 with zero lingering shake', () => {
    const engine = new GameEngine();
    engine.startRun(42);
    const b = engine.combat.buildings[0];
    expect(b).toBeDefined();
    engine.combat.damageBuilding(b.id, b.maxHp + 50, 1);
    expect(b.destroyed).toBe(true);
    expect(b.collapseTimer).toBeGreaterThan(0);

    for (let i = 0; i < 40; i += 1) engine.update(1 / 60);
    expect(b.collapseTimer).toBe(0);
  });

  it('gives Blue Shield and Green Repair dedicated support roles (zero gun projectiles)', () => {
    const engine = new GameEngine();
    engine.startRun(101);
    engine.serpent.reset([
      { color: 'blue', tier: 2 },
      { color: 'green', tier: 2 },
    ]);
    engine.serpent.segments[0].hp = 40;
    engine.serpent.segments[0].fireCooldown = 0;
    engine.serpent.segments[1].fireCooldown = 0;
    engine.combat.projectiles = [];

    engine.update(1 / 60);

    expect(engine.combat.projectiles.filter((p) => p.fromPlayer)).toHaveLength(0);
    expect(engine.serpent.segments[0].shieldHp).toBeGreaterThan(0);
    expect(engine.serpent.segments[0].hp).toBeGreaterThan(40);
  });

  it('supports parabolic Core Grenade fling onto enemies and safe restore on blank ground', () => {
    const engine = new GameEngine();
    engine.startRun(202);
    engine.setViewport(1280, 760);
    engine.combat.buildings = [];
    engine.combat.enemies = [];

    // 1. Pulling a healthy segment onto empty ground restores it safely
    const seg0 = engine.serpent.segments[0];
    const s0 = engine.worldToScreen(seg0.x, seg0.y);
    expect(engine.beginDragFromSegment(seg0.id, s0.x, s0.y)).toBe(true);
    const blankScreen = engine.worldToScreen(seg0.x + 220, seg0.y + 220);
    engine.updateDrag(blankScreen.x, blankScreen.y, seg0.x + 220, seg0.y + 220);
    expect(engine.endDrag()).toBe(false);
    expect(engine.serpent.segments).toHaveLength(5);

    // 2. Pulling onto an enemy launches a CoreGrenade that explodes and damages it
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, undefined, false);
    boss.x = seg0.x + 180;
    boss.y = seg0.y;
    const hpBefore = boss.hp;
    const seg1 = engine.serpent.segments[0];
    expect(engine.beginDragFromSegment(seg1.id, s0.x, s0.y)).toBe(true);
    engine.updateDrag(0, 0, boss.x, boss.y);
    expect(engine.endDrag()).toBe(true);
    expect(engine.combat.grenades).toHaveLength(1);
    for (let i = 0; i < 30; i += 1) engine.update(1 / 60);
    expect(engine.combat.grenades).toHaveLength(0);
    expect(boss.hp).toBeLessThan(hpBefore);
  });

  it('spawns multi-part Boss Dreadnoughts and advances district when all parts are destroyed', () => {
    const engine = new GameEngine();
    engine.startRun(303);
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, undefined, false);
    expect(boss.bossParts).toHaveLength(4);
    expect(engine.district).toBe(1);

    let cleared = 0;
    engine.events.on('district:cleared', () => { cleared += 1; });

    for (const part of boss.bossParts ?? []) {
      engine.combat.damageEnemy(boss.id, part.maxHp + 10, 1, boss.x + part.offsetX, boss.y + part.offsetY);
    }
    expect(engine.combat.dyingBoss).not.toBeNull();
    // Tick through the 2.15s Flagship Meltdown & Boss Loot Piñata sequence!
    for (let i = 0; i < 150; i += 1) engine.update(1 / 60);
    expect(cleared).toBe(1);
    expect(engine.district).toBe(2);
    expect(engine.destruction).toBe(0);
    expect(engine.airdrops.some((d) => d.golden && d.tier === 2)).toBe(true);
  });

  it('runs drifting thruster airdrops, head dragonfire breath, and V1 save compatibility', () => {
    const engine = new GameEngine();
    engine.startRun(404);
    const drop = engine.spawnBattlefieldAirdrop(WORLD_WIDTH * 0.5 + 320, WORLD_HEIGHT * 0.5, 'blue');
    expect(drop.phase).toBe('descending');
    expect(drop.dropHeight).toBeGreaterThan(0);

    for (let i = 0; i < 120; i += 1) engine.update(1 / 60);
    expect(drop.phase).toBe('landed');

    // Frontal head breath activates when an enemy sits directly ahead and opens the articulated jaws wide
    engine.serpent.headBreathCooldown = 0;
    engine.serpent.headBreathActive = 0;
    engine.serpent.headBreathCharge = 0;
    const b = engine.combat.buildings.find((item) => !item.destroyed);
    if (b) {
      b.x = engine.serpent.headX + Math.cos(engine.serpent.headAngle) * 180;
      b.y = engine.serpent.headY + Math.sin(engine.serpent.headAngle) * 180;
    }
    for (let i = 0; i < 25; i += 1) engine.update(1 / 60);
    expect(engine.serpent.headBreathActive).toBeGreaterThan(0);
    expect(engine.serpent.headJawOpen).toBeGreaterThan(0.65);

    // V1 save migration keeps controlMode intact
    const migrated = migrateGameSave({ ...createDefaultSave(), coins: 777, controlMode: 'manual' });
    expect(migrated.coins).toBe(777);
    expect(migrated.controlMode).toBe('manual');
  });
});

describe('V10 battlefield invariants', () => {
  it('uses identical wide-angle projections in both shells', () => {
    expect(battlefieldViewport(1)).toEqual({ width: 1200, height: 920 });
    expect(battlefieldViewport(1.5)).toEqual({ width: 1380, height: 920 });
    expect(battlefieldViewport(2.3)).toEqual({ width: 1680, height: 920 });
    expect(battlefieldViewport(0.5)).toEqual({ width: 748, height: 1496 });
    expect(battlefieldViewport(0.9)).toEqual({ width: 748, height: 920 });
  });

  it('restores the ten-pod showcase on home and starts clean with two reachable drops', () => {
    const e = new GameEngine();
    const colors = ['red', 'orange', 'yellow', 'blue', 'green', 'purple', 'red', 'orange', 'blue', 'yellow'];
    expect(e.serpent.segments.map(s => s.color)).toEqual(colors);
    e.setViewport(680, 1360);
    e.startRun(7);
    expect(e.serpent.headRadius).toBe(29);
    expect(e.serpent.segments.map(s => s.color)).toEqual(['red', 'red', 'orange', 'green', 'blue']);
    expect(e.colorMixUnlocked).toBe(true);
    expect(e.airdrops).toHaveLength(2);
    for (const d of e.airdrops) {
      const p = e.worldToScreen(d.x, d.y);
      expect(p.x).toBeGreaterThan(42);
      expect(p.x).toBeLessThan(638);
      expect(e.findAirdropAt(d.x, d.y)?.id).toBe(d.id);
    }
    expect(e.serpent.findSegmentAt(e.serpent.segments[3].x, e.serpent.segments[3].y)?.index).toBe(3);
    e.showTitle();
    expect(e.serpent.segments.map(s => s.color)).toEqual(colors);
    expect(e.airdrops).toHaveLength(0);
  });

  it('consumes a hovering core exactly once on a normal snap and preserves the tray API', () => {
    const e = new GameEngine();
    e.startRun(11);
    const d = e.airdrops[0];
    expect(d.color).toBe('red');
    const p = e.worldToScreen(d.x, d.y);
    expect(e.beginDragFromAirdrop(d.id, p.x, p.y)).toBe(true);
    expect(e.timeScale).toBe(0.18);
    // Inserting Red between the opening Red+Red immediately previews & triggers ★2 Red Missile!
    const gap = e.serpent.getGapPoint(1);
    const dest = e.worldToScreen(gap.x, gap.y);
    e.updateDrag(dest.x, dest.y);
    e.update(1 / 60);
    expect(e.drag?.preview?.insertIndex).toBe(1);
    expect(e.drag?.preview?.kind).toBe('upgrade');
    expect(e.drag?.preview?.label).toContain('★2');
    expect(e.drag?.preview?.detail).toContain('×3.2');
    expect(e.endDrag()).toBe(true);
    expect(e.endDrag()).toBe(false);
    expect(e.timeScale).toBe(1);
    expect(e.airdrops.some(a => a.id === d.id)).toBe(false);
    expect(e.serpent.segments).toHaveLength(4);
    expect(e.serpent.segments[0].tier).toBe(2);
    expect(e.beginDragFromTray(1)).toBe(true);
    const tailGap = e.serpent.getGapPoint(2);
    const tailDest = e.worldToScreen(tailGap.x, tailGap.y);
    e.updateDrag(tailDest.x, tailDest.y);
    expect(e.endDrag()).toBe(true);
    expect(e.tray[1].cooldown).toBeGreaterThan(0);
  });

  it('restores detached armor when a pointer or touch is cancelled', () => {
    const e = new GameEngine();
    e.startRun(5);
    const segment = e.serpent.segments[2];
    e.beginDragFromSegment(segment.id, 0, 0);
    e.updateDrag(10, 10);
    e.cancelDrag();
    expect(e.serpent.segments[2]).toBe(segment);
    expect(e.timeScale).toBe(1);
    expect(e.drag).toBeNull();
    expect(e.combat.grenades).toHaveLength(0);
  });

  it('awards energy once and displays the exact earned value on the battlefield', () => {
    const e = new GameEngine();
    e.startRun(104);
    const b = e.combat.buildings[0];
    e.combat.damageBuilding(b.id, b.hp);
    e.combat.damageBuilding(b.id, 999);
    const labels = e.combat.vfx.filter(f => f.kind === 'floating_text');
    expect(labels).toHaveLength(1);
    expect(e.score).toBeGreaterThan(0);
    expect(labels[0].text).toBe('+' + e.score.toLocaleString('en-US'));
  });

  it('scales trail dynamically up to the 200-segment safety cap without losing rejected drops or blocking valid merges', () => {
    const e = new GameEngine();
    e.startRun(1);
    expect(MAX_SEGMENTS).toBe(200);
    e.serpent.reset(Array.from({ length: MAX_SEGMENTS }, () => ({ color: 'blue', tier: 3 })));
    expect(e.serpent.segments[MAX_SEGMENTS - 1].radius).toBe(32);
    const tail = e.serpent.segments[MAX_SEGMENTS - 1], prev = e.serpent.segments[MAX_SEGMENTS - 2];
    expect(Math.hypot(tail.x - prev.x, tail.y - prev.y)).toBeGreaterThan(55);
    expect(e.serpent.previewInsertion(tail.x, tail.y, 'red', 1)).toBeNull();
    e.beginDragFromAirdrop(e.airdrops[0].id);
    expect(e.endDrag()).toBe(false);
    expect(e.airdrops).toHaveLength(2);
    e.serpent.reset([...e.serpent.segments.slice(0, MAX_SEGMENTS - 2), { color: 'red', tier: 1 }, { color: 'red', tier: 1 }]);
    expect(e.serpent.insertCore(MAX_SEGMENTS, 'red', 1).merged).toBe(1);
    expect(e.serpent.segments).toHaveLength(MAX_SEGMENTS - 1);
  });

  it('drifts smoothly and paces supply drops at 7.82–8.6 seconds up to a clean cap of three', () => {
    for (const level of [0, 8]) {
      const e = new GameEngine();
      e.upgrades.supply = level;
      e.startRun(2);
      e.serpent.reset([]);
      e.combat.buildings = [];
      e.combat.carriers = [];
      e.combat.enemies = [];
      e.setControlMode('manual');
      e.setViewport(2400, 2400);
      const d = e.airdrops[0], x = d.x;
      const expectedSec = level ? 7.82 : 8.6;
      expect(e.dropInterval()).toBeCloseTo(expectedSec, 2);
      const frames = Math.round(expectedSec * 60);
      for (let i = 0; i < frames - 1; i++) e.update(1 / 60);
      expect(d.x).not.toBe(x);
      expect(e.airdrops).toHaveLength(2);
      e.update(2 / 60);
      expect(e.airdrops).toHaveLength(3);
      for (let i = 0; i < 6; i++) e.spawnBattlefieldAirdrop();
      expect(e.airdrops).toHaveLength(3);
    }
  });

  it('escorts alongside the moving serpent without vanishing off-screen and repels clear of long body & Boss', () => {
    const e = new GameEngine();
    e.startRun(31);
    e.combat.buildings = [];
    e.combat.enemies = [];
    e.setControlMode('manual');
    e.setViewport(1280, 800);
    e.airdrops = [];

    // Spawn a drop far behind the serpent -> must catch up smoothly instead of disappearing!
    const farDrop = e.spawnBattlefieldAirdrop(e.serpent.headX - 580, e.serpent.headY, 'red');
    farDrop.x = Math.max(120, e.serpent.headX - 580);
    const initialDist = Math.hypot(farDrop.x - e.serpent.headX, farDrop.y - e.serpent.headY);
    for (let i = 0; i < 90; i += 1) e.update(1 / 60);
    expect(e.airdrops.some((d) => d.id === farDrop.id)).toBe(true);
    const afterDist = Math.hypot(farDrop.x - e.serpent.headX, farDrop.y - e.serpent.headY);
    expect(afterDist).toBeLessThan(initialDist - 120);

    // Place a drop directly on top of a serpent segment -> anti-occlusion pushes it clear!
    const seg = e.serpent.segments[2];
    const buried = e.spawnBattlefieldAirdrop(seg.x, seg.y, 'blue');
    buried.x = seg.x;
    buried.y = seg.y;
    for (let i = 0; i < 45; i += 1) e.update(1 / 60);
    expect(Math.hypot(buried.x - seg.x, buried.y - seg.y)).toBeGreaterThan(55);
  });

  it('enforces superlinear merge power scaling and transparent recipe guidance', () => {
    const red1 = getWeaponSpec('red', 1);
    const red2 = getWeaponSpec('red', 2);
    const red3 = getWeaponSpec('red', 3);
    const yellow1 = getWeaponSpec('yellow', 1);
    const orange1 = getWeaponSpec('orange', 1);
    const purple1 = getWeaponSpec('purple', 1);
    const green1 = getWeaponSpec('green', 1);

    // 3x Tier-1 -> Tier-2 beats 3.0x DPS; 3x Tier-2 -> Tier-3 also stays strictly superlinear (> 3.0x Tier-2)!
    const dps = (s: { damage: number; cooldown: number }) => s.damage / s.cooldown;
    expect(dps(red2) / dps(red1)).toBeGreaterThan(3.0);
    expect(dps(red3) / dps(red2)).toBeGreaterThan(3.0);
    expect(dps(getWeaponSpec('yellow', 3)) / dps(getWeaponSpec('yellow', 2))).toBeGreaterThan(3.0);
    expect(dps(getWeaponSpec('orange', 3)) / dps(getWeaponSpec('orange', 2))).toBeGreaterThan(3.0);
    expect(dps(getWeaponSpec('purple', 3)) / dps(getWeaponSpec('purple', 2))).toBeGreaterThan(3.0);
    expect(TIER_SEGMENT_HP[2]).toBeGreaterThan(TIER_SEGMENT_HP[1] * 2);
    expect(TIER_SEGMENT_HP[3]).toBeGreaterThan(TIER_SEGMENT_HP[1] * 4);

    // Mixed weapons strictly exceed sum of raw primaries + bring role bonuses
    const blue1 = getWeaponSpec('blue', 1);
    expect(dps(orange1) + orange1.burnDps).toBeGreaterThan(dps(red1) + dps(yellow1));
    expect(dps(purple1) * purple1.bossArmorBonus).toBeGreaterThan(dps(red1) * 2);
    // Blue-derived mixes (Green & Purple) retain a weaker shield than pure Blue barrier!
    expect(green1.emergencyShield).toBeGreaterThan(0);
    expect(green1.emergencyShield).toBeLessThan(blue1.shieldHp);
    expect(purple1.emergencyShield).toBeGreaterThan(0);
    expect(purple1.emergencyShield).toBeLessThan(blue1.shieldHp);

    // Live combat verification: Green grants light shield even at full HP; Purple self-shields on laser fire
    const sim = new GameEngine();
    sim.startRun(314);
    sim.combat.buildings = [];
    sim.serpent.reset([{ color: 'green', tier: 1 }, { color: 'purple', tier: 1 }]);
    sim.serpent.segments[0].fireCooldown = 0;
    sim.serpent.segments[1].fireCooldown = 0;
    sim.combat.spawnEnemy('tank', sim.serpent.headX + 200, sim.serpent.headY, sim.serpent);
    sim.update(1 / 60);
    expect(sim.serpent.segments[0].shieldHp).toBe(green1.emergencyShield);
    expect(sim.serpent.segments[1].shieldHp).toBe(purple1.emergencyShield);

    // Every primary color exposes explicit recipe hints
    expect(getColorRecipeHint('red', 1)).toContain('+黄→橙·烈焰');
    expect(getColorRecipeHint('yellow', 1)).toContain('+蓝→绿·修复');
    expect(getColorRecipeHint('blue', 1)).toContain('+红→紫·激光');
  });

  it('plays ceremonial insert fly-in and multi-participant spiral fusion rituals cleanly', () => {
    const e = new GameEngine();
    e.startRun(88);
    e.combat.buildings = [];
    e.combat.enemies = [];

    // 1. Pure insertion creates a fly-in ritual from drop point and bursts at 0.13s
    const insertGap = e.serpent.getGapPoint(2);
    e.serpent.insertCore(2, 'orange', 1, insertGap.x + 140, insertGap.y - 80);
    expect(e.combat.rituals).toHaveLength(1);
    const ins = e.combat.rituals[0];
    expect(ins.kind).toBe('insert');
    expect(ins.participants).toHaveLength(1);
    expect(ins.burstFired).toBe(false);
    for (let i = 0; i < 10; i += 1) e.update(1 / 60);
    expect(ins.burstFired).toBe(true);
    for (let i = 0; i < 20; i += 1) e.update(1 / 60);
    expect(e.combat.rituals).toHaveLength(0);

    // 2. Triple-upgrade captures all 3 spine-anchored participants, compresses over 0.26s, then fires forge burst
    const gap0 = e.serpent.getGapPoint(1);
    e.serpent.insertCore(1, 'red', 1, gap0.x + 120, gap0.y - 60);
    const upg = e.combat.rituals.find((r) => r.kind === 'upgrade');
    expect(upg).toBeDefined();
    expect(upg?.participants).toHaveLength(3);
    expect(upg?.participants.every((p) => typeof p.spineDistance === 'number')).toBe(true);
    expect(upg?.burstFired).toBe(false);
    for (let i = 0; i < 18; i += 1) e.update(1 / 60);
    expect(upg?.burstFired).toBe(true);

    // 3. Color mix captures both source primaries (yellow + blue -> green)
    const tailGap = e.serpent.getGapPoint(e.serpent.segments.length);
    e.serpent.insertCore(e.serpent.segments.length, 'yellow', 1, tailGap.x + 90, tailGap.y);
    const mix = e.combat.rituals.find((r) => r.kind === 'mix');
    expect(mix).toBeDefined();
    expect(mix?.participants).toHaveLength(2);
    expect(mix?.resultColor).toBe('green');
  });

  it('prevents piercing multi-hit bugs, inherits armor HP on merges, smart-snaps when full, and parts spine smoothly', () => {
    const e = new GameEngine();
    // 1. Permanent upgrade purchase works cleanly & never crashes on invalid key
    const coinsAfter = e.purchaseMetaUpgrade('armor', 500);
    expect(coinsAfter).toBeLessThan(500);
    expect(e.upgrades.armor).toBe(1);
    expect(e.purchaseMetaUpgrade('invalid' as never, 500)).toBe(500);

    // 2. Permanent armor HP multiplier is inherited by newly created/merged segments
    e.upgrades.armor = 8;
    e.startRun(77);
    const gapRed = e.serpent.getGapPoint(1);
    e.serpent.insertCore(1, 'red', 1, gapRed.x, gapRed.y);
    expect(e.serpent.segments[0].tier).toBe(2);
    expect(e.serpent.segments[0].maxHp).toBe(Math.round(TIER_SEGMENT_HP[2] * 1.32));

    // 3. Piercing projectiles only damage each enemy ONCE (no 60Hz multi-frame double-hit!)
    e.combat.buildings = [];
    e.combat.enemies = [];
    e.combat.projectiles = [];
    const boss = e.combat.spawnBoss(1, e.serpent.headX, e.serpent.headY, undefined, false);
    boss.x = 1850;
    boss.y = 1850;
    const hpBefore = boss.hp;
    e.combat.projectiles.push({
      id: 99999, fromPlayer: true, color: 'yellow', kind: 'bullet',
      x: 1770, y: 1850, vx: 600, vy: 0, radius: 6, damage: 46,
      splashRadius: 0, pierceLeft: 3, hitEnemyIds: [], ttl: 1, maxTtl: 1,
    });
    e.serpent.reset([]);
    for (let i = 0; i < 25; i += 1) e.update(1 / 60);
    expect(hpBefore - boss.hp).toBe(46);

    // 4. Full-cap 200/200 snake automatically skips non-merging nearest gap and locks onto nearby legal merge gap
    e.startRun(78);
    e.serpent.reset([
      ...Array.from({ length: MAX_SEGMENTS - 2 }, () => ({ color: 'orange' as const, tier: 3 as const })),
      { color: 'red', tier: 1 },
      { color: 'red', tier: 1 },
    ]);
    const nonMergeGap = e.serpent.getGapPoint(MAX_SEGMENTS - 3);
    const smartPrev = e.serpent.previewInsertion(nonMergeGap.x, nonMergeGap.y, 'red', 1, undefined, 240);
    expect(smartPrev).not.toBeNull();
    expect(smartPrev?.kind).toBe('upgrade');

    // 5. Physical spine parting opens a real >=35px gap in ~150ms even during 0.18x drag slow-mo!
    e.startRun(79);
    const dBefore = Math.hypot(
      e.serpent.segments[1].x - e.serpent.segments[2].x,
      e.serpent.segments[1].y - e.serpent.segments[2].y,
    );
    const drop = e.airdrops[0];
    const g2 = e.serpent.getGapPoint(2);
    const s2 = e.worldToScreen(g2.x, g2.y);
    e.beginDragFromAirdrop(drop.id, s2.x, s2.y);
    e.updateDrag(s2.x, s2.y);
    for (let i = 0; i < 10; i += 1) e.update(1 / 60);
    const dAfter = Math.hypot(
      e.serpent.segments[1].x - e.serpent.segments[2].x,
      e.serpent.segments[1].y - e.serpent.segments[2].y,
    );
    expect(dAfter - dBefore).toBeGreaterThan(32);
    e.cancelDrag();
  });

  it('adapts magnetic snap & far-range recommendation guides across portrait mobile and landscape aspect ratios', () => {
    const e = new GameEngine();
    // Portrait phone (748x1330): generous thumb-friendly snap (~262px) and far guide (~583px)
    e.setViewport(748, 1330);
    e.startRun(99);
    const pRadii = e.getDragRadii('airdrop');
    expect(pRadii.snapRadius).toBeGreaterThanOrEqual(240);
    expect(pRadii.guideRadius).toBeGreaterThan(500);

    // Dragging an airdrop 165px away (like mid-screen near snake) actively locks onto the nearest slot!
    const drop = e.airdrops[0]; // red
    const gap = e.serpent.getGapPoint(1);
    expect(e.beginDragFromAirdrop(drop.id, 0, 0)).toBe(true);
    e.updateDrag(0, 0, gap.x + 165, gap.y);
    expect(e.drag?.preview).not.toBeNull();
    expect(e.drag?.snapIndex).not.toBeNull();

    // Dragging farther away to the left (360px from all gaps) activates far-range recommended merge guide
    e.updateDrag(0, 0, gap.x - 360, gap.y);
    expect(e.drag?.preview).toBeNull();
    expect(e.drag?.guide).not.toBeNull();
    expect(e.drag?.guide?.kind).toBe('upgrade'); // recommends completing red×3!
    e.cancelDrag();

    // Landscape desktop (1380x920): balanced snap (~221px) and clean segment grenade fling clearance (<150px)
    e.setViewport(1380, 920);
    const lAir = e.getDragRadii('airdrop');
    const lSeg = e.getDragRadii('segment');
    expect(lAir.snapRadius).toBeGreaterThanOrEqual(210);
    expect(lSeg.snapRadius).toBeLessThan(150);
  });

  it('keeps entire lots off the road network, reserves islands and follows curved lanes', () => {
    const e = new GameEngine();
    e.startRun(71);
    for (const ring of ROUNDABOUTS) expect(isOnRoad(ring.x, ring.y)).toBe(true);
    expect(e.combat.buildings.length).toBeGreaterThan(32);
    for (const b of e.combat.buildings) {
      expect(isOnRoad(b.x, b.y, Math.hypot(b.w, b.h) / 2)).toBe(false);
    }
    const angles = e.combat.carriers.map(c => c.angle);
    for (let i = 0; i < 180; i++) {
      e.update(1 / 60);
      if (i % 30 === 0) for (const c of e.combat.carriers) expect(isOnRoad(c.x, c.y)).toBe(true);
    }
    expect(e.combat.carriers.some((c, i) => Math.abs(c.angle - angles[i]) > 0.3)).toBe(true);
  });

  it('spawns tactical squads, Boom Truck chain blasts, Elite golden ★2 drops, and all 3 articulated Boss archetypes with laser_sweep', () => {
    const e = new GameEngine();
    e.startRun(515);
    e.combat.buildings = [];
    e.airdrops = [];

    // 1. Boom Truck chain-detonates and damages nearby enemies when shot down
    const truck = e.combat.spawnEnemy('boom_truck', 1600, 1600, e.serpent);
    const nearby = e.combat.spawnEnemy('humvee', 1650, 1600, e.serpent);
    e.combat.damageEnemy(truck.id, 999);
    expect(e.combat.enemies.find((u) => u.id === nearby.id)).toBeUndefined();

    // 2. Killing an Elite Heavy Mech guarantees a Golden ★2 Airdrop!
    const mech = e.combat.spawnEnemy('heavy_mech', 1500, 1500, e.serpent);
    expect(mech.elite).toBe(true);
    e.combat.damageEnemy(mech.id, 9999);
    expect(e.airdrops.some((d) => d.tier === 2 && d.golden)).toBe(true);

    // 3. Districts 1 / 2 / 3 cycle through Dreadnought -> Helicarrier -> Kaiju Mech
    const b1 = e.combat.spawnBoss(1, e.serpent.headX, e.serpent.headY);
    expect(b1.bossArchetype).toBe('dreadnought');
    e.combat.enemies = [];
    const b2 = e.combat.spawnBoss(2, e.serpent.headX, e.serpent.headY);
    expect(b2.bossArchetype).toBe('helicarrier');
    expect(b2.bossParts?.some((p) => p.key === 'flight_deck')).toBe(true);
    // Helicarrier triggers a real rotating laser_sweep danger zone!
    b2.specialCooldown = 0.01;
    e.serpent.reset([]);
    for (let i = 0; i < 10; i += 1) e.update(1 / 60);
    expect(e.combat.dangerZones.some((z) => z.kind === 'laser_sweep')).toBe(true);

    e.combat.enemies = [];
    e.combat.dangerZones = [];
    const b3 = e.combat.spawnBoss(3, e.serpent.headX, e.serpent.headY);
    expect(b3.bossArchetype).toBe('kaiju_mech');
    expect(b3.bossParts?.some((p) => p.key === 'left_claw')).toBe(true);
    b3.specialCooldown = 0.01;
    for (let i = 0; i < 10; i += 1) e.update(1 / 60);
    expect(e.combat.dangerZones.some((z) => z.kind === 'mech_slam')).toBe(true);
  });
});
