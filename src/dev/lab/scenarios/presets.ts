import { MAX_SEGMENTS, type SegmentSeed } from '../../../core/systems/SerpentSystem';
import type { CoreColor, CoreTier, DifficultyTierId, SandboxRules, ThemeId } from '../../../core/types';
import type { LabScenario } from './types';

export const DEFAULT_LAB_RULES: Required<SandboxRules> = {
  autoSpawn: false,
  autoSupply: false,
  autoBoss: false,
  autoAdvance: false,
  playerInvincible: true,
  playerWeapons: true,
  enemyWeapons: true,
};

export const REAL_COMBAT_RULES: Required<SandboxRules> = {
  autoSpawn: true,
  autoSupply: true,
  autoBoss: true,
  autoAdvance: true,
  playerInvincible: false,
  playerWeapons: true,
  enemyWeapons: true,
};

const VALID_COLORS: readonly CoreColor[] = ['red', 'yellow', 'blue', 'orange', 'green', 'purple', 'shield'];
const VALID_THEMES: readonly ThemeId[] = ['industrial', 'cyber', 'alien'];
const VALID_DIFFS: readonly DifficultyTierId[] = ['easy', 'normal', 'hard', 'hell'];

function mkChain(count: number, pattern: SegmentSeed[]): SegmentSeed[] {
  const out: SegmentSeed[] = [];
  for (let i = 0; i < Math.min(count, MAX_SEGMENTS); i += 1) {
    const p = pattern[i % pattern.length];
    out.push({ color: p.color, tier: p.tier });
  }
  return out;
}

export const BUILTIN_SCENARIOS: LabScenario[] = [
  {
    version: 1,
    id: 'combat.real_d6',
    name: '⚔ 真实实战模拟 · D6 天基战区',
    description: '100% 真实对战（关无敌 + 全自动刷怪/补给/Boss/切区 + 天基打击与饱和齐射 + 实时 HUD）',
    seed: 606,
    district: 6,
    theme: 'industrial',
    serpent: 'industrial',
    difficulty: 'normal',
    upgradeLv: 4,
    controlMode: 'auto_cruise',
    chain: mkChain(24, [
      { color: 'shield', tier: 2 }, { color: 'orange', tier: 2 }, { color: 'red', tier: 2 },
      { color: 'purple', tier: 2 }, { color: 'blue', tier: 3 }, { color: 'green', tier: 2 },
      { color: 'yellow', tier: 2 }, { color: 'orange', tier: 2 },
    ]),
    rules: { ...REAL_COMBAT_RULES },
    arena: 'city',
  },
  {
    version: 1,
    id: 'combat.real_hell_d10',
    name: '☠ 真实实战模拟 · D10 地狱高压',
    description: '地狱难度 42 节满配实战，高频天基打击、多光柱饱和齐射与专家破盾减疗全开',
    seed: 1010,
    district: 10,
    theme: 'cyber',
    serpent: 'cyber',
    difficulty: 'hell',
    upgradeLv: 8,
    controlMode: 'auto_cruise',
    chain: mkChain(42, [
      { color: 'shield', tier: 3 }, { color: 'purple', tier: 3 }, { color: 'orange', tier: 2 },
      { color: 'green', tier: 2 }, { color: 'red', tier: 2 }, { color: 'yellow', tier: 3 },
      { color: 'blue', tier: 2 }, { color: 'purple', tier: 2 },
    ]),
    rules: { ...REAL_COMBAT_RULES },
    arena: 'city',
  },
  {
    version: 1,
    id: 'combat.orbital_shield_lab',
    name: '⚡ 天基武器 & 蓝盾穹顶压测场',
    description: '配备 ★1/★2/★3 独立盾核与电磁电弧塔，开局即触发 3 光柱饱和齐射验证三阶格挡',
    seed: 707,
    district: 7,
    theme: 'industrial',
    serpent: 'industrial',
    difficulty: 'normal',
    upgradeLv: 4,
    controlMode: 'auto_cruise',
    chain: [
      { color: 'shield', tier: 3 }, { color: 'blue', tier: 2 }, { color: 'purple', tier: 2 },
      { color: 'green', tier: 2 }, { color: 'shield', tier: 2 }, { color: 'orange', tier: 2 },
      { color: 'shield', tier: 1 }, { color: 'yellow', tier: 2 }, { color: 'green', tier: 2 },
      { color: 'purple', tier: 2 }, { color: 'red', tier: 2 }, { color: 'orange', tier: 2 },
    ],
    rules: { ...DEFAULT_LAB_RULES, playerInvincible: false, autoSpawn: true },
    arena: 'city',
    triggerOrbital: 'barrage',
  },
  {
    version: 1,
    id: 'combat.silo_city_showcase',
    name: '🏢 三图新建筑与高能殉爆靶场',
    description: '全图多样化建筑（油罐/货场/雷达/穹顶/冷却塔/酸池）与高能危化设施环境殉爆检验',
    seed: 909,
    district: 4,
    theme: 'industrial',
    serpent: 'alien',
    difficulty: 'normal',
    upgradeLv: 3,
    controlMode: 'auto_cruise',
    chain: mkChain(14, [
      { color: 'shield', tier: 2 }, { color: 'orange', tier: 2 }, { color: 'red', tier: 2 },
      { color: 'green', tier: 2 }, { color: 'yellow', tier: 2 }, { color: 'purple', tier: 2 },
    ]),
    rules: { ...DEFAULT_LAB_RULES, autoSpawn: true, autoSupply: true },
    arena: 'city',
  },
  {
    version: 1,
    id: 'serpent.starter',
    name: '5节标准开局',
    description: '正式开局阵型 + 双空投，快速测试常规拖拽与首轮三连',
    seed: 107,
    district: 1,
    theme: 'industrial',
    chain: [
      { color: 'shield', tier: 1 }, { color: 'red', tier: 1 }, { color: 'red', tier: 1 }, { color: 'orange', tier: 1 },
      { color: 'green', tier: 1 },
    ],
    rules: { ...DEFAULT_LAB_RULES, autoSupply: true, autoSpawn: true },
    arena: 'city',
    airdrops: [
      { color: 'red', tier: 1, dx: 160, dy: -115 },
      { color: 'yellow', tier: 1, dx: -155, dy: -120 },
    ],
  },
  {
    version: 1,
    id: 'forge.triple-mix-triple',
    name: '⚡ 三段连锁黄金用例',
    description: '红1×3→红2 + 黄2→橙2 ×3→橙3，逐帧检验合体、顿帧与音效同步',
    seed: 107,
    district: 1,
    theme: 'industrial',
    chain: [
      { color: 'red', tier: 1 }, { color: 'red', tier: 1 },
      { color: 'yellow', tier: 2 }, { color: 'orange', tier: 2 }, { color: 'orange', tier: 2 },
    ],
    rules: { ...DEFAULT_LAB_RULES, playerWeapons: false, enemyWeapons: false },
    arena: 'empty',
    airdrops: [{ color: 'red', tier: 1, dx: 150, dy: -60 }],
    pendingInsert: { gap: 2, color: 'red', tier: 1 },
  },
  {
    version: 1,
    id: 'serpent.showcase12',
    name: '12节全定位重装长龙',
    description: '6色高星全编 + 5倍血量 Boss + 直升机编队 + 3空投展示',
    seed: 107,
    district: 1,
    theme: 'industrial',
    chain: [
      { color: 'red', tier: 2 }, { color: 'shield', tier: 3 },
      { color: 'orange', tier: 2 }, { color: 'purple', tier: 2 },
      { color: 'blue', tier: 2 }, { color: 'green', tier: 2 },
      { color: 'yellow', tier: 3 }, { color: 'orange', tier: 2 },
      { color: 'shield', tier: 3 }, { color: 'purple', tier: 2 },
      { color: 'red', tier: 2 }, { color: 'yellow', tier: 3 },
    ],
    rules: { ...DEFAULT_LAB_RULES },
    arena: 'city',
    spawnBoss: true,
    bossHpMult: 5,
    extraEnemies: [
      { kind: 'chopper', dx: -190, dy: 210, hp: 1200 },
      { kind: 'chopper', dx: 310, dy: -45, hp: 1200 },
    ],
    airdrops: [
      { color: 'red', tier: 1, dx: 10, dy: -158 },
      { color: 'yellow', tier: 1, dx: -195, dy: -60 },
      { color: 'shield', tier: 2, dx: 60, dy: 260 },
    ],
  },
  {
    version: 1,
    id: 'serpent.mega30',
    name: '30节巨型长龙压测',
    description: '检验动态轨迹缓冲、转弯关节间距与高火力密度帧率',
    seed: 303,
    district: 3,
    theme: 'cyber',
    chain: mkChain(30, [
      { color: 'red', tier: 2 }, { color: 'orange', tier: 2 }, { color: 'yellow', tier: 2 },
      { color: 'green', tier: 2 }, { color: 'blue', tier: 2 }, { color: 'purple', tier: 2 },
    ]),
    rules: { ...DEFAULT_LAB_RULES, autoSpawn: true },
    arena: 'city',
    airdrops: [{ color: 'red', tier: 2, dx: 170, dy: -90 }],
  },
  {
    version: 1,
    id: 'serpent.cap60_merge',
    name: '60节满编极限（可合成）',
    description: '60/60 满编 + 尾部红1×2，验证智能跳过不可合成位并锁定红1升星槽',
    seed: 606,
    district: 5,
    theme: 'alien',
    chain: [
      ...mkChain(MAX_SEGMENTS - 2, [
        { color: 'orange', tier: 3 }, { color: 'purple', tier: 3 }, { color: 'green', tier: 3 },
      ]),
      { color: 'red', tier: 1 },
      { color: 'red', tier: 1 },
    ],
    rules: { ...DEFAULT_LAB_RULES, playerWeapons: false, enemyWeapons: false },
    arena: 'empty',
    airdrops: [{ color: 'red', tier: 1, dx: 160, dy: 120 }],
  },
  {
    version: 1,
    id: 'combat.boss_gym',
    name: '🏙 Boss 弹幕与部位靶场',
    description: '关闭我方武器 + 玩家无敌，纯净观摩多部位 Boss 攻击、狂暴与红圈空袭',
    seed: 512,
    district: 3,
    theme: 'industrial',
    chain: [
      { color: 'purple', tier: 2 }, { color: 'blue', tier: 2 }, { color: 'green', tier: 2 },
      { color: 'orange', tier: 2 }, { color: 'red', tier: 2 },
    ],
    rules: { ...DEFAULT_LAB_RULES, playerWeapons: false, enemyWeapons: true },
    arena: 'empty',
    spawnBoss: true,
    bossHpMult: 3,
  },
  {
    version: 1,
    id: 'combat.dps_dummy',
    name: '🎯 无敌木桩测伤靶场',
    description: '清空城市干扰 + 放置无敌木桩，实时观测各色武器 DPS 与射程',
    seed: 808,
    district: 1,
    theme: 'cyber',
    chain: [
      { color: 'red', tier: 2 }, { color: 'orange', tier: 2 },
      { color: 'yellow', tier: 2 }, { color: 'purple', tier: 2 },
    ],
    rules: { ...DEFAULT_LAB_RULES, enemyWeapons: false },
    arena: 'empty',
    spawnDummy: true,
  },
];

export function cloneScenario(s: LabScenario): LabScenario {
  return {
    ...s,
    chain: s.chain.map((c) => ({ ...c })),
    rules: { ...s.rules },
    extraEnemies: s.extraEnemies?.map((e) => ({ ...e })),
    airdrops: s.airdrops?.map((a) => ({ ...a })),
    pendingInsert: s.pendingInsert ? { ...s.pendingInsert } : undefined,
  };
}

export function validateScenarioJson(raw: string): { ok: true; scenario: LabScenario } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'JSON 语法无效，请检查格式' };
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: '根节点必须是对象' };
  const obj = parsed as Record<string, unknown>;
  const rawTheme = String(obj.theme ?? '');
  const theme: ThemeId = rawTheme === 'tokusatsu'
    ? 'alien'
    : VALID_THEMES.includes(rawTheme as ThemeId)
      ? (rawTheme as ThemeId)
      : 'industrial';
  const seed = Number.isFinite(Number(obj.seed)) ? Math.max(1, Math.floor(Number(obj.seed))) : 107;
  const district = Number.isFinite(Number(obj.district)) ? Math.max(1, Math.min(100, Math.floor(Number(obj.district)))) : 1;
  if (!Array.isArray(obj.chain)) return { ok: false, error: '缺少合法的 chain 数组' };

  const chain: SegmentSeed[] = [];
  for (const item of obj.chain.slice(0, MAX_SEGMENTS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const color = VALID_COLORS.includes(rec.color as CoreColor) ? (rec.color as CoreColor) : 'red';
    const rawTier = Math.floor(Number(rec.tier));
    const tier: CoreTier = rawTier === 3 ? 3 : rawTier === 2 ? 2 : 1;
    chain.push({ color, tier });
  }

  const rawRules = (obj.rules && typeof obj.rules === 'object' ? obj.rules : {}) as Record<string, unknown>;
  const rules: Required<SandboxRules> = {
    autoSpawn: typeof rawRules.autoSpawn === 'boolean' ? rawRules.autoSpawn : DEFAULT_LAB_RULES.autoSpawn,
    autoSupply: typeof rawRules.autoSupply === 'boolean' ? rawRules.autoSupply : DEFAULT_LAB_RULES.autoSupply,
    autoBoss: typeof rawRules.autoBoss === 'boolean' ? rawRules.autoBoss : DEFAULT_LAB_RULES.autoBoss,
    autoAdvance: typeof rawRules.autoAdvance === 'boolean' ? rawRules.autoAdvance : DEFAULT_LAB_RULES.autoAdvance,
    playerInvincible: typeof rawRules.playerInvincible === 'boolean' ? rawRules.playerInvincible : DEFAULT_LAB_RULES.playerInvincible,
    playerWeapons: typeof rawRules.playerWeapons === 'boolean' ? rawRules.playerWeapons : DEFAULT_LAB_RULES.playerWeapons,
    enemyWeapons: typeof rawRules.enemyWeapons === 'boolean' ? rawRules.enemyWeapons : DEFAULT_LAB_RULES.enemyWeapons,
  };

  const airdrops = Array.isArray(obj.airdrops)
    ? obj.airdrops.slice(0, 3).map((a) => {
        const rec = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
        const color: CoreColor = VALID_COLORS.includes(rec.color as CoreColor) ? (rec.color as CoreColor) : 'red';
        return {
          color,
          tier: (Number(rec.tier) === 2 ? 2 : 1) as 1 | 2,
          dx: Number.isFinite(Number(rec.dx)) ? Number(rec.dx) : 140,
          dy: Number.isFinite(Number(rec.dy)) ? Number(rec.dy) : -100,
        };
      })
    : undefined;

  return {
    ok: true,
    scenario: {
      version: 1,
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `custom.${Date.now()}`,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '导入自定义场景',
      description: typeof obj.description === 'string' ? obj.description : '用户导入的实验场景',
      seed,
      district,
      theme,
      serpent: VALID_THEMES.includes(obj.serpent as ThemeId) ? (obj.serpent as ThemeId) : undefined,
      difficulty: VALID_DIFFS.includes(obj.difficulty as DifficultyTierId) ? (obj.difficulty as DifficultyTierId) : undefined,
      upgradeLv: Number.isFinite(Number(obj.upgradeLv)) ? Math.max(0, Math.min(8, Math.floor(Number(obj.upgradeLv)))) : undefined,
      controlMode: obj.controlMode === 'manual' ? 'manual' : obj.controlMode === 'auto_cruise' ? 'auto_cruise' : undefined,
      chain,
      rules,
      arena: obj.arena === 'empty' ? 'empty' : 'city',
      spawnBoss: obj.spawnBoss === true,
      bossHpMult: Number.isFinite(Number(obj.bossHpMult)) ? Math.max(0.2, Math.min(20, Number(obj.bossHpMult))) : undefined,
      spawnDummy: obj.spawnDummy === true,
      airdrops,
    },
  };
}
