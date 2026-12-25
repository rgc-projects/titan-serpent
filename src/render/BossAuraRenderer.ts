import { getBossTierSpec } from '../core/data/bossTiers';
import { bossRig } from '../core/data/factions';
import type { Enemy } from '../core/types';

const TAU = Math.PI * 2;

/**
 * Renders V2.0 4-Tier Boss Evolution orbiting ring & plasma node aura VFX:
 * - Mk.I (tier 1): Clean hull (enrage ring only at <35% HP)
 * - Mk.II (tier 2): 1 golden-amber segmented rotating ring + 3 orbiting plasma nodes
 * - Mk.III (tier 3): 2 counter-rotating violet-plasma rings + 4 orbiting nodes + inner harmonic halo
 * - Ω (tier 4): 3 counter-rotating crimson-gold hyper-reactor rings + 6 orbiting plasma beacons + arc sparks
 * Strictly zero shadowBlur, pure `lighter` additive composition for 60 FPS mobile/WeChat parity.
 */
export class BossAuraRenderer {
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  render(boss: Enemy, time: number): void {
    const tier = boss.bossTier ?? 1;
    const enraged = boss.bossPhase === 2;
    if (tier <= 1 && !enraged) return;

    const ctx = this.ctx;
    const spec = getBossTierSpec(tier, true);
    const aura = spec.aura;
    const baseR = boss.radius + (bossRig(boss.bossArchetype) === 'helicarrier' ? 44 : 24);
    const speedBoost = enraged ? aura.enrageBoost : 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Subtle additive ground/air energy wash under high-tier Bosses
    const washR = baseR + 26 + aura.rings * 10;
    const wash = ctx.createRadialGradient(0, 0, baseR * 0.45, 0, 0, washR);
    wash.addColorStop(0, 'rgba(0, 0, 0, 0)');
    wash.addColorStop(0.68, this.hexWithAlpha(enraged ? '#ff3b30' : aura.tint, 0.14 + aura.rings * 0.03));
    wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.arc(0, 0, washR, 0, TAU);
    ctx.fill();

    // Render 1..3 counter-rotating segmented energy rings
    const ringCount = Math.max(enraged ? 1 : 0, aura.rings);
    for (let rIdx = 0; rIdx < ringCount; rIdx += 1) {
      const r = baseR + rIdx * 16;
      const dir = rIdx % 2 === 0 ? 1 : -1;
      const rot = time * (Math.max(0.85, aura.angularSpeed) + rIdx * 0.42) * dir * speedBoost;
      const segs = 3 + rIdx;
      const segSpan = (TAU / segs) * 0.58;
      const col = rIdx === 0 && enraged
        ? '#ff453a'
        : rIdx % 2 === 0
          ? aura.tint
          : aura.secondaryTint;

      // Soft outer halo stroke
      ctx.strokeStyle = this.hexWithAlpha(col, 0.32);
      ctx.lineWidth = 7;
      for (let s = 0; s < segs; s += 1) {
        const a0 = rot + (s * TAU) / segs;
        ctx.beginPath();
        ctx.arc(0, 0, r, a0, a0 + segSpan);
        ctx.stroke();
      }

      // Crisp bright plasma filament
      ctx.strokeStyle = this.hexWithAlpha(col, 0.85);
      ctx.lineWidth = 2.6;
      for (let s = 0; s < segs; s += 1) {
        const a0 = rot + (s * TAU) / segs;
        ctx.beginPath();
        ctx.arc(0, 0, r, a0, a0 + segSpan);
        ctx.stroke();
      }

      // White-hot leading arc highlight
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.4;
      for (let s = 0; s < segs; s += 1) {
        const a0 = rot + (s * TAU) / segs + segSpan * 0.72;
        ctx.beginPath();
        ctx.arc(0, 0, r, a0, a0 + segSpan * 0.28);
        ctx.stroke();
      }
    }

    // Orbiting plasma nodes (3 / 5 / 7)
    const nodeCount = aura.nodes;
    if (nodeCount > 0) {
      const orbitR = baseR + Math.max(0, ringCount - 1) * 10 + 6;
      const orbitRot = time * Math.max(1.2, aura.angularSpeed * 1.4) * speedBoost;
      for (let i = 0; i < nodeCount; i += 1) {
        const a = orbitRot + (i * TAU) / nodeCount;
        const nx = Math.cos(a) * orbitR;
        const ny = Math.sin(a) * orbitR;
        const pulse = 0.85 + Math.sin(time * 10 + i * 1.7) * 0.22;

        // Outer glow halo
        const ng = ctx.createRadialGradient(nx, ny, 1, nx, ny, 14 * pulse);
        ng.addColorStop(0, '#ffffff');
        ng.addColorStop(0.32, this.hexWithAlpha(aura.secondaryTint, 0.92));
        ng.addColorStop(0.7, this.hexWithAlpha(aura.tint, 0.45));
        ng.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(nx, ny, 14 * pulse, 0, TAU);
        ctx.fill();
      }
    }

    // Ω Tier (tier 4) extra radial plasma flares
    if (tier >= 4) {
      const flareCount = 6;
      ctx.strokeStyle = this.hexWithAlpha(enraged ? '#fde047' : '#ff6b6b', 0.55);
      ctx.lineWidth = 1.8;
      for (let f = 0; f < flareCount; f += 1) {
        const a = -time * 1.9 + (f * TAU) / flareCount;
        const inner = baseR - 6;
        const outer = baseR + 36 + Math.sin(time * 14 + f * 2.3) * 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a + 0.08) * ((inner + outer) * 0.5), Math.sin(a + 0.08) * ((inner + outer) * 0.5));
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private hexWithAlpha(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `rgba(255, 200, 80, ${alpha.toFixed(3)})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
  }
}
