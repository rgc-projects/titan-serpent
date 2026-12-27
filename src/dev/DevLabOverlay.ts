import type { GameEngine } from '../core/GameEngine';
import { createDefaultSave, type GameSaveV2 } from '../core/save';
import { getDifficultyConfig } from '../core/data/difficulty';
import { POI_SPECS } from '../core/data/strategicPois';
import { gutsMultiplier } from '../core/data/survival';
import type { CoreColor, CoreTier, StrategicPoi, ThemeId } from '../core/types';
import { MAX_SEGMENTS, type SegmentSeed } from '../core/systems/SerpentSystem';

interface StagePreset {
  readonly label: string;
  readonly district: number;
  readonly segments: number;
  readonly upgradeLv: number;
  readonly t2Ratio: number;
  readonly t3Ratio: number;
  readonly spawnBoss?: boolean;
  readonly seedPoi?: boolean;
  readonly preProgress?: number;
}

const STAGE_PRESETS: readonly StagePreset[] = [
  { label: 'D1 开荒·5节', district: 1, segments: 5, upgradeLv: 0, t2Ratio: 0, t3Ratio: 0, seedPoi: true },
  { label: 'D3 高潮·12节', district: 3, segments: 12, upgradeLv: 1, t2Ratio: 0.35, t3Ratio: 0, preProgress: 0.35 },
  { label: 'D6 中期·24节', district: 6, segments: 24, upgradeLv: 3, t2Ratio: 0.65, t3Ratio: 0.15, seedPoi: true, preProgress: 0.45 },
  { label: 'D10 Ω Boss·42节', district: 10, segments: 42, upgradeLv: 6, t2Ratio: 0.55, t3Ratio: 0.35, spawnBoss: true },
  { label: 'D15 无尽·85节', district: 15, segments: 85, upgradeLv: 8, t2Ratio: 0.45, t3Ratio: 0.45, preProgress: 0.4 },
  { label: 'D24 终局·150节', district: 24, segments: 150, upgradeLv: 8, t2Ratio: 0.35, t3Ratio: 0.60, preProgress: 0.5 },
];

/** Builds a realistic, zero-auto-merge conflict chain of `count` segments with balanced offense + shield + repair. */
function buildRealisticChain(count: number, t2Ratio: number, t3Ratio: number): SegmentSeed[] {
  if (count <= 5) {
    return [
      { color: 'shield', tier: 1 },
      { color: 'red', tier: 1 },
      { color: 'red', tier: 1 },
      { color: 'orange', tier: 1 },
      { color: 'green', tier: 1 },
    ];
  }
  // Realistic player build (~20% support, ~80% offense) with strict primary/secondary alternation (zero auto-merge conflicts!)
  const pattern: CoreColor[] = ['shield', 'orange', 'red', 'purple', 'yellow', 'green', 'red', 'orange', 'blue', 'purple'];
  const out: SegmentSeed[] = [];
  const t3Count = Math.round(count * t3Ratio);
  const t2Count = Math.round(count * t2Ratio);
  for (let i = 0; i < count; i += 1) {
    const tier: CoreTier = i < t3Count ? 3 : i < t3Count + t2Count ? 2 : 1;
    out.push({ color: pattern[i % pattern.length], tier });
  }
  return out;
}

/** The first shortcut swaps in an ephemeral wallet. Reload to leave the sandbox. */
export function mountWaveTools(engine: GameEngine, prepare: (save?: GameSaveV2) => void, openArmory: () => void) {
  let sandbox = false;
  let serial = 0;
  let invincible = false;
  let fps = 60;
  let frames = 0;
  let lastFpsAt = performance.now();

  const root = document.createElement('aside');
  root.className = 'titan-wave-tools';
  const toggle = document.createElement('button');
  toggle.className = 'twt-toggle';
  const panel = document.createElement('nav');
  toggle.textContent = 'V2 · F8';
  toggle.title = '战局阶段直达与实时检视（独立测试存档，刷新退出）';
  panel.hidden = true;

  const telemetry = document.createElement('div');
  telemetry.className = 'twt-telemetry';
  panel.appendChild(telemetry);

  engine.events.on('run:started', () => document.body.classList.add('titan-in-battle'));
  root.append(toggle, panel);
  document.body.appendChild(root);

  const ensureSandbox = () => {
    if (!sandbox) {
      const save = createDefaultSave();
      save.unlockedThemes = ['industrial', 'cyber', 'alien'];
      save.bestDistrict = 24;
      save.coins = 300000;
      save.purpleEverCrafted = true;
      save.tutorialCompleted = true;
      prepare(save);
      sandbox = true;
      toggle.textContent = '沙盒 · F8';
    } else {
      prepare();
    }
    engine.devRules = { ...(engine.devRules ?? {}), playerInvincible: invincible };
  };

  const spawnPoiNearHead = (kind: StrategicPoi, dist = 300) => {
    const s = engine.serpent;
    const x = s.headX + Math.cos(s.headAngle) * dist;
    const y = s.headY + Math.sin(s.headAngle) * dist;
    const target = engine.combat.buildings.filter(b => !b.poi && b.kind !== 'reactor')
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (!target) return;
    const mult = getDifficultyConfig(engine.district, engine.difficultyTier).buildingHpMult;
    const hp = Math.round(POI_SPECS[kind].hp * mult);
    Object.assign(target, {
      poi: kind, poiActivated: false, poiRewarded: false, destroyed: false,
      collapseTimer: 0, hp, maxHp: hp,
    });
  };

  const jumpToStage = (preset: StagePreset) => {
    ensureSandbox();
    const lv = preset.upgradeLv;
    engine.upgrades = { armor: lv, overclock: lv, supply: lv, bounty: lv };
    engine.tech = {
      starter: lv >= 2,
      forge: lv >= 3,
      repair: lv >= 6,
      hunter: lv >= 6,
    };
    engine.startRun(37 + preset.district * 13);
    engine.district = preset.district;
    const cfg = getDifficultyConfig(preset.district, engine.difficultyTier);
    engine.combat.reset(preset.district, undefined, 37 + preset.district * 13, engine.trialThemeId ?? engine.themeId);
    engine.destructionTarget = cfg.targetDestruction;
    if (preset.preProgress) {
      engine.combat.destruction = Math.round(cfg.targetDestruction * preset.preProgress);
      engine.destruction = engine.combat.destruction;
      engine.combat.districtElapsedSec = Math.round(cfg.minPreBossSec * preset.preProgress);
    }
    const chain = buildRealisticChain(preset.segments, preset.t2Ratio, preset.t3Ratio);
    engine.serpent.reset(chain);
    engine.serpent.headCoreHp = engine.serpent.headCoreMaxHp;
    engine.serpent.headRepairLock = 0;
    engine.devRules = { ...(engine.devRules ?? {}), playerInvincible: invincible };

    if (preset.seedPoi) {
      spawnPoiNearHead('core_vault', 290);
      if (preset.district >= 4) spawnPoiNearHead('prism_spire', 360);
    }
    if (preset.spawnBoss) {
      engine.combat.destruction = cfg.targetDestruction;
      engine.destruction = cfg.targetDestruction;
      engine.combat.districtElapsedSec = cfg.minPreBossSec;
      engine.combat.spawnBoss(preset.district, engine.serpent.headX, engine.serpent.headY);
    }
    engine.bannerText = `已直达 ${preset.label} · ${invincible ? '无敌演示' : '真实对战'}`;
    engine.bannerTimer = 2.4;
  };

  const jumpDistrictDelta = (delta: number) => {
    ensureSandbox();
    const nextD = Math.max(1, Math.min(48, (engine.phase === 'playing' ? engine.district : 1) + delta));
    const segs = Math.min(MAX_SEGMENTS, Math.max(5, engine.phase === 'playing' ? engine.serpent.segments.length : 12));
    jumpToStage({
      label: `D${nextD} 战区`,
      district: nextD,
      segments: segs,
      upgradeLv: Math.min(8, Math.floor(nextD / 2)),
      t2Ratio: nextD >= 4 ? 0.5 : 0.2,
      t3Ratio: nextD >= 9 ? 0.35 : 0,
      preProgress: 0.3,
    });
  };

  const addSection = (title: string) => {
    const hdr = document.createElement('div');
    hdr.className = 'twt-sec';
    hdr.textContent = title;
    panel.appendChild(hdr);
    const grid = document.createElement('div');
    grid.className = 'twt-grid';
    panel.appendChild(grid);
    return grid;
  };

  const addBtn = (container: HTMLElement, label: string, run: () => void, opts?: { battle?: boolean; keepOpen?: boolean; cls?: string }) => {
    const btn = document.createElement('button');
    btn.textContent = label;
    if (opts?.cls) btn.className = opts.cls;
    btn.onclick = () => {
      if (!opts?.keepOpen) panel.hidden = true;
      ensureSandbox();
      if (opts?.battle !== false && engine.phase !== 'playing') engine.startRun(37);
      run();
      updateTelemetry();
    };
    container.appendChild(btn);
    return btn;
  };

  // Section 1: Instant Stage Snapshots (Real Combat by default!)
  const stageGrid = addSection('一键直达战局阶段');
  for (const preset of STAGE_PRESETS) {
    addBtn(stageGrid, preset.label, () => jumpToStage(preset), { battle: false, cls: 'twt-stage' });
  }

  // Section 2: Live Combat & Difficulty Controls
  const ctrlGrid = addSection('战局实时控制');
  const invBtn = addBtn(ctrlGrid, '无敌: 关(真实)', () => {
    invincible = !invincible;
    engine.devRules = { ...(engine.devRules ?? {}), playerInvincible: invincible };
    invBtn.textContent = invincible ? '无敌: 开(锁血)' : '无敌: 关(真实)';
    invBtn.classList.toggle('twt-on', invincible);
  }, { battle: false, keepOpen: true });
  addBtn(ctrlGrid, '召唤本区 Boss', () => {
    if (!engine.combat.bossSpawned) {
      const cfg = getDifficultyConfig(engine.district, engine.difficultyTier);
      engine.combat.destruction = cfg.targetDestruction;
      engine.destruction = cfg.targetDestruction;
      engine.combat.districtElapsedSec = cfg.minPreBossSec;
      engine.combat.spawnBoss(engine.district, engine.serpent.headX, engine.serpent.headY);
    }
  });
  addBtn(ctrlGrid, '⚡ 天基打击', () => {
    if (engine.phase === 'playing' && engine.serpentCollapseTimer <= 0) {
      engine.combat.triggerOrbitalStrike(engine.serpent);
    }
  });
  addBtn(ctrlGrid, '☄ 饱和齐射 ×3', () => {
    if (engine.phase === 'playing' && engine.serpentCollapseTimer <= 0) {
      engine.combat.triggerOrbitalBarrage(engine.serpent, 3);
    }
  });
  addBtn(ctrlGrid, '上一战区 -1D', () => jumpDistrictDelta(-1), { battle: false });
  addBtn(ctrlGrid, '下一战区 +1D', () => jumpDistrictDelta(1), { battle: false });

  // Section 3: Serpents & Biomes (Cross-Map Mix)
  const rigGrid = addSection('三蛇与三地图混搭');
  addBtn(rigGrid, '工业蛇', () => engine.setActiveSerpent('industrial'), { battle: false });
  addBtn(rigGrid, '赛博蛇', () => engine.setActiveSerpent('cyber'), { battle: false });
  addBtn(rigGrid, '异星蛇', () => engine.setActiveSerpent('alien'), { battle: false });
  const setMap = (theme: ThemeId) => {
    engine.setActiveTheme(theme);
    if (engine.phase === 'playing') {
      engine.combat.reset(engine.district, undefined, 37 + engine.district * 13, theme);
    }
  };
  addBtn(rigGrid, '地球图', () => setMap('industrial'), { battle: false });
  addBtn(rigGrid, '赛博图', () => setMap('cyber'), { battle: false });
  addBtn(rigGrid, '异星图', () => setMap('alien'), { battle: false });

  // Section 4: Instant Injection
  const fxGrid = addSection('特殊事件与军械库');
  addBtn(fxGrid, '+30 节', () => {
    const s = engine.serpent;
    const colors: CoreColor[] = ['shield', 'red', 'green', 'blue', 'orange', 'yellow', 'purple'];
    for (let i = 0; i < 30 && s.segments.length < MAX_SEGMENTS; i++) {
      s.insertCore(s.segments.length, colors[i % colors.length], 2);
    }
  });
  addBtn(fxGrid, '星核金库', () => spawnPoiNearHead('core_vault'));
  addBtn(fxGrid, '棱镜尖塔', () => spawnPoiNearHead('prism_spire'));
  addBtn(fxGrid, 'Ω 星核雨', () => {
    engine.rewardDrops.commit({
      id: 'lab' + ++serial, source: 'boss', committed: false,
      cores: (['orange', 'purple', 'green', 'red', 'yellow', 'blue', 'shield'] as const).map(color => ({ color, tier: 2 })),
    });
    engine.serpent.activateOverdrive();
  });
  addBtn(fxGrid, '军械库', () => {
    engine.showTitle();
    document.body.classList.remove('titan-in-battle');
    openArmory();
  }, { battle: false });

  const updateTelemetry = () => {
    const s = engine.serpent;
    const ratio = s.headCoreHp / Math.max(1, s.headCoreMaxHp);
    const guts = gutsMultiplier(ratio);
    const gutsTag = engine.ospGrace > 0 ? 'OSP保护' : guts < 0.7 ? '红血62%' : guts < 0.9 ? '韧性80%' : '满态';
    telemetry.textContent =
      `D${engine.district} · ${s.segments.length}/${MAX_SEGMENTS}节 · 头甲 ${Math.ceil(s.headCoreHp)}/${s.headCoreMaxHp}(${gutsTag}) · 缩放 ${engine.cameraZoom.toFixed(2)}x · ${fps}FPS`;
  };

  const tickFps = (now: number) => {
    frames += 1;
    if (now - lastFpsAt >= 400) {
      fps = Math.round((frames * 1000) / Math.max(1, now - lastFpsAt));
      frames = 0;
      lastFpsAt = now;
      if (!panel.hidden) updateTelemetry();
    }
    requestAnimationFrame(tickFps);
  };
  requestAnimationFrame(tickFps);

  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) updateTelemetry();
  };
  window.addEventListener('keydown', ev => {
    if (ev.code === 'F8' && !ev.repeat) toggle.click();
  });
}
