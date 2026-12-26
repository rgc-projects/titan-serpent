import { BIOME_FACTIONS, bossRig } from '../data/factions';
import type { Building, BossPartKey, CoreColor, CoreTier, Enemy, LootPickup, ThemeId, WreckageChunk } from '../types';
import type { SerpentSystem } from './SerpentSystem';

const UNIT_PALETTE: Record<string, [string, string]> = {
  humvee: ['#5d6b47', '#cbd5e1'],
  tank: ['#4b5a3d', '#94a3b8'],
  turret: ['#64748b', '#f59e0b'],
  chopper: ['#475569', '#94a3b8'],
  fighter_jet: ['#475569', '#38bdf8'],
  boom_truck: ['#b91c1c', '#facc15'],
  scout_mech: ['#64748b', '#fb923c'],
  medium_mech: ['#475569', '#f59e0b'],
  heavy_mech: ['#991b1b', '#facc15'],
  prism_tank: ['#1e3a5f', '#38bdf8'],
  sky_frigate: ['#334155', '#38bdf8'],
  assault_corvette: ['#3b2f4a', '#c084fc'],
  dreadnought: ['#991b1b', '#f59e0b'],
  helicarrier: ['#475569', '#38bdf8'],
  kaiju_mech: ['#b91c1c', '#facc15'],
  cyber_matrix: ['#1e2959', '#38e8ff'],
  cyber_arbiter: ['#26234e', '#f454d8'],
  alien_broodmother: ['#581c87', '#4ade80'],
  alien_colossus: ['#7f1d45', '#4ade80'],
};

const POD_COLORS: Record<CoreColor, [string, string]> = {
  red: ['#dc2626', '#fca5a5'],
  yellow: ['#eab308', '#fef08a'],
  blue: ['#2563eb', '#93c5fd'],
  orange: ['#ea580c', '#fdba74'],
  green: ['#16a34a', '#86efac'],
  purple: ['#9333ea', '#e9d5ff'],
};

const POD_SPRITE_KEYS: Record<CoreColor, string> = {
  red: 'hd_pod_red',
  yellow: 'hd_pod_yellow',
  blue: 'hd_pod_blue_shield',
  orange: 'hd_pod_orange',
  green: 'hd_pod_green_repair',
  purple: 'hd_pod_purple',
};

const TURRET_SPRITE_KEYS: Partial<Record<CoreColor, string>> = {
  red: 'hd_turret_red',
  yellow: 'hd_turret_yellow',
  orange: 'hd_turret_orange',
  purple: 'hd_turret_purple',
};

function resolveSkinPodKey(skin: ThemeId, color: CoreColor): string {
  if (skin === 'industrial') return POD_SPRITE_KEYS[color] ?? 'hd_pod_red';
  return `hd_pod_${skin}_${color}`;
}

function resolveSkinTurretKey(skin: ThemeId, color: CoreColor): string | undefined {
  if (!TURRET_SPRITE_KEYS[color]) return undefined;
  if (skin === 'industrial') return TURRET_SPRITE_KEYS[color];
  return `hd_turret_${skin}_${color}`;
}

interface KaijuRigSpec {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly partKey?: BossPartKey;
}

const KAIJU_FULL_W = 824;
const KAIJU_FULL_H = 809;
const KAIJU_RIG_H = 236;
const KAIJU_RIG_W = KAIJU_RIG_H * (KAIJU_FULL_W / KAIJU_FULL_H);

/** Pixel-exact Kaiju Mech 10-part articulated cutout rig manifest (mirrors KaijuMechRigRenderer.ts) */
const KAIJU_RIG_SPECS: readonly KaijuRigSpec[] = [
  { key: 'hd_kaiju_head', x: 0.41141, y: 0.18912, w: 0.18204, h: 0.24351 },
  { key: 'hd_kaiju_pod_l', x: 0.17840, y: 0.00000, w: 0.16019, h: 0.19901, partKey: 'missile_rack' },
  { key: 'hd_kaiju_pod_r', x: 0.66262, y: 0.00000, w: 0.16505, h: 0.19901, partKey: 'missile_rack' },
  { key: 'hd_kaiju_leg_l', x: 0.25850, y: 0.46354, w: 0.19660, h: 0.35970 },
  { key: 'hd_kaiju_leg_r', x: 0.54490, y: 0.46354, w: 0.19782, h: 0.35970 },
  { key: 'hd_kaiju_shoulder_l', x: 0.07767, y: 0.16069, w: 0.23058, h: 0.36959, partKey: 'right_gatling' },
  { key: 'hd_kaiju_forearm_gatling', x: 0.00000, y: 0.36836, w: 0.25728, h: 0.63164, partKey: 'right_gatling' },
  { key: 'hd_kaiju_shoulder_r', x: 0.69296, y: 0.16069, w: 0.23544, h: 0.37454, partKey: 'left_claw' },
  { key: 'hd_kaiju_forearm_claw', x: 0.74879, y: 0.40791, w: 0.25121, h: 0.52534, partKey: 'left_claw' },
];

const KAIJU_TORSO_SPEC = { key: 'hd_kaiju_torso', x: 0.22330, y: 0.01483, w: 0.55461, h: 0.67244 };

interface SliceRegion {
  u: number;
  v: number;
  uw: number;
  vh: number;
}

function buildGridRegions(cols: number, rows: number): SliceRegion[] {
  const out: SliceRegion[] = [];
  const uw = 1 / cols;
  const vh = 1 / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      out.push({ u: c * uw, v: r * vh, uw, vh });
    }
  }
  return out;
}

const HELICARRIER_REGIONS: readonly SliceRegion[] = [
  // 4 giant circular turbine nacelles (rear-L, rear-R, front-L, front-R)
  { u: 0.00, v: 0.12, uw: 0.33, vh: 0.31 },
  { u: 0.67, v: 0.12, uw: 0.33, vh: 0.31 },
  { u: 0.00, v: 0.47, uw: 0.33, vh: 0.31 },
  { u: 0.67, v: 0.47, uw: 0.33, vh: 0.31 },
  // Stern twin thrusters & aft flight deck
  { u: 0.25, v: 0.00, uw: 0.25, vh: 0.24 },
  { u: 0.50, v: 0.00, uw: 0.25, vh: 0.24 },
  // Mid flight deck & command bridge superstructure
  { u: 0.25, v: 0.24, uw: 0.25, vh: 0.24 },
  { u: 0.50, v: 0.24, uw: 0.25, vh: 0.24 },
  { u: 0.25, v: 0.48, uw: 0.25, vh: 0.24 },
  { u: 0.50, v: 0.48, uw: 0.25, vh: 0.24 },
  // Forward armored prow & bow particle emitter
  { u: 0.24, v: 0.72, uw: 0.26, vh: 0.28 },
  { u: 0.50, v: 0.72, uw: 0.26, vh: 0.28 },
  // Side armor ribs & wing struts
  { u: 0.04, v: 0.38, uw: 0.24, vh: 0.16 },
  { u: 0.72, v: 0.38, uw: 0.24, vh: 0.16 },
  { u: 0.12, v: 0.72, uw: 0.22, vh: 0.20 },
  { u: 0.66, v: 0.72, uw: 0.22, vh: 0.20 },
];

function pushWreckage(outWreckage: WreckageChunk[], chunk: WreckageChunk): void {
  if (outWreckage.length >= 130) outWreckage.shift();
  outWreckage.push(chunk);
}

function rotateLocal(lx: number, ly: number, rot: number): { wx: number; wy: number } {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return { wx: lx * c - ly * s, wy: lx * s + ly * c };
}

function spawnWholeSpritePart(
  outWreckage: WreckageChunk[],
  allocId: () => number,
  opts: {
    cx: number;
    cy: number;
    localX: number;
    localY: number;
    rot: number;
    spriteKey: string;
    drawW: number;
    drawH: number;
    scale: WreckageChunk['scale'];
    shape: WreckageChunk['shape'];
    color: string;
    trimColor: string;
    speed: number;
    vz: number;
    z?: number;
    ttl: number;
    smokeTrail?: boolean;
  },
): void {
  const id = allocId();
  const { wx, wy } = rotateLocal(opts.localX, opts.localY, opts.rot);
  const outAng = Math.hypot(wx, wy) > 2
    ? Math.atan2(wy, wx) + (((id * 17) % 100) / 100 - 0.5) * 0.45
    : ((id * 2.39996) % (Math.PI * 2));
  const spd = opts.speed * (0.72 + ((id * 31) % 60) / 100);
  pushWreckage(outWreckage, {
    id,
    x: opts.cx + wx,
    y: opts.cy + wy,
    vx: Math.cos(outAng) * spd,
    vy: Math.sin(outAng) * spd,
    z: opts.z ?? 14,
    vz: opts.vz * (0.82 + ((id * 19) % 36) / 100),
    angle: opts.rot,
    vAngle: (id % 2 === 0 ? 1 : -1) * (3.8 + (id % 5) * 1.45),
    size: Math.max(opts.drawW, opts.drawH) * 0.55,
    scale: opts.scale,
    shape: opts.shape,
    color: opts.color,
    trimColor: opts.trimColor,
    smokeTrail: opts.smokeTrail ?? opts.scale !== 'small',
    ttl: opts.ttl,
    maxTtl: opts.ttl,
    spriteKey: opts.spriteKey,
    drawW: opts.drawW,
    drawH: opts.drawH,
    fractureVariant: 0,
    burnGlow: 0.72,
  });
}

function spawnSpriteSlices(
  outWreckage: WreckageChunk[],
  allocId: () => number,
  opts: {
    cx: number;
    cy: number;
    rot: number;
    spriteKey: string;
    fullW: number;
    fullH: number;
    regions: readonly SliceRegion[];
    scale: WreckageChunk['scale'];
    shape: WreckageChunk['shape'];
    color: string;
    trimColor: string;
    baseSpeed: number;
    baseVz: number;
    baseZ?: number;
    baseTtl: number;
    localOffsetX?: number;
    localOffsetY?: number;
  },
): void {
  const offX = opts.localOffsetX ?? 0;
  const offY = opts.localOffsetY ?? 0;
  for (let i = 0; i < opts.regions.length; i += 1) {
    const reg = opts.regions[i];
    const id = allocId();
    // Place each fractured piece at its exact pixel-matched offset on the original sprite!
    const lx = offX + (reg.u + reg.uw * 0.5 - 0.5) * opts.fullW;
    const ly = offY + (reg.v + reg.vh * 0.5 - 0.5) * opts.fullH;
    const { wx, wy } = rotateLocal(lx, ly, opts.rot);
    const outAng = Math.hypot(wx, wy) > 2
      ? Math.atan2(wy, wx) + (((id * 23) % 100) / 100 - 0.5) * 0.42
      : ((i / Math.max(1, opts.regions.length)) * Math.PI * 2);
    const spd = opts.baseSpeed * (0.58 + ((id * 37) % 80) / 100);
    const dw = Math.max(14, reg.uw * opts.fullW * 1.12);
    const dh = Math.max(14, reg.vh * opts.fullH * 1.12);
    const ttl = opts.baseTtl * (0.80 + ((id * 19) % 42) / 100);
    pushWreckage(outWreckage, {
      id,
      x: opts.cx + wx,
      y: opts.cy + wy,
      vx: Math.cos(outAng) * spd,
      vy: Math.sin(outAng) * spd,
      z: (opts.baseZ ?? 10) + (i % 3) * 6,
      vz: opts.baseVz * (0.72 + (i % 4) * 0.15),
      angle: opts.rot,
      vAngle: (i % 2 === 0 ? 1 : -1) * (4.2 + (i % 5) * 1.65),
      size: Math.max(dw, dh) * 0.55,
      scale: opts.scale,
      shape: opts.shape,
      color: i % 3 === 0 ? opts.trimColor : opts.color,
      trimColor: i % 3 === 0 ? opts.color : opts.trimColor,
      smokeTrail: opts.scale !== 'small' || i < 2,
      ttl,
      maxTtl: ttl,
      spriteKey: opts.spriteKey,
      crop: { u: reg.u, v: reg.v, uw: reg.uw, vh: reg.vh },
      drawW: dw,
      drawH: dh,
      fractureVariant: 1 + (i % 4),
      burnGlow: 1.0,
    });
  }
}

export function classifyEnemyDismantleScale(enemy: Pick<Enemy, 'kind' | 'elite'>): 'small' | 'medium' | 'boss' {
  if (enemy.kind === 'boss') return 'boss';
  if (
    enemy.elite
    || enemy.kind === 'tank'
    || enemy.kind === 'chopper'
    || enemy.kind === 'medium_mech'
    || enemy.kind === 'sky_frigate'
    || enemy.kind === 'assault_corvette'
  ) {
    return 'medium';
  }
  return 'small';
}

interface ModularPartSpec {
  readonly key: string;
  readonly lx: number;
  readonly ly: number;
  readonly drawW: number;
  readonly drawH: number;
  readonly partKey?: BossPartKey;
}

const MODULAR_BOSS_PARTS: Partial<Record<import('../types').BossRig, { core: { key: string; w: number; h: number }; parts: readonly ModularPartSpec[] }>> = {
  alien_broodmother: {
    core: { key: 'hd_alien_hive_thorax', w: 175, h: 186 },
    parts: [
      { key: 'hd_alien_hive_sac', lx: -78, ly: 12, drawW: 84, drawH: 98, partKey: 'sac_left' },
      { key: 'hd_alien_hive_sac', lx: 78, ly: 12, drawW: 84, drawH: 98, partKey: 'sac_right' },
      { key: 'hd_alien_hive_tail', lx: 0, ly: -102, drawW: 64, drawH: 128, partKey: 'stinger_tail' },
      { key: 'hd_alien_hive_jaw', lx: -34, ly: 76, drawW: 66, drawH: 82 },
      { key: 'hd_alien_hive_jaw', lx: 34, ly: 76, drawW: 66, drawH: 82 },
      { key: 'hd_alien_leg_femur', lx: -90, ly: 64, drawW: 88, drawH: 28 },
      { key: 'hd_alien_leg_tibia', lx: -136, ly: 86, drawW: 94, drawH: 28 },
      { key: 'hd_alien_leg_femur', lx: 90, ly: 64, drawW: 88, drawH: 28 },
      { key: 'hd_alien_leg_tibia', lx: 136, ly: 86, drawW: 94, drawH: 28 },
      { key: 'hd_alien_leg_femur', lx: -96, ly: -52, drawW: 88, drawH: 28 },
      { key: 'hd_alien_leg_tibia', lx: 128, ly: -82, drawW: 94, drawH: 28 },
    ],
  },
  alien_colossus: {
    core: { key: 'hd_alien_rex_torso', w: 158, h: 152 },
    parts: [
      { key: 'hd_alien_rex_scythe', lx: 74, ly: 42, drawW: 112, drawH: 146, partKey: 'left_claw' },
      { key: 'hd_alien_rex_scythe', lx: -74, ly: 42, drawW: 112, drawH: 146, partKey: 'right_gatling' },
      { key: 'hd_alien_rex_crest', lx: -48, ly: -56, drawW: 86, drawH: 94, partKey: 'missile_rack' },
      { key: 'hd_alien_rex_crest', lx: 48, ly: -56, drawW: 86, drawH: 94, partKey: 'missile_rack' },
      { key: 'hd_alien_rex_head', lx: 0, ly: 26, drawW: 78, drawH: 86 },
      { key: 'hd_alien_leg_femur', lx: -74, ly: -40, drawW: 72, drawH: 24 },
      { key: 'hd_alien_leg_tibia', lx: 74, ly: -40, drawW: 76, drawH: 24 },
    ],
  },
  cyber_matrix: {
    core: { key: 'hd_cyber_matrix_core', w: 152, h: 152 },
    parts: [
      { key: 'hd_cyber_matrix_wing', lx: -76, ly: 48, drawW: 72, drawH: 94, partKey: 'wing_fl' },
      { key: 'hd_cyber_matrix_wing', lx: 76, ly: 48, drawW: 72, drawH: 94, partKey: 'wing_fr' },
      { key: 'hd_cyber_matrix_wing', lx: -72, ly: -58, drawW: 72, drawH: 94, partKey: 'wing_rl' },
      { key: 'hd_cyber_matrix_wing', lx: 72, ly: -58, drawW: 72, drawH: 94, partKey: 'wing_rl' },
      { key: 'hd_cyber_matrix_bay', lx: 0, ly: -76, drawW: 78, drawH: 86, partKey: 'wing_rl' },
      { key: 'hd_cyber_matrix_turret', lx: -58, ly: 20, drawW: 60, drawH: 74 },
      { key: 'hd_cyber_matrix_turret', lx: 58, ly: 20, drawW: 60, drawH: 74 },
      { key: 'hd_cyber_leg_femur', lx: -96, ly: 82, drawW: 92, drawH: 30 },
      { key: 'hd_cyber_leg_tibia', lx: 132, ly: 102, drawW: 96, drawH: 30 },
      { key: 'hd_cyber_leg_femur', lx: -96, ly: -82, drawW: 92, drawH: 30 },
      { key: 'hd_cyber_leg_tibia', lx: 132, ly: -102, drawW: 96, drawH: 30 },
    ],
  },
  cyber_arbiter: {
    core: { key: 'hd_cyber_arb_torso', w: 152, h: 140 },
    parts: [
      { key: 'hd_cyber_arb_katana', lx: 62, ly: 44, drawW: 64, drawH: 182, partKey: 'left_claw' },
      { key: 'hd_cyber_arb_lance', lx: -62, ly: 52, drawW: 62, drawH: 162, partKey: 'right_gatling' },
      { key: 'hd_cyber_arb_funnel', lx: -84, ly: -46, drawW: 48, drawH: 66, partKey: 'missile_rack' },
      { key: 'hd_cyber_arb_funnel', lx: 84, ly: -46, drawW: 48, drawH: 66, partKey: 'missile_rack' },
      { key: 'hd_cyber_arb_funnel', lx: -102, ly: 14, drawW: 48, drawH: 66, partKey: 'missile_rack' },
      { key: 'hd_cyber_arb_funnel', lx: 102, ly: 14, drawW: 48, drawH: 66, partKey: 'missile_rack' },
      { key: 'hd_cyber_arb_head', lx: 0, ly: 16, drawW: 76, drawH: 82 },
      { key: 'hd_cyber_arb_leg', lx: -30, ly: 48, drawW: 46, drawH: 74 },
      { key: 'hd_cyber_arb_leg', lx: 30, ly: 48, drawW: 46, drawH: 74 },
    ],
  },
};

/** Mid-fight Boss module break: detaches the ACTUAL painted HD arm / egg-sac / prism wing / katana / turbine! */
export function spawnBossPartDetach(
  boss: Enemy,
  partKey: BossPartKey,
  worldX: number,
  worldY: number,
  allocId: () => number,
  outWreckage: WreckageChunk[],
): void {
  const arch = bossRig(boss.bossArchetype);
  const [primary, trim] = UNIT_PALETTE[arch] ?? ['#991b1b', '#facc15'];
  const rot = boss.angle - Math.PI / 2;

  const modular = MODULAR_BOSS_PARTS[arch];
  if (modular) {
    const matched = modular.parts.filter((p) => p.partKey === partKey);
    if (matched.length > 0) {
      for (const spec of matched) {
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: boss.x,
          cy: boss.y,
          localX: spec.lx,
          localY: spec.ly,
          rot,
          spriteKey: spec.key,
          drawW: spec.drawW,
          drawH: spec.drawH,
          scale: 'boss',
          shape: 'limb',
          color: primary,
          trimColor: trim,
          speed: 225,
          vz: 245,
          z: 24,
          ttl: 1.65,
          smokeTrail: true,
        });
      }
      return;
    }
    spawnSpriteSlices(outWreckage, allocId, {
      cx: worldX,
      cy: worldY,
      rot,
      spriteKey: modular.core.key,
      fullW: modular.core.w,
      fullH: modular.core.h,
      regions: buildGridRegions(2, 2),
      scale: 'boss',
      shape: 'plate',
      color: primary,
      trimColor: trim,
      baseSpeed: 205,
      baseVz: 230,
      baseZ: 20,
      baseTtl: 1.55,
    });
    return;
  }

  if (arch === 'kaiju_mech') {
    const matched = KAIJU_RIG_SPECS.filter((p) => p.partKey === partKey);
    if (matched.length > 0) {
      for (const spec of matched) {
        const lx = (spec.x + spec.w * 0.5 - 0.5) * KAIJU_RIG_W;
        const ly = (spec.y + spec.h * 0.5 - 0.48) * KAIJU_RIG_H;
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: boss.x,
          cy: boss.y,
          localX: lx,
          localY: ly,
          rot,
          spriteKey: spec.key,
          drawW: spec.w * KAIJU_RIG_W,
          drawH: spec.h * KAIJU_RIG_H,
          scale: 'boss',
          shape: 'limb',
          color: primary,
          trimColor: trim,
          speed: 225,
          vz: 245,
          z: 22,
          ttl: 1.65,
          smokeTrail: true,
        });
      }
      return;
    }
  }

  if (arch === 'helicarrier') {
    const region: SliceRegion = partKey === 'turbine_fl'
      ? { u: 0.0, v: 0.46, uw: 0.34, vh: 0.33 }
      : partKey === 'turbine_fr'
        ? { u: 0.66, v: 0.46, uw: 0.34, vh: 0.33 }
        : partKey === 'flight_deck'
          ? { u: 0.28, v: 0.30, uw: 0.44, vh: 0.34 }
          : { u: 0.30, v: 0.72, uw: 0.40, vh: 0.28 };
    spawnSpriteSlices(outWreckage, allocId, {
      cx: worldX,
      cy: worldY,
      rot,
      spriteKey: 'hd_boss_helicarrier',
      fullW: 328,
      fullH: 384,
      regions: [region],
      scale: 'boss',
      shape: 'wing',
      color: primary,
      trimColor: trim,
      baseSpeed: 195,
      baseVz: 225,
      baseZ: 28,
      baseTtl: 1.55,
    });
    return;
  }

  // Dreadnought mid-fight module shear
  const region: SliceRegion = partKey === 'cannon'
    ? { u: 0.12, v: 0.60, uw: 0.76, vh: 0.34 }
    : partKey === 'reactor'
      ? { u: 0.16, v: 0.02, uw: 0.68, vh: 0.28 }
      : { u: 0.08, v: 0.32, uw: 0.44, vh: 0.32 };
  spawnSpriteSlices(outWreckage, allocId, {
    cx: worldX,
    cy: worldY,
    rot,
    spriteKey: 'hd_boss_train',
    fullW: 150,
    fullH: 232,
    regions: [region],
    scale: 'boss',
    shape: 'turret',
    color: primary,
    trimColor: trim,
    baseSpeed: 185,
    baseVz: 215,
    baseZ: 18,
    baseTtl: 1.45,
  });
}

export function spawnEnemyDismantleChunks(
  enemy: Enemy,
  allocId: () => number,
  outWreckage: WreckageChunk[],
  outLoot: LootPickup[],
  district: number,
  theme: ThemeId = 'industrial',
): 'small' | 'medium' | 'boss' {
  const scale = classifyEnemyDismantleScale(enemy);
  const palKey = enemy.kind === 'boss' ? bossRig(enemy.bossArchetype) : enemy.kind;
  const [primary, trim] = UNIT_PALETTE[palKey] ?? ['#475569', '#cbd5e1'];
  const bodyAng = enemy.bodyAngle ?? enemy.angle;
  const faction = BIOME_FACTIONS[theme];
  const bodyKey = enemy.kind === 'boss' ? '' : faction.enemySprites[enemy.kind];
  const sub = faction.subSprites;

  if (enemy.kind === 'boss') {
    const arch = bossRig(enemy.bossArchetype);
    const rot = enemy.angle - Math.PI / 2;
    const modular = MODULAR_BOSS_PARTS[arch];
    if (modular) {
      // Detach ALL intact modular articulated HD limbs/wings/sacs + shatter the central core!
      const broken = new Set((enemy.bossParts ?? []).filter((p) => p.destroyed).map((p) => p.key));
      for (const spec of modular.parts) {
        if (spec.partKey && broken.has(spec.partKey)) continue;
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x,
          cy: enemy.y,
          localX: spec.lx,
          localY: spec.ly,
          rot,
          spriteKey: spec.key,
          drawW: spec.drawW,
          drawH: spec.drawH,
          scale: 'boss',
          shape: 'limb',
          color: primary,
          trimColor: trim,
          speed: 255,
          vz: 270,
          z: 24,
          ttl: 1.95,
          smokeTrail: true,
        });
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x,
        cy: enemy.y,
        rot,
        spriteKey: modular.core.key,
        fullW: modular.core.w,
        fullH: modular.core.h,
        regions: buildGridRegions(3, 3),
        scale: 'boss',
        shape: 'plate',
        color: primary,
        trimColor: trim,
        baseSpeed: 235,
        baseVz: 255,
        baseZ: 20,
        baseTtl: 1.9,
      });
      return 'boss';
    }
    if (arch === 'kaiju_mech') {
      // Detach ALL intact articulated HD puppet rig limbs/head/pods/legs directly from their exact rig coordinates!
      const broken = new Set((enemy.bossParts ?? []).filter((p) => p.destroyed).map((p) => p.key));
      for (const spec of KAIJU_RIG_SPECS) {
        if (spec.partKey && broken.has(spec.partKey)) continue;
        const lx = (spec.x + spec.w * 0.5 - 0.5) * KAIJU_RIG_W;
        const ly = (spec.y + spec.h * 0.5 - 0.48) * KAIJU_RIG_H;
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x,
          cy: enemy.y,
          localX: lx,
          localY: ly,
          rot,
          spriteKey: spec.key,
          drawW: spec.w * KAIJU_RIG_W,
          drawH: spec.h * KAIJU_RIG_H,
          scale: 'boss',
          shape: 'limb',
          color: primary,
          trimColor: trim,
          speed: 255,
          vz: 270,
          z: 24,
          ttl: 1.95,
          smokeTrail: true,
        });
      }
      // Fracture the massive armored chest torso (`hd_kaiju_torso`) into 6 torn armor plates!
      const torsoOffX = (KAIJU_TORSO_SPEC.x + KAIJU_TORSO_SPEC.w * 0.5 - 0.5) * KAIJU_RIG_W;
      const torsoOffY = (KAIJU_TORSO_SPEC.y + KAIJU_TORSO_SPEC.h * 0.5 - 0.48) * KAIJU_RIG_H;
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x,
        cy: enemy.y,
        rot,
        spriteKey: KAIJU_TORSO_SPEC.key,
        fullW: KAIJU_TORSO_SPEC.w * KAIJU_RIG_W,
        fullH: KAIJU_TORSO_SPEC.h * KAIJU_RIG_H,
        regions: buildGridRegions(3, 2),
        scale: 'boss',
        shape: 'plate',
        color: primary,
        trimColor: trim,
        baseSpeed: 235,
        baseVz: 250,
        baseZ: 26,
        baseTtl: 1.9,
        localOffsetX: torsoOffX,
        localOffsetY: torsoOffY,
      });
      // Always guarantee at least 15 giant Kaiju chunks even if all arms/pods were already blown off mid-fight!
      if (broken.size >= 2) {
        spawnSpriteSlices(outWreckage, allocId, {
          cx: enemy.x,
          cy: enemy.y,
          rot,
          spriteKey: KAIJU_TORSO_SPEC.key,
          fullW: KAIJU_TORSO_SPEC.w * KAIJU_RIG_W,
          fullH: KAIJU_TORSO_SPEC.h * KAIJU_RIG_H,
          regions: buildGridRegions(2, 2),
          scale: 'boss',
          shape: 'plate',
          color: trim,
          trimColor: primary,
          baseSpeed: 280,
          baseVz: 290,
          baseZ: 30,
          baseTtl: 1.75,
          localOffsetX: torsoOffX,
          localOffsetY: torsoOffY,
        });
      }
    } else if (arch === 'helicarrier') {
      // Shatter `hd_boss_helicarrier` into 16 pixel-calibrated turbines, flight deck, bridge & prow chunks!
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x,
        cy: enemy.y,
        rot,
        spriteKey: 'hd_boss_helicarrier',
        fullW: 328,
        fullH: 384,
        regions: HELICARRIER_REGIONS,
        scale: 'boss',
        shape: 'wing',
        color: primary,
        trimColor: trim,
        baseSpeed: 265,
        baseVz: 265,
        baseZ: 36,
        baseTtl: 1.95,
      });
    } else {
      // Dreadnought armored train: 16 heavy fortress plates, cannons & furnace reactors from `hd_boss_train`!
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x,
        cy: enemy.y,
        rot,
        spriteKey: 'hd_boss_train',
        fullW: 150,
        fullH: 232,
        regions: buildGridRegions(4, 4),
        scale: 'boss',
        shape: 'plate',
        color: primary,
        trimColor: trim,
        baseSpeed: 245,
        baseVz: 245,
        baseZ: 22,
        baseTtl: 1.9,
      });
    }
    return 'boss';
  }

  // Non-Boss units: EVERY enemy shatters into its exact original HD painted sub-parts & fractured sprite pieces!
  switch (enemy.kind) {
    case 'humvee':
      if (sub.humveeTurret) {
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x, cy: enemy.y, localX: -6, localY: 0, rot: enemy.angle,
          spriteKey: sub.humveeTurret, drawW: 48, drawH: 36,
          scale: 'small', shape: 'turret', color: trim, trimColor: primary, speed: 145, vz: 190, z: 12, ttl: 0.85,
        });
      } else if (sub.mobLeg) {
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: 0, localY: side * 14, rot: bodyAng + side * 1.4,
            spriteKey: sub.mobLeg, drawW: 24, drawH: 14,
            scale: 'small', shape: 'limb', color: trim, trimColor: primary, speed: 135, vz: 150, z: 8, ttl: 0.78,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: bodyAng, spriteKey: bodyKey, fullW: 58, fullH: 38,
        regions: buildGridRegions(2, 2), scale: 'small', shape: 'plate', color: primary, trimColor: trim,
        baseSpeed: 125, baseVz: 140, baseTtl: 0.78,
      });
      break;

    case 'turret':
      if (sub.turretGun) {
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x, cy: enemy.y, localX: 0, localY: 0, rot: enemy.angle,
          spriteKey: sub.turretGun, drawW: 66, drawH: 48,
          scale: 'small', shape: 'turret', color: trim, trimColor: primary, speed: 140, vz: 205, z: 14, ttl: 0.9,
        });
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: 0, spriteKey: bodyKey, fullW: 62, fullH: 62,
        regions: buildGridRegions(2, 2), scale: 'small', shape: 'plate', color: primary, trimColor: trim,
        baseSpeed: 118, baseVz: 135, baseTtl: 0.78,
      });
      break;

    case 'boom_truck':
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: bodyAng, spriteKey: bodyKey, fullW: 74, fullH: 48,
        regions: [
          { u: 0.0, v: 0.0, uw: 0.34, vh: 0.5 }, { u: 0.33, v: 0.0, uw: 0.34, vh: 0.5 }, { u: 0.66, v: 0.0, uw: 0.34, vh: 0.5 },
          { u: 0.0, v: 0.5, uw: 0.5, vh: 0.5 }, { u: 0.5, v: 0.5, uw: 0.5, vh: 0.5 },
        ],
        scale: 'small', shape: 'plate', color: primary, trimColor: trim, baseSpeed: 165, baseVz: 175, baseTtl: 0.84,
      });
      break;

    case 'fighter_jet':
      if (sub.mobWing) {
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: 0, localY: side * 14, rot: enemy.angle + side * 1.8,
            spriteKey: sub.mobWing, drawW: 48, drawH: 18,
            scale: 'small', shape: 'wing', color: trim, trimColor: primary, speed: 170, vz: 155, z: 26, ttl: 0.88,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 86, fullH: 72,
        regions: [
          { u: 0.52, v: 0.25, uw: 0.48, vh: 0.50 },
          { u: 0.0, v: 0.0, uw: 0.56, vh: 0.42 },
          { u: 0.0, v: 0.58, uw: 0.56, vh: 0.42 },
          { u: 0.0, v: 0.30, uw: 0.52, vh: 0.40 },
          { u: 0.36, v: 0.08, uw: 0.34, vh: 0.84 },
        ],
        scale: 'small', shape: 'wing', color: primary, trimColor: trim, baseSpeed: 175, baseVz: 160, baseZ: 28, baseTtl: 0.92,
      });
      break;

    case 'scout_mech':
      if (sub.mechFoot || sub.mobLeg) {
        const limbKey = sub.mechFoot ?? sub.mobLeg!;
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: -4, localY: side * 12, rot: bodyAng,
            spriteKey: limbKey, drawW: 22, drawH: 15,
            scale: 'small', shape: 'limb', color: trim, trimColor: primary, speed: 130, vz: 145, z: 8, ttl: 0.82,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 58, fullH: 58,
        regions: [
          { u: 0.0, v: 0.0, uw: 0.52, vh: 0.52 }, { u: 0.48, v: 0.0, uw: 0.52, vh: 0.52 },
          { u: 0.15, v: 0.48, uw: 0.70, vh: 0.52 },
        ],
        scale: 'small', shape: 'limb', color: primary, trimColor: trim, baseSpeed: 138, baseVz: 165, baseTtl: 0.85,
      });
      break;

    case 'tank':
      if (sub.tankTurret) {
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x, cy: enemy.y, localX: 0, localY: 0, rot: enemy.angle,
          spriteKey: sub.tankTurret, drawW: 68, drawH: 52,
          scale: 'medium', shape: 'turret', color: trim, trimColor: primary, speed: 165, vz: 255, z: 16, ttl: 1.32, smokeTrail: true,
        });
      } else if (sub.mobLeg) {
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: 0, localY: side * 18, rot: bodyAng + side * 1.5,
            spriteKey: sub.mobLeg, drawW: 28, drawH: 16,
            scale: 'medium', shape: 'limb', color: trim, trimColor: primary, speed: 150, vz: 170, z: 10, ttl: 1.1,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: bodyAng, spriteKey: bodyKey, fullW: 64, fullH: 48,
        regions: buildGridRegions(4, 2), scale: 'medium', shape: 'plate', color: primary, trimColor: trim,
        baseSpeed: 155, baseVz: 180, baseTtl: 1.18,
      });
      break;

    case 'medium_mech':
      if (sub.mechFoot || sub.mobLeg) {
        const limbKey = sub.mechFoot ?? sub.mobLeg!;
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: -5, localY: side * 16, rot: bodyAng,
            spriteKey: limbKey, drawW: 26, drawH: 19,
            scale: 'medium', shape: 'limb', color: trim, trimColor: primary, speed: 150, vz: 175, z: 10, ttl: 1.15,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 78, fullH: 78,
        regions: buildGridRegions(3, 2), scale: 'medium', shape: 'limb', color: primary, trimColor: trim,
        baseSpeed: 170, baseVz: 205, baseZ: 14, baseTtl: 1.24,
      });
      break;

    case 'heavy_mech':
      if (sub.mechFoot || sub.mobLeg) {
        const limbKey = sub.mechFoot ?? sub.mobLeg!;
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: -6, localY: side * 19, rot: bodyAng,
            spriteKey: limbKey, drawW: 32, drawH: 22,
            scale: 'medium', shape: 'limb', color: trim, trimColor: primary, speed: 165, vz: 185, z: 10, ttl: 1.3, smokeTrail: true,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 98, fullH: 98,
        regions: [
          { u: 0.0, v: 0.0, uw: 0.36, vh: 0.45 }, { u: 0.33, v: 0.0, uw: 0.34, vh: 0.45 }, { u: 0.64, v: 0.0, uw: 0.36, vh: 0.45 },
          { u: 0.0, v: 0.45, uw: 0.36, vh: 0.55 }, { u: 0.33, v: 0.45, uw: 0.34, vh: 0.55 }, { u: 0.64, v: 0.45, uw: 0.36, vh: 0.55 },
          { u: 0.25, v: 0.22, uw: 0.50, vh: 0.52 },
        ],
        scale: 'medium', shape: 'limb', color: primary, trimColor: trim,
        baseSpeed: 188, baseVz: 220, baseZ: 18, baseTtl: 1.38,
      });
      break;

    case 'prism_tank':
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 72, fullH: 68,
        regions: buildGridRegions(3, 3), scale: 'medium', shape: 'plate', color: primary, trimColor: trim,
        baseSpeed: 175, baseVz: 205, baseZ: 14, baseTtl: 1.28,
      });
      break;

    case 'chopper':
      if (sub.mobWing) {
        for (const side of [-1, 1]) {
          spawnWholeSpritePart(outWreckage, allocId, {
            cx: enemy.x, cy: enemy.y, localX: 0, localY: side * 16, rot: enemy.angle + side * 1.8,
            spriteKey: sub.mobWing, drawW: 54, drawH: 20,
            scale: 'medium', shape: 'wing', color: trim, trimColor: primary, speed: 175, vz: 185, z: 28, ttl: 1.2,
          });
        }
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 98, fullH: 98,
        regions: buildGridRegions(3, 3), scale: 'medium', shape: 'wing', color: primary, trimColor: trim,
        baseSpeed: 180, baseVz: 195, baseZ: 30, baseTtl: 1.26,
      });
      break;

    case 'sky_frigate':
      if (sub.frigateTurret) {
        spawnWholeSpritePart(outWreckage, allocId, {
          cx: enemy.x, cy: enemy.y, localX: 7, localY: 0, rot: enemy.angle,
          spriteKey: sub.frigateTurret, drawW: 54, drawH: 42,
          scale: 'medium', shape: 'turret', color: trim, trimColor: primary, speed: 185, vz: 240, z: 32, ttl: 1.38, smokeTrail: true,
        });
      }
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: bodyAng, spriteKey: bodyKey, fullW: 104, fullH: 82,
        regions: buildGridRegions(4, 2), scale: 'medium', shape: 'wing', color: primary, trimColor: trim,
        baseSpeed: 185, baseVz: 210, baseZ: 32, baseTtl: 1.36,
      });
      break;

    case 'assault_corvette':
      spawnSpriteSlices(outWreckage, allocId, {
        cx: enemy.x, cy: enemy.y, rot: enemy.angle, spriteKey: bodyKey, fullW: 88, fullH: 72,
        regions: buildGridRegions(3, 3), scale: 'medium', shape: 'wing', color: primary, trimColor: trim,
        baseSpeed: 190, baseVz: 200, baseZ: 30, baseTtl: 1.28,
      });
      break;
  }

  // Elite units spill a crisp burst of 4 bonus battlefield bounty coins!
  if (enemy.elite && !enemy.retreating) {
    spawnLootFountain(enemy.x, enemy.y, 4, 0, Math.max(4, 3 + Math.floor(district * 0.6)), allocId, outLoot);
  }

  return scale;
}

export function spawnBossLootPinata(
  x: number,
  y: number,
  district: number,
  allocId: () => number,
  outLoot: LootPickup[],
): void {
  const coinCount = 12;
  const perCoin = Math.max(5, Math.round((36 + district * 8) / coinCount));
  spawnLootFountain(x, y, coinCount, 3, perCoin, allocId, outLoot);
}

function spawnLootFountain(
  x: number,
  y: number,
  coinCount: number,
  repairCount: number,
  coinValue: number,
  allocId: () => number,
  outLoot: LootPickup[],
): void {
  const total = coinCount + repairCount;
  for (let i = 0; i < total; i += 1) {
    const id = allocId();
    const isRepair = i >= coinCount;
    const ang = (i / Math.max(1, total)) * Math.PI * 2 + ((id * 0.91) % 0.45);
    const spd = (isRepair ? 155 : 185) * (0.62 + ((id * 29) % 70) / 100);
    if (outLoot.length >= 48) outLoot.shift();
    outLoot.push({
      id,
      kind: isRepair ? 'repair_orb' : 'coin',
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      z: 18,
      vz: 220 + (i % 4) * 35,
      value: isRepair ? 14 : coinValue,
      age: 0,
      magnetDelay: 0.34 + (i % 6) * 0.075,
      collected: false,
    });
  }
}

export function spawnPoiDismantle(b: Building, allocId: () => number, out: WreckageChunk[]): void {
  if (!b.poi) return;
  const size = Math.max(b.w, b.h) * 1.08;
  spawnSpriteSlices(out, allocId, {
    cx: b.x, cy: b.y, rot: 0, spriteKey: `hd_poi_${b.poi}`,
    fullW: size, fullH: size, regions: buildGridRegions(3, 3),
    scale: 'friendly', shape: 'pod_shard', color: '#64748b', trimColor: b.poi === 'core_vault' ? '#ffc842' : '#c084fc',
    baseSpeed: 148, baseVz: 186, baseZ: 10, baseTtl: 1.55,
  });
}

export function spawnFriendlySegmentDismantle(
  x: number,
  y: number,
  color: CoreColor,
  tier: CoreTier,
  allocId: () => number,
  outWreckage: WreckageChunk[],
  angle = 0,
  skin: ThemeId = 'industrial',
): void {
  const [primary, trim] = POD_COLORS[color] ?? ['#64748b', '#cbd5e1'];
  const podSize = 48 + tier * 5;
  if (skin !== 'industrial') {
    spawnSpriteSlices(outWreckage, allocId, {
      cx: x, cy: y, rot: angle, spriteKey: `hd_chassis_${skin}`,
      fullW: podSize * 1.25, fullH: podSize * 1.4, regions: buildGridRegions(1, 2),
      scale: 'friendly', shape: 'pod_shard', color: primary, trimColor: trim,
      baseSpeed: 130, baseVz: 125, baseZ: 8, baseTtl: 1.15,
    });
  }
  const turretKey = resolveSkinTurretKey(skin, color);
  if (turretKey) {
    spawnWholeSpritePart(outWreckage, allocId, {
      cx: x, cy: y, localX: 0, localY: 0, rot: angle,
      spriteKey: turretKey, drawW: podSize, drawH: podSize,
      scale: 'friendly', shape: 'turret', color: trim, trimColor: primary,
      speed: 145 + tier * 20, vz: 215, z: 14, ttl: 1.05, smokeTrail: true,
    });
  }
  spawnSpriteSlices(outWreckage, allocId, {
    cx: x, cy: y, rot: angle,
    spriteKey: resolveSkinPodKey(skin, color),
    fullW: podSize, fullH: podSize,
    regions: buildGridRegions(2, 2),
    scale: 'friendly', shape: 'pod_shard', color: primary, trimColor: trim,
    baseSpeed: 135 + tier * 22, baseVz: 168, baseZ: 12, baseTtl: 0.96,
  });
}

export function spawnSerpentHeadDismantle(
  x: number,
  y: number,
  allocId: () => number,
  outWreckage: WreckageChunk[],
  theme: ThemeId = 'industrial',
  angle = 0,
): void {
  const headKey = theme === 'cyber'
    ? 'hd_head_cyber'
    : theme === 'alien'
      ? 'hd_head_alien'
      : 'hd_head_industrial';
  spawnSpriteSlices(outWreckage, allocId, {
    cx: x, cy: y, rot: angle,
    spriteKey: headKey,
    fullW: 96, fullH: 96,
    regions: buildGridRegions(3, 3),
    scale: 'boss', shape: 'head_jaw', color: '#b91c1c', trimColor: '#facc15',
    baseSpeed: 175, baseVz: 215, baseZ: 16, baseTtl: 1.38,
  });
}

export function stepWreckagePhysics(dt: number, wreckage: WreckageChunk[]): void {
  const gravity = 640;
  for (let i = wreckage.length - 1; i >= 0; i -= 1) {
    const w = wreckage[i];
    w.ttl -= dt;
    if (w.ttl <= 0) {
      wreckage.splice(i, 1);
      continue;
    }
    w.x += w.vx * dt;
    w.y += w.vy * dt;
    w.vz -= gravity * dt;
    w.z += w.vz * dt;
    if (w.z <= 0) {
      w.z = 0;
      if (Math.abs(w.vz) > 45) {
        w.vz = -w.vz * 0.36;
        w.vx *= 0.62;
        w.vy *= 0.62;
        w.vAngle *= 0.65;
      } else {
        w.vz = 0;
        const groundDrag = Math.exp(-6.5 * dt);
        w.vx *= groundDrag;
        w.vy *= groundDrag;
        w.vAngle *= groundDrag;
      }
    } else {
      const airDrag = Math.exp(-1.1 * dt);
      w.vx *= airDrag;
      w.vy *= airDrag;
    }
    w.angle += w.vAngle * dt;
  }
}

export function stepLootPickups(
  dt: number,
  loot: LootPickup[],
  serpent: SerpentSystem,
  onCollected: (item: LootPickup) => void,
): void {
  const gravity = 620;
  for (let i = loot.length - 1; i >= 0; i -= 1) {
    const item = loot[i];
    item.age += dt;
    if (item.age < item.magnetDelay) {
      item.x += item.vx * dt;
      item.y += item.vy * dt;
      item.vz -= gravity * dt;
      item.z += item.vz * dt;
      if (item.z < 0) {
        item.z = 0;
        item.vz = Math.abs(item.vz) * 0.42;
        item.vx *= 0.65;
        item.vy *= 0.65;
      }
    } else {
      // Smooth accelerating magnetic vacuum into serpent head!
      const dx = serpent.headX - item.x;
      const dy = serpent.headY - item.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const pullSpeed = Math.min(920, 340 + (item.age - item.magnetDelay) * 760);
      item.vx = (dx / d) * pullSpeed;
      item.vy = (dy / d) * pullSpeed;
      item.x += item.vx * dt;
      item.y += item.vy * dt;
      item.z = Math.max(0, item.z - 80 * dt);
      if (d <= serpent.headRadius + 24 || item.age >= 2.2) {
        item.collected = true;
        onCollected(item);
        loot.splice(i, 1);
      }
    }
  }
}
