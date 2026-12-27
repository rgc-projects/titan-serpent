import { GameEngine } from '../../core/GameEngine';
import type { SerpentId } from '../../core/data/serpents';
import { MAX_SEGMENTS, type SegmentSeed } from '../../core/systems/SerpentSystem';
import type { BossArchetype, CoreColor, CoreTier, DifficultyTierId, EnemyKind, SandboxRules, StrategicPoi, ThemeId } from '../../core/types';
import { CanvasRenderer } from '../../render/CanvasRenderer';
import { SoundEngine } from '../../render/SoundEngine';
import { battlefieldViewport } from '../../shells/viewport';
import { LabClock, resolveStageCssBox, syncRitualsIntoHistory, type DirectorSpeed } from './LabClock';
import { loadCustomScenarios, loadLabPreferences, saveCustomScenarios, saveLabPreferences } from './LabState';
import { OverlayRenderer } from './overlay/OverlayRenderer';
import { BUILTIN_SCENARIOS, cloneScenario, DEFAULT_LAB_RULES, REAL_COMBAT_RULES } from './scenarios/presets';
import {
  applyScenarioToEngine,
  clearBattlefieldInEngine,
  detonateNearestSiloInEngine,
  spawnBossInEngine,
  spawnBossFormationInEngine,
  spawnDummyInEngine,
  spawnEnemiesInEngine,
  spawnPoiInEngine,
  triggerAirstrikeInEngine,
  triggerOrbitalInEngine,
} from './scenarios/runner';
import type { LabPreferences, LabScenario, LabTelemetry, OverlayFlags, RitualTrackItem, ViewportPresetId } from './scenarios/types';

export class LabSession {
  readonly engine: GameEngine;
  readonly renderer: CanvasRenderer;
  readonly overlay: OverlayRenderer;
  readonly sound: SoundEngine;
  readonly clock = new LabClock();
  readonly prefs: LabPreferences;

  scenario: LabScenario;
  customScenarios: LabScenario[];
  selectedSegmentId: number | null = null;
  ritualHistory: RitualTrackItem[] = [];
  audioLog: Array<{ tick: number; label: string }> = [];

  private readonly dummyIds = new Set<number>();
  private readonly undoStack: SegmentSeed[][] = [];
  private rafId = 0;
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;
  private onUiRefresh: (() => void) | null = null;
  private lastUiSyncMs = 0;
  private damageSamples: Array<{ t: number; dmg: number }> = [];
  private totalDamageTracked = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly stageEl: HTMLElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Lab canvas 2D context unavailable');

    this.prefs = loadLabPreferences();
    this.customScenarios = loadCustomScenarios();

    this.engine = new GameEngine();
    this.renderer = new CanvasRenderer(ctx);
    this.overlay = new OverlayRenderer(ctx);
    this.sound = new SoundEngine(this.engine);
    this.sound.setMuted(this.prefs.muted);

    this.bindEngineTelemetry();

    const initial = this.getAllScenarios().find((s) => s.id === this.prefs.lastScenarioId) ?? BUILTIN_SCENARIOS[2];
    this.scenario = cloneScenario(initial);
    this.resizeViewport();
    this.loadScenario(this.scenario);

    this.resizeObserver = new ResizeObserver(() => this.resizeViewport());
    this.resizeObserver.observe(this.stageEl);
    this.rafId = requestAnimationFrame(this.loop);
  }

  setRefreshListener(fn: (() => void) | null): void { this.onUiRefresh = fn; }
  getAllScenarios(): LabScenario[] { return [...BUILTIN_SCENARIOS, ...this.customScenarios]; }
  persistPrefs(): void { saveLabPreferences(this.prefs); }
  setSpeed(speed: DirectorSpeed): void { this.clock.speed = speed; this.clock.paused = false; this.notifyUi(); }
  togglePause(): void { this.clock.paused = !this.clock.paused; this.notifyUi(); }
  stepOneTick(): void { this.clock.stepOneTick((dt) => this.stepEngine(dt)); this.renderFrame(); this.notifyUi(); }

  jumpToNextBurst(maxTicks = 120): boolean {
    this.clock.paused = true;
    const beforeBursts = this.ritualHistory.filter((r) => r.burstFired).length;
    for (let i = 0; i < maxTicks; i += 1) {
      this.clock.stepOneTick((dt) => this.stepEngine(dt));
      const nowBursts = this.ritualHistory.filter((r) => r.burstFired).length;
      if (nowBursts > beforeBursts) {
        this.renderFrame();
        this.notifyUi();
        return true;
      }
      if (this.engine.combat.rituals.length === 0) break;
    }
    this.renderFrame();
    this.notifyUi();
    return false;
  }

  setViewportPreset(preset: ViewportPresetId): void {
    this.prefs.viewport = preset;
    this.persistPrefs();
    this.resizeViewport();
    this.renderFrame();
    this.notifyUi();
  }

  toggleOverlay(key: keyof OverlayFlags): void {
    this.prefs.overlays[key] = !this.prefs.overlays[key];
    this.persistPrefs();
    this.renderFrame();
    this.notifyUi();
  }

  setTheme(theme: ThemeId): void {
    this.scenario.theme = theme;
    if (!this.engine.unlockedThemes.includes(theme)) this.engine.unlockedThemes.push(theme);
    this.engine.themeId = theme;
    this.engine.trialThemeId = null;
    if (this.scenario.arena !== 'empty') this.engine.combat.reset(this.engine.district, undefined, this.scenario.seed, theme);
    this.renderFrame();
    this.notifyUi();
  }

  setSerpent(serpent: SerpentId): void {
    this.scenario.serpent = serpent;
    if (!this.engine.unlockedSerpents.includes(serpent)) this.engine.unlockedSerpents.push(serpent);
    this.engine.setActiveSerpent(serpent);
    this.renderFrame();
    this.notifyUi();
  }

  setDifficulty(tier: DifficultyTierId): void {
    this.scenario.difficulty = tier;
    this.engine.armory.bestDistrict = Math.max(this.engine.armory.bestDistrict, 48);
    this.engine.setDifficultyTier(tier);
    this.renderFrame();
    this.notifyUi();
  }

  isRealCombatMode(): boolean {
    const r = this.scenario.rules;
    return !r.playerInvincible && r.autoSpawn && r.autoSupply && r.autoBoss && r.playerWeapons && r.enemyWeapons;
  }

  toggleRealCombatMode(): void {
    const nextReal = !this.isRealCombatMode();
    this.scenario.rules = nextReal ? { ...REAL_COMBAT_RULES } : { ...DEFAULT_LAB_RULES };
    this.engine.devRules = { ...this.scenario.rules };
    this.engine.serpent.devInvincible = this.scenario.rules.playerInvincible;
    if (nextReal) {
      this.prefs.overlays.hud = true;
      if (this.engine.combat.buildings.length === 0) this.clearBattlefield(true);
      if (this.engine.phase === 'gameover') this.loadScenario(this.scenario);
    }
    this.renderFrame();
    this.notifyUi();
  }

  triggerOrbital(mode: 'single' | 'barrage', count = 3): void {
    if (this.clock.paused) this.clock.paused = false;
    triggerOrbitalInEngine(this.engine, mode, count);
    this.renderFrame();
    this.notifyUi();
  }

  spawnPoi(kind: StrategicPoi): void { spawnPoiInEngine(this.engine, kind); this.renderFrame(); }
  detonateSilo(): void { detonateNearestSiloInEngine(this.engine); this.renderFrame(); }
  toggleControlMode(): void {
    const next = this.engine.controlMode === 'manual' ? 'auto_cruise' : 'manual';
    this.scenario.controlMode = next;
    this.engine.setControlMode(next);
    this.notifyUi();
  }
  reviveInPlace(): void {
    if (this.engine.phase === 'gameover') { this.engine.reviveUsed = false; this.engine.reviveWithAd(); }
    else { this.engine.serpent.headCoreHp = this.engine.serpent.headCoreMaxHp; this.engine.serpent.healAll(999, 1); }
    this.renderFrame();
    this.notifyUi();
  }
  setRule<K extends keyof Required<SandboxRules>>(key: K, value: boolean): void {
    this.scenario.rules[key] = value;
    this.engine.devRules = { ...this.scenario.rules };
    this.engine.serpent.devInvincible = this.scenario.rules.playerInvincible;
    this.notifyUi();
  }
  setMuted(muted: boolean): void { this.prefs.muted = muted; this.sound.setMuted(muted); this.persistPrefs(); this.notifyUi(); }

  loadScenario(next: LabScenario, seedOverride?: number): void {
    this.scenario = cloneScenario(next);
    if (seedOverride !== undefined) this.scenario.seed = seedOverride;
    this.prefs.lastScenarioId = this.scenario.id;
    this.persistPrefs();

    this.clock.reset();
    this.ritualHistory = [];
    this.audioLog = [];
    this.dummyIds.clear();
    this.damageSamples = [];
    this.totalDamageTracked = 0;
    this.undoStack.length = 0;

    applyScenarioToEngine(this.engine, this.scenario, {
      onBossSpawn: (district, hpMult) => this.spawnBoss(district, hpMult),
      onDummySpawn: () => this.spawnDummy(),
    });

    this.selectedSegmentId = this.engine.serpent.segments[0]?.id ?? null;
    this.engine.setViewport(this.engine.viewWidth, this.engine.viewHeight);
    this.renderFrame();
    this.notifyUi();
  }

  captureCurrentScenario(customName?: string): LabScenario {
    const snap = cloneScenario(this.scenario);
    snap.chain = this.engine.serpent.segments.map((seg) => ({ color: seg.color, tier: seg.tier }));
    snap.theme = this.engine.themeId;
    snap.district = this.engine.district;
    snap.arena = this.engine.combat.buildings.length === 0 ? 'empty' : 'city';
    if (customName) {
      snap.id = `custom.${Date.now()}`;
      snap.name = customName;
      snap.description = `${snap.chain.length}节 · 第${snap.district}区 · Seed ${snap.seed}`;
      this.customScenarios = [snap, ...this.customScenarios.filter((c) => c.id !== snap.id)].slice(0, 20);
      saveCustomScenarios(this.customScenarios);
      this.notifyUi();
    }
    return snap;
  }

  /** Chain Composer operations (push undo snapshot before mutating) */
  private pushUndo(): void {
    const cur = this.engine.serpent.segments.map((s) => ({ color: s.color, tier: s.tier }));
    this.undoStack.push(cur);
    if (this.undoStack.length > 30) this.undoStack.shift();
  }

  undoChain(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.engine.serpent.reset(prev);
    this.selectedSegmentId = this.engine.serpent.segments[0]?.id ?? null;
    this.renderFrame();
    this.notifyUi();
    return true;
  }

  applyChainSeeds(seeds: SegmentSeed[]): void {
    this.pushUndo();
    this.engine.serpent.reset(seeds.slice(0, MAX_SEGMENTS));
    this.selectedSegmentId = this.engine.serpent.segments[0]?.id ?? null;
    this.renderFrame();
    this.notifyUi();
  }

  appendSegment(color: CoreColor, tier: CoreTier, liveInsert = false): void {
    const s = this.engine.serpent;
    if (liveInsert) {
      const gap = s.segments.length;
      const pt = s.getGapPoint(gap);
      s.insertCore(gap, color, tier, pt.x + 110, pt.y - 70);
      this.syncRitualHistory();
      this.renderFrame();
      this.notifyUi();
      return;
    }
    if (s.segments.length >= MAX_SEGMENTS) return;
    this.pushUndo();
    const next = [...s.segments.map((seg) => ({ color: seg.color, tier: seg.tier })), { color, tier }];
    s.reset(next);
    this.selectedSegmentId = s.segments[s.segments.length - 1]?.id ?? null;
    this.renderFrame();
    this.notifyUi();
  }

  insertAtGapLive(gap: number, color: CoreColor, tier: CoreTier): void {
    const s = this.engine.serpent;
    const pt = s.getGapPoint(gap);
    s.insertCore(gap, color, tier, pt.x + 110, pt.y - 75);
    this.syncRitualHistory();
    this.renderFrame();
    this.notifyUi();
  }

  removeSegmentById(segmentId: number): void {
    const s = this.engine.serpent;
    const idx = s.segments.findIndex((seg) => seg.id === segmentId);
    if (idx < 0) return;
    this.pushUndo();
    const next = s.segments.filter((_, i) => i !== idx).map((seg) => ({ color: seg.color, tier: seg.tier }));
    s.reset(next);
    this.selectedSegmentId = s.segments[Math.min(idx, s.segments.length - 1)]?.id ?? null;
    this.renderFrame();
    this.notifyUi();
  }

  reorderSegment(fromIdx: number, toIdx: number): void {
    const s = this.engine.serpent;
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= s.segments.length || toIdx >= s.segments.length) return;
    this.pushUndo();
    const seeds = s.segments.map((seg) => ({ color: seg.color, tier: seg.tier }));
    const [moved] = seeds.splice(fromIdx, 1);
    seeds.splice(toIdx, 0, moved);
    s.reset(seeds);
    this.selectedSegmentId = s.segments[toIdx]?.id ?? null;
    this.renderFrame();
    this.notifyUi();
  }

  triggerGoldenTripleChain(): void {
    const golden = BUILTIN_SCENARIOS.find((s) => s.id === 'forge.triple-mix-triple')!;
    this.loadScenario(golden);
    this.clock.speed = 0.35;
    this.clock.paused = false;
    this.insertAtGapLive(2, 'red', 1);
  }

  spawnAirdrop(color: CoreColor, tier: 1 | 2): void {
    const s = this.engine.serpent;
    const drop = this.engine.spawnBattlefieldAirdrop(s.headX + 165, s.headY - 105, color);
    drop.tier = tier;
    drop.golden = tier === 2;
    this.renderFrame();
    this.notifyUi();
  }

  spawnBoss(district = this.engine.district, hpMult = 1, archetype?: BossArchetype): void { spawnBossInEngine(this.engine, district, hpMult, archetype); this.renderFrame(); this.notifyUi(); }
  spawnBossFormation(district: number, archetypes: readonly BossArchetype[], hpMult = 1): void { spawnBossFormationInEngine(this.engine, district, archetypes, hpMult); this.renderFrame(); this.notifyUi(); }
  spawnEnemyUnit(kind: Exclude<EnemyKind, 'boss'>, count = 1): void { spawnEnemiesInEngine(this.engine, kind, count); this.renderFrame(); this.notifyUi(); }
  spawnDummy(): void { this.dummyIds.add(spawnDummyInEngine(this.engine)); this.renderFrame(); this.notifyUi(); }
  clearBattlefield(keepBuildings: boolean): void { this.dummyIds.clear(); clearBattlefieldInEngine(this.engine, keepBuildings, this.scenario.seed); this.renderFrame(); this.notifyUi(); }
  triggerBossAirstrike(): void { triggerAirstrikeInEngine(this.engine); this.renderFrame(); }

  getTelemetry(): LabTelemetry {
    const now = this.engine.elapsedSec;
    this.damageSamples = this.damageSamples.filter((s) => now - s.t <= 5);
    const dmg5 = this.damageSamples.reduce((sum, s) => sum + s.dmg, 0);
    return {
      fps: this.clock.fps, tick: this.clock.tickCount, elapsedSec: now,
      segments: this.engine.serpent.segments.length, enemies: this.engine.combat.enemies.length,
      projectiles: this.engine.combat.projectiles.length, vfx: this.engine.combat.vfx.length,
      rituals: this.engine.combat.rituals.length, hitstopMs: Math.round(this.engine.hitstopTimer * 1000),
      trauma: Math.round(this.engine.cameraTrauma * 100), liveDps: Math.round(dmg5 / Math.max(0.25, Math.min(5, now))),
      totalDamage: Math.round(this.totalDamageTracked),
    };
  }

  resizeViewport(): void {
    const rect = this.stageEl.getBoundingClientRect();
    const { cssW, cssH } = resolveStageCssBox(this.prefs.viewport, Math.max(240, Math.floor(rect.width)), Math.max(220, Math.floor(rect.height)));
    const { width, height } = battlefieldViewport(cssW / Math.max(1, cssH));
    this.engine.setViewport(width, height);
    this.renderer.resize(width, height, window.devicePixelRatio || 1, cssW, cssH);
  }

  takeScreenshot(): void {
    this.renderFrame();
    const a = document.createElement('a');
    a.href = this.canvas.toDataURL('image/png');
    a.download = `titan-lab-${this.scenario.id}-t${this.clock.tickCount}.png`;
    a.click();
  }

  dispose(): void { this.disposed = true; cancelAnimationFrame(this.rafId); this.resizeObserver?.disconnect(); this.sound.dispose(); this.onUiRefresh = null; }

  private bindEngineTelemetry(): void {
    const logAudio = (label: string) => {
      this.audioLog.unshift({ tick: this.clock.tickCount, label });
      if (this.audioLog.length > 20) this.audioLog.pop();
    };
    this.engine.events.on('core:inserted', (p) => { if (!p.mergedImmediately) logAudio(`插入 ${p.color}★${p.tier}`); });
    this.engine.events.on('core:merged', (p) => logAudio(`三连升星 ${p.color}★${p.tier} (连锁×${p.chainDepth})`));
    this.engine.events.on('core:mixed', (p) => logAudio(`混色锻造 → ${p.color}★${p.tier}`));
    this.engine.events.on('boss:spawned', (p) => logAudio(`Boss降临 ${p.name}`));
    this.engine.events.on('boss:part_destroyed', (p) => logAudio(`Boss部位击破 ${p.part}`));
    this.engine.events.on('boss:enraged', () => logAudio('Boss过载狂暴'));
    this.engine.events.on('head:breath', () => logAudio('头部龙息喷火'));
    this.engine.events.on('orbital:lock', (p) => logAudio(p.isBarrage ? `天基饱和齐射 ×${p.salvoCount ?? 3}` : '天基武器锁定'));
    this.engine.events.on('orbital:calibrate', (p) => logAudio(p.step >= 4 ? '天基锁死确认' : `天基校准 ${p.step}/3`));
    this.engine.events.on('orbital:impact', (p) => logAudio(`天基命中 (毁${p.coreDestroyed}/挡${p.shieldBlocked})`));
  }

  private sumEnemyHp(): number {
    return this.engine.combat.enemies.reduce((sum, e) => sum + e.hp, 0);
  }

  private stepEngine(simDt: number): number {
    const hpBefore = this.sumEnemyHp();
    const steps = this.engine.update(simDt);
    const hpAfter = this.sumEnemyHp();
    if (hpBefore > hpAfter) {
      const dealt = hpBefore - hpAfter;
      this.totalDamageTracked += dealt;
      this.damageSamples.push({ t: this.engine.elapsedSec, dmg: dealt });
    }
    // Keep invulnerable dummies topped off & passive
    for (const e of this.engine.combat.enemies) {
      if (this.dummyIds.has(e.id)) {
        e.hp = e.maxHp;
        e.fireCooldown = 9999;
      }
    }
    this.syncRitualHistory();
    return steps;
  }

  private syncRitualHistory(): void {
    syncRitualsIntoHistory(this.engine.combat.rituals, this.ritualHistory, this.clock.tickCount);
  }

  renderFrame(): void {
    this.renderer.render(this.engine, this.clock.renderSec);
    this.overlay.render(this.engine, this.clock.renderSec, this.prefs.overlays, this.selectedSegmentId, this.prefs.muted);
  }

  private notifyUi(): void {
    this.onUiRefresh?.();
  }

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    const realDt = this.clock.sampleRealDt(nowMs);
    this.clock.advance(realDt, (dt) => this.stepEngine(dt));
    if (!this.clock.paused) this.sound.updateBgm(this.engine);
    this.renderFrame();
    if (nowMs - this.lastUiSyncMs >= 110) {
      this.lastUiSyncMs = nowMs;
      this.notifyUi();
    }
    this.rafId = requestAnimationFrame(this.loop);
  };
}
