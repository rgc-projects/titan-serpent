import type { ThemeId } from '../core/types';

export type SpriteKey =
  | 'crater_dark' | 'crater_round'
  | 'rocket_red' | 'rocket_sm' | 'bullet_yellow' | 'bullet_blue' | 'bullet_green' | 'bullet_dark'
  | 'shot_orange' | 'flame_jet' | 'shield_ring'
  | 'exp_1' | 'exp_2' | 'exp_3' | 'exp_4' | 'exp_5'
  | 'smoke_1' | 'smoke_2' | 'smoke_3' | 'smoke_4' | 'smoke_5'
  | 'puff_0' | 'puff_2' | 'puff_4'
  // HD Hand-Painted & 2x Supersampled Commercial Art Kit (./sprites/hd/*.webp)
  | 'hd_chassis_cyber'
  | 'hd_tail_cyber_link'
  | 'hd_tail_cyber_tip'
  | 'hd_chassis_alien'
  | 'hd_tail_alien_link'
  | 'hd_tail_alien_tip'
  | 'hd_poi_core_vault' | 'hd_poi_prism_spire'
  | 'hd_head_industrial' | 'hd_head_cyber' | 'hd_head_alien' | 'hd_hero_emblem'
  | 'hd_boss_train' | 'hd_boss_helicarrier' | 'hd_boss_kaiju_mech'
  | 'hd_alien_hive_thorax' | 'hd_alien_hive_sac' | 'hd_alien_hive_jaw' | 'hd_alien_hive_tail'
  | 'hd_alien_leg_femur' | 'hd_alien_leg_tibia' | 'hd_cyber_leg_femur' | 'hd_cyber_leg_tibia'
  | 'hd_alien_rex_torso' | 'hd_alien_rex_head' | 'hd_alien_rex_scythe' | 'hd_alien_rex_crest'
  | 'hd_cyber_matrix_core' | 'hd_cyber_matrix_wing' | 'hd_cyber_matrix_turret' | 'hd_cyber_matrix_bay'
  | 'hd_cyber_arb_torso' | 'hd_cyber_arb_head' | 'hd_cyber_arb_katana' | 'hd_cyber_arb_leg'
  | 'hd_cyber_arb_lance' | 'hd_cyber_arb_funnel'
  | 'hd_bldg_earth_silo'
  | 'hd_bldg_earth_cargo'
  | 'hd_bldg_earth_radar'
  | 'hd_bldg_earth_dome'
  | 'hd_bldg_cyber_holo'
  | 'hd_bldg_cyber_cooling'
  | 'hd_bldg_cyber_datagrid'
  | 'hd_bldg_alien_pool'
  | 'hd_bldg_alien_synapse'
  | 'hd_bldg_cyber_tower' | 'hd_bldg_cyber_factory' | 'hd_bldg_cyber_command' | 'hd_bldg_cyber_reactor'
  | 'hd_bldg_alien_tower' | 'hd_bldg_alien_factory' | 'hd_bldg_alien_command' | 'hd_bldg_alien_reactor'
  | 'hd_enemy_cyber_humvee' | 'hd_enemy_cyber_boom_truck' | 'hd_enemy_cyber_tank'
  | 'hd_enemy_cyber_turret' | 'hd_enemy_cyber_chopper' | 'hd_enemy_cyber_fighter_jet'
  | 'hd_enemy_cyber_sky_frigate' | 'hd_enemy_cyber_assault_corvette'
  | 'hd_enemy_cyber_scout_mech' | 'hd_enemy_cyber_medium_mech' | 'hd_enemy_cyber_heavy_mech'
  | 'hd_enemy_cyber_prism_tank' | 'hd_enemy_cyber_foot'
  | 'hd_enemy_alien_humvee' | 'hd_enemy_alien_boom_truck' | 'hd_enemy_alien_tank'
  | 'hd_enemy_alien_turret' | 'hd_enemy_alien_chopper' | 'hd_enemy_alien_fighter_jet'
  | 'hd_enemy_alien_sky_frigate' | 'hd_enemy_alien_assault_corvette'
  | 'hd_enemy_alien_scout_mech' | 'hd_enemy_alien_medium_mech' | 'hd_enemy_alien_heavy_mech'
  | 'hd_enemy_alien_prism_tank'
  | 'hd_alien_mob_leg' | 'hd_alien_mob_wing' | 'hd_alien_turret_gun'
  | 'hd_cyber_turret_rail' | 'hd_cyber_scout_turret'
  | 'hd_kaiju_torso' | 'hd_kaiju_head' | 'hd_kaiju_pod_l' | 'hd_kaiju_pod_r'
  | 'hd_kaiju_leg_l' | 'hd_kaiju_leg_r'
  | 'hd_kaiju_shoulder_l' | 'hd_kaiju_forearm_gatling'
  | 'hd_kaiju_shoulder_r' | 'hd_kaiju_forearm_claw'
  | 'hd_enemy_heavy_mech' | 'hd_enemy_heavy_mech_foot' | 'hd_enemy_prism_tank'
  | 'hd_enemy_fighter_jet' | 'hd_enemy_boom_truck'
  | 'hd_enemy_humvee' | 'hd_enemy_humvee_turret'
  | 'hd_enemy_tank_hull' | 'hd_enemy_tank_turret'
  | 'hd_enemy_turret_base' | 'hd_enemy_turret_gun'
  | 'hd_enemy_chopper'
  | 'hd_enemy_sky_frigate' | 'hd_enemy_frigate_turret'
  | 'hd_enemy_assault_corvette' | 'hd_enemy_scout_mech' | 'hd_enemy_medium_mech'
  | 'hd_bldg_skyscraper' | 'hd_bldg_commercial' | 'hd_bldg_factory' | 'hd_bldg_command' | 'hd_bldg_reactor'
  | 'hd_pod_arc_industrial'
  | 'hd_turret_arc_industrial'
  | 'hd_pod_cyber_arc'
  | 'hd_turret_cyber_arc'
  | 'hd_pod_alien_arc'
  | 'hd_turret_alien_arc'
  | 'hd_orbital_crater_industrial'
  | 'hd_orbital_crater_cyber'
  | 'hd_orbital_crater_alien'
  | 'hd_pod_red' | 'hd_pod_yellow' | 'hd_pod_orange' | 'hd_pod_purple' | 'hd_pod_blue_shield' | 'hd_pod_green_repair'
  | 'hd_turret_red' | 'hd_turret_yellow' | 'hd_turret_orange' | 'hd_turret_purple'
  | 'hd_pod_cyber_red' | 'hd_pod_cyber_yellow' | 'hd_pod_cyber_blue' | 'hd_pod_cyber_orange' | 'hd_pod_cyber_green' | 'hd_pod_cyber_purple'
  | 'hd_turret_cyber_red' | 'hd_turret_cyber_yellow' | 'hd_turret_cyber_orange' | 'hd_turret_cyber_purple'
  | 'hd_pod_alien_red' | 'hd_pod_alien_yellow' | 'hd_pod_alien_blue' | 'hd_pod_alien_orange' | 'hd_pod_alien_green' | 'hd_pod_alien_purple'
  | 'hd_turret_alien_red' | 'hd_turret_alien_yellow' | 'hd_turret_alien_orange' | 'hd_turret_alien_purple'
  | 'hd_tail_link' | 'hd_tail_tip'
  | 'hd_orbital_reticle_industrial' | 'hd_orbital_reticle_cyber' | 'hd_orbital_reticle_alien';

const KENNEY_KEYS: readonly SpriteKey[] = [
  'crater_dark', 'crater_round',
  'rocket_red', 'rocket_sm', 'bullet_yellow', 'bullet_blue', 'bullet_green', 'bullet_dark',
  'shot_orange', 'flame_jet', 'shield_ring',
  'exp_1', 'exp_2', 'exp_3', 'exp_4', 'exp_5',
  'smoke_1', 'smoke_2', 'smoke_3', 'smoke_4', 'smoke_5',
  'puff_0', 'puff_2', 'puff_4',
];

const HD_MAP: ReadonlyArray<readonly [SpriteKey, string]> = [
  ['hd_chassis_cyber', 'chassis_cyber'],
  ['hd_tail_cyber_link', 'tail_cyber_link'],
  ['hd_tail_cyber_tip', 'tail_cyber_tip'],
  ['hd_chassis_alien', 'chassis_alien'],
  ['hd_tail_alien_link', 'tail_alien_link'],
  ['hd_tail_alien_tip', 'tail_alien_tip'],
  ['hd_poi_core_vault', 'poi_core_vault'],
  ['hd_poi_prism_spire', 'poi_prism_spire'],
  ['hd_head_industrial', 'head_industrial'],
  ['hd_head_cyber', 'head_cyber'],
  ['hd_head_alien', 'head_alien'],
  ['hd_hero_emblem', 'hero_emblem'],
  ['hd_boss_train', 'boss_train'],
  ['hd_boss_helicarrier', 'boss_helicarrier'],
  ['hd_boss_kaiju_mech', 'boss_kaiju_mech'],
  ['hd_alien_hive_thorax', 'alien_hive_thorax'],
  ['hd_alien_hive_sac', 'alien_hive_sac'],
  ['hd_alien_hive_jaw', 'alien_hive_jaw'],
  ['hd_alien_hive_tail', 'alien_hive_tail'],
  ['hd_alien_leg_femur', 'alien_leg_femur'],
  ['hd_alien_leg_tibia', 'alien_leg_tibia'],
  ['hd_cyber_leg_femur', 'cyber_leg_femur'],
  ['hd_cyber_leg_tibia', 'cyber_leg_tibia'],
  ['hd_alien_rex_torso', 'alien_rex_torso'],
  ['hd_alien_rex_head', 'alien_rex_head'],
  ['hd_alien_rex_scythe', 'alien_rex_scythe'],
  ['hd_alien_rex_crest', 'alien_rex_crest'],
  ['hd_cyber_matrix_core', 'cyber_matrix_core'],
  ['hd_cyber_matrix_wing', 'cyber_matrix_wing'],
  ['hd_cyber_matrix_turret', 'cyber_matrix_turret'],
  ['hd_cyber_matrix_bay', 'cyber_matrix_bay'],
  ['hd_cyber_arb_torso', 'cyber_arb_torso'],
  ['hd_cyber_arb_head', 'cyber_arb_head'],
  ['hd_cyber_arb_katana', 'cyber_arb_katana'],
  ['hd_cyber_arb_leg', 'cyber_arb_leg'],
  ['hd_cyber_arb_lance', 'cyber_arb_lance'],
  ['hd_cyber_arb_funnel', 'cyber_arb_funnel'],
  ['hd_bldg_earth_silo', 'bldg_earth_silo'],
  ['hd_bldg_earth_cargo', 'bldg_earth_cargo'],
  ['hd_bldg_earth_radar', 'bldg_earth_radar'],
  ['hd_bldg_earth_dome', 'bldg_earth_dome'],
  ['hd_bldg_cyber_holo', 'bldg_cyber_holo'],
  ['hd_bldg_cyber_cooling', 'bldg_cyber_cooling'],
  ['hd_bldg_cyber_datagrid', 'bldg_cyber_datagrid'],
  ['hd_bldg_alien_pool', 'bldg_alien_pool'],
  ['hd_bldg_alien_synapse', 'bldg_alien_synapse'],
  ['hd_bldg_cyber_tower', 'bldg_cyber_tower'],
  ['hd_bldg_cyber_factory', 'bldg_cyber_factory'],
  ['hd_bldg_cyber_command', 'bldg_cyber_command'],
  ['hd_bldg_cyber_reactor', 'bldg_cyber_reactor'],
  ['hd_bldg_alien_tower', 'bldg_alien_tower'],
  ['hd_bldg_alien_factory', 'bldg_alien_factory'],
  ['hd_bldg_alien_command', 'bldg_alien_command'],
  ['hd_bldg_alien_reactor', 'bldg_alien_reactor'],
  ['hd_enemy_cyber_humvee', 'enemy_cyber_humvee'],
  ['hd_enemy_cyber_boom_truck', 'enemy_cyber_boom_truck'],
  ['hd_enemy_cyber_tank', 'enemy_cyber_tank'],
  ['hd_enemy_cyber_turret', 'enemy_cyber_turret'],
  ['hd_enemy_cyber_chopper', 'enemy_cyber_chopper'],
  ['hd_enemy_cyber_fighter_jet', 'enemy_cyber_fighter_jet'],
  ['hd_enemy_cyber_sky_frigate', 'enemy_cyber_sky_frigate'],
  ['hd_enemy_cyber_assault_corvette', 'enemy_cyber_assault_corvette'],
  ['hd_enemy_cyber_scout_mech', 'enemy_cyber_scout_mech'],
  ['hd_enemy_cyber_medium_mech', 'enemy_cyber_medium_mech'],
  ['hd_enemy_cyber_heavy_mech', 'enemy_cyber_heavy_mech'],
  ['hd_enemy_cyber_prism_tank', 'enemy_cyber_prism_tank'],
  ['hd_enemy_cyber_foot', 'enemy_cyber_foot'],
  ['hd_enemy_alien_humvee', 'enemy_alien_humvee'],
  ['hd_enemy_alien_boom_truck', 'enemy_alien_boom_truck'],
  ['hd_enemy_alien_tank', 'enemy_alien_tank'],
  ['hd_enemy_alien_turret', 'enemy_alien_turret'],
  ['hd_enemy_alien_chopper', 'enemy_alien_chopper'],
  ['hd_enemy_alien_fighter_jet', 'enemy_alien_fighter_jet'],
  ['hd_enemy_alien_sky_frigate', 'enemy_alien_sky_frigate'],
  ['hd_enemy_alien_assault_corvette', 'enemy_alien_assault_corvette'],
  ['hd_enemy_alien_scout_mech', 'enemy_alien_scout_mech'],
  ['hd_enemy_alien_medium_mech', 'enemy_alien_medium_mech'],
  ['hd_enemy_alien_heavy_mech', 'enemy_alien_heavy_mech'],
  ['hd_enemy_alien_prism_tank', 'enemy_alien_prism_tank'],
  ['hd_alien_mob_leg', 'alien_mob_leg'],
  ['hd_alien_mob_wing', 'alien_mob_wing'],
  ['hd_alien_turret_gun', 'alien_turret_gun'],
  ['hd_cyber_turret_rail', 'cyber_turret_rail'],
  ['hd_cyber_scout_turret', 'cyber_scout_turret'],
  ['hd_kaiju_torso', 'kaiju_torso'],
  ['hd_kaiju_head', 'kaiju_head'],
  ['hd_kaiju_pod_l', 'kaiju_pod_l'],
  ['hd_kaiju_pod_r', 'kaiju_pod_r'],
  ['hd_kaiju_leg_l', 'kaiju_leg_l'],
  ['hd_kaiju_leg_r', 'kaiju_leg_r'],
  ['hd_kaiju_shoulder_l', 'kaiju_shoulder_l'],
  ['hd_kaiju_forearm_gatling', 'kaiju_forearm_gatling'],
  ['hd_kaiju_shoulder_r', 'kaiju_shoulder_r'],
  ['hd_kaiju_forearm_claw', 'kaiju_forearm_claw'],
  ['hd_enemy_heavy_mech', 'enemy_heavy_mech'],
  ['hd_enemy_heavy_mech_foot', 'enemy_heavy_mech_foot'],
  ['hd_enemy_prism_tank', 'enemy_prism_tank'],
  ['hd_enemy_fighter_jet', 'enemy_fighter_jet'],
  ['hd_enemy_boom_truck', 'enemy_boom_truck'],
  ['hd_enemy_humvee', 'enemy_humvee'],
  ['hd_enemy_humvee_turret', 'enemy_humvee_turret'],
  ['hd_enemy_tank_hull', 'enemy_tank_hull'],
  ['hd_enemy_tank_turret', 'enemy_tank_turret'],
  ['hd_enemy_turret_base', 'enemy_turret_base'],
  ['hd_enemy_turret_gun', 'enemy_turret_gun'],
  ['hd_enemy_chopper', 'enemy_chopper'],
  ['hd_enemy_sky_frigate', 'enemy_sky_frigate'],
  ['hd_enemy_frigate_turret', 'enemy_frigate_turret'],
  ['hd_enemy_assault_corvette', 'enemy_assault_corvette'],
  ['hd_enemy_scout_mech', 'enemy_scout_mech'],
  ['hd_enemy_medium_mech', 'enemy_medium_mech'],
  ['hd_bldg_skyscraper', 'bldg_skyscraper'],
  ['hd_bldg_commercial', 'bldg_commercial'],
  ['hd_bldg_factory', 'bldg_factory'],
  ['hd_bldg_command', 'bldg_command'],
  ['hd_bldg_reactor', 'bldg_reactor'],
  ['hd_pod_arc_industrial', 'pod_arc_industrial'],
  ['hd_turret_arc_industrial', 'turret_arc_industrial'],
  ['hd_pod_cyber_arc', 'pod_cyber_arc'],
  ['hd_turret_cyber_arc', 'turret_cyber_arc'],
  ['hd_pod_alien_arc', 'pod_alien_arc'],
  ['hd_turret_alien_arc', 'turret_alien_arc'],
  ['hd_orbital_crater_industrial', 'orbital_crater_industrial'],
  ['hd_orbital_crater_cyber', 'orbital_crater_cyber'],
  ['hd_orbital_crater_alien', 'orbital_crater_alien'],
  ['hd_pod_red', 'pod_red'],
  ['hd_pod_yellow', 'pod_yellow'],
  ['hd_pod_orange', 'pod_orange'],
  ['hd_pod_purple', 'pod_purple'],
  ['hd_pod_blue_shield', 'pod_blue_shield'],
  ['hd_pod_green_repair', 'pod_green_repair'],
  ['hd_turret_red', 'turret_red'],
  ['hd_turret_yellow', 'turret_yellow'],
  ['hd_turret_orange', 'turret_orange'],
  ['hd_turret_purple', 'turret_purple'],
  ['hd_pod_cyber_red', 'pod_cyber_red'],
  ['hd_pod_cyber_yellow', 'pod_cyber_yellow'],
  ['hd_pod_cyber_blue', 'pod_cyber_blue'],
  ['hd_pod_cyber_orange', 'pod_cyber_orange'],
  ['hd_pod_cyber_green', 'pod_cyber_green'],
  ['hd_pod_cyber_purple', 'pod_cyber_purple'],
  ['hd_turret_cyber_red', 'turret_cyber_red'],
  ['hd_turret_cyber_yellow', 'turret_cyber_yellow'],
  ['hd_turret_cyber_orange', 'turret_cyber_orange'],
  ['hd_turret_cyber_purple', 'turret_cyber_purple'],
  ['hd_pod_alien_red', 'pod_alien_red'],
  ['hd_pod_alien_yellow', 'pod_alien_yellow'],
  ['hd_pod_alien_blue', 'pod_alien_blue'],
  ['hd_pod_alien_orange', 'pod_alien_orange'],
  ['hd_pod_alien_green', 'pod_alien_green'],
  ['hd_pod_alien_purple', 'pod_alien_purple'],
  ['hd_turret_alien_red', 'turret_alien_red'],
  ['hd_turret_alien_yellow', 'turret_alien_yellow'],
  ['hd_turret_alien_orange', 'turret_alien_orange'],
  ['hd_turret_alien_purple', 'turret_alien_purple'],
  ['hd_tail_link', 'tail_link'],
  ['hd_tail_tip', 'tail_tip'],
  ['hd_orbital_reticle_industrial', 'orbital_reticle_industrial'],
  ['hd_orbital_reticle_cyber', 'orbital_reticle_cyber'],
  ['hd_orbital_reticle_alien', 'orbital_reticle_alien'],
];

export interface SpriteLike { width: number; height: number; complete?: boolean; naturalWidth?: number; }
export type ImageFactory = () => {
  src: string; width: number; height: number; complete?: boolean; naturalWidth?: number;
  decode?: () => Promise<void>;
  onload: (() => void) | null; onerror: (() => void) | null;
};

export class SpriteRegistry {
  private readonly loaded = new Map<string, CanvasImageSource & SpriteLike>();
  private started = false;
  private totalCount = HD_MAP.length + KENNEY_KEYS.length;
  private settledCount = 0;
  private ready = false;
  private decoding = 0;

  constructor(private readonly createImage?: ImageFactory) {}

  preloadAll(theme: ThemeId = 'industrial', concurrency: 2 | 3 = 3, skin: ThemeId = 'industrial'): void {
    if (this.started) return;
    this.started = true;
    type Job = readonly [SpriteKey, string];
    const essential: Job[] = [], current: Job[] = [], background: Job[] = [];
    for (const [key, file] of HD_MAP) {
      const region = file.includes('cyber') ? 'cyber' : file.includes('alien') ? 'alien' : 'industrial';
      const serpent = /^(head|tail|chassis|pod|turret)_/.test(file);
      const priority = file === 'hero_emblem' || (serpent && (region === 'industrial' || region === skin));
      const queue = priority ? essential : region === theme || file.startsWith('poi_') ? current : background;
      queue.push([key, './sprites/hd/' + file + '.webp']);
    }
    for (const key of KENNEY_KEYS) essential.push([key, './sprites/kenney/' + key + '.webp']);
    const jobs = essential.concat(current, background);
    this.totalCount = essential.length + current.length;
    const deadline = Date.now() + 900;
    const timer = setTimeout(() => { this.ready = true; }, 900);
    let cursor = 0;
    const worker = async () => {
      while (cursor < jobs.length) {
        const index = cursor++;
        const [key, src] = jobs[index];
        const first = index < this.totalCount;
        if (!first) await new Promise(resolve => setTimeout(resolve, 12));
        await this.loadOne(key, src, first ? deadline : 0, concurrency);
        if (first && ++this.settledCount === this.totalCount) {
          clearTimeout(timer);
          this.ready = true;
        }
      }
    };
    for (let i = 0; i < concurrency; i++) void worker();
  }

  getProgress(): { loaded: number; total: number; ratio: number; ready: boolean } {
    return { loaded: this.settledCount, total: this.totalCount, ratio: this.settledCount / this.totalCount, ready: this.ready };
  }

  get(key: SpriteKey | `hd_${string}`): (CanvasImageSource & SpriteLike) | null {
    const img = this.loaded.get(key);
    if (!img) return null;
    if (typeof img.naturalWidth === 'number' && img.naturalWidth === 0) return null;
    return img;
  }

  private loadOne(key: SpriteKey, src: string, deadline: number, limit: number): Promise<void> {
    return new Promise<void>(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 450);
      try {
        const img = this.makeImage();
        if (!img) return finish();
        img.onload = () => {
          this.loaded.set(key, img as unknown as CanvasImageSource & SpriteLike);
          // A timeout releases the loader, but decode() itself cannot be cancelled.
          if (done || this.decoding >= limit || Date.now() >= deadline || typeof img.decode !== 'function') return finish();
          this.decoding++;
          const decoded = () => { this.decoding--; finish(); };
          try {
            Promise.resolve(img.decode()).then(decoded, decoded);
          } catch { decoded(); }
        };
        img.onerror = finish;
        img.src = src;
      } catch { finish(); }
    });
  }

  private makeImage(): ReturnType<ImageFactory> | null {
    if (this.createImage) return this.createImage();
    if (typeof Image !== 'undefined') return new Image() as unknown as ReturnType<ImageFactory>;
    const wx = (globalThis as unknown as { wx?: { createImage?: ImageFactory } }).wx;
    if (wx?.createImage) return wx.createImage();
    return null;
  }
}

export const spriteRegistry = new SpriteRegistry();
