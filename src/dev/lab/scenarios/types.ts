import type { SerpentId } from '../../../core/data/serpents';
import type { SegmentSeed } from '../../../core/systems/SerpentSystem';
import type { ControlMode, CoreColor, CoreTier, DifficultyTierId, EnemyKind, SandboxRules, ThemeId } from '../../../core/types';

export type LabTabId = 'serpent' | 'forge' | 'battlefield' | 'audio';
export type ViewportPresetId = 'fit' | 'landscape16_9' | 'portrait9_16' | 'phone430';

export interface OverlayFlags {
  spine: boolean;
  magnet: boolean;
  combat: boolean;
  hud: boolean;
}

export interface LabScenario {
  version: 1;
  id: string;
  name: string;
  description: string;
  seed: number;
  district: number;
  theme: ThemeId;
  serpent?: SerpentId;
  difficulty?: DifficultyTierId;
  upgradeLv?: number;
  controlMode?: ControlMode;
  chain: SegmentSeed[];
  rules: Required<SandboxRules>;
  arena: 'city' | 'empty';
  spawnBoss?: boolean;
  bossHpMult?: number;
  spawnDummy?: boolean;
  triggerOrbital?: 'single' | 'barrage';
  extraEnemies?: Array<{ kind: Exclude<EnemyKind, 'boss'>; dx: number; dy: number; hp?: number }>;
  airdrops?: Array<{ color: CoreColor; tier?: 1 | 2; dx: number; dy: number }>;
  pendingInsert?: { gap: number; color: CoreColor; tier: CoreTier };
}

export interface RitualTrackItem {
  id: number;
  kind: 'insert' | 'upgrade' | 'mix';
  resultColor: CoreColor;
  resultTier: CoreTier;
  chainDepth: number;
  startTick: number;
  burstTick: number | null;
  delay: number;
  convergeDuration: number;
  totalDuration: number;
  elapsed: number;
  burstFired: boolean;
  participantCount: number;
  label: string;
}

export interface LabTelemetry {
  fps: number;
  tick: number;
  elapsedSec: number;
  segments: number;
  enemies: number;
  projectiles: number;
  vfx: number;
  rituals: number;
  hitstopMs: number;
  trauma: number;
  liveDps: number;
  totalDamage: number;
}

export interface LabPreferences {
  tab: LabTabId;
  viewport: ViewportPresetId;
  overlays: OverlayFlags;
  timelineOpen: boolean;
  inspectorWidth: number;
  muted: boolean;
  lastScenarioId: string;
}
