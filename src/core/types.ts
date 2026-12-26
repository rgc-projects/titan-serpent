export const WORLD_WIDTH = 2400;
export const WORLD_HEIGHT = 2400;
export const CITY_BOUNDS = { left: 80, top: 80, right: 2320, bottom: 2320 } as const;

export type PrimaryColor = 'red' | 'yellow' | 'blue';
export type CoreColor = PrimaryColor | 'orange' | 'green' | 'purple';
export type CoreTier = 1 | 2 | 3;
export type ThemeId = 'industrial' | 'cyber' | 'alien';
export type GamePhase = 'title' | 'playing' | 'paused' | 'district_clear' | 'gameover';
export type UpgradeKey = 'armor' | 'overclock' | 'supply' | 'bounty';
export type TechKey = 'starter' | 'forge' | 'repair' | 'hunter';
export type MetaLevels = Record<UpgradeKey, number>;
export type TacticalTech = Record<TechKey, boolean>;
export type BossTier = 1 | 2 | 3 | 4;
export type ControlMode = 'auto_cruise' | 'manual';
export type BuildingKind = 'tower' | 'factory' | 'command' | 'reactor';
export type EnemyKind =
  | 'humvee'
  | 'boom_truck'
  | 'tank'
  | 'turret'
  | 'chopper'
  | 'fighter_jet'
  | 'sky_frigate'
  | 'assault_corvette'
  | 'scout_mech'
  | 'medium_mech'
  | 'heavy_mech'
  | 'prism_tank'
  | 'boss';
export type NonBossEnemyKind = Exclude<EnemyKind, 'boss'>;

export interface DamageWindow {
  t: number;
  amount: number;
}
export type BossRig =
  | 'dreadnought'
  | 'helicarrier'
  | 'kaiju_mech'
  | 'cyber_matrix'
  | 'cyber_arbiter'
  | 'alien_broodmother'
  | 'alien_colossus';
export type BossArchetype =
  | 'dreadnought'
  | 'helicarrier'
  | 'kaiju_mech'
  | 'cyber_carrier'
  | 'cyber_arbiter'
  | 'alien_leviathan'
  | 'alien_matriarch';
export type BossPartKey =
  | 'missile_rack'
  | 'cannon'
  | 'armor'
  | 'reactor'
  | 'turbine_fl'
  | 'turbine_fr'
  | 'flight_deck'
  | 'left_claw'
  | 'right_gatling'
  | 'wing_fl'
  | 'wing_fr'
  | 'wing_rl'
  | 'sac_left'
  | 'sac_right'
  | 'stinger_tail';

export interface SandboxRules {
  autoSpawn?: boolean;
  autoSupply?: boolean;
  autoBoss?: boolean;
  autoAdvance?: boolean;
  playerInvincible?: boolean;
  playerWeapons?: boolean;
  enemyWeapons?: boolean;
}

export interface SteeringInput {
  steerTarget: { x: number; y: number } | null;
  steerDir: { x: number; y: number } | null;
  boost?: boolean;
  autoTarget?: { x: number; y: number } | null;
}

export interface BossEntranceState {
  archetype: BossArchetype;
  name: string;
  callsign: string;
  manifest: string;
  quote: string;
  elapsed: number;
  duration: number;
}

export interface SerpentSegment {
  id: number;
  color: CoreColor;
  tier: CoreTier;
  x: number;
  y: number;
  angle: number;
  turretAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  shieldHp: number;
  blueShieldCapacity?: number;
  railShots?: number;
  shieldTimer: number;
  fireCooldown: number;
  recoil: number;
  mergeFlash: number;
  spawnAnim: number;
  hurtFlash: number;
  /** Per-segment 0.9s repair cooldown shared across all green repair pods */
  repairLock?: number;
  /** Remaining duration while focused by a D5+ Prism Command Tank mark */
  markedTimer?: number;
  /** Cooldown preventing immediate re-marking of the same segment (6s) */
  markImmunity?: number;
  /** ID of the Prism Tank currently maintaining this focus mark */
  markedByEnemyId?: number;
  /** 0.40s sliding window damage history for anti-oneshot protection */
  damageHistory?: DamageWindow[];
}

export interface TraySlot {
  index: number;
  color: PrimaryColor | null;
  cooldown: number;
  maxCooldown: number;
}

export type QuickDockPolicy = 'expand' | 'merge' | 'free_mix';
export type DropSource = 'ambient' | 'starter' | 'elite' | 'vault' | 'spire' | 'boss' | 'rescue' | 'vanguard';
export interface AirdropCore {
  id: number;
  color: CoreColor;
  source: DropSource;
  rewardBatchId?: string;
  escortAngle?: number;
  escortRadius?: number;
  tier: 1 | 2;
  x: number;
  y: number;
  dropHeight: number;
  vx: number;
  vy: number;
  ttl: number;
  maxTtl: number;
  golden: boolean;
  phase: 'descending' | 'landed' | 'expiring';
}

export interface CoreGrenade {
  id: number;
  color: CoreColor;
  tier: CoreTier;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  elapsed: number;
  duration: number;
  damage: number;
  radius: number;
}

interface DragPosition {
  active: boolean;
  sourceIndexOrId: number;
  tier: CoreTier;
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  snapIndex: number | null;
  preview: MergePreview | null;
  guide?: MergePreview | null;
}

export type DragState = DragPosition & (
  | { source: 'tray'; color: PrimaryColor }
  | { source: 'airdrop'; color: CoreColor }
  | {
      source: 'segment';
      color: CoreColor;
      originalSegmentId: number;
      originalIndex: number;
      originalHp: number;
      originalMaxHp: number;
    }
);

export interface MergePreview {
  insertIndex: number;
  kind: 'insert' | 'upgrade' | 'mix' | 'chain';
  resultColor: CoreColor;
  resultTier: CoreTier;
  label: string;
  detail: string;
  worldX: number;
  worldY: number;
  spineAngle?: number;
  participantIds?: number[];
}

export type StrategicPoi = 'core_vault' | 'prism_spire';
export interface PoiEvent { id: number; poi: StrategicPoi; district: number; x: number; y: number }

export interface Building {
  poi?: StrategicPoi;
  poiActivated?: boolean;
  poiRewarded?: boolean;
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  kind: BuildingKind;
  destroyed: boolean;
  collapseTimer: number;
  hitFlash: number;
  ramCooldown: number;
  bounty: number;
  seed: number;
}

export interface DangerZone {
  id: number;
  kind: 'airstrike' | 'laser_sweep' | 'mech_slam';
  x: number;
  y: number;
  radius: number;
  angle: number;
  length: number;
  charge: number;
  maxCharge: number;
  damage: number;
  activeTimer: number;
  fired: boolean;
  sweepSpeed?: number;
  sourceEnemyId?: number;
}

export interface AmbientCarrier {
  id: number;
  kind: 'heavy' | 'light';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  phase: number;
  route: number;
  distance: number;
  speed: number;
}

export interface GroundDecal {
  id: number;
  x: number;
  y: number;
  radius: number;
  angle: number;
  kind: 'crater' | 'scorch';
}

export interface WreckageChunk {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  angle: number;
  vAngle: number;
  size: number;
  scale: 'small' | 'medium' | 'boss' | 'friendly';
  shape: 'plate' | 'turret' | 'wheel' | 'wing' | 'limb' | 'pod_shard' | 'head_jaw';
  color: string;
  trimColor: string;
  smokeTrail: boolean;
  ttl: number;
  maxTtl: number;
  /** Exact HD sprite key of the original dismantled unit or articulated rig part */
  spriteKey?: string;
  /** Optional normalized source UV crop [0..1] when fracturing a single HD sprite into real pieces */
  crop?: { u: number; v: number; uw: number; vh: number };
  /** Rendered world dimensions matching the original sprite's proportions */
  drawW?: number;
  drawH?: number;
  /** 0 = intact articulated sub-part (arm/gatling/turret/foot); 1..4 = jagged torn-metal clip variant */
  fractureVariant?: number;
  /** Initial molten-edge glow [0..1] along fractured armor seams */
  burnGlow?: number;
}

export interface LootPickup {
  id: number;
  kind: 'coin' | 'repair_orb';
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  value: number;
  age: number;
  magnetDelay: number;
  collected: boolean;
}

export interface DyingBossState {
  boss: Enemy;
  elapsed: number;
  duration: number;
  nextBlastAt: number;
  shattered: boolean;
  lootSpawned: boolean;
}

export interface BossComponent {
  key: BossPartKey;
  label: string;
  offsetX: number;
  offsetY: number;
  radius: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  hitFlash: number;
  aimAngle?: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  bodyAngle?: number;
  animPhase?: number;
  chargeTimer?: number;
  maxCharge?: number;
  specialCooldown?: number;
  shieldAura?: number;
  elite?: boolean;
  radius: number;
  hp: number;
  maxHp: number;
  fireCooldown: number;
  recoil: number;
  hitFlash: number;
  slowTimer: number;
  vulnerableTimer?: number;
  thermiteBurst?: number;
  burnTimer: number;
  burnDps: number;
  bounty: number;
  bossPhase?: number;
  bossName?: string;
  bossArchetype?: BossArchetype;
  bossTier?: BossTier;
  bossParts?: BossComponent[];
  /** Boom Truck 3-stage charge state machine (approach -> lock -> charge) */
  boomState?: 'approach' | 'lock' | 'charge';
  boomLockAngle?: number;
  boomStateTimer?: number;
  /** D5+ Prism Tank focus mark timers */
  prismMarkCooldown?: number;
  prismMarkCharge?: number;
  prismMarkTargetSegId?: number;
  /** Boss combat elapsed seconds & overtime strategic bombing timer */
  bossAliveSec?: number;
  bossOvertimeWarned?: boolean;
  bossOvertimeTimer?: number;
  /** Boss cinematic entrance animation countdown (descent / orbital drop) */
  introTimer?: number;
  introDuration?: number;
  introLanded?: boolean;
  /** Formation ownership and deterministic flanking position */
  escortBossId?: number;
  escortSlot?: number;
  /** Opening-wave membership for encounter rewards */
  isFirstEscortWave?: boolean;
  /** Per-enemy ram contact cooldown (0.22s) preventing 60fps head-ram instakill */
  ramCooldown?: number;
  /** Deterministic attack volley counter (replaces time-based modulo) */
  attackSequence?: number;
  /** Regular unit retreating off-map when Boss arrives (grants no rewards) */
  retreating?: boolean;
  /** Pending telegraphed energy beam lock */
  beamChargeTimer?: number;
  beamLockX?: number;
  beamLockY?: number;
  /** Kaiju Mech rapid-fire rotary gatling sustained burst state */
  gatlingBurstLeft?: number;
  gatlingShotTimer?: number;
  gatlingShotDamage?: number;
  /** Lightweight popcorn swarm squadron member (low HP, conserved DPS, sweeping V-formation!) */
  swarm?: boolean;
  /** Elapsed flight age (s) for swarm air-wing entry DR (0.50s) & active pass lifetime (3.2s) */
  airAge?: number;
  /** Remaining firing volleys allowed during a single swarm air-wing strafe pass */
  swarmShotsLeft?: number;
  /** Remaining straight-pass seconds for synchronized V-wing strafing runs */
  formationPassTimer?: number;
  /** Rooted / locked hover stance timer (Alien Broodmother egg-spawning stance / Cyber Matrix laser lock) */
  bossRootTimer?: number;
  bossRootDuration?: number;
  /** Burst lunge / Iaido dash movement state (Alien Colossus pounce / Cyber Arbiter plasma dash) */
  bossDashTimer?: number;
  bossDashAngle?: number;
  bossDashSpeed?: number;
  /** Post-lunge heavy recovery window */
  bossStaggerTimer?: number;
}

export interface Projectile {
  id: number;
  fromPlayer: boolean;
  color: CoreColor;
  kind: 'shell' | 'bullet' | 'flame' | 'plasma' | 'enemy_shell' | 'enemy_missile';
  /** True for dense 3+ parallel enemy volleys to use eye-comfortable non-glare AP silhouettes */
  denseVolley?: boolean;
  /** True for swarm air-wing strafe shots (counted against dedicated 12-bullet swarm cap) */
  swarmAirShot?: boolean;
  structureMult?: number;
  arcDamage?: number;
  burnDps?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  splashRadius: number;
  pierceLeft: number;
  hitEnemyIds?: number[];
  ttl: number;
  maxTtl: number;
}

export interface BeamFx {
  emp?: boolean;
  playerLaser?: boolean;
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: CoreColor;
  width: number;
  ttl: number;
  maxTtl: number;
}

export interface VfxBurst {
  effect?: 'acid' | 'poi';
  id: number;
  kind: 'explosion' | 'merge' | 'rubble' | 'heal' | 'shield' | 'shockwave' | 'floating_text';
  x: number;
  y: number;
  radius: number;
  color: string;
  ttl: number;
  maxTtl: number;
  text?: string;
}

export interface RitualParticipant {
  id?: number;
  x: number;
  y: number;
  color: CoreColor;
  tier: CoreTier;
  radius: number;
  spineDistance?: number;
  angle?: number;
  turretAngle?: number;
  isIncoming?: boolean;
}

export interface CoreRitualFx {
  id: number;
  kind: 'insert' | 'upgrade' | 'mix';
  targetSegmentId: number;
  x: number;
  y: number;
  spineAngle: number;
  centerDistance: number;
  resultColor: CoreColor;
  resultTier: CoreTier;
  chainDepth: number;
  elapsed: number;
  delay: number;
  convergeDuration: number;
  totalDuration: number;
  burstFired: boolean;
  participants: RitualParticipant[];
  label?: string;
}

export interface CoreEventMap {
  [event: string]: unknown;
  'run:started': { seed: number };
  'run:gameover': { score: number; district: number };
  'district:cleared': { district: number; score: number };
  'boss:spawned': { district: number; bossId: number; name: string; archetype?: BossArchetype; tier?: BossTier };
  'boss:dying': { district: number; bossId: number; archetype?: BossArchetype; x: number; y: number };
  'boss:part_destroyed': { bossId: number; part: BossPartKey; x: number; y: number };
  'boss:enraged': { district: number; bossId: number };
  'elite:spawned': { kind: 'heavy_mech' | 'prism_tank'; name: string; x: number; y: number };
  'core:picked_up': { color: CoreColor; tier: CoreTier; source: DragState['source'] };
  'core:slot_hovered': { index: number; kind: MergePreview['kind'] };
  'core:inserted': { index: number; segmentId?: number; color: CoreColor; tier: CoreTier; x: number; y: number; fromX?: number; fromY?: number; mergedImmediately?: boolean };
  'core:merged': { chainDepth: number; segmentId?: number; color: CoreColor; tier: CoreTier; x: number; y: number; participants?: RitualParticipant[] };
  'core:mixed': { chainDepth?: number; segmentId?: number; color: CoreColor; tier: CoreTier; sources?: [PrimaryColor, PrimaryColor]; x: number; y: number; participants?: RitualParticipant[] };
  'core:mix_unlocked': { district: number };
  'segment:destroyed': { id: number; index: number; x: number; y: number; color?: CoreColor; tier?: CoreTier };
  'serpent:collapsing': { x: number; y: number };
  'enemy:dismantled': { kind: EnemyKind; scale: 'small' | 'medium' | 'boss'; x: number; y: number };
  'loot:collected': { kind: LootPickup['kind']; value: number; x: number; y: number };
  'segment:ejected': { id: number; color: CoreColor; tier: CoreTier; x: number; y: number };
  'segment:healed': { id: number; amount: number; hp: number };
  'head:breath': { x: number; y: number; angle: number };
  'weapon:fired': { segmentId: number; color: CoreColor; kind: Projectile['kind']; x: number; y: number };
  'building:destroyed': { id: number; kind: BuildingKind | 'core_vault' | 'prism_spire'; bounty: number; x: number; y: number };
  'building:rammed': { id: number; damage: number; bounty: number; x: number; y: number };
  'enemy:killed': { id: number; kind: EnemyKind; bounty: number; x: number; y: number };
  'poi:activated': PoiEvent;
  'poi:destroyed': PoiEvent;
  'airdrop:quick_dock': { count: number };
  'serpent:overdrive': { duration: number; fireRateMult: number };
  'airdrop:spawned': Pick<AirdropCore, 'id' | 'color' | 'tier' | 'source' | 'rewardBatchId' | 'x' | 'y'>;
  'airdrop:caught': Pick<AirdropCore, 'id' | 'color' | 'tier' | 'source' | 'rewardBatchId'>;
  'raid:air_wing': { count: number; source: 'district' | 'carrier'; x: number; y: number };
  'enemy:beam_charge': { enemyId: number; x: number; y: number };
  'enemy:boom_lock': { enemyId: number; x: number; y: number };
  'segment:shield_break': { id: number; x: number; y: number; blueCapacity?: number };
  'serpent:milestone': { length: number };
  'biome:pulse': { theme: ThemeId; kind: 'thermal' | 'boost' | 'bio_shield'; x: number; y: number };
  'control:changed': { mode: ControlMode };
  'theme:changed': { theme: ThemeId; trial: boolean };
  'upgrade:purchased': { key: UpgradeKey; level: number; cost: number };
  'score:changed': { score: number; delta: number };
}
