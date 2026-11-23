/**
 * Parked cars. Collision boxes come from map.ts and never change; visuals are fitted inside them.
 *
 *  - Kenney car-kit models (one colour atlas) are split into real PBR parts by atlas swatch:
 *    clearcoat metallic paint, reflective glass, rubber, satin trim, chrome, and head / tail / siren
 *    lights that glow at night (bloom). All cars of a part are merged into one static mesh, so the
 *    whole car park costs one draw call per part.
 *  - Realistic models from the asset manifest keep their own PBR materials (instanced per template,
 *    proportions kept) and get the same reflections.
 *  - Every car gets a soft contact shadow (one instanced quad mesh).
 *  - Reflections come from the district itself (a cube capture, refreshed as the light changes).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOX_PROPS } from '@street-arena/shared';
import type { ModelLibrary } from './assets';
import { fitMatrix, instanced } from './placement';

export type CarPart = 'paint' | 'glass' | 'rubber' | 'trim' | 'chrome' | 'head' | 'tail' | 'siren';
const PARTS: readonly CarPart[] = ['paint', 'glass', 'rubber', 'trim', 'chrome', 'head', 'tail', 'siren'];

/**
 * Kenney car-kit atlas: 8 × 4 swatches. Which car part each swatch is (measured on all six cars:
 * windows, headlights at the front, taillights at the back, dark rubber, grey trim, rims, paint).
 */
export function carPartOfSwatch(col: number, row: number): CarPart {
  if (row === 3 && col === 0) return 'glass';
  if (row === 0 && col === 0) return 'glass';
  if (row === 3 && col === 1) return 'head';
  if (row === 3 && col === 2) return 'tail';
  if (row === 3 && col === 3) return 'siren';
  if (row === 2 && (col === 1 || col === 2 || col === 4)) return 'rubber';
  if (row === 2 && col === 3) return 'trim';
  if (row === 2 && (col === 5 || col === 6)) return 'chrome';
  return 'paint';
}

/** Hash for deterministic per-car choices. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** True for Kenney car-kit templates (one textured material, the 512² colour atlas). */
function isAtlasCar(t: THREE.Object3D): boolean {
  let ok = true;
  let meshes = 0;
  t.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes += 1;
    const m = o.material;
    if (Array.isArray(m) || !(m instanceof THREE.MeshStandardMaterial) || !m.map) ok = false;
  });
  return ok && meshes > 0;
}

/**
 * Splits an atlas car into per-part geometry (template space, node transforms baked) by the
 * swatch under each triangle. A big white swatch on the body (the police car's paint) counts as
 * paint rather than chrome.
 */
export function splitAtlasCar(t: THREE.Object3D): {
  parts: Map<CarPart, THREE.BufferGeometry>;
  map: THREE.Texture | null;
} {
  t.updateMatrixWorld(true);
  const buckets = new Map<CarPart, { pos: number[]; nrm: number[]; uv: number[] }>();
  let map: THREE.Texture | null = null;
  const tris: { part: CarPart; col: number; row: number; p: number[]; n: number[]; u: number[] }[] = [];
  const v = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  t.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material;
    if (mat instanceof THREE.MeshStandardMaterial && mat.map) map = mat.map;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    const U = g.getAttribute('uv');
    if (!P || !N || !U) return;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i + 2 < P.count; i += 3) {
      const u = (U.getX(i) + U.getX(i + 1) + U.getX(i + 2)) / 3;
      const w = (U.getY(i) + U.getY(i + 1) + U.getY(i + 2)) / 3;
      const col = Math.min(7, Math.max(0, Math.floor(u * 8)));
      const row = Math.min(3, Math.max(0, Math.floor(w * 4)));
      const p: number[] = [];
      const n: number[] = [];
      const uv: number[] = [];
      for (let k = 0; k < 3; k += 1) {
        v.fromBufferAttribute(P, i + k).applyMatrix4(o.matrixWorld);
        p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i + k)
          .applyMatrix3(nm)
          .normalize();
        n.push(v.x, v.y, v.z);
        uv.push(U.getX(i + k), U.getY(i + k));
      }
      tris.push({ part: carPartOfSwatch(col, row), col, row, p, n, u: uv });
    }
  });
  const white = tris.filter((x) => x.row === 2 && x.col === 6).length;
  const whitePaint = white > tris.length * 0.15;
  for (const tri of tris) {
    const part = whitePaint && tri.row === 2 && tri.col === 6 ? 'paint' : tri.part;
    const b = buckets.get(part) ?? { pos: [], nrm: [], uv: [] };
    b.pos.push(...tri.p);
    b.nrm.push(...tri.n);
    b.uv.push(...tri.u);
    buckets.set(part, b);
  }
  const parts = new Map<CarPart, THREE.BufferGeometry>();
  for (const [part, b] of buckets) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    parts.set(part, g);
  }
  return { parts, map };
}

/** Soft rectangular shadow texture (dark centre, feathered edges). */
function contactShadowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const img = g.createImageData(64, 128);
    for (let y = 0; y < 128; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        // Distance to a rounded rectangle, feathered.
        const dx = Math.max(0, Math.abs(x - 31.5) - 16) / 16;
        const dy = Math.max(0, Math.abs(y - 63.5) - 44) / 20;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = (1 - d) ** 2;
        img.data.set([0, 0, 0, Math.round(a * 255)], (y * 64 + x) * 4);
      }
    }
    g.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Shared PBR materials for atlas cars. */
class CarMaterials {
  readonly byPart: Record<CarPart, THREE.MeshStandardMaterial>;

  constructor(map: THREE.Texture | null) {
    const atlas = map ?? undefined;
    this.byPart = {
      paint: new THREE.MeshPhysicalMaterial({
        map: atlas,
        metalness: 0.5,
        roughness: 0.34,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.25,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0d141b,
        metalness: 0.15,
        roughness: 0.03,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.8,
      }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.92, metalness: 0 }),
      trim: new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, metalness: 0.3 }),
      chrome: new THREE.MeshStandardMaterial({
        color: 0xdfe3ea,
        metalness: 1,
        roughness: 0.14,
        envMapIntensity: 1.5,
      }),
      head: new THREE.MeshStandardMaterial({
        map: atlas,
        roughness: 0.15,
        emissive: 0xfff1d0,
        emissiveIntensity: 0,
      }),
      tail: new THREE.MeshStandardMaterial({
        map: atlas,
        roughness: 0.2,
        emissive: 0xff2414,
        emissiveIntensity: 0,
      }),
      siren: new THREE.MeshStandardMaterial({
        map: atlas,
        roughness: 0.2,
        emissive: 0x3d6bff,
        emissiveIntensity: 0,
      }),
    };
  }
}

export class CarRenderer {
  readonly group = new THREE.Group();
  private mats: CarMaterials | null = null;
  /** Materials that take the captured reflections. */
  private readonly reflective: THREE.MeshStandardMaterial[] = [];
  private env: THREE.WebGLRenderTarget | null = null;
  private envNight = -1;
  private time = 0;
  /** Reflections from a cube capture of the district (off on Low graphics). */
  reflections = true;

  constructor(models: ModelLibrary) {
    const cars = BOX_PROPS.filter((b) => b.kind === 'car');
    const shadowMats: THREE.Matrix4[] = [];
    const placements: { template: THREE.Object3D; matrix: THREE.Matrix4 }[] = [];
    for (const car of cars) {
      // Every car type appears: a stable per-car pick over all pools (map variants only go 0..4).
      const pool = models.cars[(car.variant + hash(car.id)) % models.cars.length] ?? [];
      const template = pool[hash(`${car.id}/model`) % Math.max(1, pool.length)];
      if (!template) continue;
      const realistic = template.userData.realistic === true;
      const w = car.maxX - car.minX;
      const d = car.maxZ - car.minZ;
      const flip = hash(car.id) % 2 === 0 ? 0 : Math.PI;
      const rotY = (w >= d ? Math.PI / 2 : 0) + flip; // models are long along Z
      // Realistic models keep their proportions (centred in the box); Kenney ones fill it.
      const matrix = fitMatrix(template, {
        cx: (car.minX + car.maxX) / 2,
        cz: (car.minZ + car.maxZ) / 2,
        w: realistic ? w * 0.98 : w,
        d: realistic ? d * 0.98 : d,
        rotY,
        uniform: realistic,
      });
      placements.push({ template, matrix });
      // Contact shadow: a little larger than the footprint, just above the street.
      const s = new THREE.Matrix4()
        .makeTranslation((car.minX + car.maxX) / 2, 0.025, (car.minZ + car.maxZ) / 2)
        .multiply(new THREE.Matrix4().makeRotationY(w >= d ? Math.PI / 2 : 0))
        .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
        .multiply(new THREE.Matrix4().makeScale(Math.min(w, d) * 1.18, Math.max(w, d) * 1.1, 1));
      shadowMats.push(s);
    }
    // Kenney atlas cars → PBR parts (merged); realistic / other models keep their own materials.
    const atlas = placements.filter((p) => !p.template.userData.realistic && isAtlasCar(p.template));
    const others = placements.filter((p) => !atlas.includes(p));
    if (atlas.length > 0) this.buildAtlasCars(atlas);
    if (others.length > 0) this.buildModelCars(others);
    this.group.add(this.buildShadows(shadowMats));
  }

  private buildAtlasCars(placements: { template: THREE.Object3D; matrix: THREE.Matrix4 }[]): void {
    const split = new Map<THREE.Object3D, ReturnType<typeof splitAtlasCar>>();
    const perPart = new Map<CarPart, THREE.BufferGeometry[]>();
    let map: THREE.Texture | null = null;
    for (const p of placements) {
      let s = split.get(p.template);
      if (!s) {
        s = splitAtlasCar(p.template);
        split.set(p.template, s);
      }
      map ??= s.map;
      for (const [part, g] of s.parts) {
        const list = perPart.get(part) ?? [];
        list.push(g.clone().applyMatrix4(p.matrix));
        perPart.set(part, list);
      }
    }
    for (const s of split.values()) for (const g of s.parts.values()) g.dispose();
    this.mats = new CarMaterials(map);
    for (const part of PARTS) {
      const list = perPart.get(part);
      if (!list || list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.mats.byPart[part]);
      mesh.name = `cars-${part}`;
      mesh.castShadow = part !== 'glass' && part !== 'head' && part !== 'tail' && part !== 'siren';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    const m = this.mats.byPart;
    this.reflective.push(m.paint, m.glass, m.chrome, m.trim);
  }

  private buildModelCars(placements: { template: THREE.Object3D; matrix: THREE.Matrix4 }[]): void {
    const byTemplate = new Map<THREE.Object3D, THREE.Matrix4[]>();
    for (const p of placements) byTemplate.set(p.template, [...(byTemplate.get(p.template) ?? []), p.matrix]);
    const added = new THREE.Group();
    for (const [t, mats] of byTemplate) added.add(instanced(t, mats));
    this.group.add(added);
    added.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const list: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) if (m instanceof THREE.MeshStandardMaterial) this.reflective.push(m);
    });
  }

  private buildShadows(mats: THREE.Matrix4[]): THREE.InstancedMesh {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: contactShadowTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, Math.max(1, mats.length));
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.count = mats.length;
    im.instanceMatrix.needsUpdate = true;
    im.renderOrder = 1;
    im.name = 'car-contact-shadows';
    im.computeBoundingSphere();
    return im;
  }

  /**
   * Per frame: lights by night amount (0 day … 1 night); reflections re-captured when the light
   * has changed enough (a few times per day / night cycle — a capture is six small renders).
   */
  update(dt: number, night: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    this.time += dt;
    const m = this.mats?.byPart;
    if (m) {
      m.head.emissiveIntensity = 0.02 + night * 3.4;
      m.tail.emissiveIntensity = 0.05 + night * 2.6;
      // Police light bar: slow pulse at night.
      m.siren.emissiveIntensity = night * (1.6 + 1.4 * Math.max(0, Math.sin(this.time * 5)));
    }
    if (!this.reflections) {
      if (this.env) this.setEnv(null);
      return;
    }
    if (this.env && Math.abs(night - this.envNight) < 0.12) return;
    this.capture(renderer, scene, night);
  }

  private capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, night: number): void {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const hidden = this.group.visible;
    this.group.visible = false; // cars don't reflect themselves
    const target = pmrem.fromScene(scene, 0.02, 0.5, 140, {
      size: 128,
      position: new THREE.Vector3(0, 3, 0),
    });
    this.group.visible = hidden;
    pmrem.dispose();
    this.setEnv(target);
    this.envNight = night;
  }

  private setEnv(target: THREE.WebGLRenderTarget | null): void {
    const old = this.env;
    this.env = target;
    const recompile = (old === null) !== (target === null);
    for (const mat of this.reflective) {
      mat.envMap = target?.texture ?? null; // null → falls back to the scene environment
      if (recompile) mat.needsUpdate = true;
    }
    old?.dispose();
  }

  dispose(): void {
    this.setEnv(null);
  }
}
