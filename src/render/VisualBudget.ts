import type { GameEngine } from '../core/GameEngine';
import type { BeamFx, Projectile } from '../core/types';

export const PARTICLE_LIMIT = 256;
export const PROJECTILE_LIMIT = 160;

/** Share the same selection across sprite and additive passes. Never edit simulation objects. */
export function selectVisuals(engine: GameEngine) {
  const { projectiles, beams } = engine.combat;
  const dense = engine.serpent.segments.length > 35 || projectiles.length > 96;
  const tracers = new Map<Projectile, number>();
  if (!dense) return { projectiles, beams, tracers, dense };
  const { left, top, right, bottom } = engine.visibleWorldRect;
  const visibleBeams: BeamFx[] = [];
  const shots: Projectile[] = [];
  const heavy: Projectile[] = [], light: Projectile[] = [];
  const streams = new Map<number, Projectile>();
  let budget = PROJECTILE_LIMIT;
  let supportBeams = 0;
  for (const b of beams) {
    if (Math.max(b.x1, b.x2) < left - 40 || Math.min(b.x1, b.x2) > right + 40 ||
        Math.max(b.y1, b.y2) < top - 40 || Math.min(b.y1, b.y2) > bottom + 40) continue;
    if (b.emp || b.playerLaser) {
      if (!budget) continue;
      budget--;
    } else {
      if (supportBeams >= 12) continue;
      supportBeams += 1;
    }
    visibleBeams.push(b);
  }
  for (const p of projectiles) {
    if (p.x < left - 50 || p.x > right + 50 || p.y < top - 50 || p.y > bottom + 50) continue;
    if (!p.fromPlayer) { shots.push(p); continue; }
    if (p.kind === 'shell' || p.kind === 'plasma') { heavy.push(p); continue; }
    if (p.color === 'yellow' && p.kind === 'bullet') {
      // Group only nearby rounds travelling in the same direction.
      const angle = Math.round(Math.atan2(p.vy, p.vx) * 8 / Math.PI) & 15;
      const key = (Math.floor(p.y / 64) * 1024 + Math.floor(p.x / 64)) * 16 + angle;
      const first = streams.get(key);
      if (first) {
        tracers.set(first, (tracers.get(first) ?? 1) + 1);
        continue;
      }
      streams.set(key, p);
    }
    light.push(p);
  }
  for (const list of [heavy, light]) {
    for (const p of list) {
      if (!budget) break;
      shots.push(p);
      budget--;
    }
  }
  return { projectiles: shots, beams: visibleBeams, tracers, dense };
}

export type FrameVisuals = ReturnType<typeof selectVisuals>;
