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
  | 'trafficLight'
  | 'sign'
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
  trafficLight: 'models/street/traffic-light.glb',
  sign: 'models/street/road-sign-warning.glb',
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
  axe: { file: 'models/weapons/axe.glb', forward: '+z', length: 0.9, grip: 0.1 },
  smg: { file: 'models/weapons/smg.glb', forward: '-x', length: 0.55, grip: 'origin' },
  rifle: { file: 'models/weapons/rifle.glb', forward: '-x', length: 0.95, grip: 'origin' },
  sniper: { file: 'models/weapons/sniper.glb', forward: '-x', length: 1.25, grip: 'origin' },
  grenade: { file: 'models/weapons/grenade.glb', forward: '+z', length: 0.16, grip: 0.5 },
};

/** Animation clips used by characters (Quaternius "Ultimate Modular" rig, shared by all variants). */
export const ANIM_CLIPS = {
  idle: 'Idle',
  idleNeutral: 'Idle_Neutral',
  idleGun: 'Idle_Gun',
  aimGun: 'Idle_Gun_Pointing',
  shootGun: 'Idle_Gun_Shoot',
  idleMelee: 'Idle_Sword',
  walk: 'Walk',
  run: 'Run',
  runBack: 'Run_Back',
  runLeft: 'Run_Left',
  runRight: 'Run_Right',
  runShoot: 'Run_Shoot',
  punchLeft: 'Punch_Left',
  punchRight: 'Punch_Right',
  kick: 'Kick_Right',
  slash: 'Sword_Slash',
  roll: 'Roll',
  hit: 'HitRecieve',
  hit2: 'HitRecieve_2',
  death: 'Death',
  interact: 'Interact',
} as const;
export type AnimName = keyof typeof ANIM_CLIPS;

/** Upper-body bones (everything above the hips); the rest belongs to the lower body. */
const UPPER_BODY = /abdomen|torso|chest|neck|head|shoulder|arm|wrist|index|middle|ring|pinky|thumb/i;

export interface ClipSet {
  full: THREE.AnimationClip;
  upper: THREE.AnimationClip;
  lower: THREE.AnimationClip;
}

const CHARACTER_HEIGHT = 1.95;

export interface CharacterAsset {
  create(): THREE.Object3D;
  clips: Partial<Record<AnimName, ClipSet>>;
  /** Hand-bone-local rotation that makes a held weapon point straight ahead in the aim pose. */
  gripOffset: THREE.Quaternion;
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

/**
 * Bakes a static model made of plain-colour materials into ONE mesh with vertex colours
 * (1 draw call). Textured models are returned unchanged.
 */
function bakeFlatColors(model: THREE.Object3D): THREE.Object3D {
  model.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  let ok = true;
  model.traverse((o) => {
    if (!ok || !(o instanceof THREE.Mesh)) return;
    const mat = Array.isArray(o.material) ? undefined : o.material;
    if (!(mat instanceof THREE.MeshStandardMaterial) || mat.map) {
      ok = false;
      return;
    }
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes))
      if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) colors.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    parts.push(g);
  });
  if (!ok || parts.length < 2) return model;
  const merged = mergeGeometries(parts, false);
  if (!merged) return model;
  const mesh = new THREE.Mesh(
    merged,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }),
  );
  mesh.castShadow = true;
  return mesh;
}

/** Orients + scales a weapon so forward = +Z, grip at the origin, length in meters. */
function orientWeapon(source: THREE.Object3D, spec: WeaponSpec): THREE.Group {
  const model = bakeFlatColors(source);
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
 * Merges a character's skinned parts (plain colour materials, optional vertex colours) into ONE
 * skinned mesh → one draw call per character.
 *
 * Parts may be bound in different spaces (different bind / inverse-bind matrices), so every
 * vertex is first evaluated through its own part's skinning at the current rest pose (world
 * space), then the merged mesh is re-bound to a fresh skeleton built from the same bones.
 */
function mergeCharacter(root: THREE.Object3D): void {
  const skip = (why: string): void => {
    if (import.meta.env.DEV) console.warn(`character merge skipped: ${why}`);
  };
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) meshes.push(o);
  });
  const first = meshes[0];
  if (!first || meshes.length < 2) return;
  root.updateMatrixWorld(true);
  const bones = first.skeleton.bones;
  const rootInv = root.matrixWorld.clone().invert();
  const pos = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const boneMat = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();
  const parts: THREE.BufferGeometry[] = [];
  for (const m of meshes) {
    const mats: THREE.Material[] = Array.isArray(m.material) ? m.material : [m.material];
    const mat = mats[0];
    if (mats.length !== 1 || !(mat instanceof THREE.MeshStandardMaterial) || mat.map) return skip('material');
    const remap = m.skeleton.bones.map((b) => bones.indexOf(b));
    if (remap.some((i) => i < 0)) return skip('bones differ');
    const src = m.geometry; // original vertices: applyBoneTransform indexes into this geometry
    const n = src.getAttribute('position').count;
    const si = src.getAttribute('skinIndex');
    const sw = src.getAttribute('skinWeight');
    const sn = src.getAttribute('normal');
    const vc = src.getAttribute('color');
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const idx = new Uint16Array(n * 4);
    const weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i += 1) {
      // Position: this part's own skinning (bind space → mesh space) → world → root-local.
      pos.fromBufferAttribute(src.getAttribute('position'), i);
      m.applyBoneTransform(i, pos);
      pos.applyMatrix4(m.matrixWorld).applyMatrix4(rootInv);
      positions.set([pos.x, pos.y, pos.z], i * 3);
      // Weights (renormalised: quantised weights may come back raw) + dominant joint.
      let sum = 0;
      let dom = 0;
      let domW = -1;
      for (let k = 0; k < 4; k += 1) {
        const w = sw.getComponent(i, k);
        sum += w;
        if (w > domW) {
          domW = w;
          dom = si.getComponent(i, k);
        }
      }
      for (let k = 0; k < 4; k += 1) {
        weights[i * 4 + k] = sum > 0 ? sw.getComponent(i, k) / sum : k === 0 ? 1 : 0;
        idx[i * 4 + k] = remap[si.getComponent(i, k)] ?? 0;
      }
      // Normal: transformed like the dominant joint (good enough for flat low-poly shading).
      const bone = m.skeleton.bones[dom];
      const inv = m.skeleton.boneInverses[dom];
      if (sn && bone && inv) {
        boneMat.multiplyMatrices(bone.matrixWorld, inv).multiply(m.bindMatrix);
        boneMat.premultiply(rootInv);
        normalMat.getNormalMatrix(boneMat);
        nrm.fromBufferAttribute(sn, i).applyMatrix3(normalMat).normalize();
        normals.set([nrm.x, nrm.y, nrm.z], i * 3);
      }
      const r = vc ? vc.getX(i) : 1;
      const gg = vc ? vc.getY(i) : 1;
      const b = vc ? vc.getZ(i) : 1;
      colors.set([mat.color.r * r, mat.color.g * gg, mat.color.b * b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const index = src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, k) => k);
    g.setIndex(index);
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  if (!merged) return skip('merge failed');
  const mesh = new THREE.SkinnedMesh(
    merged,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
  );
  mesh.name = 'character';
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.updateMatrixWorld(true);
  // Fresh skeleton: inverse bind matrices from the current (rest) bone transforms.
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  for (const m of meshes) m.removeFromParent();
}

function splitClip(clip: THREE.AnimationClip): ClipSet {
  const bone = (t: THREE.KeyframeTrack): string => t.name.split('.')[0] ?? '';
  return {
    full: clip,
    upper: new THREE.AnimationClip(
      `${clip.name}#upper`,
      clip.duration,
      clip.tracks.filter((t) => UPPER_BODY.test(bone(t))),
    ),
    lower: new THREE.AnimationClip(
      `${clip.name}#lower`,
      clip.duration,
      clip.tracks.filter((t) => !UPPER_BODY.test(bone(t))),
    ),
  };
}

export function findBoneByName(root: THREE.Object3D, pattern: RegExp): THREE.Bone | null {
  const found: THREE.Bone[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Bone && pattern.test(o.name)) found.push(o);
  });
  return found[0] ?? null;
}

const scratchQ = new THREE.Quaternion();
const scratchM = new THREE.Matrix4();
const scratchFwd = new THREE.Vector3();

/** Finds the hand-local rotation that points a held weapon forward in the aim pose. */
function calibrateGrip(template: THREE.Object3D, aim: THREE.AnimationClip | undefined): THREE.Quaternion {
  const probe = cloneSkinned(template);
  const handBone = findBoneByName(probe, /wrist\.?r$|hand.?r$/i);
  if (!handBone || !aim) return new THREE.Quaternion();
  const mixer = new THREE.AnimationMixer(probe);
  mixer.clipAction(aim).play();
  mixer.update(aim.duration * 0.5);
  probe.updateMatrixWorld(true);
  probe.getWorldDirection(scratchFwd); // character forward (+Z)
  scratchM.lookAt(scratchFwd, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const desired = new THREE.Quaternion().setFromRotationMatrix(scratchM);
  handBone.getWorldQuaternion(scratchQ);
  return scratchQ.invert().multiply(desired);
}

export async function loadAssets(onProgress: (fraction: number) => void): Promise<ModelLibrary> {
  const loader = new GLTFLoader();
  const characterFiles = assetList.filter((p) => p.startsWith('models/characters/') && p.endsWith('.glb'));
  const animationFile = 'models/animations/humanoid.glb';
  const carFiles = assetList.filter((p) => p.startsWith('models/cars/') && p.endsWith('.glb'));
  const buildingFiles = assetList.filter(
    (p) => p.startsWith('models/buildings/building-') && p.endsWith('.glb'),
  );
  const buildingLowFiles = assetList.filter(
    (p) => p.startsWith('models/buildings-low/') && p.endsWith('.glb'),
  );
  const wanted = [
    animationFile,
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
  /** Building models share the city colour atlas; tag it so night lighting can light windows. */
  const building = (path: string): THREE.Object3D | null => {
    const s = scene(path);
    s?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.userData.buildingAtlas = true;
    });
    return s;
  };

  const characters: CharacterAsset[] = [];
  const animGltf = loaded.get(animationFile);
  const clipLib: Partial<Record<AnimName, ClipSet>> = {};
  for (const [name, clipName] of Object.entries(ANIM_CLIPS) as [AnimName, string][]) {
    const pool = [...(animGltf?.animations ?? [])];
    const clip = pool.find((a) => a.name === clipName || a.name.endsWith(`|${clipName}`));
    if (clip) clipLib[name] = splitClip(clip);
  }
  let gripOffset: THREE.Quaternion | null = null;
  for (const file of characterFiles) {
    const gltf = loaded.get(file);
    if (!gltf) continue;
    const template = gltf.scene;
    // Measure on the original meshes (a freshly merged skinned mesh has no reliable bounds yet).
    const box = new THREE.Box3().setFromObject(template);
    const h = box.max.y - box.min.y;
    if (h > 0) template.scale.multiplyScalar(CHARACTER_HEIGHT / h);
    mergeCharacter(template);
    // Every variant shares the rig, so one calibration fits all.
    gripOffset ??= calibrateGrip(template, clipLib.aimGun?.full);
    const offset = gripOffset;
    characters.push({ clips: clipLib, gripOffset: offset, create: () => cloneSkinned(template) });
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
    buildings: buildingFiles.map(building).filter((s): s is THREE.Object3D => s !== null),
    buildingsLow: buildingLowFiles.map(building).filter((s): s is THREE.Object3D => s !== null),
    prop: (role) => props.get(role) ?? null,
    weapon: (id) => weapons.get(id)?.clone() ?? null,
    loadedCount: loaded.size,
  };
}
