import type { GameEngine } from '../core/GameEngine';

export type TransitionFrame = { kind: 'deploy' | 'ready'; ms: number };

// One RAF chain owns the canvas. Hand it to gameplay only after the SDK and save are ready.
export function startLoading(draw: () => void) {
  let next: FrameRequestCallback | undefined;
  const frame: FrameRequestCallback = now => {
    if (next) return next(now);
    draw();
    requestAnimationFrame(frame);
  };
  draw();
  requestAnimationFrame(frame);
  return (loop: FrameRequestCallback) => { next = loop; };
}

export class BattleTransitions {
  private start = 0;
  private launch?: () => void;
  private darkSubmitted = false;
  private resetClock = true;
  private last = 0;
  private readyAt = 0;
  private hidden = false;
  frame: TransitionFrame | null = null;

  constructor(private readonly engine: GameEngine, private readonly clock: () => number) {}

  get busy() { return this.frame !== null; }
  get ready() { return this.frame?.kind === 'ready'; }
  get canSync() {
    return !this.busy && this.engine.phase !== 'playing' && this.engine.phase !== 'paused';
  }

  deploy = (launch: () => void): void => {
    if (this.busy) return;
    this.frame = { kind: 'deploy', ms: 0 };
    this.launch = launch;
    this.start = this.clock();
    this.darkSubmitted = false;
    this.readyAt = 0;
  };

  resume(immediate = false): void {
    if (this.busy || this.hidden || this.engine.phase !== 'paused') return;
    if (immediate || this.engine.combatTime + 1e-8 < this.readyAt) {
      this.finishResume();
      this.resetClock = true;
      return;
    }
    this.start = this.clock();
    this.frame = { kind: 'ready', ms: 0 };
  }

  private finishResume(): void {
    this.frame = null;
    this.engine.phase = 'playing';
    this.readyAt = this.engine.combatTime + 3;
  }

  hide(): boolean {
    if (this.hidden) return false;
    this.hidden = true;
    if (!this.launch) this.frame = null;
    if (this.engine.phase === 'playing') this.engine.phase = 'paused';
    this.readyAt = 0;
    return true;
  }

  show(): void {
    this.hidden = false;
    this.resetClock = true;
  }

  // Called exactly once before drawing each frame. A delayed RAF must still submit
  // an opaque cover, then render the newly initialized battlefield under that cover.
  advance(now: number): number {
    const dt = this.resetClock ? 0 : Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.resetClock = false;
    if (this.hidden) return 0;
    const f = this.frame;
    if (!f) return dt;
    const ms = Math.max(0, now - this.start);
    f.ms = ms;
    if (f.kind === 'ready') {
      if (ms >= 500) this.finishResume();
    } else if (ms >= 130 && !this.darkSubmitted) {
      this.darkSubmitted = true;
      f.ms = Math.min(ms, 179);
      this.start = now - f.ms;
    } else if (ms >= 180 && this.launch) {
      const launch = this.launch;
      this.launch = undefined;
      f.ms = Math.min(ms, 249);
      this.start = now - f.ms;
      launch();
    } else if (ms >= 400) {
      this.frame = null;
    }
    return 0;
  }
}
