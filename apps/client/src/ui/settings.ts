/** Settings panel: volume, graphics quality (shadows, pixel ratio), camera shake. Saved locally. */
import { byId, show } from './dom';

export interface Settings {
  masterVolume: number;
  sfxVolume: number;
  shadows: boolean;
  pixelRatio: number;
  cameraShake: boolean;
}

const KEY = 'street-arena.settings';
const DEFAULTS: Settings = {
  masterVolume: 0.8,
  sfxVolume: 0.9,
  shadows: true,
  pixelRatio: 1.5,
  cameraShake: true,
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
    const pr =
      typeof o.pixelRatio === 'number' && [1, 1.5, 2].includes(o.pixelRatio)
        ? o.pixelRatio
        : DEFAULTS.pixelRatio;
    return {
      masterVolume: clamp01(o.masterVolume, DEFAULTS.masterVolume),
      sfxVolume: clamp01(o.sfxVolume, DEFAULTS.sfxVolume),
      shadows: typeof o.shadows === 'boolean' ? o.shadows : DEFAULTS.shadows,
      pixelRatio: pr,
      cameraShake: typeof o.cameraShake === 'boolean' ? o.cameraShake : DEFAULTS.cameraShake,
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

export class SettingsPanel {
  private readonly root = byId<HTMLDivElement>('settings');
  private readonly master = byId<HTMLInputElement>('set-master');
  private readonly sfx = byId<HTMLInputElement>('set-sfx');
  private readonly shadows = byId<HTMLInputElement>('set-shadows');
  private readonly quality = byId<HTMLSelectElement>('set-quality');
  private readonly shake = byId<HTMLInputElement>('set-shake');
  private settings: Settings;
  onChange: (s: Settings) => void = () => {};
  onClose: () => void = () => {};

  constructor() {
    this.settings = loadSettings();
    this.render();
    const update = (): void => {
      this.settings = {
        masterVolume: Number(this.master.value) / 100,
        sfxVolume: Number(this.sfx.value) / 100,
        shadows: this.shadows.checked,
        pixelRatio: Number(this.quality.value),
        cameraShake: this.shake.checked,
      };
      saveSettings(this.settings);
      this.onChange(this.settings);
    };
    for (const input of [this.master, this.sfx, this.shadows, this.quality, this.shake]) {
      input.addEventListener('input', update);
      input.addEventListener('change', update);
    }
    byId<HTMLButtonElement>('settings-close').addEventListener('click', () => this.close());
  }

  get current(): Settings {
    return this.settings;
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  private render(): void {
    this.master.value = `${Math.round(this.settings.masterVolume * 100)}`;
    this.sfx.value = `${Math.round(this.settings.sfxVolume * 100)}`;
    this.shadows.checked = this.settings.shadows;
    this.quality.value = `${this.settings.pixelRatio}`;
    this.shake.checked = this.settings.cameraShake;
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
