/**
 * Audio engine (WebAudio). Every sound has a procedurally synthesised fallback so the game is
 * never silent; CC0 files in public/assets/audio/<name>.(ogg|mp3|wav) replace them automatically.
 */
import assetList from 'virtual:asset-list';

export type SoundName =
  | 'punch'
  | 'swing'
  | 'swing_light'
  | 'pistol'
  | 'shotgun'
  | 'reload'
  | 'empty'
  | 'coin'
  | 'pickup'
  | 'death'
  | 'impact'
  | 'kill_confirm'
  | 'click'
  | 'explosion'
  | 'throw';

const SOUND_NAMES: readonly SoundName[] = [
  'punch',
  'swing',
  'swing_light',
  'pistol',
  'shotgun',
  'reload',
  'empty',
  'coin',
  'pickup',
  'death',
  'impact',
  'kill_confirm',
  'click',
  'explosion',
  'throw',
];
const EXTENSIONS = ['ogg', 'mp3', 'wav'] as const;
/** Beyond this distance (m) world sounds are inaudible. */
const MAX_HEAR_DISTANCE = 38;

export interface VolumeSettings {
  master: number;
  sfx: number;
}

function findFile(name: string): string | null {
  for (const ext of EXTENSIONS) {
    const path = `audio/${name}.${ext}`;
    if (assetList.includes(path)) return `/assets/${path}`;
  }
  return null;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private volumes: VolumeSettings = { master: 0.8, sfx: 0.9 };
  private ambientSource: AudioScheduledSourceNode | null = null;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.ambientGain = ctx.createGain();
      this.ambientGain.connect(this.master);
      this.noise = this.makeNoise(ctx);
      this.applyVolumes();
      void this.loadFiles(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolumes(v: VolumeSettings): void {
    this.volumes = v;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (this.master) this.master.gain.value = this.volumes.master;
    if (this.sfx) this.sfx.gain.value = this.volumes.sfx;
    if (this.ambientGain) this.ambientGain.gain.value = 0.22;
  }

  private async loadFiles(ctx: AudioContext): Promise<void> {
    const names: string[] = [...SOUND_NAMES, 'ambient'];
    await Promise.all(
      names.map(async (name) => {
        const url = findFile(name);
        if (!url) return;
        try {
          const res = await fetch(url);
          const buf = await ctx.decodeAudioData(await res.arrayBuffer());
          this.buffers.set(name, buf);
        } catch {
          // keep the synthesised fallback
        }
      }),
    );
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Plays a sound; `distance` attenuates world sounds (0 = UI / own sounds). */
  play(name: SoundName, distance = 0, pitch = 1): void {
    const ctx = this.ctx;
    const out = this.sfx;
    if (!ctx || !out || ctx.state !== 'running') return;
    if (distance > MAX_HEAR_DISTANCE) return;
    const gain = ctx.createGain();
    gain.gain.value = 1 / (1 + distance / 7);
    gain.connect(out);
    const file = this.buffers.get(name);
    if (file) {
      const src = ctx.createBufferSource();
      src.buffer = file;
      src.playbackRate.value = pitch * (0.95 + Math.random() * 0.1);
      src.connect(gain);
      src.start();
      return;
    }
    this.synth(name, ctx, gain, pitch);
  }

  // --- Procedural fallbacks -------------------------------------------------------------

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
  ): void {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    filter: BiquadFilterType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
  ): void {
    if (!this.noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bq = ctx.createBiquadFilter();
    bq.type = filter;
    bq.frequency.setValueAtTime(f0, t);
    bq.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bq).connect(g).connect(dest);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  private synth(name: SoundName, ctx: AudioContext, out: AudioNode, pitch: number): void {
    const p = pitch;
    switch (name) {
      case 'punch':
        this.tone(ctx, out, 'sine', 140 * p, 45, 0.14, 0.9);
        this.noiseBurst(ctx, out, 'lowpass', 1800, 300, 0.08, 0.5);
        break;
      case 'impact':
        this.noiseBurst(ctx, out, 'bandpass', 2500, 900, 0.06, 0.5);
        break;
      case 'swing':
        this.noiseBurst(ctx, out, 'bandpass', 500, 2400, 0.2, 0.45);
        break;
      case 'swing_light':
        this.noiseBurst(ctx, out, 'bandpass', 900, 2600, 0.11, 0.3);
        break;
      case 'pistol':
        this.noiseBurst(ctx, out, 'highpass', 1200, 400, 0.14, 0.8);
        this.tone(ctx, out, 'square', 180, 60, 0.08, 0.35);
        break;
      case 'shotgun':
        this.noiseBurst(ctx, out, 'lowpass', 4000, 250, 0.38, 1.0);
        this.tone(ctx, out, 'sawtooth', 110, 40, 0.2, 0.45);
        break;
      case 'reload':
        this.tone(ctx, out, 'square', 1400, 900, 0.03, 0.2);
        this.tone(ctx, out, 'square', 900, 600, 0.04, 0.2, 0.35);
        this.noiseBurst(ctx, out, 'bandpass', 2000, 1200, 0.08, 0.3, 0.9);
        break;
      case 'empty':
        this.tone(ctx, out, 'square', 1800, 1500, 0.025, 0.15);
        break;
      case 'coin':
        this.tone(ctx, out, 'triangle', 988 * p, 988 * p, 0.07, 0.25);
        this.tone(ctx, out, 'triangle', 1319 * p, 1319 * p, 0.18, 0.25, 0.06);
        break;
      case 'pickup':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(ctx, out, 'triangle', f, f, 0.12, 0.2, i * 0.05));
        break;
      case 'death':
        this.tone(ctx, out, 'sawtooth', 320, 50, 0.55, 0.35);
        this.noiseBurst(ctx, out, 'lowpass', 1200, 100, 0.4, 0.4);
        break;
      case 'kill_confirm':
        this.tone(ctx, out, 'sine', 880, 880, 0.08, 0.3);
        this.tone(ctx, out, 'sine', 1320, 1320, 0.2, 0.3, 0.08);
        break;
      case 'click':
        this.tone(ctx, out, 'sine', 1200, 900, 0.04, 0.2);
        break;
      case 'explosion':
        this.noiseBurst(ctx, out, 'lowpass', 3000, 60, 0.9, 1.0);
        this.tone(ctx, out, 'sine', 90, 30, 0.7, 0.9);
        this.noiseBurst(ctx, out, 'bandpass', 1500, 300, 0.25, 0.5);
        break;
      case 'throw':
        this.noiseBurst(ctx, out, 'bandpass', 700, 1800, 0.16, 0.3);
        break;
    }
  }

  /** Starts the ambient city loop (file if present, otherwise filtered brown noise). */
  startAmbient(): void {
    const ctx = this.ctx;
    const out = this.ambientGain;
    if (!ctx || !out || this.ambientSource) return;
    const file = this.buffers.get('ambient');
    const src = ctx.createBufferSource();
    if (file) {
      src.buffer = file;
      src.connect(out);
    } else {
      // Brown noise through a low-pass ≈ distant traffic hum.
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      src.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      src.connect(lp).connect(out);
    }
    src.loop = true;
    src.start();
    this.ambientSource = src;
  }

  stopAmbient(): void {
    this.ambientSource?.stop();
    this.ambientSource = null;
  }
}
