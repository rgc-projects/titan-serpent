import type { ThemeId } from '../types';
import { BIOME_FACTIONS } from './factions';

export interface ThemePalette {
  /**
   * Legacy field retained for CanvasRenderer compatibility.
   * Represents the terrain base color.
   */
  grass: string;

  concrete: string;
  road: string;
  laneLine: string;

  building: string;
  buildingWall: string;
  buildingSide: string;
  windows: string;
  rubble: string;

  serpentPrimary: string;
  serpentDark: string;
  serpentLight: string;

  visor: string;
  hudAccent: string;
  outline: string;
}

export interface ThemeProfile {
  id: ThemeId;
  name: string;

  free: boolean;
  unlockCoins: number;
  unlockAdsRequired: number;

  palette: ThemePalette;

  effectStyle: 'flame' | 'neon' | 'spore';
  description: string;
}

function profile(
  id: ThemeId,
  coins: number,
  unlockAdsRequired: number,
  effectStyle: ThemeProfile['effectStyle'],
  palette: ThemePalette,
): ThemeProfile {
  const faction = BIOME_FACTIONS[id];

  return {
    id,
    name: faction.name,

    free: coins === 0,
    unlockCoins: coins,
    unlockAdsRequired,

    palette,
    effectStyle,

    description: faction.subtitle,
  };
}

export const THEME_PROFILES: Record<ThemeId, ThemeProfile> = {
  industrial: profile(
    'industrial',
    0, 0,
    'flame',
    {
      grass: '#3b4654',
      concrete: '#6e7b8a',
      road: '#2d3540',
      laneLine: '#f4be4f',

      building: '#d4dce6',
      buildingWall: '#8796a8',
      buildingSide: '#4d5b6b',
      windows: '#7dd3fc',
      rubble: '#586675',

      serpentPrimary: '#dd4051',
      serpentDark: '#842c43',
      serpentLight: '#ff7a61',

      visor: '#58f6ff',
      hudAccent: '#38bdf8',
      outline: '#161c26',
    },
  ),

  cyber: profile(
    'cyber',
    2400, 3,
    'neon',
    {
      grass: '#10162e',
      concrete: '#202e50',
      road: '#182443',
      laneLine: '#50ebff',

      building: '#d8eaff',
      buildingWall: '#9cbbe0',
      buildingSide: '#6d8cb8',
      windows: '#45e6ff',
      rubble: '#45516d',

      serpentPrimary: '#388cf5',
      serpentDark: '#1c448f',
      serpentLight: '#7ce2ff',

      visor: '#ff66c4',
      hudAccent: '#56e7ff',
      outline: '#090d25',
    },
  ),

  alien: profile(
    'alien',
    4800, 5,
    'spore',
    {
      grass: '#291639',
      concrete: '#533368',
      road: '#3b285c',
      laneLine: '#7ffac1',

      building: '#e8cdfb',
      buildingWall: '#b182c5',
      buildingSide: '#704d8e',
      windows: '#78ffcb',
      rubble: '#603f73',

      serpentPrimary: '#35cb7e',
      serpentDark: '#196e49',
      serpentLight: '#85f0a9',

      visor: '#ffe58b',
      hudAccent: '#60f4ae',
      outline: '#1d102d',
    },
  ),
};

export function getThemeProfile(id: ThemeId): ThemeProfile {
  return THEME_PROFILES[id];
}
