/**
 * City block built from CC0 models (Kenney city/car/street kits). Every collision footprint in
 * packages/shared/src/map.ts is filled by models fitted to it; repeated models are instanced.
 */
import * as THREE from 'three';
import { BOX_PROPS, DECOR, INTERIOR, ROUND_PROPS, type BoxProp } from '@street-arena/shared';
import type { ModelLibrary, PropRole } from './assets';
import { applyCutaway } from './cutaway';
import { fitMatrix, instanced, templateBounds } from './placement';

const BUILDING_TILE = 11;

function hash(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

type Face = 'S' | 'N' | 'E' | 'W';
/** Rotation that turns a model's +Z front toward the face's outward normal. */
const FACE_ROT: Record<Face, number> = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 };

function insideInterior(x: number, z: number): boolean {
  return x > INTERIOR.minX && x < INTERIOR.maxX && z > INTERIOR.minZ && z < INTERIOR.maxZ;
}

/** Faces of a building box that border playable space (where facades should look out). */
function openFaces(b: BoxProp): Set<Face> {
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const out = new Set<Face>();
  if (insideInterior(cx, b.maxZ + 1)) out.add('S');
  if (insideInterior(cx, b.minZ - 1)) out.add('N');
  if (insideInterior(b.maxX + 1, cz)) out.add('E');
  if (insideInterior(b.minX - 1, cz)) out.add('W');
  return out;
}

interface Placement {
  template: THREE.Object3D;
  matrix: THREE.Matrix4;
}

/** Groups placements by template and instances each group. */
function renderPlacements(
  list: Placement[],
  opts: { cutaway?: boolean; castShadow?: boolean } = {},
): THREE.Group {
  const byTemplate = new Map<THREE.Object3D, THREE.Matrix4[]>();
  for (const p of list) {
    const arr = byTemplate.get(p.template) ?? [];
    arr.push(p.matrix);
    byTemplate.set(p.template, arr);
  }
  const g = new THREE.Group();
  for (const [t, mats] of byTemplate) {
    g.add(
      instanced(t, mats, {
        castShadow: opts.castShadow ?? true,
        material: opts.cutaway ? (m) => applyCutaway(m.clone()) : undefined,
      }),
    );
  }
  return g;
}

/** Tiles building footprints with building models, facades toward the street. */
export function buildModelBuildings(models: ModelLibrary, extraBoxes: BoxProp[] = []): THREE.Group {
  const placements: Placement[] = [];
  const detailed = models.buildings;
  const low = models.buildingsLow.length > 0 ? models.buildingsLow : detailed;
  if (detailed.length === 0) return new THREE.Group();
  const skyline = new Set(extraBoxes.map((b) => b.id));
  for (const b of [...BOX_PROPS.filter((p) => p.kind === 'building'), ...extraBoxes]) {
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const nx = Math.max(1, Math.round(w / BUILDING_TILE));
    const nz = Math.max(1, Math.round(d / BUILDING_TILE));
    const tw = w / nx;
    const td = d / nz;
    const faces = openFaces(b);
    for (let i = 0; i < nx; i += 1) {
      for (let j = 0; j < nz; j += 1) {
        const touching: Face[] = [];
        if (j === nz - 1 && faces.has('S')) touching.push('S');
        if (i === nx - 1 && faces.has('E')) touching.push('E');
        if (i === 0 && faces.has('W')) touching.push('W');
        if (j === 0 && faces.has('N')) touching.push('N');
        const h = hash(b.id, i, j);
        const face: Face = touching[0] ?? (['S', 'E', 'W', 'N'] as const)[h % 4] ?? 'S';
        // Detailed facades where players can see them; low-detail blocks behind and outside.
        const pool = touching.length > 0 && !skyline.has(b.id) ? detailed : low;
        const template = pool[h % pool.length];
        if (!template) continue;
        // The camera can look from any side, so buildings near open ground stay low (two
        // storeys) and rise with distance from it — a stepped skyline that never swallows the
        // view. Blocks with no open face (outside the walls) can be tall.
        const natural = naturalHeight(template, tw, td, FACE_ROT[face]);
        const tMinX = b.minX + tw * i;
        const tMinZ = b.minZ + td * j;
        const dists: number[] = [];
        if (faces.has('N')) dists.push(tMinZ - b.minZ);
        if (faces.has('S')) dists.push(b.maxZ - (tMinZ + td));
        if (faces.has('W')) dists.push(tMinX - b.minX);
        if (faces.has('E')) dists.push(b.maxX - (tMinX + tw));
        const nearOpen = dists.length > 0 ? Math.min(...dists) : Infinity;
        const cap = skyline.has(b.id) ? 30 : Math.min(24, 5 + 1.2 * nearOpen);
        placements.push({
          template,
          matrix: fitMatrix(template, {
            cx: b.minX + tw * (i + 0.5),
            cz: b.minZ + td * (j + 0.5),
            w: tw,
            d: td,
            rotY: FACE_ROT[face],
            h: Math.max(3.2, Math.min(natural, cap)),
          }),
        });
      }
    }
  }
  return renderPlacements(placements, { cutaway: true });
}

/** Height a template gets when fitted to a footprint without a height override. */
function naturalHeight(t: THREE.Object3D, w: number, d: number, rotY: number): number {
  const b = templateBounds(t);
  const quarter = Math.abs(Math.round(rotY / (Math.PI / 2))) % 2 === 1;
  const sx = (quarter ? d : w) / Math.max(b.size.x, 1e-6);
  const sz = (quarter ? w : d) / Math.max(b.size.z, 1e-6);
  return b.size.y * ((sx + sz) / 2);
}

/** Decorative buildings outside the walls so the continued street ends aren't empty. */
export function skylineBoxes(): BoxProp[] {
  const mk = (id: string, minX: number, minZ: number, maxX: number, maxZ: number): BoxProp => ({
    id,
    kind: 'building',
    minX,
    minZ,
    maxX,
    maxZ,
    height: 12,
    variant: 0,
    blocksShots: true,
  });
  return [
    mk('sky-w-n', -58, -30, -40, -7),
    mk('sky-w-s', -58, 7, -40, 30),
    mk('sky-e-n', 40, -30, 58, -7),
    mk('sky-e-s', 40, 7, 58, 30),
    mk('sky-n', -58, -62, 58, -40),
    mk('sky-s', -58, 40, 58, 62),
  ];
}

export function buildModelCars(models: ModelLibrary): THREE.Group {
  const placements: Placement[] = [];
  for (const car of BOX_PROPS.filter((b) => b.kind === 'car')) {
    const template = models.cars[car.variant % models.cars.length];
    if (!template) continue;
    const w = car.maxX - car.minX;
    const d = car.maxZ - car.minZ;
    const flip = hash(car.id) % 2 === 0 ? 0 : Math.PI;
    // Kenney cars are modelled along Z.
    const rotY = (w >= d ? Math.PI / 2 : 0) + flip;
    placements.push({
      template,
      matrix: fitMatrix(template, {
        cx: (car.minX + car.maxX) / 2,
        cz: (car.minZ + car.maxZ) / 2,
        w,
        d,
        rotY,
      }),
    });
  }
  return renderPlacements(placements);
}

/** Scale that makes a template `height` meters tall, keeping proportions. */
function footprintForHeight(t: THREE.Object3D, height: number): { w: number; d: number } {
  const b = templateBounds(t);
  const s = height / Math.max(b.size.y, 1e-6);
  return { w: b.size.x * s, d: b.size.z * s };
}

/**
 * Small props: crates, dumpsters, trash, trees, hydrants, street lights and the construction
 * barriers that close the street. Returns the roles that were rendered from models so the
 * procedural builder can skip them.
 */
export function buildModelProps(models: ModelLibrary): {
  group: THREE.Group;
  handled: Set<string>;
  /** World positions of the street-lamp heads (night lighting). */
  lampHeads: THREE.Vector3[];
} {
  const placements: Placement[] = [];
  const handled = new Set<string>();
  const lampHeads: THREE.Vector3[] = [];
  const t = (role: PropRole): THREE.Object3D | null => models.prop(role);

  const crate = t('crate');
  const dumpster = t('dumpster');
  const trash = t('trash');
  for (const b of BOX_PROPS) {
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    if (b.kind === 'crate' && crate) {
      placements.push({
        template: crate,
        matrix: fitMatrix(crate, { cx, cz, w, d, h: b.height, rotY: (hash(b.id) % 4) * (Math.PI / 2) }),
      });
      handled.add('crate');
    } else if (b.kind === 'dumpster' && dumpster) {
      placements.push({
        template: dumpster,
        matrix: fitMatrix(dumpster, { cx, cz, w, d, h: b.height, rotY: w >= d ? Math.PI / 2 : 0 }),
      });
      handled.add('dumpster');
    } else if (b.kind === 'trash' && trash) {
      placements.push({
        template: trash,
        matrix: fitMatrix(trash, { cx, cz, w, d, h: b.height, rotY: w >= d ? 0 : Math.PI / 2 }),
      });
      handled.add('trash');
    }
  }

  const tree = t('tree');
  const hydrant = t('hydrant');
  for (const p of ROUND_PROPS) {
    if (p.kind === 'tree' && tree) {
      const f = footprintForHeight(tree, p.height + 0.8);
      placements.push({
        template: tree,
        matrix: fitMatrix(tree, { cx: p.x, cz: p.z, ...f, rotY: hash(p.id) % 7 }),
      });
      handled.add('tree');
    } else if (p.kind === 'hydrant' && hydrant) {
      const f = footprintForHeight(hydrant, p.height);
      placements.push({
        template: hydrant,
        matrix: fitMatrix(hydrant, { cx: p.x, cz: p.z, ...f, rotY: hash(p.id) % 4 }),
      });
      handled.add('hydrant');
    }
  }

  const lamp = t('lamp');
  if (lamp) {
    for (const l of DECOR.filter((d) => d.kind === 'lamp')) {
      const f = footprintForHeight(lamp, 4.2);
      const matrix = fitMatrix(lamp, { cx: l.x, cz: l.z, ...f, rotY: Math.PI / 2 - l.rot });
      placements.push({ template: lamp, matrix });
      // The lamp head sits at the top of the curved arm (the model's -Z end).
      const b = templateBounds(lamp);
      lampHeads.push(
        new THREE.Vector3(b.center.x, b.minY + b.size.y * 0.96, b.center.z - b.size.z * 0.42).applyMatrix4(
          matrix,
        ),
      );
    }
    handled.add('lamp');
  }

  // Traffic lights + warning signs (decor, no collision).
  const traffic = t('trafficLight');
  const sign = t('sign');
  for (const d of DECOR) {
    const template = d.kind === 'trafficLight' ? traffic : d.kind === 'sign' ? sign : null;
    if (!template) continue;
    const f = footprintForHeight(template, d.kind === 'trafficLight' ? 3.6 : 2.3);
    placements.push({
      template,
      matrix: fitMatrix(template, { cx: d.x, cz: d.z, ...f, rotY: Math.PI / 2 - d.rot }),
    });
  }

  // Street ends: a row of construction barriers + cones (the collision block stays in map.ts).
  const barrier = t('barrier');
  const cone = t('cone');
  if (barrier) {
    for (const b of BOX_PROPS.filter((p) => p.kind === 'barrier')) {
      const innerX = b.maxX <= INTERIOR.minX + 0.01 ? b.maxX - 0.35 : b.minX + 0.35;
      const len = b.maxZ - b.minZ;
      const n = Math.max(1, Math.round(len / 1.6));
      const seg = len / n;
      for (let i = 0; i < n; i += 1) {
        const f = footprintForHeight(barrier, 1.15);
        placements.push({
          template: barrier,
          matrix: fitMatrix(barrier, {
            cx: innerX,
            cz: b.minZ + seg * (i + 0.5),
            w: f.w,
            d: seg * 0.96,
            h: 1.15,
          }),
        });
      }
      if (cone) {
        const outward = b.maxX <= INTERIOR.minX + 0.01 ? -1 : 1;
        for (const z of [-4.5, -1.5, 2, 4.8]) {
          const f = footprintForHeight(cone, 0.75);
          placements.push({
            template: cone,
            matrix: fitMatrix(cone, { cx: innerX + outward * 1.6, cz: z, ...f }),
          });
        }
      }
    }
    handled.add('barrier');
  }

  const group = renderPlacements(placements);
  return { group, handled, lampHeads };
}
