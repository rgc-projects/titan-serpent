import { WORLD_HEIGHT, WORLD_WIDTH } from '../types';

export const CELL_SIZE = 128;
const COLS = Math.ceil(WORLD_WIDTH / CELL_SIZE);
const ROWS = Math.ceil(WORLD_HEIGHT / CELL_SIZE);
const cell = (v: number, limit: number) => Math.max(0, Math.min(limit - 1, Math.floor(v / CELL_SIZE)));
const ascending = (a: number, b: number) => a - b;

interface Target { x: number; y: number; hp: number; radius?: number; w?: number; h?: number }

/** Center-indexed broad phase. Snapshot references keep indices valid across kills.
 * The caller owns the exact hit test. Query results are reused until the next query. */
export class SpatialGrid<T extends Target> {
  private readonly buckets = Array.from({ length: COLS * ROWS }, () => [] as number[]);
  private readonly occupied: number[] = [];
  private readonly items: T[] = [];
  private readonly candidates: number[] = [];
  private readonly hits: T[] = [];
  private padding = 0;

  rebuild(items: readonly T[]): void {
    for (const index of this.occupied) this.buckets[index].length = 0;
    this.occupied.length = this.items.length = 0;
    this.padding = 0;
    for (const item of items) {
      if (item.hp <= 0) continue;
      const index = cell(item.x, COLS) + cell(item.y, ROWS) * COLS;
      const bucket = this.buckets[index];
      if (!bucket.length) this.occupied.push(index);
      bucket.push(this.items.length);
      this.items.push(item);
      this.padding = Math.max(this.padding, item.radius ?? Math.max(item.w ?? 0, item.h ?? 0) / 2);
    }
  }

  private collect(x: number, y: number, range: number): number[] {
    const left = cell(x - range, COLS), right = cell(x + range, COLS);
    const top = cell(y - range, ROWS), bottom = cell(y + range, ROWS);
    const out = this.candidates;
    out.length = 0;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const bucket = this.buckets[row * COLS + col];
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }

  nearest(x: number, y: number, range: number, skip?: T, visited?: Pick<ReadonlySet<T>, 'has'>): T | null {
    let best = -1, bestSq = range * range;
    for (const idx of this.collect(x, y, range)) {
      const item = this.items[idx];
      if (item.hp <= 0 || item === skip || visited?.has(item)) continue;
      const d = (item.x - x) ** 2 + (item.y - y) ** 2;
      // Legacy acquisition favors the later target on a tie.
      if (d < bestSq || (d === bestSq && idx > best)) { best = idx; bestSq = d; }
    }
    return this.items[best] ?? null;
  }

  collisions(x: number, y: number, radius: number, hits = this.hits): readonly T[] {
    const indices = this.collect(x, y, radius + this.padding);
    if (indices.length > 1) indices.sort(ascending);
    hits.length = 0;
    for (const idx of indices) {
      const item = this.items[idx];
      if (item.hp > 0) hits.push(item);
    }
    return hits;
  }
}
