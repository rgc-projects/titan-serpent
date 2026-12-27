import type { CoreColor, CoreTier, DifficultyTierId, SandboxRules } from '../../../core/types';
import { SFX_KEYS } from '../../../render/SoundEngine';
import type { LabSession } from '../LabSession';
import { REAL_COMBAT_RULES } from '../scenarios/presets';

const SFX_LABEL: Record<string, string> = {
  explosion_heavy: '重型爆破',
  explosion_med: '中型爆炸',
  explosion_boss: 'Boss 终结爆',
  impact_metal: '金属撞击',
  laser_heavy: '重型激光',
  laser_small: '机炮连射',
  laser_retro: '导弹齐射',
  shield_pulse: '护盾脉冲',
  thruster_fire: '喷火推进',
  head_breath: '蛇头喷火',
  core_pickup: '核心抓取',
  core_hover_lock: '槽位吸附',
  core_snap: '节点接入',
  core_merge: '三连升星',
  core_mix: '混色炼金',
  ui_click: '按钮点击',
  ui_upgrade: '升级强化',
  alert_warn: 'Boss 警报',
  orbital_detect_alarm: '高轨侦测高音',
  boss_horn_helicarrier: '航母号角',
  boss_horn_kaiju: '机甲轰鸣',
  elite_alert: '精英预警',
  boost_ignite: '磁轨加速',
  loot_coin: '金币拾取',
};

export interface PanelHelpers {
  card: (title: string, rightHtml?: string) => HTMLElement;
  btn: (label: string, extraClass: string, onClick: () => void) => HTMLButtonElement;
  rerender: () => void;
}

export function buildBattlefieldPanel(
  session: LabSession,
  container: HTMLElement,
  pickDistrict: { value: number },
  ui: PanelHelpers,
): void {
  const realMode = session.isRealCombatMode();
  const simCard = ui.card('⚔ 实战模拟控制台', `<span class="tl-muted">${realMode ? '真实战损' : '沙盒调试'}</span>`);
  const simGrid = document.createElement('div');
  simGrid.className = 'tl-grid-2';
  const startRealStage = (district: number, segCount: number, upgradeLv: number, t2: number, t3: number, difficulty: DifficultyTierId) => {
    const pattern: CoreColor[] = ['shield', 'orange', 'red', 'purple', 'yellow', 'green', 'blue', 'orange', 'purple', 'yellow'];
    const t3n = Math.round(segCount * t3);
    const t2n = Math.round(segCount * t2);
    const chain = Array.from({ length: segCount }, (_, i) => ({
      color: pattern[i % pattern.length],
      tier: (i < t3n ? 3 : i < t3n + t2n ? 2 : 1) as CoreTier,
    }));
    session.prefs.overlays.hud = true;
    session.loadScenario({
      ...session.scenario,
      id: `sim.d${district}`,
      name: `实战模拟 D${district}`,
      district,
      difficulty,
      upgradeLv,
      arena: 'city',
      spawnBoss: false,
      spawnDummy: false,
      triggerOrbital: undefined,
      chain,
      rules: { ...REAL_COMBAT_RULES },
    });
    ui.rerender();
  };
  simGrid.append(
    ui.btn(realMode ? '✅ 真实实战: 已开启' : '⚔ 开启真实实战模式', realMode ? 'green' : 'gold', () => {
      session.toggleRealCombatMode();
      ui.rerender();
    }),
    ui.btn(session.engine.controlMode === 'manual' ? '🕹 当前: 手动操控' : '🤖 当前: 自动巡航', 'sm', () => {
      session.toggleControlMode();
      ui.rerender();
    }),
    ui.btn('D1 开荒实战 · 5节', 'sm', () => startRealStage(1, 5, 0, 0, 0, 'easy')),
    ui.btn('D6 天基实战 · 24节', 'sm', () => startRealStage(6, 24, 4, 0.6, 0.15, 'normal')),
    ui.btn('D10 高压实战 · 42节', 'sm', () => startRealStage(10, 42, 6, 0.55, 0.35, 'hard')),
    ui.btn('D15 无尽实战 · 85节', 'sm', () => startRealStage(15, 85, 8, 0.45, 0.45, 'normal')),
    ui.btn('💚 满血复活 / 继续', 'sm green', () => session.reviveInPlace()),
    ui.btn('⚡ 磁轨加速 (E)', 'sm', () => session.engine.activateBoost()),
  );
  simCard.appendChild(simGrid);

  const orbitalCard = ui.card('☄ 天基武器与 V2.3 新设施');
  const orbGrid = document.createElement('div');
  orbGrid.className = 'tl-grid-2';
  orbGrid.append(
    ui.btn('⚡ 天基单发打击 (O)', 'danger', () => session.triggerOrbital('single')),
    ui.btn('☄ 饱和齐射 ×3 (Shift+O)', 'danger', () => session.triggerOrbital('barrage', 3)),
    ui.btn('💥 引爆最近危化设施', 'gold', () => session.detonateSilo()),
    ui.btn('📦 生成星核金库', 'sm', () => session.spawnPoi('core_vault')),
    ui.btn('💎 生成棱镜尖塔', 'sm', () => session.spawnPoi('prism_spire')),
    ui.btn('🧲 一键装配空投 (Q)', 'sm green', () => {
      if (!session.engine.startQuickDockAll() && session.engine.airdrops[0]) {
        session.engine.tapAirdrop(session.engine.airdrops[0].id);
      }
      session.renderFrame();
    }),
  );
  orbitalCard.appendChild(orbGrid);

  const rulesCard = ui.card('沙盒规则开关（零存档污染）');
  const rulesList: Array<[keyof Required<SandboxRules>, string]> = [
    ['playerInvincible', '玩家无敌 (God Mode)'],
    ['playerWeapons', '我方蛇身武器与喷火'],
    ['enemyWeapons', '敌军与 Boss 开火'],
    ['autoSpawn', '自动刷新常规军团'],
    ['autoSupply', '自动定时空投补给'],
    ['autoBoss', '拆毁 100% 自动出 Boss'],
    ['autoAdvance', '击败 Boss 自动切下街区'],
  ];
  for (const [key, label] of rulesList) {
    const row = document.createElement('label');
    row.className = 'tl-toggle';
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = session.scenario.rules[key];
    chk.addEventListener('change', () => session.setRule(key, chk.checked));
    row.innerHTML = `<span>${label}</span>`;
    row.appendChild(chk);
    rulesCard.appendChild(row);
  }

  const arenaCard = ui.card('战场与敌军召唤');
  const distRow = document.createElement('div');
  distRow.className = 'tl-row';
  distRow.style.marginBottom = '7px';
  const dLabel = document.createElement('span');
  dLabel.className = 'tl-mono';
  dLabel.textContent = `街区: ${pickDistrict.value}`;
  const dRange = document.createElement('input');
  dRange.type = 'range';
  dRange.min = '1';
  dRange.max = '100';
  dRange.value = String(pickDistrict.value);
  dRange.style.flex = '1';
  dRange.addEventListener('input', () => {
    pickDistrict.value = Number(dRange.value);
    dLabel.textContent = `街区: ${pickDistrict.value}`;
  });
  distRow.append(dLabel, dRange);

  const g = document.createElement('div');
  g.className = 'tl-grid-2';
  g.append(
    ui.btn('⚓ 切海港地图', 'sm', () => session.loadScenario({ ...session.scenario, theme: 'industrial' })),
    ui.btn('💠 切赛博地图', 'sm', () => session.loadScenario({ ...session.scenario, theme: 'cyber' })),
    ui.btn('🧬 切异星地图', 'sm', () => session.loadScenario({ ...session.scenario, theme: 'alien' })),
    ui.btn('🎯 放无敌木桩', 'green', () => session.spawnDummy()),
    ui.btn('🚂 铁幕无畏战车', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'dreadnought')),
    ui.btn('🛸 天穹空天母舰', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'helicarrier')),
    ui.btn('🤖 岳峥·天罚机甲', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'kaiju_mech')),
    ui.btn('💎 星网棱镜堡垒', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'cyber_carrier')),
    ui.btn('⚔ 量子仲裁者', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'cyber_arbiter')),
    ui.btn('🧬 泽拉虫群母体', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'alien_leviathan')),
    ui.btn('🦂 晶核巨蝎皇', 'danger', () => session.spawnBoss(pickDistrict.value, 3, 'alien_matriarch')),
    ui.btn('🛸 双母舰编队 ×2', 'danger', () => session.spawnBossFormation(Math.max(13, pickDistrict.value), ['helicarrier', 'helicarrier'], 1)),
    ui.btn('⚔ 母舰+机甲 ×2', 'danger', () => session.spawnBossFormation(Math.max(9, pickDistrict.value), ['helicarrier', 'kaiju_mech'], 1)),
    ui.btn('☠ 三旗舰总攻 ×3', 'danger', () => session.spawnBossFormation(Math.max(18, pickDistrict.value), ['helicarrier', 'kaiju_mech', 'dreadnought'], 1)),
    ui.btn('★ 重型精英', 'gold', () => session.spawnEnemyUnit('heavy_mech', 1)),
    ui.btn('★ 光棱精英', 'gold', () => session.spawnEnemyUnit('prism_tank', 1)),
    ui.btn('✈ 战机 V 字编队 ×8', 'sm', () => session.spawnEnemyUnit('fighter_jet', 8)),
    ui.btn('🚢 护卫+攻击舰', 'sm', () => { session.spawnEnemyUnit('sky_frigate', 2); session.spawnEnemyUnit('assault_corvette', 2); }),
    ui.btn('🤖 轻/中型机甲群', 'sm', () => { session.spawnEnemyUnit('scout_mech', 3); session.spawnEnemyUnit('medium_mech', 2); }),
    ui.btn('🚚 爆破单位 ×2', 'sm', () => session.spawnEnemyUnit('boom_truck', 2)),
    ui.btn('🚙 侦察单位 ×4', 'sm', () => session.spawnEnemyUnit('humvee', 4)),
    ui.btn('🚁 炮艇 + 坦克', 'sm', () => { session.spawnEnemyUnit('chopper', 1); session.spawnEnemyUnit('tank', 2); }),
    ui.btn('空白训练场', 'sm', () => session.clearBattlefield(false)),
    ui.btn('重建战区建筑', 'sm', () => session.clearBattlefield(true)),
  );
  arenaCard.append(distRow, g);

  const bossCard = ui.card('Boss 多部位实时拆解');
  const bossBox = document.createElement('div');
  bossBox.dataset.live = 'boss-parts';
  bossCard.appendChild(bossBox);

  container.append(simCard, orbitalCard, rulesCard, arenaCard, bossCard);
}

export function renderBossPartsList(session: LabSession, box: Element, ui: PanelHelpers): void {
  const bosses = session.engine.combat.enemies.filter((e) => e.kind === 'boss' && e.bossParts);
  box.innerHTML = '';
  if (bosses.length === 0) {
    box.innerHTML = '<div class="tl-muted">场上暂无 Boss — 按 B 或点击上方「召唤 Boss」</div>';
    return;
  }
  for (let bi = 0; bi < bosses.length; bi += 1) {
    const boss = bosses[bi];
    const head = document.createElement('div');
    head.className = 'tl-mono';
    head.style.margin = bi > 0 ? '10px 0 6px' : '0 0 6px';
    head.textContent = `${bosses.length > 1 ? `[#${bi + 1}] ` : ''}${boss.bossName ?? 'BOSS'} · P${boss.bossPhase ?? 1} · HP ${Math.ceil(boss.hp)}/${boss.maxHp}`;
    box.appendChild(head);

    if (bi === 0) {
      const skillRow = document.createElement('div');
      skillRow.className = 'tl-grid-2';
      skillRow.style.marginBottom = '8px';
      skillRow.append(
        ui.btn('🔥 全舰放招', 'sm gold', () => {
          if (!session.scenario.rules.enemyWeapons) session.setRule('enemyWeapons', true);
          for (const b of bosses) { b.fireCooldown = 0; b.specialCooldown = 0; }
          if (session.clock.paused) session.togglePause();
        }),
        ui.btn(boss.bossPhase === 2 ? '✅ 已狂暴 P2' : '💢 切狂暴 P2', boss.bossPhase === 2 ? 'sm green' : 'sm danger', () => {
          const nextP2 = boss.bossPhase !== 2;
          for (const b of bosses) { b.bossPhase = nextP2 ? 2 : 1; if (nextP2) b.specialCooldown = 0; }
          session.engine.combat.bossEnraged = nextP2;
          session.renderFrame();
          renderBossPartsList(session, box, ui);
        }),
      );
      box.appendChild(skillRow);
    }

    for (const part of boss.bossParts!) {
      const row = document.createElement('div');
      row.className = 'tl-part-row';
      const pct = Math.max(0, Math.min(100, Math.round((part.hp / Math.max(1, part.maxHp)) * 100)));
      row.innerHTML = `<span>${part.label}</span><div class="tl-part-bar"><i style="width:${pct}%"></i></div>`;
      const hitBtn = ui.btn(part.destroyed ? '已毁' : '击破', `sm${part.destroyed ? '' : ' danger'}`, () => {
        if (part.destroyed) return;
        session.engine.combat.damageEnemy(boss.id, part.hp + 10, 1, boss.x + part.offsetX, boss.y + part.offsetY);
        session.renderFrame();
        renderBossPartsList(session, box, ui);
      });
      hitBtn.disabled = part.destroyed;
      row.appendChild(hitBtn);
      box.appendChild(row);
    }
  }
}

export function buildAudioPanel(session: LabSession, container: HTMLElement, ui: PanelHelpers): void {
  const ctrlCard = ui.card('🔊 轻量 Soundboard');
  const top = document.createElement('div');
  top.className = 'tl-row';
  top.style.marginBottom = '8px';
  top.append(
    ui.btn(session.prefs.muted ? '🔇 实验室已静音（点此开声）' : '🔊 实验室声音已开启', session.prefs.muted ? 'sm danger' : 'sm green', () => {
      session.setMuted(!session.prefs.muted);
      if (!session.prefs.muted) session.sound.unlock();
      ui.rerender();
    }),
  );

  const comboRow = document.createElement('div');
  comboRow.className = 'tl-grid-2';
  comboRow.style.marginBottom = '8px';
  comboRow.append(
    ui.btn('📡 高轨侦测高音', 'sm danger', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewOrbitalDetectAlarm();
    }),
    ui.btn('🚨 天基警戒音效', 'sm danger', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewOrbitalTripleAlert();
    }),
    ui.btn('💥 断节撕裂', 'sm gold', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewSegmentSever();
    }),
    ui.btn('🧲 磁吸重连', 'sm green', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewSegmentReconnect();
    }),
  );

  const grid = document.createElement('div');
  grid.className = 'tl-grid-2';
  for (const key of SFX_KEYS) {
    grid.appendChild(ui.btn(SFX_LABEL[key] ?? key, 'sm', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewSfx(key);
    }));
  }
  ctrlCard.append(top, comboRow, grid);

  const logCard = ui.card('最近事件音频触发日志');
  const logBox = document.createElement('div');
  logBox.dataset.live = 'audio-log';
  logCard.appendChild(logBox);

  container.append(ctrlCard, logCard);
}
