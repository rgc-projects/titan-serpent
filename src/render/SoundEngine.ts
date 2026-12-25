import type { GameEngine } from '../core/GameEngine';

type WaveType = 'sine' | 'triangle' | 'sawtooth' | 'square';

export type SfxKey =
  | 'explosion_heavy'
  | 'explosion_med'
  | 'explosion_boss'
  | 'impact_metal'
  | 'laser_heavy'
  | 'laser_small'
  | 'laser_retro'
  | 'shield_pulse'
  | 'thruster_fire'
  | 'head_breath'
  | 'core_pickup'
  | 'core_hover_lock'
  | 'core_snap'
  | 'core_merge'
  | 'core_mix'
  | 'ui_click'
  | 'ui_upgrade'
  | 'alert_warn'
  | 'boss_horn_helicarrier'
  | 'boss_horn_kaiju'
  | 'elite_alert'
  | 'boost_ignite'
  | 'loot_coin';

export type BgmKey =
  | 'bgm_title'
  | 'bgm_industrial'
  | 'bgm_cyber'
  | 'bgm_alien'
  | 'bgm_boss_intro'
  | 'bgm_boss';

export const SFX_KEYS: readonly SfxKey[] = [
  'explosion_heavy',
  'explosion_med',
  'explosion_boss',
  'impact_metal',
  'laser_heavy',
  'laser_small',
  'laser_retro',
  'shield_pulse',
  'thruster_fire',
  'head_breath',
  'core_pickup',
  'core_hover_lock',
  'core_snap',
  'core_merge',
  'core_mix',
  'ui_click',
  'ui_upgrade',
  'alert_warn',
  'boss_horn_helicarrier',
  'boss_horn_kaiju',
  'elite_alert',
  'boost_ignite',
  'loot_coin',
];

const BGM_KEYS: readonly BgmKey[] = [
  'bgm_title',
  'bgm_industrial',
  'bgm_cyber',
  'bgm_alien',
  'bgm_boss_intro',
  'bgm_boss',
];

const KEY_COOLDOWN_MS: Partial<Record<SfxKey, number>> = {
  laser_small: 115,
  laser_retro: 110,
  laser_heavy: 140,
  thruster_fire: 145,
  shield_pulse: 950,
  core_hover_lock: 130,
  loot_coin: 92,
  impact_metal: 85,
  explosion_med: 75,
  explosion_heavy: 100,
  head_breath: 420,
};

const MAX_CONCURRENT_SFX = 18;
const BGM_PLAY_VOLUME = 0.56;
const BGM_MENU_VOLUME = 0.46;
const BGM_DUCK_VOLUME = 0.22;
const AUDIO_QUERY = import.meta.env.DEV ? '?v=v32' : '';

interface ActiveBgmTrack {
  key: BgmKey;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class SoundEngine {
  private audio: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private muted = false;
  private bgmVolumeScale = 1;
  private sfxVolumeScale = 1;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly samples = new Map<SfxKey, AudioBuffer>();
  private readonly bgmBuffers = new Map<BgmKey, AudioBuffer>();
  private readonly lastPlayedAt = new Map<SfxKey, number>();
  private activeSfxCount = 0;
  private samplesLoading = false;
  private bgmLoading = false;
  private activeBgm: ActiveBgmTrack | null = null;
  private desiredBgm: BgmKey | null = null;
  private boostWasActive = false;
  private bossWasPresent = false;
  private bossIntroEndsAt = 0;
  private currentBgmTargetVol = BGM_PLAY_VOLUME;

  constructor(private readonly engine: GameEngine) {
    this.engine.events.on('core:picked_up', () => {
      this.playSfx('core_pickup', 0.56, 1.0, 0.03);
    });

    this.engine.events.on('core:slot_hovered', ({ kind }) => {
      const pitch = kind === 'chain' ? 1.12 : kind === 'upgrade' ? 1.08 : kind === 'mix' ? 1.04 : 0.96;
      this.playSfx('core_hover_lock', 0.30, pitch, 0.015);
    });

    this.engine.events.on('core:inserted', (payload) => {
      if (payload.mergedImmediately) return;
      this.playSfx('core_snap', 0.82, 1.0, 0.03, 0);
    });

    this.engine.events.on('core:merged', (payload) => {
      const delay = Math.max(0, (payload.chainDepth - 1) * 0.24);
      const pitch = 1 + (payload.tier - 1) * 0.08 + (payload.chainDepth - 1) * 0.06;
      this.duckBgm(0.65);
      if (!this.playSfx('core_merge', 0.86, pitch, 0.015, delay)) {
        const base = (360 + payload.tier * 95) * (1 + (payload.chainDepth - 1) * 0.07);
        this.tone(base, 0.22, 'triangle', 0.08, delay + 0.18);
        this.tone(base * 1.5, 0.28, 'sine', 0.07, delay + 0.24);
      }
    });

    this.engine.events.on('core:mixed', (payload) => {
      const delay = Math.max(0, ((payload.chainDepth ?? 1) - 1) * 0.24);
      this.duckBgm(0.55);
      if (!this.playSfx('core_mix', 0.82, 1.0, 0.02, delay)) {
        this.tone(587, 0.18, 'triangle', 0.07, delay + 0.18);
        this.tone(880, 0.22, 'sine', 0.065, delay + 0.24);
      }
    });

    this.engine.events.on('segment:ejected', () => {
      if (!this.playSfx('explosion_heavy', 0.75, 1.06, 0.04)) this.impact(0.9);
    });

    this.engine.events.on('weapon:fired', (payload) => {
      // Keep passive periodic Green Repair ticks silent in battle (zero repetitive chime/piano fatigue!)
      if (payload.color === 'green') return;
      const pickByColor: Record<string, [SfxKey, number, number, number]> = {
        red: ['laser_retro', 0.40, 0.96, 0.05],
        yellow: ['laser_small', 0.24, 0.98, 0.05],
        blue: ['shield_pulse', 0.18, 1.0, 0.04],
        orange: ['thruster_fire', 0.34, 1.0, 0.05],
        purple: ['laser_heavy', 0.42, 1.0, 0.04],
      };
      const [key, vol, rate, jitter] = pickByColor[payload.color] ?? pickByColor.red;
      if (!this.playSfx(key, vol, rate, jitter)) {
        const freqByColor: Record<string, [number, WaveType, number]> = {
          purple: [580, 'triangle', 0.025],
          yellow: [210, 'triangle', 0.018],
          blue: [440, 'sine', 0.016],
          red: [120, 'triangle', 0.03],
          orange: [165, 'sawtooth', 0.024],
        };
        const [f, t, v] = freqByColor[payload.color] ?? freqByColor.red;
        this.tone(f, 0.07, t, v);
      }
    });

    this.engine.events.on('building:destroyed', () => {
      if (!this.playSfx('explosion_heavy', 0.68, 0.98, 0.07)) this.impact(0.95);
    });

    this.engine.events.on('building:rammed', () => {
      if (!this.playSfx('impact_metal', 0.48, 1.0, 0.08)) this.impact(0.55);
    });

    this.engine.events.on('enemy:dismantled', ({ scale }) => {
      if (scale === 'boss') {
        this.duckBgm(1.6);
        this.playSfx('explosion_boss', 0.94, 1.0, 0.02);
      } else if (scale === 'medium') {
        this.playSfx('explosion_heavy', 0.62, 1.08, 0.06);
        this.playSfx('impact_metal', 0.42, 0.92, 0.06, 0.08);
      } else {
        this.playSfx('explosion_med', 0.38, 1.16, 0.08);
      }
    });

    this.engine.events.on('boss:dying', () => {
      this.duckBgm(2.0);
      this.bossIntroEndsAt = 0;
      this.playSfx('explosion_boss', 0.88, 1.04, 0.01);
    });

    this.engine.events.on('segment:destroyed', () => {
      this.playSfx('impact_metal', 0.62, 0.82, 0.05);
      this.playSfx('explosion_med', 0.52, 0.86, 0.05, 0.03);
    });

    this.engine.events.on('serpent:collapsing', () => {
      this.duckBgm(1.6);
      this.playSfx('explosion_boss', 0.84, 0.88, 0.01);
    });

    let coinPitchStep = 0;
    let lastCoinTime = 0;
    this.engine.events.on('loot:collected', ({ kind }) => {
      const now = globalThis.performance?.now?.() ?? Date.now();
      if (now - lastCoinTime > 550) coinPitchStep = 0;
      lastCoinTime = now;
      if (kind === 'coin') {
        const rate = Math.min(1.28, 0.98 + coinPitchStep * 0.032);
        coinPitchStep += 1;
        this.playSfx('loot_coin', 0.44, rate, 0.015);
      } else {
        this.playSfx('shield_pulse', 0.28, 1.25, 0.03);
      }
    });

    this.engine.events.on('enemy:killed', (payload) => {
      if (payload.kind === 'boss') return;
    });

    this.engine.events.on('boss:part_destroyed', () => {
      if (!this.playSfx('explosion_heavy', 0.72, 1.08, 0.05)) this.impact(0.85);
    });

    this.engine.events.on('elite:spawned', () => {
      this.playSfx('elite_alert', 0.66, 1.0, 0.02);
    });

    this.engine.events.on('boss:spawned', ({ archetype }) => {
      const hornKey: SfxKey = archetype === 'helicarrier' || archetype === 'cyber_carrier' || archetype === 'alien_leviathan'
        ? 'boss_horn_helicarrier'
        : archetype === 'kaiju_mech' || archetype === 'cyber_arbiter' || archetype === 'alien_matriarch'
          ? 'boss_horn_kaiju'
          : 'alert_warn';
      if (!this.playSfx(hornKey, 0.88, 1.0, 0.01)) {
        this.tone(55, 0.95, 'sawtooth', 0.085, 0.02);
        this.tone(82.4, 0.85, 'triangle', 0.065, 0.04);
      }
      // Keep cinematic Gemini Boss Entrance Stinger -> smooth handoff into looping bgm_boss!
      if (this.audio && this.audio.state === 'running' && !this.muted) {
        const introBuf = this.bgmBuffers.get('bgm_boss_intro');
        if (introBuf) {
          this.bossWasPresent = true;
          this.bossIntroEndsAt = this.audio.currentTime + Math.max(1.5, introBuf.duration - 0.75);
          this.desiredBgm = 'bgm_boss_intro';
          this.crossfadeToBgm('bgm_boss_intro', introBuf, 0.25, false);
        } else {
          this.duckBgm(1.9);
        }
      }
    });

    this.engine.events.on('boss:enraged', () => {
      this.duckBgm(1.1);
      if (!this.playSfx('alert_warn', 0.74, 1.14, 0.02)) {
        this.tone(58, 0.42, 'sawtooth', 0.09);
      }
    });

    this.engine.events.on('head:breath', () => {
      if (!this.playSfx('head_breath', 0.66, 1.0, 0.04)) {
        this.playNoise(0.45, 0.75);
      }
    });
  }

  get isMuted(): boolean { return this.muted; }
  get bgmVolume(): number { return this.bgmVolumeScale; }
  get sfxVolume(): number { return this.sfxVolumeScale; }

  setBgmVolume(vol: number): void {
    this.bgmVolumeScale = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
    if (this.bgmGain && this.audio) {
      const now = this.audio.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(this.currentBgmTargetVol * this.bgmVolumeScale, now, 0.05);
    }
    if (this.bgmVolumeScale <= 0.001) this.stopBgm(0.12);
  }

  setSfxVolume(vol: number): void {
    this.sfxVolumeScale = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
    if (this.sfxGain && this.audio) {
      const now = this.audio.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(0.92 * this.sfxVolumeScale, now, 0.04);
    }
  }

  suspend(): void {
    if (this.audio && this.audio.state === 'running' && typeof this.audio.suspend === 'function') {
      void this.audio.suspend().catch(() => {});
    }
  }

  resume(): void {
    if (this.audio && this.audio.state === 'suspended' && typeof this.audio.resume === 'function') {
      void this.audio.resume().catch(() => {});
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.audio) {
      const now = this.audio.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.03);
    }
    if (muted) this.stopBgm(0.12);
  }

  unlock(): void {
    if (!this.audio) {
      const host = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
        wx?: { createWebAudioContext?: () => AudioContext };
      };
      if (host.wx?.createWebAudioContext) {
        try {
          this.audio = host.wx.createWebAudioContext();
        } catch {
          this.audio = null;
        }
      } else {
        const Ctor = host.AudioContext ?? host.webkitAudioContext;
        if (Ctor) this.audio = new Ctor();
      }
      if (this.audio) {
        this.setupBusGraph(this.audio);
        this.noiseBuffer = this.createNoiseBuffer(this.audio);
      }
    } else if (this.audio.state === 'suspended' && typeof this.audio.resume === 'function') {
      void this.audio.resume();
    }
    if (this.audio && !this.samplesLoading) {
      this.samplesLoading = true;
      void this.preloadSamples(this.audio);
    }
    if (this.audio && !this.bgmLoading) {
      this.bgmLoading = true;
      void this.preloadBgm(this.audio);
    }
  }

  playClick(): void {
    if (!this.playSfx('ui_click', 0.52, 1.0, 0.03)) this.tone(520, 0.04, 'triangle', 0.04);
  }

  playUpgrade(): void {
    if (!this.playSfx('ui_upgrade', 0.72, 1.0, 0.02)) {
      this.tone(523, 0.1, 'triangle', 0.06, 0);
      this.tone(659, 0.12, 'triangle', 0.06, 0.07);
      this.tone(784, 0.18, 'sine', 0.07, 0.14);
    }
  }

  previewSfx(key: SfxKey): void {
    this.unlock();
    this.lastPlayedAt.delete(key);
    if (!this.playSfx(key, 0.78, 1.0, 0)) {
      if (key.startsWith('explosion')) this.impact(key === 'explosion_boss' ? 1.05 : 0.75);
      else this.tone(420, 0.12, 'triangle', 0.06);
    }
  }

  dispose(): void {
    this.muted = true;
    this.stopBgm(0);
    const ctx = this.audio;
    this.audio = null;
    this.compressor = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.bgmGain = null;
    this.noiseBuffer = null;
    this.samples.clear();
    this.bgmBuffers.clear();
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }

  updateBgm(engine: GameEngine): void {
    if (engine.serpent.isBoosting && !this.boostWasActive && engine.phase === 'playing') {
      if (!this.playSfx('boost_ignite', 0.68, 1.0, 0.03)) {
        this.tone(180, 0.2, 'sawtooth', 0.06);
      }
    }
    this.boostWasActive = engine.serpent.isBoosting;

    if (!this.audio || this.audio.state !== 'running' || this.muted || this.bgmVolumeScale <= 0.001 || engine.phase === 'gameover') {
      this.desiredBgm = null;
      this.bossWasPresent = false;
      this.bossIntroEndsAt = 0;
      if (this.activeBgm) this.stopBgm(0.35);
      return;
    }

    const now = this.audio.currentTime;
    const isMenu = engine.phase === 'title' || engine.phase === 'paused' || engine.phase === 'district_clear';
    const wantVol = isMenu ? BGM_MENU_VOLUME : BGM_PLAY_VOLUME;
    if (this.bgmGain && Math.abs(this.currentBgmTargetVol - wantVol) > 0.01) {
      this.currentBgmTargetVol = wantVol;
      this.bgmGain.gain.setTargetAtTime(wantVol * this.bgmVolumeScale, now, 0.22);
    }

    if (isMenu) {
      this.bossWasPresent = false;
      this.bossIntroEndsAt = 0;
      const target: BgmKey = 'bgm_title';
      this.desiredBgm = target;
      if (this.activeBgm?.key === target) return;
      const buf = this.bgmBuffers.get(target);
      if (!buf) return;
      this.crossfadeToBgm(target, buf, 0.65, true);
      return;
    }

    const hasBoss = engine.combat.enemies.some((e) => e.kind === 'boss');
    if (hasBoss) {
      if (!this.bossWasPresent) {
        this.bossWasPresent = true;
        const introBuf = this.bgmBuffers.get('bgm_boss_intro');
        if (introBuf) {
          this.bossIntroEndsAt = now + Math.max(1.5, introBuf.duration - 0.75);
          this.desiredBgm = 'bgm_boss_intro';
          this.crossfadeToBgm('bgm_boss_intro', introBuf, 0.25, false);
          return;
        }
      }
      if (this.activeBgm?.key === 'bgm_boss_intro' && now < this.bossIntroEndsAt) {
        return;
      }
      const target: BgmKey = 'bgm_boss';
      this.desiredBgm = target;
      if (this.activeBgm?.key === target) return;
      const buf = this.bgmBuffers.get(target);
      if (!buf) return;
      this.crossfadeToBgm(target, buf, 0.70, true);
      return;
    }

    this.bossWasPresent = false;
    this.bossIntroEndsAt = 0;
    const theme = engine.trialThemeId ?? engine.themeId;
    const target: BgmKey = theme === 'cyber'
      ? 'bgm_cyber'
      : theme === 'alien'
        ? 'bgm_alien'
        : 'bgm_industrial';

    this.desiredBgm = target;
    if (this.activeBgm?.key === target) return;

    const buf = this.bgmBuffers.get(target);
    if (!buf) return;
    this.crossfadeToBgm(target, buf, 0.60, true);
  }

  private setupBusGraph(audio: AudioContext): void {
    const comp = audio.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, audio.currentTime);
    comp.knee.setValueAtTime(18, audio.currentTime);
    comp.ratio.setValueAtTime(6, audio.currentTime);
    comp.attack.setValueAtTime(0.004, audio.currentTime);
    comp.release.setValueAtTime(0.16, audio.currentTime);

    const master = audio.createGain();
    master.gain.setValueAtTime(this.muted ? 0 : 1, audio.currentTime);

    const sfx = audio.createGain();
    sfx.gain.setValueAtTime(0.92 * this.sfxVolumeScale, audio.currentTime);

    const bgm = audio.createGain();
    bgm.gain.setValueAtTime(BGM_PLAY_VOLUME * this.bgmVolumeScale, audio.currentTime);

    sfx.connect(comp);
    bgm.connect(comp);
    comp.connect(master);
    master.connect(audio.destination);

    this.compressor = comp;
    this.masterGain = master;
    this.sfxGain = sfx;
    this.bgmGain = bgm;
  }

  private duckBgm(durationSec: number): void {
    if (!this.audio || !this.bgmGain || this.muted || this.bgmVolumeScale <= 0.001) return;
    const now = this.audio.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(BGM_DUCK_VOLUME * this.bgmVolumeScale, now, 0.05);
    this.bgmGain.gain.setTargetAtTime(this.currentBgmTargetVol * this.bgmVolumeScale, now + durationSec, 0.28);
  }

  private crossfadeToBgm(key: BgmKey, buffer: AudioBuffer, fadeSec: number, loop = true): void {
    if (!this.audio || !this.bgmGain) return;
    const now = this.audio.currentTime;

    if (this.activeBgm) {
      const prev = this.activeBgm;
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
      prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      try {
        prev.source.stop(now + fadeSec + 0.05);
      } catch {
        // Ignore already-stopped track
      }
    }

    const src = this.audio.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;

    const trackGain = this.audio.createGain();
    trackGain.gain.setValueAtTime(0.0001, now);
    trackGain.gain.linearRampToValueAtTime(1, now + fadeSec);

    src.connect(trackGain);
    trackGain.connect(this.bgmGain);
    src.start(now);

    this.activeBgm = { key, source: src, gain: trackGain };
  }

  private stopBgm(fadeSec: number): void {
    if (!this.activeBgm || !this.audio) {
      this.activeBgm = null;
      return;
    }
    const prev = this.activeBgm;
    this.activeBgm = null;
    const now = this.audio.currentTime;
    try {
      prev.gain.gain.cancelScheduledValues(now);
      if (fadeSec > 0.01) {
        prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
        prev.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        prev.source.stop(now + fadeSec + 0.04);
      } else {
        prev.source.stop(now);
      }
    } catch {
      // Ignore already-stopped track
    }
  }

  /** Cross-platform binary audio loader: supports both Web `fetch` and WeChat MiniGame `wx.getFileSystemManager().readFile`. */
  private async readAudioBytes(relPath: string): Promise<ArrayBuffer | null> {
    const wxHost = (globalThis as unknown as {
      wx?: {
        getFileSystemManager?: () => {
          readFile: (opts: {
            filePath: string;
            success: (res: { data: ArrayBuffer }) => void;
            fail: () => void;
          }) => void;
        };
      };
    }).wx;
    if (wxHost?.getFileSystemManager) {
      const cleanPath = relPath.replace(/^\.\//, '').split('?')[0];
      return new Promise<ArrayBuffer | null>((resolve) => {
        try {
          wxHost.getFileSystemManager!().readFile({
            filePath: cleanPath,
            success: (res) => resolve(res.data instanceof ArrayBuffer ? res.data : null),
            fail: () => resolve(null),
          });
        } catch {
          resolve(null);
        }
      });
    }
    if (typeof fetch !== 'function') return null;
    try {
      const res = await fetch(relPath);
      if (!res.ok) return null;
      return await res.arrayBuffer();
    } catch {
      return null;
    }
  }

  private async preloadSamples(audio: AudioContext): Promise<void> {
    await Promise.all(SFX_KEYS.map(async (key) => {
      try {
        const arr = await this.readAudioBytes(`./audio/${key}.mp3${AUDIO_QUERY}`);
        if (!arr) return;
        const decoded = await audio.decodeAudioData(arr);
        this.samples.set(key, decoded);
      } catch (err) {
        if (import.meta.env.DEV) console.warn(`[SoundEngine] Failed to load SFX ${key}:`, err);
      }
    }));
  }

  private async preloadBgm(audio: AudioContext): Promise<void> {
    await Promise.all(BGM_KEYS.map(async (key) => {
      try {
        const arr = await this.readAudioBytes(`./audio/${key}.mp3${AUDIO_QUERY}`);
        if (!arr) return;
        const decoded = await audio.decodeAudioData(arr);
        this.bgmBuffers.set(key, decoded);
        if (this.desiredBgm === key && this.activeBgm?.key !== key && !this.muted && this.bgmVolumeScale > 0.001 && this.audio?.state === 'running') {
          this.crossfadeToBgm(key, decoded, 0.5, key !== 'bgm_boss_intro');
        }
      } catch (err) {
        if (import.meta.env.DEV) console.warn(`[SoundEngine] Failed to load BGM ${key}:`, err);
      }
    }));
  }

  private playSfx(key: SfxKey, volume = 0.55, baseRate = 1, pitchJitter = 0, delaySec = 0): boolean {
    if (this.muted || this.sfxVolumeScale <= 0.001 || !this.audio || this.audio.state !== 'running') return false;
    const buffer = this.samples.get(key);
    if (!buffer) return false;

    const nowMs = globalThis.performance?.now?.() ?? Date.now();
    const minCd = KEY_COOLDOWN_MS[key] ?? 0;
    if (minCd > 0) {
      const prev = this.lastPlayedAt.get(key) ?? 0;
      if (nowMs - prev < minCd) return true;
    }
    if (this.activeSfxCount >= MAX_CONCURRENT_SFX) return true;
    this.lastPlayedAt.set(key, nowMs);

    const rate = pitchJitter > 0 ? baseRate * (1 + (Math.random() * 2 - 1) * pitchJitter) : baseRate;
    const gainJitter = pitchJitter > 0 ? 1 + (Math.random() * 2 - 1) * 0.06 : 1;
    const startAt = this.audio.currentTime + Math.max(0, delaySec);

    const source = this.audio.createBufferSource();
    const gain = this.audio.createGain();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(Math.max(0.5, Math.min(2.0, rate)), startAt);
    gain.gain.setValueAtTime(Math.max(0.01, volume * gainJitter), startAt);
    source.connect(gain);
    gain.connect(this.sfxGain ?? this.compressor ?? this.audio.destination);

    this.activeSfxCount += 1;
    source.onended = () => {
      this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
    };
    source.start(startAt);
    return true;
  }

  private impact(amount: number): void {
    this.tone(86, 0.16, 'triangle', 0.05 * amount);
    this.tone(54, 0.22, 'sine', 0.06 * amount, 0.03);
    this.playNoise(0.42, amount);
  }

  private createNoiseBuffer(audio: AudioContext): AudioBuffer {
    const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.6), audio.sampleRate);
    const channel = buffer.getChannelData(0);
    let seed = 0x12345678;
    for (let index = 0; index < channel.length; index += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const decay = 1 - index / channel.length;
      channel[index] = (((seed / 0xffffffff) * 2) - 1) * decay * decay;
    }
    return buffer;
  }

  private playNoise(duration: number, volume: number): void {
    if (this.muted || !this.audio || !this.noiseBuffer || this.audio.state !== 'running') return;
    const source = this.audio.createBufferSource();
    const filter = this.audio.createBiquadFilter();
    const gain = this.audio.createGain();
    const now = this.audio.currentTime;
    source.buffer = this.noiseBuffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520 + volume * 700, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + duration);
    gain.gain.setValueAtTime(Math.max(0.01, volume * 0.22), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain ?? this.audio.destination);
    source.start(now);
    source.stop(now + duration);
  }

  private scheduleTone(freq: number, duration: number, type: WaveType, volume: number, start: number): void {
    if (!this.audio || this.audio.state !== 'running') return;
    const osc = this.audio.createOscillator();
    const gain = this.audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain);
    gain.connect(this.sfxGain ?? this.audio.destination);
    osc.start(start);
    osc.stop(start + duration);
  }

  private tone(freq: number, duration: number, type: WaveType, volume: number, delay = 0): void {
    if (this.muted || !this.audio || this.audio.state !== 'running') return;
    this.scheduleTone(freq, duration, type, volume, this.audio.currentTime + delay);
  }
}
