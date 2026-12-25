import type { CoreRitualFx } from '../../core/types';
import type { RitualTrackItem, ViewportPresetId } from './scenarios/types';

export type DirectorSpeed = 1 | 0.35 | 0.15;

export function syncRitualsIntoHistory(
  rituals: readonly CoreRitualFx[],
  history: RitualTrackItem[],
  tickCount: number,
): void {
  for (const r of rituals) {
    let entry = history.find((item) => item.id === r.id);
    if (!entry) {
      entry = {
        id: r.id,
        kind: r.kind,
        resultColor: r.resultColor,
        resultTier: r.resultTier,
        chainDepth: r.chainDepth,
        startTick: tickCount,
        burstTick: null,
        delay: r.delay,
        convergeDuration: r.convergeDuration,
        totalDuration: r.totalDuration,
        elapsed: r.elapsed,
        burstFired: r.burstFired,
        participantCount: r.participants.length,
        label: r.label ?? `${r.kind === 'upgrade' ? '升星' : r.kind === 'mix' ? '混色' : '接入'} ${r.resultColor}★${r.resultTier}`,
      };
      history.unshift(entry);
      if (history.length > 12) history.pop();
    }
    entry.elapsed = r.elapsed;
    if (r.burstFired && !entry.burstFired) {
      entry.burstFired = true;
      entry.burstTick = tickCount;
    }
  }
}

export function resolveStageCssBox(preset: ViewportPresetId, availW: number, availH: number): { cssW: number; cssH: number } {
  const presets: Partial<Record<ViewportPresetId, [number, number]>> = {
    landscape16_9: [1280, 720],
    portrait9_16: [540, 960],
    phone430: [430, 932],
  };
  const dim = presets[preset];
  if (!dim) return { cssW: availW, cssH: availH };
  const scale = Math.min(availW / dim[0], availH / dim[1]);
  return {
    cssW: Math.max(160, Math.floor(dim[0] * scale)),
    cssH: Math.max(160, Math.floor(dim[1] * scale)),
  };
}

export class LabClock {
  paused = false;
  speed: DirectorSpeed = 1;
  tickCount = 0;
  renderSec = 0;

  private lastFrameMs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  fps = 60;

  reset(): void {
    this.tickCount = 0;
    this.renderSec = 0;
    this.lastFrameMs = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
  }

  sampleRealDt(nowMs: number): number {
    if (this.lastFrameMs === 0) {
      this.lastFrameMs = nowMs;
      return 0;
    }
    const rawDt = Math.max(0, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;
    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.4) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
    return Math.min(0.05, rawDt);
  }

  advance(realDt: number, onStep: (simDt: number) => number): number {
    if (this.paused || realDt <= 0) return 0;
    const simDt = realDt * this.speed;
    const steps = onStep(simDt);
    this.tickCount += steps;
    this.renderSec += simDt;
    return steps;
  }

  stepOneTick(onStep: (simDt: number) => number): number {
    this.paused = true;
    const steps = onStep(1 / 60);
    this.tickCount += steps;
    this.renderSec += 1 / 60;
    return steps;
  }
}
