import { bossRig } from '../core/data/factions';
import type { BossComponent, BossPartKey, Enemy } from '../core/types';
import { AlienBossRigRenderer } from './AlienBossRigRenderer';
import { BossAuraRenderer } from './BossAuraRenderer';
import { CyberBossRigRenderer } from './CyberBossRigRenderer';
import { KaijuMechRigRenderer } from './KaijuMechRigRenderer';
import { spriteRegistry } from './SpriteRegistry';

const INK = '#121b2d';

export class BossRenderer {
  private readonly kaijuRig: KaijuMechRigRenderer;
  private readonly alienRig: AlienBossRigRenderer;
  private readonly cyberRig: CyberBossRigRenderer;
  private readonly auraRenderer: BossAuraRenderer;

  constructor(private readonly ctx: CanvasRenderingContext2D) {
    this.kaijuRig = new KaijuMechRigRenderer(ctx);
    this.alienRig = new AlienBossRigRenderer(ctx);
    this.cyberRig = new CyberBossRigRenderer(ctx);
    this.auraRenderer = new BossAuraRenderer(ctx);
  }

  render(boss: Enemy, focused: boolean, time: number, focusedPartKey?: BossPartKey | null): void {
    const ctx = this.ctx;
    const rig = bossRig(boss.bossArchetype);
    ctx.save();
    ctx.translate(boss.x, boss.y);

    if (focused) this.drawFocusReticle(boss.radius + 22, time);
    this.auraRenderer.render(boss, time);

    if (rig === 'alien_broodmother') this.alienRig.renderBroodmother(boss, time);
    else if (rig === 'alien_colossus') this.drawDropRig(boss, time, () => this.alienRig.renderColossus(boss, time), 'rgba(74, 222, 128,');
    else if (rig === 'cyber_matrix') this.cyberRig.renderMatrix(boss, time);
    else if (rig === 'cyber_arbiter') this.drawDropRig(boss, time, () => this.cyberRig.renderArbiter(boss, time), 'rgba(244, 84, 216,');
    else if (rig === 'helicarrier') this.drawHelicarrier(boss, time);
    else if (rig === 'kaiju_mech') this.drawDropRig(boss, time, () => this.kaijuRig.render(boss, time), 'rgba(251, 146, 60,');
    else this.drawDreadnought(boss, time);

    this.drawPartIndicators(boss, focused ? (focusedPartKey ?? null) : null, time);
    ctx.restore();
  }

  /** High-altitude drop touchdown wrapper for Titan / Arbiter / Colossus rigs */
  private drawDropRig(boss: Enemy, _time: number, drawFn: () => void, ringRgbaPrefix: string): void {
    const ctx = this.ctx;
    const intro = boss.introTimer ?? 0;
    if (intro > 0.75 && boss.introDuration) {
      const dropP = Math.max(0, Math.min(1, (intro - 0.75) / Math.max(0.2, boss.introDuration - 0.75)));
      const liftY = -dropP * dropP * 260;
      const dropScale = 1 + dropP * dropP * 0.45;
      ctx.save();
      ctx.strokeStyle = `${ringRgbaPrefix} ${(0.35 + (1 - dropP) * 0.6).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.arc(0, 0, 72 + dropP * 78, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(12, 18, 30, ${(0.45 - dropP * 0.2).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(0, 8, 86 - dropP * 20, 68 - dropP * 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.translate(0, liftY);
      ctx.scale(dropScale, dropScale);
      drawFn();
      ctx.restore();
      return;
    }
    drawFn();
  }

  /** Boss 1: Land Dreadnought — AAA hand-painted fortress train + independent rotating dorsal turret & live furnace glow */
  private drawDreadnought(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const rot = boss.angle - Math.PI / 2;
    const kick = boss.recoil * 7;

    ctx.fillStyle = 'rgba(18, 27, 45, 0.42)';
    ctx.beginPath();
    ctx.ellipse(16, 20, boss.radius * 1.24, boss.radius * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.rotate(rot);
    const sp = spriteRegistry.get('hd_boss_train');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawH = 232;
      ctx.drawImage(sp, -(drawH * aspect) / 2, -drawH / 2 - kick * 0.4, drawH * aspect, drawH);
    }

    // Live molten glow inside the two hand-painted rear furnace chimneys
    const reactor = this.findPart(boss, 'reactor');
    if (reactor && !reactor.destroyed) {
      const glowA = 0.42 + Math.sin(time * (boss.bossPhase === 2 ? 18 : 8)) * 0.22;
      for (const fx of [-16, 16]) {
        const g = ctx.createRadialGradient(fx, -90, 2, fx, -90, 18);
        g.addColorStop(0, boss.bossPhase === 2 ? `rgba(255, 110, 90, ${glowA + 0.25})` : `rgba(255, 224, 130, ${glowA + 0.15})`);
        g.addColorStop(0.55, boss.bossPhase === 2 ? `rgba(239, 68, 68, ${glowA})` : `rgba(249, 115, 22, ${glowA})`);
        g.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(fx, -90, 18, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Independently aiming dorsal armored heavy turret tracking target!
    const cannon = this.findPart(boss, 'cannon');
    if (cannon && !cannon.destroyed) {
      const turSp = spriteRegistry.get('hd_enemy_tank_turret');
      const aimRel = (cannon.aimAngle ?? boss.angle) - boss.angle;
      ctx.save();
      ctx.translate(0, 14);
      ctx.rotate(aimRel + Math.PI / 2);
      if (turSp) {
        ctx.drawImage(turSp, -44 - kick, -44, 88, 88);
      }
      if (boss.recoil > 0.35) {
        const r = 10 + boss.recoil * 7;
        ctx.fillStyle = 'rgba(255, 196, 61, 0.88)';
        ctx.beginPath(); ctx.arc(44 - kick, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fffbeb';
        ctx.beginPath(); ctx.arc(44 - kick, 0, r * 0.48, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Boss 2: Colossal Sky Helicarrier (drawH = 384)
   * Pixel-calibrated 4 spinning turbine vortices, runway chase lights, bow particle core,
   * AND 2 independently aiming dorsal AA/CIWS gun turrets!
   */
  private drawHelicarrier(boss: Enemy, time: number): void {
    const ctx = this.ctx;
    const rot = boss.angle - Math.PI / 2;
    const drawH = 384;
    const introP = boss.introTimer && boss.introDuration
      ? Math.max(0, Math.min(1, boss.introTimer / boss.introDuration))
      : 0;
    const easeIntro = introP * introP;
    const altitudeScale = 1 + easeIntro * 0.34;
    const shadowOffX = 58 + easeIntro * 92;
    const shadowOffY = 74 + easeIntro * 116;

    ctx.save();
    ctx.translate(shadowOffX, shadowOffY);
    ctx.rotate(rot);
    ctx.fillStyle = `rgba(8, 18, 32, ${(0.38 - easeIntro * 0.14).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 148, 186, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.scale(altitudeScale, altitudeScale);
    ctx.rotate(rot);

    const sp = spriteRegistry.get('hd_boss_helicarrier');
    if (sp) {
      const aspect = sp.width / Math.max(1, sp.height);
      const drawW = drawH * aspect;
      ctx.drawImage(sp, -drawW / 2, -drawH / 2, drawW, drawH);
    }

    const leftAlive = !this.findPart(boss, 'turbine_fl')?.destroyed;
    const rightAlive = !this.findPart(boss, 'turbine_fr')?.destroyed;
    const turbines: Array<[number, number, boolean, number]> = [
      [-121, -81, leftAlive, 1],
      [-116, 51, leftAlive, -1],
      [120, -81, rightAlive, -1],
      [115, 51, rightAlive, 1],
    ];
    for (const [tx, ty, alive, dir] of turbines) {
      ctx.save();
      ctx.translate(tx, ty);
      if (alive) {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
        ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.stroke();

        ctx.rotate(time * 24 * dir);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
        ctx.lineWidth = 3.0;
        ctx.lineCap = 'round';
        for (let b = 0; b < 3; b += 1) {
          const a = (b * Math.PI * 2) / 3;
          ctx.beginPath(); ctx.arc(0, 0, 22, a, a + 0.78); ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(224, 248, 255, 0.72)';
        ctx.lineWidth = 1.8;
        for (let b = 0; b < 3; b += 1) {
          const a = (b * Math.PI * 2) / 3 + 0.35;
          ctx.beginPath(); ctx.arc(0, 0, 12, a, a + 0.65); ctx.stroke();
        }
      } else {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    const deckAlive = !this.findPart(boss, 'flight_deck')?.destroyed;
    if (deckAlive) {
      const litIdx = Math.floor(time * 12) % 6;
      for (let k = 0; k < 6; k += 1) {
        const lx = -2 + k * 4.2;
        const ly = -124 + k * 36;
        ctx.fillStyle = k === litIdx ? '#7dd3fc' : 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath(); ctx.arc(lx, ly, k === litIdx ? 4.4 : 3.2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Two independently tracking dorsal AA/CIWS deck turrets mounted on port/starboard hull sponsons!
    const ciwsSp = spriteRegistry.get('hd_enemy_frigate_turret');
    if (ciwsSp) {
      const aimPart = boss.bossParts?.find((p) => !p.destroyed && p.aimAngle !== undefined);
      const aimRel = (aimPart?.aimAngle ?? boss.angle) - boss.angle;
      const kick = boss.recoil * 4;
      for (const [tx, ty] of [[-54, -22], [54, 18]] as const) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(aimRel + Math.PI / 2);
        ctx.drawImage(ciwsSp, -24 - kick, -24, 48, 48);
        ctx.restore();
      }
    }

    const reactor = this.findPart(boss, 'reactor');
    if (reactor && !reactor.destroyed) {
      const glowR = 24 + Math.sin(time * 14) * 4.5;
      const g = ctx.createRadialGradient(0, 132, 2, 0, 132, glowR);
      if (boss.bossPhase === 2) {
        g.addColorStop(0, 'rgba(255, 235, 225, 0.94)');
        g.addColorStop(0.48, 'rgba(255, 68, 68, 0.64)');
        g.addColorStop(1, 'rgba(255, 68, 68, 0)');
      } else {
        g.addColorStop(0, 'rgba(224, 248, 255, 0.92)');
        g.addColorStop(0.48, 'rgba(56, 189, 248, 0.58)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 132, glowR, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  private drawPartIndicators(boss: Enemy, focusedPartKey: BossPartKey | null, time: number): void {
    const ctx = this.ctx;
    const rot = boss.angle - Math.PI / 2;
    const cosH = Math.cos(rot);
    const sinH = Math.sin(rot);
    const crater = spriteRegistry.get('crater_round');
    const rig = bossRig(boss.bossArchetype);
    const hasArticulatedSockets =
      rig === 'kaiju_mech' || rig === 'cyber_arbiter' || rig === 'cyber_matrix'
      || rig === 'alien_broodmother' || rig === 'alien_colossus';

    for (const part of boss.bossParts ?? []) {
      const px = part.offsetX * cosH - part.offsetY * sinH;
      const py = part.offsetX * sinH + part.offsetY * cosH;
      ctx.save();
      ctx.translate(px, py);
      if (part.destroyed) {
        if (!hasArticulatedSockets && crater) ctx.drawImage(crater, -20, -20, 40, 40);
        ctx.restore();
        continue;
      }

      const isFocusedPart = focusedPartKey === part.key;
      const pr = part.hp / Math.max(1, part.maxHp);
      const isDamaged = pr < 0.995 || part.hitFlash > 0;

      if (isFocusedPart) {
        const half = 17 + Math.sin(time * 12) * 1.8;
        const arm = 6.5;
        ctx.lineCap = 'square';
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          ctx.beginPath();
          ctx.moveTo(sx * (half - arm), sy * half);
          ctx.lineTo(sx * half, sy * half);
          ctx.lineTo(sx * half, sy * (half - arm));
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4.6;
          ctx.stroke();
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
      }

      if (isDamaged || isFocusedPart) {
        const bw = 30;
        const bh = 4;
        const by = isFocusedPart ? 20 : 12;
        ctx.fillStyle = 'rgba(12, 19, 34, 0.88)';
        ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = part.hitFlash > 0 ? '#ffffff' : pr > 0.45 ? '#f59e0b' : '#ef4444';
        ctx.fillRect(-bw / 2, by, bw * Math.max(0, pr), bh);
      }
      ctx.restore();
    }
  }

  private findPart(boss: Enemy, key: BossComponent['key']): BossComponent | undefined {
    return boss.bossParts?.find((p) => p.key === key);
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
