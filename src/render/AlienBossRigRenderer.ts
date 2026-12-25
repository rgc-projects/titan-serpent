import type { BossComponent, Enemy } from '../core/types';
import { ProceduralSpiderIk, type SpiderIkConfig } from './ProceduralSpiderIk';
import { spriteRegistry } from './SpriteRegistry';

interface AlienAnimState {
  lastAnimPhase: number;
  breathPhase: number;
  headYaw: number;
  tailYaw: number;
  jawOpen: number;
  sacSwell: number;
  slashBlend: number;
  crestFlare: number;
  smoothRecoil: number;
}

/**
 * Colossal 6-Legged Zerg Broodmother (Square-Cube Law Stout Proportions!):
 * Short, massive armored chitin pillar legs tucked close around the 204px carapace,
 * ponderous 0.64s deliberate stepping cadence so you feel 500 tons hauling forward!
 */
const BROODMOTHER_IK_CONFIG: SpiderIkConfig = {
  legs: [
    // Front pair (Group 0 Left, Group 1 Right — stout compact reach!)
    { hipX: -54, hipY: 36, homeX: -112, homeY: 74, femurLen: 46, tibiaLen: 50, group: 0, bendSign: -1, kneeArch: 9 },
    { hipX: 54, hipY: 36, homeX: 112, homeY: 74, femurLen: 46, tibiaLen: 50, group: 1, bendSign: 1, kneeArch: 9 },
    // Mid pair (Group 1 Left, Group 0 Right — heavy wide stabilizing pillars!)
    { hipX: -62, hipY: -2, homeX: -126, homeY: -8, femurLen: 48, tibiaLen: 52, group: 1, bendSign: -1, kneeArch: 10 },
    { hipX: 62, hipY: -2, homeX: 126, homeY: -8, femurLen: 48, tibiaLen: 52, group: 0, bendSign: 1, kneeArch: 10 },
    // Rear pair (Group 0 Left, Group 1 Right)
    { hipX: -50, hipY: -44, homeX: -108, homeY: -86, femurLen: 46, tibiaLen: 52, group: 0, bendSign: 1, kneeArch: 9 },
    { hipX: 50, hipY: -44, homeX: 108, homeY: -86, femurLen: 46, tibiaLen: 52, group: 1, bendSign: -1, kneeArch: 9 },
  ],
  stepThreshold: 26,
  stepDuration: 0.64,
  stepLiftPx: 14,
  leadTimeSec: 0.55,
  groupStaggerSec: 0.24,
  maxSimultaneous: 2,
  organicJitterPx: 4,
  style: 'alien',
  femurSprite: 'hd_alien_leg_femur',
  tibiaSprite: 'hd_alien_leg_tibia',
  femurThickness: 44,
  tibiaThickness: 40,
  kneeCapRadius: 10,
  footprintColor: '#22c55e',
  footprintRimColor: '#86efac',
};

/** Compact 4-Legged Alien Scythe Colossus Scorpion-Gait IK Rig (muscular stout legs behind twin scythes!) */
const COLOSSUS_IK_CONFIG: SpiderIkConfig = {
  legs: [
    { hipX: -42, hipY: 6, homeX: -90, homeY: 28, femurLen: 40, tibiaLen: 44, group: 0, bendSign: -1, kneeArch: 8 },
    { hipX: 42, hipY: 6, homeX: 90, homeY: 28, femurLen: 40, tibiaLen: 44, group: 1, bendSign: 1, kneeArch: 8 },
    { hipX: -40, hipY: -34, homeX: -88, homeY: -66, femurLen: 42, tibiaLen: 46, group: 1, bendSign: 1, kneeArch: 8 },
    { hipX: 40, hipY: -34, homeX: 88, homeY: -66, femurLen: 42, tibiaLen: 46, group: 0, bendSign: -1, kneeArch: 8 },
  ],
  stepThreshold: 26,
  stepDuration: 0.44,
  stepLiftPx: 13,
  leadTimeSec: 0.30,
  groupStaggerSec: 0.14,
  maxSimultaneous: 2,
  organicJitterPx: 3,
  style: 'alien',
  femurSprite: 'hd_alien_leg_femur',
  tibiaSprite: 'hd_alien_leg_tibia',
  femurThickness: 34,
  tibiaThickness: 32,
  kneeCapRadius: 8,
  footprintColor: '#22c55e',
  footprintRimColor: '#86efac',
};

function damp(cur: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return cur;
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function clampAngleDiff(target: number, base: number, limit: number): number {
  let d = ((target - base + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (d > limit) d = limit;
  if (d < -limit) d = -limit;
  return d;
}

/**
 * Articulated multi-part 2D cutout bio-rig renderer for World 3 Alien Bosses:
 * 1. `泽拉虫群母体` (Broodmother): Ground-bound 6-leg World-Space 2-Bone IK Hexapod crawler
 *    with alternating tripod stepping, planted footprints, rooted egg-sac gestation swell,
 *    chomping golden mandibles, and aiming crystal stinger tail.
 * 2. `晶核巨蝎皇` (Colossus): 4-leg World-Space 2-Bone IK Scorpion crawler with flaring
 *    dorsal spore crests, swiveling beast head, and twin emerald crystal scythe cross-slashes.
 */
export class AlienBossRigRenderer {
  private readonly states = new Map<number, AlienAnimState>();
  private readonly spiderIk = new ProceduralSpiderIk();

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  private stepState(boss: Enemy): AlienAnimState {
    let st = this.states.get(boss.id);
    const curPhase = boss.animPhase ?? 0;
    if (!st) {
      st = {
        lastAnimPhase: curPhase,
        breathPhase: (boss.id * 1.37) % (Math.PI * 2),
        headYaw: 0,
        tailYaw: 0,
        jawOpen: 0,
        sacSwell: 0,
        slashBlend: 0,
        crestFlare: 0,
        smoothRecoil: 0,
      };
      this.states.set(boss.id, st);
      if (this.states.size > 16) {
        const first = this.states.keys().next().value;
        if (first !== undefined) this.states.delete(first);
      }
    }
    const rawDt = curPhase - st.lastAnimPhase;
    const dt = rawDt >= 0 && rawDt < 0.25 ? rawDt : 0;
    st.lastAnimPhase = curPhase;

    const rooted = Boolean(boss.bossRootTimer && boss.bossRootTimer > 0);
    st.breathPhase += dt * (rooted ? 5.2 : 2.5);

    const aimPart = boss.bossParts?.find((p) => !p.destroyed && p.aimAngle !== undefined);
    const relAim = aimPart?.aimAngle !== undefined ? clampAngleDiff(aimPart.aimAngle, boss.angle, 0.55) : 0;
    st.headYaw = damp(st.headYaw, relAim * 0.65, 7.0, dt);
    st.tailYaw = damp(st.tailYaw, clampAngleDiff(aimPart?.aimAngle ?? boss.angle, boss.angle, 0.9) * 0.52, 5.0, dt);
    st.smoothRecoil = damp(st.smoothRecoil, boss.recoil, 14.0, dt);

    const rootP = rooted && boss.bossRootDuration
      ? 1 - Math.max(0, Math.min(1, (boss.bossRootTimer ?? 0) / boss.bossRootDuration))
      : 0;
    st.sacSwell = damp(st.sacSwell, rooted ? 0.35 + rootP * 0.85 : 0, 7.5, dt);
    st.jawOpen = damp(st.jawOpen, st.smoothRecoil * 0.85 + (rooted ? 0.25 : 0), 12.0, dt);

    const charging = Boolean(boss.chargeTimer && boss.chargeTimer > 0);
    const dashing = Boolean(boss.bossDashTimer && boss.bossDashTimer > 0);
    const wantSlash = dashing ? 1.0 : charging ? -0.85 : 0;
    st.slashBlend = damp(st.slashBlend, wantSlash, dashing ? 18.0 : 8.5, dt);
    st.crestFlare = damp(st.crestFlare, st.smoothRecoil * 0.9 + (dashing ? 0.5 : 0), 10.0, dt);

    return st;
  }

  private drawPart(
    key: `hd_${string}`,
    x: number,
    y: number,
    drawH: number,
    rot = 0,
    mirrorX = false,
    pivotNx = 0.5,
    pivotNy = 0.5,
    scaleX = 1,
    scaleY = 1,
  ): void {
    const sp = spriteRegistry.get(key);
    if (!sp) return;
    const drawW = drawH * (sp.width / Math.max(1, sp.height));
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale((mirrorX ? -1 : 1) * scaleX, scaleY);
    ctx.drawImage(sp, -drawW * pivotNx, -drawH * pivotNy, drawW, drawH);
    ctx.restore();
  }

  private drawSeveredBioSocket(x: number, y: number, time: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#180c24';
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4c1d95';
    ctx.lineWidth = 3;
    ctx.stroke();
    const p = 0.55 + 0.45 * Math.sin(time * 10 + x);
    ctx.fillStyle = `rgba(74, 222, 128, ${(0.55 * p).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(0, 0, 8 + p * 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /** World 3 Boss 1: Ground-Bound Living Zerg Broodmother (`泽拉虫群母体`, 6-leg World-Space 2-Bone IK Crawler!) */
  renderBroodmother(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const st = this.stepState(boss);
    const rot = boss.angle - Math.PI / 2;
    const breath = Math.sin(st.breathPhase);
    const rooted = Boolean(boss.bossRootTimer && boss.bossRootTimer > 0);
    const part = (k: BossComponent['key']) => boss.bossParts?.find((p) => p.key === k);
    const sacLAlive = !part('sac_left')?.destroyed;
    const sacRAlive = !part('sac_right')?.destroyed;
    const tailAlive = !part('stinger_tail')?.destroyed;

    // 1. Update & Render World-Space 6-Legged Hexapod IK Crawling Gait (in unrotated world frame!)
    const spreadScale = rooted ? 1.14 : 1.0;
    const motion = this.spiderIk.update(boss, BROODMOTHER_IK_CONFIG, spreadScale, rooted);

    // Pulsing emerald bio-creep aura beneath body when rooted for egg-sac gestation
    if (rooted || st.sacSwell > 0.08) {
      const creepR = 128 + st.sacSwell * 38;
      const cg = ctx.createRadialGradient(0, 0, 34, 0, 0, creepR);
      cg.addColorStop(0, `rgba(74, 222, 128, ${(0.30 * st.sacSwell).toFixed(3)})`);
      cg.addColorStop(0.7, `rgba(34, 197, 94, ${(0.22 * st.sacSwell).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(34, 197, 94, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(0, 0, creepR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(134, 239, 172, ${(0.58 * st.sacSwell).toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.arc(0, 0, creepR * 0.94, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Grounded heavy bio-shadow under thorax
    ctx.fillStyle = 'rgba(10, 6, 24, 0.46)';
    ctx.beginPath();
    ctx.ellipse(10 + motion.offsetX, 16 + motion.offsetY, 108, 102, 0, 0, Math.PI * 2);
    ctx.fill();

    // Render all 6 articulated 2-bone IK legs + world-space claw footprints + lifted shadows!
    this.spiderIk.render(ctx, boss, BROODMOTHER_IK_CONFIG, time, rooted);

    // 2. Render heavy swaying Thorax, Tail, Mandibles & Egg-Sacs riding atop the stepping legs!
    ctx.save();
    ctx.translate(motion.offsetX, motion.offsetY + motion.heaveY * 0.55);
    ctx.rotate(rot);

    // Articulated Crystal Stinger Tail (swings independently from rear carapace)
    if (tailAlive) {
      const tailSway = Math.sin(st.breathPhase * 0.8) * 0.12 + st.tailYaw;
      this.drawPart('hd_alien_hive_tail', 0, -54, 128, tailSway, false, 0.5, 0.92);
    } else {
      this.drawSeveredBioSocket(0, -76, time);
    }

    // Chomping Golden Mandible Jaws (mounted at front-left & front-right of thorax!)
    const jawAngle = 0.14 + st.jawOpen * 0.38 + breath * 0.04;
    this.drawPart('hd_alien_hive_jaw', -34, 62, 82, jawAngle, false, 0.24, 0.18);
    this.drawPart('hd_alien_hive_jaw', 34, 62, 82, -jawAngle, true, 0.24, 0.18);

    // Massive Pulsing Central Bio-Hive Thorax (monolithic 202px carapace dominates the silhouette!)
    const thoraxScale = 1 + breath * 0.02 + st.sacSwell * 0.04 + motion.scalePulse;
    this.drawPart('hd_alien_hive_thorax', 0, 6, 202, 0, false, 0.5, 0.5, thoraxScale, thoraxScale);

    // Left & Right Translucent Swelling Brood Egg-Sacs (destructible!)
    const sacScale = 1 + breath * 0.035 + st.sacSwell * 0.22;
    if (sacLAlive) {
      this.drawPart('hd_alien_hive_sac', -82, 12, 106, -0.18 - st.sacSwell * 0.08, false, 0.5, 0.5, sacScale, sacScale);
    } else {
      this.drawSeveredBioSocket(-78, 14, time);
    }
    if (sacRAlive) {
      this.drawPart('hd_alien_hive_sac', 82, 12, 106, 0.18 + st.sacSwell * 0.08, true, 0.5, 0.5, sacScale, sacScale);
    } else {
      this.drawSeveredBioSocket(78, 14, time);
    }

    // Pulsing Emerald Neural Core Glow
    const coreR = 26 + Math.sin(time * (boss.bossPhase === 2 ? 14 : 6)) * 5 + st.sacSwell * 10;
    const g = ctx.createRadialGradient(0, 8, 2, 0, 8, coreR);
    g.addColorStop(0, '#ecfdf5');
    g.addColorStop(0.45, 'rgba(74, 222, 128, 0.68)');
    g.addColorStop(1, 'rgba(74, 222, 128, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 8, coreR, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  /** World 3 Boss 2: Articulated Pouncing Alien Scythe Colossus (`晶核巨蝎皇`, 4-leg World-Space 2-Bone IK Scorpion!) */
  renderColossus(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const st = this.stepState(boss);
    const rot = boss.angle - Math.PI / 2;
    const breath = Math.sin(st.breathPhase);
    const part = (k: BossComponent['key']) => boss.bossParts?.find((p) => p.key === k);
    const rightArmAlive = !part('left_claw')?.destroyed;
    const leftArmAlive = !part('right_gatling')?.destroyed;
    const crestAlive = !part('missile_rack')?.destroyed;
    const charging = Boolean(boss.chargeTimer && boss.chargeTimer > 0);

    // 1. Update & Render 4 Articulated 2-Bone Scorpion Crawler Legs in World Space
    const spreadScale = charging ? 0.90 : 1.0;
    const motion = this.spiderIk.update(boss, COLOSSUS_IK_CONFIG, spreadScale, charging);

    // Grounded heavy hunter shadow
    ctx.fillStyle = 'rgba(10, 6, 24, 0.44)';
    ctx.beginPath();
    ctx.ellipse(10 + motion.offsetX, 14 + motion.offsetY, 84, 72, 0, 0, Math.PI * 2);
    ctx.fill();

    this.spiderIk.render(ctx, boss, COLOSSUS_IK_CONFIG, time, charging);

    // 2. Render Bio-Titan Upper Body, Flaring Crests, Twin Emerald Scythes & Swiveling Head
    ctx.save();
    ctx.translate(motion.offsetX, motion.offsetY + motion.heaveY * 0.45);
    ctx.rotate(rot);

    if (crestAlive) {
      const flare = 0.18 + st.crestFlare * 0.34 + breath * 0.04;
      this.drawPart('hd_alien_rex_crest', -34, -36, 94, -flare, false, 0.78, 0.72);
      this.drawPart('hd_alien_rex_crest', 34, -36, 94, flare, true, 0.78, 0.72);
    } else {
      this.drawSeveredBioSocket(-32, -46, time);
      this.drawSeveredBioSocket(32, -46, time);
    }

    const lungeY = Math.max(0, st.slashBlend) * 14;
    ctx.save();
    ctx.translate(0, lungeY);
    const torsoScale = 1 + breath * 0.018 + motion.scalePulse;
    this.drawPart('hd_alien_rex_torso', 0, -4, 152, 0, false, 0.5, 0.5, torsoScale, torsoScale);

    const swing = st.slashBlend * 0.62;
    if (rightArmAlive) {
      this.drawPart('hd_alien_rex_scythe', 58, -10, 146, -0.18 + swing, false, 0.14, 0.16);
    } else {
      this.drawSeveredBioSocket(62, -10, time);
    }
    if (leftArmAlive) {
      this.drawPart('hd_alien_rex_scythe', -58, -10, 146, 0.18 - swing, true, 0.14, 0.16);
    } else {
      this.drawSeveredBioSocket(-62, -10, time);
    }

    if (st.slashBlend > 0.35) {
      const a = Math.min(1, (st.slashBlend - 0.35) / 0.65);
      ctx.strokeStyle = `rgba(134, 239, 172, ${(0.78 * a).toFixed(3)})`;
      ctx.lineWidth = 6 * a;
      ctx.beginPath();
      ctx.arc(0, 62, 74, -0.85, Math.PI + 0.85, false);
      ctx.stroke();
    }

    this.drawPart('hd_alien_rex_head', 0, 26, 86, st.headYaw, false, 0.5, 0.45);
    ctx.restore();
    ctx.restore();
  }
}
