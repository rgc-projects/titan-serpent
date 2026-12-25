import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/GameEngine';
import { BUILTIN_SCENARIOS, validateScenarioJson } from '../src/dev/lab/scenarios/presets';

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Titan Dev Lab determinism, golden forge scenario, and modular guardrails', () => {
  it('reproduces identical runs on repeated startRun(seed) and decouples VFX IDs from enemy spawns', () => {
    const e1 = new GameEngine();
    e1.startRun(107);
    for (let i = 0; i < 360; i += 1) e1.update(1 / 60);
    const snap1 = {
      score: e1.score,
      headX: e1.serpent.headX,
      headY: e1.serpent.headY,
      enemies: e1.combat.enemies.map((e) => `${e.id}:${e.kind}:${Math.round(e.x)},${Math.round(e.y)}`),
      drops: e1.airdrops.map((d) => `${d.id}:${d.color}${d.tier}`),
    };

    // Re-running on the SAME engine instance + adding extra VFX bursts must not alter gameplay state!
    e1.startRun(107);
    for (let i = 0; i < 360; i += 1) {
      if (i % 30 === 0) e1.combat.pushVfx('explosion', 500, 500, 30, '#fff', 0.2);
      e1.update(1 / 60);
    }
    const snap2 = {
      score: e1.score,
      headX: e1.serpent.headX,
      headY: e1.serpent.headY,
      enemies: e1.combat.enemies.map((e) => `${e.id}:${e.kind}:${Math.round(e.x)},${Math.round(e.y)}`),
      drops: e1.airdrops.map((d) => `${d.id}:${d.color}${d.tier}`),
    };

    expect(snap2).toEqual(snap1);
  });

  it('executes the golden forge.triple-mix-triple chain cleanly (upgrade -> mix -> upgrade -> orange ★3)', () => {
    const golden = BUILTIN_SCENARIOS.find((s) => s.id === 'forge.triple-mix-triple')!;
    expect(golden).toBeDefined();

    const e = new GameEngine();
    e.devRules = { ...golden.rules };
    e.startRun(golden.seed);
    e.combat.buildings = [];
    e.serpent.reset(golden.chain);

    const res = e.serpent.insertCore(2, 'red', 1, e.serpent.headX + 120, e.serpent.headY);
    expect(res.chainDepth).toBe(3);
    expect(res.merged).toBe(2);
    expect(res.mixed).toBe(1);
    expect(e.serpent.segments).toHaveLength(1);
    expect(e.serpent.segments[0].color).toBe('orange');
    expect(e.serpent.segments[0].tier).toBe(3);

    const burstTicks: number[] = [];
    const seen = new Set<number>();
    for (let tick = 1; tick <= 90; tick += 1) {
      e.update(1 / 60);
      for (const r of e.combat.rituals) {
        if (r.burstFired && !seen.has(r.id)) {
          seen.add(r.id);
          burstTicks.push(tick);
        }
      }
    }
    expect(burstTicks).toHaveLength(3);
  });

  it('enforces DEV SandboxRules (invincible, no auto-spawn, no auto-supply, no weapons)', () => {
    const e = new GameEngine();
    e.devRules = {
      autoSpawn: false,
      autoSupply: false,
      autoBoss: false,
      autoAdvance: false,
      playerInvincible: true,
      playerWeapons: false,
      enemyWeapons: false,
    };
    e.startRun(202);
    e.combat.buildings = [];
    e.airdrops = [];
    const hpBefore = e.serpent.segments[0].hp;
    const boss = e.combat.spawnBoss(1, e.serpent.headX, e.serpent.headY);
    const bossHpBefore = boss.hp;

    for (let i = 0; i < 180; i += 1) e.update(1 / 60);
    expect(e.airdrops).toHaveLength(0);
    expect(e.combat.enemies).toHaveLength(1);
    expect(e.combat.projectiles).toHaveLength(0);
    expect(e.serpent.segments[0].hp).toBe(hpBefore);
    expect(boss.hp).toBe(bossHpBefore);
  });

  it('validates LabScenario JSON safely and enforces <= 450 lines per src/dev file', () => {
    expect(validateScenarioJson('{bad json').ok).toBe(false);
    expect(validateScenarioJson('{}').ok).toBe(false);

    const valid = validateScenarioJson(JSON.stringify(BUILTIN_SCENARIOS[0]));
    expect(valid.ok).toBe(true);

    const devFiles = walkFiles(join(process.cwd(), 'src', 'dev'));
    for (const file of devFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/).length;
      expect(lines, `${file} exceeds 450-line modular budget (${lines})`).toBeLessThanOrEqual(450);
    }
  });
});
