import type { GameEngine } from '../core/GameEngine';
import type { Enemy } from '../core/types';

const TAU = Math.PI * 2;

export class BossFormationRenderer {
  constructor(
    private readonly ctx: CanvasRenderingContext2D,
  ) {}

  render(engine: GameEngine, time: number): void {
    const enemies = engine.combat.enemies;

    if (enemies.length === 0) return;

    this.renderEnemyBeamTelegraphs(enemies, time);
  }

  private renderEnemyBeamTelegraphs(
    enemies: readonly Enemy[],
    time: number,
  ): void {
    const ctx = this.ctx;

    ctx.save();

    ctx.globalCompositeOperation = 'lighter';

    for (const enemy of enemies) {
      if (
        !enemy.beamChargeTimer
        || enemy.beamChargeTimer <= 0
        || enemy.beamLockX === undefined
        || enemy.beamLockY === undefined
      ) {
        continue;
      }

      const progress = 1 - Math.max(
        0,
        Math.min(1, enemy.beamChargeTimer / 0.35),
      );

      const baseRgb = enemy.kind === 'prism_tank'
        ? '216, 120, 255'
        : enemy.kind === 'medium_mech'
          ? '255, 165, 56'
          : '56, 189, 248';

      const pulse =
        0.7 + Math.sin(time * 42 + enemy.id) * 0.25;

      // Converging danger corridor.
      ctx.strokeStyle =
        `rgba(${baseRgb}, ${(0.22 + progress * 0.34).toFixed(3)})`;

      ctx.lineWidth = Math.max(
        3,
        18 * (1 - progress * 0.65),
      );

      ctx.beginPath();
      ctx.moveTo(enemy.x, enemy.y);
      ctx.lineTo(enemy.beamLockX, enemy.beamLockY);
      ctx.stroke();

      // Inner targeting laser.
      ctx.strokeStyle =
        `rgba(255,255,255,${(0.55 + progress * 0.42) * pulse})`;

      ctx.lineWidth = 1.6 + progress * 1.4;

      ctx.setLineDash([10, 6]);

      ctx.beginPath();
      ctx.moveTo(enemy.x, enemy.y);
      ctx.lineTo(enemy.beamLockX, enemy.beamLockY);
      ctx.stroke();

      ctx.setLineDash([]);

      // Emitter charge.
      const orbRadius = 7 + progress * 10;

      const gradient = ctx.createRadialGradient(
        enemy.x,
        enemy.y,
        1,
        enemy.x,
        enemy.y,
        orbRadius,
      );

      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.45, `rgba(${baseRgb},0.9)`);
      gradient.addColorStop(1, `rgba(${baseRgb},0)`);

      ctx.fillStyle = gradient;

      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, orbRadius, 0, TAU);
      ctx.fill();

      // Locked impact point.
      const lockRadius = Math.max(
        10,
        28 * (1 - progress * 0.55),
      );

      ctx.strokeStyle =
        `rgba(${baseRgb}, ${(0.65 + progress * 0.35).toFixed(3)})`;

      ctx.lineWidth = 2.2;

      ctx.beginPath();

      ctx.arc(
        enemy.beamLockX,
        enemy.beamLockY,
        lockRadius,
        0,
        TAU,
      );

      ctx.stroke();
    }

    ctx.restore();
  }
}
