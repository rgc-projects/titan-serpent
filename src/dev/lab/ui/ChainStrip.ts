import { getWeaponSpec } from '../../../core/data/weapons';
import { MAX_SEGMENTS } from '../../../core/systems/SerpentSystem';
import { CORE_PALETTE } from '../../../render/SerpentRenderer';
import type { LabSession } from '../LabSession';

export class ChainStrip {
  readonly el: HTMLElement;
  private dragFromIdx: number | null = null;
  private lastSig = '';

  constructor(private readonly session: LabSession, private readonly onPickAdd: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'tl-chain-strip';
  }

  refresh(force = false): void {
    const segs = this.session.engine.serpent.segments;
    const selId = this.session.selectedSegmentId;
    const sig = `${selId}|${segs.map((s) => `${s.id}:${s.color}${s.tier}:${Math.round(s.hp)}`).join(',')}`;
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;

    this.el.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'tl-chain-head';
    head.innerHTML = `🐍 头部<br><span style="color:#fde047">${segs.length}/${MAX_SEGMENTS}</span>`;
    this.el.appendChild(head);

    segs.forEach((seg, idx) => {
      const pal = CORE_PALETTE[seg.color];
      const spec = getWeaponSpec(seg.color, seg.tier);
      const card = document.createElement('div');
      card.className = `tl-seg-card${seg.id === selId ? ' selected' : ''}`;
      card.draggable = true;
      card.title = `#${idx + 1} ${spec.colorLabel}·${spec.name} ★${seg.tier} (拖动重排 / 点击检视)`;

      const hpPct = Math.max(0, Math.min(100, Math.round((seg.hp / Math.max(1, seg.maxHp)) * 100)));
      card.innerHTML = `
        <div class="tl-seg-top">
          <span style="color:#91a3bb">#${idx + 1}</span>
          <span class="tl-seg-dot" style="background:${pal.main}"></span>
          <span style="color:#fde047">★${seg.tier}</span>
        </div>
        <div class="tl-seg-name">${spec.shortLabel}</div>
        <div class="tl-seg-hp"><i style="width:${hpPct}%;background:${hpPct < 40 ? '#fb7185' : '#34d399'}"></i></div>
      `;

      const del = document.createElement('button');
      del.className = 'tl-seg-del';
      del.textContent = '×';
      del.title = '移除该节';
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.session.removeSegmentById(seg.id);
      });
      card.appendChild(del);

      card.addEventListener('click', () => {
        this.session.selectedSegmentId = seg.id;
        this.session.renderFrame();
        this.refresh(true);
      });
      card.addEventListener('dragstart', () => { this.dragFromIdx = idx; });
      card.addEventListener('dragover', (ev) => { ev.preventDefault(); });
      card.addEventListener('drop', (ev) => {
        ev.preventDefault();
        if (this.dragFromIdx !== null && this.dragFromIdx !== idx) {
          this.session.reorderSegment(this.dragFromIdx, idx);
        }
        this.dragFromIdx = null;
      });

      this.el.appendChild(card);
    });

    if (segs.length < MAX_SEGMENTS) {
      const addBtn = document.createElement('button');
      addBtn.className = 'tl-btn sm green';
      addBtn.textContent = '+ 加节';
      addBtn.title = '按右侧选中颜色与星级追加一节';
      addBtn.addEventListener('click', () => this.onPickAdd());
      this.el.appendChild(addBtn);
    }
  }
}
