import type { LabSession } from '../LabSession';

export class TimelineBar {
  readonly el: HTMLElement;
  private readonly listEl: HTMLElement;
  private lastSig = '';

  constructor(private readonly session: LabSession) {
    this.el = document.createElement('div');
    this.el.className = 'tl-timeline';

    const ctrl = document.createElement('div');
    ctrl.className = 'tl-bar-group';
    ctrl.innerHTML = '<span class="tl-badge">熔铸时间轴</span>';

    const nextBurstBtn = document.createElement('button');
    nextBurstBtn.className = 'tl-btn sm gold';
    nextBurstBtn.textContent = '⏭ 下一爆发';
    nextBurstBtn.title = '单步快进至下一次合体/混色爆发瞬间';
    nextBurstBtn.addEventListener('click', () => this.session.jumpToNextBurst());

    const goldenBtn = document.createElement('button');
    goldenBtn.className = 'tl-btn sm';
    goldenBtn.textContent = '⚡ 三段连锁';
    goldenBtn.title = '一键重演黄金用例 forge.triple-mix-triple';
    goldenBtn.addEventListener('click', () => this.session.triggerGoldenTripleChain());

    ctrl.append(nextBurstBtn, goldenBtn);
    this.listEl = document.createElement('div');
    this.listEl.className = 'tl-bar-group';
    this.el.append(ctrl, this.listEl);
  }

  refresh(): void {
    this.el.classList.toggle('collapsed', !this.session.prefs.timelineOpen);
    const items = this.session.ritualHistory;
    const hitstopMs = Math.round(this.session.engine.hitstopTimer * 1000);
    const sig = `${hitstopMs}|${items.map((r) => `${r.id}:${r.burstFired}:${r.burstTick}:${Math.round(r.elapsed * 100)}`).join(',')}`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;

    this.listEl.innerHTML = '';
    if (hitstopMs > 0) {
      const hs = document.createElement('span');
      hs.className = 'tl-badge';
      hs.style.borderColor = '#fb7185';
      hs.style.color = '#fda4af';
      hs.textContent = `HITSTOP ${hitstopMs}ms`;
      this.listEl.appendChild(hs);
    }

    if (items.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'tl-muted';
      empty.textContent = '暂无仪式记录 — 点击「⚡ 三段连锁」或拖入核心触发，支持「.」逐帧与「⏭ 下一爆发」定位';
      this.listEl.appendChild(empty);
      return;
    }

    for (const r of items.slice(0, 6)) {
      const chip = document.createElement('div');
      chip.className = `tl-ritual-chip${r.burstFired ? ' fired' : ''}`;
      const status = r.burstFired ? `◆ 爆发 T${r.burstTick}` : `聚拢 ${Math.round(Math.min(1, Math.max(0, r.elapsed - r.delay) / Math.max(0.01, r.convergeDuration)) * 100)}%`;
      chip.textContent = `[×${r.chainDepth}] ${r.label} · ${r.participantCount}源 · ${status}`;
      this.listEl.appendChild(chip);
    }
  }
}
