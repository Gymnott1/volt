/** Renderer, scene, lights and fog. Only the directional light casts shadows. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { WORLD_HALF } from '@street-arena/shared';
import { FpsWatch } from './quality';
import { estimateTextureMB } from './textureMemory';

export interface GraphicsSettings {
  shadows: boolean;
  /** Sun shadow-map resolution (graphics preset). */
  shadowMapSize: number;
  /** Anisotropic filtering for textured ground / buildings (graphics preset). */
  anisotropy: number;
  pixelRatio: number;
  /** Bloom + vignette / colour grade (desktop default; off on phones for smoothness). */
  postFx: boolean;
}

/** Vignette + gentle contrast / saturation lift, applied after tone mapping. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vignette: { value: 0.32 },
    saturation: { value: 1.08 },
    contrast: { value: 1.05 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    uniform float saturation;
    uniform float contrast;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 col = mix(vec3(l), c.rgb, saturation);
      col = (col - 0.5) * contrast + 0.5;
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.35, 0.85, length(d * vec2(1.25, 1.0)));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

export class SceneContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private composer: EffectComposer | null = null;
  /** Bloom pass (strength driven by the day / night cycle), when post effects are on. */
  bloom: UnrealBloomPass | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const sky = new THREE.Color(0x9fc4e8);
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 38, 95);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 200);

    // Soft image-based lighting so metals (coins, cars, lamps) read correctly.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x4a4036, 0.9);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    this.sun.position.set(-30, 55, -20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -WORLD_HALF - 5;
    s.right = WORLD_HALF + 5;
    s.top = WORLD_HALF + 5;
    s.bottom = -WORLD_HALF - 5;
    s.near = 10;
    s.far = 140;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    window.addEventListener('resize', this.resize);
    this.resize();
  }

  applySettings(g: GraphicsSettings): void {
    this.setPostFx(g.postFx);
    this.renderer.shadowMap.enabled = g.shadows;
    this.sun.castShadow = g.shadows;
    if (this.sun.shadow.mapSize.x !== g.shadowMapSize) {
      this.sun.shadow.mapSize.set(g.shadowMapSize, g.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null; // re-created at the new size on the next render
    }
    const aniso = Math.min(g.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, g.pixelRatio));
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          m.needsUpdate = true;
          if (m instanceof THREE.MeshStandardMaterial) {
            for (const t of [m.map, m.normalMap, m.roughnessMap]) {
              if (t && t.anisotropy !== aniso) {
                t.anisotropy = aniso;
                t.needsUpdate = true;
              }
            }
          }
        }
      }
    });
    this.resize();
  }

  private setPostFx(on: boolean): void {
    if (on === (this.composer !== null)) return;
    if (!on) {
      this.composer?.dispose();
      this.composer = null;
      this.bloom = null;
      return;
    }
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    // Only really bright things bloom: lamps, lit windows, shields, the golden tracker, muzzle flashes.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.55, 0.82);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass(GradeShader));
    this.composer = composer;
    this.resize();
  }

  readonly resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    // Near-square landscape screens (tablets) get a slightly wider field of view.
    this.camera.fov = w / h < 1.4 ? 50 : 45;
    this.camera.updateProjectionMatrix();
  };

  private frames = 0;
  private fpsWindowStart = performance.now();
  /** Production FPS watch (automatic switch to Low graphics when too slow). */
  readonly fpsWatch = new FpsWatch();
  /** Dev-only render stats (dev overlay, scripts/browser-smoke.ts). */
  readonly stats = { fps: 0, calls: 0, triangles: 0, textureMB: 0, frameMs: 0, cam: [0, 0, 0] as number[] };
  private frameTimes: number[] = [];
  private lastFrameAt = 0;

  render(): void {
    // Count every pass of a frame in the stats (post effects render several times).
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.fpsWatch.frame(performance.now());
    // Frame rate is kept in every build (bug-report diagnostics); the rest is dev only.
    this.frames += 1;
    const now = performance.now();
    if (now - this.fpsWindowStart >= 1000 && !import.meta.env.DEV) {
      this.stats.fps = Math.round((this.frames * 1000) / (now - this.fpsWindowStart));
      this.frames = 0;
      this.fpsWindowStart = now;
    }
    if (import.meta.env.DEV) {
      if (this.lastFrameAt > 0) this.frameTimes.push(now - this.lastFrameAt);
      this.lastFrameAt = now;
      if (now - this.fpsWindowStart >= 1000) {
        this.stats.fps = Math.round((this.frames * 1000) / (now - this.fpsWindowStart));
        // Worst frame of the last second (stutter shows here before it shows in the average).
        this.stats.frameMs = Math.round(Math.max(0, ...this.frameTimes) * 10) / 10;
        this.frameTimes = [];
        this.frames = 0;
        this.fpsWindowStart = now;
        // Composer: 2 full-size buffers + the bloom mip chain (≈ one more).
        this.stats.textureMB =
          Math.round(
            estimateTextureMB(this.scene, this.renderer, this.sun.shadow.mapSize.x, this.composer ? 3 : 0) *
              10,
          ) / 10;
      }
      this.stats.calls = this.renderer.info.render.calls;
      this.stats.triangles = this.renderer.info.render.triangles;
      this.stats.cam = this.camera.position.toArray().map((n) => Math.round(n * 10) / 10);
    }
  }
}
