import { describe, expect, it } from 'vitest';
import {
  computeLongSerpentAdaptiveScales,
  computeScaledBossHp,
  getBossFormationPlan,
  getDifficultyConfig,
} from '../src/core/data/difficulty';
import { SeededRng } from '@rgc/game-kit/core';
import { GameEngine } from '../src/core/GameEngine';
import { createDefaultSave } from '../src/core/save';
import {
  hasSafeOrbitalCorridor,
  ORBITAL_BALANCE,
  ORBITAL_TOTAL_TELEGRAPH,
  pickOrbitalTargets,
  simulateEscapeTrajectories,
} from '../src/core/systems/OrbitalTargeting';
import { SerpentSystem } from '../src/core/systems/SerpentSystem';
import { activateDome } from '../src/core/systems/ShieldDomes';
import { CanvasUiRenderer } from '../src/render/CanvasUiRenderer';
import { SoundEngine } from '../src/render/SoundEngine';
import type { CoreTier, ThemeId } from '../src/core/types';

function makeSegments(count: number, tier: CoreTier) {
  return Array.from({ length: count }, () => ({ tier }));
}

describe('V2.6 Endless Scaling, Multi-Boss Fleet, Orbital Carryover & Severance', () => {
  it('keeps D1..D12 boss HP unchanged and accelerates D13..D15 endless catch-up cleanly', () => {
    const d12Easy = getDifficultyConfig(12, 'easy');
    const d12Normal = getDifficultyConfig(12, 'normal');
    expect(d12Easy.bossHp).toBe(138000);
    expect(d12Normal.bossHp).toBe(200100);

    const d15Normal = getDifficultyConfig(15, 'normal');
    // 138000 * 1.12^3 * 1.0 * 1.45 = ~281,100
    expect(d15Normal.bossHp).toBeGreaterThanOrEqual(275000);
    expect(d15Normal.bossHp).toBeLessThanOrEqual(290000);
  });

  it('scales Long-Serpent adaptive HP strictly for D13+ >35 high-star chains with 0% impact on <=35 or all-★1', () => {
    expect(computeLongSerpentAdaptiveScales(12, makeSegments(85, 3))).toEqual({
      bossHpScale: 1, enemyHpScale: 1, escortHpScale: 1,
    });
    expect(computeLongSerpentAdaptiveScales(15, makeSegments(35, 3))).toEqual({
      bossHpScale: 1, enemyHpScale: 1, escortHpScale: 1,
    });
    expect(computeLongSerpentAdaptiveScales(15, makeSegments(85, 1))).toEqual({
      bossHpScale: 1, enemyHpScale: 1, escortHpScale: 1,
    });

    const mixed85 = [
      ...makeSegments(38, 3),
      ...makeSegments(38, 2),
      ...makeSegments(9, 1),
    ];
    const hi = computeLongSerpentAdaptiveScales(15, mixed85);
    expect(hi.bossHpScale).toBeCloseTo(1.75, 2);
    expect(hi.enemyHpScale).toBeCloseTo(1.25, 2);
    expect(hi.escortHpScale).toBeCloseTo(1.15, 2);
  });

  it('caps deep-endless multi-Boss fleet HP relative to offense power so ★2 long builds never hit a brick wall', () => {
    const deepBase = getDifficultyConfig(48, 'hell').bossHp;
    const perBossWeak = computeScaledBossHp(deepBase, 3, 0.46, 1.4, 10000, 48);
    const perBossStrong = computeScaledBossHp(deepBase, 3, 0.46, 1.75, 42000, 48);
    expect(perBossWeak).toBeLessThan(perBossStrong);
    expect(perBossWeak * 3).toBeLessThanOrEqual(10000 * 60 + 300);
    expect(perBossStrong * 3).toBeLessThanOrEqual(42000 * 60 + 300);
  });

  it('produces valid 1/2/3-Boss formations (both same-type and mixed) across all 3 biomes', () => {
    const themes: ThemeId[] = ['industrial', 'cyber', 'alien'];
    for (const theme of themes) {
      expect(getBossFormationPlan(6, theme, 'dreadnought').archetypes.length).toBe(1);
      expect(getBossFormationPlan(9, theme, 'kaiju_mech').archetypes.length).toBe(2);
      expect(getBossFormationPlan(12, theme, 'kaiju_mech').archetypes.length).toBe(2);
      const d13 = getBossFormationPlan(13, theme, 'dreadnought');
      expect(d13.archetypes.length).toBe(2);
      expect(d13.archetypes[0]).toBe(d13.archetypes[1]); // Twin same-type!
      const d14 = getBossFormationPlan(14, theme, 'dreadnought');
      expect(d14.archetypes.length).toBe(2);
      expect(d14.archetypes[0]).not.toBe(d14.archetypes[1]); // Mixed duo!
      expect(getBossFormationPlan(18, theme, 'dreadnought').archetypes.length).toBe(3);
    }
  });

  it('spawns Multi-Boss formations separated >=320px, keeps battle active after first kill, and advances only after all Bosses die', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(2026);
    engine.district = 13;
    engine.combat.reset(13, undefined, 2026, 'industrial');

    const bosses = engine.combat.spawnBossFormation(
      13,
      engine.serpent.headX,
      engine.serpent.headY,
      engine.serpent,
      ['helicarrier', 'helicarrier'],
      false,
    );
    expect(bosses.length).toBe(2);
    expect(Math.hypot(bosses[0].x - bosses[1].x, bosses[0].y - bosses[1].y)).toBeGreaterThanOrEqual(319);
    expect(bosses[1].specialCooldown).toBeGreaterThan(bosses[0].specialCooldown ?? 0);

    const dyingEvents: Array<{ remainingBosses?: number }> = [];
    engine.events.on('boss:dying', (p) => dyingEvents.push(p));

    // Helper to destroy all parts of a multi-part Boss cleanly
    const destroyBoss = (bossId: number) => {
      for (let k = 0; k < 10; k += 1) {
        const b = engine.combat.enemies.find((e) => e.id === bossId);
        if (!b) break;
        engine.combat.damageEnemy(bossId, b.maxHp * 2, 1);
      }
    };

    // Kill Boss #1 -> MUST NOT advance district while Boss #2 lives!
    destroyBoss(bosses[0].id);
    expect(dyingEvents[0]?.remainingBosses).toBe(1);
    for (let i = 0; i < 150; i += 1) engine.update(1 / 60);
    expect(engine.district).toBe(13);
    expect(engine.combat.enemies.filter((e) => e.kind === 'boss').length).toBe(1);

    // Kill Boss #2 -> advances cleanly to D14 after dismantling completes!
    destroyBoss(bosses[1].id);
    expect(dyingEvents[1]?.remainingBosses).toBe(0);
    for (let i = 0; i < 160; i += 1) engine.update(1 / 60);
    expect(engine.district).toBe(14);
  });

  it('preserves in-flight orbital strikes seamlessly across Boss death and district transition', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false, playerInvincible: true };
    engine.startRun(777);
    engine.district = 6;
    engine.combat.reset(6, undefined, 777, 'industrial');
    const boss = engine.combat.spawnBoss(6, engine.serpent.headX, engine.serpent.headY, 'helicarrier', false, engine.serpent);

    // Trigger 3-beam orbital barrage while Boss is alive
    const strikes = engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(strikes.length).toBeGreaterThanOrEqual(1);
    const launchedCount = engine.combat.orbitalStrikes.length;

    // Kill all parts of Boss -> orbital strikes MUST NOT be cleared during death or upon advancing to D7!
    for (let k = 0; k < 10; k += 1) {
      if (!engine.combat.enemies.some((e) => e.id === boss.id)) break;
      engine.combat.damageEnemy(boss.id, boss.maxHp * 2, 1);
    }
    expect(engine.combat.orbitalStrikes.length).toBe(launchedCount);

    // Advance past 2.15s dyingBoss sequence -> enters D7 with orbital strikes STILL alive!
    for (let i = 0; i < 155; i += 1) engine.update(1 / 60);
    expect(engine.district).toBe(7);
    expect(engine.combat.orbitalStrikes.length).toBe(launchedCount);

    // Let carried-over strikes finish impacting in D7 (includes early-warning detectDuration + stagger + telegraph)!
    let impacts = 0;
    engine.events.on('orbital:impact', () => { impacts += 1; });
    for (let i = 0; i < 560; i += 1) engine.update(1 / 60);
    expect(impacts).toBe(launchedCount);

    // Starting a brand-new run MUST wipe orbital strikes cleanly
    engine.combat.triggerOrbitalStrike(engine.serpent);
    expect(engine.combat.orbitalStrikes.length).toBe(1);
    engine.startRun(888);
    expect(engine.combat.orbitalStrikes.length).toBe(0);
  });

  it('groups contiguous orbital segment losses into a single segment:severed event for magnetic reconnect VFX', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(999);
    engine.serpent.reset([
      { color: 'red', tier: 1 },
      { color: 'orange', tier: 1 },
      { color: 'yellow', tier: 1 },
      { color: 'green', tier: 1 },
      { color: 'purple', tier: 1 },
    ]);
    for (let i = 0; i < 20; i += 1) engine.update(1 / 60);

    const severed: Array<{ frontId: number; backId?: number; lostCount: number; fromOrbital?: boolean }> = [];
    engine.events.on('segment:severed', (p) => severed.push(p));

    // Destroy segment index 2 directly (set low HP so single hit bypasses anti-oneshot cap cleanly)
    const targetSeg = engine.serpent.segments[2];
    targetSeg.hp = 5;
    engine.serpent.damageSegment(targetSeg.id, 999);
    expect(severed.length).toBe(1);
    expect(severed[0].lostCount).toBe(1);
    expect(severed[0].fromOrbital).toBe(false);
    expect(severed[0].frontId).toBeGreaterThan(0);
    expect(severed[0].backId).toBeGreaterThan(0);
    expect(engine.segmentLossFlashTimer).toBeGreaterThan(0.3);

    // Orbital core hit centered on segment 1 destroying multiple contiguous segments emits ONE grouped severance!
    const mid = engine.serpent.segments[1];
    const strike = engine.combat.triggerOrbitalStrike(engine.serpent, { x: mid.x, y: mid.y });
    strike.x = mid.x;
    strike.y = mid.y;
    engine.serpent.applyOrbitalStrike(strike);
    const orbitalSev = severed.find((s) => s.fromOrbital);
    expect(orbitalSev).toBeDefined();
    expect(orbitalSev!.lostCount).toBeGreaterThanOrEqual(2);
  });

  it('triggers military damage crisis broadcasts on orbital impact, rapid segment loss, and critical head HP', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(1010);
    engine.serpent.reset([
      { color: 'red', tier: 1 },
      { color: 'orange', tier: 1 },
      { color: 'yellow', tier: 1 },
      { color: 'green', tier: 1 },
      { color: 'purple', tier: 1 },
      { color: 'blue', tier: 1 },
    ]);
    for (let i = 0; i < 12; i += 1) engine.update(1 / 60);

    // 1. Rapid consecutive loss (>= 3 segments within 3.5s) triggers warning crisis banner and updates count
    for (let k = 0; k < 3; k += 1) {
      const victim = engine.serpent.segments[engine.serpent.segments.length - 1];
      victim.hp = 5;
      engine.serpent.damageSegment(victim.id, 999);
    }
    expect(engine.crisisBanner).not.toBeNull();
    expect(engine.crisisBanner?.tone).toBe('critical');
    expect(engine.crisisBanner?.text).toContain('严重损毁');
    expect(engine.crisisBanner?.text).toContain('−3 节');

    // 2. Orbital strike destroying segments upgrades crisis banner to critical orbital heavy hit
    const tailSeg = engine.serpent.segments[engine.serpent.segments.length - 1];
    const strike = engine.combat.triggerOrbitalStrike(engine.serpent, { x: tailSeg.x, y: tailSeg.y });
    strike.x = tailSeg.x;
    strike.y = tailSeg.y;
    strike.targetX = tailSeg.x;
    strike.targetY = tailSeg.y;
    strike.phase = 'implosion';
    strike.elapsed = strike.trackDuration + strike.calibrateDuration + strike.lockDuration + strike.implosionDuration - 0.01;
    // Let CombatSystem fire the strike naturally so onOrbitalOutcome runs
    engine.update(0.05);
    expect(engine.crisisBanner).not.toBeNull();
    expect(engine.crisisBanner?.tone).toBe('critical');
    expect(engine.crisisBanner?.text).toContain('天基重创');

    // 3. Orbital strike hitting head with ★3 shield triggers perfect block broadcast
    engine.startRun(1011);
    engine.serpent.reset([{ color: 'shield', tier: 3 }]);
    for (let i = 0; i < 12; i += 1) engine.update(1 / 60);
    activateDome(engine.serpent.segments[0], engine.activeSerpent);
    const headStrike = engine.combat.triggerOrbitalStrike(engine.serpent, { x: engine.serpent.headX, y: engine.serpent.headY });
    headStrike.x = engine.serpent.headX;
    headStrike.y = engine.serpent.headY;
    headStrike.targetX = engine.serpent.headX;
    headStrike.targetY = engine.serpent.headY;
    headStrike.phase = 'implosion';
    headStrike.elapsed = headStrike.trackDuration + headStrike.calibrateDuration + headStrike.lockDuration + headStrike.implosionDuration - 0.01;
    engine.update(0.05);
    expect(engine.crisisBanner?.tone).toBe('block');
    expect(engine.crisisBanner?.text).toContain('完美格挡');

    // 4. Head HP dropping below 30% triggers critical head broadcast with 8s anti-spam cooldown
    const getCrisis = () => engine.crisisBanner;
    const hitHead = (amount: number) => (engine as unknown as { damageHead: (a: number, sb?: number, sp?: number) => void }).damageHead(amount, 0, 1);
    engine.crisisBanner = null;
    engine.serpent.headCoreHp = Math.floor(engine.serpent.headCoreMaxHp * 0.35);
    hitHead(Math.ceil(engine.serpent.headCoreMaxHp * 0.12));
    expect(getCrisis()?.tone).toBe('critical');
    expect(getCrisis()?.text).toContain('濒临崩溃');

    // Cooldown prevents immediate re-trigger within 8s
    engine.crisisBanner = null;
    hitHead(5);
    expect(getCrisis()).toBeNull();
  });

  it('tracks 4-tier orbital detect durations, advances unscaled UI clocks during slow-mo, and never duplicates downgraded barrage targets', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(2026);
    engine.combat.buildings = [];

    // 1. 4-tier first/repeat single vs barrage detect durations are tracked independently
    const s1 = engine.combat.triggerOrbitalStrike(engine.serpent);
    expect(s1.isFirstEncounter).toBe(true);
    expect(s1.detectDuration).toBeCloseTo(2.65, 2);

    const s2 = engine.combat.triggerOrbitalStrike(engine.serpent);
    expect(s2.isFirstEncounter).toBe(false);
    expect(s2.detectDuration).toBeCloseTo(2.48, 2);

    // First barrage STILL counts as firstEncounter even after singles were seen!
    engine.combat.orbitalStrikes = [];
    const b1 = engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(b1[0].isFirstEncounter).toBe(true);
    expect(b1[0].detectDuration).toBeCloseTo(2.72, 2);

    engine.combat.orbitalStrikes = [];
    const b2 = engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(b2[0].isFirstEncounter).toBe(false);
    expect(b2[0].detectDuration).toBeCloseTo(2.55, 2);

    // 2. Real-time UI clock advances at 1.0x even when drag slow-motion holds timeScale at 0.18x
    engine.timeScale = 0.18;
    const prevElapsed = b2[0].elapsed;
    for (let i = 0; i < 60; i += 1) engine.update(1 / 60);
    expect(b2[0].uiDetectSec ?? 0).toBeGreaterThan(0.95);
    expect(b2[0].elapsed - prevElapsed).toBeLessThan(0.25);
    engine.timeScale = 1;

    // 3. P0-3: If re-acquisition downgrades a 3-beam barrage to 2 targets, excess strike is pruned (ZERO duplicate coordinates!)
    engine.combat.orbitalStrikes = [];
    const b3 = engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(b3.length).toBe(3);
    const combatAny = engine.combat as unknown as {
      pickRandomOrbitalTargets: () => Array<{ x: number; y: number }>;
    };
    combatAny.pickRandomOrbitalTargets = () => [
      { x: 500, y: 500 },
      { x: 920, y: 520 },
    ];
    b3[0].elapsed = -0.005;
    b3[1].elapsed = -0.445;
    b3[2].elapsed = -0.885;
    engine.update(1 / 60);
    expect(engine.combat.orbitalStrikes.length).toBe(2);
    expect(engine.combat.orbitalStrikes.every((st) => st.salvoCount === 2)).toBe(true);
    const [p0, p1] = engine.combat.orbitalStrikes;
    expect(Math.hypot(p0.targetX - p1.targetX, p0.targetY - p1.targetY)).toBeGreaterThan(300);
  });

  it('supports floating virtual joystick with deadzone, auto-cruise override, dodge-zone priority, and zero-overlap mobile portrait HUD layout', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(2027);
    engine.setViewport(748, 1625, 440, 956);
    engine.setControlMode('auto_cruise');

    // 1. Deadzone (<10px) does not engage steering; >10px produces normalized steerDir & clamps knob within radius
    engine.beginTouchJoystick(200, 1100);
    expect(engine.touchJoystick.active).toBe(true);
    expect(engine.touchJoystick.engaged).toBe(false);
    engine.updateTouchJoystick(205, 1103);
    expect(engine.touchJoystick.engaged).toBe(false);
    expect(engine.steeringInput.steerDir).toBeNull();

    engine.updateTouchJoystick(320, 1100);
    expect(engine.touchJoystick.engaged).toBe(true);
    expect(engine.steeringInput.steerDir?.x).toBeCloseTo(1, 2);
    expect(engine.steeringInput.steerDir?.y).toBeCloseTo(0, 2);
    // Floating-spawn, anchored-while-held: base stays firmly anchored at touchdown point while knob clamps on rim
    expect(engine.touchJoystick.originX).toBe(200);
    expect(engine.touchJoystick.originY).toBe(1100);
    expect(engine.touchJoystick.knobX).toBeCloseTo(200 + engine.touchJoystick.radius, 1);

    // 1b. Holding virtual joystick actually steers serpent headAngle in BOTH auto_cruise override & manual mode!
    engine.serpent.headX = 1200;
    engine.serpent.headY = 1200;
    engine.serpent.headAngle = 0;
    engine.endTouchJoystick();
    engine.beginTouchJoystick(220, 1100);
    engine.updateTouchJoystick(220, 1180); // Drag straight DOWN (+Y => +PI/2)
    for (let i = 0; i < 30; i += 1) engine.update(1 / 60);
    expect(Math.sin(engine.serpent.headAngle)).toBeGreaterThan(0.85);

    engine.setControlMode('manual');
    engine.endTouchJoystick();
    engine.beginTouchJoystick(220, 1100);
    engine.updateTouchJoystick(140, 1100); // Drag straight LEFT (-X => PI)
    for (let i = 0; i < 36; i += 1) engine.update(1 / 60);
    expect(Math.cos(engine.serpent.headAngle)).toBeLessThan(-0.8);

    // 2. Lower-left dodge zone prioritizes steering during Orbital Strikes or Manual mode (prevents segment misgrab!)
    engine.setControlMode('auto_cruise');
    expect(engine.shouldPrioritizeJoystickAt(180, 1200)).toBe(false);
    engine.combat.triggerOrbitalStrike(engine.serpent);
    expect(engine.shouldPrioritizeJoystickAt(180, 1200)).toBe(true);
    expect(engine.shouldPrioritizeJoystickAt(520, 1200)).toBe(false);

    engine.endTouchJoystick();
    expect(engine.touchJoystick.active).toBe(false);
    expect(engine.steeringInput.steerDir).toBeNull();

    // 3. Unified combat HUD layout maintains safe clearance across mobile portrait & desktop landscape + notch safeArea
    const ui = new CanvasUiRenderer({} as CanvasRenderingContext2D);
    ui.setSafeArea({ top: 44, bottom: 34, left: 0, right: 0 });
    const mobile = ui.getCombatHudLayout(748, 1625);
    expect(mobile.portrait).toBe(true);
    expect(mobile.firstPillY).toBeGreaterThanOrEqual(mobile.hudBottomY + 30);
    expect(mobile.strategicTopY).toBe(mobile.hudBottomY + 46);
    expect(mobile.strategicTopY + 150).toBeLessThan(1625 * 0.28);
    expect(mobile.detectionCenterY).toBeCloseTo(1625 * 0.45, -1);
    expect(mobile.detectionCenterY + 41).toBeLessThan(mobile.bottomControlsTop);

    ui.setSafeArea({ top: 0, bottom: 0, left: 0, right: 0 });
    const desktop = ui.getCombatHudLayout(1280, 920);
    expect(desktop.portrait).toBe(false);
    expect(desktop.firstPillY).toBeGreaterThanOrEqual(desktop.hudBottomY + 16);
    expect(desktop.detectionCenterY).toBeCloseTo(920 * 0.45, -1);
  });

  it('latches joystick everEngaged across deadzone returns, clears auto-override on cancel, stacks mid-salvo crisis banners cleanly, and matches real SerpentSystem corner escape physics at pad=145', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(2028);
    engine.setViewport(748, 1625, 390, 844);
    engine.setControlMode('auto_cruise');

    // 1. Tap-vs-Drag everEngaged latch: dragging out then returning inside deadzone clears engaged & steerDir but KEEPS everEngaged=true!
    engine.beginTouchJoystick(200, 1100);
    expect(engine.touchJoystick.everEngaged).toBe(false);
    engine.updateTouchJoystick(260, 1100);
    expect(engine.touchJoystick.engaged).toBe(true);
    expect(engine.touchJoystick.everEngaged).toBe(true);
    engine.updateTouchJoystick(202, 1101);
    expect(engine.touchJoystick.engaged).toBe(false);
    expect(engine.touchJoystick.magnitude).toBe(0);
    expect(engine.steeringInput.steerDir).toBeNull();
    expect(engine.touchJoystick.everEngaged).toBe(true);

    // Normal release grants 0.55s auto-override; cancelled release actively resets manualOverrideTimer to 0!
    const internal = engine as unknown as { manualOverrideTimer: number };
    engine.endTouchJoystick(false);
    expect(internal.manualOverrideTimer).toBeCloseTo(0.55, 2);
    engine.beginTouchJoystick(200, 1100);
    engine.updateTouchJoystick(260, 1100);
    engine.endTouchJoystick(true);
    expect(internal.manualOverrideTimer).toBe(0);
    expect(engine.touchJoystick.active).toBe(false);
    expect(engine.touchJoystick.everEngaged).toBe(false);

    // 2. P1-4: Mid-salvo Crisis Banner stacks BELOW remaining orbital countdown pill even after strikes[0] enters 'firing'!
    engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    expect(engine.combat.orbitalStrikes.length).toBeGreaterThanOrEqual(2);
    engine.combat.orbitalStrikes[0].phase = 'firing';
    engine.combat.orbitalStrikes[0].elapsed = ORBITAL_TOTAL_TELEGRAPH + 0.1;
    engine.combat.orbitalStrikes[0].uiAcquireSec = 3.2;
    for (let i = 1; i < engine.combat.orbitalStrikes.length; i += 1) {
      engine.combat.orbitalStrikes[i].phase = 'implosion';
      engine.combat.orbitalStrikes[i].elapsed = ORBITAL_TOTAL_TELEGRAPH - 0.35;
      engine.combat.orbitalStrikes[i].uiAcquireSec = 3.2;
    }
    // Rapid consecutive crisis banners update text/timer in-place without resetting age/alpha back to 0!
    engine.bannerText = '旧战报';
    engine.bannerTimer = 2.0;
    engine.pushCrisisBanner('⚠ 警报 · 蛇身遭受严重损毁（−3 节）！', 'critical', 2.25);
    expect(engine.bannerText).toBe('');
    expect(engine.crisisBanner?.age).toBe(0);
    for (let k = 0; k < 4; k += 1) engine.update(0.05);
    const prevAge = engine.crisisBanner?.age ?? 0;
    expect(prevAge).toBeGreaterThanOrEqual(0.14);
    engine.pushCrisisBanner('⚠ 警报 · 蛇身遭受严重损毁（−4 节）！', 'critical', 2.25);
    expect(engine.crisisBanner?.age).toBeGreaterThanOrEqual(prevAge);
    expect(engine.crisisBanner?.text).toContain('−4');

    engine.crisisBanner = { text: '☠ 天基重创 · 蛇身损毁 ×1 节！', tone: 'critical', timer: 2.0, maxTimer: 2.35, age: 0.35 };
    const textYs: Record<string, number> = {};
    const noop = () => {};
    const fakeGrad = { addColorStop: noop };
    const fakeCtx = new Proxy(
      {
        canvas: { width: 748, height: 1625 },
        measureText: (t: string) => ({ width: t.length * 14 }),
        createLinearGradient: () => fakeGrad,
        createRadialGradient: () => fakeGrad,
        fillText: (txt: string, _x: number, y: number) => {
          if (txt.includes('天基齐射')) textYs.pill = y;
          if (txt.includes('天基重创')) textYs.crisis = y;
        },
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return noop;
        },
        set() { return true; },
      },
    ) as unknown as CanvasRenderingContext2D;
    const ui = new CanvasUiRenderer(fakeCtx);
    ui.render(engine, createDefaultSave(), 'none');
    expect(textYs.pill).toBeDefined();
    expect(textYs.crisis).toBeDefined();
    expect(textYs.crisis - textYs.pill).toBeGreaterThanOrEqual(42);

    // 3. P1-3: pad=145 + GPT seed-6 TL corner counterexample & all 4 corners match REAL 60Hz SerpentSystem escape physics!
    expect(ORBITAL_BALANCE.mapTargetPad).toBe(145);
    const cornerCases = [
      { x: 112, y: 112, ang: (3 * Math.PI) / 4, seed: 6 },
      { x: 2288, y: 112, ang: Math.PI / 4, seed: 11 },
      { x: 112, y: 2288, ang: -(3 * Math.PI) / 4, seed: 17 },
      { x: 2288, y: 2288, ang: -Math.PI / 4, seed: 23 },
    ];
    for (const c of cornerCases) {
      const targets = pickOrbitalTargets(
        { headX: c.x, headY: c.y, headAngle: c.ang, speed: 178, turnRate: 4.1, segments: [], buildings: [], enemies: [] },
        3,
        0.44,
        new SeededRng(c.seed),
      );
      const impactTimes = targets.map((_, idx) => ORBITAL_TOTAL_TELEGRAPH + idx * 0.44);
      const simPaths = simulateEscapeTrajectories(c.x, c.y, c.ang, 178, 4.1, ORBITAL_TOTAL_TELEGRAPH + 2.0);
      expect(hasSafeOrbitalCorridor(simPaths, targets, impactTimes)).toBe(true);

      // Verify at least one of the 12 manual headings survives under REAL 60Hz SerpentSystem.update()!
      let realSafeDirections = 0;
      for (let h = 0; h < 12; h += 1) {
        const desired = c.ang + (h * Math.PI * 2) / 12;
        const serp = new SerpentSystem();
        serp.reset([]);
        serp.headX = c.x;
        serp.headY = c.y;
        serp.headAngle = c.ang;
        let survivedAll = true;
        const totalSteps = Math.ceil((Math.max(...impactTimes) + 0.05) * 60);
        let nextIdx = 0;
        for (let step = 1; step <= totalSteps; step += 1) {
          serp.update(1 / 60, { steerTarget: null, steerDir: { x: Math.cos(desired), y: Math.sin(desired) } });
          const tNow = step / 60;
          while (nextIdx < impactTimes.length && tNow >= impactTimes[nextIdx] - 1 / 120) {
            const d = Math.hypot(serp.headX - targets[nextIdx].x, serp.headY - targets[nextIdx].y);
            if (d < ORBITAL_BALANCE.outerRadius + ORBITAL_BALANCE.safeMargin - 1) survivedAll = false;
            nextIdx += 1;
          }
        }
        if (survivedAll) realSafeDirections += 1;
      }
      expect(realSafeDirections).toBeGreaterThanOrEqual(1);
    }
  });

  it('reconstructs peak recent formation at 100% HP/shields and fires EMP board clear on rewarded-ad revive', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: false };
    engine.startRun(2029);

    // Grow serpent to 14 strong segments including 2 independent shield cores
    for (let i = 0; i < 8; i += 1) {
      const color = i % 4 === 0 ? 'shield' : i % 3 === 0 ? 'red' : i % 3 === 1 ? 'yellow' : 'blue';
      engine.serpent.insertCore(engine.serpent.segments.length, color, 2);
    }
    const peakCount = engine.serpent.segments.length;
    expect(peakCount).toBeGreaterThanOrEqual(10);
    for (let k = 0; k < 4; k += 1) engine.update(0.05);

    // Shred serpent down to only 2 badly damaged segments & spawn active enemy bullet + orbital strike + nearby mob
    engine.serpent.segments.splice(2);
    engine.serpent.segments.forEach((s) => { s.hp = 12; s.healSuppressTimer = 4; });
    engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    engine.combat.projectiles.push({
      id: 9999, fromPlayer: false, kind: 'enemy_shell', x: engine.serpent.headX + 40, y: engine.serpent.headY,
      vx: -100, vy: 0, radius: 6, damage: 25, splashRadius: 0, pierceLeft: 0, color: 'red', ttl: 3, maxTtl: 3,
    });
    engine.combat.enemies.push({
      id: 8888, kind: 'tank', x: engine.serpent.headX + 180, y: engine.serpent.headY,
      vx: 0, vy: 0, angle: 0, radius: 20, hp: 50, maxHp: 50,
      fireCooldown: 0.5, recoil: 0, hitFlash: 0, slowTimer: 0, burnTimer: 0, burnDps: 0, bounty: 500,
    });

    // Simulate death -> Game Over
    engine.serpent.headCoreHp = 0;
    engine.phase = 'gameover';
    expect(engine.revivePreviewSegmentCount).toBe(peakCount);

    // Revive restores full peak formation at 100% HP + full shield domes + 3s i-frames + EMP clears bullets/orbitals/mobs!
    expect(engine.reviveWithAd()).toBe(true);
    expect(engine.phase).toBe('playing');
    expect(engine.serpent.segments.length).toBe(peakCount);
    expect(engine.serpent.headCoreHp).toBe(engine.serpent.headCoreMaxHp);
    expect(engine.serpent.reviveGrace).toBeCloseTo(3.0, 2);
    expect(engine.serpent.segments.every((s) => s.hp === s.maxHp && (s.healSuppressTimer ?? 0) === 0)).toBe(true);
    const shieldSegs = engine.serpent.segments.filter((s) => s.color === 'shield');
    expect(shieldSegs.length).toBeGreaterThanOrEqual(1);
    expect(shieldSegs.every((s) => (s.dome?.hp ?? 0) > 0 && s.dome?.hp === s.dome?.maxHp)).toBe(true);
    expect(engine.combat.orbitalStrikes.length).toBe(0);
    expect(engine.combat.projectiles.filter((p) => !p.fromPlayer).length).toBe(0);
    expect(engine.combat.enemies.find((e) => e.id === 8888)).toBeUndefined();
    // Second revive in the same run is still strictly capped at 1
    engine.phase = 'gameover';
    expect(engine.reviveWithAd()).toBe(false);
  });

  it('separates Home Lobby into Resume Mode (zero exposed Clear button) and Prep Mode with enlarged mobile map arrow hit targets', () => {
    const engine = new GameEngine();
    engine.startRun(2030);
    const snap = engine.captureRunSnapshot();
    expect(snap).not.toBeNull();
    engine.showTitle();
    engine.setViewport(748, 1625, 390, 844);

    const save = createDefaultSave();
    save.activeRun = snap;
    const noop = () => {};
    const fakeGrad = { addColorStop: noop };
    const fakeCtx = new Proxy(
      {
        canvas: { width: 748, height: 1625 },
        measureText: (t: string) => ({ width: t.length * 14 }),
        createLinearGradient: () => fakeGrad,
        createRadialGradient: () => fakeGrad,
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return noop;
        },
        set() { return true; },
      },
    ) as unknown as CanvasRenderingContext2D;

    const ui = new CanvasUiRenderer(fakeCtx);
    // 1. Default Resume Mode: exposes resume_saved_run & enter_new_run_prep, ZERO discard_saved_run / competing start!
    ui.titlePrepMode = false;
    ui.render(engine, save, 'none');
    const resumeIds = new Set(ui.hitRects.map((r) => r.id));
    expect(resumeIds.has('resume_saved_run')).toBe(true);
    expect(resumeIds.has('enter_new_run_prep')).toBe(true);
    expect(resumeIds.has('discard_saved_run')).toBe(false);
    expect(resumeIds.has('start')).toBe(false);

    // 2. Prep Mode (after tapping 新开一局): exposes return bar + start + vanguard + enlarged map step hitboxes (>=46px)
    ui.titlePrepMode = true;
    ui.render(engine, save, 'none');
    const prepIds = new Set(ui.hitRects.map((r) => r.id));
    expect(prepIds.has('exit_new_run_prep')).toBe(true);
    expect(prepIds.has('start')).toBe(true);
    expect(prepIds.has('armory:toggle_vanguard')).toBe(true);
    expect(prepIds.has('discard_saved_run')).toBe(false);
    const leftMapBtn = ui.hitRects.find((r) => r.id === 'theme_step:-1');
    expect(leftMapBtn?.w).toBeGreaterThanOrEqual(46);
    expect(leftMapBtn?.h).toBeGreaterThanOrEqual(44);
  });

  it('prefers standard Web AudioContext and fetch over host-injected wx shims in TapTap H5 WebViews, falling back to wx FS only when fetch fails', async () => {
    const g = globalThis as Record<string, unknown>;
    const prevAudioCtx = g.AudioContext;
    const prevFetch = g.fetch;
    const prevWx = g.wx;

    let stdAudioUsed = 0;
    let wxAudioUsed = 0;
    let fetchCalls = 0;
    let wxReadCalls = 0;

    class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      constructor() { stdAudioUsed += 1; }
      createDynamicsCompressor() {
        return {
          threshold: { setValueAtTime() {} },
          knee: { setValueAtTime() {} },
          ratio: { setValueAtTime() {} },
          attack: { setValueAtTime() {} },
          release: { setValueAtTime() {} },
          connect() {},
        };
      }
      createGain() { return { gain: { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} }, connect() {} }; }
      createWaveShaper() { return { curve: null, oversample: 'none', connect() {} }; }
      decodeAudioData(_arr: ArrayBuffer, ok?: (buf: unknown) => void) {
        const fakeBuf = { duration: 1.0 };
        if (ok) { ok(fakeBuf); return undefined; }
        return Promise.resolve(fakeBuf);
      }
      close() { return Promise.resolve(); }
    }

    try {
      g.AudioContext = FakeAudioContext;
      g.fetch = async () => {
        fetchCalls += 1;
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
      };
      // Simulate TapTap H5 WebView host injecting window.wx whose readFile fails on H5 paths
      g.wx = {
        createWebAudioContext: () => { wxAudioUsed += 1; return new FakeAudioContext(); },
        getFileSystemManager: () => ({
          readFile: (opts: { fail: () => void }) => { wxReadCalls += 1; opts.fail(); },
        }),
      };

      const engine = new GameEngine();
      const sound = new SoundEngine(engine);
      sound.unlock();
      await new Promise((r) => setTimeout(r, 30));

      expect(stdAudioUsed).toBe(1);
      expect(wxAudioUsed).toBe(0);
      // Staggered concurrency=2 preloading intentionally paces decodeAudioData rather than slamming all 30 MP3s in 30ms
      expect(fetchCalls).toBeGreaterThanOrEqual(4);
      expect(fetchCalls).toBeLessThan(24);
      expect(wxReadCalls).toBe(0);
      sound.dispose();

      // Now verify pure MiniGame fallback when fetch is unavailable
      g.fetch = undefined;
      g.wx = {
        createWebAudioContext: () => { wxAudioUsed += 1; return new FakeAudioContext(); },
        getFileSystemManager: () => ({
          readFile: (opts: { success: (res: { data: ArrayBuffer }) => void }) => {
            wxReadCalls += 1;
            opts.success({ data: new ArrayBuffer(16) });
          },
        }),
      };
      const sound2 = new SoundEngine(engine);
      sound2.unlock();
      await new Promise((r) => setTimeout(r, 30));
      expect(wxReadCalls).toBeGreaterThanOrEqual(4);
      sound2.dispose();
    } finally {
      g.AudioContext = prevAudioCtx;
      g.fetch = prevFetch;
      g.wx = prevWx;
    }
  });

  it('always displays segment count badge from 5 segments upward, lifts portrait Boost/Quick-Dock into right thumb comfort arc, and emits clear heal pulses', () => {
    const engine = new GameEngine();
    engine.devRules = { autoSpawn: false, autoSupply: false, autoBoss: false, enemyWeapons: false, playerWeapons: true };
    engine.startRun(2031);
    engine.setViewport(748, 1625, 390, 844);
    // Ensure a damaged segment + a green repair pod triggers both emitter & target heal VFX
    engine.serpent.reset([
      { color: 'red', tier: 1 },
      { color: 'green', tier: 1 },
      { color: 'yellow', tier: 1 },
      { color: 'blue', tier: 1 },
      { color: 'red', tier: 1 },
    ]);
    engine.serpent.segments[0].hp = Math.floor(engine.serpent.segments[0].maxHp * 0.45);
    engine.serpent.segments[1].fireCooldown = 0;
    engine.update(1 / 60);
    const healFx = engine.combat.vfx.filter((v) => v.kind === 'heal');
    expect(healFx.length).toBeGreaterThanOrEqual(2);
    expect(healFx.some((v) => v.radius >= 28 && v.maxTtl >= 0.42)).toBe(true);

    // Render portrait HUD with simulated TapTap capsule top safeArea and full-screen bottom safeArea
    const drawnTexts: string[] = [];
    const noop = () => {};
    const fakeGrad = { addColorStop: noop };
    const fakeCtx = new Proxy(
      {
        canvas: { width: 748, height: 1625 },
        measureText: (t: string) => ({ width: t.length * 14 }),
        createLinearGradient: () => fakeGrad,
        createRadialGradient: () => fakeGrad,
        fillText: (t: string) => { drawnTexts.push(String(t)); },
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return noop;
        },
        set() { return true; },
      },
    ) as unknown as CanvasRenderingContext2D;

    const ui = new CanvasUiRenderer(fakeCtx);
    ui.setSafeArea({ top: 100, bottom: 46, left: 0, right: 0 });
    const save = createDefaultSave();
    ui.render(engine, save, 'none');

    // 1. Segment badge MUST appear even when serpent has only 5 segments (< 10)!
    expect(drawnTexts.some((t) => t.includes('节段 5'))).toBe(true);
    // 2. Portrait Boost button is lifted into right-thumb arc with generous >= 100x100 hit box
    const boostHit = ui.hitRects.find((r) => r.id === 'boost');
    expect(boostHit).toBeDefined();
    expect(boostHit!.w).toBeGreaterThanOrEqual(100);
    expect(boostHit!.h).toBeGreaterThanOrEqual(100);
    // Boost center should be at least 160 logical px above bottom edge (well clear of gesture bar & corner!)
    const boostCenterY = boostHit!.y + boostHit!.h / 2;
    expect(1625 - boostCenterY).toBeGreaterThanOrEqual(160);
  });
});
