export const TRAIL_STEP = 4;
const CAPACITY = 4096;
const MASK = CAPACITY - 1;
type Point = { x: number; y: number };

/** Equal arc-length samples, plus the fractional step between the latest sample and the head. */
export class SpineTrail {
  private readonly xs = new Float32Array(CAPACITY);
  private readonly ys = new Float32Array(CAPACITY);
  private cursor = 0;
  private remainder = 0;
  private x = 0;
  private y = 0;

  reset(x: number, y: number, heading: number): void {
    this.cursor = this.remainder = 0;
    this.x = this.xs[0] = x;
    this.y = this.ys[0] = y;
    // Keep the opening S-bend, then coil long starting formations inside the city.
    const originX = x, originY = y;
    for (let i = 1; i < CAPACITY; i++) {
      const d = i * TRAIL_STEP;
      let angle = heading - 0.81 * (1 - Math.cos(d / 79));
      if (d > 640) {
        const radial = Math.atan2(y - originY, x - originX);
        const radius = 640 + 180 * Math.sin(d / 1150);
        angle = radial + Math.PI / 2 - Math.atan((Math.hypot(x - originX, y - originY) - radius) / 360);
      }
      this.xs[-i & MASK] = x -= Math.cos(angle) * TRAIL_STEP;
      this.ys[-i & MASK] = y -= Math.sin(angle) * TRAIL_STEP;
    }
  }

  // Only the occupied arc is needed to keep a locked strike aligned with the body.
  capture(distance: number): number[] {
    const points = [this.remainder];
    const count = Math.min(CAPACITY, Math.ceil(distance / TRAIL_STEP) + 1);
    for (let i = 0; i < count; i++) {
      const at = (this.cursor - i) & MASK;
      points.push(this.xs[at], this.ys[at]);
    }
    return points;
  }

  restore(x: number, y: number, points: number[]): void {
    this.x = x;
    this.y = y;
    this.remainder = Math.max(0, Math.min(TRAIL_STEP, points[0]));
    for (let i = 1; i < points.length; i += 2) {
      const at = (this.cursor - (i - 1) / 2) & MASK;
      this.xs[at] = points[i];
      this.ys[at] = points[i + 1];
    }
  }

  advance(x: number, y: number): void {
    const dx = x - this.x, dy = y - this.y;
    const length = Math.hypot(dx, dy);
    let next = TRAIL_STEP - this.remainder;
    while (next <= length) {
      this.cursor = (this.cursor + 1) & MASK;
      this.xs[this.cursor] = this.x + dx * (next / length);
      this.ys[this.cursor] = this.y + dy * (next / length);
      next += TRAIL_STEP;
    }
    this.remainder = length + TRAIL_STEP - next;
    this.x = x;
    this.y = y;
  }

  sample(distance: number, out: Point = { x: 0, y: 0 }): Point {
    if (distance <= this.remainder) {
      const t = distance <= 0 ? 0 : distance / this.remainder;
      out.x = this.x + (this.xs[this.cursor] - this.x) * t;
      out.y = this.y + (this.ys[this.cursor] - this.y) * t;
    } else {
      const offset = Math.min(CAPACITY - 1, (distance - this.remainder) / TRAIL_STEP);
      const steps = Math.floor(offset);
      const i = (this.cursor - steps) & MASK, j = (i - 1) & MASK;
      out.x = this.xs[i] + (this.xs[j] - this.xs[i]) * (offset - steps);
      out.y = this.ys[i] + (this.ys[j] - this.ys[i]) * (offset - steps);
    }
    return out;
  }
}
