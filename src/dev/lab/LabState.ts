import type { LabPreferences, LabScenario } from './scenarios/types';
import { validateScenarioJson } from './scenarios/presets';

const PREF_KEY = 'titan.devLab.v1.preferences';
const SCENARIOS_KEY = 'titan.devLab.v1.scenarios';

export const DEFAULT_LAB_PREFERENCES: LabPreferences = {
  tab: 'serpent',
  viewport: 'fit',
  overlays: { spine: false, magnet: true, combat: false, hud: true },
  timelineOpen: true,
  inspectorWidth: 326,
  muted: true,
  lastScenarioId: 'combat.real_d6',
};

export function loadLabPreferences(): LabPreferences {
  try {
    const raw = window.localStorage.getItem(PREF_KEY);
    if (!raw) return { ...DEFAULT_LAB_PREFERENCES, overlays: { ...DEFAULT_LAB_PREFERENCES.overlays } };
    const p = JSON.parse(raw) as Partial<LabPreferences>;
    return {
      tab: p.tab === 'forge' || p.tab === 'battlefield' || p.tab === 'audio' ? p.tab : 'serpent',
      viewport: p.viewport === 'landscape16_9' || p.viewport === 'portrait9_16' || p.viewport === 'phone430' ? p.viewport : 'fit',
      overlays: {
        spine: Boolean(p.overlays?.spine),
        magnet: p.overlays?.magnet ?? true,
        combat: Boolean(p.overlays?.combat),
        hud: p.overlays?.hud ?? true,
      },
      timelineOpen: p.timelineOpen ?? true,
      inspectorWidth: typeof p.inspectorWidth === 'number' ? Math.max(280, Math.min(420, p.inspectorWidth)) : 326,
      muted: p.muted ?? true,
      lastScenarioId: typeof p.lastScenarioId === 'string' ? p.lastScenarioId : 'combat.real_d6',
    };
  } catch {
    return { ...DEFAULT_LAB_PREFERENCES, overlays: { ...DEFAULT_LAB_PREFERENCES.overlays } };
  }
}

export function saveLabPreferences(prefs: LabPreferences): void {
  try {
    window.localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in DEV
  }
}

export function loadCustomScenarios(): LabScenario[] {
  try {
    const raw = window.localStorage.getItem(SCENARIOS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: LabScenario[] = [];
    for (const item of arr) {
      const check = validateScenarioJson(JSON.stringify(item));
      if (check.ok) out.push(check.scenario);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomScenarios(list: LabScenario[]): void {
  try {
    window.localStorage.setItem(SCENARIOS_KEY, JSON.stringify(list.slice(0, 24)));
  } catch {
    // Ignore storage errors in DEV
  }
}
