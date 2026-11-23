/** Renderer, scene, lights and fog. Only the directional light casts shadows. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WORLD_HALF } from '@street-arena/shared';

export interface GraphicsSettings {
  shadows: boolean;
  pixelRatio: number;
}

export class SceneContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;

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
    this.renderer.shadowMap.enabled = g.shadows;
    this.sun.castShadow = g.shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, g.pixelRatio));
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.needsUpdate = true;
      }
    });
    this.resize();
  }

  readonly resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Near-square landscape screens (tablets) get a slightly wider field of view.
    this.camera.fov = w / h < 1.4 ? 50 : 45;
    this.camera.updateProjectionMatrix();
  };

  private frames = 0;
  private fpsWindowStart = performance.now();
  /** Dev-only render stats (read by scripts/browser-smoke.ts). */
  readonly stats = { fps: 0, calls: 0, triangles: 0, cam: [0, 0, 0] as number[] };

  render(): void {
    this.renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) {
      this.frames += 1;
      const now = performance.now();
      if (now - this.fpsWindowStart >= 1000) {
        this.stats.fps = Math.round((this.frames * 1000) / (now - this.fpsWindowStart));
        this.frames = 0;
        this.fpsWindowStart = now;
      }
      this.stats.calls = this.renderer.info.render.calls;
      this.stats.triangles = this.renderer.info.render.triangles;
      this.stats.cam = this.camera.position.toArray().map((n) => Math.round(n * 10) / 10);
    }
  }
}
