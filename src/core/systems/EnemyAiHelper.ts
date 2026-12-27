import type { SeededRng } from '@rgc/game-kit/core';
import type { BiomeLayout } from '../data/biomes';
import { getBossTierSpec } from '../data/bossTiers';
import { getDifficultyConfig, getUnlockedFallbackUnit } from '../data/difficulty';
import { ENEMY_SPECS } from '../data/enemies';
import { bossRig } from '../data/factions';
import type { DangerZone, DifficultyTierId, Enemy, NonBossEnemyKind, Projectile } from '../types';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../types';
import type { SerpentSystem } from './SerpentSystem';

export interface EnemyAiContext {
  layout: BiomeLayout;
  district: number;
  difficultyTier?: DifficultyTierId;
  bossEnraged: boolean;
  burstRespite: boolean;
  allowEscortReinforce: boolean;
  enemies: Enemy[];
  projectiles: Projectile[];
  dangerZones: DangerZone[];
  allocGameplayId: () => number;
  spawnEnemy: (kind: NonBossEnemyKind, x: number, y: number, serpent: SerpentSystem) => Enemy;
  damageEnemy: (enemyId: number, damage: number, bountyMult: number, hitX?: number, hitY?: number) => boolean;
  pushVfx: (kind: 'explosion' | 'shockwave' | 'floating_text', x: number, y: number, radius: number, color: string, duration: number, text?: string) => void;
  pushBeam: (x1: number, y1: number, x2: number, y2: number, color: 'blue' | 'purple' | 'orange', width: number, ttl: number) => void;
  damageSerpentArea: (x: number, y: number, radius: number, damage: number, shieldBreak?: number, shieldPierce?: number, suppressesHeal?: boolean) => void;
  onBeamCharge?: (enemyId: number, x: number, y: number) => void;
  onBoomLock?: (enemyId: number, x: number, y: number) => void;
}

export function pickSerpentTarget(serpent: SerpentSystem, ex: number, ey: number, enemyId = 0): { x: number; y: number } {
  // D5+ Prism Command Tank Focus Mark: nearby enemies lock onto the marked segment!
  const marked = serpent.segments.find((s) => s.markedTimer && s.markedTimer > 0);
  if (marked && Math.hypot(marked.x - ex, marked.y - ey) <= 420 && (enemyId % 2 === 0 || Math.hypot(marked.x - ex, marked.y - ey) <= 280)) {
    return { x: marked.x, y: marked.y };
  }
  let bx = serpent.headX;
  let by = serpent.headY;
  let bd = Math.hypot(bx - ex, by - ey);
  for (const s of serpent.segments) {
    const d = Math.hypot(s.x - ex, s.y - ey);
    if (d < bd) { bd = d; bx = s.x; by = s.y; }
  }
  return { x: bx, y: by };
}

function findSafeLandSpot({ isOnWater, isOnRoad }: BiomeLayout, x: number, y: number): { x: number; y: number } | null {
  if (!isOnWater(x, y, 20) || isOnRoad(x, y, 8)) return { x, y };
  const offsets: ReadonlyArray<readonly [number, number]> = [
    [96, 0], [-96, 0], [0, 96], [0, -96],
    [150, 120], [-150, -120], [150, -120], [-150, 120],
  ];
  for (const [ox, oy] of offsets) {
    const tx = Math.max(120, Math.min(WORLD_WIDTH - 120, x + ox));
    const ty = Math.max(120, Math.min(WORLD_HEIGHT - 120, y + oy));
    if (!isOnWater(tx, ty, 20) || isOnRoad(tx, ty, 8)) return { x: tx, y: ty };
  }
  return null;
}

type SquadComposition = readonly NonBossEnemyKind[];

/**
 * 3-Act Tactical Squad Selector (Colossatron-style Opening -> Escalation -> Full Siege):
 * - Act 1 (t < 15s): Light 2-unit Humvee scout patrols (ZERO early tank spam!)
 * - Act 2 (15s <= t < 28s): 3-unit mixed armor fireteams (Tanks & Turrets enter gradually)
 * - Act 3 (t >= 28s): Full 4-unit combined-arms hordes (Choppers, Jets, Boom Trucks, Tanks)
 */
function pickV2Squad(
  district: number,
  phase: number,
  elapsedSec: number,
  roll: number,
  hasBoomActive: boolean,
  turretCount: number,
): SquadComposition {
  const isD1 = district <= 1;

  // Act 1: Light reconnaissance scout patrols only (2 units, no Tanks in opening 15s!)
  if (elapsedSec < 15 && phase < 0.30) {
    if (district >= 4 && roll < 0.28) return ['humvee', 'tank'];
    return ['humvee', 'humvee'];
  }

  // Act 2: Armored response escalates to 3-unit squads (Tanks roll in cleanly!)
  if (elapsedSec < 28 && phase < 0.52) {
    if (roll < 0.38) return ['humvee', 'humvee', 'humvee'];
    if (roll < 0.74) return ['tank', 'humvee', 'humvee'];
    if (roll < 0.90) return [turretCount >= 2 ? 'tank' : 'turret', 'humvee', 'humvee'];
    return isD1 ? ['tank', 'tank', 'humvee'] : ['chopper', 'humvee', 'humvee'];
  }

  // Act 3: Full-scale 4-unit combined-arms siege climax!
  const stage = (isD1 || phase < 0.42) ? 1 : 2;
  let squad: SquadComposition;
  if (stage === 1) {
    if (roll < 0.42) squad = ['humvee', 'humvee', 'humvee', 'humvee'];
    else if (roll < 0.64) squad = ['humvee', 'tank', 'humvee', 'humvee'];
    else if (roll < 0.84) squad = ['turret', 'tank', 'humvee', 'humvee'];
    else squad = ['tank', 'tank', 'humvee', 'humvee'];
  } else {
    if (roll < 0.24) squad = ['humvee', 'humvee', 'humvee', 'humvee'];
    else if (roll < 0.40) squad = ['turret', 'tank', 'humvee', 'humvee'];
    else if (roll < 0.52) squad = ['tank', 'tank', 'humvee', 'humvee'];
    else if (roll < 0.78) squad = ['chopper', 'tank', 'humvee', 'humvee'];
    else squad = ['fighter_jet', 'fighter_jet', 'chopper', 'humvee'];
  }

  // D3+ Boom Truck & D4+ Double Boom Truck replacement (capped to 1 active boom squad at a time)
  if (district >= 3 && phase > 0.34 && !hasBoomActive) {
    if (district >= 4 && roll < 0.035) {
      squad = ['boom_truck', 'boom_truck', 'humvee', 'humvee'];
    } else if (roll < 0.13) {
      squad = ['boom_truck', 'tank', 'humvee', 'humvee'];
    }
  }

  // Cap simultaneous turrets on screen to 2 (replace overflow with tank)
  if (turretCount >= 2 && squad.includes('turret')) {
    return squad.map((k) => (k === 'turret' ? 'tank' : k));
  }
  return squad;
}

export function spawnTacticalSquad(
  ctx: EnemyAiContext,
  rng: SeededRng,
  serpent: SerpentSystem,
  _highThreatShift = 0,
  phase = 0.5,
  batchIndex = 0,
  elapsedSec = 30,
): void {
  const diff = getDifficultyConfig(ctx.district, ctx.difficultyTier);
  const nonBoss = ctx.enemies.filter((e) => e.kind !== 'boss' && !e.retreating).length;
  let slots = Math.max(0, diff.maxNonBossEnemies - nonBoss);
  if (slots <= 0) return;

  const hasBoom = ctx.enemies.some((e) => e.kind === 'boom_truck' && !e.retreating);
  const turretCount = ctx.enemies.filter((e) => e.kind === 'turret' && !e.retreating).length;
  const squad = pickV2Squad(ctx.district, phase, elapsedSec, rng.next(), hasBoom, turretCount);

  // Alternate 430 / 490px flank rings biased toward the serpent's forward-flank sectors
  const flankSide = (batchIndex % 2 === 0 ? 1 : -1) * (0.55 + rng.next() * 1.15);
  const baseAng = serpent.headAngle + flankSide;
  const dist = batchIndex % 2 === 0 ? 430 : 490;
  let boomIdx = 0;

  for (let i = 0; i < squad.length; i += 1) {
    if (slots <= 0) break;
    let kind = squad[i];
    const ang = baseAng + (i - 1.5) * 0.145;
    const rawX = Math.max(120, Math.min(WORLD_WIDTH - 120, serpent.headX + Math.cos(ang) * dist));
    const rawY = Math.max(120, Math.min(WORLD_HEIGHT - 120, serpent.headY + Math.sin(ang) * dist));
    let fx = rawX;
    let fy = rawY;
    if (!ENEMY_SPECS[kind].air) {
      const safe = findSafeLandSpot(ctx.layout, rawX, rawY);
      if (safe) {
        fx = safe.x;
        fy = safe.y;
      } else {
        kind = getUnlockedFallbackUnit(ctx.district);
      }
    }
    slots -= 1;
    const spawned = ctx.spawnEnemy(kind, fx, fy, serpent);
    spawned.fireCooldown = 0.18 + (spawned.id % 6) * 0.04;
    if (kind === 'fighter_jet') {
      const jetAng = Math.atan2(serpent.headY - fy, serpent.headX - fx);
      spawned.angle = spawned.bodyAngle = jetAng;
    } else if (kind === 'boom_truck') {
      spawned.boomStateTimer = boomIdx === 0 ? 0 : 0.7;
      boomIdx += 1;
    }
  }
}

// EMP and arc crowd control refresh independently. Only the strongest slow applies.
export function enemySpeedFactor(e: Pick<Enemy, 'kind' | 'slowTimer' | 'arcSlowTimer'>) {
  if (e.slowTimer > 0) return 0.75;
  return e.arcSlowTimer ? (e.kind === 'boss' ? 0.90 : 0.75) : 1;
}

export function stepUnitBehavior(
  ctx: EnemyAiContext,
  e: Enemy,
  dt: number,
  serpent: SerpentSystem,
  bountyMult: number,
  allowEnemyWeapons: boolean,
  allowPlayerRam: boolean,
): boolean {
  // Regular units retreat cleanly off-map when a Boss arrives (no rewards/drops!)
  if (e.retreating) {
    const awayAng = Math.atan2(e.y - serpent.headY, e.x - serpent.headX);
    const spd = Math.max(190, ENEMY_SPECS[e.kind as NonBossEnemyKind].speed * 1.45);
    e.angle = e.bodyAngle = awayAng;
    e.vx = Math.cos(awayAng) * spd;
    e.vy = Math.sin(awayAng) * spd;
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    const offMap = e.x < 40 || e.x > WORLD_WIDTH - 40 || e.y < 40 || e.y > WORLD_HEIGHT - 40
      || Math.hypot(e.x - serpent.headX, e.y - serpent.headY) > 760;
    if (offMap) {
      const idx = ctx.enemies.findIndex((item) => item.id === e.id);
      if (idx >= 0) ctx.enemies.splice(idx, 1);
      return true;
    }
    return false;
  }

  const slow = enemySpeedFactor(e);
  const dx = serpent.headX - e.x;
  const dy = serpent.headY - e.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const aimToHead = Math.atan2(dy, dx);
  e.animPhase = (e.animPhase ?? 0) + dt * slow;
  if (e.shieldAura && e.shieldAura > 0) e.shieldAura = Math.max(0, e.shieldAura - dt);
  if (e.ramCooldown && e.ramCooldown > 0) e.ramCooldown = Math.max(0, e.ramCooldown - dt);

  const { isOnWater, isOnRoad } = ctx.layout;
  const spec = ENEMY_SPECS[e.kind as NonBossEnemyKind];
  const atk = spec.attack;
  const swarmDmgFactor = e.swarm ? (e.kind === 'fighter_jet' ? 0.30 : 0.38) : 1;
  const dmgScale = getDifficultyConfig(ctx.district, ctx.difficultyTier).enemyDmgMult * (e.escortBossId !== undefined ? 0.82 : 1) * swarmDmgFactor;

  // Handle pending telegraphed energy beam discharge (0.35s telegraph, aim locks in final 0.15s!)
  if (e.beamChargeTimer && e.beamChargeTimer > 0) {
    e.beamChargeTimer = Math.max(0, e.beamChargeTimer - dt * slow);
    if (e.beamChargeTimer > 0.15) {
      const tgt = pickSerpentTarget(serpent, e.x, e.y, e.id);
      e.beamLockX = tgt.x;
      e.beamLockY = tgt.y;
      e.angle = Math.atan2(tgt.y - e.y, tgt.x - e.x);
    }
    if (e.beamChargeTimer === 0 && allowEnemyWeapons) {
      const tx = e.beamLockX ?? serpent.headX;
      const ty = e.beamLockY ?? serpent.headY;
      const beamAng = Math.atan2(ty - e.y, tx - e.x);
      const bx = e.x + Math.cos(beamAng) * 26;
      const by = e.y + Math.sin(beamAng) * 26;
      const beamCol = e.kind === 'medium_mech' ? 'purple' : 'blue';
      const beamDmg = (atk.beamDamage ?? atk.perHitDamage) * dmgScale;
      ctx.pushBeam(bx, by, tx, ty, beamCol, e.kind === 'prism_tank' ? 7 : 6, 0.26);
      ctx.damageSerpentArea(tx, ty, e.kind === 'prism_tank' ? 32 : 26, beamDmg, atk.shieldBreak, atk.shieldPierce, e.kind === 'prism_tank');
      e.recoil = 1;
    }
  }

  if (e.kind === 'fighter_jet') {
    if (e.swarm) {
      e.airAge = (e.airAge ?? 0) + dt;
      if (e.airAge >= 3.2) {
        e.retreating = true;
        return false;
      }
    }
    const curAng = e.bodyAngle ?? aimToHead;
    const speed = spec.speed * (e.swarm ? 1.06 : 1) * slow;
    const edgeMargin = 160;
    let desired = curAng;
    let maxTurn = 1.65;
    if (e.swarm && e.formationPassTimer && e.formationPassTimer > 0) {
      // Hold razor-sharp synchronized V-formation heading during the sweeping overhead strafe pass!
      e.formationPassTimer = Math.max(0, e.formationPassTimer - dt);
      maxTurn = 0.28;
      if (e.x < edgeMargin || e.x > WORLD_WIDTH - edgeMargin || e.y < edgeMargin || e.y > WORLD_HEIGHT - edgeMargin) {
        desired = aimToHead;
        maxTurn = 2.0;
        e.formationPassTimer = 0;
      }
    } else if (e.x < edgeMargin || e.x > WORLD_WIDTH - edgeMargin || e.y < edgeMargin || e.y > WORLD_HEIGHT - edgeMargin || dist > (e.swarm ? 620 : 780)) {
      desired = aimToHead;
      if (e.swarm && dist > 620) e.formationPassTimer = 2.0;
    }
    const diff = ((desired - curAng + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const turn = Math.max(-maxTurn * dt, Math.min(maxTurn * dt, diff));
    e.bodyAngle = curAng + turn;
    e.angle = e.bodyAngle;
    e.vx = Math.cos(e.angle) * speed;
    e.vy = Math.sin(e.angle) * speed;
    e.x = Math.max(80, Math.min(WORLD_WIDTH - 80, e.x + e.vx * dt));
    e.y = Math.max(80, Math.min(WORLD_HEIGHT - 80, e.y + e.vy * dt));

    if (allowEnemyWeapons) {
      e.fireCooldown -= dt * slow;
      const canSwarmFire = !e.swarm || (
        !ctx.burstRespite
        && (e.swarmShotsLeft ?? 2) > 0
      );
      if (canSwarmFire && e.fireCooldown <= 0 && dist < spec.range) {
        const forwardDot = Math.cos(e.angle) * (dx / dist) + Math.sin(e.angle) * (dy / dist);
        if (forwardDot > 0.45) {
          let blockedByBudget = false;
          if (e.swarm) {
            let swarmShots = 0;
            let enemyShots = 0;
            for (const p of ctx.projectiles) {
              if (!p.fromPlayer) {
                enemyShots += 1;
                if (p.swarmAirShot) swarmShots += 1;
              }
            }
            blockedByBudget = swarmShots >= 12 || enemyShots >= 32;
          }
          if (!blockedByBudget) {
            const shotDmg = atk.perHitDamage * dmgScale;
            const sides = e.swarm ? [0] : [-10, 10];
            for (const side of sides) {
              const nx = -Math.sin(e.angle) * side;
              const ny = Math.cos(e.angle) * side;
              ctx.projectiles.push({
                id: ctx.allocGameplayId(), fromPlayer: false, color: 'orange', kind: 'enemy_shell',
                x: e.x + nx + Math.cos(e.angle) * 22, y: e.y + ny + Math.sin(e.angle) * 22,
                vx: Math.cos(e.angle) * atk.projectileSpeed, vy: Math.sin(e.angle) * atk.projectileSpeed,
                radius: 5, damage: shotDmg, splashRadius: 0, pierceLeft: 0, ttl: 1.5, maxTtl: 1.5,
                swarmAirShot: Boolean(e.swarm),
              });
            }
            if (e.swarm) e.swarmShotsLeft = Math.max(0, (e.swarmShotsLeft ?? 2) - 1);
            e.recoil = 0.8;
            e.fireCooldown = e.swarm ? 0.75 : atk.cooldown;
          }
        }
      }
    }
    return false;
  }

  // Boom Truck 3-stage charge state machine: approach -> lock (0.65s) -> straight dash (390)
  if (e.kind === 'boom_truck') {
    const state = e.boomState ?? 'approach';
    const spd = spec.speed * slow;
    if (state === 'approach') {
      e.angle = aimToHead;
      e.vx = (dx / dist) * spd;
      e.vy = (dy / dist) * spd;
      e.boomStateTimer = Math.max(0, (e.boomStateTimer ?? 0) - dt);
      if (dist <= 260 && e.boomStateTimer <= 0) {
        e.boomState = 'lock';
        e.boomLockAngle = aimToHead;
        e.boomStateTimer = 0.65;
        e.chargeTimer = 0.65;
        e.maxCharge = 0.65;
        e.vx = 0;
        e.vy = 0;
        ctx.onBoomLock?.(e.id, e.x, e.y);
      }
    } else if (state === 'lock') {
      e.angle = e.boomLockAngle ?? aimToHead;
      e.bodyAngle = e.angle;
      e.vx = 0;
      e.vy = 0;
      e.boomStateTimer = Math.max(0, (e.boomStateTimer ?? 0) - dt * slow);
      if (e.boomStateTimer <= 0) {
        e.boomState = 'charge';
        e.boomStateTimer = 0.75;
      }
    } else {
      const lockAng = e.boomLockAngle ?? aimToHead;
      e.angle = lockAng;
      e.bodyAngle = lockAng;
      e.vx = Math.cos(lockAng) * 390 * slow;
      e.vy = Math.sin(lockAng) * 390 * slow;
      e.boomStateTimer = Math.max(0, (e.boomStateTimer ?? 0) - dt);
      if (e.boomStateTimer <= 0) {
        e.boomState = 'approach';
        e.boomStateTimer = 0.55;
      }
    }

    let nx = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + e.vx * dt));
    let ny = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + e.vy * dt));
    if (state === 'approach' && isOnWater(nx, ny, 14) && !isOnRoad(nx, ny, 10)) {
      const moveAng = Math.atan2(e.vy, e.vx);
      for (const delta of [1.05, -1.05]) {
        const tx = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + Math.cos(moveAng + delta) * spd * dt));
        const ty = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + Math.sin(moveAng + delta) * spd * dt));
        if (!isOnWater(tx, ty, 12) || isOnRoad(tx, ty, 10)) { nx = tx; ny = ty; break; }
      }
    }
    e.x = nx;
    e.y = ny;
    if (Math.hypot(e.vx, e.vy) > 4) e.bodyAngle = Math.atan2(e.vy, e.vx);

    const hitBody = dist < e.radius + serpent.headRadius + 22
      || serpent.segments.some((s) => Math.hypot(s.x - e.x, s.y - e.y) < e.radius + s.radius + 10);
    if (hitBody) {
      if (allowEnemyWeapons) {
        ctx.damageSerpentArea(e.x, e.y, 88, atk.perHitDamage * dmgScale, atk.shieldBreak, atk.shieldPierce);
      }
      ctx.pushVfx('explosion', e.x, e.y, 92, '#ff6b2b', 0.55);
      ctx.pushVfx('shockwave', e.x, e.y, 96, '#ffd84c', 0.38);
      return ctx.damageEnemy(e.id, e.hp + 999, bountyMult);
    }
    return false;
  }

  // Movement for ground, mech & starship units
  if (!e.beamChargeTimer || e.beamChargeTimer <= 0) {
    if (e.kind === 'heavy_mech' || e.kind === 'medium_mech') {
      const diff = ((aimToHead - e.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      e.angle += Math.max(-3.2 * dt, Math.min(3.2 * dt, diff));
    } else {
      e.angle = aimToHead;
    }
  }
  if (spec.speed > 0) {
    const spd = spec.speed * slow;
    const escortBoss = e.escortBossId !== undefined && (e.kind === 'sky_frigate' || e.kind === 'assault_corvette')
      ? ctx.enemies.find((b) => b.id === e.escortBossId)
      : undefined;
    if (escortBoss) {
      const slot = e.escortSlot ?? 0;
      const side = slot % 2 === 0 ? -1 : 1;
      const lateral = e.kind === 'sky_frigate' ? 195 : 265;
      const fwdOff = e.kind === 'sky_frigate' ? 45 : 115 + Math.sin((e.animPhase ?? 0) * 1.4 + slot) * 45;
      const fx = Math.cos(escortBoss.angle);
      const fy = Math.sin(escortBoss.angle);
      const rx = -fy;
      const ry = fx;
      const formX = escortBoss.x + fx * fwdOff + rx * side * lateral;
      const formY = escortBoss.y + fy * fwdOff + ry * side * lateral;
      const fdx = formX - e.x;
      const fdy = formY - e.y;
      const fd = Math.hypot(fdx, fdy);
      if (fd > 18) {
        const moveSpd = Math.min(spd * 1.15, fd * 2.2);
        e.vx = (fdx / fd) * moveSpd;
        e.vy = (fdy / fd) * moveSpd;
      } else {
        e.vx = escortBoss.vx;
        e.vy = escortBoss.vy;
      }
      e.x = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + e.vx * dt));
      e.y = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + e.vy * dt));
      e.bodyAngle = e.kind === 'sky_frigate' ? escortBoss.angle : Math.atan2(dy, dx);
    } else {
      const holdDist = e.kind === 'humvee' || e.kind === 'scout_mech'
        ? 170
        : e.kind === 'heavy_mech' || e.kind === 'sky_frigate'
          ? 245
          : e.kind === 'assault_corvette'
            ? 260
            : 210;
      // Smooth continuous radial-to-orbit blend (eliminates 60Hz 90° twitching at dist == holdDist!)
      const radialBlend = Math.max(-0.35, Math.min(1, (dist - holdDist) / 56));
      const orbitDir = (e.id % 2 === 0 ? 1 : -1) * 0.68;
      const tangentBlend = orbitDir * (1 - Math.abs(radialBlend) * 0.58);
      let desiredVx = ((dx / dist) * radialBlend + (-dy / dist) * tangentBlend) * spd;
      let desiredVy = ((dy / dist) * radialBlend + (dx / dist) * tangentBlend) * spd;
      const dLen = Math.hypot(desiredVx, desiredVy);
      if (dLen > spd) {
        desiredVx = (desiredVx / dLen) * spd;
        desiredVy = (desiredVy / dLen) * spd;
      }

      const velSmooth = 1 - Math.exp(-5.8 * dt);
      e.vx += (desiredVx - e.vx) * velSmooth;
      e.vy += (desiredVy - e.vy) * velSmooth;

      let nx = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + e.vx * dt));
      let ny = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + e.vy * dt));
      if (!spec.air && isOnWater(nx, ny, 14) && !isOnRoad(nx, ny, 10)) {
        const moveAng = Math.atan2(e.vy, e.vx);
        const turnOrder = e.id % 2 === 0 ? [1.05, 1.57, -1.05, -1.57] : [-1.05, -1.57, 1.05, 1.57];
        let moved = false;
        for (const delta of turnOrder) {
          const tx = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + Math.cos(moveAng + delta) * spd * dt));
          const ty = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + Math.sin(moveAng + delta) * spd * dt));
          if (!isOnWater(tx, ty, 12) || isOnRoad(tx, ty, 10)) {
            const slideVx = Math.cos(moveAng + delta) * spd * 0.88;
            const slideVy = Math.sin(moveAng + delta) * spd * 0.88;
            e.vx += (slideVx - e.vx) * Math.min(1, dt * 8);
            e.vy += (slideVy - e.vy) * Math.min(1, dt * 8);
            nx = Math.max(96, Math.min(WORLD_WIDTH - 96, e.x + e.vx * dt));
            ny = Math.max(96, Math.min(WORLD_HEIGHT - 96, e.y + e.vy * dt));
            moved = true;
            break;
          }
        }
        if (!moved) { nx = e.x; ny = e.y; e.vx *= 0.4; e.vy *= 0.4; }
      }
      e.x = nx;
      e.y = ny;
      // Smoothly damp hull yaw (realistic tracked-tank steering, zero instant flip-flopping!)
      if (Math.hypot(e.vx, e.vy) > 12) {
        const targetBody = Math.atan2(e.vy, e.vx);
        const curBody = e.bodyAngle ?? targetBody;
        const bodyDiff = ((targetBody - curBody + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        const maxBodyTurn = (e.kind === 'humvee' ? 6.2 : 3.8) * dt;
        e.bodyAngle = curBody + Math.max(-maxBodyTurn, Math.min(maxBodyTurn, bodyDiff));
      }
    }
  }

  // Head ramming with 0.22s contact cooldown (fixes 5,280 DPS instant-melt on escorts!)
  if (allowPlayerRam && (!e.ramCooldown || e.ramCooldown <= 0) && dist < e.radius + serpent.headRadius + 6) {
    serpent.headBiteTimer = 0.16;
    e.ramCooldown = 0.22;
    const ramDmg = e.elite ? (serpent.isBoosting ? 95 : 46) : (serpent.isBoosting ? 160 : 88);
    if (ctx.damageEnemy(e.id, ramDmg, bountyMult)) return true;
  }

  // Prism Tank passive aura buffing nearby allies + D5+ Focus Mark
  if (e.kind === 'prism_tank') {
    for (const ally of ctx.enemies) {
      if (ally.id !== e.id && ally.kind !== 'boss' && !ally.retreating && Math.hypot(ally.x - e.x, ally.y - e.y) <= 220) {
        ally.shieldAura = 0.30;
      }
    }
    if (ctx.district >= 5 && allowEnemyWeapons) {
      stepPrismFocusMark(ctx, e, dt * slow, serpent);
    }
  }

  if (!allowEnemyWeapons) return false;
  if (e.beamChargeTimer && e.beamChargeTimer > 0) return false;

  e.fireCooldown -= dt * slow;
  if (e.fireCooldown > 0 || dist >= spec.range) return false;

  const tgt = pickSerpentTarget(serpent, e.x, e.y, e.id);
  const a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
  e.angle = a;
  e.attackSequence = (e.attackSequence ?? 0) + 1;
  e.fireCooldown = atk.cooldown;

  // Telegraphed energy beam units (Prism Tank, Sky Frigate every 3rd volley, Medium Mech alternating)
  const shouldBeam = atk.beamEvery !== undefined && (e.attackSequence % atk.beamEvery === 0);
  if (shouldBeam) {
    e.beamChargeTimer = atk.telegraphSec > 0 ? atk.telegraphSec : 0.35;
    e.beamLockX = tgt.x;
    e.beamLockY = tgt.y;
    ctx.onBeamCharge?.(e.id, e.x, e.y);
    return false;
  }

  e.recoil = 1;
  const shotDmg = atk.perHitDamage * dmgScale;
  const emitFan = (
    count: number,
    projKind: 'enemy_shell' | 'enemy_missile',
    color: 'yellow' | 'orange' | 'red' | 'purple',
    speed: number,
    damage: number,
    muzzleDist = 26,
    radius = 5,
  ) => {
    const isDense = projKind === 'enemy_shell' && count >= 3;
    for (let s = 0; s < count; s += 1) {
      const sa = a + (s - (count - 1) / 2) * atk.spreadStep;
      ctx.projectiles.push({
        id: ctx.allocGameplayId(), fromPlayer: false, color, kind: projKind, denseVolley: isDense, shieldBreak: atk.shieldBreak,
        x: e.x + Math.cos(sa) * muzzleDist, y: e.y + Math.sin(sa) * muzzleDist,
        vx: Math.cos(sa) * speed, vy: Math.sin(sa) * speed,
        radius, damage, splashRadius: 0, pierceLeft: 0, ttl: 2.5, maxTtl: 2.5,
      });
    }
  };

  if (e.kind === 'heavy_mech') {
    emitFan(8, 'enemy_shell', 'orange', atk.projectileSpeed, shotDmg, 34, 5.5);
    for (const side of [-18, 18]) {
      const nx = -Math.sin(a) * side;
      const ny = Math.cos(a) * side;
      ctx.projectiles.push({
        id: ctx.allocGameplayId(), fromPlayer: false, color: 'red', kind: 'enemy_missile', suppressesHeal: true, shieldBreak: atk.shieldBreak,
        x: e.x + nx, y: e.y + ny,
        vx: Math.cos(a) * (atk.projectileSpeed * 0.86), vy: Math.sin(a) * (atk.projectileSpeed * 0.86),
        radius: 8, damage: shotDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.5, maxTtl: 2.5,
      });
    }
    return false;
  }

  if (e.kind === 'assault_corvette') {
    emitFan(4, 'enemy_shell', 'purple', atk.projectileSpeed * 1.12, shotDmg, 30, 5.5);
    for (const side of [-16, 16]) {
      const sa = a + side * 0.008;
      const nx = -Math.sin(a) * side;
      const ny = Math.cos(a) * side;
      ctx.projectiles.push({
        id: ctx.allocGameplayId(), fromPlayer: false, color: 'red', kind: 'enemy_missile',
        x: e.x + nx, y: e.y + ny,
        vx: Math.cos(sa) * (atk.projectileSpeed * 0.9), vy: Math.sin(sa) * (atk.projectileSpeed * 0.9),
        radius: 7.5, damage: shotDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.5, maxTtl: 2.5,
      });
    }
    return false;
  }

  if (e.kind === 'sky_frigate') {
    emitFan(6, 'enemy_shell', 'yellow', atk.projectileSpeed, shotDmg, 30, 4.8);
    return false;
  }

  if (e.kind === 'medium_mech') {
    emitFan(6, 'enemy_missile', 'orange', atk.projectileSpeed, shotDmg, 28, 7);
    return false;
  }

  if (e.kind === 'scout_mech') {
    emitFan(6, 'enemy_shell', 'yellow', atk.projectileSpeed, shotDmg, 24, 4.5);
    return false;
  }

  if (e.kind === 'chopper') {
    emitFan(4, 'enemy_missile', 'red', atk.projectileSpeed, shotDmg, 44, 7);
    return false;
  }

  const col = e.kind === 'humvee' ? 'yellow' : 'orange';
  emitFan(atk.projectileCount, 'enemy_shell', col, atk.projectileSpeed, shotDmg, 24, e.kind === 'humvee' ? 4.5 : 5.5);
  return false;
}

function stepPrismFocusMark(ctx: EnemyAiContext, e: Enemy, dt: number, serpent: SerpentSystem): void {
  if (e.prismMarkCharge && e.prismMarkCharge > 0) {
    e.prismMarkCharge = Math.max(0, e.prismMarkCharge - dt);
    if (e.prismMarkCharge === 0) {
      const target = serpent.segments.find((s) => s.id === e.prismMarkTargetSegId);
      if (target && (!target.markImmunity || target.markImmunity <= 0)) {
        target.markedTimer = 2.4;
        target.markImmunity = 6.0;
        target.markedByEnemyId = e.id;
        ctx.pushVfx('shockwave', target.x, target.y, target.radius + 22, '#ff3b30', 0.36);
        ctx.pushVfx('floating_text', target.x, target.y - 26, 15, '#ff8a80', 0.85, '光棱锁定!');
      }
      e.prismMarkTargetSegId = undefined;
      e.prismMarkCooldown = 7.0;
    }
    return;
  }
  e.prismMarkCooldown = Math.max(0, (e.prismMarkCooldown ?? 3.5) - dt);
  if (e.prismMarkCooldown > 0) return;
  if (serpent.segments.some((s) => s.markedTimer && s.markedTimer > 0)) return;

  let best = null as (typeof serpent.segments)[number] | null;
  let bestScore = -Infinity;
  for (const s of serpent.segments) {
    if (s.markImmunity && s.markImmunity > 0) continue;
    const d = Math.hypot(s.x - e.x, s.y - e.y);
    if (d > 480) continue;
    const isOffense = s.color !== 'blue' && s.color !== 'green';
    const score = (isOffense ? 1000 : 0) + s.tier * 200 - d;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  if (!best) return;
  e.prismMarkCharge = 1.2;
  e.prismMarkTargetSegId = best.id;
}

export function stepBossBehavior(
  ctx: EnemyAiContext,
  boss: Enemy,
  dt: number,
  serpent: SerpentSystem,
  allowEnemyWeapons: boolean,
): void {
  boss.animPhase = (boss.animPhase ?? 0) + dt;
  const archetype = bossRig(boss.bossArchetype);
  const diff = getDifficultyConfig(ctx.district, ctx.difficultyTier);
  const tierSpec = getBossTierSpec(boss.bossTier ?? diff.bossTier, true);
  const extra = tierSpec.extraProjectiles;
  const attackRate = ctx.bossEnraged ? 1.14 : 1;
  const bossDmgMult = diff.bossDmgMult;
  const tgt = pickSerpentTarget(serpent, boss.x, boss.y, boss.id);
  const base = Math.atan2(tgt.y - boss.y, tgt.x - boss.x);

  for (const part of boss.bossParts ?? []) {
    if (part.hitFlash > 0) part.hitFlash = Math.max(0, part.hitFlash - dt);
    if (!part.destroyed) part.aimAngle = base;
  }

  if (!allowEnemyWeapons) return;

  // V2.0 Boss overtime strategic bombing: 28s warn, 32s start (3.5s interval -> 2.8s after 45s)
  boss.bossAliveSec = (boss.bossAliveSec ?? 0) + dt;
  if (boss.bossAliveSec >= 28 && !boss.bossOvertimeWarned) {
    boss.bossOvertimeWarned = true;
    ctx.pushVfx('floating_text', boss.x, boss.y - boss.radius - 28, 18, '#ff8a80', 1.4, '⚠ 战略轰炸倒计时!');
  }
  if (boss.bossAliveSec >= 32 && !ctx.burstRespite) {
    boss.bossOvertimeTimer = (boss.bossOvertimeTimer ?? 0) - dt;
    if (boss.bossOvertimeTimer <= 0) {
      boss.bossOvertimeTimer = boss.bossAliveSec >= 45 ? 2.8 : 3.5;
      ctx.dangerZones.push({
        id: ctx.allocGameplayId(), kind: 'airstrike',
        x: Math.max(120, Math.min(WORLD_WIDTH - 120, serpent.headX + Math.cos(serpent.headAngle) * 135)),
        y: Math.max(120, Math.min(WORLD_HEIGHT - 120, serpent.headY + Math.sin(serpent.headAngle) * 135)),
        radius: 110, angle: 0, length: 0, charge: 0, maxCharge: 1.0,
        damage: 18 * bossDmgMult, activeTimer: 0.28, fired: false,
      });
    }
  }

  const hasPart = (key: string) => !boss.bossParts?.find((p) => p.key === key)?.destroyed;
  boss.fireCooldown -= dt * attackRate;
  boss.specialCooldown = (boss.specialCooldown ?? tierSpec.specialCooldown) - dt * attackRate;
  // Multi-Boss fairness throttle: cap simultaneous Boss danger zones on screen to 2 so escape lanes never lock up!
  if (boss.specialCooldown <= 0 && ctx.dangerZones.length >= 2) {
    boss.specialCooldown = 1.45;
  }

  const rot = boss.angle - Math.PI / 2;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const toWorld = (lx: number, ly: number) => ({
    x: boss.x + lx * cosR - ly * sinR,
    y: boss.y + lx * sinR + ly * cosR,
  });

  if (archetype === 'helicarrier') {
    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown;
      boss.recoil = 0.85;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;

      // Deck CIWS autocannons: fixed volley budget 18 * bossDmgMult across (4 + extra) shots
      const ciwsCount = 4 + extra;
      const ciwsDmg = (18 * bossDmgMult) / ciwsCount;
      const mounts: ReadonlyArray<readonly [number, number]> = [[-62, -108], [62, -108], [-72, 12], [72, 12]];
      for (let i = 0; i < ciwsCount; i += 1) {
        const [tx, ty] = mounts[i % mounts.length];
        const m = toWorld(tx, ty);
        const a = Math.atan2(tgt.y - m.y, tgt.x - m.x) + (i - (ciwsCount - 1) / 2) * 0.045;
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'yellow', kind: 'enemy_shell', denseVolley: true,
          x: m.x, y: m.y, vx: Math.cos(a) * 390, vy: Math.sin(a) * 390,
          radius: 5.5, damage: ciwsDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.4, maxTtl: 2.4,
        });
      }

      // Broadside VLS missiles every 2nd volley: fixed budget 16 * bossDmgMult across (2 + extra) rockets
      if (boss.attackSequence % 2 === 0) {
        const mCount = 2 + extra;
        const mDmg = (16 * bossDmgMult) / mCount;
        for (let i = 0; i < mCount; i += 1) {
          const side = i % 2 === 0 ? -1 : 1;
          const silo = toWorld(side * 68, -25 + Math.floor(i / 2) * 44);
          const a = base + (i - (mCount - 1) / 2) * 0.09;
          ctx.pushVfx('explosion', silo.x, silo.y, 20, '#ff6b2b', 0.2);
          ctx.projectiles.push({
            id: ctx.allocGameplayId(), fromPlayer: false, color: 'red', kind: 'enemy_missile',
            x: silo.x, y: silo.y, vx: Math.cos(a) * 305, vy: Math.sin(a) * 305,
            radius: 8.5, damage: mDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.8, maxTtl: 2.8,
          });
        }
      }
    }

    if (boss.specialCooldown <= 0 && hasPart('reactor')) {
      boss.specialCooldown = tierSpec.specialCooldown;
      const sweepArc = 0.96;
      const rel = ((base - boss.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const clampedCenter = boss.angle + Math.max(-0.55, Math.min(0.55, rel));
      const startAng = clampedCenter - sweepArc * 0.5;
      ctx.dangerZones.push({
        id: ctx.allocGameplayId(), kind: 'laser_sweep',
        x: boss.x + Math.cos(boss.angle) * 132, y: boss.y + Math.sin(boss.angle) * 132,
        radius: 23, angle: startAng, length: 620,
        charge: 0, maxCharge: tierSpec.telegraphSec,
        damage: 17 * bossDmgMult,
        activeTimer: sweepArc / tierSpec.sweepSpeed,
        fired: false, sweepSpeed: tierSpec.sweepSpeed, sourceEnemyId: boss.id,
      });
    }
    return;
  }

  // CYBER PRISM MATRIX: Dual Quantum Railgun Turrets + 4-Wing Criss-Cross Rotating Prism Laser Grid!
  if (archetype === 'cyber_matrix') {
    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown;
      boss.recoil = 0.85;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;
      const count = 4 + extra;
      const dmg = (19 * bossDmgMult) / count;
      const turrets = [toWorld(-66, 18), toWorld(66, 18)];
      for (let i = 0; i < count; i += 1) {
        const m = turrets[i % 2];
        const a = Math.atan2(tgt.y - m.y, tgt.x - m.x) + (i - (count - 1) / 2) * 0.055;
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'purple', kind: 'enemy_shell', denseVolley: true,
          x: m.x, y: m.y, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420,
          radius: 5.5, damage: dmg, splashRadius: 0, pierceLeft: 0, ttl: 2.3, maxTtl: 2.3,
        });
      }
    }
    if (boss.specialCooldown <= 0) {
      boss.specialCooldown = tierSpec.specialCooldown * 1.05;
      // Lock hover position while expanding surviving prism wings into a rotating criss-cross laser matrix!
      const activeBeams: number[] = [];
      if (hasPart('wing_fl')) activeBeams.push(0);
      if (hasPart('wing_fr')) activeBeams.push(Math.PI * 0.5);
      if (hasPart('wing_rl')) activeBeams.push(Math.PI);
      if (hasPart('reactor')) activeBeams.push(Math.PI * 1.5);
      const beamCount = Math.max(1, activeBeams.length);
      const activeDur = 1.55;
      boss.bossRootDuration = tierSpec.telegraphSec + activeDur;
      boss.bossRootTimer = boss.bossRootDuration;
      ctx.pushVfx('shockwave', boss.x, boss.y, 160, '#56e7ff', 0.55);
      for (const offset of activeBeams) {
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'laser_sweep',
          x: boss.x, y: boss.y, radius: 19, angle: base + offset + 0.35, length: 560,
          charge: 0, maxCharge: tierSpec.telegraphSec,
          damage: (18 * bossDmgMult) / Math.min(2, beamCount),
          activeTimer: activeDur,
          fired: false, sweepSpeed: tierSpec.sweepSpeed * 0.62, sourceEnemyId: boss.id,
        });
      }
    }
    return;
  }

  // CYBER ARBITER: Twin-Prong Charging Electromagnetic Rail-Lance + 4 Orbiting Fin-Funnels + Quantum Iaido Slash!
  if (archetype === 'cyber_arbiter') {
    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown * 0.94;
      boss.recoil = 0.95;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;

      // 1. Left Arm: Hyper-Velocity Twin-Prong Electromagnetic Rail-Lance piercing beam + twin shock bolts!
      if (hasPart('right_gatling')) {
        const muzzle = toWorld(-62, 122);
        const gunAim = Math.atan2(tgt.y - muzzle.y, tgt.x - muzzle.x);
        const beamEndX = muzzle.x + Math.cos(gunAim) * 560;
        const beamEndY = muzzle.y + Math.sin(gunAim) * 560;
        ctx.pushBeam(muzzle.x, muzzle.y, beamEndX, beamEndY, 'blue', 9, 0.26);
        ctx.pushVfx('shockwave', muzzle.x, muzzle.y, 44, '#38e8ff', 0.26);
        // Immediate lance impact along the target point + pair of fast rail-slugs
        ctx.damageSerpentArea(tgt.x, tgt.y, 34, 15 * bossDmgMult, 1.35, 0.12, true);
        for (const spread of [-0.07, 0.07]) {
          const a = gunAim + spread;
          ctx.projectiles.push({
            id: ctx.allocGameplayId(), fromPlayer: false, color: 'blue', kind: 'enemy_shell', denseVolley: false,
            x: muzzle.x, y: muzzle.y, vx: Math.cos(a) * 510, vy: Math.sin(a) * 510,
            radius: 6, damage: 6.5 * bossDmgMult, splashRadius: 0, pierceLeft: 0, ttl: 2.0, maxTtl: 2.0,
          });
        }
      }

      // 2. 4 Orbiting Cyber Fin-Funnels: Converging multi-angle crossfire laser needles!
      if (hasPart('missile_rack')) {
        const funnelCount = 4;
        const perFunnelDmg = (18 * bossDmgMult) / funnelCount;
        const orbBase = (boss.animPhase ?? 0) * 2.1;
        for (let i = 0; i < funnelCount; i += 1) {
          const oa = orbBase + (i * Math.PI) / 2;
          const fx = boss.x + Math.cos(oa) * 114;
          const fy = boss.y + Math.sin(oa) * 114;
          const fAim = Math.atan2(tgt.y - fy, tgt.x - fx);
          ctx.pushBeam(fx, fy, fx + Math.cos(fAim) * 260, fy + Math.sin(fAim) * 260, i % 2 === 0 ? 'purple' : 'blue', 4.5, 0.18);
          ctx.projectiles.push({
            id: ctx.allocGameplayId(), fromPlayer: false, color: 'purple', kind: 'enemy_shell', denseVolley: false,
            x: fx, y: fy, vx: Math.cos(fAim) * 440, vy: Math.sin(fAim) * 440,
            radius: 5.5, damage: perFunnelDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.2, maxTtl: 2.2,
          });
        }
      }
    }
    if (boss.specialCooldown <= 0) {
      boss.specialCooldown = tierSpec.specialCooldown * 0.90;
      if (hasPart('left_claw')) {
        const telegraph = tierSpec.telegraphSec * 0.72;
        boss.chargeTimer = telegraph;
        boss.maxCharge = telegraph;
        boss.bossDashAngle = base;
        boss.bossDashSpeed = 320;
        boss.bossDashTimer = 0.42;
        boss.bossStaggerTimer = 0.65;
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'mech_slam',
          x: boss.x + Math.cos(base) * 142, y: boss.y + Math.sin(base) * 142,
          radius: 118, angle: base, length: 0, charge: 0, maxCharge: telegraph,
          damage: 20 * bossDmgMult, activeTimer: 0.34, fired: false,
        });
      } else if (hasPart('reactor')) {
        const chest = toWorld(0, 4);
        const sweepArc = 1.05;
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'laser_sweep',
          x: chest.x, y: chest.y, radius: 22, angle: base - sweepArc * 0.5, length: 560,
          charge: 0, maxCharge: tierSpec.telegraphSec,
          damage: 17 * bossDmgMult, activeTimer: sweepArc / tierSpec.sweepSpeed,
          fired: false, sweepSpeed: tierSpec.sweepSpeed, sourceEnemyId: boss.id,
        });
      }
    }
    return;
  }

  // ALIEN BROODMOTHER: Ground Living Hive — Acid Mandible Fan Volley + Crystal Stinger Tail Bio-Beam!
  if (archetype === 'alien_broodmother') {
    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown * 1.05;
      boss.recoil = 0.9;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;
      const acidCount = 5 + extra;
      const acidDmg = (20 * bossDmgMult) / acidCount;
      const jaw = toWorld(0, 96);
      for (let i = 0; i < acidCount; i += 1) {
        const a = Math.atan2(tgt.y - jaw.y, tgt.x - jaw.x) + (i - (acidCount - 1) / 2) * 0.13;
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'green', kind: 'enemy_shell', denseVolley: true,
          x: jaw.x, y: jaw.y, vx: Math.cos(a) * 330, vy: Math.sin(a) * 330,
          radius: 6.5, damage: acidDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.6, maxTtl: 2.6,
        });
      }
    }
    if (boss.specialCooldown <= 0 && hasPart('stinger_tail')) {
      boss.specialCooldown = tierSpec.specialCooldown * 1.05;
      const tailTip = toWorld(0, -108);
      const sweepArc = 0.88;
      ctx.dangerZones.push({
        id: ctx.allocGameplayId(), kind: 'laser_sweep',
        x: tailTip.x, y: tailTip.y, radius: 22, angle: base - sweepArc * 0.5, length: 590,
        charge: 0, maxCharge: tierSpec.telegraphSec,
        damage: 17 * bossDmgMult,
        activeTimer: sweepArc / tierSpec.sweepSpeed,
        fired: false, sweepSpeed: tierSpec.sweepSpeed, sourceEnemyId: boss.id,
      });
    }
    return;
  }

  // ALIEN COLOSSUS: Pounce Lunge + Dual Crystal Scythe Cross-Slash + Dorsal Homing Crystal Spines!
  if (archetype === 'alien_colossus') {
    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown;
      boss.recoil = 0.85;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;
      if (hasPart('missile_rack')) {
        const sCount = 4 + extra;
        const sDmg = (22 * bossDmgMult) / sCount;
        const crests = [toWorld(-52, -52), toWorld(52, -52)];
        for (let i = 0; i < sCount; i += 1) {
          const origin = crests[i % 2];
          const a = Math.atan2(tgt.y - origin.y, tgt.x - origin.x) + (i - (sCount - 1) / 2) * 0.14;
          ctx.pushVfx('explosion', origin.x, origin.y, 18, '#4ade80', 0.22);
          ctx.projectiles.push({
            id: ctx.allocGameplayId(), fromPlayer: false, color: 'green', kind: 'enemy_missile',
            x: origin.x, y: origin.y, vx: Math.cos(a) * 320, vy: Math.sin(a) * 320,
            radius: 8, damage: sDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.7, maxTtl: 2.7,
          });
        }
      }
    }
    if (boss.specialCooldown <= 0 && (hasPart('left_claw') || hasPart('right_gatling'))) {
      boss.specialCooldown = tierSpec.specialCooldown * 0.94;
      const telegraph = tierSpec.telegraphSec * 0.78;
      boss.chargeTimer = telegraph;
      boss.maxCharge = telegraph;
      // Explosive short pounce lunge followed by heavy 0.9s recovery window!
      boss.bossDashAngle = base;
      boss.bossDashSpeed = 245;
      boss.bossDashTimer = 0.45;
      boss.bossStaggerTimer = 0.90;
      const slashOffsets = hasPart('left_claw') && hasPart('right_gatling') ? [-0.28, 0.28] : [0];
      for (const dAng of slashOffsets) {
        const a = base + dAng;
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'mech_slam',
          x: boss.x + Math.cos(a) * 134, y: boss.y + Math.sin(a) * 134,
          radius: 96, angle: a, length: 0, charge: 0, maxCharge: telegraph,
          damage: (21 * bossDmgMult) / slashOffsets.length, activeTimer: 0.34, fired: false,
        });
      }
    }
    return;
  }

  if (archetype === 'kaiju_mech') {
    // Sustained rapid-fire rotary Gatling stream (~13.3 rounds/s while 6-barrel cluster spins!)
    if (boss.gatlingBurstLeft && boss.gatlingBurstLeft > 0 && hasPart('right_gatling')) {
      boss.gatlingShotTimer = (boss.gatlingShotTimer ?? 0) - dt * attackRate;
      if (boss.gatlingShotTimer <= 0) {
        boss.gatlingShotTimer = 0.075;
        boss.gatlingBurstLeft -= 1;
        boss.recoil = 0.72;
        const muzzle = toWorld(-72, 106);
        const gunAim = Math.atan2(tgt.y - muzzle.y, tgt.x - muzzle.x);
        const jitter = (((boss.gatlingBurstLeft % 5) - 2) * 0.026);
        const a = gunAim + jitter;
        const roundDmg = boss.gatlingShotDamage ?? (3.2 * bossDmgMult);
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'orange', kind: 'enemy_shell', denseVolley: false,
          x: muzzle.x, y: muzzle.y, vx: Math.cos(a) * 435, vy: Math.sin(a) * 435,
          radius: 5.5, damage: roundDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.2, maxTtl: 2.2,
        });
      }
    }

    if (boss.fireCooldown <= 0) {
      boss.fireCooldown = tierSpec.fireCooldown;
      boss.recoil = 0.9;
      boss.attackSequence = (boss.attackSequence ?? 0) + 1;

      if (hasPart('right_gatling')) {
        // Queue a full high-RPM rotary Gatling burst (9..15 rapid rounds, preserving exact 30 * bossDmgMult budget!)
        const burstCount = 9 + extra * 2;
        boss.gatlingBurstLeft = burstCount;
        boss.gatlingShotTimer = 0;
        boss.gatlingShotDamage = (30 * bossDmgMult) / burstCount;
      }
      if (hasPart('missile_rack')) {
        const mCount = 2 + extra;
        const mDmg = (18 * bossDmgMult) / mCount;
        const pods = [toWorld(-50, -76), toWorld(50, -76)];
        for (let i = 0; i < mCount; i += 1) {
          const pod = pods[i % 2];
          const a = Math.atan2(tgt.y - pod.y, tgt.x - pod.x) + (i - (mCount - 1) / 2) * 0.1;
          ctx.pushVfx('explosion', pod.x, pod.y, 22, '#ff6b2b', 0.22);
          ctx.projectiles.push({
            id: ctx.allocGameplayId(), fromPlayer: false, color: 'red', kind: 'enemy_missile',
            x: pod.x, y: pod.y, vx: Math.cos(a) * 295, vy: Math.sin(a) * 295,
            radius: 9, damage: mDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.8, maxTtl: 2.8,
          });
        }
      }
    }

    if (boss.specialCooldown <= 0) {
      boss.specialCooldown = tierSpec.specialCooldown;
      const seq = (boss.attackSequence ?? 0);
      const wantLaser = hasPart('reactor') && (ctx.bossEnraged || (tierSpec.tier >= 2 && seq % 2 === 0));
      if (wantLaser) {
        const chest = toWorld(0, 8);
        const sweepArc = 1.04;
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'laser_sweep',
          x: chest.x, y: chest.y, radius: 24, angle: base - sweepArc * 0.5, length: 560,
          charge: 0, maxCharge: tierSpec.telegraphSec,
          damage: 17 * bossDmgMult,
          activeTimer: sweepArc / tierSpec.sweepSpeed,
          fired: false, sweepSpeed: tierSpec.sweepSpeed, sourceEnemyId: boss.id,
        });
      } else if (hasPart('left_claw')) {
        boss.chargeTimer = tierSpec.telegraphSec * 0.82;
        boss.maxCharge = tierSpec.telegraphSec * 0.82;
        ctx.dangerZones.push({
          id: ctx.allocGameplayId(), kind: 'mech_slam',
          x: boss.x + Math.cos(base) * 124, y: boss.y + Math.sin(base) * 124,
          radius: 108, angle: base, length: 0, charge: 0, maxCharge: tierSpec.telegraphSec * 0.82,
          damage: 19 * bossDmgMult, activeTimer: 0.34, fired: false,
        });
      }
    }
    return;
  }

  // Default: Dreadnought (Articulated Twin Cannons + Missile Well + Airstrike)
  if (boss.fireCooldown <= 0) {
    boss.fireCooldown = tierSpec.fireCooldown;
    boss.recoil = 1;
    if (hasPart('cannon')) {
      const cCount = 3 + extra;
      const cDmg = (15 * bossDmgMult) / cCount;
      for (let i = 0; i < cCount; i += 1) {
        const a = base + (i - (cCount - 1) / 2) * 0.11;
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'red', kind: 'enemy_shell',
          x: boss.x + Math.cos(a) * 44, y: boss.y + Math.sin(a) * 44,
          vx: Math.cos(a) * 335, vy: Math.sin(a) * 335,
          radius: 7.5, damage: cDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.7, maxTtl: 2.7,
        });
      }
    }
    if (hasPart('missile_rack')) {
      const mCount = 1 + extra;
      const mDmg = (9 * bossDmgMult) / mCount;
      for (let i = 0; i < mCount; i += 1) {
        const a = base + (i - (mCount - 1) / 2) * 0.14;
        ctx.projectiles.push({
          id: ctx.allocGameplayId(), fromPlayer: false, color: 'orange', kind: 'enemy_missile',
          x: boss.x - 28, y: boss.y - 28,
          vx: Math.cos(a) * 295, vy: Math.sin(a) * 295,
          radius: 8.5, damage: mDmg, splashRadius: 0, pierceLeft: 0, ttl: 2.9, maxTtl: 2.9,
        });
      }
    }
  }
  if (boss.specialCooldown <= 0 && hasPart('missile_rack')) {
    boss.specialCooldown = tierSpec.specialCooldown;
    ctx.dangerZones.push({
      id: ctx.allocGameplayId(), kind: 'airstrike',
      x: Math.max(120, Math.min(WORLD_WIDTH - 120, serpent.headX + Math.cos(serpent.headAngle) * 110)),
      y: Math.max(120, Math.min(WORLD_HEIGHT - 120, serpent.headY + Math.sin(serpent.headAngle) * 110)),
      radius: 80, angle: 0, length: 0, charge: 0, maxCharge: tierSpec.telegraphSec,
      damage: 14 * bossDmgMult, activeTimer: 0.28, fired: false,
    });
  }
}
