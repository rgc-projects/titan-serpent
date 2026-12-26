import { SeededRng } from '@rgc/game-kit/core';
import { WORLD_HEIGHT, WORLD_WIDTH, type Building, type NonBossEnemyKind, type StrategicPoi } from '../types';

export const POI_SPECS = {
  core_vault: { radius: 260, hp: 220 },
  prism_spire: { radius: 320, hp: 320 },
} as const;

export function getPoiCounts(district: number) {
  return {
    core_vault: district < 4 ? 1 : district < 13 ? 2 : 3,
    prism_spire: district < 4 ? 0 : district < 25 ? 1 : 2,
  };
}

export function poiGuards(district: number): NonBossEnemyKind[] {
  if (district < 4) return ['humvee', 'humvee'];
  if (district < 7) return ['tank', 'humvee', 'humvee'];
  return ['tank', 'medium_mech'];
}

/** Decorate existing lots only. The original building kind, footprint, progress and biome stay intact. */
export function assignStrategicPois(
  buildings: Building[], district: number, seed: number, hpMult: number,
  start = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.54 },
): void {
  const rng = new SeededRng((seed ^ 0x6c8e9cf5 ^ Math.imul(district, 0x9e3779b1)) >>> 0);
  const candidates = buildings.filter(b => b.kind !== 'reactor' && Math.hypot(b.x - start.x, b.y - start.y) >= 420);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const counts = getPoiCounts(district);
  const selected: Building[] = [];
  for (const poi of ['core_vault', 'prism_spire'] as const satisfies readonly StrategicPoi[]) {
    for (let n = 0; n < counts[poi]; n++) {
      const b = candidates.find(c => selected.every(s => Math.hypot(c.x - s.x, c.y - s.y) >= 550));
      if (!b) return;
      selected.push(b);
      b.poi = poi;
      b.poiActivated = b.poiRewarded = false;
      b.hp = b.maxHp = Math.round(POI_SPECS[poi].hp * hpMult);
    }
  }
}
