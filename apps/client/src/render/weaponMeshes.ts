/**
 * Procedural low-poly weapons (used when no weapon GLBs are present). Each weapon is a single
 * merged, vertex-coloured geometry shared by every instance → 1 draw call per weapon.
 * Convention: forward is +Z, grip at the origin.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponId } from '@street-arena/shared';
import type { ModelLibrary } from './assets';

const COLORS = {
  wood: 0xb07a45,
  darkWood: 0x6a4325,
  steel: 0xcfd5db,
  gunmetal: 0x2c2f33,
  grip: 0x1b1b1b,
};

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });
const cache = new Map<WeaponId, THREE.BufferGeometry>();

function piece(
  geo: THREE.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.translate(x, y, z);
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const c = new THREE.Color(color).convertSRGBToLinear();
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  return g;
}

const cyl = (r1: number, r2: number, len: number): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(r1, r2, len, 8).rotateX(Math.PI / 2);
const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);

function buildGeometry(id: Exclude<WeaponId, 'fists'>): THREE.BufferGeometry {
  let parts: THREE.BufferGeometry[] = [];
  switch (id) {
    case 'bat':
      parts = [
        piece(cyl(0.055, 0.03, 0.85), COLORS.wood, 0, 0, 0.35),
        piece(cyl(0.036, 0.036, 0.18), COLORS.grip, 0, 0, -0.02),
      ];
      break;
    case 'knife':
      parts = [
        piece(box(0.03, 0.06, 0.24), COLORS.steel, 0, 0, 0.17),
        piece(box(0.045, 0.05, 0.12), COLORS.grip, 0, 0, 0),
      ];
      break;
    case 'pistol':
      parts = [
        piece(box(0.06, 0.08, 0.26), COLORS.gunmetal, 0, 0.05, 0.1),
        piece(box(0.05, 0.14, 0.07), COLORS.grip, 0, -0.03, 0),
      ];
      break;
    case 'axe':
      parts = [
        piece(cyl(0.035, 0.035, 0.8), COLORS.darkWood, 0, 0, 0.3),
        piece(box(0.04, 0.22, 0.14), COLORS.steel, 0, 0.08, 0.64),
      ];
      break;
    case 'smg':
      parts = [
        piece(box(0.06, 0.09, 0.4), COLORS.gunmetal, 0, 0.05, 0.12),
        piece(box(0.05, 0.16, 0.06), COLORS.grip, 0, -0.04, 0),
        piece(box(0.04, 0.14, 0.05), COLORS.grip, 0, -0.06, 0.16),
      ];
      break;
    case 'rifle':
      parts = [
        piece(cyl(0.025, 0.025, 0.5), COLORS.gunmetal, 0, 0.05, 0.5),
        piece(box(0.07, 0.1, 0.45), COLORS.gunmetal, 0, 0.03, 0.12),
        piece(box(0.05, 0.18, 0.08), COLORS.darkWood, 0, -0.05, 0.16),
        piece(box(0.06, 0.12, 0.28), COLORS.darkWood, 0, 0, -0.22),
      ];
      break;
    case 'sniper':
      parts = [
        piece(cyl(0.022, 0.022, 0.8), COLORS.gunmetal, 0, 0.05, 0.62),
        piece(box(0.07, 0.09, 0.5), COLORS.gunmetal, 0, 0.03, 0.1),
        piece(cyl(0.035, 0.035, 0.28), COLORS.grip, 0, 0.13, 0.12),
        piece(box(0.06, 0.12, 0.3), COLORS.darkWood, 0, 0, -0.25),
      ];
      break;
    case 'grenade':
      parts = [
        piece(new THREE.IcosahedronGeometry(0.07, 1), 0x3f5d2a, 0, 0, 0),
        piece(box(0.03, 0.05, 0.03), COLORS.steel, 0, 0.08, 0),
      ];
      break;
    case 'shotgun':
      parts = [
        piece(cyl(0.03, 0.03, 0.65), COLORS.gunmetal, 0, 0.04, 0.38),
        piece(box(0.07, 0.08, 0.28), COLORS.darkWood, 0, 0, 0.18),
        piece(box(0.06, 0.12, 0.3), COLORS.darkWood, 0, -0.03, -0.14),
      ];
      break;
  }
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error(`failed to build weapon ${id}`);
  return merged;
}

/** Builds a held weapon (forward = +Z, grip at origin), or null for fists. */
export function createWeaponMesh(id: WeaponId, models: ModelLibrary): THREE.Object3D | null {
  if (id === 'fists') return null;
  const custom = models.weapon(id);
  if (custom) return custom; // already oriented: forward = +Z, grip at the origin, real size
  let geo = cache.get(id);
  if (!geo) {
    geo = buildGeometry(id);
    cache.set(id, geo);
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  return mesh;
}

/** Pickup version: normalised to ~0.8 m long, lying almost flat and slightly tilted. */
export function createWeaponPickupMesh(id: WeaponId, models: ModelLibrary): THREE.Object3D {
  const holder = new THREE.Group();
  const w = createWeaponMesh(id, models);
  if (w) {
    const size = new THREE.Box3().setFromObject(w).getSize(new THREE.Vector3());
    const len = Math.max(size.x, size.y, size.z, 1e-3);
    w.scale.multiplyScalar(Math.min(2.4, Math.max(1, 0.8 / len)));
    w.rotation.x = -0.35;
    // centre the weapon on the pickup's spin axis
    const c = new THREE.Box3().setFromObject(w).getCenter(new THREE.Vector3());
    w.position.sub(c);
    holder.add(w);
  }
  return holder;
}
