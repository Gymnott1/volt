/** Settings panel: volume, graphics preset (+ shadows, resolution, bloom), camera. Saved locally. */
import { CAMERA_MODES, type CameraMode } from '../render/camera';
import {
  defaultPreset,
  detectGpu,
  GRAPHICS_PRESETS,
  PRESET_LABEL,
  QUALITY,
  type GraphicsPreset,
} from '../render/quality';
import { Select } from './components/select';
import { Slider } from './components/slider';
import { Toggle } from './components/toggle';
import { byId, show } from './dom';

export interface Settings {
  /** Low / Medium / High: sets the options below and the model detail (LOD). */
  graphics: GraphicsPreset;
  masterVolume: number;
  sfxVolume: number;
  shadows: boolean;
  pixelRatio: number;
  cameraShake: boolean;
  /** Bloom + colour grade. */
  postFx: boolean;
  /** Top-down, over the shoulder or first person (T / R3 / CAM cycles it in game). */
  cameraMode: CameraMode;
}

const KEY = 'street-arena.settings';
const FIRST_PRESET =
  typeof window === 'undefined'
    ? 'medium'
    : defaultPreset(window.matchMedia('(pointer: fine)').matches, detectGpu());
const DEFAULTS: Settings = {
  graphics: FIRST_PRESET,
  masterVolume: 0.8,
  sfxVolume: 0.9,
  shadows: QUALITY[FIRST_PRESET].shadows,
  pixelRatio: QUALITY[FIRST_PRESET].pixelRatio,
  cameraShake: true,
  postFx: QUALITY[FIRST_PRESET].postFx,
  cameraMode: 'top',
};

function clamp01(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULTS };
    const o = parsed as Record<string, unknown>;
    const graphics = GRAPHICS_PRESETS.find((g) => g === o.graphics);
    if (!graphics) {
      // Saved before graphics presets existed: start from this device's preset (keep the rest).
      const q = QUALITY[DEFAULTS.graphics];
      Object.assign(o, { shadows: q.shadows, postFx: q.postFx, pixelRatio: q.pixelRatio });
    }
    const pr =
      typeof o.pixelRatio === 'number' && [0.75, 1, 1.5, 2].includes(o.pixelRatio)
        ? o.pixelRatio
        : DEFAULTS.pixelRatio;
    return {
      graphics: graphics ?? DEFAULTS.graphics,
      masterVolume: clamp01(o.masterVolume, DEFAULTS.masterVolume),
      sfxVolume: clamp01(o.sfxVolume, DEFAULTS.sfxVolume),
      shadows: typeof o.shadows === 'boolean' ? o.shadows : DEFAULTS.shadows,
      pixelRatio: pr,
      cameraShake: typeof o.cameraShake === 'boolean' ? o.cameraShake : DEFAULTS.cameraShake,
      postFx: typeof o.postFx === 'boolean' ? o.postFx : DEFAULTS.postFx,
      cameraMode: CAMERA_MODES.find((m) => m === o.cameraMode) ?? DEFAULTS.cameraMode,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable — settings still apply for this session
  }
}

type Resolution = '0.75' | '1' | '1.5' | '2';

function qualityKey(pr: number): Resolution {
  return pr < 1 ? '0.75' : pr === 1 ? '1' : pr >= 2 ? '2' : '1.5';
}

export class SettingsPanel {
  private readonly root = byId<HTMLDivElement>('settings');
  private settings: Settings;
  private readonly master: Slider;
  private readonly sfx: Slider;
  private readonly graphics: Select<GraphicsPreset>;
  private readonly quality: Select<Resolution>;
  /** Preset the models were loaded with (LOD changes need a reload). */
  private readonly loadedPreset: GraphicsPreset;
  private readonly shadows: Toggle;
  private readonly shake: Toggle;
  private readonly postFx: Toggle;
  private readonly camera: Select<CameraMode>;
  onChange: (s: Settings) => void = () => {};
  onClose: () => void = () => {};

  constructor() {
    this.settings = loadSettings();
    const s = this.settings;
    this.loadedPreset = s.graphics;
    const pct = (v: number): string => `${v}%`;
    const update = (): void => this.update();
    this.master = Slider.mount(byId('set-master'), {
      min: 0,
      max: 100,
      step: 1,
      value: Math.round(s.masterVolume * 100),
      label: 'Master volume',
      format: pct,
      onChange: update,
    });
    this.sfx = Slider.mount(byId('set-sfx'), {
      min: 0,
      max: 100,
      step: 1,
      value: Math.round(s.sfxVolume * 100),
      label: 'Effects volume',
      format: pct,
      onChange: update,
    });
    this.graphics = Select.mount(byId('set-graphics'), {
      options: GRAPHICS_PRESETS.map((g) => ({ value: g, label: PRESET_LABEL[g] })),
      value: s.graphics,
      label: 'Graphics',
      onChange: (g) => this.applyPreset(g),
    });
    this.quality = Select.mount(byId('set-quality'), {
      options: [
        { value: '0.75', label: 'Fastest (75 % render scale)' },
        { value: '1', label: 'Performance (1×)' },
        { value: '1.5', label: 'Balanced (1.5×)' },
        { value: '2', label: 'Sharp (2×)' },
      ],
      value: qualityKey(s.pixelRatio),
      label: 'Resolution',
      onChange: update,
    });
    this.shadows = Toggle.mount(byId('set-shadows'), {
      checked: s.shadows,
      label: 'Shadows',
      onChange: update,
    });
    this.shake = Toggle.mount(byId('set-shake'), {
      checked: s.cameraShake,
      label: 'Camera shake',
      onChange: update,
    });
    this.camera = Select.mount(byId('set-camera'), {
      options: [
        { value: 'top', label: 'Top-down (classic)' },
        { value: 'shoulder', label: 'Over the shoulder' },
        { value: 'first', label: 'First person' },
      ],
      value: s.cameraMode,
      label: 'Camera',
      onChange: update,
    });
    this.postFx = Toggle.mount(byId('set-postfx'), {
      checked: s.postFx,
      label: 'Bloom & colour grading',
      onChange: update,
    });
    byId<HTMLButtonElement>('settings-close').addEventListener('click', () => this.close());
  }

  /** Switches the graphics preset from code (e.g. automatic switch to Low when it runs slowly). */
  setPreset(g: GraphicsPreset): void {
    this.graphics.value = g;
    this.applyPreset(g);
  }

  /** A preset sets resolution, shadows and bloom (still adjustable one by one afterwards). */
  private applyPreset(g: GraphicsPreset): void {
    const q = QUALITY[g];
    this.quality.value = qualityKey(q.pixelRatio);
    this.shadows.checked = q.shadows;
    this.postFx.checked = q.postFx;
    show(byId('set-graphics-note'), QUALITY[g].lod !== QUALITY[this.loadedPreset].lod);
    this.update();
  }

  private update(): void {
    this.settings = {
      graphics: this.graphics.value,
      masterVolume: this.master.value / 100,
      sfxVolume: this.sfx.value / 100,
      shadows: this.shadows.checked,
      pixelRatio: Number(this.quality.value),
      cameraShake: this.shake.checked,
      postFx: this.postFx.checked,
      cameraMode: this.camera.value,
    };
    saveSettings(this.settings);
    this.onChange(this.settings);
  }

  get current(): Settings {
    return this.settings;
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  private render(): void {
    this.graphics.value = this.settings.graphics;
    this.master.value = Math.round(this.settings.masterVolume * 100);
    this.sfx.value = Math.round(this.settings.sfxVolume * 100);
    this.shadows.checked = this.settings.shadows;
    this.quality.value = qualityKey(this.settings.pixelRatio);
    this.shake.checked = this.settings.cameraShake;
    this.postFx.checked = this.settings.postFx;
    this.camera.value = this.settings.cameraMode;
  }

  /** Remembers a camera mode chosen in game (T / R3 / CAM). */
  setCameraMode(mode: CameraMode): void {
    this.settings = { ...this.settings, cameraMode: mode };
    saveSettings(this.settings);
    this.camera.value = mode;
  }

  open(): void {
    this.render();
    show(this.root, true);
  }

  close(): void {
    show(this.root, false);
    this.onClose();
  }
}
