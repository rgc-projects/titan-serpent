import { getSerpentWeaponName, type SerpentId } from '../data/serpents';
import { getWeaponSpec } from '../data/weapons';
import type { CoreColor, CoreTier, MergePreview, SerpentSegment } from '../types';
import { simulateMerges, type SegmentSeed } from './MergeResolver';

type Hint = Omit<MergePreview, 'worldX' | 'worldY' | 'spineAngle'> & {
  hasMix: boolean;
  hasTriple: boolean;
  reachesThree: boolean;
};
type Colors = { damagedTriples: CoreColor[]; triples: CoreColor[]; mixes: CoreColor[] };

/** Lazy gap tables survive motion. HP changes invalidate only the wounded-core ranking. */
export class MergeHintCache {
  chainRevision = 0;
  damageRevision = 0;
  private mix = true;
  private serpent: SerpentId = 'industrial';
  private readonly tables = new Map<string, (Hint | null | undefined)[]>();
  private readonly recommendations = new Map<number, Colors>();

  constructor(private readonly maxSegments: number) {}

  chainChanged(): void {
    this.chainRevision++;
    this.tables.clear();
    this.recommendations.clear();
  }

  damageChanged(): void {
    this.damageRevision++;
    this.recommendations.clear();
  }

  private checkRules(mix: boolean, serpentId: SerpentId): void {
    if (mix === this.mix && serpentId === this.serpent) return;
    this.mix = mix;
    this.serpent = serpentId;
    this.chainChanged();
  }

  preview(segments: readonly SerpentSegment[], gap: number, color: CoreColor, tier: CoreTier, mix: boolean, excludeSegmentId?: number, serpentId: SerpentId = 'industrial'): Hint | null {
    this.checkRules(mix, serpentId);
    const key = color + tier + ':' + (excludeSegmentId ?? '');
    let table = this.tables.get(key);
    if (!table) {
      table = new Array(this.maxSegments + 1);
      this.tables.set(key, table);
    }
    const hint = table[gap];
    if (hint !== undefined) return hint;
    return table[gap] = this.evaluate(segments, gap, color, tier, mix, excludeSegmentId, serpentId);
  }

  private evaluate(segments: readonly SerpentSegment[], gap: number, color: CoreColor, tier: CoreTier, mix: boolean, excludeSegmentId: number | undefined, serpentId: SerpentId): Hint | null {
    const excluded = excludeSegmentId === undefined ? -1 : segments.findIndex(s => s.id === excludeSegmentId);
    const insertIndex = excluded >= 0 && excluded < gap ? gap - 1 : gap;
    const sim: (SegmentSeed & { id?: number })[] = segments.slice();
    if (excluded >= 0) sim.splice(excluded, 1);
    sim.splice(insertIndex, 0, { color, tier });
    let depth = 0;
    let result: SegmentSeed = { color, tier };
    let kind: MergePreview['kind'] = 'insert';
    let firstStepParticipantIds: number[] = [];
    const baseSpec = getWeaponSpec(color, tier);
    const baseName = getSerpentWeaponName(serpentId, color);
    let label = excludeSegmentId === undefined
      ? `接入 · ${baseName}`
      : `移位 · ${baseName}`;
    let detail = excludeSegmentId === undefined ? baseSpec.tagline : '调整蛇身火力站位';
    // Clarify immediately if placed beside same-color core of different star tier or max ★3!
    const leftNbr = sim[insertIndex - 1];
    const rightNbr = sim[insertIndex + 1];
    const diffTierSameColor = [leftNbr, rightNbr].find((n) => n && n.color === color && n.tier !== tier);
    if (tier === 3 && ((leftNbr?.color === color && leftNbr.tier === 3) || (rightNbr?.color === color && rightNbr.tier === 3))) {
      detail = '已达最高星级 ★3，无法继续升星';
    } else if (diffTierSameColor) {
      detail = `同色需同星级才可三合一（当前 ★${tier} vs 相邻 ★${diffTierSameColor.tier}）`;
    }
    const simulation = simulateMerges(sim, mix);
    if (simulation.segments.length > this.maxSegments) return null;
    for (const step of simulation.steps) {
      if (depth === 0) {
        firstStepParticipantIds = sim
          .slice(step.index, step.index + step.count)
          .map((item) => item.id)
          .filter((id): id is number => typeof id === 'number');
      }
      result = step;
      depth += 1;
      const spec = getWeaponSpec(step.color, step.tier);
      const stepName = getSerpentWeaponName(serpentId, step.color);
      if (step.count === 3) {
        kind = 'upgrade';
        label = `${spec.colorLabel}×3 → ★${step.tier} ${stepName}!`;
        detail = step.tier === 3 ? '火力 ×10.7 · 终极重甲' : '火力 ×3.2 · 装甲翻倍';
      } else {
        kind = 'mix';
        label = `${spec.recipeText} → ${spec.colorLabel}·${stepName}!`;
        detail = spec.tagline;
      }
    }
    if (depth > 1) {
      const finalSpec = getWeaponSpec(result.color, result.tier);
      const finalName = getSerpentWeaponName(serpentId, result.color);
      kind = 'chain';
      label = `连锁 ×${depth} → ★${result.tier} ${finalName}!`;
      detail = `多段进化 · ${finalSpec.tagline}`;
    }
    return {
      insertIndex, kind, resultColor: result.color, resultTier: result.tier,
      label, detail,
      participantIds: firstStepParticipantIds,
      hasMix: simulation.steps.some(s => s.count === 2),
      hasTriple: simulation.steps.some(s => s.count === 3),
      reachesThree: simulation.steps.some(s => s.count === 3 && s.tier === 3),
    };
  }

  legalColors(segments: readonly SerpentSegment[], tier: 1 | 2, mix: boolean, serpentId: SerpentId = 'industrial'): Colors {
    this.checkRules(mix, serpentId);
    const cached = this.recommendations.get(tier);
    if (cached) return cached;
    const colors: CoreColor[] = ['red', 'yellow', 'blue', 'orange', 'green', 'purple'];
    const damagedTriples: CoreColor[] = [];
    const triples: CoreColor[] = [];
    const mixes: CoreColor[] = [];

    for (const color of colors) {
      let hasDamagedTriple = false;
      let hasTriple = false;
      let hasMix = false;
      for (let gap = 0; gap <= segments.length; gap += 1) {
        const preview = this.preview(segments, gap, color, tier, mix, undefined, serpentId);
        if (!preview) continue;
        if (preview.kind === 'upgrade' || preview.kind === 'chain') {
          hasTriple = true;
          const partIds = preview.participantIds ?? [];
          if (partIds.some((id) => {
            const seg = segments.find((s) => s.id === id);
            return seg ? seg.hp / Math.max(1, seg.maxHp) < 0.72 : false;
          })) {
            hasDamagedTriple = true;
          }
        } else if (preview.kind === 'mix') {
          hasMix = true;
        }
      }
      if (hasDamagedTriple) damagedTriples.push(color);
      else if (hasTriple) triples.push(color);
      else if (hasMix) mixes.push(color);
    }
    const result = { damagedTriples, triples, mixes };
    this.recommendations.set(tier, result);
    return result;
  }
}
