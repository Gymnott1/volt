/**
 * Helmets (original, modelled in code — PBR materials, one merged mesh per material): tactical,
 * motorcycle full-face, cycling, hard hat and riot. Built around a 0.14 m head radius, then
 * fitted to the character's head bone (between Head and its end bone) so it follows the head.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HELMETS, type HelmetType } from '@street-arena/shared';

const HEAD_R = 0.14;

/** Default helmet per character model (index = model; null = the model's own headgear). */
const DEFAULT_BY_MODEL: readonly (HelmetType | null)[] = [
  'moto', // business
  'bike', // casual
  'tactical', // hoodie
  'moto', // punk
  null, // SWAT: has its own helmet
  null, // worker: has its own hard hat
  'bike', // women casual
  'moto', // women dress
  'tactical', // women punk
];

/** Helmet for a look: gear 0 = model default, 1 = none, 2.. = HELMETS. */
export function helmetFor(model: number, gear: number): HelmetType | null {
  if (gear === 1) return null;
  if (gear >= 2) return HELMETS[gear - 2] ?? null;
  return DEFAULT_BY_MODEL[model % DEFAULT_BY_MODEL.length] ?? null;
}

function shell(r: number, sx: number, sy: number, sz: number, cover = 0.56): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 28, 16, 0, Math.PI * 2, 0, Math.PI * cover);
  g.scale(sx, sy, sz);
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}

const merge = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const nonIndexed = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed)
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return mergeGeometries(nonIndexed, false) ?? new THREE.BufferGeometry();
};

const DARK = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.6, metalness: 0.2 });

/** Builds a helmet (head center at the origin, up +Y, face toward +Z). `color` = shell colour. */
export function buildHelmet(type: HelmetType, color: number): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material): void => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    g.add(m);
  };
  const r = HEAD_R * 1.08;
  switch (type) {
    case 'tactical': {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.05 });
      add(merge([shell(r, 1.02, 0.95, 1.06, 0.58)]), mat);
      add(
        merge([
          box(0.02, 0.03, 0.16, -r * 1.0, 0.02, 0), // side rails
          box(0.02, 0.03, 0.16, r * 1.0, 0.02, 0),
          box(0.05, 0.03, 0.03, 0, r * 0.85, r * 0.55), // front mount
          box(0.26, 0.012, 0.02, 0, -0.005, r * 1.0), // brow band
        ]),
        DARK,
      );
      break;
    }
    case 'moto': {
      const mat = new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.25,
        metalness: 0.1,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      });
      const full = new THREE.SphereGeometry(r * 1.12, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.82);
      full.scale(1, 1.06, 1.12);
      full.translate(0, -0.015, 0);
      add(full, mat);
      // Visor: dark glossy band across the face.
      const visor = new THREE.SphereGeometry(
        r * 1.15,
        24,
        8,
        Math.PI * 0.18,
        Math.PI * 0.64,
        Math.PI * 0.42,
        Math.PI * 0.18,
      );
      visor.scale(1, 1.06, 1.12);
      visor.translate(0, -0.015, 0);
      add(
        visor,
        new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.04, metalness: 0.3, clearcoat: 1 }),
      );
      break;
    }
    case 'bike': {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.05 });
      add(merge([shell(r, 0.98, 0.8, 1.28, 0.5)]), mat);
      add(
        merge([
          box(0.02, 0.012, 0.16, -0.035, r * 0.79, -0.01),
          box(0.02, 0.012, 0.16, 0.035, r * 0.79, -0.01),
          box(0.02, 0.012, 0.12, 0, r * 0.8, -0.01),
        ]),
        DARK,
      );
      break;
    }
    case 'hardhat': {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0 });
      const brim = new THREE.CylinderGeometry(r * 1.12, r * 1.14, 0.012, 32);
      brim.scale(1, 1, 1.1);
      brim.translate(0, 0.0, 0.015);
      add(merge([shell(r, 1, 0.86, 1.08, 0.5), brim, box(0.035, 0.02, 0.2, 0, r * 0.86, 0)]), mat);
      break;
    }
    case 'police': {
      // Peaked cap: navy crown, black band and visor, gold badge.
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0 });
      const crown = new THREE.CylinderGeometry(r * 1.12, r * 0.98, 0.07, 28);
      crown.scale(1, 1, 1.08);
      crown.translate(0, r * 0.36, -0.005);
      const dome = shell(r * 0.99, 1, 0.55, 1.05, 0.5);
      dome.translate(0, -r * 0.05, 0);
      add(merge([crown, dome]), mat);
      const visor = new THREE.CylinderGeometry(
        r * 0.95,
        r * 0.95,
        0.01,
        20,
        1,
        false,
        -Math.PI * 0.45,
        Math.PI * 0.9,
      );
      visor.scale(1, 1, 0.75);
      visor.translate(0, r * 0.02, r * 0.42);
      const band = new THREE.CylinderGeometry(r * 1.0, r * 1.0, 0.025, 28, 1, true);
      band.translate(0, r * 0.05, 0);
      add(merge([visor, band]), DARK);
      add(
        box(0.03, 0.03, 0.01, 0, r * 0.3, r * 1.1),
        new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 0.9, roughness: 0.3 }),
      );
      break;
    }
    case 'riot': {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 });
      add(merge([shell(r, 1.05, 0.96, 1.08, 0.62)]), mat);
      // Clear face shield.
      const shield = new THREE.CylinderGeometry(
        r * 1.12,
        r * 1.12,
        0.13,
        24,
        1,
        true,
        -Math.PI * 0.4,
        Math.PI * 0.8,
      );
      shield.translate(0, -0.055, 0.01);
      add(
        shield,
        new THREE.MeshPhysicalMaterial({
          color: 0x8fbfff,
          roughness: 0.05,
          metalness: 0,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      break;
    }
  }
  return g;
}

/** Shell colour per type (unless the player's top colour is used). */
export const HELMET_COLOR: Record<HelmetType, number> = {
  tactical: 0x3d4434,
  moto: 0xb3262b,
  bike: 0xeeeeee,
  hardhat: 0xf2b705,
  riot: 0x1d1f24,
  police: 0x1b2340,
};

const vH = new THREE.Vector3();
const vT = new THREE.Vector3();
const qB = new THREE.Quaternion();
const qR = new THREE.Quaternion();
const sB = new THREE.Vector3();

/**
 * Attaches `helmet` to the head bone of `character` (in its rest pose, world matrices updated),
 * sized and centred between the head bone and its end bone, upright in character space.
 */
export function attachHelmet(character: THREE.Object3D, head: THREE.Object3D, helmet: THREE.Object3D): void {
  character.updateMatrixWorld(true);
  head.getWorldPosition(vH);
  const ends: THREE.Object3D[] = [];
  head.traverse((o) => {
    if (o !== head && /head_?(top_?)?end/i.test(o.name)) ends.push(o);
  });
  const topObj = ends[0];
  if (topObj) topObj.getWorldPosition(vT);
  else vT.copy(vH).add(new THREE.Vector3(0, 0.24, 0));
  const span = Math.max(0.05, vT.distanceTo(vH));
  // The stylised heads are large (hair included): sit a little low and wide so no hair pokes out.
  const center = vH.clone().lerp(vT, 0.42);
  const radius = span * 0.64;
  head.getWorldQuaternion(qB);
  character.getWorldQuaternion(qR);
  head.getWorldScale(sB);
  head.add(helmet);
  helmet.position.copy(head.worldToLocal(center));
  helmet.quaternion.copy(qB.invert().multiply(qR));
  helmet.scale.setScalar(radius / HEAD_R / Math.max(1e-6, sB.x));
}
