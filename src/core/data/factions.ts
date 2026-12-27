import type {
  ThemeId,
  BuildingKind,
  NonBossEnemyKind,
  BossArchetype,
  BossRig,
} from '../types';

export const BASE_BUILDINGS = {
  tower: 'hd_bldg_skyscraper',
  factory: 'hd_bldg_factory',
  command: 'hd_bldg_command',
  reactor: 'hd_bldg_reactor',
  silo: 'hd_bldg_earth_silo',
  cargo: 'hd_bldg_earth_cargo',
  radar: 'hd_bldg_earth_radar',
  dome: 'hd_bldg_earth_dome',
} as const satisfies Record<BuildingKind, string>;

export const BASE_UNITS = {
  humvee: 'hd_enemy_humvee',
  boom_truck: 'hd_enemy_boom_truck',
  tank: 'hd_enemy_tank_hull',
  turret: 'hd_enemy_turret_base',
  chopper: 'hd_enemy_chopper',
  fighter_jet: 'hd_enemy_fighter_jet',
  sky_frigate: 'hd_enemy_sky_frigate',
  assault_corvette: 'hd_enemy_assault_corvette',
  scout_mech: 'hd_enemy_scout_mech',
  medium_mech: 'hd_enemy_medium_mech',
  heavy_mech: 'hd_enemy_heavy_mech',
  prism_tank: 'hd_enemy_prism_tank',
} as const satisfies Record<NonBossEnemyKind, string>;

export type BiomeSpriteKey = `hd_${string}`;

export interface BiomeProjectilePalette {
  shell: string;
  missile: string;
  core: string;
}

export interface BiomeSubSprites {
  tankTurret: BiomeSpriteKey | null;
  humveeTurret: BiomeSpriteKey | null;
  turretGun: BiomeSpriteKey | null;
  frigateTurret: BiomeSpriteKey | null;
  mechFoot: BiomeSpriteKey | null;
  mobLeg: BiomeSpriteKey | null;
  mobWing: BiomeSpriteKey | null;
}

export interface BiomeFactionProfile {
  name: string;
  subtitle: string;

  districts: readonly [string, string, string];

  buildings: Record<BuildingKind, string>;
  buildingSprites: Record<BuildingKind, BiomeSpriteKey>;

  enemies: Record<NonBossEnemyKind, string>;
  enemySprites: Record<NonBossEnemyKind, BiomeSpriteKey>;
  subSprites: BiomeSubSprites;

  projectile: BiomeProjectilePalette;

  bosses: readonly [BossArchetype, ...BossArchetype[]];
}

/**
 * Phase 2 art naming convention.
 * These keys are candidates, never unconditional asset requests.
 */
function art(id: ThemeId): Pick<
  BiomeFactionProfile,
  'buildingSprites' | 'enemySprites' | 'subSprites'
> {
  const buildingSprites: Record<BuildingKind, BiomeSpriteKey> = {
    ...BASE_BUILDINGS,
  };

  const enemySprites: Record<NonBossEnemyKind, BiomeSpriteKey> = {
    ...BASE_UNITS,
  };

  let subSprites: BiomeSubSprites = {
    tankTurret: 'hd_enemy_tank_turret',
    humveeTurret: 'hd_enemy_humvee_turret',
    turretGun: 'hd_enemy_turret_gun',
    frigateTurret: 'hd_enemy_frigate_turret',
    mechFoot: 'hd_enemy_heavy_mech_foot',
    mobLeg: null,
    mobWing: null,
  };

  if (id !== 'industrial') {
    for (const kind of ['tower', 'factory', 'command', 'reactor'] as const) {
      buildingSprites[kind] = `hd_bldg_${id}_${kind}`;
    }
    buildingSprites.silo = id === 'cyber' ? 'hd_bldg_cyber_cooling' : 'hd_bldg_alien_pool';
    buildingSprites.cargo = id === 'cyber' ? 'hd_bldg_cyber_datagrid' : 'hd_bldg_alien_synapse';
    buildingSprites.radar = id === 'cyber' ? 'hd_bldg_cyber_holo' : 'hd_bldg_alien_command';
    buildingSprites.dome = buildingSprites.silo;

    for (const kind of Object.keys(enemySprites) as NonBossEnemyKind[]) {
      enemySprites[kind] = `hd_enemy_${id}_${kind}`;
    }

    subSprites = id === 'cyber'
      ? {
        tankTurret: 'hd_cyber_turret_rail',
        humveeTurret: 'hd_cyber_scout_turret',
        turretGun: 'hd_cyber_turret_rail',
        frigateTurret: 'hd_cyber_turret_rail',
        mechFoot: 'hd_enemy_cyber_foot',
        mobLeg: null,
        mobWing: null,
      }
      : {
        tankTurret: null,
        humveeTurret: null,
        turretGun: 'hd_alien_turret_gun',
        frigateTurret: null,
        mechFoot: null,
        mobLeg: 'hd_alien_mob_leg',
        mobWing: 'hd_alien_mob_wing',
      };
  }

  return { buildingSprites, enemySprites, subSprites };
}

export const BIOME_FACTIONS: Record<ThemeId, BiomeFactionProfile> = {
  industrial: {
    ...art('industrial'),

    name: '苍穹重工港',
    subtitle: '地球钢铁海港，热核电站引爆冲击波',

    districts: [
      '港湾前沿',
      '重载船坞',
      '八角电枢',
    ],

    buildings: {
      tower: '港口哨塔',
      factory: '重工船坞',
      command: '港务中枢',
      reactor: '热核电站',
      silo: '双联油罐', cargo: '集装箱货场', radar: '雷达站', dome: '生态穹顶馆',
    },

    enemies: {
      humvee: '港防突击车',
      boom_truck: '爆破工程车',
      tank: '重装坦克',
      turret: '防空重炮',
      chopper: '双桨炮艇',
      fighter_jet: '烈风战机',
      sky_frigate: '铁幕护卫舰',
      assault_corvette: '风暴攻击舰',
      scout_mech: '轻型机甲',
      medium_mech: '突击机甲',
      heavy_mech: '泰坦重机',
      prism_tank: '光棱指挥车',
    },

    projectile: {
      shell: '#e86735',
      missile: '#ff5533',
      core: '#ffdb88',
    },

    bosses: [
      'dreadnought',
      'helicarrier',
      'kaiju_mech',
    ],
  },

  cyber: {
    ...art('cyber'),

    name: '霓虹数据天穹',
    subtitle: '沿青色磁轨滑行，移速提升 18%',

    districts: [
      '光栅入口',
      '镜像环路',
      '量子天枢',
    ],

    buildings: {
      tower: '算力高塔',
      factory: '光刻工坊',
      command: '路由中枢',
      reactor: '量子反应核',
      silo: '超导冷却塔', cargo: '光纤数据阵', radar: '全息巨幕塔', dome: '冷却环',
    },

    enemies: {
      humvee: '脉冲梭',
      boom_truck: '溢流爆破车',
      tank: '相位重坦',
      turret: '光栅炮塔',
      chopper: '双环猎隼',
      fighter_jet: '闪频战机',
      sky_frigate: '矩阵护卫舰',
      assault_corvette: '断流突击舰',
      scout_mech: '探针机甲',
      medium_mech: '协议执行者',
      heavy_mech: '天穹守卫',
      prism_tank: '折光阵列',
    },

    projectile: {
      shell: '#28bde7',
      missile: '#f054cf',
      core: '#ceffff',
    },

    bosses: [
      'cyber_carrier',
      'cyber_arbiter',
    ],
  },

  alien: {
    ...art('alien'),

    name: '泽拉异星晶核',
    subtitle: '击破母巢晶核，释放生物脉冲',

    districts: [
      '孢雾浅滩',
      '翠流裂谷',
      '陨星母巢',
    ],

    buildings: {
      tower: '孢子晶塔',
      factory: '虫茧育场',
      command: '群巢突触',
      reactor: '母巢晶核',
      silo: '沸腾酸池', cargo: '神经菌毯', radar: '神经中枢', dome: '酸池',
    },

    enemies: {
      humvee: '巡巢甲虫',
      boom_truck: '爆裂孢囊',
      tank: '岩壳巨甲',
      turret: '晶刺巢',
      chopper: '双翅螳螂',
      fighter_jet: '裂空翼虫',
      sky_frigate: '浮游盾鲸',
      assault_corvette: '弧刃飞鳐',
      scout_mech: '潜行蛛',
      medium_mech: '晶镰猎手',
      heavy_mech: '陨壳巨兽',
      prism_tank: '复眼晶虫',
    },

    projectile: {
      shell: '#b46adf',
      missile: '#44e6a2',
      core: '#daffbb',
    },

    bosses: [
      'alien_leviathan',
      'alien_matriarch',
    ],
  },
};

export const BOSS_RIGS: Record<BossArchetype, BossRig> = {
  dreadnought: 'dreadnought',
  helicarrier: 'helicarrier',
  kaiju_mech: 'kaiju_mech',

  cyber_carrier: 'cyber_matrix',
  cyber_arbiter: 'cyber_arbiter',

  alien_leviathan: 'alien_broodmother',
  alien_matriarch: 'alien_colossus',
};

export const BOSS_NAMES: Record<BossArchetype, string> = {
  dreadnought: '铁幕无畏战车',
  helicarrier: '天穹空天母舰',
  kaiju_mech: '岳峥·天罚号',

  cyber_carrier: '星网棱镜堡垒',
  cyber_arbiter: '量子仲裁者',

  alien_leviathan: '泽拉虫群母体',
  alien_matriarch: '晶核巨蝎皇',
};

/**
 * Resolves the existing articulated rig for a biome Boss.
 * The original archetype stays on the Enemy and gameplay events.
 */
export function bossRig(
  id: BossArchetype = 'dreadnought',
): BossRig {
  return BOSS_RIGS[id];
}

export function getBiomeDistrictName(
  theme: ThemeId,
  district: number,
): string {
  const districts = BIOME_FACTIONS[theme].districts;
  const index = Math.max(0, Math.floor(district) - 1) % districts.length;

  return districts[index];
}
