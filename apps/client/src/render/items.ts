/** Pickup pads, armor vests, medkits and weapon pickups (bob, spin, "pop" when they (re)appear). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PICKUP_PADS, isWeaponId, type PickupKind } from '@street-arena/shared';
import type { ItemView, SchemaMap } from '../net/stateTypes';
import type { ModelLibrary } from './assets';
import { fitMatrix, templateBounds } from './placement';
import { createWeaponPickupMesh } from './weaponMeshes';

const POP_TIME = 0.35;

const PAD_COLORS: Record<string, number> = {
  axe: 0xffb627,
  smg: 0xff6b3d,
  rifle: 0xff6b3d,
  sniper: 0xd94bd9,
  grenade: 0x8fd14f,
  armor: 0x4aa8ff,
  medkit: 0x3ecf6b,
  bat: 0xffb627,
  knife: 0xffb627,
  pistol: 0xff6b3d,
  shotgun: 0xff6b3d,
};

function colored(geo: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color).convertSRGBToLinear();
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  return g;
}

const itemMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });

function buildArmorGeometry(): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.BoxGeometry(0.62, 0.7, 0.22), 0x2f5f9e),
    colored(new THREE.BoxGeometry(0.2, 0.22, 0.24).translate(-0.2, 0.42, 0), 0x2f5f9e),
    colored(new THREE.BoxGeometry(0.2, 0.22, 0.24).translate(0.2, 0.42, 0), 0x2f5f9e),
    colored(new THREE.BoxGeometry(0.5, 0.08, 0.24).translate(0, -0.05, 0), 0x1c3a63),
    colored(new THREE.BoxGeometry(0.5, 0.08, 0.24).translate(0, -0.22, 0), 0x1c3a63),
  ];
  const m = mergeGeometries(parts, false);
  if (!m) throw new Error('armor geometry');
  return m;
}

function buildMedkitGeometry(): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.BoxGeometry(0.62, 0.42, 0.32), 0xf2f2f2),
    colored(new THREE.BoxGeometry(0.34, 0.1, 0.34).translate(0, 0, 0.0), 0xd62828),
    colored(new THREE.BoxGeometry(0.1, 0.3, 0.34).translate(0, 0, 0.0), 0xd62828),
    colored(new THREE.BoxGeometry(0.22, 0.06, 0.08).translate(0, 0.24, 0), 0x555555),
  ];
  const m = mergeGeometries(parts, false);
  if (!m) throw new Error('medkit geometry');
  return m;
}

/** Golden tracker: a spinning gold compass (ring + needle + glowing core). */
function buildTracker(): THREE.Object3D {
  const gold = new THREE.MeshStandardMaterial({
    color: 0xffc83d,
    metalness: 0.9,
    roughness: 0.25,
    emissive: 0x6b4a00,
    emissiveIntensity: 0.8,
  });
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 10, 32), gold);
  const needle = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 4).rotateZ(-Math.PI / 2), gold);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff2b0 }),
  );
  g.add(ring, needle, core);
  return g;
}

let armorGeo: THREE.BufferGeometry | null = null;
let medkitGeo: THREE.BufferGeometry | null = null;

function createItemObject(kind: string, models: ModelLibrary): THREE.Object3D {
  if (kind === 'armor') {
    armorGeo ??= buildArmorGeometry();
    return new THREE.Mesh(armorGeo, itemMaterial);
  }
  if (kind === 'medkit') {
    const model = models.prop('medkit');
    if (model) {
      // Real medkit model, ~0.75 m wide, centred on the pickup.
      const b = templateBounds(model);
      const s = 0.75 / Math.max(b.size.x, b.size.z, 1e-6);
      const holder = new THREE.Group();
      const inst = model.clone();
      inst.applyMatrix4(fitMatrix(model, { cx: 0, cz: 0, w: b.size.x * s, d: b.size.z * s, y: -0.3 }));
      holder.add(inst);
      return holder;
    }
    medkitGeo ??= buildMedkitGeometry();
    return new THREE.Mesh(medkitGeo, itemMaterial);
  }
  if (kind === 'tracker') return buildTracker();
  if (isWeaponId(kind)) return createWeaponPickupMesh(kind, models);
  return new THREE.Group();
}

interface ItemEntry {
  obj: THREE.Object3D;
  kind: string;
  active: boolean;
  popStart: number;
  phase: number;
}

export class ItemRenderer {
  readonly group = new THREE.Group();
  private readonly entries = new Map<string, ItemEntry>();

  constructor(private readonly models: ModelLibrary) {
    this.group.add(this.buildPads());
  }

  /** Static glowing pads under every pickup spawn (one instanced mesh). */
  private buildPads(): THREE.InstancedMesh {
    const geo = new THREE.CylinderGeometry(0.75, 0.85, 0.08, 24);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.25,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, PICKUP_PADS.length);
    const tmp = new THREE.Object3D();
    PICKUP_PADS.forEach((pad, i) => {
      tmp.position.set(pad.x, 0.05, pad.z);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
      mesh.setColorAt(i, new THREE.Color(PAD_COLORS[pad.kind] ?? 0xffffff));
    });
    mesh.receiveShadow = true;
    return mesh;
  }

  update(items: SchemaMap<ItemView>, time: number): void {
    const seen = new Set<string>();
    items.forEach((it, id) => {
      seen.add(id);
      let e = this.entries.get(id);
      if (!e) {
        const obj = createItemObject(it.kind, this.models);
        this.group.add(obj);
        e = { obj, kind: it.kind, active: false, popStart: time, phase: Math.random() * Math.PI * 2 };
        this.entries.set(id, e);
      }
      if (it.active && !e.active) e.popStart = time;
      e.active = it.active;
      e.obj.visible = it.active;
      if (!it.active) return;
      const age = time - e.popStart;
      const pop =
        age < POP_TIME ? 1 + Math.sin((age / POP_TIME) * Math.PI) * 0.35 - (1 - age / POP_TIME) * 0.6 : 1;
      e.obj.position.set(it.x, 0.75 + Math.sin(time * 2 + e.phase) * 0.1, it.z);
      e.obj.rotation.y = time * 1.3 + e.phase;
      e.obj.scale.setScalar(Math.max(0.01, pop));
    });
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        e.obj.removeFromParent();
        this.entries.delete(id);
      }
    }
  }

  /** Nearest active weapon item within `radius` of (x, z) — for the "Press E" hint. */
  nearestWeapon(items: SchemaMap<ItemView>, x: number, z: number, radius: number): PickupKind | null {
    let best: PickupKind | null = null;
    let bestD = radius * radius;
    items.forEach((it) => {
      if (!it.active || !isWeaponId(it.kind) || it.kind === 'fists' || it.kind === 'grenade') return;
      const d = (it.x - x) ** 2 + (it.z - z) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = it.kind;
      }
    });
    return best;
  }
}
