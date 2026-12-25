import type { DirectorSpeed } from '../LabClock';
import { LabInput } from '../LabInput';
import { LabSession } from '../LabSession';
import { InspectorPanels } from '../panels/InspectorPanels';
import type { LabTabId, OverlayFlags, ViewportPresetId } from '../scenarios/types';
import { ChainStrip } from './ChainStrip';
import './lab.css';
import { TimelineBar } from './TimelineBar';

const TABS: ReadonlyArray<{ id: LabTabId; label: string }> = [
  { id: 'serpent', label: '🐍 蛇身' },
  { id: 'forge', label: '⚡ 熔铸' },
  { id: 'battlefield', label: '🏙 战场' },
  { id: 'audio', label: '🔊 音效' },
];

export class LabShell {
  readonly root: HTMLElement;
  private readonly session: LabSession;
  private readonly input: LabInput;
  private readonly chainStrip: ChainStrip;
  private readonly timeline: TimelineBar;
  private readonly panels: InspectorPanels;
  private readonly hudPill: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly speedBtns = new Map<DirectorSpeed, HTMLButtonElement>();
  private readonly overlayBtns = new Map<keyof OverlayFlags, HTMLButtonElement>();
  private readonly tabBtns = new Map<LabTabId, HTMLButtonElement>();

  constructor(private readonly onClose: () => void) {
    this.root = document.createElement('div');
    this.root.id = 'titan-dev-lab-root';
    this.root.className = 'titan-lab-root';

    // Top Director Bar
    const topbar = document.createElement('header');
    topbar.className = 'tl-topbar';
    const leftGroup = document.createElement('div');
    leftGroup.className = 'tl-bar-group';
    leftGroup.innerHTML = '<span class="tl-brand">🧪 泰坦实机实验室 <span class="tl-badge">F9</span></span>';

    const playGroup = document.createElement('div');
    playGroup.className = 'tl-bar-group';
    this.playBtn = this.mkBtn('⏸ 暂停', 'sm', () => this.session.togglePause());
    const stepBtn = this.mkBtn('+1f (.)', 'sm', () => this.session.stepOneTick());
    const resetBtn = this.mkBtn('↻ 重开', 'sm', () => this.session.loadScenario(this.session.scenario));
    playGroup.append(this.playBtn, stepBtn, resetBtn);
    for (const sp of [1, 0.35, 0.15] as DirectorSpeed[]) {
      const b = this.mkBtn(`${sp}×`, 'sm', () => this.session.setSpeed(sp));
      this.speedBtns.set(sp, b);
      playGroup.appendChild(b);
    }

    const rightGroup = document.createElement('div');
    rightGroup.className = 'tl-bar-group';
    const vpSel = document.createElement('select');
    vpSel.className = 'tl-select';
    vpSel.style.width = '112px';
    vpSel.style.height = '26px';
    const vps: Array<[ViewportPresetId, string]> = [
      ['fit', '画幅: 自适应'],
      ['landscape16_9', '16:9 横屏'],
      ['portrait9_16', '9:16 竖屏'],
      ['phone430', '430×932 手机'],
    ];
    for (const [id, label] of vps) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = label;
      vpSel.appendChild(opt);
    }

    for (const [key, label] of [['spine', '脊柱'], ['magnet', '磁吸'], ['combat', '碰撞']] as Array<[keyof OverlayFlags, string]>) {
      const b = this.mkBtn(label, 'sm', () => this.session.toggleOverlay(key));
      this.overlayBtns.set(key, b);
      rightGroup.appendChild(b);
    }
    const shotBtn = this.mkBtn('📷', 'sm', () => this.session.takeScreenshot());
    shotBtn.title = '导出当前实验帧 PNG';
    const zenBtn = this.mkBtn('全屏 (F)', 'sm', () => this.toggleZen());
    const closeBtn = this.mkBtn('关闭 ×', 'sm danger', () => this.onClose());
    rightGroup.append(vpSel, shotBtn, zenBtn, closeBtn);

    topbar.append(leftGroup, playGroup, rightGroup);

    // Workspace (Stage + Chain Strip + Timeline)
    const workspace = document.createElement('main');
    workspace.className = 'tl-workspace';
    const stage = document.createElement('div');
    stage.className = 'tl-stage';
    const canvas = document.createElement('canvas');
    this.hudPill = document.createElement('div');
    this.hudPill.className = 'tl-hud-pill';
    stage.append(canvas, this.hudPill);

    // Right Inspector
    const inspector = document.createElement('aside');
    inspector.className = 'tl-inspector';
    const tabsEl = document.createElement('div');
    tabsEl.className = 'tl-tabs';
    const panelBody = document.createElement('div');
    panelBody.className = 'tl-panel-body';
    inspector.append(tabsEl, panelBody);

    this.root.append(topbar, workspace, inspector);
    document.body.appendChild(this.root);

    // Boot isolated session after mount so stage has real clientWidth/Height
    this.session = new LabSession(canvas, stage);
    vpSel.value = this.session.prefs.viewport;
    vpSel.addEventListener('change', () => this.session.setViewportPreset(vpSel.value as ViewportPresetId));

    this.panels = new InspectorPanels(this.session, panelBody);
    this.chainStrip = new ChainStrip(this.session, () => {
      this.session.appendSegment(this.panels.pickColor, this.panels.pickTier, false);
    });
    this.timeline = new TimelineBar(this.session);
    workspace.append(stage, this.chainStrip.el, this.timeline.el);

    for (const tab of TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tl-tab';
      b.textContent = tab.label;
      b.addEventListener('click', () => this.selectTab(tab.id));
      this.tabBtns.set(tab.id, b);
      tabsEl.appendChild(b);
    }

    this.input = new LabInput(canvas, this.session, {
      onClose: this.onClose,
      onToggleZen: () => this.toggleZen(),
      onSelectTab: (tab) => this.selectTab(tab),
    });

    this.session.setRefreshListener(() => this.refreshChrome());
    this.selectTab(this.session.prefs.tab);
    this.session.resizeViewport();
    this.refreshChrome();
  }

  private selectTab(tab: LabTabId): void {
    this.session.prefs.tab = tab;
    this.session.persistPrefs();
    for (const [id, btn] of this.tabBtns) {
      btn.classList.toggle('active', id === tab);
    }
    this.panels.renderTab(tab);
    this.refreshChrome();
  }

  private toggleZen(): void {
    this.root.classList.toggle('zen');
    this.session.resizeViewport();
  }

  private refreshChrome(): void {
    const t = this.session.getTelemetry();
    this.hudPill.innerHTML =
      `<b>${t.fps} FPS</b> · T${t.tick} · 节段 <span class="ok">${t.segments}</span> · 敌军 ${t.enemies} · 弹幕 ${t.projectiles}` +
      (t.liveDps > 0 ? ` · 5s DPS <span class="warn">${t.liveDps}</span>` : '') +
      (t.hitstopMs > 0 ? ` · <span style="color:#fb7185">顿帧 ${t.hitstopMs}ms</span>` : '');

    this.playBtn.textContent = this.session.clock.paused ? '▶ 播放' : '⏸ 暂停';
    this.playBtn.classList.toggle('active', this.session.clock.paused);
    for (const [sp, btn] of this.speedBtns) {
      btn.classList.toggle('active', !this.session.clock.paused && this.session.clock.speed === sp);
    }
    for (const [key, btn] of this.overlayBtns) {
      btn.classList.toggle('active', this.session.prefs.overlays[key]);
    }
    this.chainStrip.refresh();
    this.timeline.refresh();
    this.panels.refreshLive(this.session.prefs.tab);
  }

  private mkBtn(label: string, extra: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `tl-btn ${extra}`.trim();
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  dispose(): void {
    this.input.dispose();
    this.session.dispose();
    this.root.remove();
  }
}
