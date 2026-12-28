import { describe, expect, it } from 'vitest';
import { getBossTier, getBossTierSpec } from '../src/core/data/bossTiers';
import {
  capIncomingDamage,
  getBossPartWorldPosition,
  getDifficultyConfig,
  shouldSpawnBoss,
} from '../src/core/data/difficulty';
import { getMetaStats } from '../src/core/data/metaTech';
import { GameEngine } from '../src/core/GameEngine';
import { getLegacyUpgradeRefund, migrateGameSave } from '../src/core/save';
import { ESCORT_INTERCEPT_RATIO } from '../src/core/systems/BossEncounterController';
import { getDistrictCoins, RunEconomy } from '../src/core/systems/RunEconomy';
import type { DamageWindow } from '../src/core/types';

describe('V2.0 Pacing, Escort Link, Anti-Oneshot & Meta-Progression', () => {
  it('migrates all 729 V1 upgrade combinations to V2 with exact coin refunds and strict idempotency', () => {
    for (let armor = 0; armor <= 8; armor += 1) {
      for (let supply = 0; supply <= 8; supply += 1) {
        for (let bounty = 0; bounty <= 8; bounty += 1) {
          const baseCoins = 250;
          const v1 = {
            schemaVersion: 1,
            bestScore: 12000,
            bestDistrict: 5,
            coins: baseCoins,
            totalRuns: 4,
            upgrades: { armor, supply, bounty },
            activeTheme: 'industrial',
            unlockedThemes: ['industrial'],
            themeAdProgress: { industrial: 0, cyber: 1, tokusatsu: 0 },
            controlMode: 'auto_cruise',
          };
          const expectedRefund =
            getLegacyUpgradeRefund('armor', armor)
            + getLegacyUpgradeRefund('supply', supply)
            + getLegacyUpgradeRefund('bounty', bounty);

          const v2 = migrateGameSave(v1);
          expect(v2.schemaVersion).toBe(2);
          expect(v2.upgrades).toEqual({ armor, overclock: 0, supply, bounty });
          expect(v2.tech).toEqual({ starter: false, forge: false, repair: false, hunter: false });
          expect(v2.coins).toBe(baseCoins + expectedRefund);

          // Re-migrating an already-V2 save must NEVER double-refund!
          const v2Again = migrateGameSave(v2);
          expect(v2Again.coins).toBe(v2.coins);
          expect(v2Again.upgrades).toEqual(v2.upgrades);
        }
      }
    }
  });

  it('enforces dual-condition Boss trigger (minPreBossSec + destruction relaxation + 75s hard cap)', () => {
    const d1 = getDifficultyConfig(1);
    expect(d1.minPreBossSec).toBe(55);
    expect(d1.targetDestruction).toBe(168);

    // Even at 100% destruction, Boss waits until minPreBossSec
    expect(shouldSpawnBoss(40, 168, d1)).toBe(false);
    expect(shouldSpawnBoss(54.9, 168, d1)).toBe(false);
    expect(shouldSpawnBoss(55, 168, d1)).toBe(true);

    // After minPreBossSec, required destruction relaxes by 2%/s down to 60%, hard cap at 75s
    expect(shouldSpawnBoss(60, 168 * 0.89, d1)).toBe(false);
    expect(shouldSpawnBoss(60, 168 * 0.90, d1)).toBe(true);
    expect(shouldSpawnBoss(75, 0, d1)).toBe(true);
  });

  it('maps 4-tier Boss evolution cleanly across districts D1..D12+', () => {
    expect(getBossTier(1)).toBe(1);
    expect(getBossTier(3)).toBe(1);
    expect(getBossTier(4)).toBe(2);
    expect(getBossTier(7)).toBe(3);
    expect(getBossTier(10)).toBe(4);
    expect(getBossTier(24)).toBe(4);
    expect(getBossTierSpec(1, true).aura.rings).toBe(0);
    expect(getBossTierSpec(2, true).aura.rings).toBe(1);
    expect(getBossTierSpec(3, true).aura.rings).toBe(2);
    expect(getBossTierSpec(4, true).aura.rings).toBe(3);
  });

  it('applies full Boss damage while escorts remain tactical units with zero visual/damage tether', () => {
    const engine = new GameEngine();
    engine.startRun(101);
    engine.combat.buildings = [];
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, 'dreadnought', true);
    const escorts = engine.combat.enemies.filter((e) => e.escortBossId === boss.id && e.isFirstEscortWave);
    expect(escorts.length).toBeGreaterThan(0);
    expect(ESCORT_INTERCEPT_RATIO).toBe(0);

    const bossHpBefore = boss.hp;
    const escortHpBefore = escorts.map((e) => e.hp);
    engine.combat.damageEnemy(boss.id, 100, 1);
    expect(bossHpBefore - boss.hp).toBeCloseTo(100, 1);
    escorts.forEach((esc, idx) => expect(esc.hp).toBe(escortHpBefore[idx]));

    for (const esc of escorts) {
      engine.combat.damageEnemy(esc.id, esc.hp + 9999, 1);
    }
    expect(engine.combat.bossEncounter.firstWaveCleared).toBe(true);
    expect(engine.combat.vfx.some((fx) => fx.text?.includes('链路'))).toBe(false);
  });

  it('enforces 0.22s per-enemy ramCooldown preventing 60fps escort head-ram instakill', () => {
    const engine = new GameEngine();
    engine.startRun(202);
    engine.combat.buildings = [];
    engine.serpent.reset([]); // isolate head ramming only
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, 'dreadnought', true);
    const escort = engine.combat.enemies.find((e) => e.escortBossId === boss.id)!;
    // Place escort directly on serpent head for 0.20s (12 frames): should only be rammed ONCE (not 12x!)
    const hp0 = escort.hp;
    for (let i = 0; i < 12; i += 1) {
      escort.x = engine.serpent.headX;
      escort.y = engine.serpent.headY;
      engine.update(1 / 60);
    }
    expect(hp0 - escort.hp).toBeLessThanOrEqual(130);
    expect(escort.hp).toBeGreaterThan(0);
  });

  it('enforces anti-oneshot cap (28% single-hit, 45% per 0.60s sliding window)', () => {
    const hist: DamageWindow[] = [];
    const maxHp = 100;
    expect(capIncomingDamage(500, maxHp, 1.0, hist)).toBeCloseTo(28, 4);
    expect(capIncomingDamage(500, maxHp, 1.1, hist)).toBeCloseTo(17, 4);
    expect(capIncomingDamage(500, maxHp, 1.2, hist)).toBe(0);
    expect(capIncomingDamage(500, maxHp, 1.59, hist)).toBe(0);
    expect(capIncomingDamage(500, maxHp, 1.60, hist)).toBeCloseTo(28, 4);
  });

  it('settles RunEconomy coins idempotently across ad revives and honors first-5-runs anti-stuck guarantee', () => {
    expect(getDistrictCoins(1, { buildings: 32, regularKills: 100, eliteKills: 2, firstEscortCleared: true, bossKilled: true })).toBe(180);
    expect(getDistrictCoins(12, { buildings: 32, regularKills: 188, eliteKills: 2, firstEscortCleared: true, bossKilled: true })).toBe(400);

    const econ = new RunEconomy();
    econ.reset(1);
    for (let i = 0; i < 10; i += 1) econ.recordBuildingDestroyed();
    const upgrades = { armor: 0, overclock: 0, supply: 0, bounty: 0 };

    // First gameover with 0 wallet & 0 completed runs: tops up to cheapest core upgrade (140 coins)
    const first = econ.settleIntoWallet({ walletBefore: 0, completedRunsBefore: 0, upgrades, reason: 'gameover' });
    expect(first.deltaCoins).toBe(140);
    expect(first.topUp).toBeGreaterThan(0);
    expect(first.incrementRunCount).toBe(true);

    // Simulate ad revive then second gameover with no extra kills -> ZERO double pay, ZERO extra run count!
    const afterRevive = econ.settleIntoWallet({ walletBefore: 140, completedRunsBefore: 1, upgrades, reason: 'gameover' });
    expect(afterRevive.deltaCoins).toBe(0);
    expect(afterRevive.topUp).toBe(0);
    expect(afterRevive.incrementRunCount).toBe(false);
  });

  it('activates all 4 Tactical Tech keystones (starter, forge, repair, hunter)', () => {
    const engine = new GameEngine();
    engine.upgrades = { armor: 6, overclock: 6, supply: 2, bounty: 0 };
    expect(engine.canPurchaseTacticalTech('starter', 450)).toBe(true);
    expect(engine.purchaseTacticalTech('starter', 500)).toBe(50);
    expect(engine.purchaseTacticalTech('forge', 1000)).toBe(150);
    expect(engine.purchaseTacticalTech('repair', 1600)).toBe(50);
    expect(engine.purchaseTacticalTech('hunter', 2300)).toBe(100);
    expect(engine.tech).toEqual({ starter: true, forge: true, repair: true, hunter: true });

    // Starter spawns 3 opening airdrops (red, yellow, + extra blue)
    engine.startRun(303);
    expect(engine.airdrops).toHaveLength(3);
    expect(engine.airdrops.some((d) => d.color === 'blue')).toBe(true);

    // Forge grants 18 shield on triple-merge + 1.08x snap radius
    const gap = engine.serpent.getGapPoint(1);
    engine.serpent.insertCore(1, 'red', 1, gap.x, gap.y);
    expect(engine.serpent.segments[1].shieldHp).toBe(18);

    // Hunter deals +10% damage to Boss escorts
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, 'dreadnought', true);
    const escort = engine.combat.enemies.find((e) => e.escortBossId === boss.id)!;
    const escHp0 = escort.hp;
    engine.combat.damageEnemy(escort.id, 100, 1);
    expect(escHp0 - escort.hp).toBeCloseTo(110, 1);

    // Meta stats match expected caps
    const maxMeta = getMetaStats({ armor: 8, overclock: 8, supply: 8, bounty: 8 });
    expect(maxMeta.armorMult).toBeCloseTo(1.32, 4);
    expect(maxMeta.weaponDamageMult).toBeCloseTo(1.24, 4);
    expect(maxMeta.supplyRateMult).toBeCloseTo(1.10, 4);
    expect(maxMeta.bountyMult).toBeCloseTo(1.32, 4);
  });

  it('merges 3 Independent Shields cleanly across drag, reorder, and quick-tap, and spawns scaled dismantle wreckage & Boss loot', () => {
    const engine = new GameEngine();
    engine.startRun(707);
    engine.combat.buildings = [];
    engine.combat.enemies = [];

    // 1. Quick-tapping a Independent★1 airdrop smartly snaps into [Independent★1, Independent★1] instead of tail-dumping!
    engine.serpent.reset([
      { color: 'orange', tier: 1 },
      { color: 'shield', tier: 1 },
      { color: 'shield', tier: 1 },
      { color: 'green', tier: 1 },
    ]);
    engine.airdrops = [];
    const drop = engine.spawnBattlefieldAirdrop(engine.serpent.headX + 260, engine.serpent.headY, 'shield');
    const p = engine.worldToScreen(drop.x, drop.y);
    expect(engine.beginDragFromAirdrop(drop.id, p.x, p.y)).toBe(true);
    expect(engine.endDrag()).toBe(true);
    expect(engine.serpent.segments.some((s) => s.color === 'shield' && s.tier === 2)).toBe(true);

    // 2. Three Independent★2 Shields merge cleanly into ★3 Ultimate Shield!
    engine.serpent.reset([{ color: 'shield', tier: 2 }, { color: 'shield', tier: 2 }]);
    const res3 = engine.serpent.insertCore(2, 'shield', 2);
    expect(res3.merged).toBe(1);
    expect(engine.serpent.segments).toHaveLength(1);
    expect(engine.serpent.segments[0].color).toBe('shield');
    expect(engine.serpent.segments[0].tier).toBe(3);

    // 3. Scaled enemy dismantle wreckage uses REAL original HD sprite keys & sub-parts!
    const humvee = engine.combat.spawnEnemy('humvee', 1400, 1400, engine.serpent);
    engine.combat.damageEnemy(humvee.id, 9999);
    const smallChunks = engine.combat.wreckage.length;
    expect(smallChunks).toBe(5);
    expect(engine.combat.wreckage.some((w) => w.spriteKey === 'hd_enemy_humvee_turret')).toBe(true);
    expect(engine.combat.wreckage.some((w) => w.spriteKey === 'hd_enemy_humvee')).toBe(true);

    engine.combat.wreckage = [];
    const tank = engine.combat.spawnEnemy('tank', 1400, 1400, engine.serpent);
    engine.combat.damageEnemy(tank.id, 9999);
    const medChunks = engine.combat.wreckage.length;
    expect(medChunks).toBe(9);
    expect(engine.combat.wreckage.some((w) => w.spriteKey === 'hd_enemy_tank_turret')).toBe(true);
    expect(engine.combat.wreckage.some((w) => w.spriteKey === 'hd_enemy_tank_hull')).toBe(true);

    // 4. Friendly segment destruction spawns REAL turret + fractured pod sprites
    engine.combat.wreckage = [];
    engine.serpent.reset([{ color: 'purple', tier: 2 }]);
    const segId = engine.serpent.segments[0].id;
    engine.serpent.segments[0].hp = 1;
    engine.serpent.damageSegment(segId, 50);
    expect(engine.combat.wreckage.some((w) => w.scale === 'friendly' && w.spriteKey === 'hd_turret_purple')).toBe(true);
    expect(engine.combat.wreckage.some((w) => w.scale === 'friendly' && w.spriteKey === 'hd_pod_purple')).toBe(true);

    // 5. Kaiju Mech Boss detaches REAL articulated HD Gatling arm on part break & shatters into real rig parts!
    engine.combat.wreckage = [];
    const kaiju = engine.combat.spawnBoss(3, engine.serpent.headX, engine.serpent.headY, 'kaiju_mech', false);
    const gatling = kaiju.bossParts!.find((p) => p.key === 'right_gatling')!;
    const gp = getBossPartWorldPosition(kaiju, gatling);
    engine.combat.damageEnemy(kaiju.id, gatling.maxHp + 10, 1, gp.x, gp.y);
    expect(engine.combat.wreckage.some((w) => w.spriteKey === 'hd_kaiju_forearm_gatling')).toBe(true);
    engine.combat.enemies = [];
    engine.combat.dyingBoss = null;

    // 6. Helicarrier Boss defeat triggers 2.15s meltdown -> 16 giant real hull/turbine chunks + Boss coins & repair orbs + Golden ★2 Spoils drop!
    engine.combat.wreckage = [];
    engine.combat.loot = [];
    const coinsBefore = engine.economy.getTotalBaseCoins();
    const boss = engine.combat.spawnBoss(1, engine.serpent.headX, engine.serpent.headY, 'helicarrier', false);
    for (const part of boss.bossParts ?? []) {
      const wp = getBossPartWorldPosition(boss, part);
      engine.combat.damageEnemy(boss.id, part.maxHp + 10, 1, wp.x, wp.y);
    }
    expect(engine.combat.dyingBoss).not.toBeNull();
    // Tick past hitstop (0.22s) + 1.05s catastrophic shatter!
    for (let i = 0; i < 86; i += 1) engine.update(1 / 60);
    expect(engine.combat.wreckage.length).toBeGreaterThanOrEqual(15);
    expect(engine.combat.wreckage.every((w) => w.spriteKey === 'hd_boss_helicarrier')).toBe(true);
    expect(engine.combat.loot.length).toBeGreaterThan(0);
    // Tick to finish 2.15s loot sweep & district advance
    for (let i = 0; i < 80; i += 1) engine.update(1 / 60);
    expect(engine.district).toBe(2);
    expect(engine.economy.getTotalBaseCoins()).toBeGreaterThan(coinsBefore + 30);
    expect(engine.airdrops.some((d) => d.golden && d.tier === 2)).toBe(true);
  });

  it('registers accurate Title Lobby hitRects on both Mobile Portrait (390x844) and Desktop (1280x800)', async () => {
    const { CanvasUiRenderer } = await import('../src/render/CanvasUiRenderer');
    const { createDefaultSave } = await import('../src/core/save');
    const { battlefieldViewport } = await import('../src/shells/viewport');

    const gradStub = { addColorStop: () => {} };
    const ctxStub = {
      canvas: { width: 390, height: 844 },
      save: () => {}, restore: () => {}, setTransform: () => {}, translate: () => {}, scale: () => {},
      beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {}, quadraticCurveTo: () => {},
      arc: () => {}, ellipse: () => {}, rect: () => {}, fillRect: () => {}, strokeRect: () => {},
      fill: () => {}, stroke: () => {}, clip: () => {}, drawImage: () => {},
      fillText: () => {}, strokeText: () => {},
      measureText: (t: string) => ({ width: t.length * 10 }),
      createLinearGradient: () => gradStub,
      createRadialGradient: () => gradStub,
    } as unknown as CanvasRenderingContext2D;

    const engine = new GameEngine();
    const save = createDefaultSave();
    save.unlockedThemes = ['industrial', 'cyber', 'alien'];
    save.bestDistrict = 10;
    engine.hydrateFromSave(save);

    // 1. Mobile Portrait 390x844
    const pv = battlefieldViewport(390 / 844);
    engine.setViewport(pv.width, pv.height, 390, 844);
    const ui = new CanvasUiRenderer(ctxStub);
    ui.render(engine, save, 'none');

    const toLogicalP = (cx: number, cy: number): [number, number] => [(cx / 390) * pv.width, (cy / 844) * pv.height];
    expect(ui.hitTest(...toLogicalP(140, 720))).toBe('start');
    expect(ui.hitTest(...toLogicalP(320, 720))).toBe('armory:vanguard');
    // Lower command deck: Direct Map Switcher + Compact Difficulty Pill sit above Hero Monster Selector Card!
    const pSerpRects = ui.hitRects.filter((r) => r.id.startsWith('armory:serpent_step:'));
    const pMapRects = ui.hitRects.filter((r) => r.id.startsWith('theme_step:'));
    const pDiffRect = ui.hitRects.find((r) => r.id === 'open_difficulty');
    expect(pSerpRects.length).toBeGreaterThanOrEqual(2);
    expect(pMapRects.length).toBe(2);
    expect(pDiffRect).toBeDefined();
    const pSerpW = Math.max(...pSerpRects.map((r) => r.x + r.w)) - Math.min(...pSerpRects.map((r) => r.x));
    expect(pSerpW).toBeGreaterThan(pDiffRect!.w * 2);
    expect(pSerpRects[0].h).toBeGreaterThan(pDiffRect!.h);
    expect(pSerpRects[0].y).toBeGreaterThan(pv.height * 0.65);

    // High-difficulty safety ribbon appears with one-tap reset_easy_only when selectedStartDistrict >= 7
    engine.armory.selectSector(7);
    ui.render(engine, save, 'none');
    expect(ui.hitRects.some((r) => r.id === 'reset_easy_only')).toBe(true);
    ui.render(engine, save, 'difficulty');
    expect(ui.hitRects.some((r) => r.id === 'select_sector:1')).toBe(true);
    expect(ui.hitRects.some((r) => r.id === 'select_sector:7')).toBe(true);
    ui.render(engine, save, 'confirm_high_diff');
    expect(ui.hitRects.some((r) => r.id === 'reset_easy_start')).toBe(true);
    expect(ui.hitRects.some((r) => r.id === 'start_confirmed')).toBe(true);
    engine.armory.selectSector(1);

    // 2. Desktop 1280x800
    const dv = battlefieldViewport(1280 / 800);
    engine.setViewport(dv.width, dv.height, 1280, 800);
    ui.render(engine, save, 'none');
    const rightChev = ui.hitRects.find((r) => r.id === 'armory:serpent_step:1');
    const leftChev = ui.hitRects.find((r) => r.id === 'armory:serpent_step:-1');
    const diffRect = ui.hitRects.find((r) => r.id === 'open_difficulty');
    const mapNext = ui.hitRects.find((r) => r.id === 'theme_step:1');
    expect(rightChev).toBeDefined();
    expect(leftChev).toBeDefined();
    expect(diffRect).toBeDefined();
    expect(mapNext).toBeDefined();
    expect(rightChev!.y).toBeGreaterThanOrEqual(dv.height * 0.65);
    expect(rightChev!.h).toBeGreaterThan(diffRect!.h);
    expect(ui.hitTest(rightChev!.x + rightChev!.w / 2, rightChev!.y + rightChev!.h / 2)).toBe('armory:serpent_step:1');
    expect(ui.hitTest(leftChev!.x + leftChev!.w / 2, leftChev!.y + leftChev!.h / 2)).toBe('armory:serpent_step:-1');
  });
});
