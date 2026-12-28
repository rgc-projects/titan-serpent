import { activateDome } from './systems/ShieldDomes';
import { FixedStepAccumulator, SeededRng, TypedEventBus } from '@rgc/game-kit/core';
import { normalizeArmory, type StartSector } from './data/armory';
import { bossCoreShower, canDropShield, countAdjacentShieldPairs, poiRewards, primaryCore, rareCore, shieldLimit, type RewardCore, type ShieldReserver } from './data/coreRewards';
import { ArmorySystem } from './systems/ArmorySystem';
import { MAX_AMBIENT_DROPS, RewardDropSystem } from './systems/RewardDropSystem';
import { getBossTierSpec } from './data/bossTiers';
import {
  capIncomingDamage,
  computeShieldDamage,
  difficultyTierToSector,
  getBossPartWorldPosition,
  getDifficultyConfig,
  pickPriorityBossPart,
  sectorToDifficultyTier,
} from './data/difficulty';
import { BOSS_ENTRANCE_PROFILES } from './data/enemies';
import { bossRig } from './data/factions';
import { getMetaStats, TACTICAL_TECH_MAP, type TacticalTechSpec } from './data/metaTech';
import { SERPENTS, type SerpentId } from './data/serpents';
import { BURST_PROTECTION, gutsMultiplier, tickTimer } from './data/survival';
import { getThemeProfile } from './data/themes';
import { getUpgradeCost, UPGRADE_CONFIGS } from './data/waves';
import { getWeaponSpec } from './data/weapons';
import { CAMERA_ZOOMS, type CameraZoomPreset, migrateGameSave, type ActiveRunSnapshot, type GameSaveV2 } from './save';
import { CombatSystem } from './systems/CombatSystem';
import { DifficultyDirector } from './systems/DifficultyDirector';
import { RunEconomy } from './systems/RunEconomy';
import { MAX_SEGMENTS, SerpentSystem } from './systems/SerpentSystem';
import type {
  AirdropCore,
  BossEntranceState,
  ControlMode,
  CoreColor,
  CoreTier,
  CoreEventMap,
  DamageWindow,
  DifficultyTierId,
  DragState,
  GamePhase,
  MetaLevels,
  PrimaryColor,
  QuickDockPolicy,
  SandboxRules,
  SteeringInput,
  TacticalTech,
  TechKey,
  ThemeId,
  TouchJoystickState,
  TraySlot,
  UpgradeKey,
} from './types';
import { WORLD_HEIGHT, WORLD_WIDTH } from './types';

export interface RunOptions {
  startDistrict?: StartSector;
  difficultyTier?: DifficultyTierId;
  vanguardAdBoost?: boolean;
}
const MIN_DROP_COOLDOWN = 2.2;
const DRAG_SCALE = 0.18;

const VANGUARD_COLORS = new Set<string>(['red', 'yellow', 'blue', 'green', 'shield']);

export class GameEngine {
  readonly events = new TypedEventBus<CoreEventMap>();
  readonly stepper = new FixedStepAccumulator(1 / 60);
  readonly serpent: SerpentSystem;
  readonly combat: CombatSystem;
  readonly director = new DifficultyDirector();
  readonly economy = new RunEconomy();
  rng = new SeededRng(1337);
  runSeed = 1337;
  declare devRules?: Readonly<SandboxRules>;

  private currentPhase: GamePhase = 'title';
  get phase(): GamePhase { return this.currentPhase; }
  set phase(value: GamePhase) {
    if (value !== 'playing') this.dockIds.length = 0;
    this.currentPhase = value;
  }
  themeId: ThemeId = 'industrial';
  trialThemeId: ThemeId | null = null;
  private trialReturnTheme: ThemeId | null = null;
  private preview: { kind: 'skin' | 'theme'; id: ThemeId } | null = null;

  get displaySerpent(): ThemeId {
    return this.phase === 'title' && this.preview?.kind === 'skin' ? this.preview.id : this.activeSerpent;
  }

  get displayTheme(): ThemeId {
    return this.phase === 'title' && this.preview?.kind === 'theme' ? this.preview.id : this.trialThemeId ?? this.themeId;
  }

  previewTitle(kind?: 'skin' | 'theme', id?: ThemeId): void {
    if (this.phase !== 'title') return;
    const prior = this.displayTheme;
    this.preview = kind && id ? { kind, id } : null;
    if (prior !== this.displayTheme) this.combat.reset(1, {}, 1337, this.displayTheme);
    this.refreshTitleFormation();
  }

  refreshTitleFormation(): void {
    if (this.phase !== 'title') return;
    this.serpent.reset(normalizeArmory(this.armory.state).slots);
    for (const seg of this.serpent.segments) {
      if (seg.color === 'shield') activateDome(seg, this.displaySerpent);
    }
    this.serpent.headCoreHp = this.serpent.headCoreMaxHp;
    this.updateTitle(0);
  }

  unlockedThemes: ThemeId[] = ['industrial'];
  themeAdProgress: Record<ThemeId, number> = { industrial: 0, cyber: 0, alien: 0 };
  unlockedSerpents: SerpentId[] = ['industrial'];
  serpentAdProgress: Record<SerpentId, number> = { industrial: 0, cyber: 0, alien: 0 };
  controlMode: ControlMode = 'auto_cruise';
  district = 1;
  destruction = 0;
  destructionTarget = 100;
  score = 0;
  runCoins = 0;
  lastRunCoins = 0;
  timeScale = 1;
  comboCount = 0;
  comboTimer = 0;
  colorMixUnlocked = true;
  hitstopTimer = 0;
  screenShake = 0;
  cameraTrauma = 0;
  kickX = 0;
  kickY = 0;
  bossEntrance: BossEntranceState | null = null;
  cameraZoom = 1;
  cameraZoomPreset: CameraZoomPreset = 'standard';
  // Unconfigured legacy saves retain the original long-chain camera curve.
  autoZoom?: boolean;
  cameraX = WORLD_WIDTH * 0.5;
  cameraY = WORLD_HEIGHT * 0.54;
  viewWidth = 1280;
  viewHeight = 920;
  steeringInput: SteeringInput = { steerTarget: null, steerDir: null, boost: false, autoTarget: null };
  touchJoystick: TouchJoystickState = {
    active: false, engaged: false, originX: 0, originY: 0, knobX: 0, knobY: 0, radius: 56, dirX: 0, dirY: 0, magnitude: 0,
  };
  private manualOverrideTimer = 0;
  elapsedSec = 0;
  totalBuildingsDestroyed = 0;
  runBossesDefeated = 0;
  runMerges = 0;
  runMaxChain = 0;
  runEndReason: 'defeat' | 'extracted' = 'defeat';
  private tacticalAirdropSectors = new Set<number>();
  reviveUsed = false;
  get vanguardActive(): boolean { return this.economy.vanguardActive; }
  vanguardOverdriveTimer = 0;
  private lastRunTopUpCoins = 0;
  doubleCoinsClaimed = false;
  tutorialCompleted = false;
  /** Interactive first-run tutorial stage: 0=drag airdrop, 1=merge/mix, 2=focus/boost, 3=done */
  tutorialStep: 0 | 1 | 2 | 3 = 3;
  tutorialStepTimer = 0;
  private tutorialMixDrop?: AirdropCore;
  bannerText = '';
  bannerTimer = 0;
  crisisBanner: { text: string; tone: 'critical' | 'warning' | 'block'; timer: number; maxTimer: number; age: number } | null = null;
  segmentLossFlashTimer = 0;
  private recentLossEvents: Array<{ t: number; count: number }> = [];
  private lastHeadCriticalSec = -99;
  private lastSeverCalloutSec = -1;
  private pendingSeverLoss = 0;
  private districtStartChain: Array<{ color: CoreColor; tier: CoreTier }> = [];
  private recentChainHistory: Array<{ t: number; score: number; seeds: Array<{ color: CoreColor; tier: CoreTier }> }> = [];
  private lastChainSnapshotSec = -99;
  tray: TraySlot[] = [];
  readonly armory = new ArmorySystem();
  readonly rewardDrops = new RewardDropSystem(this.events, this);
  get airdrops(): AirdropCore[] { return this.rewardDrops.field; }
  set airdrops(drops: AirdropCore[]) { this.rewardDrops.field = drops; }
  get rewardQueue() { return this.rewardDrops.rewardQueue; }
  quickDockPolicy: QuickDockPolicy = 'expand';
  private dockIds: number[] = [];
  private dockTimer = 0;
  private lootRng = new SeededRng(1337);
  private screenScaleX = 1;
  private screenScaleY = 1;
  private tapStartX = 0;
  private tapStartY = 0;
  private tapDuration = 0;
  private tapDistance = 0;
  drag: DragState | null = null;
  upgrades: MetaLevels = { armor: 0, overclock: 0, supply: 0, bounty: 0 };
  tech: TacticalTech = { starter: false, forge: false, repair: false, hunter: false };

  private mergedCount = 0;
  private dropTimer = 0;
  private sinceLastDrop = 0;
  private recentDropColors: CoreColor[] = [];
  ambientShieldPity = 0;
  private dragStartWorldX = 0;
  private dragStartWorldY = 0;
  private headDamageHistory: DamageWindow[] = [];
  private emergencyRepairUsed = false;
  private highHpBurstAt = -Infinity;
  ospCooldown = 0;
  ospGrace = 0;
  private nextMilestone = 50;
  private collapseIndex = 0;

  get combatTime(): number { return this.serpent.combatTime; }
  get difficultyTier(): DifficultyTierId { return sectorToDifficultyTier(this.armory.selectedStartDistrict); }
  setDifficultyTier(tier: DifficultyTierId): boolean {
    return this.armory.selectSector(difficultyTierToSector(tier));
  }
  get activeSerpent(): SerpentId { return this.serpent.activeSerpent; }
  set activeSerpent(id: SerpentId) {
    this.serpent.activeSerpent = id;
    this.combat.activeSerpent = id;
  }

  setActiveSerpent(id: SerpentId): boolean {
    if (!this.isSerpentUnlocked(id)) return false;
    this.activeSerpent = id;
    this.previewTitle();
    return true;
  }

  isSerpentUnlocked(id: SerpentId): boolean {
    return id === 'industrial' || this.unlockedSerpents.includes(id);
  }

  unlockSerpentWithCoins(id: SerpentId, walletCoins: number): boolean {
    const profile = SERPENTS[id];
    if (!profile || this.isSerpentUnlocked(id) || !Number.isFinite(walletCoins) || walletCoins < profile.unlockCoins) return false;
    this.unlockedSerpents.push(id);
    this.serpentAdProgress[id] = profile.unlockAdsRequired;
    return true;
  }

  recordSerpentAd(id: SerpentId): { progress: number; required: number; unlocked: boolean } {
    const required = SERPENTS[id].unlockAdsRequired;
    if (id === 'industrial' || this.isSerpentUnlocked(id)) {
      if (!this.unlockedSerpents.includes(id)) this.unlockedSerpents.push(id);
      return { progress: required, required, unlocked: true };
    }
    this.serpentAdProgress[id] = Math.min(required, (this.serpentAdProgress[id] ?? 0) + 1);
    const unlocked = this.serpentAdProgress[id] >= required;
    if (unlocked) {
      if (!this.unlockedSerpents.includes(id)) this.unlockedSerpents.push(id);
      this.setActiveSerpent(id);
    }
    return { progress: this.serpentAdProgress[id], required, unlocked };
  }

  serpentCollapseTimer = 0;
  private collapseNextPopAt = 0;

  constructor() {
    this.serpent = new SerpentSystem(this.events);
    this.combat = new CombatSystem(this.events);
    this.showTitle();

    this.events.on('core:inserted', (p) => {
      this.recordChainSnapshot(true);
      this.checkDockCapacity();
      this.checkLengthMilestones();
      if (this.tutorialStep === 0) {
        this.tutorialStep = 1;
        this.tutorialStepTimer = 0;
      }
      if (p.mergedImmediately) return;
      const fx = p.fromX ?? p.x;
      const fy = p.fromY ?? p.y;
      const seg = this.serpent.segments.find((s) => s.id === p.segmentId);
      const dist = p.segmentId ? (this.serpent.getSegmentSpineDistance(p.segmentId) ?? 60) : 60;
      this.combat.pushRitual(
        'insert',
        p.segmentId ?? 0,
        p.x,
        p.y,
        p.color,
        p.tier,
        [{ x: fx, y: fy, color: p.color, tier: p.tier, radius: 22, angle: seg?.angle ?? this.serpent.headAngle }],
        1,
        undefined,
        seg?.angle ?? this.serpent.headAngle,
        dist,
      );
    });
    this.events.on('core:merged', (p) => {
      this.mergedCount += 1;
      this.runMerges += 1;
      this.runMaxChain = Math.max(this.runMaxChain, p.chainDepth ?? 1);
      if (this.tutorialStep <= 1) {
        // Mixing requires equal stars. Follow the first upgrade without changing the global recipe.
        const next = this.tutorialMixDrop;
        if (!this.tutorialCompleted && next && this.airdrops.includes(next) && p.tier === 2
          && (p.color === 'red' || p.color === 'blue' || p.color === 'yellow') && p.color !== next.color) {
          next.tier = 2;
          next.golden = true;
          this.tutorialStep = 1;
        } else this.tutorialStep = 2;
        this.tutorialMixDrop = undefined;
        this.tutorialStepTimer = 0;
      }
      this.comboCount += 1;
      this.comboTimer = 3.2;
      const seg = this.serpent.segments.find((s) => s.id === p.segmentId);
      const centerDist = (p.segmentId ? this.serpent.getSegmentSpineDistance(p.segmentId) : undefined)
        ?? p.participants?.[Math.floor((p.participants?.length ?? 1) / 2)]?.spineDistance
        ?? 70;
      const spineAngle = seg?.angle ?? p.participants?.[0]?.angle ?? this.serpent.headAngle;
      const parts = p.participants && p.participants.length > 0
        ? p.participants
        : [
            { x: p.x - 36, y: p.y, color: p.color, tier: 1 as const, radius: 21, spineDistance: Math.max(20, centerDist - 39), angle: spineAngle },
            { x: p.x, y: p.y, color: p.color, tier: 1 as const, radius: 21, spineDistance: centerDist, angle: spineAngle },
            { x: p.x + 36, y: p.y, color: p.color, tier: 1 as const, radius: 21, spineDistance: centerDist + 39, angle: spineAngle },
          ];
      this.combat.pushRitual('upgrade', p.segmentId ?? 0, p.x, p.y, p.color, p.tier, parts, p.chainDepth, undefined, spineAngle, centerDist);
    });
    this.events.on('core:mixed', (p) => {
      if (p.color === 'purple' && this.phase === 'playing') this.armory.purpleEverCrafted = true;
      this.runMerges += 1;
      this.runMaxChain = Math.max(this.runMaxChain, p.chainDepth ?? 1);
      if (this.tutorialStep <= 1) {
        this.tutorialStep = 2;
        this.tutorialStepTimer = 0;
      }
      const spec = getWeaponSpec(p.color, p.tier);
      const seg = this.serpent.segments.find((s) => s.id === p.segmentId);
      const centerDist = (p.segmentId ? this.serpent.getSegmentSpineDistance(p.segmentId) : undefined)
        ?? p.participants?.[0]?.spineDistance
        ?? 70;
      const spineAngle = seg?.angle ?? p.participants?.[0]?.angle ?? this.serpent.headAngle;
      const label = `${spec.recipeText} → ${spec.shortLabel}`;
      const parts = p.participants && p.participants.length > 0
        ? p.participants
        : [
            { x: p.x - 24, y: p.y, color: p.sources?.[0] ?? 'red', tier: p.tier, radius: 21, spineDistance: Math.max(20, centerDist - 20), angle: spineAngle },
            { x: p.x + 24, y: p.y, color: p.sources?.[1] ?? 'yellow', tier: p.tier, radius: 21, spineDistance: centerDist + 20, angle: spineAngle },
          ];
      this.combat.pushRitual('mix', p.segmentId ?? 0, p.x, p.y, p.color, p.tier, parts, p.chainDepth ?? 1, label, spineAngle, centerDist);
    });
    this.events.on('poi:destroyed', ({ id, poi, district }) => {
      const source = poi === 'core_vault' ? 'vault' : 'spire';
      const { cores, overdrive } = poiRewards(poi, district, this.lootRng, this.makeShieldReserver());
      this.rewardDrops.commit({ id: source + ':' + district + ':' + id, source, cores, committed: false });
      if (overdrive) this.serpent.activateOverdrive();
    });
    this.events.on('building:destroyed', (p) => {
      if (p.kind === 'core_vault' || p.kind === 'prism_spire') this.healOnObjective();
      this.totalBuildingsDestroyed += 1;
      this.showEnergy(p.bounty, p.x, p.y);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
      this.addTrauma(0.32, p.x - this.serpent.headX, p.y - this.serpent.headY);
      if (p.kind === 'reactor' && this.combat.layout.id === 'alien') {
        this.combat.pushVfx('shockwave', p.x, p.y, 190, '#46ffb4', 0.6);
        this.events.emit('biome:pulse', { theme: 'alien', kind: 'bio_pulse', x: p.x, y: p.y });
      }
    });
    this.events.on('raid:air_wing', (p) => {
      if (p.source === 'district' && !this.bossEntrance && this.bannerTimer <= 0) {
        const theme = this.combat.layout.id;
        this.bannerText = theme === 'alien'
          ? `翼虫蜂群编队 ×${p.count} 掠袭！`
          : theme === 'cyber'
            ? `闪频战机编队 ×${p.count} 压境！`
            : `空中战机编队 ×${p.count} 掠袭！`;
        this.bannerTimer = 2.0;
      }
    });
    this.events.on('enemy:killed', (p) => {
      this.showEnergy(p.bounty, p.x, p.y);
      if (p.kind === 'boss') {
        this.healOnObjective();
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.22);
        this.addTrauma(0.85, p.x - this.serpent.headX, p.y - this.serpent.headY);
      } else if (p.kind === 'heavy_mech' || p.kind === 'prism_tank') {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.085);
        this.addTrauma(0.45, p.x - this.serpent.headX, p.y - this.serpent.headY);
      }
    });
    this.events.on('elite:spawned', ({ name }) => {
      this.bannerText = `⚠ 精英增援 · ${name}`;
      this.bannerTimer = 2.6;
    });
    this.events.on('boss:spawned', ({ name, archetype, tier, fleetCount, fleetLabel }) => {
      const arch = archetype ?? 'dreadnought';
      const rig = bossRig(arch);
      const prof = BOSS_ENTRANCE_PROFILES[rig];
      const tierSpec = getBossTierSpec(tier ?? 1, true);
      const multi = (fleetCount ?? 1) > 1;
      const baseTitle = multi ? (fleetLabel || `${name} ×${fleetCount}`) : name;
      const displayName = tierSpec.tier > 1 ? `${baseTitle} · ${tierSpec.label}` : baseTitle;
      this.bannerText = '';
      this.bannerTimer = 0;
      this.bossEntrance = {
        archetype: arch,
        name: displayName,
        callsign: multi ? `JOINT ARMADA ×${fleetCount} // ${tierSpec.label}` : `${prof.callsign} // ${tierSpec.label}`,
        manifest: multi ? '多旗舰联合编队逼近 · 逐个击破部位与主力' : prof.manifest,
        quote: prof.quote,
        elapsed: 0,
        duration: prof.duration,
      };
      this.addTrauma(multi ? 0.88 : rig === 'dreadnought' ? 0.52 : 0.78);
    });
    this.events.on('boss:enraged', () => {
      this.bannerText = '⚠ BOSS 过载 · 注意攻击预警';
      this.bannerTimer = 2.8;
    });
    this.events.on('district:cleared', ({ district }) => {
      this.bannerText = `第 ${district} 战区已突破`;
      this.bannerTimer = 2.8;
    });
    this.events.on('boss:dying', (p) => {
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.14);
      this.addTrauma(0.92, p.x - this.serpent.headX, p.y - this.serpent.headY);
      if ((p.remainingBosses ?? 0) > 0) {
        this.bannerText = `✓ 击沉旗舰 · 剩余 ${p.remainingBosses}/${p.totalBosses ?? (p.remainingBosses! + 1)} 台！`;
        this.bannerTimer = 2.0;
      } else {
        this.bannerText = '旗舰解体 · 正在收集战利品';
        this.bannerTimer = 2.1;
      }
    });
    this.events.on('loot:collected', (p) => {
      if (p.kind === 'coin') {
        this.economy.addBonusLootCoins(p.value);
        this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
      } else {
        this.serpent.healLowest(p.value, 2);
      }
    });
    this.events.on('segment:destroyed', (p) => {
      this.director.recordCombatSegmentLoss();
      this.combat.spawnSegmentDismantle(p.x, p.y, p.color ?? 'red', p.tier ?? 1, this.serpent.headAngle);
      this.addTrauma(0.28, p.x - this.serpent.headX, p.y - this.serpent.headY);
    });
    this.events.on('segment:severed', (p) => {
      this.segmentLossFlashTimer = 0.42;
      this.recentLossEvents.push({ t: this.elapsedSec, count: p.lostCount });
      this.recentLossEvents = this.recentLossEvents.filter((e) => this.elapsedSec - e.t <= 3.5);
      const windowLost = this.recentLossEvents.reduce((sum, e) => sum + e.count, 0);
      if (this.elapsedSec - this.lastSeverCalloutSec > 0.08) {
        this.pendingSeverLoss = p.lostCount;
        this.lastSeverCalloutSec = this.elapsedSec;
        const label = p.lostCount >= 2 ? `重创 −${p.lostCount}` : '断节 −1';
        this.combat.pushVfx('floating_text', p.x, p.y - 34, p.lostCount >= 2 ? 22 : 18, '#ff5c5c', 0.85, label);
      } else {
        this.pendingSeverLoss += p.lostCount;
      }
      if (!p.fromOrbital && windowLost >= 3) {
        this.pushCrisisBanner(`⚠ 警报 · 蛇身遭受严重损毁（−${windowLost} 节）！`, 'critical', 2.25);
      }
      if (!p.fromOrbital) {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.025);
      }
    });
    this.events.on('segment:reconnected', (p) => {
      this.addTrauma(0.10, p.x - this.serpent.headX, p.y - this.serpent.headY);
    });
    this.events.on('core:mix_unlocked', () => {
      this.bannerText = '混色炼金解锁：红+黄=橙 · 黄+蓝=绿 · 蓝+红=紫';
      this.bannerTimer = 3.2;
    });
    this.events.on('orbital:lock', () => {
      this.addTrauma(0.22);
    });
    this.events.on('orbital:acquire', () => {
      this.addTrauma(0.26);
    });
    this.events.on('orbital:implosion', () => {
      this.addTrauma(0.38);
    });
  }

  pushCrisisBanner(text: string, tone: 'critical' | 'warning' | 'block', duration = 2.25): void {
    // Clear any superseded low-priority combat banner so it never vanishes and pops back in afterward
    this.bannerText = '';
    this.bannerTimer = 0;
    if (this.crisisBanner && this.crisisBanner.timer > 0) {
      // Update in-place while preserving visible age so rapid consecutive losses NEVER reset enterP/alpha to 0!
      this.crisisBanner = {
        text,
        tone,
        timer: Math.max(this.crisisBanner.timer, duration),
        maxTimer: duration,
        age: Math.max(this.crisisBanner.age, 0.14),
      };
      return;
    }
    this.crisisBanner = { text, tone, timer: duration, maxTimer: duration, age: 0 };
  }

  private healOnObjective(): void {
    const ratio = SERPENTS[this.activeSerpent].poiOrBossHealRatio;
    if (ratio && this.serpent.headCoreHp > 0) this.serpent.healAll(0, ratio);
  }

  private checkLengthMilestones(): void {
    if (this.phase !== 'playing') return;
    while (this.nextMilestone <= MAX_SEGMENTS && this.serpent.segments.length >= this.nextMilestone) {
      const length = this.nextMilestone;
      this.nextMilestone += 50;
      this.bannerText = `泰坦崛起 · 蛇身突破 ${length} 节！`;
      this.bannerTimer = 2.4;
      this.events.emit('serpent:milestone', { length });
    }
  }

  private showEnergy(amount: number, x: number, y: number): void {
    if (amount <= 0) return;
    this.combat.pushVfx('floating_text', x, y - 28, 25, '#fff5ad', 1.1, '+' + amount.toLocaleString('en-US'));
  }

  showTitle(): void {
    this.cameraZoom = 1;
    this.phase = 'title';
    this.elapsedSec = 0;
    this.segmentLossFlashTimer = 0;
    this.crisisBanner = null;
    this.recentLossEvents = [];
    this.lastHeadCriticalSec = -99;
    this.drag = null;
    this.rewardDrops.reset();
    this.screenShake = this.cameraTrauma = this.kickX = this.kickY = 0;
    this.timeScale = 1;
    this.preview = null;
    if (this.trialReturnTheme) this.themeId = this.trialReturnTheme;
    this.trialReturnTheme = this.trialThemeId = null;
    this.combat.reset(1, {}, 1337, this.themeId);
    this.refreshTitleFormation();
  }

  updateTitle(dt: number): void {
    this.elapsedSec += dt;
    if (this.segmentLossFlashTimer > 0) this.segmentLossFlashTimer = Math.max(0, this.segmentLossFlashTimer - dt);
    if (this.crisisBanner) {
      this.crisisBanner.age += dt;
      this.crisisBanner.timer -= dt;
      if (this.crisisBanner.timer <= 0) this.crisisBanner = null;
    }
    this.combat.updateCarriers(dt);
    this.serpent.poseShowcase(this.elapsedSec);
    this.cameraX = WORLD_WIDTH / 2;
    this.cameraY = WORLD_HEIGHT / 2 + this.viewHeight * (this.viewHeight > this.viewWidth ? 0.1 : 0.102);
    this.clampCamera();
  }

  startRun(seedOrOptions: number | RunOptions = Date.now(), options: RunOptions = {}): void {
    const seed = typeof seedOrOptions === 'number' ? seedOrOptions : Date.now();
    if (typeof seedOrOptions !== 'number') options = seedOrOptions;
    if (options.difficultyTier !== undefined) {
      if (!this.setDifficultyTier(options.difficultyTier)) this.armory.selectSector(1);
    } else if (options.startDistrict !== undefined) {
      if (!this.armory.selectSector(options.startDistrict)) this.armory.selectSector(1);
    } else if (!this.armory.selectSector(this.armory.selectedStartDistrict)) {
      this.armory.selectSector(1);
    }
    const tier = this.difficultyTier;
    // Unified D1 start across all 4 global difficulty tiers (honors explicit test/sandbox startDistrict overrides when unlocked)
    this.district = options.startDistrict !== undefined ? this.armory.selectedStartDistrict : 1;
    const startDiff = getDifficultyConfig(this.district, tier);
    this.runSeed = (Math.floor(seed) >>> 0) || 1337;
    this.rng = new SeededRng((this.runSeed ^ 0x517cc1b7) >>> 0);
    this.director.reset();
    this.lootRng = new SeededRng((this.runSeed ^ 0xd1b54a35) >>> 0);
    this.economy.reset(this.district, startDiff.coinMult, options.vanguardAdBoost);
    this.vanguardOverdriveTimer = this.vanguardActive ? 60 : 0;
    this.headDamageHistory = [];
    this.emergencyRepairUsed = false;
    this.highHpBurstAt = -Infinity;
    this.ospCooldown = this.ospGrace = 0;
    this.nextMilestone = 50;
    this.serpentCollapseTimer = 0;
    this.collapseNextPopAt = 0;
    this.phase = 'playing';
    this.preview = null;
    if (this.trialThemeId) this.trialReturnTheme = this.themeId;
    this.themeId = this.trialThemeId ?? this.themeId;
    this.trialThemeId = null;
    this.destruction = 0;
    this.destructionTarget = 100;
    this.score = 0;
    this.runCoins = 0;
    this.lastRunCoins = 0;
    this.timeScale = 1;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.colorMixUnlocked = true;
    this.mergedCount = 0;
    this.totalBuildingsDestroyed = 0;
    this.runBossesDefeated = 0;
    this.runMerges = 0;
    this.runMaxChain = 0;
    this.sinceLastDrop = MIN_DROP_COOLDOWN;
    this.recentDropColors = [];
    this.ambientShieldPity = 0;
    this.runEndReason = 'defeat';
    this.tacticalAirdropSectors.clear();
    this.reviveUsed = false;
    this.lastRunTopUpCoins = 0;
    this.doubleCoinsClaimed = false;
    this.tutorialStep = this.tutorialCompleted || (import.meta.env.DEV && this.devRules) ? 3 : 0;
    this.tutorialStepTimer = 0;
    this.bannerText = '';
    this.bannerTimer = 0;
    this.bossEntrance = null;
    this.hitstopTimer = 0;
    this.screenShake = 0;
    this.cameraTrauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.elapsedSec = 0;
    this.segmentLossFlashTimer = 0;
    this.crisisBanner = null;
    this.recentLossEvents = [];
    this.lastHeadCriticalSec = -99;
    this.ambientShieldPity = 0;
    this.dockIds.length = 0;
    this.dropTimer = this.dropInterval();
    this.steeringInput = { steerTarget: null, steerDir: null };
    this.resetTouchJoystick();
    this.stepper.reset();

    const meta = getMetaStats(this.upgrades);
    this.serpent.setArmorMultiplier(meta.armorMult);
    this.serpent.setForgeTechEnabled(this.tech.forge);
    this.serpent.setHealSuppressRatio(startDiff.healSuppressRatio);
    this.serpent.reset(normalizeArmory(this.armory.state).slots);
    this.serpent.headCoreHp = this.serpent.headCoreMaxHp;
    this.serpent.colorMixUnlocked = true;
    this.resetReviveSnapshots();
    this.combat.difficultyTier = tier;
    this.refreshWeaponDamage(meta.weaponDamageMult);
    this.combat.setHunterTechEnabled(this.tech.hunter);
    this.cameraZoom = this.targetZoom;
    this.cameraX = this.serpent.headX;
    this.cameraY = this.serpent.headY;
    this.clampCamera();

    this.combat.reset(this.district, this.buildCombatCallbacks(), this.runSeed, this.themeId);
    this.destructionTarget = this.combat.destructionTarget;

    this.tray = [
      { index: 0, color: 'red', cooldown: 0, maxCooldown: this.getTrayCooldown() },
      { index: 1, color: 'yellow', cooldown: 0, maxCooldown: this.getTrayCooldown() },
      { index: 2, color: 'blue', cooldown: 0, maxCooldown: this.getTrayCooldown() },
    ];
    this.rewardDrops.reset();
    this.drag = null;

    const { headX, headY } = this.serpent;
    this.tutorialMixDrop = undefined;
    if (this.tutorialStep === 0) {
      const { triples, mixes } = this.serpent.findLegalTripleColors(1);
      const first = triples[0] ?? 'red';
      const second = first === 'blue' ? 'yellow' : mixes.includes('blue') ? 'blue' : mixes[0] ?? 'blue';
      const drop = this.spawnBattlefieldAirdrop(headX + 138, headY + 48, first);
      drop.escortRadius = 155;
      drop.escortAngle = Math.PI / 2;
      this.tutorialMixDrop = this.spawnBattlefieldAirdrop(headX - 160, headY - 135, second);
      this.tutorialMixDrop.escortRadius = 225;
    } else {
      this.spawnBattlefieldAirdrop(headX + 168, headY - 120, 'red');
      this.spawnBattlefieldAirdrop(headX - 160, headY - 135, 'yellow');
    }
    if (this.vanguardActive) {
      this.rewardDrops.commit({ id: 'vanguard', source: 'vanguard', committed: false,
        cores: [
          { color: 'red', tier: 2 },
          { color: 'yellow', tier: 2 },
          { color: 'blue', tier: 2 },
          { color: 'green', tier: 2 },
          { color: 'shield', tier: 2 },
        ] });
    }
    if (this.tech.starter) {
      this.rewardDrops.commit({ id: 'starter', source: 'starter', cores: [{ color: 'blue', tier: 1 }], committed: false });
    }
    this.sinceLastDrop = 0;
    this.events.emit('run:started', { seed: this.runSeed });
  }

  private refreshWeaponDamage(base = getMetaStats(this.upgrades).weaponDamageMult): void {
    this.combat.setWeaponDamageMultiplier(base * (this.vanguardOverdriveTimer > 0 ? 1.15 : 1));
  }

  private buildCombatCallbacks() {
    return {
      awardScore: (amount: number) => this.awardPoints(amount),
      onBossDefeated: () => this.handleBossDefeated(),
      onHeadDamage: (amount: number, sb?: number, sp?: number, suppressesHeal?: boolean) => this.damageHead(amount, sb, sp, suppressesHeal),
      onOrbitalOutcome: (outcome: ReturnType<SerpentSystem['applyOrbitalStrike']>, strike?: import('./types').OrbitalStrike) => {
        const distToHead = strike ? Math.hypot(this.serpent.headX - strike.x, this.serpent.headY - strike.y) : 0;
        const isSubsequent = (strike?.salvoIndex ?? 0) > 0;
        const isHeadEvent = outcome.headKilled || outcome.headBlocked || outcome.halfSurvived > 0;
        if (isHeadEvent) {
          this.addTrauma(0.80);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.075);
        } else if (isSubsequent) {
          this.addTrauma(distToHead < 420 ? 0.36 : 0.22);
          this.hitstopTimer = Math.max(this.hitstopTimer, distToHead < 420 ? 0.022 : 0.01);
        } else if (distToHead <= 420 || outcome.coreDestroyed > 0) {
          this.addTrauma(0.48);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
        } else {
          this.addTrauma(0.22);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.012);
        }
        if (outcome.grantHeadOspGrace) {
          this.ospGrace = Math.max(this.ospGrace, 0.35);
        }
        const totalOrbitalLost = outcome.coreDestroyed + outcome.outerDestroyed;
        if (outcome.headKilled && !(import.meta.env.DEV && this.devRules?.playerInvincible)) {
          this.pushCrisisBanner('☠ 天基直击 · 蛇头核心已被击穿！', 'critical', 2.4);
          this.beginSerpentCollapse();
        } else if (totalOrbitalLost > 0) {
          this.pushCrisisBanner(`☠ 天基重创 · 蛇身损毁 ×${totalOrbitalLost} 节！`, 'critical', 2.35);
        } else if (outcome.halfSurvived > 0) {
          this.pushCrisisBanner('⚠ 天基直击 · 护甲承压减半！', 'warning', 2.2);
        } else if (outcome.headBlocked) {
          this.pushCrisisBanner('◆ 护盾过载 · 完美格挡天基直击！', 'block', 2.1);
        }
      },
      onRitualBurst: (ritual: import('./types').CoreRitualFx) => this.handleRitualBurst(ritual),
      onBuildingDestroyed: () => {
        this.economy.recordBuildingDestroyed();
        this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
      },
      onEnemyKilled: (enemy: import('./types').Enemy) => {
        this.economy.recordEnemyKilled(enemy.kind === 'boss', Boolean(enemy.elite), enemy.escortBossId !== undefined);
        this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
      },
      onFirstEscortWaveCleared: () => {
        this.economy.recordFirstEscortWaveCleared();
        this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
      },
      onEliteGoldenDrop: () => {
        this.rewardDrops.commit({ id: 'elite:' + this.district, source: 'elite', cores: [primaryCore(this.lootRng, 2)], committed: false });
        if (!this.bossEntrance) {
          this.bannerText = `精英击破 · 掉落金色 ★2 核心`;
          this.bannerTimer = 2.0;
        }
      },
      isAutoSpawnDisabled: () => Boolean(import.meta.env.DEV && this.devRules?.autoSpawn === false),
    };
  }

  toggleControlMode(): ControlMode {
    this.controlMode = this.controlMode === 'auto_cruise' ? 'manual' : 'auto_cruise';
    this.events.emit('control:changed', { mode: this.controlMode });
    return this.controlMode;
  }

  setControlMode(mode: ControlMode): void {
    if (this.controlMode === mode) return;
    this.controlMode = mode;
    this.events.emit('control:changed', { mode });
  }

  handleWorldTap(worldX: number, worldY: number): boolean {
    if (this.phase !== 'playing' || this.serpentCollapseTimer > 0) return false;
    // 1. Check clickable Boss weapon parts first so players can dismantle specific threats!
    for (const e of this.combat.enemies) {
      if (e.kind === 'boss' && e.bossParts) {
        for (const p of e.bossParts) {
          if (p.destroyed) continue;
          const wp = getBossPartWorldPosition(e, p);
          if (Math.hypot(wp.x - worldX, wp.y - worldY) <= (p.radius + 22) / this.cameraZoom) {
            this.combat.focusTargetId = e.id;
            this.combat.focusPartKey = p.key;
            this.combat.focusTimer = 3.5;
            if (this.tutorialStep === 2) this.completeTutorial();
            this.combat.pushVfx('shockwave', wp.x, wp.y, p.radius + 14, '#ffd84c', 0.36);
            this.combat.pushVfx('floating_text', wp.x, wp.y - 24, 15, '#fde047', 0.85, `集火 ${p.label}!`);
            return true;
          }
        }
      }
    }
    // 2. Fallback: tap enemy or Boss center (auto-selects highest-priority Boss weapon part!)
    for (const e of this.combat.enemies) {
      if (Math.hypot(e.x - worldX, e.y - worldY) <= (e.radius + 26) / this.cameraZoom) {
        this.combat.focusTargetId = e.id;
        this.combat.focusPartKey = e.kind === 'boss' ? (pickPriorityBossPart(e)?.key ?? null) : null;
        this.combat.focusTimer = 3.5;
        if (this.tutorialStep === 2) this.completeTutorial();
        this.combat.pushVfx('shockwave', e.x, e.y, e.radius + 16, '#ffd84c', 0.36);
        return true;
      }
    }
    return false;
  }

  update(frameDtSec: number): number {
    if (this.drag?.source === 'airdrop') this.tapDuration += frameDtSec;
    return this.stepper.advance(frameDtSec, (dt) => this.tick(dt));
  }

  addTrauma(amount: number, dirX = 0, dirY = 0): void {
    this.cameraTrauma = Math.min(1, Math.max(0, this.cameraTrauma + amount));
    this.screenShake = Math.round(this.cameraTrauma * this.cameraTrauma * 20);
    const len = Math.hypot(dirX, dirY);
    if (len > 0) {
      this.kickX = (-dirX / len) * this.screenShake;
      this.kickY = (-dirY / len) * this.screenShake;
    }
  }

  awardPoints(amount: number): void {
    const delta = Math.max(0, Math.floor(amount));
    if (delta <= 0) return;
    this.score += delta;
    this.events.emit('score:changed', { score: this.score, delta });
  }

  beginDragFromTray(index: number, screenX = 0, screenY = 0): boolean {
    const slot = this.tray[index];
    if (this.serpentCollapseTimer > 0 || this.drag || !slot || !slot.color || slot.cooldown > 0 || this.phase !== 'playing') return false;
    const w = this.screenToWorld(screenX, screenY);
    this.dragStartWorldX = w.x; this.dragStartWorldY = w.y;
    this.timeScale = DRAG_SCALE;
    this.dockIds.length = 0;
    this.drag = { active: true, source: 'tray', sourceIndexOrId: index, color: slot.color, tier: 1, screenX, screenY, worldX: w.x, worldY: w.y, snapIndex: null, preview: null };
    return true;
  }

  beginDragFromAirdrop(id: number, screenX = 0, screenY = 0): boolean {
    const drop = this.airdrops.find((c) => c.id === id);
    if (this.serpentCollapseTimer > 0 || this.drag || !drop || this.phase !== 'playing') return false;
    this.tapStartX = screenX;
    this.tapStartY = screenY;
    this.tapDuration = this.tapDistance = 0;
    this.dragStartWorldX = drop.x; this.dragStartWorldY = drop.y;
    this.timeScale = DRAG_SCALE;
    this.dockIds.length = 0;
    this.drag = { active: true, source: 'airdrop', sourceIndexOrId: id, color: drop.color, tier: drop.tier, screenX, screenY, worldX: drop.x, worldY: drop.y, snapIndex: null, preview: null };
    this.events.emit('core:picked_up', { color: drop.color, tier: drop.tier, source: 'airdrop' });
    return true;
  }

  beginDragFromSegment(segmentId: number, screenX: number, screenY: number): boolean {
    if (this.serpentCollapseTimer > 0 || this.drag || this.phase !== 'playing') return false;
    const originalIndex = this.serpent.segments.findIndex((s) => s.id === segmentId);
    const seg = this.serpent.detachSegment(originalIndex);
    if (!seg) return false;
    const w = this.screenToWorld(screenX, screenY);
    this.dragStartWorldX = seg.x; this.dragStartWorldY = seg.y;
    this.timeScale = DRAG_SCALE;
    this.dockIds.length = 0;
    this.drag = {
      active: true, source: 'segment', sourceIndexOrId: segmentId, color: seg.color, tier: seg.tier,
      originalSegmentId: segmentId, originalIndex, originalHp: seg.hp, originalMaxHp: seg.maxHp,
      screenX, screenY, worldX: w.x, worldY: w.y, snapIndex: null, preview: null,
    };
    this.events.emit('core:picked_up', { color: seg.color, tier: seg.tier, source: 'segment' });
    return true;
  }

  /** Computes responsive magnetic lock & far-range guide radii tuned for both portrait phones & landscape desktops. */
  getDragRadii(source: DragState['source']): { snapRadius: number; guideRadius: number } {
    const shortSide = Math.min(this.viewWidth, this.viewHeight);
    const portrait = this.viewHeight > this.viewWidth;
    if (source === 'segment') {
      // Crisp reorder snap along spine while preserving clean grenade fling zone (>= ~110px)
      const snapRadius = Math.round(Math.max(96, Math.min(108, shortSide * 0.115)));
      return { snapRadius: snapRadius / this.cameraZoom, guideRadius: snapRadius / this.cameraZoom };
    }
    // Generous ergonomic supply snap so fingers/thumbs never have to cover the snake body!
    const forgeBoost = this.tech.forge ? 1.08 : 1;
    const snapRadius = Math.round(Math.max(210, Math.min(280, shortSide * (portrait ? 0.35 : 0.24))) * forgeBoost);
    const guideRadius = Math.round(Math.max(460, shortSide * (portrait ? 0.78 : 0.68)));
    return { snapRadius: snapRadius / this.cameraZoom, guideRadius: guideRadius / this.cameraZoom };
  }

  updateDrag(screenX: number, screenY: number, worldX?: number, worldY?: number): DragState | null {
    if (!this.drag) return null;
    const w = worldX === undefined || worldY === undefined ? this.screenToWorld(screenX, screenY) : { x: worldX, y: worldY };
    if (this.drag.source === 'airdrop') {
      this.tapDistance = Math.max(this.tapDistance, Math.hypot(
        (screenX - this.tapStartX) * this.screenScaleX, (screenY - this.tapStartY) * this.screenScaleY,
      ));
    }
    this.drag.screenX = screenX; this.drag.screenY = screenY;
    this.drag.worldX = w.x; this.drag.worldY = w.y;
    const excl = this.drag.source === 'segment' ? this.drag.originalSegmentId : undefined;
    const { snapRadius, guideRadius } = this.getDragRadii(this.drag.source);
    const prevGap = this.drag.snapIndex;
    this.drag.preview = this.serpent.previewInsertion(w.x, w.y, this.drag.color, this.drag.tier, excl, snapRadius, prevGap);
    this.drag.snapIndex = this.drag.preview?.insertIndex ?? null;
    if (this.drag.snapIndex !== null && this.drag.snapIndex !== prevGap && this.drag.preview) {
      this.events.emit('core:slot_hovered', { index: this.drag.snapIndex, kind: this.drag.preview.kind });
    }
    this.serpent.setPartingTarget(this.drag.snapIndex, this.drag.tier);
    this.drag.guide = !this.drag.preview && this.drag.source !== 'segment'
      ? this.serpent.findRecommendedGuide(w.x, w.y, this.drag.color, this.drag.tier, guideRadius)
      : null;
    this.timeScale = DRAG_SCALE;
    return this.drag;
  }

  cancelDrag(): void {
    if (this.drag?.source === 'segment') this.serpent.restoreDetachedSegment();
    this.drag = null;
    this.serpent.setPartingTarget(null);
    this.timeScale = 1;
  }

  endDrag(): boolean {
    if (!this.drag || !this.drag.active) return false;
    const pending = this.drag;
    this.drag = null;
    this.serpent.setPartingTarget(null);
    this.timeScale = 1;
    const dragDist = Math.hypot(pending.worldX - this.dragStartWorldX, pending.worldY - this.dragStartWorldY);

    if (pending.source === 'segment') {
      if (this.phase !== 'playing') { this.serpent.restoreDetachedSegment(); return false; }
      if (pending.snapIndex !== null) return this.serpent.moveSegment(pending.originalIndex, pending.snapIndex, pending.worldX, pending.worldY).index >= 0;
      const rad = [0, 112, 144, 180][pending.tier];
      const hasTarget = this.combat.enemies.some((e) => Math.hypot(e.x - pending.worldX, e.y - pending.worldY) <= rad + e.radius)
        || this.combat.buildings.some((b) => !b.destroyed && Math.hypot(b.x - pending.worldX, b.y - pending.worldY) <= rad + Math.max(b.w, b.h) * 0.45);
      const isDamaged = pending.originalHp / Math.max(1, pending.originalMaxHp) < 0.5;
      if (dragDist >= 85 && (hasTarget || isDamaged) && this.serpent.segments.length >= 1) {
        this.combat.launchCoreGrenade(pending.color, pending.tier, this.dragStartWorldX, this.dragStartWorldY, pending.worldX, pending.worldY);
        this.serpent.clearDetachedSegment();
        this.events.emit('segment:ejected', { id: pending.originalSegmentId, color: pending.color, tier: pending.tier, x: pending.worldX, y: pending.worldY });
        return true;
      }
      this.serpent.restoreDetachedSegment();
      return false;
    }

    if (this.phase !== 'playing') return false;
    if (pending.source === 'airdrop' && this.tapDuration <= 0.25 + 1e-9 && this.tapDistance <= 12) {
      return this.tapAirdrop(pending.sourceIndexOrId);
    }
    if (pending.snapIndex === null) return false;
    const res = this.serpent.insertCore(pending.snapIndex, pending.color, pending.tier, pending.worldX, pending.worldY);
    if (res.index < 0 && res.merged === 0 && res.mixed === 0) return false;
    if (pending.source === 'tray') {
      const slot = this.tray[pending.sourceIndexOrId];
      if (slot) { slot.color = null; slot.cooldown = slot.maxCooldown; slot.maxCooldown = this.getTrayCooldown(); }
    } else {
      this.rewardDrops.catchDrop(pending.sourceIndexOrId);
    }
    if (res.merged > 0) this.checkMixUnlock();
    return true;
  }

  setViewport(width: number, height: number, screenWidth = width, screenHeight = height): void {
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
    this.screenScaleX = screenWidth / this.viewWidth;
    this.screenScaleY = screenHeight / this.viewHeight;
    this.updateCamera(0);
  }

  setSteeringInput(input: SteeringInput): void {
    this.steeringInput = {
      steerTarget: input.steerTarget ? { ...input.steerTarget } : null,
      steerDir: input.steerDir ? { ...input.steerDir } : null,
      boost: input.boost === true,
      autoTarget: null,
    };
    if (input.boost && this.serpentCollapseTimer <= 0) this.serpent.activateBoost();
  }

  /**
   * On portrait mobile during Manual mode or Orbital Strikes, the lower-left ergonomic thumb zone prioritizes
   * steering over segment detaching so players dodging orbital beams never rip off their own segments!
   */
  shouldPrioritizeJoystickAt(screenX: number, screenY: number): boolean {
    if (this.viewHeight <= this.viewWidth) return false;
    if (this.controlMode !== 'manual' && this.combat.orbitalStrikes.length === 0) return false;
    return screenX < this.viewWidth * 0.40 && screenY > this.viewHeight * 0.64 && screenY < this.viewHeight - 104;
  }

  beginTouchJoystick(screenX: number, screenY: number): void {
    const radius = this.viewHeight > this.viewWidth ? 60 : 52;
    this.touchJoystick = {
      active: true,
      engaged: false,
      everEngaged: false,
      originX: screenX,
      originY: screenY,
      knobX: screenX,
      knobY: screenY,
      radius,
      dirX: 0,
      dirY: 0,
      magnitude: 0,
    };
  }

  updateTouchJoystick(screenX: number, screenY: number): void {
    const joy = this.touchJoystick;
    if (!joy.active) return;
    const dx = screenX - joy.originX;
    const dy = screenY - joy.originY;
    const dist = Math.hypot(dx, dy);
    const deadzone = 10;
    if (dist < deadzone) {
      joy.knobX = screenX;
      joy.knobY = screenY;
      if (joy.engaged || joy.magnitude > 0) {
        joy.engaged = false;
        joy.dirX = 0;
        joy.dirY = 0;
        joy.magnitude = 0;
        this.setSteeringInput({ steerTarget: null, steerDir: null });
      }
      return;
    }
    joy.engaged = true;
    joy.everEngaged = true;
    // Floating-Spawn, Anchored-While-Held (Honor of Kings / Brawl Stars / Genshin mainstream standard):
    // Base stays firmly anchored at the touchdown point so thumb has a solid directional pivot;
    // only the inner thumb cap glides and clamps cleanly along the outer rim.
    const clamped = Math.min(dist, joy.radius);
    joy.dirX = dx / dist;
    joy.dirY = dy / dist;
    joy.magnitude = clamped / joy.radius;
    joy.knobX = joy.originX + joy.dirX * clamped;
    joy.knobY = joy.originY + joy.dirY * clamped;
    this.setSteeringInput({ steerTarget: null, steerDir: { x: joy.dirX, y: joy.dirY } });
  }

  endTouchJoystick(cancelled = false): void {
    if (cancelled) {
      this.manualOverrideTimer = 0;
    } else if (this.touchJoystick.everEngaged && this.controlMode === 'auto_cruise') {
      // Brief 0.55s glide grace after normal joystick release in Auto mode so snake doesn't snap back into red zones!
      this.manualOverrideTimer = 0.55;
    }
    this.touchJoystick.active = false;
    this.touchJoystick.engaged = false;
    this.touchJoystick.everEngaged = false;
    this.touchJoystick.dirX = 0;
    this.touchJoystick.dirY = 0;
    this.touchJoystick.magnitude = 0;
    this.setSteeringInput({ steerTarget: null, steerDir: null });
  }

  private resetTouchJoystick(): void {
    this.touchJoystick.active = false;
    this.touchJoystick.engaged = false;
    this.touchJoystick.everEngaged = false;
    this.touchJoystick.dirX = 0;
    this.touchJoystick.dirY = 0;
    this.touchJoystick.magnitude = 0;
    this.manualOverrideTimer = 0;
  }

  activateBoost(): boolean {
    if (this.serpentCollapseTimer > 0) return false;
    const ok = this.serpent.activateBoost();
    if (ok && this.tutorialStep === 2) this.completeTutorial();
    return ok;
  }

  get visibleWorldRect() {
    const width = this.viewWidth / this.cameraZoom, height = this.viewHeight / this.cameraZoom;
    const left = this.cameraX - width / 2, top = this.cameraY - height / 2;
    return { left, top, right: left + width, bottom: top + height, width, height };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.cameraX + (sx - this.viewWidth / 2) / this.cameraZoom, y: this.cameraY + (sy - this.viewHeight / 2) / this.cameraZoom };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.cameraX) * this.cameraZoom + this.viewWidth / 2, y: (wy - this.cameraY) * this.cameraZoom + this.viewHeight / 2 };
  }

  setActiveTheme(theme: ThemeId): boolean {
    if (!this.unlockedThemes.includes(theme)) return false;
    this.themeId = theme;
    this.preview = this.trialReturnTheme = this.trialThemeId = null;
    this.refreshTitleFormation();
    if (this.phase === 'title') {
      this.combat.reset(1, {}, 1337, theme);
    }
    this.events.emit('theme:changed', { theme, trial: false });
    return true;
  }

  recordThemeAd(theme: ThemeId): number {
    const p = getThemeProfile(theme);
    if (p.free) return 0;
    this.themeAdProgress[theme] = Math.min(p.unlockAdsRequired, this.themeAdProgress[theme] + 1);
    if (this.themeAdProgress[theme] >= p.unlockAdsRequired && !this.unlockedThemes.includes(theme)) this.unlockedThemes.push(theme);
    return this.themeAdProgress[theme];
  }

  startThemeTrial(theme: ThemeId): boolean {
    const p = getThemeProfile(theme);
    if (p.free) return this.setActiveTheme(theme);
    this.trialThemeId = theme;
    if (this.phase === 'title') {
      this.combat.reset(1, {}, 1337, theme);
    }
    this.events.emit('theme:changed', { theme, trial: true });
    return true;
  }

  private static chainPowerScore(seeds: ReadonlyArray<{ color: CoreColor; tier: CoreTier }>): number {
    let score = 0;
    for (const s of seeds) score += s.tier * 10 + (s.color === 'shield' ? 3 : 0);
    return score;
  }

  private captureCurrentChainSeeds(): Array<{ color: CoreColor; tier: CoreTier }> {
    return this.serpent.segments.map((s) => ({ color: s.color, tier: s.tier }));
  }

  private resetReviveSnapshots(): void {
    const seeds = this.captureCurrentChainSeeds();
    this.districtStartChain = seeds;
    this.recentChainHistory = seeds.length > 0
      ? [{ t: this.elapsedSec, score: GameEngine.chainPowerScore(seeds), seeds }]
      : [];
    this.lastChainSnapshotSec = this.elapsedSec;
  }

  private recordChainSnapshot(force = false): void {
    if (this.phase !== 'playing' || this.serpent.headCoreHp <= 0 || this.serpentCollapseTimer > 0) return;
    if (!force && this.elapsedSec - this.lastChainSnapshotSec < 1.5) return;
    this.lastChainSnapshotSec = this.elapsedSec;
    const seeds = this.captureCurrentChainSeeds();
    if (seeds.length > 0) {
      this.recentChainHistory.push({
        t: this.elapsedSec,
        score: GameEngine.chainPowerScore(seeds),
        seeds,
      });
    }
    const cutoff = this.elapsedSec - 25;
    while (this.recentChainHistory.length > 1 && this.recentChainHistory[0].t < cutoff) {
      this.recentChainHistory.shift();
    }
  }

  /** Picks the strongest formation the player genuinely achieved (current / district-start / last-25s peak / armory baseline). */
  private getBestReviveChain(): Array<{ color: CoreColor; tier: CoreTier }> {
    const candidates: Array<Array<{ color: CoreColor; tier: CoreTier }>> = [
      this.captureCurrentChainSeeds(),
      this.districtStartChain,
      normalizeArmory(this.armory.state).slots.map((s) => ({ color: s.color, tier: s.tier })),
    ];
    for (const entry of this.recentChainHistory) {
      candidates.push(entry.seeds);
    }
    let best = candidates[0];
    let bestScore = GameEngine.chainPowerScore(best);
    for (const c of candidates) {
      const sc = GameEngine.chainPowerScore(c);
      if (sc > bestScore || (sc === bestScore && c.length > best.length)) {
        best = c;
        bestScore = sc;
      }
    }
    return best;
  }

  get revivePreviewSegmentCount(): number {
    return this.getBestReviveChain().length;
  }

  get canExtract(): boolean {
    return (this.phase === 'playing' || this.phase === 'paused') && !this.serpentCollapseTimer && this.serpent.headCoreHp > 0;
  }

  get canTacticalAirdrop(): boolean {
    return this.phase === 'paused' && this.canExtract
      && !this.tacticalAirdropSectors.has(Math.floor((this.district - 1) / 3));
  }

  claimTacticalAirdrop(): boolean {
    if (!this.canTacticalAirdrop) return false;
    const sector = Math.floor((this.district - 1) / 3);
    this.tacticalAirdropSectors.add(sector);
    this.phase = 'playing';
    this.rewardDrops.addTactical(rareCore(this.lootRng).color, sector);
    return true;
  }

  extractRun(): boolean {
    if (!this.canExtract) return false;
    // A previous defeat may have already paid a guarantee before an ad revive.
    // Carry forward only the credited battle earnings, without debiting the wallet.
    this.lastRunCoins = this.economy.settlement.creditedCoins;
    this.lastRunTopUpCoins = 0;
    this.runEndReason = 'extracted';
    this.setGameOver();
    return true;
  }

  get lastRunBattleCoins(): number {
    if (this.doubleCoinsClaimed) return this.economy.settlement.creditedCoins;
    return Math.max(0, this.lastRunCoins - this.lastRunTopUpCoins);
  }

  reviveWithAd(): boolean {
    if (this.phase !== 'gameover' || this.runEndReason === 'extracted' || this.reviveUsed) return false;
    this.reviveUsed = true;
    this.phase = 'playing';
    this.serpentCollapseTimer = 0;
    this.collapseNextPopAt = 0;
    const rebuilt = this.serpent.reviveReconstruct(this.getBestReviveChain());
    this.combat.triggerReviveEmpClear(this.serpent);
    this.headDamageHistory.length = 0;
    this.highHpBurstAt = -Infinity;
    this.ospGrace = 0;
    this.hitstopTimer = 0;
    this.crisisBanner = null;
    this.recentLossEvents = [];
    this.addTrauma(0.45);
    this.bannerText = rebuilt > 0
      ? `⚡ 满编复活 · 重构 +${rebuilt} 节 · EMP 清场（3s 无敌）`
      : '⚡ 满血满盾复活 · EMP 清场（3s 无敌）';
    this.bannerTimer = 3.0;
    this.resetReviveSnapshots();
    return true;
  }

  claimDoubleCoinsWithAd(save: GameSaveV2): number {
    if (this.phase !== 'gameover' || this.doubleCoinsClaimed) return 0;
    // Strictly double ONLY genuine battle coins — never double the first-5-runs starter guarantee top-up!
    const bonus = this.lastRunBattleCoins;
    if (bonus <= 0) return 0;
    this.doubleCoinsClaimed = true;
    save.coins += bonus;
    this.lastRunCoins += bonus;
    return bonus;
  }

  completeTutorial(): void {
    this.tutorialStep = 3;
    this.tutorialCompleted = true;
  }

  resetTutorial(): void {
    this.tutorialCompleted = false;
    if (this.phase === 'playing') {
      this.tutorialStep = 0;
      this.tutorialStepTimer = 0;
    }
  }

  /** Safely syncs cloud-merged permanent meta state into engine mid-battle without interrupting active combat! */
  syncMetaFromSave(save: GameSaveV2): void {
    if (!save.serpentDecoupled) Object.assign(save, migrateGameSave(save));
    if (save.activeRun?.runSeed === this.runSeed) {
      for (const sector of save.activeRun.tacticalAirdropSectors ?? []) this.tacticalAirdropSectors.add(sector);
      if (save.activeRun.reviveUsed) this.reviveUsed = true;
      if (save.activeRun.doubleCoinsClaimed) this.doubleCoinsClaimed = true;
    }
    this.loadPermanentProgress(save);
    this.refreshTitleFormation();
    this.refreshWeaponDamage();
    this.tutorialCompleted = this.tutorialCompleted || save.tutorialCompleted === true;
  }

  private loadPermanentProgress(save: GameSaveV2): void {
    this.armory.hydrate(save);
    this.upgrades = { ...save.upgrades };
    this.tech = { ...save.tech };
    this.unlockedThemes = [...save.unlockedThemes];
    this.themeAdProgress = { ...save.themeAdProgress };
    this.unlockedSerpents = [...new Set<SerpentId>(['industrial', ...(save.unlockedSerpents ?? [])])];
    this.serpentAdProgress = {
      industrial: 0,
      cyber: save.serpentAdProgress?.cyber ?? 0,
      alien: save.serpentAdProgress?.alien ?? 0,
    };
  }

  hydrateFromSave(save: GameSaveV2): void {
    if (!save.shieldMigrated || !save.serpentDecoupled) Object.assign(save, migrateGameSave(save));
    this.loadPermanentProgress(save);
    this.cameraZoomPreset = save.settings.cameraZoomPreset ?? 'standard';
    this.autoZoom = save.settings.autoZoom;
    this.quickDockPolicy = save.settings.quickDockPolicy ?? 'expand';
    this.preview = this.trialReturnTheme = null;
    this.themeId = save.activeTheme;
    this.trialThemeId = null;
    this.activeSerpent = save.activeSerpent && this.isSerpentUnlocked(save.activeSerpent) ? save.activeSerpent : 'industrial';
    this.controlMode = save.controlMode === 'manual' ? 'manual' : 'auto_cruise';
    this.tutorialCompleted = save.tutorialCompleted === true;
    if (this.phase === 'title') {
      this.combat.reset(1, {}, 1337, this.themeId);
      this.refreshTitleFormation();
    }
  }

  /** Captures a compact, serializable snapshot of the live battle for zero-loss refresh & resume. */
  captureRunSnapshot(): ActiveRunSnapshot | null {
    if ((this.phase !== 'playing' && this.phase !== 'paused') || this.serpent.headCoreHp <= 0 || this.serpentCollapseTimer > 0) {
      return null;
    }
    if (this.serpent.segments.length === 0) return null;
    return {
      version: 1,
      snapshotVersion: 2,
      reviveGrace: this.serpent.reviveGrace,
      ...this.combat.captureOrbitals(),
      orbitalPose: this.combat.orbitalStrikes.length ? this.serpent.captureOrbitalPose() : undefined,
      savedAt: Date.now(),
      runSeed: this.runSeed,
      district: this.district,
      difficultyTier: this.difficultyTier,
      themeId: this.themeId,
      activeSerpent: this.activeSerpent,
      destruction: this.combat.destruction,
      destructionTarget: this.combat.destructionTarget,
      districtElapsedSec: this.combat.districtElapsedSec,
      score: this.score,
      elapsedSec: this.elapsedSec,
      lastRunCoins: this.lastRunCoins,
      headCoreHp: this.serpent.headCoreHp,
      headRegenPool: this.serpent.headRegenPool, headRegenTimer: this.serpent.headRegenTimer,
      headHealSuppressTimer: this.serpent.headHealSuppressTimer,
      headShieldHp: this.serpent.headShieldHp,
      headShieldTimer: this.serpent.headShieldTimer,
      segments: this.serpent.segments.map((s) => ({
        color: s.color,
        tier: s.tier,
        hp: s.hp,
        maxHp: s.maxHp,
        shieldHp: s.shieldHp,
        shieldTimer: s.shieldTimer,
        shieldSource: s.shieldSource,
        domeHp: s.dome?.hp,
        domeTimer: s.dome?.timer,
        regenPool: s.regenPool, regenTimer: s.regenTimer, healSuppressTimer: s.healSuppressTimer,
        orbitalOverloadTimer: s.orbitalOverloadTimer,
        domeCooldown: s.color === 'shield' ? s.fireCooldown : undefined,
      })),
      runBossesDefeated: this.runBossesDefeated,
      runMerges: this.runMerges,
      runMaxChain: this.runMaxChain,
      totalBuildingsDestroyed: this.totalBuildingsDestroyed,
      reviveUsed: this.reviveUsed,
      doubleCoinsClaimed: this.doubleCoinsClaimed,
      vanguardActive: this.vanguardActive,
      vanguardOverdriveTimer: this.vanguardOverdriveTimer,
      vanguardDrops: this.airdrops.flatMap(d => d.source === 'vanguard' && VANGUARD_COLORS.has(d.color)
        ? [{ color: d.color as import('./types').VanguardDropColor, tier: 2 as const, ttl: d.ttl }] : []),
      tacticalAirdropSectors: [...this.tacticalAirdropSectors],
      tacticalDrops: this.airdrops.filter(d => d.tacticalSector !== undefined).map(d => ({
        color: d.color, ttl: d.ttl, sector: d.tacticalSector!,
      })),
      ambientShieldPity: this.ambientShieldPity,
      economy: this.economy.captureSnapshot(),
    };
  }

  /** Both shells checkpoint on run:started, upgrading legacy grace exactly once. */
  resumeRun(snapshot: ActiveRunSnapshot): boolean {
    if (!snapshot || snapshot.headCoreHp <= 0 || snapshot.segments.length === 0) return false;
    this.setDifficultyTier(snapshot.difficultyTier);
    const tier = this.difficultyTier;
    this.district = Math.max(1, Math.floor(snapshot.district));
    this.preview = null;
    this.trialReturnTheme = this.unlockedThemes.includes(snapshot.themeId) ? null : this.themeId;
    this.themeId = snapshot.themeId;
    this.trialThemeId = null;
    this.activeSerpent = this.isSerpentUnlocked(snapshot.activeSerpent) ? snapshot.activeSerpent : 'industrial';
    this.runSeed = (Math.floor(snapshot.runSeed) >>> 0) || 1337;
    this.rng = new SeededRng((this.runSeed ^ Math.imul(this.district, 0x517cc1b7)) >>> 0);
    this.lootRng = new SeededRng((this.runSeed ^ Math.imul(this.district, 0xd1b54a35)) >>> 0);
    this.director.reset();
    this.economy.restoreSnapshot(snapshot.economy, snapshot.vanguardActive);
    this.vanguardOverdriveTimer = this.vanguardActive ? Math.min(60, Math.max(0, snapshot.vanguardOverdriveTimer ?? 0)) : 0;
    this.headDamageHistory = [];
    this.emergencyRepairUsed = false;
    this.highHpBurstAt = -Infinity;
    this.ospCooldown = this.ospGrace = 0;
    this.serpentCollapseTimer = 0;
    this.collapseNextPopAt = 0;
    this.phase = 'playing';
    this.score = Math.max(0, Math.floor(snapshot.score));
    this.lastRunCoins = Math.max(0, Math.floor(snapshot.lastRunCoins));
    this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
    this.timeScale = 1;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.colorMixUnlocked = true;
    this.mergedCount = snapshot.runMerges;
    this.totalBuildingsDestroyed = snapshot.totalBuildingsDestroyed;
    this.runBossesDefeated = snapshot.runBossesDefeated;
    this.runMerges = snapshot.runMerges;
    this.runMaxChain = snapshot.runMaxChain;
    this.sinceLastDrop = MIN_DROP_COOLDOWN;
    this.recentDropColors = [];
    this.ambientShieldPity = Math.max(0, Math.min(12, Math.floor(snapshot.ambientShieldPity ?? 0)));
    this.runEndReason = 'defeat';
    this.tacticalAirdropSectors = new Set(snapshot.tacticalAirdropSectors);
    this.reviveUsed = snapshot.reviveUsed;
    // Separate any prior starter top-up from genuine battle-credited coins on resume
    this.lastRunTopUpCoins = Math.max(0, Math.floor(snapshot.lastRunCoins) - Math.max(0, Math.floor(snapshot.economy.settlement.creditedCoins)));
    this.doubleCoinsClaimed = snapshot.doubleCoinsClaimed === true;
    this.tutorialStep = 3;
    this.tutorialCompleted = true;
    this.tutorialStepTimer = 0;
    this.bossEntrance = null;
    this.hitstopTimer = 0;
    this.screenShake = this.cameraTrauma = this.kickX = this.kickY = 0;
    this.elapsedSec = Math.max(0, snapshot.elapsedSec);
    this.crisisBanner = null;
    this.recentLossEvents = [];
    this.lastHeadCriticalSec = -99;
    this.dockIds.length = 0;
    this.dropTimer = this.dropInterval();
    this.steeringInput = { steerTarget: null, steerDir: null };
    this.resetTouchJoystick();
    this.stepper.reset();

    const meta = getMetaStats(this.upgrades);
    const diff = getDifficultyConfig(this.district, tier);
    this.serpent.setArmorMultiplier(meta.armorMult);
    this.serpent.setForgeTechEnabled(this.tech.forge);
    this.serpent.setHealSuppressRatio(diff.healSuppressRatio);
    this.serpent.reset(snapshot.segments.map((s) => ({ color: s.color, tier: s.tier })));
    for (let i = 0; i < this.serpent.segments.length && i < snapshot.segments.length; i += 1) {
      const seg = this.serpent.segments[i];
      const saved = snapshot.segments[i];
      seg.hp = Math.max(1, Math.min(seg.maxHp, saved.hp));
      seg.shieldHp = Math.max(0, saved.shieldHp);
      seg.shieldTimer = Math.max(0, saved.shieldTimer);
      seg.shieldSource = saved.shieldSource;
      seg.regenPool = saved.regenPool ?? 0;
      seg.regenTimer = saved.regenTimer ?? 0;
      seg.healSuppressTimer = saved.healSuppressTimer ?? 0;
      if (seg.color === 'shield') {
        seg.orbitalOverloadTimer = saved.orbitalOverloadTimer ?? 0;
        if (saved.domeCooldown !== undefined) seg.fireCooldown = saved.domeCooldown;
        if (!seg.orbitalOverloadTimer && saved.domeHp && saved.domeTimer) {
          const dome = activateDome(seg, this.activeSerpent);
          dome.hp = Math.min(dome.maxHp, saved.domeHp);
          dome.timer = Math.min(dome.maxTimer, saved.domeTimer);
        }
      }
    }
    this.serpent.headCoreHp = Math.max(1, Math.min(this.serpent.headCoreMaxHp, snapshot.headCoreHp));
    this.serpent.headRegenPool = Math.min(snapshot.headRegenPool ?? 0, this.serpent.headCoreMaxHp * 0.1);
    this.serpent.headRegenTimer = snapshot.headRegenTimer ?? 0;
    this.serpent.headHealSuppressTimer = snapshot.headHealSuppressTimer ?? 0;
    this.serpent.headShieldHp = Math.max(0, snapshot.headShieldHp);
    this.serpent.headShieldTimer = Math.max(0, snapshot.headShieldTimer);
    const legacy = snapshot.snapshotVersion !== 2;
    this.serpent.reviveGrace = legacy ? 2.2 : snapshot.reviveGrace ?? 0;
    if (!legacy && snapshot.orbitalPose) this.serpent.restoreOrbitalPose(snapshot.orbitalPose);
    this.serpent.colorMixUnlocked = true;
    this.nextMilestone = Math.max(50, (Math.floor(this.serpent.segments.length / 50) + 1) * 50);
    this.resetReviveSnapshots();

    this.combat.difficultyTier = tier;
    this.refreshWeaponDamage(meta.weaponDamageMult);
    this.combat.setHunterTechEnabled(this.tech.hunter);
    this.cameraZoom = this.targetZoom;
    this.cameraX = this.serpent.headX;
    this.cameraY = this.serpent.headY;
    this.clampCamera();

    const districtSeed = this.district === 1
      ? this.runSeed
      : (this.runSeed ^ Math.imul(this.district, 2654435761)) >>> 0;
    this.combat.reset(this.district, this.buildCombatCallbacks(), districtSeed, this.themeId);
    if (!legacy) this.combat.restoreOrbitals(snapshot);
    this.combat.destruction = Math.min(this.combat.destructionTarget * 0.96, Math.max(0, snapshot.destruction));
    this.combat.districtElapsedSec = Math.max(0, snapshot.districtElapsedSec);
    this.destruction = this.combat.destruction;
    this.destructionTarget = this.combat.destructionTarget;

    this.tray = [
      { index: 0, color: 'red', cooldown: 0, maxCooldown: this.getTrayCooldown() },
      { index: 1, color: 'yellow', cooldown: 0, maxCooldown: this.getTrayCooldown() },
      { index: 2, color: 'blue', cooldown: 0, maxCooldown: this.getTrayCooldown() },
    ];
    this.rewardDrops.reset();
    this.drag = null;
    if (this.vanguardActive) {
      const cores = snapshot.vanguardDrops ?? [];
      this.rewardDrops.commit({ id: 'vanguard', source: 'vanguard', committed: false, cores });
      for (const drop of this.airdrops) {
        const saved = cores.find(c => c.color === drop.color);
        if (saved) drop.ttl = saved.ttl;
      }
    }
    for (const d of snapshot.tacticalDrops ?? []) this.rewardDrops.addTactical(d.color, d.sector, d.ttl);
    this.bannerText = `✓ 已恢复战局 · 第 ${this.district} 区 · ${this.serpent.segments.length} 节`;
    this.bannerTimer = 2.6;
    this.events.emit('run:started', { seed: this.runSeed });
    return true;
  }

  applyToSave(save: GameSaveV2, bankRunCoins = false, reason: 'gameover' | 'exit' | 'checkpoint' = 'gameover'): GameSaveV2 {
    save.shieldMigrated = true;
    save.serpentDecoupled = true;
    save.activeTheme = this.trialReturnTheme ?? this.themeId;
    save.activeSerpent = this.activeSerpent;
    save.unlockedThemes = [...this.unlockedThemes];
    save.themeAdProgress = { ...this.themeAdProgress };
    save.unlockedSerpents = [...this.unlockedSerpents];
    save.serpentAdProgress = { ...this.serpentAdProgress };
    save.upgrades = { ...this.upgrades };
    save.tech = { ...this.tech };
    save.controlMode = this.controlMode;
    save.tutorialCompleted = this.tutorialCompleted || save.tutorialCompleted;
    save.bestScore = Math.max(save.bestScore, this.score);
    save.bestDistrict = Math.max(save.bestDistrict, this.district);
    this.armory.bestDistrict = save.bestDistrict;
    this.armory.applyToSave(save);
    save.settings.quickDockPolicy = this.quickDockPolicy;
    if (this.autoZoom !== undefined || this.cameraZoomPreset !== 'standard') {
      save.settings.cameraZoomPreset = this.cameraZoomPreset;
      save.settings.autoZoom = this.autoZoom === true;
    }
    // CRITICAL: settle wallet BEFORE capturing activeRun snapshot so creditedCoins is persisted idempotently!
    if (bankRunCoins) {
      const settled = this.economy.settleIntoWallet({
        walletBefore: save.coins,
        completedRunsBefore: save.totalRuns,
        upgrades: this.upgrades,
        reason: reason === 'gameover' && this.runEndReason === 'extracted' ? 'extracted' : reason,
      });
      if (settled.deltaCoins > 0) {
        save.coins += settled.deltaCoins;
        this.lastRunCoins += settled.deltaCoins;
        this.lastRunTopUpCoins += Math.max(0, settled.topUp);
      }
      if (settled.incrementRunCount) {
        save.totalRuns += 1;
      }
      this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
    }
    if (reason === 'checkpoint') {
      save.activeRun = this.captureRunSnapshot();
    } else if (bankRunCoins) {
      save.activeRun = null;
    }
    save.revision = (save.revision ?? 0) + 1;
    return save;
  }

  unlockThemeWithCoins(theme: ThemeId, walletCoins: number): boolean {
    const p = getThemeProfile(theme);
    if (p.free || this.unlockedThemes.includes(theme) || !Number.isFinite(walletCoins) || walletCoins < p.unlockCoins) return false;
    this.unlockedThemes.push(theme);
    this.themeAdProgress[theme] = p.unlockAdsRequired;
    return true;
  }

  purchaseMetaUpgrade(key: UpgradeKey, walletCoins: number): number {
    const cfg = UPGRADE_CONFIGS[key];
    if (!cfg) return walletCoins;
    const lv = this.upgrades[key] ?? 0;
    if (lv >= cfg.maxLevel) return walletCoins;
    const cost = getUpgradeCost(key, lv + 1);
    if (walletCoins < cost) return walletCoins;
    this.upgrades[key] = lv + 1;
    return walletCoins - cost;
  }

  canPurchaseTacticalTech(key: TechKey, walletCoins: number): boolean {
    const cfg: TacticalTechSpec | undefined = TACTICAL_TECH_MAP[key];
    if (!cfg || this.tech[key]) return false;
    return cfg.isUnlockedByPrereq(this.upgrades, this.tech) && walletCoins >= cfg.cost;
  }

  purchaseTacticalTech(key: TechKey, walletCoins: number): number {
    const cfg = TACTICAL_TECH_MAP[key];
    if (!cfg || !this.canPurchaseTacticalTech(key, walletCoins)) return walletCoins;
    this.tech[key] = true;
    return walletCoins - cfg.cost;
  }

  spawnBattlefieldAirdrop(nearX?: number, nearY?: number, forcedColor?: CoreColor, forcedGolden = false): AirdropCore {
    const id = this.rewardDrops.nextDropId;
    const isGolden = forcedGolden;
    const tier: 1 | 2 = isGolden ? 2 : 1;
    const color = forcedColor ?? this.pickSmartAirdropColor(tier);
    this.recentDropColors.push(color);
    if (this.recentDropColors.length > 2) this.recentDropColors.shift();
    const angle = (id * 2.399) % (Math.PI * 2);
    const maxRing = Math.min(240, Math.max(155, Math.min(this.viewWidth, this.viewHeight) * 0.34));
    const dist = Math.min(maxRing, 165 + (id * 53) % 90);
    let rawX = nearX ?? (this.serpent.headX + Math.cos(angle) * dist);
    let rawY = nearY ?? (this.serpent.headY + Math.sin(angle) * dist);
    // When spawning dynamically (no explicit coordinate), nudge clear of long serpent segments & Boss
    if (nearX === undefined && nearY === undefined) {
      for (let pass = 0; pass < 2; pass += 1) {
        for (const seg of this.serpent.segments) {
          const dx = rawX - seg.x;
          const dy = rawY - seg.y;
          const d = Math.hypot(dx, dy);
          if (d < 105) {
            const nx = d > 1 ? dx / d : Math.cos(angle);
            const ny = d > 1 ? dy / d : Math.sin(angle);
            rawX += nx * (105 - d);
            rawY += ny * (105 - d);
          }
        }
        const boss = this.combat.enemies.find((e) => e.kind === 'boss');
        if (boss) {
          const dx = rawX - boss.x;
          const dy = rawY - boss.y;
          const d = Math.hypot(dx, dy);
          const minBossD = boss.radius + 88;
          if (d < minBossD) {
            const nx = d > 1 ? dx / d : Math.cos(angle);
            const ny = d > 1 ? dy / d : Math.sin(angle);
            rawX += nx * (minBossD - d);
            rawY += ny * (minBossD - d);
          }
        }
      }
    }
    // Keep new supplies comfortably clear of top HUD bar and bottom controls on both desktop & portrait!
    const topSafe = this.viewHeight > this.viewWidth ? 168 : 106;
    const bottomSafe = 114;
    const marginX = Math.max(0, (this.viewWidth / 2 - 74) / this.cameraZoom);
    const minY = Math.max(120, this.cameraY - (this.viewHeight / 2 - topSafe) / this.cameraZoom);
    const maxY = Math.min(WORLD_HEIGHT - 120, this.cameraY + (this.viewHeight / 2 - bottomSafe) / this.cameraZoom);
    const x = Math.max(this.cameraX - marginX, Math.min(this.cameraX + marginX, rawX));
    const y = maxY > minY ? Math.max(minY, Math.min(maxY, rawY)) : Math.max(120, Math.min(WORLD_HEIGHT - 120, rawY));
    this.sinceLastDrop = 0;
    const held = this.drag?.source === 'airdrop' ? this.drag.sourceIndexOrId : undefined;
    return this.rewardDrops.addAmbient({ color, tier },
      Math.max(120, Math.min(WORLD_WIDTH - 120, x)),
      Math.max(120, Math.min(WORLD_HEIGHT - 120, y)), angle, held);
  }

  private detachedSegment(): Pick<import('./types').SerpentSegment, 'color' | 'tier'> | null {
    return this.drag?.source === 'segment' ? { color: this.drag.color, tier: this.drag.tier } : null;
  }

  private canSupplyShield(tier: 1 | 2, extraReserved: readonly RewardCore[] = []): boolean {
    return canDropShield(
      this.serpent.segments,
      this.airdrops,
      extraReserved.length ? [...this.rewardQueue, ...extraReserved] : this.rewardQueue,
      tier,
      this.detachedSegment(),
      MAX_SEGMENTS,
    );
  }

  /** Creates a batch-local shield reserver so multi-core drops reserve each tier independently without over-granting. */
  private makeShieldReserver(): ShieldReserver {
    const reserved: RewardCore[] = [];
    return (tier: 1 | 2) => {
      if (!this.canSupplyShield(tier, reserved)) return false;
      reserved.push({ color: 'shield', tier });
      return true;
    };
  }

  private pickSmartAirdropColor(tier: 1 | 2): CoreColor {
    const primaries: PrimaryColor[] = ['red', 'yellow', 'blue'];
    // Never spawn the exact same primary 3 times in a row.
    const banned = this.recentDropColors.length >= 2 && this.recentDropColors[0] === this.recentDropColors[1]
      ? this.recentDropColors[1]
      : null;
    const { damagedTriples, triples, mixes } = this.serpent.findLegalTripleColors(tier);
    const allowed = (arr: CoreColor[]) => arr.filter((c): c is PrimaryColor =>
      c !== banned && (c === 'red' || c === 'yellow' || c === 'blue'));
    const weaponTriple = allowed(damagedTriples)[0] ?? allowed(triples)[0] ?? null;

    const canShield = this.canSupplyShield(tier);
    if (canShield) {
      const segs = this.serpent.segments;
      const detached = this.detachedSegment();
      let shieldCount = detached?.color === 'shield' ? 1 : 0;
      for (const s of segs) if (s.color === 'shield') shieldCount += 1;
      const limit = shieldLimit(segs.length);
      const shortage = shieldCount < Math.max(2, Math.floor(limit * 0.5));
      const hasShieldPair = countAdjacentShieldPairs(segs, tier) > 0;
      // 1) Shortage pity (12 consecutive eligible non-shield ambient drops -> 13th guaranteed!)
      if (shortage && this.ambientShieldPity >= 12) {
        this.ambientShieldPity = 0;
        return 'shield';
      }
      // 2) Independent shield draw: 6% base, 10% shortage, 12% when an adjacent pair awaits & no weapon triple competes!
      const shieldChance = shortage ? 0.10 : (hasShieldPair && !weaponTriple ? 0.12 : 0.06);
      if (this.lootRng.next() < shieldChance) {
        this.ambientShieldPity = 0;
        return 'shield';
      }
      this.ambientShieldPity = Math.min(12, this.ambientShieldPity + 1);
    }

    const preferred = weaponTriple ?? allowed(mixes)[0] ?? null;
    const roll = this.rng.next();
    if (preferred && roll < this.director.getAirdropHelpChance()) return preferred;
    const pool = primaries.filter((c) => c !== banned);
    return pool[Math.floor(this.rng.next() * pool.length) % pool.length];
  }

  private getTrayCooldown(): number { return Math.max(0.45, 1.35 - this.upgrades.supply * 0.11); }

  private tick(dt: number): void {
    if (this.phase !== 'playing') return;
    this.elapsedSec += dt;
    this.recordChainSnapshot(false);
    if (this.segmentLossFlashTimer > 0) this.segmentLossFlashTimer = Math.max(0, this.segmentLossFlashTimer - dt);
    if (this.crisisBanner) {
      this.crisisBanner.age += dt;
      this.crisisBanner.timer -= dt;
      if (this.crisisBanner.timer <= 0) this.crisisBanner = null;
    }
    if (this.tutorialStep < 3) {
      this.tutorialStepTimer += dt;
      if (this.tutorialStep === 1 && this.tutorialStepTimer >= 13) {
        this.tutorialStep = 2;
        this.tutorialStepTimer = 0;
      } else if (this.tutorialStep === 2 && this.tutorialStepTimer >= 11) {
        this.completeTutorial();
      }
    }
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    if (this.bannerTimer === 0) this.bannerText = '';
    if (this.comboTimer <= 0) this.comboCount = 0;

    if (this.bossEntrance) {
      this.bossEntrance.elapsed += dt;
      if (this.bossEntrance.elapsed >= this.bossEntrance.duration) this.bossEntrance = null;
    }

    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.45);
    this.screenShake = Math.round(this.cameraTrauma * this.cameraTrauma * 20);
    const damp = this.cameraTrauma > 0 ? Math.exp(-12 * dt) : 0;
    this.kickX *= damp; this.kickY *= damp;

    if (this.serpentCollapseTimer > 0) {
      // Dramatic 1.15s Titan collapse sequence (chain blasts along head & body before Game Over modal!)
      this.serpentCollapseTimer = Math.max(0, this.serpentCollapseTimer - dt);
      this.collapseNextPopAt -= dt;
      if (this.collapseNextPopAt <= 0 && this.serpent.segments.length > 0) {
        this.collapseNextPopAt = 0.16;
        const popped = this.serpent.segments[this.collapseIndex++];
        if (popped) {
          this.combat.spawnSegmentDismantle(popped.x, popped.y, popped.color, popped.tier);
          this.addTrauma(0.32);
        }
      }
      this.combat.updateFx(dt, this.serpent);
      if (this.serpentCollapseTimer <= 0) {
        this.setGameOver();
      }
      return;
    }

    if (this.serpent.headCoreHp > 0) this.updateQuickDock(dt);
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.combat.advanceOrbitalFireVisuals(dt);
      this.combat.updateFx(dt, this.serpent);
      if (!(import.meta.env.DEV && this.devRules?.autoBoss === false)) {
        this.combat.checkBossSpawn(this.serpent.headX, this.serpent.headY);
      }
      return;
    }

    if (import.meta.env.DEV) {
      this.serpent.devInvincible = this.devRules?.playerInvincible === true;
    }
    this.serpent.colorMixUnlocked = this.colorMixUnlocked;
    const autoTarget = this.combat.getAutoTarget(this.serpent.headX, this.serpent.headY);
    const activeOrbitals = this.combat.orbitalStrikes.filter(
      (s) => s.elapsed >= 0 && (s.phase === 'calibrating' || s.phase === 'locked' || s.phase === 'implosion'),
    );
    const orbitalAvoid = activeOrbitals.length > 0
      ? activeOrbitals.map((s) => {
          const fireAt = s.trackDuration + s.calibrateDuration + s.lockDuration + s.implosionDuration;
          return {
            x: s.targetX,
            y: s.targetY,
            coreRadius: s.coreRadius,
            outerRadius: s.outerRadius,
            lockAge: Math.max(0, s.elapsed - s.trackDuration),
            timeToImpact: Math.max(0, fireAt - s.elapsed),
          };
        })
      : null;
    const hasManual = this.steeringInput.steerTarget !== null || this.steeringInput.steerDir !== null;
    const manualGlide = !hasManual && this.manualOverrideTimer > 0;
    const input: SteeringInput = this.drag?.active
      ? { steerTarget: null, steerDir: null, boost: false, autoTarget, orbitalAvoid }
      : hasManual
        ? { ...this.steeringInput, autoTarget: null, orbitalAvoid: null }
        : manualGlide
          ? { steerTarget: null, steerDir: null, boost: this.steeringInput.boost, autoTarget: null, orbitalAvoid: null }
          : { steerTarget: null, steerDir: null, boost: this.steeringInput.boost, autoTarget, orbitalAvoid };

    const effDt = dt * this.timeScale;
    this.manualOverrideTimer = tickTimer(this.manualOverrideTimer, dt);
    this.checkLengthMilestones();
    this.ospCooldown = tickTimer(this.ospCooldown, effDt);
    this.ospGrace = tickTimer(this.ospGrace, effDt);
    this.serpent.update(effDt, input, this.combat.layout.id);
    // Physical spine parting always runs at unscaled real dt (~120ms snappy even during 18% drag slow-mo!)
    this.serpent.updateParting(dt);
    this.updateCamera(dt);
    this.director.update(
      effDt,
      this.district,
      this.destruction / Math.max(1, this.destructionTarget),
      this.serpent.segments,
      this.serpent.headCoreHp,
      this.serpent.headCoreMaxHp,
    );
    this.combat.update(
      effDt,
      this.serpent,
      this.district,
      UPGRADE_CONFIGS.bounty.value(this.upgrades.bounty),
      UPGRADE_CONFIGS.armor.value(this.upgrades.armor),
      import.meta.env.DEV ? this.devRules : undefined,
      this.director,
    );
    // Advance independent real-time presentation clocks so 0.18x drag slow-mo never stretches orbital warning banners!
    this.combat.advanceOrbitalFireVisuals(dt);
    if (this.vanguardOverdriveTimer > 0) {
      this.vanguardOverdriveTimer = tickTimer(this.vanguardOverdriveTimer, effDt);
      if (!this.vanguardOverdriveTimer) this.refreshWeaponDamage();
    }
    if (this.serpentCollapseTimer > 0) return;
    this.destruction = this.combat.destruction;
    this.destructionTarget = this.combat.destructionTarget;
    this.updateTray(effDt);
    this.updateAirdrops(effDt);
    if (this.drag) this.updateDrag(this.drag.screenX, this.drag.screenY);
    this.checkMixUnlock();
    if (this.serpent.headCoreHp <= 0 && !(import.meta.env.DEV && this.devRules?.playerInvincible)) {
      this.beginSerpentCollapse();
    }
  }

  cycleCameraZoom(): void {
    this.cameraZoomPreset = ({ standard: 'wide', wide: 'panoramic', panoramic: 'standard' } as const)[this.cameraZoomPreset];
    this.autoZoom = false;
  }

  toggleAutoZoom(): void {
    this.autoZoom = !this.autoZoom;
    this.cameraZoomPreset = 'standard';
  }

  get targetZoom(): number {
    if (this.cameraZoomPreset !== 'standard' || this.autoZoom === false) return CAMERA_ZOOMS[this.cameraZoomPreset];
    const length = this.serpent.segments.length;
    const t = Math.min(1, Math.max(0, this.autoZoom ? (length - 20) / 50 : (length - 12) / 108));
    return 1 - (this.autoZoom ? 0.26 : 0.25) * t * t * (3 - 2 * t);
  }

  private updateCamera(dt: number): void {
    if (this.phase === 'title') { this.updateTitle(0); return; }
    const { headX, headY, headAngle, segments } = this.serpent;
    const t = Math.min(1, Math.max(0, (segments.length - 12) / 108));
    const smooth = t * t * (3 - 2 * t);
    if (!this.drag?.active) {
      const tau = this.autoZoom === false ? 0.16 : 1.2;
      this.cameraZoom += (this.targetZoom - this.cameraZoom) * (1 - Math.exp(-dt / tau));
    }
    const n = Math.min(8, segments.length);
    let dx = 0, dy = 0;
    for (let i = 0; i < n; i++) {
      dx += segments[i].x - headX;
      dy += segments[i].y - headY;
    }
    const ahead = 42 + 33 * smooth;
    const weight = 0.25 / Math.max(1, n);
    const tx = headX + dx * weight + Math.cos(headAngle) * ahead;
    const ty = headY + dy * weight + Math.sin(headAngle) * ahead;
    const follow = dt <= 0 ? 1 : 1 - Math.exp(-5.5 * dt * this.timeScale);
    this.cameraX += (this.boundAxis(tx, this.viewWidth, WORLD_WIDTH) - this.cameraX) * follow + this.kickX * 0.12;
    this.cameraY += (this.boundAxis(ty, this.viewHeight, WORLD_HEIGHT) - this.cameraY) * follow + this.kickY * 0.12;
    this.clampCamera();
  }

  private boundAxis(value: number, view: number, world: number): number {
    const half = Math.min(world / 2, view / (2 * this.cameraZoom));
    return Math.max(half, Math.min(world - half, value));
  }

  private clampCamera(): void {
    this.cameraX = this.boundAxis(this.cameraX, this.viewWidth, WORLD_WIDTH);
    this.cameraY = this.boundAxis(this.cameraY, this.viewHeight, WORLD_HEIGHT);
  }

  private updateTray(dt: number): void {
    this.tray.forEach((slot) => {
      slot.maxCooldown = this.getTrayCooldown();
      if (slot.cooldown > 0) {
        slot.cooldown = Math.max(0, slot.cooldown - dt);
        if (slot.cooldown === 0 && slot.color === null) {
          slot.color = (['red', 'yellow', 'blue'] as PrimaryColor[])[(slot.index + Math.floor(this.elapsedSec)) % 3];
        }
      }
    });
  }

  getTutorialDragGuide() {
    if (this.phase !== 'playing' || this.tutorialStep !== 0 || this.tutorialCompleted || this.drag || this.serpentCollapseTimer > 0) return null;
    const { headX, headY } = this.serpent;
    let drop: AirdropCore | undefined;
    let nearest = Infinity;
    for (const d of this.airdrops) {
      const dist = (d.x - headX) ** 2 + (d.y - headY) ** 2;
      if (dist >= nearest || d.ttl <= 0) continue;
      const p = this.worldToScreen(d.x, d.y);
      if (p.x < 20 || p.x > this.viewWidth - 20 || p.y < 70 || p.y > this.viewHeight - 70) continue;
      drop = d;
      nearest = dist;
    }
    if (!drop) return null;
    const gap = this.serpent.findRecommendedGuide(drop.x, drop.y, drop.color, drop.tier, Infinity);
    return gap && { drop, gap };
  }

  findAirdropAt(x: number, y: number): AirdropCore | undefined {
    let closest: AirdropCore | undefined;
    let distance = 54 / this.cameraZoom;
    for (const drop of this.airdrops) {
      const d = Math.hypot(drop.x - x, drop.y - y);
      if (d <= distance) { closest = drop; distance = d; }
    }
    return closest;
  }

  dropInterval(): number {
    const cfg = getDifficultyConfig(this.district, this.difficultyTier);
    const mult = getMetaStats(this.upgrades).supplyRateMult;
    return Number(Math.max(4.5, cfg.baseDropInterval / mult).toFixed(2));
  }

  private updateAirdrops(dt: number): void {
    this.sinceLastDrop += dt;
    this.dropTimer -= dt;
    const allowSupply = !(import.meta.env.DEV && this.devRules?.autoSupply === false);
    if (allowSupply && this.dropTimer <= 0 && this.sinceLastDrop >= MIN_DROP_COOLDOWN && this.rewardDrops.ambientCount < MAX_AMBIENT_DROPS) {
      this.dropTimer = this.dropInterval();
      this.spawnBattlefieldAirdrop();
    }
    const portrait = this.viewHeight > this.viewWidth;
    const topSafe = portrait ? 158 : 98;
    const bottomSafe = 96;
    const sidePad = 62;
    const safeMinX = Math.max(100, this.cameraX - (this.viewWidth / 2 - sidePad) / this.cameraZoom);
    const safeMaxX = Math.min(WORLD_WIDTH - 100, this.cameraX + (this.viewWidth / 2 - sidePad) / this.cameraZoom);
    const safeMinY = Math.max(100, this.cameraY - (this.viewHeight / 2 - topSafe) / this.cameraZoom);
    const safeMaxY = Math.min(WORLD_HEIGHT - 100, this.cameraY + (this.viewHeight / 2 - bottomSafe) / this.cameraZoom);
    const escortR = Math.min(225, Math.max(150, Math.min(this.viewWidth, this.viewHeight) * 0.34));
    const boss = this.combat.enemies.find((e) => e.kind === 'boss');
    const velBlend = 1 - Math.exp(-5.4 * dt);

    for (let i = this.airdrops.length - 1; i >= 0; i--) {
      const d = this.airdrops[i];
      if (this.drag?.source === 'airdrop' && this.drag.sourceIndexOrId === d.id) continue;
      // x/y are the actual hit point. Altitude only affects the cast shadow.
      d.dropHeight = Math.max(0, d.dropHeight - 96 * dt);
      d.ttl -= dt;
      if (d.ttl <= 0) {
        this.airdrops.splice(i, 1);
        continue;
      }
      d.phase = d.dropHeight > 0 ? 'descending' : d.ttl <= 3.0 ? 'expiring' : 'landed';

      // 1. Twin-Thruster Flanking Escort: hover comfortably beside the serpent!
      const age = d.maxTtl - d.ttl;
      const flankAng = d.escortAngle === undefined
        ? (d.id * 2.399) + Math.sin(age * 0.45 + d.id) * 0.35
        : this.serpent.headAngle + d.escortAngle;
      const slotX = Math.max(safeMinX, Math.min(safeMaxX, this.serpent.headX + Math.cos(flankAng) * (d.escortRadius ?? escortR)));
      const slotY = Math.max(safeMinY, Math.min(safeMaxY, this.serpent.headY + Math.sin(flankAng) * (d.escortRadius ?? escortR)));
      const toSlotX = slotX - d.x;
      const toSlotY = slotY - d.y;
      const slotDist = Math.hypot(toSlotX, toSlotY);

      const offScreen =
        d.x < safeMinX - 18 || d.x > safeMaxX + 18 || d.y < safeMinY - 18 || d.y > safeMaxY + 18;
      const catchingUp = offScreen || slotDist > 240;
      let wantVx = 0;
      let wantVy = 0;
      if (slotDist > 26) {
        const pullSpd = catchingUp
          ? Math.min(390, 185 + slotDist * 0.78)
          : Math.min(155, slotDist * 0.82);
        wantVx += (toSlotX / slotDist) * pullSpd;
        wantVy += (toSlotY / slotDist) * pullSpd;
      }

      // 2. Anti-Occlusion Repulsion: glide smoothly out from under long serpent bodies, shields, Bosses & sibling drops!
      const pushFrom = (ox: number, oy: number, minDist: number, strength: number): void => {
        const rx = d.x - ox;
        const ry = d.y - oy;
        const dist = Math.hypot(rx, ry);
        if (dist >= minDist) return;
        const nx = dist > 0.5 ? rx / dist : Math.cos(flankAng);
        const ny = dist > 0.5 ? ry / dist : Math.sin(flankAng);
        const mag = (minDist - dist) * strength;
        wantVx += nx * mag;
        wantVy += ny * mag;
      };

      pushFrom(this.serpent.headX, this.serpent.headY, 118, 2.8);
      for (const seg of this.serpent.segments) {
        pushFrom(seg.x, seg.y, 96, 3.2);
      }
      if (boss) {
        pushFrom(boss.x, boss.y, boss.radius + 82, 3.4);
      }
      for (let j = 0; j < this.airdrops.length; j += 1) {
        if (j === i) continue;
        const other = this.airdrops[j];
        pushFrom(other.x, other.y, 102, 3.4);
      }

      // 3. Soft camera-safe viewport guidance (keeps pods clear of top HUD & bottom controls)
      if (d.x < safeMinX) wantVx += Math.min(260, (safeMinX - d.x) * 3.5);
      else if (d.x > safeMaxX) wantVx -= Math.min(260, (d.x - safeMaxX) * 3.5);
      if (d.y < safeMinY) wantVy += Math.min(260, (safeMinY - d.y) * 3.5);
      else if (d.y > safeMaxY) wantVy -= Math.min(260, (d.y - safeMaxY) * 3.5);

      // 4. Organic twin-thruster idle bob so peripheral vision tracks it effortlessly
      const bobPhase = d.id * 2.4 + age * 1.8;
      wantVx += Math.sin(bobPhase * 0.7) * 14;
      wantVy += Math.cos(bobPhase * 1.4) * 16;

      const maxSpd = catchingUp ? 400 : 215;
      const wantLen = Math.hypot(wantVx, wantVy);
      if (wantLen > maxSpd) {
        wantVx = (wantVx / wantLen) * maxSpd;
        wantVy = (wantVy / wantLen) * maxSpd;
      }

      d.vx += (wantVx - d.vx) * velBlend;
      d.vy += (wantVy - d.vy) * velBlend;
      d.x = Math.max(96, Math.min(WORLD_WIDTH - 96, d.x + d.vx * dt));
      d.y = Math.max(96, Math.min(WORLD_HEIGHT - 96, d.y + d.vy * dt));
    }
    this.rewardDrops.refill();
  }

  tapAirdrop(id: number): boolean {
    if (this.phase !== 'playing' || this.serpentCollapseTimer > 0 || this.drag) return false;
    const drop = this.airdrops.find(d => d.id === id);
    if (!drop) return false;
    const index = this.serpent.findBestAutoDockSlot(drop.color, drop.tier, this.quickDockPolicy);
    if (index === null || this.serpent.insertCore(index, drop.color, drop.tier, drop.x, drop.y).index < 0) return false;
    this.rewardDrops.catchDrop(id);
    return true;
  }

  get quickDockActive(): boolean { return this.dockIds.length > 0; }

  startQuickDockAll(): boolean {
    if (this.phase !== 'playing' || this.serpentCollapseTimer > 0 || this.drag || this.quickDockActive) return false;
    this.dockIds = this.airdrops.filter(d => d.source !== 'ambient').map(d => d.id);
    this.dockTimer = 0.18;
    this.checkDockCapacity();
    if (this.quickDockActive) this.events.emit('airdrop:quick_dock', { count: this.dockIds.length });
    return this.quickDockActive;
  }

  private checkDockCapacity(): void {
    if (!this.quickDockActive || this.serpent.segments.length < MAX_SEGMENTS) return;
    const legal = this.dockIds.findIndex(id => {
      const d = this.airdrops.find(drop => drop.id === id);
      return d && this.serpent.findBestAutoDockSlot(d.color, d.tier, this.quickDockPolicy) !== null;
    });
    if (legal < 0) this.dockIds.length = 0;
    else if (legal > 0) this.dockIds.unshift(...this.dockIds.splice(legal, 1));
  }

  private updateQuickDock(dt: number): void {
    if (!this.quickDockActive) return;
    this.dockTimer -= dt;
    if (this.dockTimer > 1e-9) return;
    while (this.dockIds.length && !this.tapAirdrop(this.dockIds.shift()!)) {
      // Skip an expired or blocked pod without spending an interval.
    }
    this.dockTimer += 0.18;
  }

  private checkMixUnlock(): void {
    this.colorMixUnlocked = true;
    this.serpent.colorMixUnlocked = true;
  }

  private damageHead(amount: number, shieldBreak = 1, shieldPierce = 0, suppressesHeal = false): void {
    if (import.meta.env.DEV && this.devRules?.playerInvincible) return;
    const head = this.serpent;
    if (head.reviveGrace > 0 || head.headCoreHp <= 0) return;
    if (head.absorbDomeDamage(head.headX, head.headY, amount * shieldBreak)) return;
    const scaled = amount * (head.segments.length > 0 ? 0.80 : 1) * (head.isBoosting ? 0.50 : 1);
    const capped = capIncomingDamage(scaled, head.headBaseHp, this.combatTime, this.headDamageHistory);
    if (capped <= 0) return;
    const hadShield = head.headShieldTimer > 0 && head.headShieldHp > 0;
    const activeShield = hadShield ? head.headShieldHp : 0;
    const { shieldLoss, hpDamage } = computeShieldDamage(capped, activeShield, shieldBreak, shieldPierce);
    if (shieldLoss > 0) {
      head.headShieldHp = Math.max(0, head.headShieldHp - shieldLoss);
      if (head.headShieldHp <= 0.01) {
        head.headShieldHp = 0;
        head.headShieldTimer = 0;
      }
    }
    if (suppressesHeal && !hadShield) {
      head.headHealSuppressTimer = Math.max(head.headHealSuppressTimer, 4.5);
    }
    if (hpDamage > 0 && this.ospGrace <= 0) {
      const ratio = head.headCoreHp / head.headCoreMaxHp;
      const osp = BURST_PROTECTION;
      if (ratio >= osp.threshold && this.ospCooldown <= 0) this.highHpBurstAt = this.combatTime;
      let nextHp = head.headCoreHp - hpDamage * gutsMultiplier(ratio);
      const floor = head.headCoreMaxHp * osp.floor;
      let triggeredOsp = false;
      if (nextHp < floor && this.combatTime - this.highHpBurstAt <= osp.window + 1e-9 && this.ospCooldown <= 0) {
        nextHp = floor;
        this.ospGrace = osp.grace;
        this.ospCooldown = osp.cooldown;
        triggeredOsp = true;
      }
      head.headCoreHp = Math.max(0, nextHp);
      if (head.headCoreHp <= 0) {
        this.beginSerpentCollapse();
        return;
      }
      if ((triggeredOsp || head.headCoreHp / head.headCoreMaxHp < 0.30) && this.elapsedSec - this.lastHeadCriticalSec >= 8) {
        this.lastHeadCriticalSec = this.elapsedSec;
        this.pushCrisisBanner('☠ 极度危险 · 蛇头核心濒临崩溃！', 'critical', 2.35);
      }
      // Tactical Tech — Emergency Repair: once per run when head drops to <=25% HP (still alive), heal +18% Max HP!
      if (
        this.tech.repair
        && !this.emergencyRepairUsed
        && head.headCoreHp <= head.headCoreMaxHp * 0.25
      ) {
        this.emergencyRepairUsed = true;
        const healAmt = Math.round(head.headCoreMaxHp * 0.18);
        head.headCoreHp = Math.min(head.headCoreMaxHp, head.headCoreHp + healAmt);
        this.combat.pushVfx('heal', head.headX, head.headY, 56, '#35cb7e', 0.55);
        this.combat.pushVfx('floating_text', head.headX, head.headY - 36, 18, '#6ee7b7', 1.15, `应急修复 +${healAmt}!`);
      }
    }
  }

  private handleRitualBurst(ritual: import('./types').CoreRitualFx): void {
    if (ritual.kind === 'insert') {
      this.addTrauma(0.12, ritual.x - this.serpent.headX, ritual.y - this.serpent.headY);
      return;
    }
    const isUpgrade = ritual.kind === 'upgrade';
    this.hitstopTimer = Math.max(this.hitstopTimer, isUpgrade ? (ritual.resultTier === 3 ? 0.075 : 0.05) : 0.035);
    this.addTrauma(isUpgrade ? 0.38 + ritual.resultTier * 0.1 : 0.3, ritual.x - this.serpent.headX, ritual.y - this.serpent.headY);
    if (ritual.label) {
      this.combat.pushVfx('floating_text', ritual.x, ritual.y - 36, 18, '#ffca7a', 1.15, ritual.label);
    }
  }

  private handleBossDefeated(): void {
    if (this.phase !== 'playing') return;
    const hasTier2Pair = countAdjacentShieldPairs(this.serpent.segments, 2) > 0;
    this.rewardDrops.commit({
      id: 'boss:' + this.district,
      source: 'boss',
      cores: bossCoreShower(this.district, this.lootRng, this.makeShieldReserver(), hasTier2Pair),
      committed: false,
    });
    this.runBossesDefeated += 1;
    const clearedDistrict = this.district;
    const clearedCfg = getDifficultyConfig(clearedDistrict, this.difficultyTier);
    if (import.meta.env.DEV && this.devRules?.autoAdvance === false) {
      this.events.emit('district:cleared', { district: clearedDistrict, score: this.score });
      this.combat.bossSpawned = false;
      return;
    }
    // Surviving segments & head receive modest inter-district repair (+8 HP normal, +22 HP sector finale; destroyed cores stay gone!)
    this.serpent.healAll(clearedCfg.clearRepairHp);
    this.district += 1;
    this.resetReviveSnapshots();
    this.armory.bestDistrict = Math.max(this.armory.bestDistrict, this.district);
    this.economy.advanceDistrict(this.district);
    this.runCoins = this.economy.getTotalEarnedCoins(this.upgrades.bounty);
    const nextSeed = (this.runSeed ^ Math.imul(this.district, 2654435761)) >>> 0;
    // Preserve in-flight orbital strikes seamlessly across district transition so locked beams NEVER vanish!
    this.combat.reset(this.district, this.buildCombatCallbacks(), nextSeed, this.themeId,
      { x: this.serpent.headX, y: this.serpent.headY }, { preserveOrbitals: true });
    this.destructionTarget = this.combat.destructionTarget;
    this.destruction = 0;
    this.colorMixUnlocked = true;
    this.serpent.colorMixUnlocked = true;
    // Emit AFTER district advancement & combat reset so listeners/checkpoints always observe the new district!
    this.events.emit('district:cleared', { district: clearedDistrict, score: this.score });
    if (clearedCfg.stageInSector === 2) {
      this.bannerText = `战区 ${clearedCfg.sector} 制霸 · 全蛇微修 +${clearedCfg.clearRepairHp} HP`;
      if (this.difficultyTier === 'easy' || this.difficultyTier === 'normal') {
        this.bannerText += ' · 暂停可凯旋撤离结算';
      }
      this.bannerTimer = 3.2;
    }
  }

  private beginSerpentCollapse(): void {
    if (this.phase !== 'playing' || this.serpentCollapseTimer > 0) return;
    this.cancelDrag();
    this.dockIds.length = 0;
    this.serpentCollapseTimer = 1.05;
    this.collapseIndex = 0;
    this.collapseNextPopAt = 0.14;
    this.combat.spawnHeadCollapse(this.serpent.headX, this.serpent.headY, this.activeSerpent, this.serpent.headAngle);
    this.addTrauma(0.9);
    this.events.emit('serpent:collapsing', { x: this.serpent.headX, y: this.serpent.headY });
  }

  private setGameOver(): void {
    if (this.phase === 'gameover') return;
    this.phase = 'gameover';
    this.cancelDrag();
    this.events.emit('run:gameover', { score: this.score, district: this.district });
  }
}
