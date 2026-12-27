import type { CoreColor, ThemeId } from '../types';

// Shared by intact pods, drag previews and disassembled parts.
export const POD_SPRITE_BY_COLOR: Record<CoreColor, `hd_${string}`> = {
  red: 'hd_pod_red',
  yellow: 'hd_pod_yellow',
  blue: 'hd_pod_arc_industrial',
  shield: 'hd_pod_blue_shield',
  orange: 'hd_pod_orange',
  green: 'hd_pod_green_repair',
  purple: 'hd_pod_purple',
};

export const TURRET_SPRITE_BY_COLOR: Partial<Record<CoreColor, `hd_${string}`>> = {
  blue: 'hd_turret_arc_industrial',
  red: 'hd_turret_red',
  yellow: 'hd_turret_yellow',
  orange: 'hd_turret_orange',
  purple: 'hd_turret_purple',
};

export function getPodSpriteKey(skin: ThemeId, color: CoreColor): `hd_${string}` {
  if (skin === 'industrial') return POD_SPRITE_BY_COLOR[color];
  return `hd_pod_${skin}_${color === 'shield' ? 'blue' : color === 'blue' ? 'arc' : color}`;
}

export function getTurretSpriteKey(skin: ThemeId, color: CoreColor): `hd_${string}` | undefined {
  if (!TURRET_SPRITE_BY_COLOR[color]) return undefined;
  if (skin === 'industrial') return TURRET_SPRITE_BY_COLOR[color];
  return `hd_turret_${skin}_${color === 'blue' ? 'arc' : color}`;
}
