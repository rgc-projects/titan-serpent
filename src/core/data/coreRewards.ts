import type { AirdropCore, DropSource, PrimaryColor, StrategicPoi } from '../types';

export type RewardCore = Pick<AirdropCore, 'color' | 'tier'>;
export interface RewardBatch {
  id: string;
  source: Exclude<DropSource, 'ambient'>;
  cores: readonly RewardCore[];
  committed: boolean;
}

type Rng = { next(): number };
const PRIMARY: PrimaryColor[] = ['red', 'yellow', 'blue'];
const RARE = ['orange', 'green', 'purple'] as const;

export function primaryCore(rng: Rng, tier: 1 | 2 = 1): RewardCore {
  return { color: PRIMARY[Math.floor(rng.next() * PRIMARY.length)], tier };
}

export function rareCore(rng: Rng, exclude?: RewardCore['color']): RewardCore {
  const pool = RARE.filter(color => color !== exclude);
  const weight = (color: string) => color === 'purple' ? 30 : 35;
  let roll = rng.next() * pool.reduce((sum, color) => sum + weight(color), 0);
  const color = pool.find(c => (roll -= weight(c)) < 0) ?? pool[pool.length - 1];
  return { color, tier: 2 };
}

export function bossCoreShower(district: number, rng: Rng): RewardCore[] {
  const cores = [primaryCore(rng), primaryCore(rng), primaryCore(rng, 2)];
  if (district >= 4) cores.push(primaryCore(rng, 2));
  if (district >= 7) cores.push(rareCore(rng));
  if (district >= 10) cores.push(rareCore(rng, cores[4].color));
  return cores;
}

export function poiRewards(poi: StrategicPoi, district: number, rng: Rng) {
  if (poi === 'prism_spire') {
    return { cores: [rareCore(rng)], overdrive: district >= 7 && rng.next() < 0.25 };
  }
  const cores = [primaryCore(rng), primaryCore(rng)];
  if (rng.next() < 0.25) cores.push(primaryCore(rng));
  if (rng.next() < (district >= 13 ? 0.15 : 0.10)) cores[0].tier = 2;
  return { cores, overdrive: false };
}
