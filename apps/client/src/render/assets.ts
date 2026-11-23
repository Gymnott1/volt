/**
 * Model loading. Base set: CC0 Quaternius characters / weapons and Kenney city / cars / props.
 * Optional realistic set: whatever `npm run assets` listed in assets/optimized/manifest.json
 * (vehicles, characters with Mixamo clips, props) replaces the matching base models; anything it
 * doesn't cover keeps the base model. Everything also has a procedural fallback, so missing files
 * never break the game. Files under public/assets are discovered at build time via
 * `virtual:asset-list`. See CREDITS.md for licenses.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  AssetManifestSchema,
  PROP_ROLES,
  VEHICLE_ROLES,
  type AssetManifest,
  type CharacterClip,
  type ManifestAsset,
  type PickupWeaponId,
} from '@street-arena/shared';
import assetList from 'virtual:asset-list';
import { restDifference, retargetClip } from './retarget';
import {
  characterSkinMaterial,
  PART_ID_ATTR,
  PART_REL_ATTR,
  partOf,
  SURFACE_ROUGHNESS_ATTR,
  surfaceRoughness,
} from './characterMaterial';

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
  swing: 'Sword_Slash',
  shootShotgun: 'Idle_Gun_Shoot',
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

/**
 * The same moves from the realistic (Mixamo) clip set: first clip present wins, so optional clips
 * (walk, strafes, roll) fall back to run.
 */
const MIXAMO_CLIPS: Record<AnimName, CharacterClip[]> = {
  swing: ['bat-swing', 'knife-slash'],
  shootShotgun: ['shotgun-shoot', 'pistol-shoot'],
  idle: ['idle'],
  idleNeutral: ['idle'],
  idleGun: ['pistol-idle', 'idle'],
  aimGun: ['pistol-idle', 'idle'],
  shootGun: ['pistol-shoot', 'shotgun-shoot'],
  idleMelee: ['idle'],
  walk: ['walk', 'run'],
  run: ['run'],
  runBack: ['run-back', 'run'],
  runLeft: ['strafe-left', 'run'],
  runRight: ['strafe-right', 'run'],
  runShoot: ['run'],
  punchLeft: ['punch-2', 'punch-1'],
  punchRight: ['punch-1'],
  kick: ['punch-3', 'punch-1'],
  slash: ['knife-slash', 'bat-swing'],
  roll: ['roll', 'run'],
  hit: ['hit'],
  hit2: ['hit'],
  death: ['death'],
  interact: ['pickup', 'idle'],
};

/** Upper-body bones (everything above the hips, Quaternius + Mixamo names); the rest is lower body. */
const UPPER_BODY =
  /abdomen|torso|chest|spine|neck|head|shoulder|arm|wrist|hand|index|middle|ring|pinky|thumb/i;

/** Right hand bone (weapon grip): Quaternius "Wrist.R", Mixamo "RightHand". */
export const RIGHT_HAND = /wrist\.?r$|hand.?r$|^righthand$/i;

export interface ClipSet {
  full: THREE.AnimationClip;
  upper: THREE.AnimationClip;
  lower: THREE.AnimationClip;
}

const CHARACTER_HEIGHT = 1.95;
/** Realistic characters get real-world proportions (the stylised ones have big heads). */
const REALISTIC_CHARACTER_HEIGHT = 1.85;
/** Head size of the stylised characters (1 = as modelled). */
const HEAD_SCALE = 0.88;

export interface CharacterAsset {
  create(): THREE.Object3D;
  clips: Partial<Record<AnimName, ClipSet>>;
  /** Hand-bone-local rotation that makes a held weapon point straight ahead in the aim pose. */
  gripOffset: THREE.Quaternion;
}

export interface ModelLibrary {
  /** Character variants (one is picked per player). Empty → procedural characters. */
  characters: CharacterAsset[];
  /**
   * Car pools, one per car type (map variants index into this list). Each pool holds the Kenney
   * model of that type, or the realistic manifest models with the same role (they replace only
   * their own type, so one download never turns every parked car into the same model). Realistic
   * templates have `userData.realistic` (fitted keeping proportions, own PBR materials).
   * All templates are long along Z.
   */
  cars: THREE.Object3D[][];
  /** Realistic assets in use (for the Credits screen). */
  credits: ManifestAsset[];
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

const MANIFEST = 'optimized/manifest.json';

/**
 * Real transmission (KHR_materials_transmission) makes three.js render the whole scene a second
 * time every frame; car windows look the same as plain transparent glass with reflections.
 */
function cheapGlass(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!(m instanceof THREE.MeshPhysicalMaterial) || m.transmission <= 0) continue;
      m.transmission = 0;
      // Transmission from a map = a whole-car atlas with only the windows clear: keep it opaque
      // (the texture's window colour reads as tinted glass). Uniform transmission = a glass-only
      // material: make it transparent.
      if (m.transmissionMap) {
        m.transmissionMap = null;
        m.needsUpdate = true;
        continue;
      }
      m.transparent = true;
      m.opacity = Math.min(m.opacity, 0.45);
      m.roughness = Math.min(m.roughness, 0.1);
      m.depthWrite = false;
    }
  });
}

/** Which realistic vehicle role replaces each Kenney car (the police car stays). */
const KENNEY_CAR_ROLE: Record<string, (typeof VEHICLE_ROLES)[number] | undefined> = {
  'hatchback-sports': 'hatchback',
  sedan: 'sedan',
  taxi: 'taxi',
  van: 'van',
  suv: 'pickup',
};

/** The realistic asset manifest, if one was generated and is valid. */
async function loadManifest(): Promise<AssetManifest | null> {
  if (!available.has(MANIFEST)) return null;
  try {
    const res = await fetch(`/assets/${MANIFEST}`);
    const parsed = AssetManifestSchema.safeParse(await res.json());
    if (parsed.success) return parsed.data;
    console.warn('assets/optimized/manifest.json is invalid; using the base models', parsed.error.issues[0]);
  } catch (err) {
    console.warn('assets/optimized/manifest.json could not be read; using the base models', err);
  }
  return null;
}

/** File of the wanted LOD (or the closest one the asset has). */
function lodFile(a: ManifestAsset, lod: number): string | null {
  const l = a.lods[Math.min(lod, a.lods.length - 1)];
  const path = l ? `optimized/${l.file}` : null;
  return path && available.has(path) ? path : null;
}

export interface LoadOptions {
  /** Needed for KTX2 textures (GPU format detection). */
  renderer?: THREE.WebGLRenderer;
  /** 0 = full detail, 1 ≈ 50 %, 2 ≈ 15 % (graphics preset). */
  lod?: 0 | 1 | 2;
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
  const partInfo: { g: THREE.BufferGeometry; positions: Float32Array; colors: Float32Array; name: string }[] =
    [];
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
    const rough = new Float32Array(n);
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
      const cr = mat.color.r * r;
      const cg = mat.color.g * gg;
      const cb = mat.color.b * b;
      colors.set([cr, cg, cb], i * 3);
      rough[i] = surfaceRoughness(cr, cg, cb);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute(SURFACE_ROUGHNESS_ATTR, new THREE.Float32BufferAttribute(rough, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const index = src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, k) => k);
    g.setIndex(index);
    parts.push(g);
    partInfo.push({ g, positions, colors, name: mat.name });
  }
  tagBodyParts(partInfo);
  const merged = mergeGeometries(parts, false);
  if (!merged) return skip('merge failed');
  // Bind-space height → meters (the template is scaled to CHARACTER_HEIGHT later).
  merged.computeBoundingBox();
  const bb = merged.boundingBox;
  const bindHeight = bb ? bb.max.y - bb.min.y : 0;
  const mesh = new THREE.SkinnedMesh(
    merged,
    characterSkinMaterial(bindHeight > 0 ? CHARACTER_HEIGHT / bindHeight : 1),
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

const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Appearance recolouring data for a merged character: each vertex gets a body part (skin, hair,
 * top, bottom or fixed — from its material name and height on the body) and its brightness relative
 * to the part's main colour, so a new colour keeps the model's light / dark detail.
 */
function tagBodyParts(
  parts: { g: THREE.BufferGeometry; positions: Float32Array; colors: Float32Array; name: string }[],
): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of parts)
    for (let i = 1; i < p.positions.length; i += 3) {
      const y = p.positions[i] ?? 0;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  const height = Math.max(1e-6, maxY - minY);
  const ids = parts.map((p) => {
    const n = p.positions.length / 3;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += 1) out[i] = partOf(p.name, ((p.positions[i * 3 + 1] ?? 0) - minY) / height);
    return out;
  });
  // Main colour per part: the material covering most of its vertices.
  const votes = new Map<number, Map<string, { n: number; l: number }>>();
  parts.forEach((p, k) => {
    const id = ids[k];
    if (!id) return;
    for (let i = 0; i < id.length; i += 1) {
      const part = id[i] ?? 0;
      const byMat = votes.get(part) ?? new Map<string, { n: number; l: number }>();
      const v = byMat.get(p.name) ?? {
        n: 0,
        l: lum(p.colors[i * 3] ?? 0, p.colors[i * 3 + 1] ?? 0, p.colors[i * 3 + 2] ?? 0),
      };
      v.n += 1;
      byMat.set(p.name, v);
      votes.set(part, byMat);
    }
  });
  const mainLum = new Map<number, number>();
  for (const [part, byMat] of votes) {
    const best = [...byMat.values()].sort((a, b) => b.n - a.n)[0];
    mainLum.set(part, Math.max(1e-4, best?.l ?? 1));
  }
  parts.forEach((p, k) => {
    const id = ids[k] ?? new Float32Array(0);
    const rel = new Float32Array(id.length);
    for (let i = 0; i < id.length; i += 1) {
      const l = lum(p.colors[i * 3] ?? 0, p.colors[i * 3 + 1] ?? 0, p.colors[i * 3 + 2] ?? 0);
      rel[i] = Math.min(2.2, Math.max(0.3, l / (mainLum.get(id[i] ?? 0) ?? 1)));
    }
    p.g.setAttribute(PART_ID_ATTR, new THREE.Float32BufferAttribute(id, 1));
    p.g.setAttribute(PART_REL_ATTR, new THREE.Float32BufferAttribute(rel, 1));
  });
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
  const handBone = findBoneByName(probe, RIGHT_HAND);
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

export async function loadAssets(
  onProgress: (fraction: number) => void,
  opts: LoadOptions = {},
): Promise<ModelLibrary> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let manifest = await loadManifest();
  if (manifest?.textures === 'ktx2') {
    if (opts.renderer) {
      const ktx2 = new KTX2Loader()
        .setTranscoderPath('/assets/optimized/basis/')
        .detectSupport(opts.renderer);
      loader.setKTX2Loader(ktx2);
    } else {
      manifest = null; // KTX2 needs a renderer to pick the GPU format
    }
  }
  const lod = opts.lod ?? 0;
  const realistic = (manifest?.assets ?? []).filter((a) => lodFile(a, lod) !== null);
  // Base characters / cars are only downloaded when no realistic replacement is listed.
  const hasReal = (kind: ManifestAsset['kind']): boolean => realistic.some((a) => a.kind === kind);
  const characterFiles = hasReal('character')
    ? []
    : assetList.filter((p) => p.startsWith('models/characters/') && p.endsWith('.glb'));
  const animationFile = 'models/animations/humanoid.glb';
  const carFiles = assetList.filter((p) => p.startsWith('models/cars/') && p.endsWith('.glb'));
  const buildingFiles = assetList.filter(
    (p) => p.startsWith('models/buildings/building-') && p.endsWith('.glb'),
  );
  const buildingLowFiles = assetList.filter(
    (p) => p.startsWith('models/buildings-low/') && p.endsWith('.glb'),
  );
  const wanted = [
    ...(hasReal('character') ? [] : [animationFile]),
    ...characterFiles,
    ...carFiles,
    ...buildingFiles,
    ...buildingLowFiles,
    ...Object.values(PROP_FILES),
    ...Object.values(WEAPON_SPECS).map((w) => w.file),
    ...realistic.map((a) => lodFile(a, lod) ?? ''),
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
  // Realistic characters (with their own Mixamo clips) replace the base set when there are any.
  const realChars = realistic.filter((a) => a.kind === 'character');
  for (const a of realChars) {
    const gltf = loaded.get(lodFile(a, lod) ?? '');
    if (!gltf) continue;
    const template = gltf.scene;
    prepare(template);
    const box = new THREE.Box3().setFromObject(template);
    const h = box.max.y - box.min.y;
    if (h > 0) template.scale.multiplyScalar(REALISTIC_CHARACTER_HEIGHT / h);
    const clips: Partial<Record<AnimName, ClipSet>> = {};
    for (const [name, wanted] of Object.entries(MIXAMO_CLIPS) as [AnimName, CharacterClip[]][]) {
      const clip = wanted.map((w) => gltf.animations.find((c) => c.name === w)).find((c) => c !== undefined);
      if (clip) clips[name] = splitClip(clip);
    }
    const offset = calibrateGrip(template, clips.aimGun?.full);
    characters.push({ clips, gripOffset: offset, create: () => cloneSkinned(template) });
  }
  // Rigs whose bones are oriented differently from the clips' rig (the Quaternius women) get
  // retargeted copies of the clips; one set per distinct rig.
  const rigClips = new Map<
    string,
    { clips: Partial<Record<AnimName, ClipSet>>; grip: THREE.Quaternion | null }
  >();
  const ARM_BONES = ['Shoulder.L', 'Shoulder.R', 'UpperArm.L', 'UpperArm.R', 'Abdomen', 'Torso'] as const;
  for (const file of characters.length > 0 ? [] : characterFiles) {
    const gltf = loaded.get(file);
    if (!gltf) continue;
    const template = gltf.scene;
    // Measure on the original meshes (a freshly merged skinned mesh has no reliable bounds yet).
    const box = new THREE.Box3().setFromObject(template);
    const h = box.max.y - box.min.y;
    if (h > 0) template.scale.multiplyScalar(CHARACTER_HEIGHT / h);
    mergeCharacter(template);
    // Slightly more natural proportions: the stylised heads are big (no clip animates scale).
    findBoneByName(template, /^head$/i)?.scale.setScalar(HEAD_SCALE);
    const animRig = animGltf?.scene;
    const differs = animRig !== undefined && restDifference(template, animRig, ARM_BONES) > 0.05;
    const key = differs
      ? ARM_BONES.map((n) =>
          findBoneByName(template, new RegExp(`^${n.replace('.', '\\.')}$`))
            ?.quaternion.toArray()
            .map((x) => x.toFixed(2))
            .join(','),
        ).join('|')
      : 'shared';
    let rig = rigClips.get(key);
    if (!rig) {
      let clips = clipLib;
      if (differs && animRig) {
        clips = {};
        for (const [name, set] of Object.entries(clipLib) as [AnimName, ClipSet][]) {
          clips[name] = splitClip(retargetClip(set.full, animRig, template));
        }
      }
      rig = { clips, grip: null };
      rigClips.set(key, rig);
    }
    // Rigs share clips, so one grip calibration per rig.
    rig.grip ??= calibrateGrip(template, rig.clips.aimGun?.full);
    characters.push({ clips: rig.clips, gripOffset: rig.grip, create: () => cloneSkinned(template) });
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
  const realProps = realistic.filter((a) => a.kind === 'prop');
  for (const a of realProps) {
    const s = scene(lodFile(a, lod) ?? '');
    const role = PROP_ROLES.find((r) => r === a.role);
    if (s && role) props.set(role, s);
  }

  // Realistic vehicles by role; each replaces the Kenney car of the same type.
  const realByRole = new Map<string, THREE.Object3D[]>();
  const usedCars = new Set<string>();
  for (const a of realistic.filter((x) => x.kind === 'vehicle').sort((x, y) => x.id.localeCompare(y.id))) {
    const s = scene(lodFile(a, lod) ?? '');
    if (!s) continue;
    s.userData.realistic = true;
    cheapGlass(s);
    realByRole.set(a.role, [...(realByRole.get(a.role) ?? []), s]);
  }
  const cars: THREE.Object3D[][] = [];
  for (const file of carFiles) {
    const kenney = scene(file);
    const role = KENNEY_CAR_ROLE[file.replace(/^.*\/|\.glb$/g, '')];
    const real = role ? realByRole.get(role) : undefined;
    if (real && role) usedCars.add(role);
    const pool = real ?? (kenney ? [kenney] : []);
    if (pool.length > 0) cars.push(pool);
  }
  // Roles without a Kenney counterpart (or no Kenney files at all) get their own pools.
  for (const [role, list] of realByRole) {
    if (usedCars.has(role)) continue;
    usedCars.add(role);
    cars.push(list);
  }
  const used = realistic.filter(
    (a) =>
      (a.kind === 'vehicle' && usedCars.has(a.role)) ||
      (a.kind === 'character' && realChars.length > 0 && characters.length > 0) ||
      a.kind === 'prop',
  );

  return {
    characters,
    cars,
    credits: used,
    buildings: buildingFiles.map(building).filter((s): s is THREE.Object3D => s !== null),
    buildingsLow: buildingLowFiles.map(building).filter((s): s is THREE.Object3D => s !== null),
    prop: (role) => props.get(role) ?? null,
    weapon: (id) => weapons.get(id)?.clone() ?? null,
    loadedCount: loaded.size,
  };
}
