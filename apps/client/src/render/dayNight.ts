/**
 * Day / night lighting: the sun moves across the sky (moving shadows), the sky and fog shift from
 * blue through dusk to night, the moon takes over at night, windows glow, street lamps light pools
 * on the ground, and your own character carries a small light so the street stays readable.
 * Time of day comes from the server (shared by everyone); see shared/dayNight.ts.
 *
 * Cheap on purpose: lamp light is faked with additive ground decals, windows use an emissive mask,
 * and there is exactly one dynamic point light (always present, so shaders never recompile).
 */
import * as THREE from 'three';
import { nightAmount, sunElevation } from '@street-arena/shared';
import type { CarRenderer } from './cars';
import type { StreetDetails } from './details';
import { districtColor } from './mapBuilder';
import type { SceneContext } from './scene';

const SKY_DAY = new THREE.Color(0x9fc4e8);
const SKY_DUSK = new THREE.Color(0xe79a6c);
const SKY_NIGHT = new THREE.Color(0x0b1324);
const SUN_NOON = new THREE.Color(0xfff1dc);
const SUN_LOW = new THREE.Color(0xffa25e);
const MOON = new THREE.Color(0x9db6ff);
const HEMI_SKY_DAY = new THREE.Color(0xdfefff);
const HEMI_SKY_NIGHT = new THREE.Color(0x46557f);
const HEMI_GROUND_DAY = new THREE.Color(0x4a4036);
const HEMI_GROUND_NIGHT = new THREE.Color(0x141519);
const WINDOW_GLOW = new THREE.Color(0xffcf86);

/** Glass cell of the Kenney city atlas (8 × 4 cells of 64 × 128 px in a 512² texture). */
const GLASS_CELL = { x: 320, y: 128, w: 64, h: 128 };

/** Radial glow texture for lamp light pools and lamp heads. */
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 214, 150, 1)');
    grad.addColorStop(0.35, 'rgba(255, 190, 110, 0.55)');
    grad.addColorStop(1, 'rgba(255, 170, 90, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Emissive mask for an atlas texture: only the glass cell glows. */
function windowMask(map: THREE.Texture): THREE.Texture | null {
  const img = map.image as { width?: number; height?: number } | null;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w <= 0 || h <= 0) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  const sx = w / 512;
  const sy = h / 512;
  g.fillStyle = '#fff';
  g.fillRect(GLASS_CELL.x * sx, GLASS_CELL.y * sy, GLASS_CELL.w * sx, GLASS_CELL.h * sy);
  const t = new THREE.CanvasTexture(c);
  t.flipY = map.flipY;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

export class DayNightLighting {
  private readonly pools: THREE.InstancedMesh;
  private readonly heads: THREE.Points;
  private readonly poolMat: THREE.MeshBasicMaterial;
  private readonly headMat: THREE.PointsMaterial;
  private readonly torch = new THREE.PointLight(0xffe0b0, 0, 11, 1.6);
  private readonly windowMats: THREE.MeshStandardMaterial[] = [];
  private readonly sky = new THREE.Color();
  /** Last applied night amount (0 day … 1 night). */
  night = 0;
  /** Parked cars: head / tail lights and reflections follow the light. */
  cars: CarRenderer | null = null;
  /** Street details: billboards glow at night in the district colour. */
  details: StreetDetails | null = null;
  private lastUpdate = performance.now();

  constructor(
    private readonly ctx: SceneContext,
    map: THREE.Object3D,
    lampHeads: readonly THREE.Vector3[],
  ) {
    const glow = glowTexture();
    this.poolMat = new THREE.MeshBasicMaterial({
      map: glow,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    // Lamp heads: one camera-facing glow point each (a single draw call).
    this.headMat = new THREE.PointsMaterial({
      map: glow,
      size: 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const n = Math.max(1, lampHeads.length);
    this.pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      this.poolMat,
      n,
    );
    const m = new THREE.Matrix4();
    lampHeads.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, 0.04, p.z), new THREE.Quaternion(), new THREE.Vector3(9, 1, 9));
      this.pools.setMatrixAt(i, m);
    });
    this.pools.count = lampHeads.length;
    this.heads = new THREE.Points(new THREE.BufferGeometry().setFromPoints([...lampHeads]), this.headMat);
    for (const mesh of [this.pools, this.heads]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      ctx.scene.add(mesh);
    }
    ctx.scene.add(this.torch);

    // Window glow on every textured building material (shared atlas → one mask per texture).
    const masks = new Map<THREE.Texture, THREE.Texture | null>();
    map.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial) || !mat.map || !mat.userData.buildingAtlas) continue;
        if (this.windowMats.includes(mat)) continue;
        if (!masks.has(mat.map)) masks.set(mat.map, windowMask(mat.map));
        const mask = masks.get(mat.map);
        if (!mask) continue;
        mat.emissiveMap = mask;
        mat.emissive.copy(WINDOW_GLOW);
        mat.emissiveIntensity = 0;
        mat.needsUpdate = true;
        this.windowMats.push(mat);
      }
    });
  }

  /** `t` = time of day (0..1); (x, z) = where the local player is (torch). */
  update(t: number, x: number, z: number): void {
    const { scene, sun, hemi, renderer } = this.ctx;
    const night = nightAmount(t);
    this.night = night;
    const elev = sunElevation(t);
    const day = 1 - night;

    // Sun (day) / moon (night) direction: rises in the east, sets in the west.
    const az = (t - 0.25) * Math.PI * 2;
    const lightElev = Math.max(0.42, Math.abs(elev)); // never grazing: keeps shadows readable
    const flip = elev >= -0.1 ? 1 : -1; // moon on the opposite side of the sky
    const dir = new THREE.Vector3(Math.cos(az) * flip, lightElev * 1.6, Math.sin(az) * 0.55 * flip + 0.35);
    dir.normalize();
    sun.position.copy(sun.target.position).addScaledVector(dir, 80);
    const low = 1 - Math.min(1, Math.max(0, elev) / 0.45); // warm near sunrise / sunset
    sun.color
      .copy(SUN_NOON)
      .lerp(SUN_LOW, low * day)
      .lerp(MOON, night);
    sun.intensity = 2.4 * day + 0.22 * night;

    hemi.intensity = 0.9 * day + 0.16 * night;
    hemi.color.copy(HEMI_SKY_DAY).lerp(HEMI_SKY_NIGHT, night);
    hemi.groundColor.copy(HEMI_GROUND_DAY).lerp(HEMI_GROUND_NIGHT, night);
    scene.environmentIntensity = 0.45 * day + 0.05 * night;

    // Sky / fog: day blue → dusk orange (around sunrise / sunset) → night blue.
    const dusk = Math.max(0, 1 - Math.abs(elev + 0.18) / 0.32) * (1 - night * 0.7);
    this.sky.copy(SKY_DAY).lerp(SKY_DUSK, Math.min(1, dusk)).lerp(SKY_NIGHT, night);
    if (scene.background instanceof THREE.Color) scene.background.copy(this.sky);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(this.sky);
    renderer.toneMappingExposure = 1.05;

    // Night lights.
    this.poolMat.opacity = 0.62 * night;
    this.headMat.opacity = 0.95 * night;
    this.heads.visible = night > 0.02;
    this.pools.visible = night > 0.02;
    for (const mat of this.windowMats) mat.emissiveIntensity = 1.15 * night;
    this.torch.intensity = 7 * night;
    // Bloom (if post effects are on): subtle by day, lamps / windows / neon glow at night.
    const bloom = this.ctx.bloom;
    if (bloom) {
      bloom.strength = 0.22 + 0.45 * night;
      bloom.threshold = 0.86 - 0.08 * night; // only lamp heads / windows, not the ground pools
    }
    this.torch.position.set(x, 2.6, z);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    this.cars?.update(dt, night, renderer, scene);
    this.details?.update(districtColor(), night);
  }
}
