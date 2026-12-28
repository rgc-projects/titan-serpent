import type { TypedEventBus } from '@rgc/game-kit/core';
import type { RewardBatch, RewardCore } from '../data/coreRewards';
import { WORLD_HEIGHT, WORLD_WIDTH, type AirdropCore, type CoreEventMap } from '../types';

export const MAX_AMBIENT_DROPS = 3;
export const AMBIENT_LIFETIME = 18;
export const MAX_REWARD_DROPS = 8;
export const REWARD_LIFETIME = 32;
export const MAX_REWARD_QUEUE = 24;
export type { RewardBatch } from '../data/coreRewards';

interface EscortView {
  serpent: { headX: number; headY: number; headAngle: number; segments: readonly { x: number; y: number }[] };
  cameraZoom?: number; cameraX: number; cameraY: number; viewWidth: number; viewHeight: number;
}

interface Pending extends RewardCore {
  source: RewardBatch['source'];
  rewardBatchId: string;
}

function escortPosition(view: EscortView, field: AirdropCore[], index: number, count: number) {
  const { serpent, viewWidth: w, viewHeight: h, cameraX, cameraY } = view;
  const zoom = view.cameraZoom ?? 1;
  const left = Math.max(120, cameraX - (w / 2 - 74) / zoom);
  const right = Math.min(WORLD_WIDTH - 120, cameraX + (w / 2 - 74) / zoom);
  const top = Math.max(120, cameraY - (h / 2 - (h > w ? 168 : 106)) / zoom);
  const bottom = Math.min(WORLD_HEIGHT - 120, cameraY + (h / 2 - 114) / zoom);
  const twoRows = count >= 6;
  const row = twoRows ? index % 2 : 0;
  const column = twoRows ? Math.floor(index / 2) : index;
  const columns = twoRows ? Math.ceil((count - row) / 2) : count;
  const center = serpent.headAngle + (column - (columns - 1) / 2) * 0.64 + row * 0.32;
  const radii = twoRows ? (row ? [245, 165] : [165, 245]) : [205, 165, 245];
  let best = { x: cameraX, y: cameraY };
  let bestScore = -Infinity;
  // Search both sides of the intended bearing before falling back at a world edge.
  for (const radius of radii) {
    for (let i = 0; i < 72; i++) {
      const angle = center + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 36;
      const x = Math.max(left, Math.min(right, serpent.headX + Math.cos(angle) * radius));
      const y = Math.max(top, Math.min(bottom, serpent.headY + Math.sin(angle) * radius));
      let clearance = 100;
      for (const d of field) clearance = Math.min(clearance, Math.hypot(x - d.x, y - d.y));
      const distance = Math.hypot(x - serpent.headX, y - serpent.headY);
      const inArc = distance >= 165 - 1e-6 && distance <= 245 + 1e-6;
      const clearBody = !serpent.segments.some(s => (s.x - x) ** 2 + (s.y - y) ** 2 < 90 ** 2);
      if (clearance >= 98 && inArc && clearBody) return { x, y };
      // Preserve minimum separation before optimizing label clearance on crowded edges.
      const score = (clearance >= 72 ? 500 : 0) + (inArc ? 200 : 0) + (clearBody ? 25 : 0)
        + clearance - Math.max(0, 165 - distance, distance - 245) * 0.1 - i * 0.05;
      if (score > bestScore) { best = { x, y }; bestScore = score; }
    }
  }
  return best;
}

export class RewardDropSystem {
  field: AirdropCore[] = [];
  readonly rewardQueue: Pending[] = [];
  private readonly committed = new Set<string>();
  private nextId = 1;

  constructor(private readonly events: TypedEventBus<CoreEventMap>, private readonly view: EscortView) {}

  reset(): void {
    this.field = [];
    this.rewardQueue.length = 0;
    this.committed.clear();
    this.nextId = 1;
  }

  get ambientCount(): number {
    let count = 0;
    for (const d of this.field) if (d.source === 'ambient') count++;
    return count;
  }

  get nextDropId(): number { return this.nextId; }

  // Tactical supplies have their own slot. They must not displace or truncate queued loot.
  private get activeRewards(): number {
    let count = 0;
    for (const d of this.field) if (d.source !== 'ambient' && d.source !== 'tactical') count++;
    return count;
  }

  addTactical(color: RewardCore['color'], sector: number, ttl = REWARD_LIFETIME): void {
    const { x, y } = escortPosition(this.view, this.field, 0, 1);
    const drop = this.spawn({ color, tier: 2, source: 'tactical', rewardBatchId: 'tactical:' + sector },
      x, y, this.view.serpent.headAngle);
    drop.tacticalSector = sector;
    drop.ttl = Math.min(ttl, REWARD_LIFETIME);
    this.notifySpawned(drop);
  }

  addAmbient(core: RewardCore, x: number, y: number, angle: number, held?: number): AirdropCore {
    if (this.ambientCount >= MAX_AMBIENT_DROPS) {
      const index = this.field.findIndex(d => d.source === 'ambient' && d.id !== held);
      this.field.splice(index, 1);
    }
    const drop = this.spawn({ ...core, source: 'ambient' }, x, y, angle);
    this.notifySpawned(drop);
    return drop;
  }

  private spawn(core: Pending | (RewardCore & { source: 'ambient' }), x: number, y: number, angle: number): AirdropCore {
    const ttl = core.source === 'ambient' ? AMBIENT_LIFETIME : REWARD_LIFETIME;
    const drop: AirdropCore = {
      ...core, id: this.nextId++, x, y, dropHeight: 56, phase: 'descending',
      vx: Math.cos(angle) * 20, vy: Math.sin(angle) * 14, ttl, maxTtl: ttl, golden: core.tier === 2,
    };
    if (drop.source !== 'ambient') {
      const { headX, headY, headAngle } = this.view.serpent;
      drop.escortAngle = Math.atan2(y - headY, x - headX) - headAngle;
      drop.escortRadius = Math.hypot(x - headX, y - headY);
    }
    this.field.push(drop);
    return drop;
  }

  private notifySpawned(drop: AirdropCore): void {
    const { id, color, tier, source, rewardBatchId, x, y } = drop;
    this.events.emit('airdrop:spawned', { id, color, tier, source, rewardBatchId, x, y });
  }

  /** Reserve a batch atomically. A rejected batch can be retried without duplicating cores. */
  commit(batch: RewardBatch): boolean {
    if (batch.committed || this.committed.has(batch.id)) return false;
    const active = this.activeRewards;
    if (active + this.rewardQueue.length + batch.cores.length > MAX_REWARD_DROPS + MAX_REWARD_QUEUE) return false;
    batch.committed = true;
    this.committed.add(batch.id);
    const pending = batch.cores.map(({ color, tier }) => ({ color, tier, source: batch.source, rewardBatchId: batch.id }));
    this.distribute(pending);
    return true;
  }

  refill(): void {
    if (this.rewardQueue.length && this.activeRewards < MAX_REWARD_DROPS) this.distribute([]);
  }

  private distribute(incoming: Pending[]): void {
    const active = this.activeRewards;
    const pending = this.rewardQueue.splice(0).concat(incoming);
    const count = Math.min(MAX_REWARD_DROPS, active + pending.length);
    const spawned: AirdropCore[] = [];
    for (let index = active; index < count; index++) {
      const { x, y } = escortPosition(this.view, this.field, index, count);
      spawned.push(this.spawn(pending[index - active], x, y, this.view.serpent.headAngle));
    }
    this.rewardQueue.push(...pending.slice(count - active));
    // Publish only once the entire field and queue are consistent for synchronous listeners.
    for (const drop of spawned) this.notifySpawned(drop);
  }

  catchDrop(id: number): void {
    const index = this.field.findIndex(d => d.id === id);
    if (index < 0) return;
    const [{ color, tier, source, rewardBatchId }] = this.field.splice(index, 1);
    this.events.emit('airdrop:caught', { id, color, tier, source, rewardBatchId });
    this.refill();
  }
}
