import { SeededRng } from '@rgc/game-kit/core';
import type { ThemeId } from '../types';

export interface Point {
  x: number;
  y: number;
}

interface Sample extends Point {
  distance: number;
  angle: number;
}

export interface Route {
  points: Sample[];
  length: number;
  loop: boolean;
}

export interface BiomeRing extends Point {
  radius: number;
}

type SpatialQuery = (
  x: number,
  y: number,
  clearance?: number,
) => boolean;

export interface BiomeLayout {
  id: ThemeId;

  roadHalf: number;
  channelHalf: number;

  roads: Route[];
  channels: Route[];

  rings: BiomeRing[];
  loops: Route[];

  traffic: Route[];
  lots: Point[];

  isOnRoad: SpatialQuery;
  isOnWater: SpatialQuery;
}

const TAU = Math.PI * 2;

export const BIOME_LOT_COUNT = 72;
export const CYBER_BOOST_MULTIPLIER = 1.18;

export const THERMAL_RADIUS = 190;
export const THERMAL_DAMAGE = 120;

export const BIO_SHIELD_AMOUNT = 14;
export const BIO_SHIELD_DURATION = 3;
export const BIO_ENERGY_BONUS = 2400;

/**
 * Samples a parametric route into a distance-indexed polyline.
 * All geometry is deterministic and independent of rendering.
 */
function path(
  count: number,
  at: (t: number) => Point,
  loop = false,
): Route {
  const points: Sample[] = [];
  let length = 0;

  for (let i = 0; i <= count; i++) {
    const p = at(i / count);
    const previous = points[i - 1];

    if (previous) {
      length += Math.hypot(
        p.x - previous.x,
        p.y - previous.y,
      );
    }

    const a = at(Math.max(0, i - 0.5) / count);
    const b = at(Math.min(count, i + 0.5) / count);

    points.push({
      ...p,
      distance: length,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    });
  }

  if (loop) {
    const angle = Math.atan2(
      points[1].y - points[count - 1].y,
      points[1].x - points[count - 1].x,
    );

    points[0].angle = angle;
    points[count].angle = angle;
  }

  return { points, length, loop };
}

/**
 * Straight freight railway or magnetic expressway.
 */
function axis(value: number, vertical: boolean): Route {
  return path(1, t => vertical
    ? { x: value, y: 2600 * t - 100 }
    : { x: 2600 * t - 100, y: value });
}

/**
 * Catmull-Rom interpolation through authored control points.
 */
function curve(...knots: [number, number][]): Route {
  const end = knots.length - 1;

  return path(end * 16, t => {
    const i = Math.min(end - 1, Math.floor(t * end));
    const u = t * end - i;

    const coordinate = (k: number): number => {
      const a = knots[Math.max(0, i - 1)][k];
      const b = knots[i][k];
      const c = knots[i + 1][k];
      const d = knots[Math.min(end, i + 2)][k];

      return b + u * 0.5 * (
        c - a
        + u * (
          2 * a - 5 * b + 4 * c - d
          + u * (3 * (b - c) + d - a)
        )
      );
    };

    return {
      x: coordinate(0),
      y: coordinate(1),
    };
  });
}

/**
 * O(log n) distance lookup with wrapped angular interpolation.
 */
export function roadPoint(
  route: Route,
  distance: number,
  offset = 0,
): Point & { angle: number } {
  const points = route.points;
  const clamped = Math.max(0, Math.min(route.length, distance));

  let lo = 0;
  let hi = points.length - 1;

  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;

    if (points[mid].distance < clamped) lo = mid;
    else hi = mid;
  }

  const a = points[lo];
  const b = points[hi];

  const t = (clamped - a.distance)
    / Math.max(1e-6, b.distance - a.distance);

  const delta = b.angle - a.angle;

  const angle = a.angle
    + Math.atan2(Math.sin(delta), Math.cos(delta)) * t;

  return {
    x: a.x + t * (b.x - a.x) - Math.sin(angle) * offset,
    y: a.y + t * (b.y - a.y) + Math.cos(angle) * offset,
    angle,
  };
}

/**
 * Exact squared-distance test against the sampled line segments.
 * Precomputes inverse segment lengths once per biome.
 */
function corridor(routes: Route[], halfWidth: number): SpatialQuery {
  const edges = routes.flatMap(route =>
    route.points.slice(1).map((b, i) => {
      const { x, y } = route.points[i];
      const dx = b.x - x;
      const dy = b.y - y;

      return {
        x,
        y,
        dx,
        dy,
        inv: 1 / Math.max(1e-9, dx * dx + dy * dy),
      };
    }),
  );

  return (x, y, clearance = 0) => {
    const radius = Math.max(0, halfWidth + clearance);
    const radiusSq = radius * radius;

    for (const edge of edges) {
      const u = x - edge.x;
      const v = y - edge.y;

      const t = Math.max(
        0,
        Math.min(1, (u * edge.dx + v * edge.dy) * edge.inv),
      );

      const dx = u - t * edge.dx;
      const dy = v - t * edge.dy;

      if (dx * dx + dy * dy <= radiusSq) return true;
    }

    return false;
  };
}

function build(
  id: ThemeId,
  roads: Route[],
  channels: Route[],
  rings: BiomeRing[],
  roadHalf: number,
  channelHalf: number,
  seed: number,
): BiomeLayout {
  const loops = rings.map(({ x, y, radius }) =>
    path(
      128,
      t => ({
        x: x + radius * Math.cos(t * TAU),
        y: y + radius * Math.sin(t * TAU),
      }),
      true,
    ),
  );

  const onTrack = corridor(roads, roadHalf);
  const isOnWater = corridor(channels, channelHalf);

  const isOnRoad: SpatialQuery = (x, y, clearance = 0) => {
    if (onTrack(x, y, clearance)) return true;

    for (const ring of rings) {
      const d = Math.hypot(x - ring.x, y - ring.y);

      if (Math.abs(d - ring.radius) <= roadHalf + clearance) {
        return true;
      }

      // Reserve industrial hub and alien crater interiors.
      if (id !== 'cyber' && d < ring.radius) return true;
    }

    return id === 'cyber'
      && Math.hypot(x - 1200, y - 1200) <= 158 + clearance;
  };

  const rng = new SeededRng(seed);
  const lots: Point[] = [];

  const accept = (x: number, y: number): void => {
    if (lots.length >= BIOME_LOT_COUNT) return;

    // Initial serpent deployment area.
    if (Math.hypot(x - 1200, y - 1296) < 160) return;

    // Accommodates the complete building collision rectangle.
    if (isOnRoad(x, y, 96)) return;
    if (isOnWater(x, y, 96)) return;

    const overlapping = lots.some(p =>
      Math.abs(p.x - x) < 160
      && Math.abs(p.y - y) < 160,
    );

    if (!overlapping) lots.push({ x, y });
  };

  // Deterministic permutation distributes candidates across the world.
  for (let i = 0; i < 169; i++) {
    const k = (i * 73 + seed) % 169;

    const jitter = (): number =>
      id === 'alien'
        ? Math.round(18 * rng.next() - 9)
        : 0;

    accept(
      120 + 180 * (k % 13) + jitter(),
      120 + 180 * Math.floor(k / 13) + jitter(),
    );
  }

  // Fill remaining irregular spaces beside curved routes.
  for (let i = 0; i < 6000 && lots.length < BIOME_LOT_COUNT; i++) {
    accept(
      Math.round(110 + rng.next() * 2180),
      Math.round(110 + rng.next() * 2180),
    );
  }

  return {
    id,
    roads,
    channels,
    rings,
    loops,
    lots,
    roadHalf,
    channelHalf,
    traffic: [...loops, ...roads],
    isOnRoad,
    isOnWater,
  };
}

function createIndustrial(): BiomeLayout {
  const rails = [
    ...[480, 1200, 1920].map(x => axis(x, true)),
    ...[480, 1180, 1920].map(y => axis(y, false)),
  ];

  const upperCanyon = curve(
    [510, -80],
    [760, 260],
    [1130, 420],
    [1380, 800],
    [1790, 1010],
    [2060, 1420],
    [2500, 1670],
  );

  const lowerFissure = curve(
    [-90, 550],
    [310, 800],
    [570, 1110],
    [920, 1290],
    [1080, 1690],
    [1510, 1940],
    [1810, 2490],
  );

  return build(
    'industrial',
    rails,
    [upperCanyon, lowerFissure],
    [{ x: 1200, y: 1180, radius: 146 }],
    38,
    54,
    8429,
  );
}

function createCyber(): BiomeLayout {
  // Two continuous axes form four cardinal approaches.
  const expressways = [
    axis(1200, true),
    axis(1200, false),
  ];

  return build(
    'cyber',
    expressways,
    [],
    [470, 920].map(radius => ({
      x: 1200,
      y: 1200,
      radius,
    })),
    40,
    0,
    3341,
  );
}

function createAlien(): BiomeLayout {
  const veins = [
    curve(
      [-90, 720],
      [500, 545],
      [970, 790],
      [1480, 520],
      [1950, 600],
      [2500, 280],
    ),
    curve(
      [90, 2500],
      [440, 1950],
      [910, 1640],
      [1500, 1710],
      [1890, 1370],
      [2490, 1540],
    ),
    curve(
      [440, -90],
      [500, 545],
      [720, 1050],
      [510, 1490],
      [440, 1950],
      [810, 2490],
    ),
  ];

  const acidDelta = [
    curve(
      [1450, -80],
      [1060, 290],
      [1310, 640],
      [1060, 970],
      [1390, 1220],
      [1240, 1650],
      [1660, 2020],
      [1460, 2490],
    ),
    curve(
      [1390, 1220],
      [1680, 960],
      [2070, 1080],
      [2490, 790],
    ),
  ];

  return build(
    'alien',
    veins,
    acidDelta,
    [
      { x: 500, y: 545, radius: 164 },
      { x: 1950, y: 600, radius: 182 },
      { x: 1500, y: 1710, radius: 210 },
    ],
    30,
    56,
    5129,
  );
}

const cache: Partial<Record<ThemeId, BiomeLayout>> = {};

export function getBiomeLayout(id: ThemeId): BiomeLayout {
  if (cache[id]) return cache[id]!;

  const layout = id === 'industrial'
    ? createIndustrial()
    : id === 'cyber'
      ? createCyber()
      : createAlien();

  cache[id] = layout;
  return layout;
}

/**
 * Only the cyan cardinal expressways grant accelerated movement.
 * The central citadel and decorative orbital rings are excluded.
 */
export function isOnBoostLane(
  theme: ThemeId,
  x: number,
  y: number,
): boolean {
  if (theme !== 'cyber') return false;
  if (x < 0 || x > 2400 || y < 0 || y > 2400) return false;

  const dx = Math.abs(x - 1200);
  const dy = Math.abs(y - 1200);

  return Math.hypot(dx, dy) > 158
    && Math.min(dx, dy) <= 40;
}
