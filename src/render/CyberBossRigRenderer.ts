import type { BossComponent, Enemy } from '../core/types';
import { ProceduralSpiderIk, type SpiderIkConfig } from './ProceduralSpiderIk';
import { spriteRegistry } from './SpriteRegistry';

interface CyberAnimState {
  lastAnimPhase: number;
  walkCycle: number;
  moveWeight: number;
  breathPhase: number;
  headYaw: number;
  turretAim: number;
  wingExpand: number;
  wingOrbit: number;
  katanaSwing: number;
  lanceCharge: number;
  funnelOrbit: number;
  funnelDeploy: number;
  smoothRecoil: number;
}

/**
 * Colossal 4-Legged Halo-Scarab Cyber Spider-Fortress (Square-Cube Law Stout Proportions!):
 * Short, massively thick 46px hydraulic pillar legs tucked tightly around the 168px octagonal bunker,
 * marching ONE ponderous 0.70s hydraulic step at a time (咚... 咚... 咚...) along its fortress patrol!
 */
const CYBER_MATRIX_IK_CONFIG: SpiderIkConfig = {
  legs: [
    // Front-Left & Front-Right stout hydraulic pillars (compact bunker stance!)
    { hipX: -54, hipY: 46, homeX: -116, homeY: 94, femurLen: 48, tibiaLen: 52, group: 0, bendSign: -1, kneeArch: 9 },
    { hipX: 54, hipY: 46, homeX: 116, homeY: 94, femurLen: 48, tibiaLen: 52, group: 1, bendSign: 1, kneeArch: 9 },
    // Rear-Left & Rear-Right stout hydraulic pillars (one-at-a-time heavy Scarab march!)
    { hipX: -54, hipY: -46, homeX: -116, homeY: -94, femurLen: 48, tibiaLen: 52, group: 1, bendSign: 1, kneeArch: 9 },
    { hipX: 54, hipY: -46, homeX: 116, homeY: -94, femurLen: 48, tibiaLen: 52, group: 0, bendSign: -1, kneeArch: 9 },
  ],
  stepThreshold: 26,
  stepDuration: 0.70,
  stepLiftPx: 14,
  leadTimeSec: 0.50,
  groupStaggerSec: 0.28,
  maxSimultaneous: 1,
  organicJitterPx: 0,
  style: 'cyber',
  femurSprite: 'hd_cyber_leg_femur',
  tibiaSprite: 'hd_cyber_leg_tibia',
  femurThickness: 46,
  tibiaThickness: 44,
  kneeCapRadius: 10,
  footprintColor: '#38e8ff',
  footprintRimColor: '#f454d8',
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
 * Articulated multi-part 2D cutout mecha/fortress renderer for World 2 Cyber AI Bosses:
 * 1. `星网棱镜堡垒` (Cyber Spider-Matrix): Colossal 4-legged stout-pillar Hydraulic Spider-Fortress
 *    (Halo Scarab proportions) with slow one-by-one stepping, Siege Anchor lock stance,
 *    4 expanding prism emitter pylons, and 360° independent dorsal railgun turrets.
 * 2. `量子仲裁者` (Cyber Arbiter): Original Winged Gundam/Armored-Core Cyber-Assassin with
 *    Twin-Prong Charging Electromagnetic Rail-Lance, Neon-Magenta Plasma Katana, and
 *    4 independently detaching & orbiting Cyber Fin-Funnel Bit-Blades (ZERO Kaiju/Gatling reskin!).
 */
export class CyberBossRigRenderer {
  private readonly states = new Map<number, CyberAnimState>();
  private readonly spiderIk = new ProceduralSpiderIk();

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  private stepState(boss: Enemy): CyberAnimState {
    let st = this.states.get(boss.id);
    const curPhase = boss.animPhase ?? 0;
    if (!st) {
      st = {
        lastAnimPhase: curPhase,
        walkCycle: 0,
        moveWeight: 0,
        breathPhase: (boss.id * 1.13) % (Math.PI * 2),
        headYaw: 0,
        turretAim: 0,
        wingExpand: 0,
        wingOrbit: 0,
        katanaSwing: 0,
        lanceCharge: 0,
        funnelOrbit: 0,
        funnelDeploy: 0,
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

    const spd = Math.hypot(boss.vx, boss.vy);
    st.moveWeight = damp(st.moveWeight, Math.min(1, spd / 56), 6.5, dt);
    st.walkCycle += dt * (1.4 + st.moveWeight * 4.8);
    st.breathPhase += dt * 3.0;

    const aimPart = boss.bossParts?.find((p) => !p.destroyed && p.aimAngle !== undefined);
    // Full 360-degree turret tracking so patrolling Scarab fortress tracks player from any flank!
    const fullRelAim = aimPart?.aimAngle !== undefined ? clampAngleDiff(aimPart.aimAngle, boss.angle, Math.PI) : 0;
    st.headYaw = damp(st.headYaw, clampAngleDiff(aimPart?.aimAngle ?? boss.angle, boss.angle, 0.55) * 0.72, 9.0, dt);
    // Shortest-angle damp for full 360 turret rotation
    const turretDelta = ((fullRelAim - st.turretAim + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    st.turretAim += turretDelta * (1 - Math.exp(-9.0 * dt));
    st.smoothRecoil = damp(st.smoothRecoil, boss.recoil, 14.0, dt);

    const lockedLaser = Boolean(boss.bossRootTimer && boss.bossRootTimer > 0);
    st.wingExpand = damp(st.wingExpand, lockedLaser ? 1.0 : 0.0, 5.5, dt);
    st.wingOrbit += dt * (lockedLaser ? 1.25 : 0.35);

    const charging = Boolean(boss.chargeTimer && boss.chargeTimer > 0);
    const dashing = Boolean(boss.bossDashTimer && boss.bossDashTimer > 0);
    const wantSwing = dashing ? 1.0 : charging ? -0.9 : 0;
    st.katanaSwing = damp(st.katanaSwing, wantSwing, dashing ? 20.0 : 9.0, dt);

    // Rail-Lance charge ramps smoothly as fireCooldown approaches 0, flashes on recoil!
    const preFireCharge = boss.fireCooldown > 0 && boss.fireCooldown < 0.55 ? 1 - boss.fireCooldown / 0.55 : 0;
    st.lanceCharge = damp(st.lanceCharge, Math.max(preFireCharge, st.smoothRecoil), 12.0, dt);

    // Fin-Funnels smoothly detach & orbit wider during combat volleys!
    const wantDeploy = st.smoothRecoil > 0.15 || preFireCharge > 0.25 || dashing ? 1.0 : 0.28;
    st.funnelDeploy = damp(st.funnelDeploy, wantDeploy, 4.5, dt);
    st.funnelOrbit += dt * (0.9 + st.funnelDeploy * 1.4);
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

  private drawSeveredCyberSocket(x: number, y: number, time: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#0c1328';
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    if (Math.sin(time * 26 + x) > 0.3) {
      ctx.strokeStyle = '#f454d8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, -4); ctx.lineTo(2, 0); ctx.lineTo(10, 8);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** World 2 Boss 1: Colossal 4-Legged Stout-Pillar Cyber Spider-Fortress (`星网棱镜堡垒`) */
  renderMatrix(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const st = this.stepState(boss);
    const rot = boss.angle - Math.PI / 2;
    const breath = Math.sin(st.breathPhase);
    const lockedLaser = Boolean(boss.bossRootTimer && boss.bossRootTimer > 0);
    const part = (k: BossComponent['key']) => boss.bossParts?.find((p) => p.key === k);
    const flAlive = !part('wing_fl')?.destroyed;
    const frAlive = !part('wing_fr')?.destroyed;
    const rlAlive = !part('wing_rl')?.destroyed;

    // 1. Update & Render World-Space 4-Legged Stout Hydraulic Scarab IK Gait!
    const spreadScale = lockedLaser ? 1.12 : 1.0;
    const motion = this.spiderIk.update(boss, CYBER_MATRIX_IK_CONFIG, spreadScale, lockedLaser);

    // Massive grounded bunker shadow
    ctx.fillStyle = 'rgba(6, 10, 26, 0.50)';
    ctx.beginPath();
    ctx.ellipse(12 + motion.offsetX, 18 + motion.offsetY, 114, 108, 0, 0, Math.PI * 2);
    ctx.fill();

    // Render all 4 stout hydraulic pillar legs + stomp shock rings + siege anchor clamps!
    this.spiderIk.render(ctx, boss, CYBER_MATRIX_IK_CONFIG, time, lockedLaser);

    // 2. Render Heavy Monolithic Bunker Chassis, Prism Pylons, 360° Railguns & Drone Bay
    ctx.save();
    ctx.translate(motion.offsetX, motion.offsetY + motion.heaveY * 0.55);
    ctx.rotate(rot);

    // Holographic tactical perimeter ring
    ctx.save();
    ctx.rotate(st.wingOrbit * 0.4);
    ctx.strokeStyle = st.wingExpand > 0.2 ? 'rgba(244, 84, 216, 0.58)' : 'rgba(56, 232, 255, 0.32)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.arc(0, 0, 108 + st.wingExpand * 22, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 4 Radial Prism Laser Emitter Pylons
    const spread = 1 + st.wingExpand * 0.28 + breath * 0.02;
    const wings: ReadonlyArray<[number, number, boolean, number]> = [
      [-78 * spread, 50 * spread, flAlive, 0.65],
      [78 * spread, 50 * spread, frAlive, -0.65],
      [-74 * spread, -60 * spread, rlAlive, 2.45],
      [74 * spread, -60 * spread, rlAlive, -2.45],
    ];
    for (const [wx, wy, alive, wRot] of wings) {
      if (!alive) continue;
      ctx.strokeStyle = st.wingExpand > 0.2 ? 'rgba(244, 84, 216, 0.78)' : 'rgba(56, 232, 255, 0.52)';
      ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(wx, wy); ctx.stroke();
      this.drawPart('hd_cyber_matrix_wing', wx, wy, 96, wRot + Math.sin(time * 2.5 + wx) * 0.04, false, 0.5, 0.5);
    }

    // Rear Holographic Drone Catapult Bay
    if (rlAlive) {
      this.drawPart('hd_cyber_matrix_bay', 0, -80, 90, Math.PI, false, 0.5, 0.5);
    } else {
      this.drawSeveredCyberSocket(0, -76, time);
    }

    // Monolithic 168px Octagonal Central AI Mainframe Core
    const coreScale = 1 + breath * 0.012 + motion.scalePulse;
    this.drawPart('hd_cyber_matrix_core', 0, 4, 168, 0, false, 0.5, 0.5, coreScale, coreScale);

    // Left & Right Full-360° Independently Aiming Quantum Railgun Turrets
    const kick = st.smoothRecoil * 7;
    for (const sx of [-62, 62]) {
      ctx.save();
      ctx.translate(sx, 20);
      ctx.rotate(st.turretAim);
      this.drawPart('hd_cyber_matrix_turret', 0, -kick, 78, 0, false, 0.5, 0.35);
      if (st.smoothRecoil > 0.35) {
        ctx.fillStyle = 'rgba(56, 232, 255, 0.92)';
        ctx.beginPath(); ctx.arc(-8, 44 - kick, 5.5, 0, Math.PI * 2); ctx.arc(8, 44 - kick, 5.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Radiant Center Data Prism Pulse
    const coreR = 26 + Math.sin(time * 10) * 4 + st.wingExpand * 12;
    const g = ctx.createRadialGradient(0, 4, 2, 0, 4, coreR);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, st.wingExpand > 0.3 ? 'rgba(244, 84, 216, 0.78)' : 'rgba(56, 232, 255, 0.74)');
    g.addColorStop(1, 'rgba(56, 232, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 4, coreR, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  /**
   * World 2 Boss 2: Original Winged Cyber-Assassin (`量子仲裁者 · 零式幻影机神`)
   * Completely distinct from Map 1 Kaiju Mech — ZERO gatling, ZERO missile pods!
   * Features: Twin-Prong Charging Electromagnetic Rail-Lance + Neon-Magenta Plasma Katana
   * + 4 Physically Detaching & Orbiting Cyber Fin-Funnel Bit-Blades + Plasma Wing-Wake!
   */
  renderArbiter(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const st = this.stepState(boss);
    const rot = boss.angle - Math.PI / 2;
    const breath = Math.sin(st.breathPhase);
    const stride = Math.sin(st.walkCycle) * st.moveWeight;
    const part = (k: BossComponent['key']) => boss.bossParts?.find((p) => p.key === k);
    const katanaAlive = !part('left_claw')?.destroyed;
    const lanceAlive = !part('right_gatling')?.destroyed;
    const funnelsAlive = !part('missile_rack')?.destroyed;
    const dashing = Boolean(boss.bossDashTimer && boss.bossDashTimer > 0);
    const aimPart = boss.bossParts?.find((p) => !p.destroyed && p.aimAngle !== undefined);
    const targetRelAng = aimPart?.aimAngle !== undefined ? clampAngleDiff(aimPart.aimAngle, boss.angle, Math.PI) : 0;

    ctx.save();
    ctx.rotate(rot);

    // 1. Sleek hover-skate shadow + quantum dash afterimage trail
    ctx.fillStyle = 'rgba(6, 10, 26, 0.42)';
    ctx.beginPath();
    ctx.ellipse(12, 16, 82, 70, 0, 0, Math.PI * 2);
    ctx.fill();

    // Twin Cyan/Magenta Cyber Energy Wing Thruster Ribbons (Armored Core / Gundam silhouette!)
    const wingLen = (dashing ? 148 : 88) + Math.sin(time * 16) * 10;
    for (const side of [-1, 1]) {
      const wg = ctx.createLinearGradient(side * 28, -24, side * 78, -24 - wingLen);
      wg.addColorStop(0, dashing ? 'rgba(244, 84, 216, 0.78)' : 'rgba(56, 232, 255, 0.62)');
      wg.addColorStop(0.55, 'rgba(244, 84, 216, 0.34)');
      wg.addColorStop(1, 'rgba(56, 232, 255, 0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(side * 20, -18);
      ctx.lineTo(side * 58, -32);
      ctx.lineTo(side * 86, -24 - wingLen);
      ctx.lineTo(side * 34, -22 - wingLen * 0.72);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Cyber Hover-Skate Greave Legs
    this.drawPart('hd_cyber_arb_leg', -30, 38 + stride * 12, 74, -stride * 0.08, false, 0.5, 0.25);
    this.drawPart('hd_cyber_arb_leg', 30, 38 - stride * 12, 74, stride * 0.08, true, 0.5, 0.25);

    // 3. Upper Body Chassis (agile counter-twist into Iaido slash!)
    const twist = st.katanaSwing * 0.28;
    const lungeY = Math.max(0, st.katanaSwing) * 14;
    ctx.save();
    ctx.translate(0, lungeY);
    ctx.rotate(twist);

    // 4. Left Arm: Twin-Prong Charging Electromagnetic Rail-Lance (REPLACES static gatling!)
    if (lanceAlive) {
      const kick = st.smoothRecoil * 12;
      const aimRel = clampAngleDiff(aimPart?.aimAngle ?? boss.angle, boss.angle, 0.65);
      ctx.save();
      ctx.translate(-62, -6);
      ctx.rotate(aimRel * 0.55);
      this.drawPart('hd_cyber_arb_lance', 0, -kick, 162, 0, false, 0.5, 0.16);

      // Visible sequential cyan magnetic acceleration pulse racing between the twin prongs!
      if (st.lanceCharge > 0.08) {
        const ch = st.lanceCharge;
        const railGlow = ctx.createLinearGradient(0, 26 - kick, 0, 134 - kick);
        railGlow.addColorStop(0, `rgba(244, 84, 216, ${(0.55 * ch).toFixed(3)})`);
        railGlow.addColorStop(0.5, `rgba(56, 232, 255, ${(0.88 * ch).toFixed(3)})`);
        railGlow.addColorStop(1, `rgba(255, 255, 255, ${(0.95 * ch).toFixed(3)})`);
        ctx.fillStyle = railGlow;
        ctx.fillRect(-3.5, 26 - kick, 7, 108 * Math.min(1, ch * 1.15));

        // Muzzle plasma ring at split-prong tip
        const tipY = 132 - kick;
        const tipR = 10 + ch * 14;
        const g = ctx.createRadialGradient(0, tipY, 2, 0, tipY, tipR);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, `rgba(56, 232, 255, ${(0.9 * ch).toFixed(3)})`);
        g.addColorStop(1, 'rgba(56, 232, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, tipY, tipR, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else {
      this.drawSeveredCyberSocket(-62, -6, time);
    }

    // 5. Right Arm: Colossal Neon-Magenta Plasma Katana (wide-arc Quantum Iaido Slash!)
    if (katanaAlive) {
      const swordAngle = -0.35 + st.katanaSwing * 1.15;
      this.drawPart('hd_cyber_arb_katana', 62, -6, 182, swordAngle, false, 0.48, 0.14);
      if (st.katanaSwing > 0.25) {
        const a = Math.min(1, (st.katanaSwing - 0.25) / 0.75);
        ctx.strokeStyle = `rgba(244, 84, 216, ${(0.88 * a).toFixed(3)})`;
        ctx.lineWidth = 10 * a;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 32, 118, -0.35, Math.PI * 0.92);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.85 * a).toFixed(3)})`;
        ctx.lineWidth = 3.5 * a;
        ctx.beginPath();
        ctx.arc(0, 32, 118, -0.25, Math.PI * 0.85);
        ctx.stroke();
      }
    } else {
      this.drawSeveredCyberSocket(62, -6, time);
    }

    // 6. Sleek Cyber-Samurai Torso & Horned Helmet
    this.drawPart('hd_cyber_arb_torso', 0, -2, 140, 0, false, 0.5, 0.5, 1 + breath * 0.014, 1 + breath * 0.014);
    this.drawPart('hd_cyber_arb_head', 0, 16, 82, st.headYaw, false, 0.5, 0.45);
    ctx.restore();

    // 7. 4 Physically Detaching & Orbiting Cyber Fin-Funnel Bit-Blades (Gundam / AC6 signature!)
    if (funnelsAlive) {
      const deploy = st.funnelDeploy;
      const dockedPos: ReadonlyArray<[number, number, number]> = [
        [-74, -46, -0.38],
        [-102, -16, -0.58],
        [74, -46, 0.38],
        [102, -16, 0.58],
      ];
      for (let i = 0; i < 4; i += 1) {
        const [dx0, dy0, drot] = dockedPos[i];
        const orbAng = st.funnelOrbit + (i * Math.PI) / 2;
        const orbR = 114 + Math.sin(time * 4 + i * 1.7) * 8;
        const ox = Math.cos(orbAng) * orbR;
        const oy = Math.sin(orbAng) * orbR;
        const fx = dx0 + (ox - dx0) * deploy;
        const fy = dy0 + (oy - dy0) * deploy;
        // Aim smoothly toward target when deployed!
        const fRot = drot * (1 - deploy) + targetRelAng * deploy;

        // Faint cyan quantum data-link filament to backpack when deployed
        if (deploy > 0.35) {
          ctx.strokeStyle = `rgba(56, 232, 255, ${(0.22 * deploy).toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(fx, fy); ctx.stroke();
        }
        this.drawPart('hd_cyber_arb_funnel', fx, fy, 66, fRot, false, 0.5, 0.5);
        // Glowing emitter tip pulse
        if (st.smoothRecoil > 0.2 || st.lanceCharge > 0.3) {
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(fRot);
          ctx.fillStyle = 'rgba(56, 232, 255, 0.85)';
          ctx.beginPath(); ctx.arc(0, 30, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    } else {
      this.drawSeveredCyberSocket(-52, -48, time);
      this.drawSeveredCyberSocket(52, -48, time);
    }

    ctx.restore();
  }
}
