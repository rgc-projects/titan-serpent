import type { GameEngine } from '../core/GameEngine';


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
  | 'orbital_detect_alarm'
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
  'orbital_detect_alarm',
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

export const VOICE_LIMITS = {
  gatling: [2, 110], missile: [2, 130], flame_laser: [2, 140], head_breath: [1, 320], impact: [4, 80],
  arc: [2, 180], support: [2, 400], pickup_merge: [2, 90], priority_alert: [4, 0],
} as const;
type Category = keyof typeof VOICE_LIMITS;
const CATEGORY: Record<SfxKey, Category> = {
  laser_small: 'gatling', laser_retro: 'missile', laser_heavy: 'flame_laser',
  thruster_fire: 'flame_laser', head_breath: 'head_breath', shield_pulse: 'support',
  explosion_heavy: 'impact', explosion_med: 'impact', impact_metal: 'impact',
  core_pickup: 'pickup_merge', core_hover_lock: 'pickup_merge', core_snap: 'pickup_merge',
  core_merge: 'pickup_merge', core_mix: 'pickup_merge', loot_coin: 'pickup_merge',
  ui_click: 'priority_alert', ui_upgrade: 'priority_alert', boost_ignite: 'priority_alert',
  alert_warn: 'priority_alert', orbital_detect_alarm: 'priority_alert', elite_alert: 'priority_alert', explosion_boss: 'priority_alert',
  boss_horn_helicarrier: 'priority_alert', boss_horn_kaiju: 'priority_alert',
};

export class VoiceBudget {
  private readonly active = new Map<Category, number>();
  private readonly last = new Map<Category, number>();

  reserve(category: Category, startMs: number): (() => void) | undefined {
    const [limit, cooldown] = VOICE_LIMITS[category];
    const count = this.active.get(category) ?? 0;
    if (count >= limit || (cooldown && startMs - (this.last.get(category) ?? -Infinity) < cooldown - 1e-6)) return;
    this.last.set(category, startMs);
    this.active.set(category, count + 1);
    return () => this.active.set(category, (this.active.get(category) ?? 1) - 1);
  }
}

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
  private orbitalGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private captureDest: MediaStreamAudioDestinationNode | null = null;
  private muted = false;
  private bgmVolumeScale = 1;
  private sfxVolumeScale = 1;
  private readonly samples = new Map<SfxKey, AudioBuffer>();
  private readonly bgmBuffers = new Map<BgmKey, AudioBuffer>();
  private readonly bgmInflight = new Set<BgmKey>();
  private readonly lastPlayedAt = new Map<SfxKey, number>();
  private readonly voices = new VoiceBudget();
  private readonly pauseReasons = new Set<'ad' | 'hidden' | 'host'>();
  private pendingReward: (() => void) | null = null;
  private samplesLoading = false;
  private bgmLoading = false;
  private sampleRetryCount = 0;
  private bgmRetryCount = 0;
  private watchdogLastWallMs = 0;
  private watchdogLastAudioTime = 0;
  private watchdogStallStrikes = 0;
  private watchdogLastHealMs = 0;
  private readonly isWebKit = typeof navigator !== 'undefined'
    && /AppleWebKit/i.test(navigator.userAgent ?? '')
    && !/Chrome|Chromium|Edg|OPR|CriOS|FxiOS/i.test(navigator.userAgent ?? '');
  private activeBgm: ActiveBgmTrack | null = null;
  private desiredBgm: BgmKey | null = null;
  private boostWasActive = false;
  private bossWasPresent = false;
  private bossIntroEndsAt = 0;
  private battlePaused = false;
  private currentBgmTargetVol = BGM_PLAY_VOLUME;
  private readonly orbitalSessions = new Map<number, {
    alert: Array<{ node: AudioNode; gain?: GainNode }>;
    suction: Array<{ node: AudioNode; gain?: GainNode }>;
    impacts: Array<Array<{ node: AudioNode; gain?: GainNode }>>;
  }>();
  private lastOrbitalHeadBlockAt = 0;
  private lastOrbitalBodyBlockAt = 0;
  private lastOrbitalOverloadAt = 0;
  private lastOrbitalBreachAt = 0;
  private lastOrbitalImpactMs = 0;
  private lastSegmentBreakAudioMs = 0;
  private sfxDuckUntil = 0;

  constructor(private readonly engine: GameEngine) {
    const alert = (key: SfxKey, rate: number, volume: number) =>
      this.playSfx(key, volume, rate, 0.012, 0, 'priority_alert');
    engine.events.on('poi:activated', ({ poi }) => alert('core_hover_lock', poi === 'core_vault' ? 0.83 : 1.15, 0.36));
    engine.events.on('poi:destroyed', ({ poi }) => alert('core_mix', poi === 'core_vault' ? 0.9 : 1.1, 0.42));
    engine.events.on('serpent:overdrive', () => alert('boost_ignite', 1.18, 0.46));
    engine.events.on('airdrop:quick_dock', () => alert('core_snap', 1.23, 0.4));
    engine.events.on('serpent:milestone', ({ length }) => alert('ui_upgrade', 0.82 + length / 500, 0.48));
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
      this.playSfx('core_merge', 0.86, pitch, 0.015, delay);
    });

    this.engine.events.on('core:mixed', (payload) => {
      const delay = Math.max(0, ((payload.chainDepth ?? 1) - 1) * 0.24);
      this.duckBgm(0.55);
      this.playSfx('core_mix', 0.82, 1.0, 0.02, delay);
    });

    this.engine.events.on('segment:ejected', () => {
      this.playSfx('explosion_heavy', 0.75, 1.06, 0.04);
    });

    this.engine.events.on('weapon:fired', (payload) => {
      // Keep passive periodic Green Repair ticks silent in battle (zero repetitive chime/piano fatigue!)
      if (payload.color === 'green') return;
      if (payload.color === 'blue') {
        this.playSfx('shield_pulse', 0.22, 1.18, 0.06, 0, 'arc');
        return;
      }
      const pickByColor: Record<string, [SfxKey, number, number, number]> = {
        red: ['laser_retro', 0.40, 0.96, 0.05],
        yellow: ['laser_small', 0.24, 0.98, 0.05],
        shield: ['shield_pulse', 0.18, 1.0, 0.04],
        orange: ['thruster_fire', 0.34, 1.0, 0.05],
        purple: ['laser_heavy', 0.42, 1.0, 0.04],
      };
      const [key, vol, rate, jitter] = pickByColor[payload.color] ?? pickByColor.red;
      this.playSfx(key, vol, rate, jitter);
    });

    this.engine.events.on('building:destroyed', () => {
      this.playSfx('explosion_heavy', 0.68, 0.98, 0.07);
    });

    this.engine.events.on('building:rammed', () => {
      this.playSfx('impact_metal', 0.48, 1.0, 0.08);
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
      const nowMs = globalThis.performance?.now?.() ?? Date.now();
      if (nowMs - this.lastSegmentBreakAudioMs < 80) return;
      this.lastSegmentBreakAudioMs = nowMs;
      const fromOrbital = nowMs - this.lastOrbitalImpactMs < 260;
      this.playSfx('impact_metal', 0.60, 0.78, 0.04);
      this.playSfx('explosion_med', fromOrbital ? 0.22 : 0.44, 0.86, 0.05, 0.03);
    });

    this.engine.events.on('segment:magnet_pull', () => {
      this.playSegmentMagnetPull();
    });

    this.engine.events.on('segment:reconnected', () => {
      this.playSegmentReconnect();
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
      this.playSfx('explosion_heavy', 0.72, 1.08, 0.05);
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
      this.playSfx(hornKey, 0.88, 1.0, 0.01);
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
      this.playSfx('alert_warn', 0.74, 1.14, 0.02);
    });

    this.engine.events.on('head:breath', () => {
      this.playSerpentBreathSfx();
    });

    // Phase 0 (t = 0.00s, early-warning center flash): high-pitched movie command-center radar detection siren!
    this.engine.events.on('orbital:lock', ({ isBarrage, salvoId }) => {
      this.playOrbitalDetectAlarm(isBarrage === true, salvoId);
    });

    // Phase 1 (t = 2.60s, ground reticles drop + full-width crimson hazard tapes): restore original deep red alert + capacitor hum!
    this.engine.events.on('orbital:acquire', ({ isBarrage, salvoId }) => {
      this.playOrbitalRedAlert(isBarrage === true, salvoId ?? 0);
    });

    this.engine.events.on('orbital:calibrate', ({ step, salvoId, salvoIndex }) => {
      this.playOrbitalCalibrateClick(step, salvoId ?? 0, salvoIndex ?? 0);
    });

    this.engine.events.on('orbital:implosion', ({ duration, salvoId, salvoIndex }) => {
      this.playOrbitalImplosion(duration, salvoId ?? 0, salvoIndex ?? 0);
    });

    this.engine.events.on('orbital:impact', ({ salvoId, salvoIndex, coreDestroyed, headKilled }) => {
      this.lastOrbitalImpactMs = globalThis.performance?.now?.() ?? Date.now();
      this.playOrbitalImpact(salvoId ?? 0, salvoIndex ?? 0);
      if (headKilled || coreDestroyed > 0) this.playOrbitalEventCue('breach');
    });

    this.engine.events.on('orbital:shield_block', ({ isHead, overloaded }) => {
      this.playOrbitalEventCue(isHead ? 'head_block' : 'body_block');
      if (overloaded) this.playOrbitalEventCue('overload');
    });

    this.engine.events.on('segment:shield_break', () => {
      this.playSfx('shield_pulse', 0.34, 0.78, 0.03, 0, 'support');
    });

    this.engine.events.on('run:gameover', () => this.stopOrbitalAudio());
    this.engine.events.on('run:started', () => this.stopOrbitalAudio());
  }

  private getOrCreateOrbitalSession(salvoId: number) {
    let sess = this.orbitalSessions.get(salvoId);
    if (!sess) {
      sess = { alert: [], suction: [], impacts: [] };
      this.orbitalSessions.set(salvoId, sess);
      if (this.orbitalSessions.size > 4) {
        const oldest = this.orbitalSessions.keys().next().value;
        if (oldest !== undefined && oldest !== salvoId) {
          this.fadeOutOrbitalGroup(this.orbitalSessions.get(oldest)?.alert ?? []);
          this.orbitalSessions.delete(oldest);
        }
      }
    }
    return sess;
  }

  private fadeOutOrbitalGroup(group: Array<{ node: AudioNode; gain?: GainNode }>): void {
    const now = this.audio?.currentTime ?? 0;
    for (const item of group) {
      try {
        if (item.gain && this.audio) {
          item.gain.gain.cancelScheduledValues(now);
          item.gain.gain.setTargetAtTime(0.0001, now, 0.012);
        }
        if ('stop' in item.node && typeof (item.node as OscillatorNode).stop === 'function') {
          (item.node as OscillatorNode).stop(now + 0.035);
        }
      } catch {
        // Ignore already-stopped nodes
      }
    }
    group.length = 0;
  }

  private stopOrbitalAudio(): void {
    for (const sess of this.orbitalSessions.values()) {
      this.fadeOutOrbitalGroup(sess.alert);
      this.fadeOutOrbitalGroup(sess.suction);
      for (const imp of sess.impacts) this.fadeOutOrbitalGroup(imp);
    }
    this.orbitalSessions.clear();
    if (this.audio && this.sfxGain && this.sfxDuckUntil > this.audio.currentTime) {
      const now = this.audio.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(0.92 * this.sfxVolumeScale, now, 0.04);
    }
    this.sfxDuckUntil = 0;
  }

  /** Brief ducking on non-priority combat SFX so strategic alerts & 140ms vacuum pause cut cleanly! */
  private duckCombatSfx(delaySec: number, holdSec = 0.16, recoverSec = 0.32, duckRatio = 0.42): void {
    if (!this.audio || !this.sfxGain || this.muted) return;
    const now = this.audio.currentTime;
    const start = now + Math.max(0, delaySec);
    if (start + holdSec <= this.sfxDuckUntil && duckRatio > 0.45) return;
    this.sfxDuckUntil = Math.max(this.sfxDuckUntil, start + holdSec + recoverSec);
    const base = Math.max(0.0001, 0.92 * this.sfxVolumeScale);
    const ducked = Math.max(0.0001, base * duckRatio);
    this.sfxGain.gain.cancelScheduledValues(start);
    this.sfxGain.gain.setValueAtTime(base, start);
    this.sfxGain.gain.linearRampToValueAtTime(ducked, start + 0.025);
    this.sfxGain.gain.setValueAtTime(ducked, start + holdSec);
    this.sfxGain.gain.linearRampToValueAtTime(base, start + holdSec + recoverSec);
  }

  /** Helper for clean click-free procedural Web Audio voices routed into a bus node (never bypassing limiter!). */
  private playSynthTone(
    type: OscillatorType,
    fStart: number,
    fEnd: number,
    filterFreq: number,
    filterQ: number,
    attackSec: number,
    holdSec: number,
    decaySec: number,
    peakGain: number,
    dest: AudioNode | null,
    delaySec = 0,
    filterType: BiquadFilterType = 'lowpass',
    group?: Array<{ node: AudioNode; gain?: GainNode }>,
  ): void {
    if (!this.audio || !dest || this.muted || this.audio.state !== 'running' || this.sfxVolumeScale <= 0.001) return;
    const ctx = this.audio;
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t0 + attackSec + holdSec + decaySec);
    }
    filt.type = filterType;
    filt.frequency.setValueAtTime(filterFreq, t0);
    filt.Q.setValueAtTime(filterQ, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), t0 + attackSec);
    if (holdSec > 0.001) gain.gain.setValueAtTime(Math.max(0.0002, peakGain), t0 + attackSec + holdSec);
    const tEnd = t0 + attackSec + holdSec + decaySec;
    gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(dest);
    osc.start(t0);
    osc.stop(tEnd + 0.015);
    group?.push({ node: osc, gain });
  }

  /** Pure sampled magnetic pull sound (zero synthetic beep!) as severed spine pulls back. */
  playSegmentMagnetPull(): void {
    this.playSfx('core_hover_lock', 0.38, 1.14, 0.02, 0, 'pickup_merge');
  }

  /** Pure sampled heavy KA-CHUNK snap when severed spine locks back together. */
  playSegmentReconnect(): void {
    this.playSfx('core_snap', 0.68, 0.92, 0.02, 0, 'pickup_merge');
    this.playSfx('impact_metal', 0.36, 1.15, 0.03, 0.02);
  }

  /** Dev-only: taps final mixed master bus (BGM + SFX + Orbital) into a MediaStream for lossless trailer recording. */
  getCaptureAudioStream(): MediaStream | null {
    if (!import.meta.env.DEV) return null;
    this.unlock();
    if (!this.audio || !this.masterGain || typeof this.audio.createMediaStreamDestination !== 'function') return null;
    if (!this.captureDest) {
      this.captureDest = this.audio.createMediaStreamDestination();
      this.masterGain.connect(this.captureDest);
    }
    return this.captureDest.stream;
  }

  /** Lab Soundboard preview helpers for composite cues. */
  previewOrbitalDetectAlarm(): void {
    this.unlock();
    this.playOrbitalDetectAlarm(true);
  }

  previewOrbitalTripleAlert(): void {
    this.unlock();
    this.playOrbitalRedAlert(true, 999);
  }

  previewSegmentSever(): void {
    this.unlock();
    this.lastPlayedAt.delete('impact_metal');
    this.lastPlayedAt.delete('explosion_med');
    this.playSfx('impact_metal', 0.60, 0.78, 0.02);
    this.playSfx('explosion_med', 0.44, 0.86, 0.02, 0.03);
  }

  previewSegmentReconnect(): void {
    this.unlock();
    this.lastPlayedAt.delete('core_hover_lock');
    this.lastPlayedAt.delete('core_snap');
    this.playSegmentMagnetPull();
    this.playSfx('core_snap', 0.68, 0.92, 0.02, 0.24, 'pickup_merge');
    this.playSfx('impact_metal', 0.36, 1.15, 0.02, 0.26);
  }

  /** Dedicated split orbital shield/breach SFX so head perfect-block NEVER gets eaten by body cooldowns! */
  private playOrbitalEventCue(kind: 'head_block' | 'body_block' | 'overload' | 'breach'): void {
    const nowMs = performance.now();
    if (kind === 'head_block') {
      if (nowMs - this.lastOrbitalHeadBlockAt < 250) return;
      this.lastOrbitalHeadBlockAt = nowMs;
      this.playSfx('shield_pulse', 0.72, 1.16, 0.015, 0, 'priority_alert');
    } else if (kind === 'body_block') {
      if (nowMs - this.lastOrbitalBodyBlockAt < 180) return;
      this.lastOrbitalBodyBlockAt = nowMs;
      this.playSfx('shield_pulse', 0.44, 1.04, 0.02, 0, 'priority_alert');
    } else if (kind === 'overload') {
      if (nowMs - this.lastOrbitalOverloadAt < 220) return;
      this.lastOrbitalOverloadAt = nowMs;
      this.playSfx('core_snap', 0.48, 0.68, 0.02, 0.04, 'priority_alert');
    } else {
      if (nowMs - this.lastOrbitalBreachAt < 350) return;
      this.lastOrbitalBreachAt = nowMs;
      this.playSfx('explosion_heavy', 0.62, 0.72, 0.02, 0, 'priority_alert');
    }
  }

  private lastOrbitalClickAt = 0;

  /** Lead beam plays 3 ascending radar calibration clicks + lock; secondary beams play subtle -6dB lock clicks only! */
  private playOrbitalCalibrateClick(step: number, _salvoId = 0, salvoIndex = 0): void {
    if (!this.audio || !this.orbitalGain || this.muted || this.audio.state !== 'running' || this.sfxVolumeScale <= 0.001) return;
    if (salvoIndex > 0 && step < 4) return;
    const now = this.audio.currentTime;
    if (now - this.lastOrbitalClickAt < 0.09) return;
    this.lastOrbitalClickAt = now;
    const ctx = this.audio;
    const out = this.orbitalGain;

    const freqs = [440, 523.25, 622.25, 784];
    const baseFreq = freqs[Math.max(0, Math.min(freqs.length - 1, step - 1))];
    const pips = step >= 4 && salvoIndex === 0 ? [0, 0.075] : [0];
    const volScale = salvoIndex > 0 ? 0.50 : 1.0;
    for (const off of pips) {
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now + off);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.96, now + off + 0.07);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1400, now + off);
      gain.gain.setValueAtTime(0.0001, now + off);
      gain.gain.linearRampToValueAtTime((step >= 4 ? 0.17 : 0.13) * volScale, now + off + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.085);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(out);
      osc.start(now + off);
      osc.stop(now + off + 0.095);
    }
  }

  /**
   * High-pitched cinema military/command-center early-warning alarm played when inbound orbital strike is detected:
   * - Unified 2 rising siren cycles (~2.05s single / ~1.97s barrage) locked cleanly to the center military plate's
   *   display & fade-out window so the plate NEVER disappears while the 2nd wail is still playing!
   */
  private playOrbitalDetectAlarm(isBarrage = false, salvoId = 0): void {
    this.duckBgm(isBarrage ? 2.05 : 2.00);
    this.duckCombatSfx(0, 1.55, 0.28, isBarrage ? 0.66 : 0.68);
    this.playSfx(
      'orbital_detect_alarm',
      isBarrage ? 0.56 : 0.50,
      isBarrage ? 1.04 : 1.00,
      0.004,
      0,
      'priority_alert', undefined, 0, salvoId,
    );
  }

  /**
   * Supreme Red Alert (original untouched version): plays iconic real sampled `alert_warn` ONCE cleanly
   * alongside the original warm 3-pulse low-end swell & orbital capacitor hum!
   */
  private playOrbitalRedAlert(isBarrage = false, salvoId = 0): void {
    const sess = this.getOrCreateOrbitalSession(salvoId);
    this.fadeOutOrbitalGroup(sess.alert);
    this.duckBgm(isBarrage ? 5.2 : 4.8);
    this.duckCombatSfx(0, 1.45, 0.28, 0.60);
    const baseRate = isBarrage ? 0.80 : 0.84;
    this.playSfx('alert_warn', isBarrage ? 0.76 : 0.70, baseRate, 0.005, 0.00, 'priority_alert', undefined, 0, salvoId);
    if (!this.audio || !this.orbitalGain || this.muted || this.audio.state !== 'running' || this.sfxVolumeScale <= 0.001) return;

    const ctx = this.audio;
    const now = ctx.currentTime;
    const out = this.orbitalGain;

    const offsets = [0.02, 0.78, 1.54];
    for (const offset of offsets) {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      oscA.type = 'sawtooth';
      oscB.type = 'triangle';
      const fHi = isBarrage ? 174.6 : 196;
      oscA.frequency.setValueAtTime(fHi, now + offset);
      oscA.frequency.exponentialRampToValueAtTime(fHi * 0.75, now + offset + 0.44);
      oscB.frequency.setValueAtTime(fHi * 0.5, now + offset);
      oscB.frequency.exponentialRampToValueAtTime(fHi * 0.375, now + offset + 0.44);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(740, now + offset);
      filt.frequency.exponentialRampToValueAtTime(320, now + offset + 0.48);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(isBarrage ? 0.24 : 0.20, now + offset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.52);
      oscA.connect(filt);
      oscB.connect(filt);
      filt.connect(gain);
      gain.connect(out);
      oscA.start(now + offset);
      oscB.start(now + offset);
      oscA.stop(now + offset + 0.56);
      oscB.stop(now + offset + 0.56);
      sess.alert.push({ node: oscA, gain }, { node: oscB, gain });
    }

    // Continuous warm orbital capacitor hum across pre-implosion window
    const hum = ctx.createOscillator();
    const humFilt = ctx.createBiquadFilter();
    const humGain = ctx.createGain();
    hum.type = 'triangle';
    hum.frequency.setValueAtTime(98, now + 0.45);
    hum.frequency.exponentialRampToValueAtTime(280, now + 4.25);
    humFilt.type = 'lowpass';
    humFilt.frequency.setValueAtTime(380, now + 0.45);
    humFilt.frequency.exponentialRampToValueAtTime(1020, now + 4.25);
    humGain.gain.setValueAtTime(0.0001, now + 0.45);
    humGain.gain.linearRampToValueAtTime(0.11, now + 3.75);
    humGain.gain.linearRampToValueAtTime(0.0001, now + 4.28);
    hum.connect(humFilt);
    humFilt.connect(humGain);
    humGain.connect(out);
    hum.start(now + 0.45);
    hum.stop(now + 4.32);
    sess.alert.push({ node: hum, gain: humGain });
  }

  /** Lead beam plays full vacuum suction + 140ms pre-impact combat bus ducking; secondary beams play subtle chime! */
  private playOrbitalImplosion(duration = 0.85, salvoId = 0, salvoIndex = 0): void {
    const sess = this.getOrCreateOrbitalSession(salvoId);
    if (salvoIndex > 0) {
      this.playOrbitalCalibrateClick(4, salvoId, salvoIndex);
      return;
    }
    this.fadeOutOrbitalGroup(sess.alert);
    this.fadeOutOrbitalGroup(sess.suction);
    this.duckBgm(duration + 1.3);
    const sweepEnd = Math.max(0.22, duration - 0.14);
    this.duckCombatSfx(sweepEnd, 0.16, 0.32, 0.42);
    if (!this.audio || !this.orbitalGain || this.muted || this.audio.state !== 'running' || this.sfxVolumeScale <= 0.001) return;
    const ctx = this.audio;
    const now = ctx.currentTime;
    const out = this.orbitalGain;

    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + sweepEnd);
    filt.type = 'lowpass';
    filt.Q.setValueAtTime(3.0, now);
    filt.frequency.setValueAtTime(1320, now);
    filt.frequency.exponentialRampToValueAtTime(180, now + sweepEnd);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + sweepEnd * 0.72);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + sweepEnd);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + sweepEnd + 0.02);
    sess.suction.push({ node: osc, gain });
  }

  /** Independent per-beam orbital impact (max 2 concurrent low-frequency tails — NEVER cuts off sibling impacts!) */
  private playOrbitalImpact(salvoId = 0, salvoIndex = 0): void {
    const sess = this.getOrCreateOrbitalSession(salvoId);
    if (salvoIndex === 0) {
      this.fadeOutOrbitalGroup(sess.suction);
    }
    this.duckBgm(1.6);
    const punchScale = salvoIndex === 0 ? 1.0 : 0.78;
    this.playSfx('explosion_boss', 0.88 * punchScale, 0.86 + salvoIndex * 0.04, 0.01, 0, 'priority_alert');
    if (!this.audio || !this.orbitalGain || this.muted || this.audio.state !== 'running' || this.sfxVolumeScale <= 0.001) return;

    while (sess.impacts.length >= 2) {
      const oldest = sess.impacts.shift();
      if (oldest) this.fadeOutOrbitalGroup(oldest);
    }

    const ctx = this.audio;
    const now = ctx.currentTime;
    const out = this.orbitalGain;

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(96 + salvoIndex * 4, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.78);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.48 * punchScale, now + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.88);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.92);

    const roar = ctx.createOscillator();
    const roarFilt = ctx.createBiquadFilter();
    const roarGain = ctx.createGain();
    roar.type = 'sawtooth';
    roar.frequency.setValueAtTime(132 + salvoIndex * 8, now);
    roar.frequency.exponentialRampToValueAtTime(48, now + 0.68);
    roarFilt.type = 'lowpass';
    roarFilt.frequency.setValueAtTime(880, now);
    roarFilt.frequency.exponentialRampToValueAtTime(220, now + 0.78);
    roarGain.gain.setValueAtTime(0.0001, now);
    roarGain.gain.linearRampToValueAtTime(0.20 * punchScale, now + 0.02);
    roarGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.84);
    roar.connect(roarFilt);
    roarFilt.connect(roarGain);
    roarGain.connect(out);
    roar.start(now);
    roar.stop(now + 0.88);

    sess.impacts.push([{ node: sub, gain: subGain }, { node: roar, gain: roarGain }]);
  }

  get isMuted(): boolean { return this.muted; }
  get bgmVolume(): number { return this.bgmVolumeScale; }
  get sfxVolume(): number { return this.sfxVolumeScale; }

  setBgmVolume(vol: number): void {
    this.bgmVolumeScale = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
    if (this.bgmGain && this.audio) {
      const now = this.audio.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(this.currentBgmTargetVol * this.bgmVolumeScale * (this.battlePaused ? 0.45 : 1), now, 0.05);
    }
    if (this.bgmVolumeScale <= 0.001) this.stopBgm(0.12);
  }

  setSfxVolume(vol: number): void {
    this.sfxVolumeScale = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
    if (this.audio) {
      const now = this.audio.currentTime;
      if (this.sfxGain) {
        this.sfxGain.gain.cancelScheduledValues(now);
        this.sfxGain.gain.setTargetAtTime(0.92 * this.sfxVolumeScale, now, 0.04);
      }
      if (this.orbitalGain) {
        this.orbitalGain.gain.cancelScheduledValues(now);
        this.orbitalGain.gain.setTargetAtTime(0.90 * this.sfxVolumeScale, now, 0.04);
      }
    }
  }

  suspend(reason: 'ad' | 'hidden' | 'host' = 'host'): void {
    this.pauseReasons.add(reason);
    this.watchdogStallStrikes = 0;
    if (this.audio && this.audio.state === 'running' && typeof this.audio.suspend === 'function') {
      void this.audio.suspend().catch(() => {});
    }
  }

  resume(reason: 'ad' | 'hidden' | 'host' = 'host'): void {
    this.pauseReasons.delete(reason);
    if (this.pauseReasons.size > 0) return;
    if (this.audio && typeof this.audio.resume === 'function') {
      const st = this.audio.state as string;
      if (st === 'suspended' || st === 'interrupted') {
        this.configureAudioSession();
        void this.audio.resume().catch(() => {});
      }
    }
  }

  get isExplicitlyPaused(): boolean {
    return this.pauseReasons.size > 0;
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

  private configureAudioSession(): void {
    try {
      const nav = globalThis.navigator as (Navigator & { audioSession?: { type: string } }) | undefined;
      if (nav?.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // Ignore environments without navigator.audioSession
    }
  }

  unlock(): void {
    this.configureAudioSession();
    if (!this.audio) {
      const host = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
        wx?: { createWebAudioContext?: () => AudioContext };
      };
      // Prefer standard Web AudioContext in WebView / TapTap H5 (TapTap containers may also inject `window.wx`!).
      // Only fall back to `wx.createWebAudioContext()` in pure DOM-less MiniGame runtimes.
      const Ctor = host.AudioContext ?? host.webkitAudioContext;
      if (Ctor) {
        try {
          this.audio = new Ctor();
        } catch {
          this.audio = null;
        }
      }
      if (!this.audio && host.wx?.createWebAudioContext) {
        try {
          this.audio = host.wx.createWebAudioContext();
        } catch {
          this.audio = null;
        }
      }
      if (this.audio) {
        this.setupBusGraph(this.audio);
        const ctx = this.audio;
        if (typeof ctx.addEventListener === 'function') {
          ctx.addEventListener('statechange', () => {
            const st = ctx.state as string;
            const visible = typeof document === 'undefined' || !document.hidden;
            // NEVER auto-resume while explicitly paused (e.g. rewarded ad playing or app hidden)!
            if (visible && !this.muted && this.pauseReasons.size === 0 && (st === 'interrupted' || st === 'suspended') && typeof ctx.resume === 'function') {
              this.configureAudioSession();
              void ctx.resume().catch(() => {});
            }
          });
        }
      }
    } else if (this.pauseReasons.size === 0) {
      const st = this.audio.state as string;
      if ((st === 'suspended' || st === 'interrupted') && typeof this.audio.resume === 'function') {
        void this.audio.resume().catch(() => {});
      }
    }
    if (this.audio && !this.samplesLoading && this.samples.size < SFX_KEYS.length && this.sampleRetryCount < 3) {
      this.samplesLoading = true;
      void this.preloadSamples(this.audio);
    }
    if (this.audio && !this.bgmLoading && this.bgmBuffers.size < BGM_KEYS.length && this.bgmRetryCount < 3) {
      this.bgmLoading = true;
      void this.preloadBgm(this.audio);
    }
  }

  playClick(): void {
    this.playSfx('ui_click', 0.52, 1.0, 0.03);
  }

  // The SDK closes an ad synchronously, but AudioContext.resume() completes later.
  // Hold at most one reward cue. Never queue combat SFX while the app is hidden.
  private rewardCue(play: () => void): void {
    if (!this.audio || this.muted || this.sfxVolumeScale <= 0.001) return;
    if (this.audio.state === 'running' && !this.isExplicitlyPaused) play();
    else this.pendingReward = play;
  }

  playUpgrade(): void {
    this.rewardCue(() => this.playSfx('ui_upgrade', 0.72, 1.0, 0.02));
  }

  playCorePickup(): void {
    this.playSfx('core_pickup', 0.56, 1.0, 0.03);
  }

  playCoreHover(kind: 'insert' | 'mix' | 'upgrade' | 'chain' | 'sell' = 'insert'): void {
    const pitch = kind === 'chain' ? 1.12 : kind === 'upgrade' ? 1.08 : kind === 'mix' ? 1.04 : kind === 'sell' ? 0.88 : 0.96;
    this.playSfx('core_hover_lock', 0.34, pitch, 0.015);
  }

  playCoreSnap(): void {
    this.playSfx('core_snap', 0.82, 1.0, 0.03);
  }

  playCoreMix(): void {
    this.playSfx('core_mix', 0.84, 1.0, 0.02);
  }

  playCoreMerge(tier: 1 | 2 | 3 = 2, chainDepth = 1): void {
    const pitch = 1 + (tier - 1) * 0.08 + Math.max(0, chainDepth - 1) * 0.06;
    this.playSfx('core_merge', 0.88, pitch, 0.015);
  }

  playRollCore(isRare = false): void {
    this.rewardCue(() => this.playSfx(isRare ? 'ui_upgrade' : 'core_pickup', isRare ? 0.74 : 0.62, isRare ? 1.08 : 1.12, 0.02));
  }

  playCoinRefund(): void {
    this.playSfx('loot_coin', 0.56, 1.08, 0.02);
  }

  previewSfx(key: SfxKey): void {
    this.unlock();
    this.lastPlayedAt.delete(key);
    this.playSfx(key, 0.78, 1.0, 0);
  }

  dispose(): void {
    this.pendingReward = null;
    this.muted = true;
    this.stopOrbitalAudio();
    this.stopBgm(0);
    const ctx = this.audio;
    this.audio = null;
    this.compressor = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.orbitalGain = null;
    this.bgmGain = null;
    this.battlePaused = false;
    this.samples.clear();
    this.bgmBuffers.clear();
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }

  updateBgm(engine: GameEngine): void {
    if (this.pendingReward && this.audio?.state === 'running' && !this.isExplicitlyPaused) {
      const play = this.pendingReward;
      this.pendingReward = null;
      play();
    }
    if (engine.serpent.isBoosting && !this.boostWasActive && engine.phase === 'playing') {
      this.playSfx('boost_ignite', 0.68, 1.0, 0.03);
    }
    this.boostWasActive = engine.serpent.isBoosting;

    if (!this.audio) return;
    const paused = engine.phase === 'paused';
    if (paused !== this.battlePaused) {
      this.battlePaused = paused;
      if (paused) this.stopOrbitalAudio();
      const gain = this.bgmGain?.gain;
      if (gain && (paused || engine.phase === 'playing')) {
        const now = this.audio.currentTime;
        const current = gain.value;
        // Drop any queued duck release before ramping from the actual mix level.
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(current, now);
        gain.linearRampToValueAtTime(this.currentBgmTargetVol * this.bgmVolumeScale * (paused ? 0.45 : 1),
          now + (paused ? 0.18 : 0.28));
      }
    }
    if (paused) return;
    if (this.muted || this.bgmVolumeScale <= 0.001 || engine.phase === 'gameover') {
      this.desiredBgm = null;
      this.bossWasPresent = false;
      this.bossIntroEndsAt = 0;
      if (this.activeBgm) this.stopBgm(0.35);
      return;
    }
    // Preserve active BGM node across transient suspend/interrupted/ad pauses so playback resumes seamlessly!
    if (this.pauseReasons.size > 0 || this.audio.state !== 'running') {
      this.watchdogLastWallMs = 0;
      this.watchdogStallStrikes = 0;
      return;
    }

    // Lenient audio clock watchdog for mobile WebViews whose AudioContext reports 'running' while frozen
    const nowWall = Date.now();
    const curAudioTime = this.audio.currentTime;
    if (this.activeBgm && this.watchdogLastWallMs > 0) {
      if (nowWall - this.watchdogLastWallMs >= 3000) {
        if (curAudioTime - this.watchdogLastAudioTime < 0.005) {
          this.watchdogStallStrikes += 1;
          if (this.watchdogStallStrikes >= 2 && nowWall - this.watchdogLastHealMs >= 15_000) {
            this.watchdogStallStrikes = 0;
            this.watchdogLastHealMs = nowWall;
            const ctx = this.audio;
            if (typeof ctx.suspend === 'function' && typeof ctx.resume === 'function') {
              void ctx.suspend().catch(() => {}).then(() => {
                if (this.pauseReasons.size === 0 && this.audio === ctx) {
                  this.configureAudioSession();
                  void ctx.resume().catch(() => {});
                }
              });
            }
          }
        } else {
          this.watchdogStallStrikes = 0;
        }
        this.watchdogLastWallMs = nowWall;
        this.watchdogLastAudioTime = curAudioTime;
      }
    } else if (this.activeBgm) {
      this.watchdogLastWallMs = nowWall;
      this.watchdogLastAudioTime = curAudioTime;
    }

    const now = this.audio.currentTime;
    const isMenu = engine.phase === 'title' || engine.phase === 'district_clear';
    const wantVol = isMenu ? BGM_MENU_VOLUME : BGM_PLAY_VOLUME;
    if (this.bgmGain && Math.abs(this.currentBgmTargetVol - wantVol) > 0.01) {
      this.currentBgmTargetVol = wantVol;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(wantVol * this.bgmVolumeScale, now, 0.22);
    }

    if (isMenu) {
      this.bossWasPresent = false;
      this.bossIntroEndsAt = 0;
      const target: BgmKey = 'bgm_title';
      this.desiredBgm = target;
      if (this.activeBgm?.key === target) return;
      const buf = this.bgmBuffers.get(target);
      if (!buf) {
        this.ensureBgmLoaded(target);
        return;
      }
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
        this.ensureBgmLoaded('bgm_boss_intro');
      }
      if (this.activeBgm?.key === 'bgm_boss_intro' && now < this.bossIntroEndsAt) {
        return;
      }
      const target: BgmKey = 'bgm_boss';
      this.desiredBgm = target;
      if (this.activeBgm?.key === target) return;
      const buf = this.bgmBuffers.get(target);
      if (!buf) {
        this.ensureBgmLoaded(target);
        return;
      }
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
    if (!buf) {
      this.ensureBgmLoaded(target);
      return;
    }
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

    const orbital = audio.createGain();
    orbital.gain.setValueAtTime(0.90 * this.sfxVolumeScale, audio.currentTime);

    const bgm = audio.createGain();
    bgm.gain.setValueAtTime(BGM_PLAY_VOLUME * this.bgmVolumeScale, audio.currentTime);

    sfx.connect(comp);
    orbital.connect(comp);
    bgm.connect(comp);
    // Bound transient peaks during compressor attack, including simultaneous alerts.
    if (typeof audio.createWaveShaper === 'function') {
      const limiter = audio.createWaveShaper();
      limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => 0.94 * Math.tanh((i - 512) / 480));
      limiter.oversample = 'none';
      comp.connect(limiter);
      limiter.connect(master);
    } else comp.connect(master);
    master.connect(audio.destination);
    if (import.meta.env.DEV && this.captureDest) {
      try { master.connect(this.captureDest); } catch { /* ignore */ }
    }

    this.compressor = comp;
    this.masterGain = master;
    this.sfxGain = sfx;
    this.orbitalGain = orbital;
    this.bgmGain = bgm;
  }

  private duckBgm(durationSec: number): void {
    if (this.battlePaused || this.engine.phase === 'paused' || !this.audio || !this.bgmGain || this.muted || this.bgmVolumeScale <= 0.001) return;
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

  /**
   * Cross-platform binary audio loader:
   * 1. In WebView / TapTap H5 (where `window.wx` may also be injected by the host!), try standard `fetch` first.
   * 2. Fall back to `XMLHttpRequest('arraybuffer')` for custom WebView/local schemes where `fetch` blocks relative URLs.
   * 3. Fall back to WeChat MiniGame `wx.getFileSystemManager().readFile` for pure DOM-less MiniGame runtimes.
   */
  private async readAudioBytes(relPath: string): Promise<ArrayBuffer | null> {
    if (typeof fetch === 'function') {
      try {
        const res = await fetch(relPath);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf && buf.byteLength > 0) return buf;
        }
      } catch {
        // Fall through to XHR / wx.getFileSystemManager
      }
    }

    if (typeof XMLHttpRequest === 'function') {
      const xhrBuf = await new Promise<ArrayBuffer | null>((resolve) => {
        try {
          const xhr = new XMLHttpRequest();
          xhr.open('GET', relPath, true);
          xhr.responseType = 'arraybuffer';
          xhr.onload = () => {
            if ((xhr.status === 200 || xhr.status === 0) && xhr.response instanceof ArrayBuffer && xhr.response.byteLength > 0) {
              resolve(xhr.response);
            } else {
              resolve(null);
            }
          };
          xhr.onerror = () => resolve(null);
          xhr.send();
        } catch {
          resolve(null);
        }
      });
      if (xhrBuf) return xhrBuf;
    }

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
            success: (res) => resolve(res.data instanceof ArrayBuffer && res.data.byteLength > 0 ? res.data : null),
            fail: () => resolve(null),
          });
        } catch {
          resolve(null);
        }
      });
    }
    return null;
  }

  private decodeAudioBuffer(audio: AudioContext, raw: ArrayBuffer): Promise<AudioBuffer> {
    const copy = raw.slice(0);
    return new Promise<AudioBuffer>((resolve, reject) => {
      try {
        const maybePromise = audio.decodeAudioData(
          copy,
          (decoded) => resolve(decoded),
          (err) => reject(err ?? new Error('decodeAudioData failed')),
        );
        if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).then === 'function') {
          (maybePromise as Promise<AudioBuffer>).then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  private yieldMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async loadSingleBgm(audio: AudioContext, key: BgmKey): Promise<void> {
    if (this.bgmBuffers.has(key) || this.bgmInflight.has(key)) return;
    this.bgmInflight.add(key);
    try {
      const arr = await this.readAudioBytes(`./audio/${key}.mp3${AUDIO_QUERY}`);
      if (!arr || this.audio !== audio) return;
      const decoded = await this.decodeAudioBuffer(audio, arr);
      if (this.audio !== audio) return;
      this.bgmBuffers.set(key, decoded);
      if (this.engine.phase !== 'paused' && this.desiredBgm === key && this.activeBgm?.key !== key && !this.muted && this.pauseReasons.size === 0 && this.bgmVolumeScale > 0.001 && this.audio?.state === 'running') {
        this.crossfadeToBgm(key, decoded, 0.5, key !== 'bgm_boss_intro');
      }
    } catch (err) {
      if (import.meta.env.DEV) console.warn(`[SoundEngine] Failed to load BGM ${key}:`, err);
    } finally {
      this.bgmInflight.delete(key);
    }
  }

  private ensureBgmLoaded(key: BgmKey): void {
    if (!this.audio || this.bgmBuffers.has(key) || this.bgmInflight.has(key)) return;
    void this.loadSingleBgm(this.audio, key);
  }

  private async preloadSamples(audio: AudioContext): Promise<void> {
    // Staggered concurrency=2 decoding prevents 24 simultaneous MP3 decodes from choking mobile audio threads!
    const priorityOrder: SfxKey[] = [
      'ui_click', 'ui_upgrade', 'core_pickup', 'core_snap', 'core_merge', 'core_mix',
      'laser_small', 'laser_heavy', 'laser_retro', 'thruster_fire', 'shield_pulse',
      'explosion_med', 'explosion_heavy', 'impact_metal', 'loot_coin', 'boost_ignite',
      ...SFX_KEYS,
    ];
    const queue = Array.from(new Set(priorityOrder)).filter((k) => !this.samples.has(k));
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length && this.audio === audio) {
        const key = queue[cursor++]!;
        if (this.samples.has(key)) continue;
        try {
          const arr = await this.readAudioBytes(`./audio/${key}.mp3${AUDIO_QUERY}`);
          if (!arr || this.audio !== audio) continue;
          const decoded = await this.decodeAudioBuffer(audio, arr);
          if (this.audio === audio) this.samples.set(key, decoded);
        } catch (err) {
          if (import.meta.env.DEV) console.warn(`[SoundEngine] Failed to load SFX ${key}:`, err);
        }
        await this.yieldMs(16);
      }
    };
    try {
      await Promise.all([worker(), worker()]);
    } finally {
      this.samplesLoading = false;
      if (this.samples.size < SFX_KEYS.length) this.sampleRetryCount += 1;
    }
  }

  private async preloadBgm(audio: AudioContext): Promise<void> {
    // Decode ONLY currently needed BGM first (strictly serial, 1 at a time!) so 54 MiB of BGM PCM never spikes mobile memory/CPU
    const theme = this.engine.trialThemeId ?? this.engine.themeId;
    const activeThemeBgm: BgmKey = theme === 'cyber'
      ? 'bgm_cyber'
      : theme === 'alien'
        ? 'bgm_alien'
        : 'bgm_industrial';
    const ordered: BgmKey[] = Array.from(new Set<BgmKey>([
      'bgm_title',
      activeThemeBgm,
      'bgm_boss_intro',
      'bgm_boss',
      ...BGM_KEYS,
    ]));
    try {
      for (let i = 0; i < ordered.length; i += 1) {
        if (this.audio !== audio) break;
        const key = ordered[i]!;
        await this.loadSingleBgm(audio, key);
        // Yield generously after initial title+active theme so combat BGM stays rock-solid
        await this.yieldMs(i < 2 ? 40 : 180);
      }
    } finally {
      this.bgmLoading = false;
      if (this.bgmBuffers.size < BGM_KEYS.length) this.bgmRetryCount += 1;
    }
  }

  /** Instant kill-switch to revert all per-serpent head-breath DSP back to 100% raw original buffer */
  serpentBreathShaping = true;

  /**
   * Dedicated priority Head-Ultimate audio player:
   * - Never starved by ordinary flame/laser weapons (uses its own `head_breath` VoiceBudget lane)
   * - #1 Industrial stays 100% original reference sample
   * - #2 Cyber & #3 Alien apply conservative, non-resonant warm lowpass + gentle amplitude envelope (<= 1.0x loudness)
   */
  private playSerpentBreathSfx(): void {
    const skin = this.engine.activeSerpent;
    if (!this.serpentBreathShaping || skin === 'industrial') {
      this.playSfx('head_breath', 0.66, 1.0, 0.04, 0, 'head_breath');
      return;
    }
    const audio = this.audio;
    if (this.muted || this.sfxVolumeScale <= 0.001 || !audio || audio.state !== 'running') return;
    const buffer = this.samples.get('head_breath');
    if (!buffer || typeof audio.createBiquadFilter !== 'function') {
      this.playSfx('head_breath', 0.64, skin === 'alien' ? 0.94 : 0.99, 0.02, 0, 'head_breath');
      return;
    }

    const start = audio.currentTime;
    const ms = start * 1000;
    if (ms - (this.lastPlayedAt.get('head_breath') ?? -Infinity) < (KEY_COOLDOWN_MS.head_breath ?? 0)) return;
    const release = this.voices.reserve('head_breath', ms);
    if (!release) return;
    this.lastPlayedAt.set('head_breath', ms);

    const src = audio.createBufferSource();
    src.buffer = buffer;
    const rate = skin === 'alien'
      ? 0.94 * (1 + (Math.random() * 2 - 1) * 0.02)
      : 0.99 * (1 + (Math.random() * 2 - 1) * 0.015);
    src.playbackRate.setValueAtTime(rate, start);

    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(0.7, start);
    filter.frequency.setValueAtTime(skin === 'alien' ? 3200 : 4200, start);

    const gain = audio.createGain();
    const dur = Math.max(0.4, buffer.duration / rate);
    if (skin === 'cyber') {
      // Steady high-energy ion release: crisp 50ms rise -> calm steady sustain -> smooth release
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.62, start + 0.05);
      gain.gain.setValueAtTime(0.60, start + Math.max(0.12, dur - 0.22));
      gain.gain.linearRampToValueAtTime(0.001, start + dur);
    } else {
      // Alien organic bio-surge: 90ms soft swell -> gentle shallow organic pulse -> warm decay
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.62, start + 0.09);
      gain.gain.linearRampToValueAtTime(0.51, start + 0.24);
      gain.gain.linearRampToValueAtTime(0.60, start + 0.40);
      gain.gain.linearRampToValueAtTime(0.49, start + 0.58);
      gain.gain.linearRampToValueAtTime(0.001, start + dur);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain ?? this.compressor ?? audio.destination);
    src.onended = release;
    src.start(start);
  }

  private playSfx(
    key: SfxKey,
    volume = 0.55,
    baseRate = 1,
    pitchJitter = 0,
    delaySec = 0,
    category = CATEGORY[key],
    maxDurationSec?: number,
    fadeOutSec = 0,
    orbitalSalvo?: number,
  ): void {
    const audio = this.audio;
    if (this.muted || this.sfxVolumeScale <= 0.001 || !audio || audio.state !== 'running') return;
    const lookahead = this.isWebKit ? 0.005 : 0;
    const start = audio.currentTime + Math.max(lookahead, delaySec);
    const ms = start * 1000;
    if (category !== 'arc' && ms - (this.lastPlayedAt.get(key) ?? -Infinity) < (KEY_COOLDOWN_MS[key] ?? 0)) return;
    const release = this.voices.reserve(category, ms);
    if (!release) return;
    if (category !== 'arc') this.lastPlayedAt.set(key, ms);
    const buffer = this.samples.get(key);
    const gain = audio.createGain();
    // Priority strategic alerts route to orbitalGain so combat SFX ducking gives them crystal-clear headroom!
    const dest = category === 'priority_alert'
      ? (this.orbitalGain ?? this.sfxGain ?? this.compressor ?? audio.destination)
      : (this.sfxGain ?? this.compressor ?? audio.destination);
    gain.connect(dest);
    const rate = Math.fround(baseRate * (1 + (Math.random() * 2 - 1) * pitchJitter));
    if (buffer) {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.setValueAtTime(Math.max(0.5, Math.min(2, rate)), start);
      gain.gain.setValueAtTime(volume, start);
      if (category === 'arc') {
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      } else if (maxDurationSec && maxDurationSec > 0.05) {
        const fade = Math.min(maxDurationSec * 0.5, Math.max(0.02, fadeOutSec));
        gain.gain.setValueAtTime(volume, start + Math.max(0, maxDurationSec - fade));
        gain.gain.linearRampToValueAtTime(0.0001, start + maxDurationSec);
      }
      source.connect(gain);
      source.onended = release;
      if (orbitalSalvo !== undefined) this.getOrCreateOrbitalSession(orbitalSalvo).alert.push({ node: source, gain });
      source.start(start);
      if (category === 'arc') source.stop(start + 0.17);
      else if (maxDurationSec && maxDurationSec > 0.05) source.stop(start + maxDurationSec + 0.02);
      return;
    }
    // Loading or missing sample. One enveloped voice consumes the same reservation.
    const osc = audio.createOscillator();
    const freq = { gatling: 210, missile: 120, flame_laser: 320, head_breath: 240, impact: 92,
      arc: 320, support: 400, pickup_merge: 480, priority_alert: 360 }[category] * rate;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.63, start + 0.11);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(volume * 0.09, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
    osc.connect(gain);
    osc.onended = release;
    if (orbitalSalvo !== undefined) this.getOrCreateOrbitalSession(orbitalSalvo).alert.push({ node: osc, gain });
    osc.start(start);
    osc.stop(start + 0.125);
  }
}
