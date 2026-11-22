/**
 * Optional CC0 model loading. Every model has a procedural fallback, so the game looks complete
 * without any downloads. Files dropped into public/assets/ (see CREDITS.md / README) are detected
 * at build time via `virtual:asset-list` and swapped in automatically.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { BoxPropKind, WeaponId } from '@street-arena/shared';
import assetList from 'virtual:asset-list';

/** Expected file names (relative to /assets/). */
export const MODEL_FILES = {
  character: 'models/character.glb',
  cars: [
    'models/cars/sedan.glb',
    'models/cars/taxi.glb',
    'models/cars/police.glb',
    'models/cars/van.glb',
    'models/cars/suv.glb',
  ],
  props: {
    crate: 'models/props/crate.glb',
    dumpster: 'models/props/dumpster.glb',
    bench: 'models/props/bench.glb',
  } as Partial<Record<BoxPropKind, string>>,
  weapons: {
    bat: 'models/weapons/bat.glb',
    knife: 'models/weapons/knife.glb',
    pistol: 'models/weapons/pistol.glb',
    shotgun: 'models/weapons/shotgun.glb',
  } as Partial<Record<WeaponId, string>>,
} as const;

/** Target footprint sizes (meters) used to normalise models from any pack to our map dimensions. */
const CAR_LENGTH = 4.2;
const PROP_SIZE: Partial<Record<BoxPropKind, number>> = { crate: 1.2, dumpster: 2.0, bench: 2.0 };
const WEAPON_LENGTH: Partial<Record<WeaponId, number>> = {
  bat: 0.9,
  knife: 0.35,
  pistol: 0.3,
  shotgun: 0.95,
};
const CHARACTER_HEIGHT = 1.8;

export type AnimName = 'idle' | 'run' | 'punch' | 'swing' | 'shoot' | 'hit' | 'death';
const ANIM_PATTERNS: Record<AnimName, RegExp> = {
  idle: /idle/i,
  run: /run|jog|sprint/i,
  punch: /punch|melee|attack/i,
  swing: /sword|swing|slash/i,
  shoot: /shoot|gun|pistol|fire/i,
  hit: /hit|receive|recieve|damage/i,
  death: /death|die|dead/i,
};

export interface CharacterAsset {
  create(): THREE.Object3D;
  clips: Partial<Record<AnimName, THREE.AnimationClip>>;
}

export interface ModelLibrary {
  car(variant: number): THREE.Object3D | null;
  prop(kind: BoxPropKind, variant: number): THREE.Object3D | null;
  weapon(id: WeaponId): THREE.Object3D | null;
  character: CharacterAsset | null;
  /** Number of optional models that were found and loaded. */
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

/** Wraps `obj` so that its longest horizontal side is `length` meters along X and it sits on y = 0. */
function normalise(obj: THREE.Object3D, length: number, alongX = true): THREE.Group {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const inner = new THREE.Group();
  inner.add(obj);
  if (alongX && size.z > size.x) inner.rotation.y = Math.PI / 2;
  const longest = Math.max(size.x, size.z) || 1;
  const s = length / longest;
  inner.scale.setScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.set(-c.x, -box.min.y, -c.z);
  const outer = new THREE.Group();
  outer.add(inner);
  return outer;
}

function normaliseHeight(obj: THREE.Object3D, height: number): void {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0) obj.scale.multiplyScalar(height / size.y);
}

export async function loadAssets(onProgress: (fraction: number) => void): Promise<ModelLibrary> {
  const loader = new GLTFLoader();
  const wanted: string[] = [
    MODEL_FILES.character,
    ...MODEL_FILES.cars,
    ...Object.values(MODEL_FILES.props),
    ...Object.values(MODEL_FILES.weapons),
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

  const templates = new Map<string, THREE.Object3D>();
  for (const [path, gltf] of loaded) {
    prepare(gltf.scene);
    templates.set(path, gltf.scene);
  }

  const cars = MODEL_FILES.cars
    .map((p) => templates.get(p))
    .filter((t): t is THREE.Object3D => t !== undefined);
  const carTemplates = cars.map((t) => normalise(t, CAR_LENGTH));

  const propTemplates = new Map<BoxPropKind, THREE.Group>();
  for (const [kind, path] of Object.entries(MODEL_FILES.props) as [BoxPropKind, string][]) {
    const t = templates.get(path);
    const size = PROP_SIZE[kind];
    if (t && size) propTemplates.set(kind, normalise(t, size));
  }

  const weaponTemplates = new Map<WeaponId, THREE.Group>();
  for (const [id, path] of Object.entries(MODEL_FILES.weapons) as [WeaponId, string][]) {
    const t = templates.get(path);
    const len = WEAPON_LENGTH[id];
    if (t && len) weaponTemplates.set(id, normalise(t, len));
  }

  let character: CharacterAsset | null = null;
  const charGltf = loaded.get(MODEL_FILES.character);
  if (charGltf) {
    const clips: Partial<Record<AnimName, THREE.AnimationClip>> = {};
    for (const name of Object.keys(ANIM_PATTERNS) as AnimName[]) {
      const pattern = ANIM_PATTERNS[name];
      const clip = charGltf.animations.find((a) => pattern.test(a.name));
      if (clip) clips[name] = clip;
    }
    const template = charGltf.scene;
    normaliseHeight(template, CHARACTER_HEIGHT);
    character = {
      clips,
      create: () => cloneSkinned(template),
    };
  }

  return {
    car: (variant) => {
      if (carTemplates.length === 0) return null;
      const t = carTemplates[variant % carTemplates.length];
      return t ? t.clone() : null;
    },
    prop: (kind) => propTemplates.get(kind)?.clone() ?? null,
    weapon: (id) => weaponTemplates.get(id)?.clone() ?? null,
    character,
    loadedCount: loaded.size,
  };
}
