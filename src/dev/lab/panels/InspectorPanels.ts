import { DIFFICULTY_ORDER, DIFFICULTY_TIERS } from '../../../core/data/difficulty';
import { SERPENTS, type SerpentId } from '../../../core/data/serpents';
import { getThemeProfile, THEME_PROFILES } from '../../../core/data/themes';
import { getWeaponSpec } from '../../../core/data/weapons';
import { MAX_SEGMENTS, type SegmentSeed } from '../../../core/systems/SerpentSystem';
import type { CoreColor, CoreTier, DifficultyTierId, ThemeId } from '../../../core/types';
import { CORE_PALETTE } from '../../../render/SerpentRenderer';
import type { LabSession } from '../LabSession';
import { validateScenarioJson } from '../scenarios/presets';
import type { LabTabId } from '../scenarios/types';
import { buildAudioPanel, buildBattlefieldPanel, renderBossPartsList, type PanelHelpers } from './BattleAudioPanels';

const ALL_COLORS: ReadonlyArray<{ color: CoreColor; label: string }> = [
  { color: 'red', label: '红·导弹' },
  { color: 'yellow', label: '黄·机炮' },
  { color: 'blue', label: '蓝·电弧' },
  { color: 'shield', label: '独立盾核' },
  { color: 'orange', label: '橙·烈焰' },
  { color: 'green', label: '绿·修复' },
  { color: 'purple', label: '紫·激光' },
];

export class InspectorPanels {
  pickColor: CoreColor = 'red';
  pickTier: CoreTier = 1;
  private readonly pickDistrict = { value: 1 };

  private lastLiveSig = '';
  private statusMsg = '';

  constructor(private readonly session: LabSession, private readonly container: HTMLElement) {}

  renderTab(tab: LabTabId): void {
    this.lastLiveSig = '';
    this.container.innerHTML = '';
    if (tab === 'serpent') this.buildSerpentTab();
    else if (tab === 'forge') this.buildForgeTab();
    else if (tab === 'battlefield') this.buildBattlefieldTab();
    else this.buildAudioTab();
  }

  refreshLive(tab: LabTabId): void {
    if (tab === 'serpent') {
      const sel = this.session.engine.serpent.segments.find((s) => s.id === this.session.selectedSegmentId);
      const box = this.container.querySelector('[data-live="seg-detail"]');
      if (!box) return;
      const sig = sel ? `${sel.id}:${Math.round(sel.hp)}:${Math.round(sel.shieldHp)}:${sel.fireCooldown.toFixed(1)}` : 'none';
      if (sig === this.lastLiveSig) return;
      this.lastLiveSig = sig;
      if (!sel) {
        box.innerHTML = '<div class="tl-muted">点击底部蛇节或画布蛇身查看详情</div>';
      } else {
        const spec = getWeaponSpec(sel.color, sel.tier);
        const idx = this.session.engine.serpent.segments.indexOf(sel) + 1;
        box.innerHTML = `
          <div class="tl-mono">#${idx} · ${spec.colorLabel}·${spec.name} ★${sel.tier}</div>
          <div class="tl-mono">HP ${Math.ceil(sel.hp)}/${sel.maxHp} · 穹顶 ${Math.ceil(sel.dome?.hp ?? 0)} · 过载 ${(sel.orbitalOverloadTimer ?? 0).toFixed(1)}s</div>
          <div class="tl-mono">伤害 ${spec.damage} · 冷却 ${spec.cooldown}s · 射程 ${spec.range}px</div>
        `;
      }
    } else if (tab === 'forge') {
      const box = this.container.querySelector('[data-live="drag-diag"]');
      if (!box) return;
      const e = this.session.engine;
      const d = e.drag;
      const p = e.serpent.getPartingState();
      const radii = e.getDragRadii(d?.source ?? 'airdrop');
      const sig = `${d?.active}:${d?.snapIndex}:${Math.round(p.openPx)}:${e.hitstopTimer.toFixed(2)}:${e.combat.rituals.length}`;
      if (sig === this.lastLiveSig) return;
      this.lastLiveSig = sig;
      box.innerHTML = `
        <div class="tl-mono">磁吸半径: ${radii.snapRadius}px · 推荐半径: ${radii.guideRadius}px</div>
        <div class="tl-mono">脊柱让位: ${p.openPx.toFixed(1)} / ${p.targetPx.toFixed(0)}px (${Math.round(p.progress * 100)}%)</div>
        <div class="tl-mono">当前仪式: ${e.combat.rituals.length} · Hitstop: ${Math.round(e.hitstopTimer * 1000)}ms</div>
        <div class="tl-mono">状态: ${d?.active ? (d.preview ? `锁定 #${d.snapIndex} (${d.preview.kind})` : '未锁定槽位') : '空闲（拖动空投或蛇节触发）'}</div>
      `;
    } else if (tab === 'battlefield') {
      const boss = this.session.engine.combat.enemies.find((e) => e.kind === 'boss');
      const box = this.container.querySelector('[data-live="boss-parts"]');
      if (!box) return;
      const sig = boss
        ? `${boss.id}:${Math.round(boss.hp)}:${boss.bossPhase}:${boss.bossParts?.map((p) => `${p.destroyed}:${Math.round(p.hp)}`).join(',')}`
        : 'none';
      if (sig === this.lastLiveSig) return;
      this.lastLiveSig = sig;
      renderBossPartsList(this.session, box, this.helpers('battlefield'));
    } else if (tab === 'audio') {
      const box = this.container.querySelector('[data-live="audio-log"]');
      if (!box) return;
      const sig = this.session.audioLog.map((a) => `${a.tick}:${a.label}`).join('|');
      if (sig === this.lastLiveSig) return;
      this.lastLiveSig = sig;
      box.innerHTML = this.session.audioLog.length
        ? this.session.audioLog.slice(0, 10).map((a) => `<div class="tl-mono">T${a.tick} · ${a.label}</div>`).join('')
        : '<div class="tl-muted">等待事件触发…</div>';
    }
  }

  private buildSerpentTab(): void {
    const s = this.session;

    // 1. Scenario Preset & Seed
    const scCard = this.card('场景预设与种子', `<span class="tl-muted">Seed ${s.scenario.seed}</span>`);
    const sel = document.createElement('select');
    sel.className = 'tl-select';
    for (const item of s.getAllScenarios()) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.name;
      if (item.id === s.scenario.id) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      const found = s.getAllScenarios().find((x) => x.id === sel.value);
      if (found) { s.loadScenario(found); this.renderTab('serpent'); }
    });
    const desc = document.createElement('div');
    desc.className = 'tl-muted';
    desc.style.margin = '5px 0 7px';
    desc.textContent = s.scenario.description;

    const seedRow = document.createElement('div');
    seedRow.className = 'tl-row';
    const seedIn = document.createElement('input');
    seedIn.type = 'number';
    seedIn.className = 'tl-input';
    seedIn.style.width = '88px';
    seedIn.value = String(s.scenario.seed);
    const sameBtn = this.btn('同种重开 (R)', 'sm', () => {
      s.loadScenario(s.scenario, Number(seedIn.value) || 107);
      this.renderTab('serpent');
    });
    const randBtn = this.btn('随机种', 'sm', () => {
      const next = Math.floor(Math.random() * 9000 + 100);
      seedIn.value = String(next);
      s.loadScenario(s.scenario, next);
      this.renderTab('serpent');
    });
    seedRow.append(seedIn, sameBtn, randBtn);
    scCard.append(sel, desc, seedRow);

    // 2. Theme, Serpent & Difficulty Switcher
    const themeCard = this.card('战场、巨蟒与难度热切');
    const themeRow = document.createElement('div');
    themeRow.className = 'tl-grid-3';
    for (const tid of Object.keys(THEME_PROFILES) as ThemeId[]) {
      const p = getThemeProfile(tid);
      themeRow.appendChild(this.btn(p.name.slice(0, 4), `sm${s.engine.themeId === tid ? ' active' : ''}`, () => {
        s.setTheme(tid);
        this.renderTab('serpent');
      }));
    }
    const serpRow = document.createElement('div');
    serpRow.className = 'tl-grid-3';
    serpRow.style.marginTop = '6px';
    for (const sid of ['industrial', 'cyber', 'alien'] as SerpentId[]) {
      serpRow.appendChild(this.btn(SERPENTS[sid].name.slice(0, 4), `sm${s.engine.activeSerpent === sid ? ' gold' : ''}`, () => {
        s.setSerpent(sid);
        this.renderTab('serpent');
      }));
    }
    const diffRow = document.createElement('div');
    diffRow.className = 'tl-row';
    diffRow.style.marginTop = '6px';
    for (const dt of DIFFICULTY_ORDER as DifficultyTierId[]) {
      diffRow.appendChild(this.btn(DIFFICULTY_TIERS[dt].shortName, `sm${s.engine.difficultyTier === dt ? ' danger' : ''}`, () => {
        s.setDifficulty(dt);
        this.renderTab('serpent');
      }));
    }
    themeCard.append(themeRow, serpRow, diffRow);

    // 3. Chain Composer Palette
    const compCard = this.card('蛇身编排器', `<span class="tl-muted">${s.engine.serpent.segments.length}/${MAX_SEGMENTS}</span>`);
    const colorGrid = document.createElement('div');
    colorGrid.className = 'tl-grid-3';
    for (const c of ALL_COLORS) {
      const pal = CORE_PALETTE[c.color];
      const b = this.btn(c.label, `sm${this.pickColor === c.color ? ' active' : ''}`, () => {
        this.pickColor = c.color;
        this.renderTab('serpent');
      });
      b.style.borderLeft = `3px solid ${pal.main}`;
      colorGrid.appendChild(b);
    }

    const tierRow = document.createElement('div');
    tierRow.className = 'tl-row';
    tierRow.style.marginTop = '6px';
    for (const t of [1, 2, 3] as CoreTier[]) {
      tierRow.appendChild(this.btn(`★${t}`, `sm${this.pickTier === t ? ' gold' : ''}`, () => {
        this.pickTier = t;
        this.renderTab('serpent');
      }));
    }
    tierRow.appendChild(this.btn('构筑追加', 'sm green', () => s.appendSegment(this.pickColor, this.pickTier, false)));
    tierRow.appendChild(this.btn('真实接入', 'sm', () => s.appendSegment(this.pickColor, this.pickTier, true)));

    const lenRow = document.createElement('div');
    lenRow.className = 'tl-row';
    lenRow.style.marginTop = '6px';
    for (const count of [5, 12, 30, 60]) {
      lenRow.appendChild(this.btn(`${count}节`, 'sm', () => {
        const colors: CoreColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'shield'];
        const seeds: SegmentSeed[] = Array.from({ length: count }, (_, i) => ({
          color: colors[i % colors.length],
          tier: this.pickTier,
        }));
        s.applyChainSeeds(seeds);
        this.renderTab('serpent');
      }));
    }
    lenRow.appendChild(this.btn('撤销', 'sm', () => s.undoChain()));
    compCard.append(colorGrid, tierRow, lenRow);

    // 4. Selected Segment Detail
    const detailCard = this.card('选中节段检视');
    const live = document.createElement('div');
    live.dataset.live = 'seg-detail';
    detailCard.appendChild(live);

    // 5. Save / Copy / Import Scenario JSON
    const ioCard = this.card('场景快照与回归 JSON');
    const ioRow = document.createElement('div');
    ioRow.className = 'tl-row';
    ioRow.append(
      this.btn('保存为预设', 'sm green', () => {
        const name = window.prompt('输入自定义预设名称：', `自定义-${s.engine.serpent.segments.length}节`);
        if (name && name.trim()) {
          s.captureCurrentScenario(name.trim());
          this.statusMsg = `已保存预设「${name.trim()}」`;
          this.renderTab('serpent');
        }
      }),
      this.btn('复制 JSON', 'sm', () => {
        const json = JSON.stringify(s.captureCurrentScenario(), null, 2);
        void navigator.clipboard?.writeText(json);
        this.statusMsg = '已复制场景 JSON 到剪贴板';
        this.renderTab('serpent');
      }),
      this.btn('导入 JSON', 'sm', () => {
        const raw = window.prompt('粘贴 LabScenario JSON：');
        if (!raw) return;
        const parsed = validateScenarioJson(raw);
        if (parsed.ok) {
          s.loadScenario(parsed.scenario);
          this.statusMsg = `已载入场景：${parsed.scenario.name}`;
        } else {
          this.statusMsg = `导入失败：${parsed.error}`;
        }
        this.renderTab('serpent');
      }),
    );
    ioCard.appendChild(ioRow);
    if (this.statusMsg) {
      const note = document.createElement('div');
      note.className = 'tl-muted';
      note.style.marginTop = '5px';
      note.style.color = '#34d399';
      note.textContent = this.statusMsg;
      ioCard.appendChild(note);
    }

    this.container.append(scCard, themeCard, compCard, detailCard, ioCard);
    this.refreshLive('serpent');
  }

  private buildForgeTab(): void {
    const s = this.session;

    const dirCard = this.card('⚡ 熔铸仪式导演台');
    const g1 = document.createElement('div');
    g1.className = 'tl-grid-2';
    g1.append(
      this.btn('⚡ 黄金三段连锁', 'gold', () => s.triggerGoldenTripleChain()),
      this.btn('🔥 头部冲锋喷火', 'gold', () => {
        s.engine.activateBoost();
        s.engine.serpent.headBreathActive = 1.25;
      }),
      this.btn('红1×3 → ★2', 'sm', () => {
        s.applyChainSeeds([{ color: 'red', tier: 1 }, { color: 'red', tier: 1 }, { color: 'shield', tier: 1 }]);
        s.insertAtGapLive(1, 'red', 1);
      }),
      this.btn('红2×3 → ★3', 'sm', () => {
        s.applyChainSeeds([{ color: 'red', tier: 2 }, { color: 'red', tier: 2 }, { color: 'shield', tier: 2 }]);
        s.insertAtGapLive(1, 'red', 2);
      }),
      this.btn('红+黄 → 橙烈焰', 'sm', () => {
        s.applyChainSeeds([{ color: 'red', tier: 1 }, { color: 'green', tier: 1 }]);
        s.insertAtGapLive(1, 'yellow', 1);
      }),
      this.btn('黄+蓝 → 绿修复', 'sm', () => {
        s.applyChainSeeds([{ color: 'yellow', tier: 1 }, { color: 'orange', tier: 1 }]);
        s.insertAtGapLive(1, 'blue', 1);
      }),
      this.btn('蓝+红 → 紫激光', 'sm', () => {
        s.applyChainSeeds([{ color: 'blue', tier: 1 }, { color: 'orange', tier: 1 }]);
        s.insertAtGapLive(1, 'red', 1);
      }),
      this.btn('全场 60 满编测试', 'sm', () => {
        const cap = s.getAllScenarios().find((x) => x.id === 'serpent.cap60_merge');
        if (cap) s.loadScenario(cap);
      }),
    );
    dirCard.appendChild(g1);

    const dropCard = this.card('精准空投投放器');
    const dGrid = document.createElement('div');
    dGrid.className = 'tl-grid-3';
    for (const c of ['red', 'yellow', 'blue', 'shield'] as CoreColor[]) {
      dGrid.appendChild(this.btn(`${c === 'red' ? '红' : c === 'yellow' ? '黄' : c === 'shield' ? '盾' : '蓝'} ★1`, 'sm', () => s.spawnAirdrop(c, 1)));
    }
    for (const c of ['red', 'yellow', 'blue', 'shield'] as CoreColor[]) {
      dGrid.appendChild(this.btn(`${c === 'red' ? '红' : c === 'yellow' ? '黄' : c === 'shield' ? '盾' : '蓝'} ★2`, 'sm gold', () => s.spawnAirdrop(c, 2)));
    }
    dropCard.appendChild(dGrid);

    const diagCard = this.card('磁吸 / 脊柱物理实时诊断');
    const live = document.createElement('div');
    live.dataset.live = 'drag-diag';
    diagCard.appendChild(live);

    this.container.append(dirCard, dropCard, diagCard);
    this.refreshLive('forge');
  }

  private helpers(tab: LabTabId): PanelHelpers {
    return {
      card: (title, rightHtml) => this.card(title, rightHtml),
      btn: (label, extraClass, onClick) => this.btn(label, extraClass, onClick),
      rerender: () => this.renderTab(tab),
    };
  }

  private buildBattlefieldTab(): void {
    buildBattlefieldPanel(this.session, this.container, this.pickDistrict, this.helpers('battlefield'));
    this.refreshLive('battlefield');
  }

  private buildAudioTab(): void {
    buildAudioPanel(this.session, this.container, this.helpers('audio'));
    this.refreshLive('audio');
  }

  private card(title: string, rightHtml = ''): HTMLElement {
    const el = document.createElement('section');
    el.className = 'tl-card';
    el.innerHTML = `<div class="tl-card-title"><span>${title}</span>${rightHtml}</div>`;
    return el;
  }

  private btn(label: string, extraClass: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `tl-btn ${extraClass}`.trim();
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }
}
