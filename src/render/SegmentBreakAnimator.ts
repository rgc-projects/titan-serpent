import type { GameEngine } from '../core/GameEngine';
import type { SerpentSegment } from '../core/types';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface ActiveBreak {
  id: number;
  frontId: number;
  backId?: number;
  lostCount: number;
  gapPx: number;
  holdSec: number;
  pullSec: number;
  elapsed: number;
  ruptureSec: number;
  reconnectSec: number;
  pullAudioFired: boolean;
  reconnectFired: boolean;
  lastX: number;
  lastY: number;
  fullVfx: boolean;
  sparks: Spark[];
}

const RUPTURE_SEC = 0.065;
const RECONNECT_SEC = 0.105;

export class SegmentBreakAnimator {
  private readonly breaks: ActiveBreak[] = [];
  private nextId = 1;
  private subscribedEngine: GameEngine | null = null;
  private lastNowSec = -1;

  bind(engine: GameEngine): void {
    if (this.subscribedEngine === engine) return;
    this.subscribedEngine = engine;
    this.breaks.length = 0;
    this.lastNowSec = -1;
    engine.events.on('run:started', () => {
      this.breaks.length = 0;
    });
    engine.events.on('segment:severed', (p) => {
      this.onSevered(p.frontId, p.backId, p.x, p.y, p.lostCount);
    });
  }

  private onSevered(frontId: number, backId: number | undefined, x: number, y: number, lostCount: number): void {
    const safeCount = Math.max(1, lostCount);
    const gapPx = Math.min(104, 46 + (safeCount - 1) * 30);
    const holdSec = safeCount >= 3 ? 0.26 : safeCount === 2 ? 0.21 : 0.16;
    const pullSec = safeCount >= 3 ? 0.30 : safeCount === 2 ? 0.26 : 0.23;

    // If re-severed at an existing active gap, extend smoothly without teleporting!
    const existing = this.breaks.find((b) =>
      b.frontId === frontId || (backId !== undefined && b.backId === backId),
    );
    if (existing) {
      existing.frontId = frontId;
      existing.backId = backId;
      existing.lostCount = Math.min(6, existing.lostCount + safeCount);
      existing.gapPx = Math.min(114, existing.gapPx + 32);
      existing.elapsed = Math.min(existing.elapsed, RUPTURE_SEC);
      existing.pullAudioFired = false;
      existing.reconnectFired = false;
      existing.lastX = x;
      existing.lastY = y;
      this.spawnBurstSparks(existing, x, y, 10, '#ff8d3a');
      return;
    }

    const activeFull = this.breaks.filter((b) => b.fullVfx && b.backId !== undefined).length;
    const brk: ActiveBreak = {
      id: this.nextId++,
      frontId,
      backId,
      lostCount: safeCount,
      gapPx,
      holdSec,
      pullSec,
      elapsed: 0,
      ruptureSec: RUPTURE_SEC,
      reconnectSec: RECONNECT_SEC,
      pullAudioFired: false,
      reconnectFired: false,
      lastX: x,
      lastY: y,
      fullVfx: activeFull < 2,
      sparks: [],
    };
    this.spawnBurstSparks(brk, x, y, 10 + safeCount * 3, '#ff9c38');
    this.breaks.push(brk);
    if (this.breaks.length > 4) this.breaks.shift();
  }

  private spawnBurstSparks(brk: ActiveBreak, x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i += 1) {
      const ang = (i / Math.max(1, count)) * Math.PI * 2 + (brk.id * 1.3 + i * 0.7) % 0.8;
      const spd = 130 + ((i * 53 + brk.id * 29) % 180);
      const maxLife = 0.12 + ((i * 37) % 14) * 0.01;
      brk.sparks.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: maxLife,
        maxLife,
        color: i % 3 === 0 ? '#fff5c0' : color,
        size: i % 2 === 0 ? 3.2 : 2.1,
      });
    }
  }

  update(engine: GameEngine, nowSec: number): void {
    this.bind(engine);
    if (this.lastNowSec < 0 || nowSec < this.lastNowSec) {
      this.lastNowSec = nowSec;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, nowSec - this.lastNowSec));
    this.lastNowSec = nowSec;
    if (dt <= 0 || this.breaks.length === 0) return;

    const segs = engine.serpent.segments;
    for (let i = this.breaks.length - 1; i >= 0; i -= 1) {
      const b = this.breaks[i];
      b.elapsed += dt;
      const pullStart = b.ruptureSec + b.holdSec;
      const reconnectStart = pullStart + b.pullSec;
      const totalDur = b.backId === undefined ? b.ruptureSec + 0.24 : reconnectStart + b.reconnectSec;

      const frontPose = this.resolveFrontPose(engine, b);
      if (frontPose) {
        b.lastX = frontPose.x;
        b.lastY = frontPose.y;
      }

      if (b.backId !== undefined) {
        const hasBack = segs.some((s) => s.id === b.backId);
        if (!hasBack) b.backId = undefined;
      }

      if (b.backId !== undefined && !b.pullAudioFired && b.elapsed >= pullStart) {
        b.pullAudioFired = true;
        if (b.fullVfx) {
          engine.events.emit('segment:magnet_pull', { x: b.lastX, y: b.lastY, lostCount: b.lostCount });
        }
      }

      if (b.backId !== undefined && !b.reconnectFired && b.elapsed >= reconnectStart) {
        b.reconnectFired = true;
        this.spawnBurstSparks(b, b.lastX, b.lastY, 14 + b.lostCount * 2, '#7ef5ff');
        if (b.fullVfx) {
          engine.events.emit('segment:reconnected', { x: b.lastX, y: b.lastY, lostCount: b.lostCount });
        }
      }

      // Tick localized rupture / weld sparks
      for (let s = b.sparks.length - 1; s >= 0; s -= 1) {
        const sp = b.sparks[s];
        sp.life -= dt;
        if (sp.life <= 0) {
          b.sparks.splice(s, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= Math.max(0, 1 - dt * 5.2);
        sp.vy *= Math.max(0, 1 - dt * 5.2);
      }

      if (b.elapsed >= totalDur && b.sparks.length === 0) {
        this.breaks.splice(i, 1);
      }
    }
  }

  hasActiveBreaks(): boolean {
    return this.breaks.length > 0;
  }

  /** Computes render-only spine distance offsets (positive = pushed further back along trail, negative = compressed). */
  computeVisualOffsets(segs: readonly SerpentSegment[]): number[] | null {
    if (this.breaks.length === 0 || segs.length === 0) return null;
    let any = false;
    const offsets = new Array<number>(segs.length).fill(0);
    for (const b of this.breaks) {
      if (b.backId === undefined) continue;
      const backIdx = segs.findIndex((s) => s.id === b.backId);
      if (backIdx < 0) continue;
      const pullStart = b.ruptureSec + b.holdSec;
      const reconnectStart = pullStart + b.pullSec;
      let delta = 0;
      let frontRecoil = 0;
      if (b.elapsed < b.ruptureSec) {
        const u = b.elapsed / b.ruptureSec;
        delta = b.gapPx + 10 * Math.sin(u * Math.PI);
        frontRecoil = -6 * Math.sin(u * Math.PI);
      } else if (b.elapsed < pullStart) {
        delta = b.gapPx;
      } else if (b.elapsed < reconnectStart) {
        const u = Math.max(0, Math.min(1, (b.elapsed - pullStart) / b.pullSec));
        delta = b.gapPx * (1 - u * u);
      } else {
        const u = Math.max(0, Math.min(1, (b.elapsed - reconnectStart) / b.reconnectSec));
        // Damped KA-CHUNK snap bounce: -5px -> +2px -> 0px
        delta = -5 * Math.sin(u * Math.PI * 1.5) * (1 - u);
      }
      if (Math.abs(frontRecoil) > 0.2 && backIdx > 0) {
        offsets[backIdx - 1] += frontRecoil;
        any = true;
      }
      if (Math.abs(delta) > 0.2) {
        // Full visual gap right behind the break, gently tapering deep down ultra-long chains
        for (let k = backIdx; k < segs.length; k += 1) {
          const stepsBehind = k - backIdx;
          const decay = stepsBehind <= 8 ? 1 : Math.max(0.28, 1 - (stepsBehind - 8) * 0.055);
          offsets[k] += delta * decay;
        }
        any = true;
      }
    }
    return any ? offsets : null;
  }

  /** Returns true when spine link `linkIdx` (between chain[linkIdx-1] and chain[linkIdx]) is currently severed open! */
  isSeveredLink(linkIdx: number, segs: readonly SerpentSegment[]): boolean {
    if (this.breaks.length === 0 || linkIdx < 1 || linkIdx > segs.length) return false;
    const backSeg = segs[linkIdx - 1];
    if (!backSeg) return false;
    for (const b of this.breaks) {
      if (b.backId !== backSeg.id) continue;
      const reconnectStart = b.ruptureSec + b.holdSec + b.pullSec;
      if (b.elapsed < reconnectStart - 0.015) return true;
    }
    return false;
  }

  private resolveFrontPose(engine: GameEngine, b: ActiveBreak): { x: number; y: number; angle: number } | null {
    const sp = engine.serpent;
    if (b.frontId === 0) return { x: sp.headX, y: sp.headY, angle: sp.headAngle };
    const seg = sp.segments.find((s) => s.id === b.frontId);
    if (seg) return { x: seg.x, y: seg.y, angle: seg.angle };
    return null;
  }

  /** Renders exposed severed sockets, crackling cyan magnetic tether arcs, converging particles, and weld flashes! */
  renderOverlay(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    visualPos: ReadonlyMap<number, { x: number; y: number; angle: number }>,
    nowSec: number,
  ): void {
    if (this.breaks.length === 0) return;
    const sp = engine.serpent;
    const segs = sp.segments;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const b of this.breaks) {
      const pullStart = b.ruptureSec + b.holdSec;
      const reconnectStart = pullStart + b.pullSec;

      const frontPt = b.frontId === 0
        ? { x: sp.headX, y: sp.headY, angle: sp.headAngle }
        : visualPos.get(b.frontId) ?? this.resolveFrontPose(engine, b) ?? { x: b.lastX, y: b.lastY, angle: sp.headAngle };
      const backSeg = b.backId !== undefined ? segs.find((s) => s.id === b.backId) : undefined;
      const backPt = backSeg ? (visualPos.get(backSeg.id) ?? { x: backSeg.x, y: backSeg.y, angle: backSeg.angle }) : null;

      // 1. Hot molten rupture glow at exposed sockets (0 -> 180ms)
      if (b.elapsed < 0.18) {
        const u = 1 - b.elapsed / 0.18;
        for (const pt of backPt ? [frontPt, backPt] : [frontPt]) {
          const g = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 28);
          g.addColorStop(0, `rgba(255, 241, 160, ${(0.88 * u).toFixed(3)})`);
          g.addColorStop(0.55, `rgba(255, 103, 40, ${(0.62 * u).toFixed(3)})`);
          g.addColorStop(1, 'rgba(255, 103, 40, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 28, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Exposed open-socket crackling discharge during SEPARATED phase
      if (backPt && b.elapsed >= b.ruptureSec && b.elapsed < pullStart) {
        const mx = (frontPt.x + backPt.x) * 0.5;
        const my = (frontPt.y + backPt.y) * 0.5;
        const flicker = 0.55 + 0.45 * Math.sin(nowSec * 42 + b.id);
        ctx.strokeStyle = `rgba(255, 196, 86, ${(0.72 * flicker).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(frontPt.x, frontPt.y);
        ctx.lineTo(mx + Math.sin(nowSec * 55 + b.id) * 9, my + Math.cos(nowSec * 47 + b.id) * 9);
        ctx.stroke();
      }

      // 3. Dual Cyan-White Magnetic Tether Arcs + Converging Particles during MAGNET_PULL!
      if (backPt && b.fullVfx && b.elapsed >= pullStart && b.elapsed < reconnectStart) {
        const u = Math.max(0, Math.min(1, (b.elapsed - pullStart) / b.pullSec));
        const dx = backPt.x - frontPt.x;
        const dy = backPt.y - frontPt.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          const nx = -dy / dist;
          const ny = dx / dist;
          const jitterStep = Math.floor(nowSec / 0.04);
          const amp = 8 - 7 * u;

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (let rail = 0; rail < 2; rail += 1) {
            const side = rail === 0 ? -1 : 1;
            const pts: Array<{ x: number; y: number }> = [];
            for (let k = 0; k <= 6; k += 1) {
              const t = k / 6;
              const env = Math.sin(t * Math.PI);
              const jig = Math.sin(jitterStep * 7.3 + k * 4.1 + rail * 2.9 + b.id) * amp * env;
              const off = side * (6 * (1 - u * 0.6)) * env + jig;
              pts.push({
                x: frontPt.x + dx * t + nx * off,
                y: frontPt.y + dy * t + ny * off,
              });
            }
            // Outer cyan plasma glow
            ctx.strokeStyle = 'rgba(34, 188, 255, 0.38)';
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let k = 1; k < pts.length; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
            ctx.stroke();

            // Crisp electric cyan-white core
            ctx.strokeStyle = '#8df8ff';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let k = 1; k < pts.length; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
            ctx.stroke();
          }

          // Converging magnetic pull particles streaming into the seam
          const mx = (frontPt.x + backPt.x) * 0.5;
          const my = (frontPt.y + backPt.y) * 0.5;
          for (let p = 0; p < 10; p += 1) {
            const phase = (nowSec * 5.2 + p * 0.1 + b.id * 0.3) % 1;
            const a = p * 0.628 + b.id;
            const r = (1 - phase) * 34;
            ctx.fillStyle = `rgba(141, 248, 255, ${(phase * 0.85).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(mx + Math.cos(a) * r, my + Math.sin(a) * r, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 4. Reconnect KA-CHUNK Weld Flash Ring (12 -> 44px over 140ms)
      if (b.reconnectFired) {
        const since = b.elapsed - reconnectStart;
        if (since >= 0 && since <= 0.14) {
          const u = since / 0.14;
          const rx = backPt ? (frontPt.x + backPt.x) * 0.5 : frontPt.x;
          const ry = backPt ? (frontPt.y + backPt.y) * 0.5 : frontPt.y;
          const rad = 12 + 32 * u;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(141, 248, 255, ${(0.90 * (1 - u)).toFixed(3)})`;
          ctx.lineWidth = 4.2 * (1 - u * 0.65);
          ctx.beginPath();
          ctx.arc(rx, ry, rad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = `rgba(255, 247, 194, ${(0.72 * (1 - u)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(rx, ry, 14 * (1 - u * 0.5), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 5. Metallic Rupture & Welding Sparks
      for (const spk of b.sparks) {
        const alpha = Math.max(0, spk.life / Math.max(0.01, spk.maxLife));
        ctx.fillStyle = spk.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(spk.x, spk.y, spk.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
