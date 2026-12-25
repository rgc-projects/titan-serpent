import type { SandboxRules } from '../../../core/types';
import { SFX_KEYS } from '../../../render/SoundEngine';
import type { LabSession } from '../LabSession';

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

  container.append(rulesCard, arenaCard, bossCard);
}

export function renderBossPartsList(session: LabSession, box: Element, ui: PanelHelpers): void {
  const boss = session.engine.combat.enemies.find((e) => e.kind === 'boss');
  box.innerHTML = '';
  if (!boss || !boss.bossParts) {
    box.innerHTML = '<div class="tl-muted">场上暂无 Boss — 按 B 或点击上方「召唤 Boss」</div>';
    return;
  }
  const head = document.createElement('div');
  head.className = 'tl-mono';
  head.style.marginBottom = '6px';
  head.textContent = `${boss.bossName ?? 'BOSS'} · Phase ${boss.bossPhase ?? 1} · HP ${Math.ceil(boss.hp)}/${boss.maxHp}`;
  box.appendChild(head);

  const skillRow = document.createElement('div');
  skillRow.className = 'tl-grid-2';
  skillRow.style.marginBottom = '8px';
  skillRow.append(
    ui.btn('🔥 立即放招', 'sm gold', () => {
      if (!session.scenario.rules.enemyWeapons) session.setRule('enemyWeapons', true);
      boss.fireCooldown = 0;
      boss.specialCooldown = 0;
      if (session.clock.paused) session.togglePause();
    }),
    ui.btn(boss.bossPhase === 2 ? '✅ 已狂暴 P2' : '💢 切狂暴 P2', boss.bossPhase === 2 ? 'sm green' : 'sm danger', () => {
      const nextP2 = boss.bossPhase !== 2;
      boss.bossPhase = nextP2 ? 2 : 1;
      session.engine.combat.bossEnraged = nextP2;
      if (nextP2) boss.specialCooldown = 0;
      session.renderFrame();
      renderBossPartsList(session, box, ui);
    }),
  );
  box.appendChild(skillRow);

  for (const part of boss.bossParts) {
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

  const grid = document.createElement('div');
  grid.className = 'tl-grid-2';
  for (const key of SFX_KEYS) {
    grid.appendChild(ui.btn(SFX_LABEL[key] ?? key, 'sm', () => {
      if (session.prefs.muted) session.setMuted(false);
      session.sound.previewSfx(key);
    }));
  }
  ctrlCard.append(top, grid);

  const logCard = ui.card('最近事件音频触发日志');
  const logBox = document.createElement('div');
  logBox.dataset.live = 'audio-log';
  logCard.appendChild(logBox);

  container.append(ctrlCard, logCard);
}
