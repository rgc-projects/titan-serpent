import { getWeaponSpec } from '../../../core/data/weapons';
import type { GameEngine } from '../../../core/GameEngine';
import { createDefaultSave } from '../../../core/save';
import { MAX_SEGMENTS } from '../../../core/systems/SerpentSystem';
import { CanvasUiRenderer, type UiModal } from '../../../render/CanvasUiRenderer';
import type { OverlayFlags } from '../scenarios/types';

export class OverlayRenderer {
  private readonly uiOverlay: CanvasUiRenderer;
  private readonly labSave = createDefaultSave();
  modal: UiModal = 'none';

  constructor(private readonly ctx: CanvasRenderingContext2D) {
    this.uiOverlay = new CanvasUiRenderer(ctx);
  }

  hitTest(x: number, y: number): ReturnType<CanvasUiRenderer['hitTest']> {
    return this.uiOverlay.hitTest(x, y);
  }

  render(engine: GameEngine, nowSec: number, flags: OverlayFlags, selectedSegId: number | null, isMuted = true): void {
    if (flags.hud) {
      this.uiOverlay.render(engine, this.labSave, this.modal, '', isMuted);
    } else if (engine.bossEntrance) {
      this.uiOverlay.renderBossEntrance(engine);
    }
    if (!flags.spine && !flags.magnet && !flags.combat) return;
    const ctx = this.ctx;
    const w = engine.viewWidth;
    const h = engine.viewHeight;
    if (w <= 0 || h <= 0) return;

    const shakeX = engine.screenShake > 0 ? Math.sin(nowSec * 67) * engine.screenShake : 0;
    const shakeY = engine.screenShake > 0 ? Math.cos(nowSec * 53) * engine.screenShake : 0;

    ctx.save();
    ctx.setTransform(ctx.canvas.width / w, 0, 0, ctx.canvas.height / h, 0, 0);
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(engine.cameraZoom, engine.cameraZoom);
    ctx.translate(-engine.cameraX, -engine.cameraY);

    if (flags.spine) this.drawSpineOverlay(engine, selectedSegId);
    if (flags.magnet) this.drawMagnetOverlay(engine);
    if (flags.combat) this.drawCombatOverlay(engine, selectedSegId);

    ctx.restore();
  }

  private drawSpineOverlay(engine: GameEngine, selectedSegId: number | null): void {
    const ctx = this.ctx;
    const s = engine.serpent;
    const segs = s.segments;

    // 1. Sampled distance spine curve
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(s.headX, s.headY);
    const maxDist = segs.reduce((sum, seg) => sum + seg.radius * 2, s.headRadius + 90);
    for (let d = 16; d <= maxDist; d += 18) {
      const p = s.sampleSpine(d);
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Segment centers, indices & inter-joint spacing checks
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      const selected = seg.id === selectedSegId;
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, selected ? seg.radius + 7 : 4, 0, Math.PI * 2);
      ctx.strokeStyle = selected ? '#fde047' : '#38bdf8';
      ctx.lineWidth = selected ? 2.6 : 1.5;
      ctx.stroke();

      this.drawTag(seg.x, seg.y - seg.radius - 8, `#${i + 1}`, selected ? '#fde047' : '#bae6fd');

      if (i > 0) {
        const prev = segs[i - 1];
        const actual = Math.hypot(seg.x - prev.x, seg.y - prev.y);
        const expected = prev.radius + seg.radius - 3;
        const delta = actual - expected;
        if (Math.abs(delta) > 4) {
          const mx = (seg.x + prev.x) * 0.5;
          const my = (seg.y + prev.y) * 0.5;
          this.drawTag(mx, my + 14, `${delta > 0 ? '+' : ''}${delta.toFixed(0)}px`, delta > 8 ? '#34d399' : '#fb7185');
        }
      }
    }
    ctx.restore();
  }

  private drawMagnetOverlay(engine: GameEngine): void {
    const ctx = this.ctx;
    const s = engine.serpent;
    const drag = engine.drag;
    const parting = s.getPartingState();

    ctx.save();
    // Base gap points along spine
    for (let i = 0; i <= s.segments.length; i += 1) {
      const g = s.getGapPose(i, false);
      const isLocked = drag?.active && drag.snapIndex === i;
      ctx.beginPath();
      ctx.arc(g.x, g.y, isLocked ? 9 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = isLocked ? 'rgba(52, 211, 153, 0.35)' : 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isLocked ? '#34d399' : 'rgba(125, 211, 252, 0.72)';
      ctx.lineWidth = isLocked ? 2.2 : 1.2;
      ctx.stroke();
    }

    // Active drag radii + parting diagnostic + failure reason
    if (drag?.active) {
      const { snapRadius, guideRadius } = engine.getDragRadii(drag.source);
      // Snap circle
      ctx.beginPath();
      ctx.arc(drag.worldX, drag.worldY, snapRadius, 0, Math.PI * 2);
      ctx.strokeStyle = drag.preview ? 'rgba(52, 211, 153, 0.75)' : 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 6]);
      ctx.stroke();

      // Far guide circle
      if (guideRadius > snapRadius) {
        ctx.beginPath();
        ctx.arc(drag.worldX, drag.worldY, guideRadius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 8]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      let diag = '';
      if (drag.preview) {
        diag = `锁定 #${drag.snapIndex} · 开口 ${parting.openPx.toFixed(0)}/${parting.targetPx.toFixed(0)}px (${Math.round(parting.progress * 100)}%)`;
      } else if (s.segments.length >= MAX_SEGMENTS && drag.source !== 'segment') {
        diag = `吸附拦截: ${MAX_SEGMENTS}/${MAX_SEGMENTS} 满编且范围内无可合成槽位`;
      } else if (drag.source === 'segment') {
        diag = `超出移位半径(${snapRadius}px) · 拖离≥85px可掷手雷`;
      } else {
        diag = `超出磁吸半径(${snapRadius}px)${drag.guide ? ` · 远程推荐 #${drag.guide.insertIndex}` : ''}`;
      }
      this.drawTag(drag.worldX, drag.worldY + 42, diag, drag.preview ? '#34d399' : '#fbbf24');
    }
    ctx.restore();
  }

  private drawCombatOverlay(engine: GameEngine, selectedSegId: number | null): void {
    const ctx = this.ctx;
    const s = engine.serpent;
    ctx.save();

    // Head hitbox
    ctx.beginPath();
    ctx.arc(s.headX, s.headY, s.headRadius, 0, Math.PI * 2);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Selected segment weapon range circle
    if (selectedSegId !== null) {
      const sel = s.segments.find((item) => item.id === selectedSegId);
      if (sel) {
        const spec = getWeaponSpec(sel.color, sel.tier);
        ctx.beginPath();
        ctx.arc(sel.x, sel.y, spec.range, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([10, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        this.drawTag(sel.x, sel.y - spec.range + 14, `射程 ${spec.range}px · CD ${spec.cooldown}s`, '#fde047');
      }
    }

    // Building hitboxes (highlight hazardous silos!)
    for (const b of engine.combat.buildings) {
      if (b.destroyed) continue;
      ctx.strokeStyle = b.kind === 'silo' ? '#f59e0b' : 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = b.kind === 'silo' ? 1.8 : 1.2;
      ctx.strokeRect(b.x - b.w * 0.5, b.y - b.h * 0.5, b.w, b.h);
      if (b.kind === 'silo') {
        this.drawTag(b.x, b.y - b.h * 0.5 - 8, '危化殉爆 155px', '#fbbf24');
      }
    }

    // Physical Blue Shield Dome collision boundaries (1:1 outer wall!)
    for (const d of s.getActiveShieldDomes()) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#38f8ff';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      this.drawTag(d.x, d.y - d.radius - 8, `★${d.tier} 穹顶 ${Math.ceil(d.hp)}/${d.maxHp} (r=${d.radius})`, '#7dd3fc');
    }

    // Orbital Strike dual-zone hitboxes (82px core / 215px outer)
    for (const st of engine.combat.orbitalStrikes) {
      if (st.elapsed < 0) continue;
      ctx.beginPath();
      ctx.arc(st.targetX, st.targetY, st.outerRadius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(st.targetX, st.targetY, st.coreRadius, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff4d4f';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      this.drawTag(st.targetX, st.targetY + st.coreRadius + 12, `ORBITAL ${st.phase.toUpperCase()} (${st.salvoIndex + 1}/${st.salvoCount})`, '#fecdd3');
    }

    // Enemies + Boss 4-part hitboxes
    for (const e of engine.combat.enemies) {
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.strokeStyle = e.kind === 'boss' ? '#fb7185' : '#f97316';
      ctx.lineWidth = e.kind === 'boss' ? 2.4 : 1.5;
      ctx.stroke();
      this.drawTag(e.x, e.y - e.radius - 10, `${e.kind.toUpperCase()} ${Math.ceil(e.hp)}/${e.maxHp}`, '#fecdd3');

      if (e.kind === 'boss' && e.bossParts) {
        for (const p of e.bossParts) {
          const px = e.x + p.offsetX;
          const py = e.y + p.offsetY;
          ctx.beginPath();
          ctx.arc(px, py, p.radius, 0, Math.PI * 2);
          ctx.strokeStyle = p.destroyed ? 'rgba(148,163,184,0.35)' : '#fde047';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          if (!p.destroyed) {
            this.drawTag(px, py + p.radius + 10, `${p.label} ${Math.ceil(p.hp)}`, '#fde68a');
          }
        }
      }
    }

    // Danger zones countdown
    for (const z of engine.combat.dangerZones) {
      const rem = Math.max(0, z.maxCharge - z.charge);
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
      this.drawTag(z.x, z.y, z.fired ? 'IMPACT!' : `空袭 ${rem.toFixed(2)}s`, '#fca5a5');
    }

    ctx.restore();
  }

  private drawTag(x: number, y: number, text: string, color: string): void {
    const ctx = this.ctx;
    ctx.font = '700 10.5px ui-monospace, Consolas, monospace';
    const w = ctx.measureText(text).width + 10;
    const h = 16;
    ctx.fillStyle = 'rgba(9, 14, 23, 0.86)';
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 3.5);
  }
}
