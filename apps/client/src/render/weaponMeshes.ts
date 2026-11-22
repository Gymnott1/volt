/** Procedural low-poly weapon meshes (used when no weapon GLBs are present). Shared geo/materials. */
import * as THREE from 'three';
import type { WeaponId } from '@street-arena/shared';
import type { ModelLibrary } from './assets';

const mats = {
  wood: new THREE.MeshStandardMaterial({ color: 0xb07a45, roughness: 0.7 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x6a4325, roughness: 0.8 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xcfd5db, roughness: 0.3, metalness: 0.8 }),
  gunmetal: new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.45, metalness: 0.6 }),
  grip: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.9 }),
};

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Builds a weapon whose "forward" is +Z and whose grip is at the origin. */
export function createWeaponMesh(id: WeaponId, models: ModelLibrary): THREE.Object3D | null {
  if (id === 'fists') return null;
  const custom = models.weapon(id);
  if (custom) {
    // GLB weapons are normalised along X; point them forward (+Z).
    custom.rotation.y = -Math.PI / 2;
    return custom;
  }
  const g = new THREE.Group();
  switch (id) {
    case 'bat':
      g.add(
        part(new THREE.CylinderGeometry(0.055, 0.03, 0.85, 8).rotateX(Math.PI / 2), mats.wood, 0, 0, 0.35),
      );
      g.add(
        part(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8).rotateX(Math.PI / 2), mats.grip, 0, 0, -0.02),
      );
      break;
    case 'knife':
      g.add(part(new THREE.BoxGeometry(0.03, 0.06, 0.24), mats.steel, 0, 0, 0.17));
      g.add(part(new THREE.BoxGeometry(0.045, 0.05, 0.12), mats.grip, 0, 0, 0));
      break;
    case 'pistol':
      g.add(part(new THREE.BoxGeometry(0.06, 0.08, 0.26), mats.gunmetal, 0, 0.05, 0.1));
      g.add(part(new THREE.BoxGeometry(0.05, 0.14, 0.07), mats.grip, 0, -0.03, 0));
      break;
    case 'shotgun':
      g.add(
        part(
          new THREE.CylinderGeometry(0.03, 0.03, 0.65, 8).rotateX(Math.PI / 2),
          mats.gunmetal,
          0,
          0.04,
          0.38,
        ),
      );
      g.add(part(new THREE.BoxGeometry(0.07, 0.08, 0.28), mats.darkWood, 0, 0.0, 0.18));
      g.add(part(new THREE.BoxGeometry(0.06, 0.12, 0.3), mats.darkWood, 0, -0.03, -0.14));
      break;
  }
  return g;
}

/** Larger floating version used for weapon pickups lying in the world. */
export function createWeaponPickupMesh(id: WeaponId, models: ModelLibrary): THREE.Object3D {
  const w = createWeaponMesh(id, models) ?? new THREE.Group();
  const holder = new THREE.Group();
  w.scale.multiplyScalar(1.6);
  w.rotation.x = Math.PI / 2.4;
  holder.add(w);
  return holder;
}
