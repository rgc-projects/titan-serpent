import { BASE_UNITS, BIOME_FACTIONS, type BiomeFactionProfile } from '../core/data/factions';
import type { Enemy } from '../core/types';
import { EnemyMotionHelper, type EnemyMotionState } from './EnemyMotionHelper';
import { spriteRegistry } from './SpriteRegistry';

const INK = '#121b2d';

export class EnemyRenderer {
  faction: BiomeFactionProfile = BIOME_FACTIONS.industrial;
  private readonly motion = new EnemyMotionHelper();
  private lastGroundRenderTime = 0;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  private body(kind: keyof typeof BASE_UNITS) {
    const candidate = this.faction.enemySprites[kind];
    return spriteRegistry.get(candidate) ?? spriteRegistry.get(BASE_UNITS[kind]);
  }

  private isAlien(): boolean {
    return this.faction === BIOME_FACTIONS.alien;
  }

  private isCyber(): boolean {
    return this.faction === BIOME_FACTIONS.cyber;
  }

  renderGroundUnits(
    enemies: readonly Enemy[],
    focusId: number | null,
    left: number,
    right: number,
    top: number,
    bottom: number,
    time: number,
  ): void {
    const dt = this.lastGroundRenderTime > 0 ? Math.max(0, Math.min(0.1, time - this.lastGroundRenderTime)) : 0;
    this.lastGroundRenderTime = time;
    this.motion.renderGroundDust(this.ctx, dt, left, right, top, bottom);

    const allowDust = enemies.length <= 28;
    for (const e of enemies) {
      if (e.kind === 'boss' || e.kind === 'chopper' || e.kind === 'fighter_jet' || e.kind === 'sky_frigate' || e.kind === 'assault_corvette') continue;
      if (e.x + 90 < left || e.x - 90 > right || e.y + 90 < top || e.y - 90 > bottom) continue;
      this.drawGroundEnemy(e, focusId === e.id, time, allowDust);
    }
  }

  renderAirUnits(
    enemies: readonly Enemy[],
    focusId: number | null,
    left: number,
    right: number,
    top: number,
    bottom: number,
    time: number,
  ): void {
    for (const e of enemies) {
      if (e.kind !== 'chopper' && e.kind !== 'fighter_jet' && e.kind !== 'sky_frigate' && e.kind !== 'assault_corvette') continue;
      if (e.x + 150 < left || e.x - 150 > right || e.y + 150 < top || e.y - 150 > bottom) continue;
      const st = this.motion.step(e, time, false);
      if (e.kind === 'fighter_jet') this.drawFighterJet(e, st, focusId === e.id, time);
      else if (e.kind === 'sky_frigate') this.drawSkyFrigate(e, st, focusId === e.id, time);
      else if (e.kind === 'assault_corvette') this.drawAssaultCorvette(e, st, focusId === e.id, time);
      else this.drawChopper(e, st, focusId === e.id, time);
    }
  }

  private drawGroundEnemy(e: Enemy, focused: boolean, time: number, allowDust: boolean): void {
    const ctx = this.ctx;
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();
    const dustColor = isAlien
      ? 'rgba(74, 222, 128, 0.36)'
      : isCyber
        ? 'rgba(56, 232, 255, 0.34)'
        : 'rgba(194, 186, 170, 0.38)';
    const st = this.motion.step(e, time, allowDust && e.kind !== 'turret', dustColor);

    ctx.save();
    ctx.translate(e.x, e.y);

    if (focused) this.drawFocusReticle(e.radius + 14, time);
    if (e.shieldAura && e.shieldAura > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, e.radius + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (e.elite) {
      ctx.strokeStyle = e.kind === 'prism_tank' ? 'rgba(56, 189, 248, 0.34)' : 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, e.kind === 'prism_tank' ? 210 : e.radius + 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Grounded drop shadow
    ctx.fillStyle = 'rgba(18, 27, 45, 0.34)';
    ctx.beginPath();
    ctx.ellipse(6, 8, e.radius * 1.1, e.radius * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cyber anti-gravity magnetic hover cushion under vehicles
    if (isCyber && (e.kind === 'humvee' || e.kind === 'tank' || e.kind === 'prism_tank')) {
      this.motion.drawCyberHoverGlow(ctx, e.radius * 1.15, time, e.id, e.kind === 'prism_tank');
    }

    // Universal volume-preserving hit-squash bounce (activates e.hitFlash juice!)
    ctx.save();
    if (st.hitSquash > 0.02) {
      this.motion.applySquash(ctx, 1 - st.hitSquash * 0.11);
    }

    if (e.kind === 'humvee') this.drawHumvee(e, st, time);
    else if (e.kind === 'boom_truck') this.drawBoomTruck(e, st, time);
    else if (e.kind === 'turret') this.drawTurret(e, st, time);
    else if (e.kind === 'scout_mech') this.drawScoutMech(e, st, time);
    else if (e.kind === 'medium_mech') this.drawMediumMech(e, st, time);
    else if (e.kind === 'heavy_mech') this.drawHeavyMech(e, st, time);
    else if (e.kind === 'prism_tank') this.drawPrismTank(e, st, time);
    else this.drawTank(e, st, time);

    this.motion.drawHitFeedback(ctx, e.radius * 0.95, e.hitFlash, this.faction.projectile.core);
    ctx.restore();

    this.drawStatusBar(e);
    ctx.restore();
  }

  private drawHumvee(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const bodyAng = e.bodyAngle ?? e.angle;
    const hull = this.body('humvee');
    const gunKey = this.faction.subSprites.humveeTurret;
    const gun = gunKey ? spriteRegistry.get(gunKey) : null;
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();

    ctx.save();
    const hoverY = isCyber ? Math.sin(time * 5.2 + e.id) * 2.2 : 0;
    ctx.translate(0, hoverY);
    ctx.rotate(bodyAng);

    if (isAlien) {
      // Compact 4-leg alternating chitin scuttling beneath the patrol beetle!
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 2, st.distPhase, st.moveBlend, 11, 12, 22, time, e.id);
      const crawlBreath = 1 + Math.sin(st.distPhase * 0.5 + time * 4 + e.id) * 0.04;
      this.motion.applySquash(ctx, crawlBreath - st.smoothRecoil * 0.08);
    } else if (st.smoothRecoil > 0.05) {
      this.motion.applySquash(ctx, 1 - st.smoothRecoil * 0.05);
    }

    if (hull) {
      const aspect = hull.width / Math.max(1, hull.height);
      const drawW = 58;
      const drawH = drawW / aspect;
      ctx.drawImage(hull, -drawW / 2, -drawH / 2, drawW, drawH);
    }
    ctx.restore();

    // Independently rotating roof turret (Earth MG turret / Cyber pulse blaster turret!)
    if (gun) {
      const pivotX = Math.cos(bodyAng) * -4;
      const pivotY = Math.sin(bodyAng) * -4 + hoverY;
      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(e.angle);
      const kick = st.smoothRecoil * 4.5;
      const aspect = gun.width / Math.max(1, gun.height);
      const gw = isCyber ? 46 : 48;
      const gh = gw / aspect;
      ctx.drawImage(gun, -gw * 0.42 - kick, -gh / 2, gw, gh);
      if (e.recoil > 0.35) {
        ctx.fillStyle = isCyber ? 'rgba(56, 232, 255, 0.92)' : 'rgba(254, 240, 138, 0.85)';
        ctx.beginPath(); ctx.arc(gw * 0.56 - kick, 0, 5 + e.recoil * 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (e.recoil > 0.35) {
      // Alien mandible acid spit flash
      ctx.save();
      ctx.rotate(e.angle);
      ctx.fillStyle = 'rgba(134, 239, 172, 0.9)';
      ctx.beginPath(); ctx.arc(28, 0, 5 + e.recoil * 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  private drawBoomTruck(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const bodyAng = e.bodyAngle ?? e.angle;
    const flash = Math.sin(time * (e.boomState === 'lock' ? 36 : 22) + e.id) > 0;
    const sp = this.body('boom_truck');
    const isAlien = this.isAlien();

    // 3-stage charge telegraph lane
    if (e.boomState === 'lock') {
      const lockAng = e.boomLockAngle ?? bodyAng;
      const p = 1 - Math.max(0, Math.min(1, (e.boomStateTimer ?? 0) / 0.65));
      ctx.save();
      ctx.rotate(lockAng);
      ctx.fillStyle = isAlien
        ? `rgba(74, 222, 128, ${(0.14 + p * 0.24).toFixed(3)})`
        : `rgba(239, 68, 68, ${(0.14 + p * 0.24).toFixed(3)})`;
      ctx.fillRect(14, -18, 285, 36);
      ctx.strokeStyle = isAlien ? (flash ? '#ecfccb' : '#4ade80') : (flash ? '#fef08a' : '#ff3b30');
      ctx.lineWidth = 2.4;
      ctx.setLineDash([12, 7]);
      ctx.beginPath();
      ctx.moveTo(14, -18); ctx.lineTo(299, -18);
      ctx.moveTo(14, 18); ctx.lineTo(299, 18);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.save();
    ctx.rotate(bodyAng);

    if (isAlien) {
      // Scuttling volatile spore sac: 4 quick legs + unmistakable bio-inflation bloat before charging!
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 2, st.distPhase * 1.25, Math.max(0.35, st.moveBlend), 13, 14, 24, time, e.id);
      const bloat = e.boomState === 'lock'
        ? 1.08 + Math.sin(time * 28 + e.id) * 0.09
        : e.boomState === 'charge'
          ? 1.12
          : 1 + Math.sin(time * 7 + e.id) * 0.05;
      ctx.scale(bloat, bloat);
    } else if (e.boomState === 'lock') {
      // Mechanical engine rev vibration before charge!
      const rev = 1 + Math.sin(time * 38 + e.id) * 0.04;
      this.motion.applySquash(ctx, rev);
    }

    if (e.boomState === 'charge') {
      const fl = 28 + Math.sin(time * 52) * 8;
      ctx.fillStyle = isAlien ? '#4ade80' : '#fb923c';
      ctx.beginPath(); ctx.moveTo(-32, -8); ctx.lineTo(-32 - fl, 0); ctx.lineTo(-32, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = isAlien ? '#ecfccb' : '#fef08a';
      ctx.beginPath(); ctx.moveTo(-32, -4); ctx.lineTo(-32 - fl * 0.6, 0); ctx.lineTo(-32, 4); ctx.closePath(); ctx.fill();
    }
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawW = 74;
      const drawH = drawW / aspect;
      ctx.drawImage(sp, -drawW / 2, -drawH / 2, drawW, drawH);
    }

    const strobeCol = isAlien ? (flash ? '134, 239, 172' : '192, 132, 252') : (flash ? '255, 68, 58' : '56, 189, 248');
    const sg = ctx.createRadialGradient(12, -6, 1, 12, -6, 12);
    sg.addColorStop(0, `rgba(${strobeCol}, 0.92)`);
    sg.addColorStop(0.45, `rgba(${strobeCol}, 0.42)`);
    sg.addColorStop(1, `rgba(${strobeCol}, 0)`);
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(12, -6, 12, 0, Math.PI * 2); ctx.fill();

    if (flash || e.boomState === 'lock') {
      ctx.strokeStyle = isAlien
        ? 'rgba(134, 239, 172, 0.85)'
        : (e.boomState === 'lock' ? 'rgba(254, 240, 138, 0.88)' : 'rgba(255, 72, 58, 0.68)');
      ctx.lineWidth = e.boomState === 'lock' ? 2.8 : 2.0;
      ctx.beginPath(); ctx.arc(-11, 0, 18, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  private drawTurret(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const base = this.body('turret');
    const gunKey = this.faction.subSprites.turretGun;
    const gun = gunKey ? spriteRegistry.get(gunKey) : null;
    const kick = st.smoothRecoil * 6.0;
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();

    // 1. Anchored static/breathing base (NEVER rotates its entire foundation anymore!)
    if (base) {
      ctx.save();
      if (isAlien) {
        const b = 1 + Math.sin(time * 3.2 + e.id) * 0.03;
        ctx.scale(b, b);
      }
      const aspect = base.width / Math.max(1, base.height);
      const baseH = 62;
      const baseW = baseH * aspect;
      ctx.drawImage(base, -baseW / 2, -baseH / 2, baseW, baseH);
      ctx.restore();
    }

    // 2. Independently 360° rotating turret head / bio-cannon with spring recoil!
    if (gun) {
      ctx.save();
      ctx.rotate(e.angle);
      if (st.smoothRecoil > 0.05) {
        this.motion.applySquash(ctx, 1 - st.smoothRecoil * 0.11);
      }
      const aspect = gun.width / Math.max(1, gun.height);
      const gunW = isAlien ? 66 : isCyber ? 66 : 66;
      const gunH = isAlien || isCyber ? gunW / aspect : 66;
      const ox = isAlien ? -gunW * 0.36 : isCyber ? -gunW * 0.38 : -33;
      ctx.drawImage(gun, ox - kick, -gunH / 2, gunW, gunH);

      if (e.recoil > 0.35) {
        const r = 6 + e.recoil * 4;
        if (isAlien) {
          ctx.fillStyle = 'rgba(74, 222, 128, 0.9)';
          ctx.beginPath(); ctx.arc(gunW * 0.62 - kick, 0, r * 1.1, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ecfdf5';
          ctx.beginPath(); ctx.arc(gunW * 0.62 - kick, 0, r * 0.5, 0, Math.PI * 2); ctx.fill();
        } else if (isCyber) {
          ctx.fillStyle = 'rgba(56, 232, 255, 0.92)';
          ctx.beginPath(); ctx.arc(gunW * 0.60 - kick, 0, r * 1.1, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(gunW * 0.60 - kick, 0, r * 0.48, 0, Math.PI * 2); ctx.fill();
        } else {
          for (const by of [-8, 8]) {
            ctx.fillStyle = 'rgba(255, 206, 86, 0.88)';
            ctx.beginPath(); ctx.arc(30 - kick, by, r, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#fffbeb';
            ctx.beginPath(); ctx.arc(30 - kick, by, r * 0.48, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // Subtle animated radar/bio-sensor sweep pulse
    ctx.save();
    ctx.rotate(time * 2.8 + e.id);
    ctx.strokeStyle = isCyber
      ? 'rgba(56, 232, 255, 0.48)'
      : 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 21, -0.5, 0.5);
    ctx.stroke();
    ctx.restore();
  }

  private drawTank(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const moveAng = e.bodyAngle ?? e.angle;
    const hull = this.body('tank');
    const turretKey = this.faction.subSprites.tankTurret;
    const turret = turretKey ? spriteRegistry.get(turretKey) : null;
    const kick = st.smoothRecoil * 6.5;
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();

    if (turret) {
      // Decoupled Hull (tracks / hover chassis along bodyAngle) + Independent 360° Turret!
      const hoverY = isCyber ? Math.sin(time * 4.4 + e.id) * 2.4 : 0;
      ctx.save();
      ctx.translate(0, hoverY);
      ctx.rotate(moveAng);
      if (hull) {
        const aspect = hull.width / Math.max(1, hull.height);
        const drawW = isCyber ? 68 : 64;
        const drawH = drawW / aspect;
        ctx.drawImage(hull, -drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.restore();

      ctx.save();
      ctx.translate(0, hoverY);
      ctx.rotate(e.angle);
      if (st.smoothRecoil > 0.05) {
        this.motion.applySquash(ctx, 1 - st.smoothRecoil * 0.08);
      }
      const aspect = turret.width / Math.max(1, turret.height);
      const tw = isCyber ? 66 : 68;
      const th = isCyber ? tw / aspect : 68;
      ctx.drawImage(turret, (isCyber ? -tw * 0.40 : -34) - kick, -th / 2, tw, th);
      if (e.recoil > 0.35) {
        const r = 7 + e.recoil * 5;
        ctx.fillStyle = isCyber ? 'rgba(56, 232, 255, 0.92)' : 'rgba(255, 206, 86, 0.9)';
        ctx.beginPath(); ctx.arc((isCyber ? tw * 0.58 : 34) - kick, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fffbeb';
        ctx.beginPath(); ctx.arc((isCyber ? tw * 0.58 : 34) - kick, 0, r * 0.48, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else {
      // Alien Siege Beetle (`岩壳巨甲`): 6 stout alternating chitin legs + heavy recoil lunge!
      ctx.save();
      ctx.rotate(e.angle);
      if (isAlien) {
        const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
        this.motion.drawAlienCrawlLegs(ctx, legSp, 3, st.distPhase, st.moveBlend, 18, 16, 26, time, e.id);
        const breath = 1 + Math.sin(time * 3.8 + e.id) * 0.032 - st.smoothRecoil * 0.09;
        this.motion.applySquash(ctx, breath);
      }
      if (hull) {
        const aspect = hull.width / Math.max(1, hull.height);
        const drawW = 70;
        const drawH = drawW / aspect;
        ctx.drawImage(hull, -drawW / 2 - kick * 0.7, -drawH / 2, drawW, drawH);
      }
      if (e.recoil > 0.35) {
        const r = 7 + e.recoil * 4.5;
        ctx.fillStyle = this.faction.projectile.core;
        ctx.beginPath(); ctx.arc(34 - kick, 0, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  /** Small Agile Bipedal Scout Mech (Earth/Cyber striding feet!) OR Alien Lurker Spider (6 quick chitin legs!) */
  private drawScoutMech(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const stridePhase = Math.sin(st.distPhase) * st.moveBlend;
    const stride = stridePhase * 8.5;
    const bodyAng = e.bodyAngle ?? e.angle;
    const isAlien = this.isAlien();
    const footKey = this.faction.subSprites.mechFoot;
    const footSp = footKey ? spriteRegistry.get(footKey) : null;

    ctx.save();
    ctx.rotate(bodyAng);
    if (isAlien) {
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 3, st.distPhase * 1.15, st.moveBlend, 15, 13, 24, time, e.id);
    } else if (footSp) {
      for (const [side, shift] of [[-1, stride], [1, -stride]] as const) {
        const aspect = footSp.width / Math.max(1, footSp.height);
        const fw = 20;
        const fh = fw / aspect;
        ctx.drawImage(footSp, -4 + shift, side * 12 - fh / 2, fw, fh);
      }
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(e.angle - stridePhase * 0.09);
    if (st.smoothRecoil > 0.05 || isAlien) {
      const bio = isAlien ? Math.sin(time * 5.2 + e.id) * 0.035 : 0;
      this.motion.applySquash(ctx, 1 + bio - st.smoothRecoil * 0.08);
    }
    const kick = st.smoothRecoil * 4.5;
    const sp = this.body('scout_mech');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawW = 58;
      const drawH = drawW / aspect;
      ctx.drawImage(sp, -drawW * 0.45 - kick, -drawH / 2, drawW, drawH);
    }
    if (e.recoil > 0.35) {
      ctx.fillStyle = this.isCyber() ? 'rgba(56, 232, 255, 0.9)' : isAlien ? 'rgba(134, 239, 172, 0.9)' : 'rgba(254, 240, 138, 0.88)';
      for (const gy of [-17, 17]) {
        ctx.beginPath(); ctx.arc(32 - kick, gy, 4.5 + e.recoil * 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Medium Assault Battle Mech (Earth/Cyber striding feet!) OR Alien Scythe Hunter (6 muscular legs + lunge stretch!) */
  private drawMediumMech(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const stridePhase = Math.sin(st.distPhase * 0.9) * st.moveBlend;
    const stride = stridePhase * 9.5;
    const bodyAng = e.bodyAngle ?? e.angle;
    const isAlien = this.isAlien();
    const footKey = this.faction.subSprites.mechFoot;
    const footSp = footKey ? spriteRegistry.get(footKey) : null;

    ctx.save();
    ctx.rotate(bodyAng);
    if (isAlien) {
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 3, st.distPhase, st.moveBlend, 18, 17, 29, time, e.id);
    } else if (footSp) {
      for (const [side, shift] of [[-1, stride], [1, -stride]] as const) {
        const aspect = footSp.width / Math.max(1, footSp.height);
        const fw = 25;
        const fh = fw / aspect;
        ctx.drawImage(footSp, -5 + shift, side * 16 - fh / 2, fw, fh);
      }
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(e.angle - stridePhase * 0.08);
    if (st.smoothRecoil > 0.05 || isAlien) {
      const bio = isAlien ? Math.sin(time * 4.4 + e.id) * 0.03 : 0;
      this.motion.applySquash(ctx, 1 + bio - st.smoothRecoil * 0.09);
    }
    const kick = st.smoothRecoil * 5.5;
    const sp = this.body('medium_mech');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawH = 78;
      const drawW = drawH * aspect;
      ctx.drawImage(sp, -drawW * 0.45 - kick, -drawH / 2, drawW, drawH);
    }
    if (e.recoil > 0.35) {
      ctx.fillStyle = isAlien ? 'rgba(134, 239, 172, 0.92)' : 'rgba(125, 211, 252, 0.9)';
      ctx.beginPath(); ctx.arc(36 - kick, 25, 6.5 + e.recoil * 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** Aegis / Cyber Matrix / Alien Bio-Whale Escort Frigate: banking roll + spinning turbines / bio-swim + independent turret! */
  private drawSkyFrigate(e: Enemy, st: EnemyMotionState, focused: boolean, time: number): void {
    const ctx = this.ctx;
    const bodyAng = e.bodyAngle ?? e.angle;
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();
    const bankScaleY = 1 - Math.abs(st.bank) * 0.16;

    // Elevated airship shadow (shifts slightly with banking!)
    ctx.save();
    ctx.translate(e.x + 42 + st.bank * 8, e.y + 52);
    ctx.rotate(bodyAng);
    ctx.fillStyle = 'rgba(8, 18, 32, 0.38)';
    ctx.beginPath(); ctx.ellipse(0, 0, 52, 34 * bankScaleY, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(e.x, e.y);
    if (focused) this.drawFocusReticle(58, time);

    ctx.save();
    ctx.rotate(bodyAng);
    if (isAlien) {
      // Deep-sea bio-whale undulation (organic rhythmic swell + trailing bioluminescent wisps)
      const swim = 1 + Math.sin(time * 3.4 + e.id) * 0.055;
      ctx.scale(swim, (1 / swim) * bankScaleY);
      for (const ty of [-16, 0, 16]) {
        const wave = Math.sin(time * 6 + e.id + ty) * 7;
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.45)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-40, ty);
        ctx.quadraticCurveTo(-56, ty + wave, -72, ty - wave * 0.6);
        ctx.stroke();
      }
    } else {
      ctx.scale(1, bankScaleY);
    }

    const hull = this.body('sky_frigate');
    if (hull) {
      const aspect = hull.width / Math.max(1, hull.height);
      const drawW = 104;
      const drawH = drawW / aspect;
      ctx.drawImage(hull, -drawW / 2, -drawH / 2, drawW, drawH);
    }

    if (!isAlien) {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-30, side * 26);
        ctx.rotate(time * side * 24);
        ctx.strokeStyle = isCyber ? 'rgba(244, 84, 216, 0.72)' : 'rgba(125, 211, 252, 0.68)';
        ctx.lineWidth = 2.2;
        for (let i = 0; i < 3; i += 1) {
          const a = (i * Math.PI * 2) / 3;
          ctx.beginPath(); ctx.arc(0, 0, 10, a, a + 0.72); ctx.stroke();
        }
        ctx.restore();
      }
    }

    const bg = ctx.createRadialGradient(34, 0, 1, 34, 0, 11);
    bg.addColorStop(0, 'rgba(224, 248, 255, 0.88)');
    bg.addColorStop(0.5, isAlien ? 'rgba(74, 222, 128, 0.48)' : 'rgba(56, 189, 248, 0.45)');
    bg.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(34, 0, 11, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Independently aiming dorsal turret (Earth CIWS OR Cyber Twin-Railgun Turret!)
    const turKey = this.faction.subSprites.frigateTurret;
    const tur = turKey ? spriteRegistry.get(turKey) : null;
    if (tur) {
      const turX = Math.cos(bodyAng) * 7;
      const turY = Math.sin(bodyAng) * 7;
      ctx.save();
      ctx.translate(turX, turY);
      ctx.rotate(e.angle);
      const kick = st.smoothRecoil * 4.5;
      const aspect = tur.width / Math.max(1, tur.height);
      const tw = isCyber ? 54 : 52;
      const th = isCyber ? tw / aspect : 52;
      ctx.drawImage(tur, (isCyber ? -tw * 0.38 : -26) - kick, -th / 2, tw, th);
      ctx.restore();
    }

    this.motion.drawHitFeedback(ctx, 48, e.hitFlash, this.faction.projectile.core);
    this.drawStatusBar(e);
    ctx.restore();
  }

  /** Assault Corvette / Cyber Interceptor / Alien Manta Ray: dynamic 2.5D wing banking + fluttering bio wings! */
  private drawAssaultCorvette(e: Enemy, st: EnemyMotionState, focused: boolean, time: number): void {
    const ctx = this.ctx;
    const isAlien = this.isAlien();
    const bankScaleY = 1 - Math.abs(st.bank) * 0.24;

    ctx.save();
    ctx.translate(e.x + 48 + st.bank * 9, e.y + 60);
    ctx.rotate(e.angle);
    ctx.fillStyle = 'rgba(8, 18, 32, 0.34)';
    ctx.beginPath(); ctx.ellipse(0, 0, 44, 30 * bankScaleY, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(e.x, e.y);
    if (focused) this.drawFocusReticle(52, time);
    ctx.rotate(e.angle);
    ctx.scale(1, bankScaleY);

    if (isAlien) {
      const wingSp = this.faction.subSprites.mobWing ? spriteRegistry.get(this.faction.subSprites.mobWing) : null;
      this.motion.drawAlienFlutterWings(ctx, wingSp, 50, -4, 14, time, e.id, 22, false);
    } else {
      const fl = 20 + Math.sin(time * 40 + e.id) * 5;
      for (const ty of [-9, 9]) {
        ctx.fillStyle = this.isCyber() ? '#f454d8' : '#38bdf8';
        ctx.beginPath(); ctx.moveTo(-38, ty - 4.5); ctx.lineTo(-38 - fl, ty); ctx.lineTo(-38, ty + 4.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.moveTo(-38, ty - 2); ctx.lineTo(-38 - fl * 0.55, ty); ctx.lineTo(-38, ty + 2); ctx.closePath(); ctx.fill();
      }
    }

    const sp = this.body('assault_corvette');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawW = 88;
      const drawH = drawW / aspect;
      ctx.drawImage(sp, -drawW / 2 - st.smoothRecoil * 3.5, -drawH / 2, drawW, drawH);
    }
    this.motion.drawHitFeedback(ctx, 42, e.hitFlash, this.faction.projectile.core);
    ctx.restore();
    ctx.save();
    ctx.translate(e.x, e.y);
    this.drawStatusBar(e);
    ctx.restore();
  }

  /** Elite Heavy Bipedal Mech (Earth/Cyber striding feet) OR Alien Meteor Behemoth (6 heavy stout legs!) */
  private drawHeavyMech(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const stridePhase = Math.sin(st.distPhase * 0.78) * st.moveBlend;
    const stride = stridePhase * 10.5;
    const bodyAng = e.bodyAngle ?? e.angle;
    const isAlien = this.isAlien();
    const footKey = this.faction.subSprites.mechFoot;
    const footSp = footKey ? spriteRegistry.get(footKey) : null;

    ctx.save();
    ctx.rotate(bodyAng);
    if (isAlien) {
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 3, st.distPhase * 0.85, st.moveBlend, 22, 22, 34, time, e.id);
    } else if (footSp) {
      for (const [side, shift] of [[-1, stride], [1, -stride]] as const) {
        const aspect = footSp.width / Math.max(1, footSp.height);
        const fw = 30;
        const fh = fw / aspect;
        ctx.drawImage(footSp, -6 + shift, side * 19 - fh / 2, fw, fh);
      }
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(e.angle - stridePhase * 0.08);
    if (st.smoothRecoil > 0.05 || isAlien) {
      const bio = isAlien ? Math.sin(time * 3.4 + e.id) * 0.028 : 0;
      this.motion.applySquash(ctx, 1 + bio - st.smoothRecoil * 0.09);
    }
    const kick = st.smoothRecoil * 7;
    const sp = this.body('heavy_mech');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawH = 98;
      const drawW = drawH * aspect;
      ctx.drawImage(sp, -drawW * 0.45 - kick, -drawH / 2, drawW, drawH);
    }
    if (e.recoil > 0.35) {
      ctx.fillStyle = isAlien ? 'rgba(134, 239, 172, 0.9)' : this.isCyber() ? 'rgba(56, 232, 255, 0.92)' : 'rgba(254, 240, 138, 0.88)';
      ctx.beginPath(); ctx.arc(42 - kick, 34, 8 + e.recoil * 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(28 - kick, -34, 6 + e.recoil * 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** Elite Prism Command Tank / Cyber Array / Alien Compound-Eye Bug */
  private drawPrismTank(e: Enemy, st: EnemyMotionState, time: number): void {
    const ctx = this.ctx;
    const sp = this.body('prism_tank');
    const isAlien = this.isAlien();
    const isCyber = this.isCyber();

    ctx.save();
    const hoverY = isCyber ? Math.sin(time * 4.8 + e.id) * 2.5 : 0;
    ctx.translate(0, hoverY);
    ctx.rotate(e.angle);

    if (isAlien) {
      const legSp = this.faction.subSprites.mobLeg ? spriteRegistry.get(this.faction.subSprites.mobLeg) : null;
      this.motion.drawAlienCrawlLegs(ctx, legSp, 3, st.distPhase, st.moveBlend, 16, 15, 25, time, e.id);
      const pulse = 1 + Math.sin(time * 4.2 + e.id) * 0.035;
      this.motion.applySquash(ctx, pulse);
    }

    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawH = 68;
      const drawW = drawH * aspect;
      ctx.drawImage(sp, -drawW / 2 - st.smoothRecoil * 4, -drawH / 2, drawW, drawH);
    }
    ctx.rotate(time * 4 + e.id);
    const chargingMark = Boolean(e.prismMarkCharge && e.prismMarkCharge > 0);
    ctx.strokeStyle = chargingMark
      ? 'rgba(255, 59, 48, 0.92)'
      : isAlien
        ? 'rgba(134, 239, 172, 0.85)'
        : 'rgba(125, 211, 252, 0.8)';
    ctx.lineWidth = chargingMark ? 3.0 : 2;
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(0, 0, chargingMark ? 20 : 16, a, a + 0.65); ctx.stroke();
    }
    ctx.restore();
  }

  /** Twin-Rotor Gunship Chopper / Cyber Falcon / Alien Twin-Wing Mantis (42 rad/s double-pair wing flutter!) */
  private drawChopper(e: Enemy, st: EnemyMotionState, focused: boolean, time: number): void {
    const ctx = this.ctx;
    const isAlien = this.isAlien();
    const bankScaleY = 1 - Math.abs(st.bank) * 0.18;

    ctx.save();
    ctx.translate(e.x + 36 + st.bank * 7, e.y + 46);
    ctx.rotate(e.angle);
    ctx.fillStyle = 'rgba(8, 18, 32, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 48, 22 * bankScaleY, 0, 0, Math.PI * 2);
    for (const y of [-33, 33]) { ctx.moveTo(16, y * bankScaleY); ctx.arc(-4, y * bankScaleY, 21, 0, Math.PI * 2); }
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(e.x, e.y);
    if (focused) this.drawFocusReticle(64, time);
    ctx.save();
    ctx.rotate(e.angle);
    ctx.scale(1, bankScaleY);
    const kick = st.smoothRecoil * 4;

    if (isAlien) {
      const wingSp = this.faction.subSprites.mobWing ? spriteRegistry.get(this.faction.subSprites.mobWing) : null;
      this.motion.drawAlienFlutterWings(ctx, wingSp, 58, 6, 12, time, e.id, 42, true);
    }

    const sp = this.body('chopper');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawH = 98;
      const drawW = drawH * aspect;
      ctx.drawImage(sp, -drawW / 2 - kick, -drawH / 2, drawW, drawH);
    }

    if (!isAlien) {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-5 - kick, side * 32);
        ctx.rotate(time * side * 26);
        ctx.strokeStyle = this.isCyber() ? 'rgba(56, 232, 255, 0.68)' : 'rgba(226, 245, 255, 0.58)';
        ctx.lineWidth = 2.4;
        for (let i = 0; i < 3; i += 1) {
          const a = (i * Math.PI * 2) / 3;
          ctx.beginPath(); ctx.arc(0, 0, 12, a, a + 0.72); ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (e.recoil > 0.35) {
      ctx.fillStyle = isAlien ? 'rgba(134, 239, 172, 0.9)' : 'rgba(255, 206, 86, 0.88)';
      ctx.beginPath(); ctx.arc(46 - kick, 0, 6 + e.recoil * 4, 0, Math.PI * 2); ctx.fill();
    }
    this.motion.drawHitFeedback(ctx, 44, e.hitFlash, this.faction.projectile.core);
    ctx.restore();
    this.drawStatusBar(e);
    ctx.restore();
  }

  /** Supersonic Fighter Jet / Cyber Interceptor / Alien Sky-Wing: 2.5D banking roll + fluttering alien wings! */
  private drawFighterJet(e: Enemy, st: EnemyMotionState, focused: boolean, time: number): void {
    const ctx = this.ctx;
    const isAlien = this.isAlien();
    const bankScaleY = 1 - Math.abs(st.bank) * 0.28;

    // High-altitude offset shadow
    ctx.save();
    ctx.translate(e.x + 52 + st.bank * 12, e.y + 66);
    ctx.rotate(e.angle);
    ctx.scale(1, bankScaleY);
    ctx.fillStyle = 'rgba(8, 18, 32, 0.34)';
    ctx.beginPath();
    ctx.moveTo(38, 0); ctx.lineTo(-18, -32); ctx.lineTo(-28, -10);
    ctx.lineTo(-28, 10); ctx.lineTo(-18, 32); ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(e.x, e.y);
    if (focused) this.drawFocusReticle(48, time);
    ctx.rotate(e.angle);
    ctx.scale(1, bankScaleY);

    if (isAlien) {
      // High-frequency buzzing translucent bio-wings + faint glowing emerald spore wake
      const wingSp = this.faction.subSprites.mobWing ? spriteRegistry.get(this.faction.subSprites.mobWing) : null;
      this.motion.drawAlienFlutterWings(ctx, wingSp, 48, 2, 10, time, e.id, 38, false);
      ctx.strokeStyle = 'rgba(134, 239, 172, 0.45)';
      ctx.lineWidth = 2.0;
      for (const wy of [-22, 22]) {
        ctx.beginPath();
        ctx.moveTo(-18, wy);
        ctx.lineTo(-48 - Math.sin(time * 24 + wy) * 8, wy);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = this.isCyber() ? 'rgba(56, 232, 255, 0.55)' : 'rgba(226, 241, 255, 0.55)';
      ctx.lineWidth = 2.2;
      for (const wy of [-36, 36]) {
        ctx.beginPath();
        ctx.moveTo(-18, wy);
        ctx.lineTo(-56 - Math.sin(time * 24 + wy) * 8, wy);
        ctx.stroke();
      }

      const flameLen = 22 + Math.sin(time * 42 + e.id) * 6;
      for (const ey of [-6, 6]) {
        ctx.fillStyle = this.isCyber() ? '#f454d8' : '#38bdf8';
        ctx.beginPath(); ctx.moveTo(-36, ey - 4); ctx.lineTo(-36 - flameLen, ey); ctx.lineTo(-36, ey + 4);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.moveTo(-36, ey - 1.8); ctx.lineTo(-36 - flameLen * 0.55, ey); ctx.lineTo(-36, ey + 1.8);
        ctx.closePath(); ctx.fill();
      }
    }

    const sp = this.body('fighter_jet');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawW = 86;
      const drawH = drawW / aspect;
      ctx.drawImage(sp, -drawW / 2, -drawH / 2, drawW, drawH);
    }

    this.motion.drawHitFeedback(ctx, 36, e.hitFlash, this.faction.projectile.core);
    ctx.restore();
    ctx.save();
    ctx.translate(e.x, e.y);
    this.drawStatusBar(e);
    ctx.restore();
  }

  private drawStatusBar(e: Enemy): void {
    if (!e.elite && e.hp >= e.maxHp && e.burnTimer <= 0) return;
    const ctx = this.ctx;
    const bw = e.elite ? 68 : 42;
    const by = -e.radius - (e.kind === 'chopper' || e.kind === 'fighter_jet' || e.kind === 'sky_frigate' || e.kind === 'assault_corvette' ? 28 : 14);
    if (e.elite) {
      const name = this.faction.enemies[e.kind as keyof typeof BASE_UNITS];
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.strokeText(`★ ${name}`, 0, by - 5);
      ctx.fillStyle = '#fde047';
      ctx.fillText(`★ ${name}`, 0, by - 5);
    }
    ctx.fillStyle = INK;
    ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, 7);
    ctx.fillStyle = e.elite ? '#f59e0b' : '#eb454b';
    ctx.fillRect(-bw / 2, by, bw * Math.max(0, e.hp / Math.max(1, e.maxHp)), 5);
  }

  private drawFocusReticle(r: number, nowSec: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.rotate(nowSec * 2.4);
    ctx.strokeStyle = '#ffd84c';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}
