/**
 * Placement helpers for model templates: fit a model into a collision footprint, and render many
 * placements of the same template as InstancedMeshes (one draw call per template part).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface TemplateBounds {
  size: THREE.Vector3;
  center: THREE.Vector3;
  minY: number;
}

const boundsCache = new WeakMap<THREE.Object3D, TemplateBounds>();

export function templateBounds(t: THREE.Object3D): TemplateBounds {
  let b = boundsCache.get(t);
  if (!b) {
    t.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(t);
    b = {
      size: box.getSize(new THREE.Vector3()),
      center: box.getCenter(new THREE.Vector3()),
      minY: box.min.y,
    };
    boundsCache.set(t, b);
  }
  return b;
}

export interface FitOptions {
  cx: number;
  cz: number;
  /** Footprint along world X / Z (meters). */
  w: number;
  d: number;
  /** Rotation about Y (radians). Use multiples of PI/2 for exact footprints. */
  rotY?: number;
  /** Target height in meters; default keeps proportions (average of the horizontal scales). */
  h?: number;
  /** Uniform scale instead of stretching to the footprint (keeps proportions, fits inside). */
  uniform?: boolean;
  y?: number;
}

/** Matrix placing `t` (any pack units) so its bounding box fills the footprint. */
export function fitMatrix(t: THREE.Object3D, o: FitOptions): THREE.Matrix4 {
  const b = templateBounds(t);
  const rot = o.rotY ?? 0;
  const quarter = Math.abs(Math.round(rot / (Math.PI / 2))) % 2 === 1;
  const lw = quarter ? o.d : o.w; // footprint along the model's local X
  const ld = quarter ? o.w : o.d; // footprint along the model's local Z
  let sx = lw / Math.max(b.size.x, 1e-6);
  let sz = ld / Math.max(b.size.z, 1e-6);
  if (o.uniform) {
    const s = Math.min(sx, sz);
    sx = s;
    sz = s;
  }
  const sy = o.h !== undefined ? o.h / Math.max(b.size.y, 1e-6) : (sx + sz) / 2;
  const m = new THREE.Matrix4().makeTranslation(o.cx, o.y ?? 0, o.cz);
  m.multiply(new THREE.Matrix4().makeRotationY(rot));
  m.multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
  m.multiply(new THREE.Matrix4().makeTranslation(-b.center.x, -b.minY, -b.center.z));
  return m;
}

export interface InstanceOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Optional material transform (e.g. cutaway); called once per source material. */
  material?: (m: THREE.Material) => THREE.Material;
}

/**
 * Copy of `g` with float attributes. Optimised (meshopt / quantised) models store positions and
 * normals as normalised integers; baking a transform into those would clamp everything to ±1.
 */
export function floatGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) {
    const a = out.getAttribute(name);
    if (!(a instanceof THREE.BufferAttribute) && !(a instanceof THREE.InterleavedBufferAttribute)) continue;
    if (a.array instanceof Float32Array && !a.normalized && !(a instanceof THREE.InterleavedBufferAttribute))
      continue;
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i += 1)
      for (let k = 0; k < a.itemSize; k += 1) f[i * a.itemSize + k] = a.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
  }
  return out;
}

/** Per-template cache of "one geometry per material" (template parts merged, transforms baked). */
const mergedCache = new WeakMap<
  THREE.Object3D,
  { geometry: THREE.BufferGeometry; material: THREE.Material }[]
>();

function mergedParts(t: THREE.Object3D): { geometry: THREE.BufferGeometry; material: THREE.Material }[] {
  const cached = mergedCache.get(t);
  if (cached) return cached;
  t.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const out: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
  t.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.SkinnedMesh) return;
    if (Array.isArray(o.material)) {
      out.push({
        geometry: floatGeometry(o.geometry).applyMatrix4(o.matrixWorld),
        material: o.material[0] ?? new THREE.MeshStandardMaterial(),
      });
      return;
    }
    const g = floatGeometry(o.geometry).applyMatrix4(o.matrixWorld);
    const list = byMaterial.get(o.material) ?? [];
    list.push(g);
    byMaterial.set(o.material, list);
  });
  for (const [material, geos] of byMaterial) {
    let merged: THREE.BufferGeometry | null;
    try {
      merged = geos.length === 1 ? (geos[0] ?? null) : mergeGeometries(geos, false);
    } catch {
      merged = null;
    }
    if (merged) out.push({ geometry: merged, material });
    else for (const g of geos) out.push({ geometry: g, material });
  }
  mergedCache.set(t, out);
  return out;
}

/** Renders `t` at every matrix: one InstancedMesh (one draw call) per material in the template. */
export function instanced(
  t: THREE.Object3D,
  matrices: THREE.Matrix4[],
  opts: InstanceOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  if (matrices.length === 0) return group;
  for (const part of mergedParts(t)) {
    const material = opts.material ? opts.material(part.material) : part.material;
    const im = new THREE.InstancedMesh(part.geometry, material, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = opts.castShadow ?? true;
    im.receiveShadow = opts.receiveShadow ?? true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}
