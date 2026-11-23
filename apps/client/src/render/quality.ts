/**
 * Graphics presets (Settings → Graphics). Visual only. Each preset picks the realistic-asset LOD
 * (and with it the texture size of those assets), the sun's shadow-map resolution, bloom,
 * resolution scale, car reflections and texture filtering.
 *
 * Targets: High = a gaming / recent laptop, Medium = a mid-range laptop at 60 FPS (default on
 * desktops), Low = a weak laptop or phone at ≥ 30 FPS (default on touch devices).
 */
export const GRAPHICS_PRESETS = ['low', 'medium', 'high'] as const;
export type GraphicsPreset = (typeof GRAPHICS_PRESETS)[number];

export interface QualityProfile {
  /** Realistic asset LOD: 0 full, 1 ≈ 50 % triangles, 2 ≈ 15 % (smaller textures too). */
  lod: 0 | 1 | 2;
  shadows: boolean;
  shadowMapSize: number;
  /** Bloom + colour grade. */
  postFx: boolean;
  /** Max device-pixel ratio. */
  pixelRatio: number;
  /** Cube-captured reflections on cars (else the generic studio environment). */
  reflections: boolean;
  /** Anisotropic filtering for ground textures (sharper streets at grazing angles). */
  anisotropy: number;
  /** Ground normal + roughness maps (the biggest per-pixel cost on integrated GPUs). */
  groundDetail: boolean;
}

export const QUALITY: Record<GraphicsPreset, QualityProfile> = {
  // Low renders at 75 % resolution (upscaled): integrated GPUs are fill-rate bound.
  low: {
    lod: 2,
    shadows: false,
    shadowMapSize: 1024,
    postFx: false,
    pixelRatio: 0.75,
    reflections: false,
    anisotropy: 1,
    groundDetail: false,
  },
  medium: {
    lod: 1,
    shadows: true,
    shadowMapSize: 2048,
    postFx: true,
    pixelRatio: 1.5,
    reflections: true,
    anisotropy: 4,
    groundDetail: true,
  },
  high: {
    lod: 0,
    shadows: true,
    shadowMapSize: 4096,
    postFx: true,
    pixelRatio: 2,
    reflections: true,
    anisotropy: 8,
    groundDetail: true,
  },
};

export const PRESET_LABEL: Record<GraphicsPreset, string> = {
  low: 'Low — weak laptops & phones',
  medium: 'Medium — most laptops',
  high: 'High — gaming PCs',
};

/** Integrated / mobile / software GPUs that can't hold 60 FPS above Low (measured: Intel UHD 620 class). */
const WEAK_GPU =
  /intel.*(hd|uhd) graphics|intel\(r\) (hd|uhd)|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe|software/i;
/** Discrete gaming GPUs. */
const STRONG_GPU = /rtx|gtx 1[6-9]|radeon rx [5-9]|radeon pro|apple m[1-9] (pro|max|ultra)/i;

/**
 * First-run preset from the device: Low on touch devices and weak / integrated GPUs, High on
 * discrete gaming GPUs, Medium otherwise (Iris Xe, Apple M-series, mid-range).
 */
export function defaultPreset(finePointer: boolean, gpu: string): GraphicsPreset {
  if (!finePointer || WEAK_GPU.test(gpu)) return 'low';
  if (STRONG_GPU.test(gpu)) return 'high';
  return 'medium';
}

/** The GPU's name as WebGL reports it ('' when hidden by the browser). */
export function detectGpu(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'software';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

/**
 * Watches the frame rate in production too. After a warm-up, if the average stays below
 * `minFps` for `window` ms it calls `onSlow` once (main switches to Low and says so).
 */
export class FpsWatch {
  onSlow: () => void = () => {};
  private start = -1;
  private windowStart = 0;
  private frames = 0;
  private fired = false;

  constructor(
    private readonly minFps = 26,
    private readonly warmupMs = 6000,
    private readonly windowMs = 8000,
  ) {}

  /** Pauses / restarts the measurement (menus, tab switches, loading). */
  reset(): void {
    this.start = -1;
    this.frames = 0;
  }

  frame(now: number): void {
    if (this.fired) return;
    if (this.start < 0) {
      this.start = now;
      this.windowStart = now + this.warmupMs;
      return;
    }
    if (now < this.windowStart) return;
    this.frames += 1;
    const span = now - this.windowStart;
    // A long gap (tab hidden, breakpoint) isn't slowness: start over.
    if (span > this.windowMs * 3) {
      this.reset();
      return;
    }
    if (span < this.windowMs) return;
    const fps = (this.frames * 1000) / span;
    this.windowStart = now;
    this.frames = 0;
    if (fps < this.minFps) {
      this.fired = true;
      this.onSlow();
    }
  }
}
