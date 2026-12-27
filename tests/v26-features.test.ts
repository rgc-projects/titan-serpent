import { describe, expect, it } from 'vitest';
import {
  computeLongSerpentAdaptiveScales,
  computeScaledBossHp,
  getBossFormationPlan,
  getDifficultyConfig,
} from '../src/core/data/difficulty';
import { GameEngine } from '../src/core/GameEngine';
import { activateDome } from '../src/core/systems/ShieldDomes';
import { CanvasUiRenderer } from '../src/render/CanvasUiRenderer';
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
    expect(engine.touchJoystick.knobX).toBeCloseTo(200 + engine.touchJoystick.radius, 1);

    // 2. Lower-left dodge zone prioritizes steering during Orbital Strikes or Manual mode (prevents segment misgrab!)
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
    expect(mobile.strategicCenterY).toBeCloseTo(1625 * 0.31, -1);
    expect(mobile.detectionCenterY).toBeCloseTo(1625 * 0.45, -1);
    expect(mobile.strategicCenterY - 75).toBeGreaterThan(mobile.hudBottomY);
    expect(mobile.detectionCenterY + 41).toBeLessThan(mobile.bottomControlsTop);

    ui.setSafeArea({ top: 0, bottom: 0, left: 0, right: 0 });
    const desktop = ui.getCombatHudLayout(1280, 920);
    expect(desktop.portrait).toBe(false);
    expect(desktop.firstPillY).toBeGreaterThanOrEqual(desktop.hudBottomY + 16);
    expect(desktop.detectionCenterY).toBeCloseTo(920 * 0.45, -1);
  });
});
