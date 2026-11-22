/**
 * CC0 model loading (Quaternius characters/weapons, Kenney city/cars/props — see CREDITS.md).
 * Everything has a procedural fallback, so missing files never break the game. Files under
 * public/assets/models are discovered at build time via `virtual:asset-list`.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { PickupWeaponId } from '@street-arena/shared';
import assetList from 'virtual:asset-list';

export type PropRole =
  | 'crate'
  | 'crateLarge'
  | 'barrel'
  | 'dumpster'
  | 'lamp'
  | 'barrier'
  | 'cone'
  | 'tree'
  | 'treeSmall'
  | 'planter'
  | 'hydrant'
  | 'trash'
  | 'medkit';

const PROP_FILES: Record<PropRole, string> = {
  crate: 'models/crates/box.glb',
  crateLarge: 'models/crates/box-large.glb',
  barrel: 'models/crates/barrel.glb',
  dumpster: 'models/street/dumpster.glb',
  lamp: 'models/street/light-curved.glb',
  barrier: 'models/street/construction-barrier.glb',
  cone: 'models/street/construction-cone.glb',
  tree: 'models/nature/tree-large.glb',
  treeSmall: 'models/nature/tree-small.glb',
  planter: 'models/nature/planter.glb',
  hydrant: 'models/street/hydrant.glb',
  trash: 'models/street/trash-bags.glb',
  medkit: 'models/items/medkit.glb',
};

type Axis = '+x' | '-x' | '+y' | '+z';
interface WeaponSpec {
  file: string;
  /** Model axis the weapon points along (barrel / blade / bat head). */
  forward: Axis;
  /** Length in meters along the forward axis. */
  length: number;
  /** Grip position: fraction along the forward axis from the back end, or the model origin. */
  grip: number | 'origin';
}

const WEAPON_SPECS: Record<PickupWeaponId, WeaponSpec> = {
  bat: { file: 'models/weapons/bat.glb', forward: '+z', length: 0.95, grip: 0.12 },
  knife: { file: 'models/weapons/knife.glb', forward: '+y', length: 0.45, grip: 0.18 },
  pistol: { file: 'models/weapons/pistol.glb', forward: '-x', length: 0.3, grip: 'origin' },
  shotgun: { file: 'models/weapons/shotgun.glb', forward: '-x', length: 0.95, grip: 'origin' },
};

export type AnimName = 'idle' | 'run' | 'punch' | 'swing' | 'shoot' | 'hit' | 'death';
const ANIM_PATTERNS: Record<AnimName, RegExp> = {
  idle: /(^|[_|])idle$/i,
  run: /(^|[_|])run$/i,
  punch: /punch/i,
  swing: /sword|swing|slash/i,
  shoot: /shoot/i,
  hit: /hit|receive|recieve/i,
  death: /death|die$/i,
};
const CHARACTER_HEIGHT = 2.0;

export interface CharacterAsset {
  create(): THREE.Object3D;
  clips: Partial<Record<AnimName, THREE.AnimationClip>>;
}

export interface ModelLibrary {
  /** Character variants (one is picked per player). Empty → procedural characters. */
  characters: CharacterAsset[];
  /** Raw car templates (Kenney: length along Z). */
  cars: THREE.Object3D[];
  /** Raw building templates (Kenney commercial kit; front faces +Z). */
  buildings: THREE.Object3D[];
  /** Low-detail building templates for tiles nobody looks at closely (back rows, skyline). */
  buildingsLow: THREE.Object3D[];
  prop(role: PropRole): THREE.Object3D | null;
  /** Weapon oriented forward = +Z, grip at the origin, sized in meters. */
  weapon(id: PickupWeaponId): THREE.Object3D | null;
  loadedCount: number;
}

const available = new Set(assetList);

export function hasAsset(path: string): boolean {
  return available.has(path);
}

function prepare(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

/** Rotation that maps the given model axis onto +Z. */
function axisToZ(axis: Axis): THREE.Euler {
  switch (axis) {
    case '+z':
      return new THREE.Euler(0, 0, 0);
    case '-x':
      return new THREE.Euler(0, Math.PI / 2, 0);
    case '+x':
      return new THREE.Euler(0, -Math.PI / 2, 0);
    case '+y':
      return new THREE.Euler(Math.PI / 2, 0, 0);
  }
}

/** Orients + scales a weapon so forward = +Z, grip at the origin, length in meters. */
function orientWeapon(model: THREE.Object3D, spec: WeaponSpec): THREE.Group {
  const inner = new THREE.Group();
  inner.add(model);
  inner.rotation.copy(axisToZ(spec.forward));
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const s = spec.length / Math.max(size.z, 1e-6);
  inner.scale.setScalar(s);
  inner.updateMatrixWorld(true);
  const scaled = new THREE.Box3().setFromObject(inner);
  if (spec.grip !== 'origin') {
    const c = scaled.getCenter(new THREE.Vector3());
    const gz = scaled.min.z + (scaled.max.z - scaled.min.z) * spec.grip;
    inner.position.set(-c.x, -c.y, -gz);
  }
  const outer = new THREE.Group();
  outer.add(inner);
  return outer;
}

/**
 * Merges a character's skinned primitives (plain colour materials) into ONE skinned mesh with
 * vertex colours → one draw call per character. Falls back to the original on any mismatch.
 */
function mergeCharacter(root: THREE.Object3D): void {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) meshes.push(o);
  });
  const first = meshes[0];
  if (!first || meshes.length < 2) return;
  if (meshes.some((m) => m.skeleton !== first.skeleton || !m.matrix.equals(first.matrix))) return;
  const parts: THREE.BufferGeometry[] = [];
  for (const m of meshes) {
    const mats: THREE.Material[] = Array.isArray(m.material) ? m.material : [m.material];
    const mat = mats[0];
    if (mats.length !== 1 || !(mat instanceof THREE.MeshStandardMaterial) || mat.map) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) colors.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  }
  let merged: THREE.BufferGeometry | null;
  try {
    merged = mergeGeometries(parts, false);
  } catch {
    return; // incompatible attributes — keep the original meshes
  }
  if (!merged) return;
  const mesh = new THREE.SkinnedMesh(
    merged,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  );
  mesh.name = 'character';
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  first.parent?.add(mesh);
  mesh.position.copy(first.position);
  mesh.quaternion.copy(first.quaternion);
  mesh.scale.copy(first.scale);
  mesh.bind(first.skeleton, first.bindMatrix);
  for (const m of meshes) m.removeFromParent();
}

export async function loadAssets(onProgress: (fraction: number) => void): Promise<ModelLibrary> {
  const loader = new GLTFLoader();
  const characterFiles = assetList.filter((p) => p.startsWith('models/characters/') && p.endsWith('.glb'));
  const carFiles = assetList.filter((p) => p.startsWith('models/cars/') && p.endsWith('.glb'));
  const buildingFiles = assetList.filter(
    (p) => p.startsWith('models/buildings/building-') && p.endsWith('.glb'),
  );
  const buildingLowFiles = assetList.filter(
    (p) => p.startsWith('models/buildings-low/') && p.endsWith('.glb'),
  );
  const wanted = [
    ...characterFiles,
    ...carFiles,
    ...buildingFiles,
    ...buildingLowFiles,
    ...Object.values(PROP_FILES),
    ...Object.values(WEAPON_SPECS).map((w) => w.file),
  ].filter((p) => available.has(p));

  const loaded = new Map<string, GLTF>();
  let done = 0;
  onProgress(wanted.length === 0 ? 1 : 0);
  await Promise.all(
    wanted.map(async (path) => {
      try {
        loaded.set(path, await loader.loadAsync(`/assets/${path}`));
      } catch (err) {
        console.warn(`Asset failed to load, using placeholder: ${path}`, err);
      } finally {
        done += 1;
        onProgress(done / wanted.length);
      }
    }),
  );

  const scene = (path: string): THREE.Object3D | null => {
    const g = loaded.get(path);
    if (!g) return null;
    prepare(g.scene);
    return g.scene;
  };

  const characters: CharacterAsset[] = [];
  for (const file of characterFiles) {
    const gltf = loaded.get(file);
    if (!gltf) continue;
    const template = gltf.scene;
    // Measure on the original meshes (a freshly merged skinned mesh has no reliable bounds yet).
    const box = new THREE.Box3().setFromObject(template);
    const h = box.max.y - box.min.y;
    if (h > 0) template.scale.multiplyScalar(CHARACTER_HEIGHT / h);
    mergeCharacter(template);
    const clips: Partial<Record<AnimName, THREE.AnimationClip>> = {};
    for (const name of Object.keys(ANIM_PATTERNS) as AnimName[]) {
      const pattern = ANIM_PATTERNS[name];
      const clip = gltf.animations.find((a) => pattern.test(a.name));
      if (clip) clips[name] = clip;
    }
    characters.push({ clips, create: () => cloneSkinned(template) });
  }

  const weapons = new Map<PickupWeaponId, THREE.Group>();
  for (const [id, spec] of Object.entries(WEAPON_SPECS) as [PickupWeaponId, WeaponSpec][]) {
    const s = scene(spec.file);
    if (s) weapons.set(id, orientWeapon(s, spec));
  }

  const props = new Map<PropRole, THREE.Object3D>();
  for (const [role, file] of Object.entries(PROP_FILES) as [PropRole, string][]) {
    const s = scene(file);
    if (s) props.set(role, s);
  }

  return {
    characters,
    cars: carFiles.map(scene).filter((s): s is THREE.Object3D => s !== null),
    buildings: buildingFiles.map(scene).filter((s): s is THREE.Object3D => s !== null),
    buildingsLow: buildingLowFiles.map(scene).filter((s): s is THREE.Object3D => s !== null),
    prop: (role) => props.get(role) ?? null,
    weapon: (id) => weapons.get(id)?.clone() ?? null,
    loadedCount: loaded.size,
  };
}
