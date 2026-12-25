/**
 * V2.0 Headless 4-Bot Difficulty, Pacing & Meta-Progression Balance Simulator
 * Usage: node scripts/balance-sim.mjs [seeds=32] [maxDistrict=12]
 */
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const seeds = Math.max(4, Number(process.argv[2] ?? 32));
const maxDistrict = Math.max(6, Number(process.argv[3] ?? 12));

const tmpOut = path.join(os.tmpdir(), `titan_balance_sim_v2_${Date.now()}.mjs`);
await build({
  entryPoints: [path.resolve('src/core/GameEngine.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: tmpOut,
  define: { 'import.meta.env.DEV': 'false' },
});

const { GameEngine } = await import(pathToFileURL(tmpOut).href);
fs.rmSync(tmpOut, { force: true });

function median(arr) {
  if (arr.length === 0) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function fmt(val, suffix = '') {
  return val === null || val === undefined || !Number.isFinite(val) ? '-' : `${val.toFixed(1)}${suffix}`;
}

const BOTS = [
  {
    id: 'idle-max',
    label: 'Idle-Max (挂机满配)',
    playMode: 'idle',
    upgrades: { armor: 8, overclock: 8, supply: 8, bounty: 8 },
    tech: { starter: true, forge: true, repair: true, hunter: true },
  },
  {
    id: 'casual-0',
    label: 'Casual-0 (新手0养成)',
    playMode: 'casual',
    upgrades: { armor: 0, overclock: 0, supply: 0, bounty: 0 },
    tech: { starter: false, forge: false, repair: false, hunter: false },
  },
  {
    id: 'casual-mid',
    label: 'Casual-Mid (中配Lv.4+2科技)',
    playMode: 'casual',
    upgrades: { armor: 4, overclock: 4, supply: 4, bounty: 4 },
    tech: { starter: true, forge: true, repair: false, hunter: false },
  },
  {
    id: 'pro-max',
    label: 'Pro-Max (老练满配)',
    playMode: 'pro',
    upgrades: { armor: 8, overclock: 8, supply: 8, bounty: 8 },
    tech: { starter: true, forge: true, repair: true, hunter: true },
  },
];

function chooseBestGap(engine, color, tier, mode) {
  const s = engine.serpent;
  let bestGap = s.segments.length;
  let bestScore = -Infinity;
  const kindBase = { chain: 4000, upgrade: 2600, mix: 1400, insert: 400 };
  for (let g = 0; g <= s.segments.length; g += 1) {
    const p = s.evaluateGapPreview(g, color, tier);
    if (!p) continue;
    let score = kindBase[p.kind];
    if (mode === 'pro') {
      if (p.resultColor === 'purple' || p.resultColor === 'orange') score += 480;
      if (p.resultTier === 3) score += 920;
      if (p.resultColor === 'blue' || p.resultColor === 'green') {
        const supportCount = s.segments.filter((x) => x.color === 'blue' || x.color === 'green').length;
        score += supportCount < Math.max(2, Math.floor(s.segments.length * 0.25)) ? 550 : -220;
      }
    }
    if (score > bestScore) { bestScore = score; bestGap = g; }
  }
  return bestGap;
}

function runOne(bot, seed) {
  const e = new GameEngine();
  e.setViewport(1280, 920);
  e.upgrades = { ...bot.upgrades };
  e.tech = { ...bot.tech };
  e.startRun(seed);

  let firstLossDistrict = null;
  let actCd = bot.playMode === 'pro' ? 0.5 : 1.7;
  let focusCd = 0;

  let curDistrict = 1;
  let districtStartT = 0;
  let bossStartT = null;
  let districtKills = 0;
  let districtPeakEnemies = 0;
  let firstWaveSpawnT = null;
  let firstWaveEscortLives = [];

  const preBossSecs = {};
  const bossTtks = {};
  const killsByDistrict = {};
  const peakEnemiesByDistrict = {};
  const escortLifetimeByDistrict = {};

  e.events.on('segment:destroyed', () => {
    if (firstLossDistrict === null) firstLossDistrict = e.district;
  });

  e.events.on('boss:spawned', ({ district }) => {
    bossStartT = e.elapsedSec;
    preBossSecs[district] = Number((e.elapsedSec - districtStartT).toFixed(2));
    firstWaveSpawnT = e.elapsedSec;
    firstWaveEscortLives = [];
  });

  e.events.on('enemy:killed', ({ kind }) => {
    if (kind !== 'boss') {
      districtKills += 1;
    }
    if (firstWaveSpawnT !== null && bossStartT !== null) {
      // Track escort survival time on first wave wipe
      const aliveFirst = e.combat.enemies.filter((x) => x.isFirstEscortWave && x.hp > 0).length;
      if (aliveFirst === 0 && firstWaveEscortLives.length === 0) {
        firstWaveEscortLives.push(e.elapsedSec - firstWaveSpawnT);
      }
    }
  });

  e.events.on('district:cleared', ({ district }) => {
    if (bossStartT !== null) {
      bossTtks[district] = Number((e.elapsedSec - bossStartT).toFixed(2));
    }
    killsByDistrict[district] = districtKills;
    peakEnemiesByDistrict[district] = districtPeakEnemies;
    if (firstWaveEscortLives.length > 0) {
      escortLifetimeByDistrict[district] = Number(firstWaveEscortLives[0].toFixed(2));
    }
    curDistrict = district + 1;
    districtStartT = e.elapsedSec;
    bossStartT = null;
    firstWaveSpawnT = null;
    firstWaveEscortLives = [];
    districtKills = 0;
    districtPeakEnemies = 0;
  });

  const dt = 1 / 60;
  const maxSimSec = 140 * maxDistrict + 120;
  const maxSteps = Math.floor(maxSimSec * 60);
  let enemyProjSamples = 0;
  let sampleCount = 0;

  for (let step = 0; step < maxSteps; step += 1) {
    e.update(dt);
    if (e.phase === 'gameover' || e.district > maxDistrict) break;

    if (step % 15 === 0) {
      const nonBoss = e.combat.enemies.filter((x) => x.kind !== 'boss' && !x.retreating).length;
      if (nonBoss > districtPeakEnemies) districtPeakEnemies = nonBoss;
      enemyProjSamples += e.combat.projectiles.filter((p) => !p.fromPlayer).length;
      sampleCount += 1;
    }

    if (bot.playMode !== 'idle') {
      actCd -= dt;
      if (actCd <= 0 && e.airdrops.length > 0) {
        actCd = bot.playMode === 'pro' ? 0.55 : 1.75;
        const sorted = [...e.airdrops].sort((a, b) => b.tier - a.tier);
        const drop = sorted[0];
        const gap = chooseBestGap(e, drop.color, drop.tier, bot.playMode);
        const res = e.serpent.insertCore(gap, drop.color, drop.tier, drop.x, drop.y);
        if (res.index >= 0 || res.merged > 0 || res.mixed > 0) {
          const idx = e.airdrops.findIndex((d) => d.id === drop.id);
          if (idx >= 0) e.airdrops.splice(idx, 1);
        }
      }
      if (bot.playMode === 'pro') {
        focusCd -= dt;
        const boss = e.combat.enemies.find((x) => x.kind === 'boss');
        if (boss && focusCd <= 0) {
          focusCd = 2.6;
          // Prioritize breaking opening escort defense link first!
          const guard = e.combat.bossEncounter.getActiveInterceptGuard(e.combat.enemies, boss.id);
          if (guard) e.handleWorldTap(guard.x, guard.y);
          else e.handleWorldTap(boss.x, boss.y);
        }
        const danger = e.combat.dangerZones.find((z) => !z.fired && z.maxCharge - z.charge <= 0.55);
        if (danger) e.activateBoost();
      }
    }
  }

  const cleared = e.phase === 'gameover' ? e.district - 1 : Math.min(maxDistrict, e.district - 1);
  return {
    deadDistrict: e.phase === 'gameover' ? e.district : maxDistrict + 1,
    cleared,
    firstLossDistrict: firstLossDistrict ?? maxDistrict + 1,
    coins: e.economy.getTotalEarnedCoins(e.upgrades.bounty),
    avgEnemyProj: sampleCount > 0 ? enemyProjSamples / sampleCount : 0,
    preBossSecs,
    bossTtks,
    killsByDistrict,
    peakEnemiesByDistrict,
    escortLifetimeByDistrict,
  };
}

console.log(`\n=== TITAN SERPENT V2.0 HEADLESS BALANCE SIM (${seeds} seeds, up to D${maxDistrict}) ===`);
for (const bot of BOTS) {
  const rows = [];
  for (let s = 1; s <= seeds; s += 1) rows.push(runOne(bot, s));
  const pct = (d) => `${Math.round((rows.filter((r) => r.cleared >= d).length / rows.length) * 100)}%`;
  const medByD = (field, d, suffix = '') => {
    const vals = rows.map((r) => r[field][d]).filter((v) => typeof v === 'number');
    return fmt(median(vals), suffix);
  };
  console.log(`\n[${bot.label}]`);
  console.log(`  First Loss P50 : D${median(rows.map((r) => r.firstLossDistrict))}   | Death P50: D${median(rows.map((r) => r.deadDistrict))}   | Run Coins P50: ${Math.round(median(rows.map((r) => r.coins)) ?? 0)}`);
  console.log(`  Clear Rates    : D1=${pct(1)}  D3=${pct(3)}  D6=${pct(6)}  D9=${pct(9)}  D12=${pct(12)}`);
  console.log(`  Pre-Boss Sec   : D1=${medByD('preBossSecs', 1, 's')}  D3=${medByD('preBossSecs', 3, 's')}  D6=${medByD('preBossSecs', 6, 's')}  D9=${medByD('preBossSecs', 9, 's')}  D12=${medByD('preBossSecs', 12, 's')}`);
  console.log(`  Boss TTK P50   : D1=${medByD('bossTtks', 1, 's')}  D3=${medByD('bossTtks', 3, 's')}  D6=${medByD('bossTtks', 6, 's')}  D9=${medByD('bossTtks', 9, 's')}  D12=${medByD('bossTtks', 12, 's')}`);
  console.log(`  Escort Wipe    : D1=${medByD('escortLifetimeByDistrict', 1, 's')}  D3=${medByD('escortLifetimeByDistrict', 3, 's')}  D6=${medByD('escortLifetimeByDistrict', 6, 's')}  D12=${medByD('escortLifetimeByDistrict', 12, 's')}`);
  console.log(`  Kills / Peak   : D1=${medByD('killsByDistrict', 1)}/${medByD('peakEnemiesByDistrict', 1)}  D6=${medByD('killsByDistrict', 6)}/${medByD('peakEnemiesByDistrict', 6)}  D12=${medByD('killsByDistrict', 12)}/${medByD('peakEnemiesByDistrict', 12)}  | Avg Enemy Shots On-Screen: ${fmt(median(rows.map((r) => r.avgEnemyProj)))}`);
}
