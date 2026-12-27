import type { ActiveShieldDome, Projectile, SerpentSegment } from '../types';
import { SERPENTS, type SerpentId } from '../data/serpents';
import { DOME_RADIUS, getWeaponSpec } from '../data/weapons';

export function domeStats(tier: SerpentSegment['tier'], id: SerpentId) {
  const spec = getWeaponSpec('shield', tier);
  const trait = SERPENTS[id].shield;
  return {
    radius: DOME_RADIUS[tier],
    maxHp: spec.shieldHp * ('shieldBonusMult' in trait ? trait.shieldBonusMult : 1),
    maxTimer: spec.shieldSeconds + ('extraSeconds' in trait ? trait.extraSeconds : 0),
  };
}

export function activateDome(seg: SerpentSegment, id: SerpentId): ActiveShieldDome {
  if (seg.color !== 'shield' || (seg.orbitalOverloadTimer ?? 0) > 0) throw new Error('Inactive shield generator');
  const stats = domeStats(seg.tier, id);
  // Follow the owner even during drag/reorder and between simulation steps.
  return seg.dome = {
    segmentId: seg.id, tier: seg.tier, ...stats,
    get x() { return seg.x; },
    get y() { return seg.y; },
    hp: stats.maxHp, timer: stats.maxTimer,
    hitTimer: seg.dome?.hitTimer ?? 0, hitAngle: seg.dome?.hitAngle ?? 0,
  };
}

export function orbitalPower(domes: readonly ActiveShieldDome[], x: number, y: number, used?: Set<ActiveShieldDome>) {
  let first: ActiveShieldDome | undefined, second: ActiveShieldDome | undefined;
  for (const d of domes) {
    if (d.hp <= 0 || d.timer <= 0 || !covers(d, x, y)) continue;
    if (!first || d.tier > first.tier) {
      second = first;
      first = d;
    } else if (!second || d.tier > second.tier) second = d;
  }
  if (first) used?.add(first);
  if (second) used?.add(second);
  return Math.min(3, (first?.tier ?? 0) + (second?.tier ?? 0));
}

export function covers(d: ActiveShieldDome, x: number, y: number): boolean {
  return (x - d.x) ** 2 + (y - d.y) ** 2 <= d.radius ** 2;
}

/** Sweep from the previous center through the leading nose. Signed entry distance
 * also orders overlapping walls when a projectile starts inside both. */
export function firstDomeHit(domes: readonly ActiveShieldDome[], p: Projectile, dt: number, nose: number, speed: number) {
  const ux = speed ? p.vx / speed : 1;
  const uy = speed ? p.vy / speed : 0;
  let first: ActiveShieldDome | undefined;
  let earliest = Infinity;
  for (const d of domes) {
    if (d.hp <= 0 || d.timer <= 0) continue;
    const dx = d.x - p.x, dy = d.y - p.y;
    const along = dx * ux + dy * uy;
    const chordSq = (d.radius + p.radius) ** 2 - (dx * uy - dy * ux) ** 2;
    if (chordSq < 0) continue;
    const half = Math.sqrt(chordSq);
    const entry = along - half;
    if (entry > (speed ? nose : 0) || along + half < -speed * dt || entry >= earliest) continue;
    earliest = entry;
    first = d;
  }
  return first;
}
