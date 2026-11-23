/**
 * Builds the 3D city block from the shared map definition (packages/shared/src/map.ts).
 * Repeated props use InstancedMesh to keep draw calls low. When CC0 GLB models are present,
 * `models` provides them and they replace the procedural placeholders automatically.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BOX_PROPS,
  CROSSINGS,
  DECOR,
  GROUND_ZONES,
  HEDGES,
  ROUND_PROPS,
  PASSAGES,
  WORLD_HALF,
  type BoxProp,
  type GroundKind,
} from '@street-arena/shared';
import type { ModelLibrary } from './assets';
import { applyCutaway } from './cutaway';
import { CarRenderer } from './cars';
import { StreetDetails } from './details';
import { buildModelBuildings, buildModelProps, skylineBoxes } from './modelMap';
import { asphaltTexture, crateTexture, facadeTexture, roofTexture, tileTexture } from './textures';

const BUILDING_STYLES: readonly { wall: string; trim: string; glass: string }[] = [
  { wall: '#c9a27e', trim: '#efe3cf', glass: '#7fa7c9' },
  { wall: '#8d9aa8', trim: '#dfe5ea', glass: '#9cc3de' },
  { wall: '#b4654a', trim: '#ead8c4', glass: '#86aecb' },
  { wall: '#d8cba8', trim: '#7b6c58', glass: '#88b1cf' },
];
const CAR_COLORS = [0xd94b3d, 0x2f6fd1, 0xf2c14e, 0xeeeeee, 0x2e9e6a];
const FACADE_TILE = 3;

/** A wall/roof plane whose UVs are in tiles (one tile = FACADE_TILE m) so textures never stretch. */
function tiledPlane(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const uv = geo.getAttribute('uv');
  const tu = Math.max(1, Math.round(width / FACADE_TILE));
  const tv = Math.max(1, Math.round(height / FACADE_TILE));
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * tu, uv.getY(i) * tv);
  uv.needsUpdate = true;
  return geo;
}

/** The four facade planes + roof of a building, already placed in world space. */
function buildingFaces(b: BoxProp): { walls: THREE.BufferGeometry[]; roof: THREE.BufferGeometry } {
  const { cx, cz, w, d } = center(b);
  const h = b.height;
  const front = tiledPlane(w, h).translate(cx, h / 2, b.maxZ);
  const back = tiledPlane(w, h)
    .rotateY(Math.PI)
    .translate(cx, h / 2, b.minZ);
  const right = tiledPlane(d, h)
    .rotateY(Math.PI / 2)
    .translate(b.maxX, h / 2, cz);
  const left = tiledPlane(d, h)
    .rotateY(-Math.PI / 2)
    .translate(b.minX, h / 2, cz);
  const roof = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(cx, h, cz);
  return { walls: [front, back, right, left], roof };
}

/** Ground plane with world-space UVs (1 texture repeat per `scale` meters) so zones can be merged. */
function groundPlane(
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  y: number,
  scale: number,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ)
    .rotateX(-Math.PI / 2)
    .translate((minX + maxX) / 2, y, (minZ + maxZ) / 2);
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) / scale, -pos.getZ(i) / scale);
  uv.needsUpdate = true;
  return geo;
}

function merged(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(geos, false);
  if (!m) throw new Error('mergeGeometries failed');
  return m;
}

function center(b: BoxProp): { cx: number; cz: number; w: number; d: number } {
  return { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, w: b.maxX - b.minX, d: b.maxZ - b.minZ };
}

function makeInstanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  matrices: THREE.Matrix4[],
  colors?: THREE.Color[],
  castShadow = true,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, matrices.length));
  mesh.count = matrices.length;
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  if (colors) colors.forEach((c, i) => mesh.setColorAt(i, c));
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

const tmpObj = new THREE.Object3D();
function trs(x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  tmpObj.position.set(x, y, z);
  tmpObj.rotation.set(0, rotY, 0);
  tmpObj.scale.set(sx, sy, sz);
  tmpObj.updateMatrix();
  return tmpObj.matrix.clone();
}

export interface BuiltMap {
  group: THREE.Group;
  /** Street-lamp head positions (lit at night). */
  lampHeads: THREE.Vector3[];
  /** Parked cars from models (PBR, lights, reflections), or null for the procedural fallback. */
  cars: CarRenderer | null;
  /** Curbs, manholes, bay lines, puddles, billboards. */
  details: StreetDetails;
}

/** Neon edge of every roof deck / watchtower, in the match's district colour. */
const DECK_NEON = new THREE.LineBasicMaterial({ color: 0xf5c451 });
let accent = '#f5c451';

export function setDistrictColor(hex: string): void {
  DECK_NEON.color.set(hex);
  accent = hex;
}

/** The current district colour (billboards, neon). */
export function districtColor(): string {
  return accent;
}

export function buildMap(models: ModelLibrary): BuiltMap {
  const root = new THREE.Group();
  root.name = 'map';
  root.add(buildGround());
  // Real CC0 models where available; procedural low-poly fallbacks for anything missing.
  root.add(models.buildings.length > 0 ? buildModelBuildings(models, skylineBoxes()) : buildBuildings());
  const props = buildModelProps(models);
  root.add(props.group);
  if (!props.handled.has('barrier')) root.add(buildBarriers());
  const cars = models.cars.length > 0 ? new CarRenderer(models) : null;
  root.add(cars ? cars.group : buildCars());
  root.add(buildSmallProps(props.handled));
  root.add(buildRoundProps(props.handled));
  const lampHeads = [...props.lampHeads];
  if (!props.handled.has('lamp')) {
    root.add(buildLamps());
    for (const l of DECOR.filter((d) => d.kind === 'lamp')) {
      lampHeads.push(new THREE.Vector3(l.x + Math.cos(l.rot) * 0.6, 3.4, l.z + Math.sin(l.rot) * 0.6));
    }
  }
  root.add(buildHedges());
  root.add(buildDecksAndStairs());
  root.add(buildPassages());
  const details = new StreetDetails();
  root.add(details.group);
  return { group: root, lampHeads, cars, details };
}

/**
 * Covered walk-through passages: the building mass above the opening (fades like the buildings
 * when it hides your character from the camera) and a strip of ceiling light underneath.
 */
function buildPassages(): THREE.Group {
  const g = new THREE.Group();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const mass = applyCutaway(new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.85 }));
  const light = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff1d6,
    emissiveIntensity: 1.4,
  });
  for (const p of PASSAGES) {
    const cx = (p.minX + p.maxX) / 2;
    const cz = (p.minZ + p.maxZ) / 2;
    const w = p.maxX - p.minX;
    const d = p.maxZ - p.minZ;
    const block = new THREE.Mesh(unit, mass);
    // A 1 m covered bridge over the opening (the models beside it are shorter than the map boxes).
    const top = Math.min(p.top, p.clearance + 1);
    block.scale.set(w, top - p.clearance, d);
    block.position.set(cx, (top + p.clearance) / 2, cz);
    block.castShadow = true;
    block.receiveShadow = true;
    const strip = new THREE.Mesh(unit, light);
    const along = d > w;
    strip.scale.set(along ? 0.25 : w * 0.9, 0.03, along ? d * 0.9 : 0.25);
    strip.position.set(cx, p.clearance - 0.02, cz);
    g.add(block, strip);
  }
  return g;
}

/** The S2 roof deck (concrete block, roof slab, neon edge) and its stairs (yellow step nosings). */
function buildDecksAndStairs(): THREE.Group {
  const g = new THREE.Group();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const decks = BOX_PROPS.filter((b) => b.kind === 'deck');
  const steps = BOX_PROPS.filter((b) => b.kind === 'step');
  const wall = new THREE.MeshStandardMaterial({ color: 0x8f949c, roughness: 0.9 });
  const slab = new THREE.MeshStandardMaterial({ color: 0x6d727a, roughness: 0.95 });
  applyGroundPbr(slab, 'alley', 3);
  for (const d of decks) {
    const { cx, cz, w, d: depth } = center(d);
    const body = new THREE.Mesh(unit, wall);
    body.scale.set(w, d.height - 0.06, depth);
    body.position.set(cx, (d.height - 0.06) / 2, cz);
    body.castShadow = true;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(unit, slab);
    roof.scale.set(w, 0.12, depth);
    roof.position.set(cx, d.height - 0.06, cz);
    roof.receiveShadow = true;
    // Neon edge: you can spot the roof deck from the street, day or night (district colour).
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, depth)),
      DECK_NEON,
    );
    edge.position.set(cx, d.height + 0.01, cz);
    g.add(body, roof, edge);
  }
  if (steps.length > 0) {
    const stepMats: THREE.Matrix4[] = [];
    const nosing: THREE.Matrix4[] = [];
    for (const s of steps) {
      const { cx, cz, w, d } = center(s);
      stepMats.push(trs(cx, s.height / 2, cz, 0, w, s.height, d));
      // Yellow safety strip along the step's front edge (variant: 0 +x, 1 −x, 2 +z, 3 −z).
      if (s.variant === 0) nosing.push(trs(s.maxX - 0.04, s.height + 0.005, cz, 0, 0.08, 0.01, d));
      else if (s.variant === 1) nosing.push(trs(s.minX + 0.04, s.height + 0.005, cz, 0, 0.08, 0.01, d));
      else if (s.variant === 2) nosing.push(trs(cx, s.height + 0.005, s.maxZ - 0.04, 0, w, 0.01, 0.08));
      else nosing.push(trs(cx, s.height + 0.005, s.minZ + 0.04, 0, w, 0.01, 0.08));
    }
    g.add(
      makeInstanced(unit, new THREE.MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.85 }), stepMats),
    );
    g.add(
      makeInstanced(
        unit,
        new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.6, emissive: 0x3a2a00 }),
        nosing,
        undefined,
        false,
      ),
    );
  }
  return g;
}

/** Hedges (hide spots): dense clumps of leafy blobs on a low planter box (2 draw calls). */
function buildHedges(): THREE.Group {
  const g = new THREE.Group();
  const boxes: THREE.Matrix4[] = [];
  const blobs: THREE.Matrix4[] = [];
  for (const h of HEDGES) {
    const cx = (h.minX + h.maxX) / 2;
    const cz = (h.minZ + h.maxZ) / 2;
    const w = h.maxX - h.minX;
    const d = h.maxZ - h.minZ;
    boxes.push(trs(cx, 0.2, cz, 0, w, 0.4, d));
    const nx = Math.max(1, Math.round(w / 0.8));
    const nz = Math.max(1, Math.round(d / 0.8));
    for (let i = 0; i < nx; i += 1) {
      for (let j = 0; j < nz; j += 1) {
        const x = h.minX + (w / nx) * (i + 0.5);
        const z = h.minZ + (d / nz) * (j + 0.5);
        const s = 0.95 + ((i * 7 + j * 3) % 4) * 0.08;
        blobs.push(trs(x, h.height - 0.42, z, i + j, s, 0.9, s));
      }
    }
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  g.add(makeInstanced(unit, new THREE.MeshStandardMaterial({ color: 0x6b5a46, roughness: 0.9 }), boxes));
  g.add(
    makeInstanced(
      new THREE.IcosahedronGeometry(0.5, 1),
      new THREE.MeshStandardMaterial({ color: 0x2f7d4a, roughness: 0.85, flatShading: true }),
      blobs,
    ),
  );
  return g;
}

const textureLoader = new THREE.TextureLoader();
/** Colour multipliers for the photographed surfaces (darker fresh asphalt on the road, etc.). */
const GROUND_TINT: Record<GroundKind, number> = {
  road: 0x6d6f74,
  lot: 0xb4b5b8,
  sidewalk: 0xe6e6e6,
  plaza: 0xf2f2f2,
  alley: 0xa8a6a2,
};
const groundLoads: Promise<void>[] = [];

/** Resolves when every ground texture has loaded (or failed and kept its fallback). */
export function groundTexturesReady(): Promise<void> {
  return Promise.all(groundLoads).then(() => undefined);
}

function loadGroundMap(url: string, apply: (t: THREE.Texture) => void): void {
  groundLoads.push(
    new Promise<void>((resolve) => {
      textureLoader.load(
        url,
        (t) => {
          apply(t);
          resolve();
        },
        undefined,
        () => resolve(), // keep the procedural map
      );
    }),
  );
}

/** Ground normal / roughness maps, kept so the Low graphics preset can switch them off (fill cost). */
interface GroundDetail {
  mat: THREE.MeshStandardMaterial;
  normal: THREE.Texture | null;
  rough: THREE.Texture | null;
}
const groundDetails: GroundDetail[] = [];
let groundDetailOn = true;

function applyGroundDetail(d: GroundDetail): void {
  const normal = groundDetailOn ? d.normal : null;
  const rough = groundDetailOn ? d.rough : null;
  if (d.mat.normalMap === normal && d.mat.roughnessMap === rough) return;
  d.mat.normalMap = normal;
  d.mat.roughnessMap = rough;
  d.mat.roughness = rough ? 1 : 0.92;
  d.mat.needsUpdate = true;
}

/** Street surface detail (normal + roughness maps) on / off — the most expensive pixels on screen. */
export function setGroundDetail(on: boolean): void {
  groundDetailOn = on;
  for (const d of groundDetails) applyGroundDetail(d);
}

/**
 * Loads colour / normal / roughness maps for a ground surface (public/assets/textures/ground) and
 * swaps them into the material when ready. Missing files keep the procedural texture.
 */
function applyGroundPbr(mat: THREE.MeshStandardMaterial, kind: GroundKind, repeat = 1): void {
  const base = `/assets/textures/ground/${kind}`;
  const prep = (t: THREE.Texture, color: boolean): THREE.Texture => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  loadGroundMap(`${base}_color.jpg`, (t) => {
    mat.map = prep(t, true);
    mat.color.set(GROUND_TINT[kind]);
    mat.needsUpdate = true;
  });
  const detail: GroundDetail = { mat, normal: null, rough: null };
  groundDetails.push(detail);
  mat.normalScale.set(0.9, 0.9);
  loadGroundMap(`${base}_normal.jpg`, (t) => {
    detail.normal = prep(t, false);
    applyGroundDetail(detail);
  });
  loadGroundMap(`${base}_rough.jpg`, (t) => {
    detail.rough = prep(t, false);
    applyGroundDetail(detail);
  });
}

function buildGround(): THREE.Group {
  const g = new THREE.Group();
  const concrete = tileTexture('#a9a59d', '#8f8b83', 2);
  concrete.repeat.set(WORLD_HALF, WORLD_HALF);
  const baseMat = new THREE.MeshStandardMaterial({ map: concrete, roughness: 0.95 });
  // Courtyards and everything outside the marked zones: the same paving stones as the sidewalks.
  applyGroundPbr(baseMat, 'sidewalk', (WORLD_HALF * 5) / 2.4);
  const base = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_HALF * 5, WORLD_HALF * 5), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.receiveShadow = true;
  g.add(base);

  const mats: Record<GroundKind, THREE.MeshStandardMaterial> = {
    road: new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.9 }),
    sidewalk: new THREE.MeshStandardMaterial({ map: tileTexture('#c9c5bd', '#a39f97', 4), roughness: 0.9 }),
    plaza: new THREE.MeshStandardMaterial({ map: tileTexture('#d6c3a0', '#b49f7a', 3), roughness: 0.85 }),
    lot: new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.92, color: 0xbfbfbf }),
    alley: new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.95, color: 0x9a948c }),
  };
  // Realistic CC0 PBR surfaces (ambientCG) replace the procedural placeholders once loaded.
  for (const kind of Object.keys(mats) as GroundKind[]) applyGroundPbr(mats[kind], kind);
  const heights: Record<GroundKind, number> = {
    road: 0.01,
    sidewalk: 0.04,
    plaza: 0.03,
    lot: 0.02,
    alley: 0.02,
  };
  // Meters per texture repeat (matches the real-world size of the photographed surfaces).
  const scales: Record<GroundKind, number> = { road: 5, sidewalk: 2.4, plaza: 5, lot: 5, alley: 3.5 };
  // The main street visually continues past the barriers into the fog.
  const extraZones: { kind: GroundKind; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  for (const [minX, maxX] of [
    [-90, -32],
    [32, 90],
  ] as const) {
    extraZones.push({ kind: 'road', minX, maxX, minZ: -4, maxZ: 4 });
    extraZones.push({ kind: 'sidewalk', minX, maxX, minZ: -7, maxZ: -4 });
    extraZones.push({ kind: 'sidewalk', minX, maxX, minZ: 4, maxZ: 7 });
  }
  const byKind = new Map<GroundKind, THREE.BufferGeometry[]>();
  for (const zone of [...GROUND_ZONES, ...extraZones]) {
    const list = byKind.get(zone.kind) ?? [];
    list.push(groundPlane(zone.minX, zone.minZ, zone.maxX, zone.maxZ, heights[zone.kind], scales[zone.kind]));
    byKind.set(zone.kind, list);
  }
  for (const [kind, geos] of byKind) {
    const m = new THREE.Mesh(merged(geos), mats[kind]);
    m.receiveShadow = true;
    g.add(m);
  }

  // Road markings: dashed center line + edge lines (one instanced mesh).
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf3f1e7, roughness: 0.6 });
  const lines: THREE.Matrix4[] = [];
  for (let x = -86; x <= 86; x += 4) lines.push(trs(x, 0.02, 0, 0, 2, 1, 0.18));
  for (const z of [-3.85, 3.85])
    for (let x = -87; x <= 87; x += 2) lines.push(trs(x, 0.02, z, 0, 2, 1, 0.12));
  // Zebra crossings: stripes along the street, stacked across it.
  for (const cx of CROSSINGS) {
    for (let z = -3.3; z <= 3.31; z += 0.9) lines.push(trs(cx, 0.025, z, 0, 3, 1, 0.45));
  }
  // Parking bays in the lot.
  for (const z of [12, 24])
    for (let x = -13.5; x <= 5.5; x += 2.5) lines.push(trs(x, 0.03, z, 0, 0.1, 1, 4.6));
  const lineGeo = new THREE.PlaneGeometry(1, 1);
  lineGeo.rotateX(-Math.PI / 2);
  g.add(makeInstanced(lineGeo, lineMat, lines, undefined, false));
  return g;
}

function buildBuildings(): THREE.Group {
  const g = new THREE.Group();
  const roofMat = applyCutaway(new THREE.MeshStandardMaterial({ map: roofTexture(), roughness: 1 }));
  const wallMats = BUILDING_STYLES.map((st) =>
    applyCutaway(
      new THREE.MeshStandardMaterial({ map: facadeTexture(st.wall, st.trim, st.glass), roughness: 0.85 }),
    ),
  );
  const wallsByStyle: THREE.BufferGeometry[][] = wallMats.map(() => []);
  const roofs: THREE.BufferGeometry[] = [];

  for (const b of BOX_PROPS) {
    if (b.kind === 'building') {
      const faces = buildingFaces(b);
      wallsByStyle[b.variant % wallMats.length]?.push(...faces.walls);
      roofs.push(faces.roof);
    }
  }
  wallsByStyle.forEach((geos, i) => {
    const mat = wallMats[i];
    if (geos.length === 0 || !mat) return;
    const mesh = new THREE.Mesh(merged(geos), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  });
  const roofMesh = new THREE.Mesh(merged(roofs), roofMat);
  roofMesh.receiveShadow = true;
  g.add(roofMesh);
  return g;
}

/** Procedural concrete blocks closing the street ends (fallback when no barrier model). */
function buildBarriers(): THREE.Group {
  const g = new THREE.Group();
  const barriers: THREE.BufferGeometry[] = [];
  const stripes: THREE.BufferGeometry[] = [];
  for (const b of BOX_PROPS.filter((p) => p.kind === 'barrier')) {
    const { cx, cz, w, d } = center(b);
    barriers.push(new THREE.BoxGeometry(w, b.height, d).translate(cx, b.height / 2, cz));
    stripes.push(new THREE.BoxGeometry(w + 0.02, 0.35, d + 0.02).translate(cx, b.height - 0.4, cz));
  }
  if (barriers.length === 0) return g;
  const bm = new THREE.Mesh(
    merged(barriers),
    new THREE.MeshStandardMaterial({ color: 0xbdb7ad, roughness: 0.9 }),
  );
  bm.castShadow = true;
  bm.receiveShadow = true;
  g.add(bm);
  g.add(new THREE.Mesh(merged(stripes), new THREE.MeshStandardMaterial({ color: 0xd9532b, roughness: 0.7 })));
  return g;
}

function buildCars(): THREE.Group {
  const g = new THREE.Group();
  const cars = BOX_PROPS.filter((b) => b.kind === 'car');
  const bodies: THREE.Matrix4[] = [];
  const cabins: THREE.Matrix4[] = [];
  const wheels: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];

  for (const car of cars) {
    const { cx, cz, w, d } = center(car);
    const alongX = w >= d;
    const rot = alongX ? 0 : Math.PI / 2;
    const len = Math.max(w, d);
    const wid = Math.min(w, d);
    bodies.push(trs(cx, 0.65, cz, rot, len, 0.7, wid));
    const off = -0.2;
    const ox = alongX ? off : 0;
    const oz = alongX ? 0 : off;
    cabins.push(trs(cx + ox, 1.25, cz + oz, rot, len * 0.52, 0.55, wid * 0.88));
    colors.push(new THREE.Color(CAR_COLORS[car.variant % CAR_COLORS.length] ?? 0xffffff));
    for (const sl of [-1, 1]) {
      for (const sw of [-1, 1]) {
        const lx = sl * len * 0.32;
        const lz = sw * wid * 0.47;
        const wx = alongX ? lx : lz;
        const wz = alongX ? lz : lx;
        tmpObj.position.set(cx + wx, 0.36, cz + wz);
        // Cylinder axis is +Y; lay it along the axle (perpendicular to the car's length).
        tmpObj.rotation.set(alongX ? Math.PI / 2 : 0, 0, alongX ? 0 : Math.PI / 2);
        tmpObj.scale.set(1, 1, 1);
        tmpObj.updateMatrix();
        wheels.push(tmpObj.matrix.clone());
      }
    }
  }
  if (bodies.length > 0) {
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    g.add(
      makeInstanced(
        bodyGeo,
        new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }),
        bodies,
        colors,
      ),
    );
    g.add(
      makeInstanced(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.2, metalness: 0.5 }),
        cabins,
      ),
    );
    g.add(
      makeInstanced(
        new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12),
        new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.8 }),
        wheels,
      ),
    );
  }
  return g;
}

function buildSmallProps(handled: Set<string>): THREE.Group {
  const g = new THREE.Group();
  const crates: THREE.Matrix4[] = [];
  const dumpsters: THREE.Matrix4[] = [];
  const lids: THREE.Matrix4[] = [];
  const benches: THREE.Matrix4[] = [];
  const trash: THREE.Matrix4[] = [];

  for (const b of BOX_PROPS) {
    const { cx, cz, w, d } = center(b);
    if (handled.has(b.kind)) continue;
    if (b.kind === 'trash') trash.push(trs(cx, b.height / 2, cz, 0, w, b.height, d));
    if (b.kind === 'crate') crates.push(trs(cx, b.height / 2, cz, b.variant * 0.15, w, b.height, d));
    if (b.kind === 'dumpster') {
      dumpsters.push(trs(cx, b.height / 2 - 0.05, cz, 0, w, b.height - 0.1, d));
      lids.push(trs(cx, b.height - 0.02, cz, 0, w + 0.08, 0.1, d + 0.08));
    }
    if (b.kind === 'bench') benches.push(trs(cx, 0.42, cz, 0, w, 0.12, d));
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  if (crates.length)
    g.add(
      makeInstanced(unit, new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.9 }), crates),
    );
  if (dumpsters.length) {
    g.add(
      makeInstanced(
        unit,
        new THREE.MeshStandardMaterial({ color: 0x2f6b46, roughness: 0.7, metalness: 0.2 }),
        dumpsters,
      ),
    );
    g.add(makeInstanced(unit, new THREE.MeshStandardMaterial({ color: 0x1f3a2a, roughness: 0.6 }), lids));
  }
  if (benches.length)
    g.add(makeInstanced(unit, new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.8 }), benches));
  if (trash.length)
    g.add(makeInstanced(unit, new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.5 }), trash));
  return g;
}

function buildRoundProps(handled: Set<string>): THREE.Group {
  const g = new THREE.Group();
  const trunks: THREE.Matrix4[] = [];
  const crowns: THREE.Matrix4[] = [];
  const hydrants: THREE.Matrix4[] = [];
  for (const p of ROUND_PROPS) {
    if (handled.has(p.kind)) continue;
    if (p.kind === 'hydrant') {
      hydrants.push(trs(p.x, p.height / 2, p.z, 0, 1, 1, 1));
    } else if (p.kind === 'tree') {
      trunks.push(trs(p.x, 0.9, p.z, 0, 1, 1, 1));
      crowns.push(trs(p.x, 2.9, p.z, p.x, 1, 1, 1));
    } else if (p.kind === 'fountain') {
      const stone = new THREE.MeshStandardMaterial({ color: 0xbab3a6, roughness: 0.85 });
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r + 0.1, p.height * 0.7, 28), stone);
      basin.position.set(p.x, (p.height * 0.7) / 2, p.z);
      basin.castShadow = true;
      basin.receiveShadow = true;
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r - 0.25, p.r - 0.25, 0.05, 28),
        new THREE.MeshStandardMaterial({
          color: 0x4fa6d8,
          roughness: 0.1,
          metalness: 0.1,
          transparent: true,
          opacity: 0.85,
        }),
      );
      water.position.set(p.x, p.height * 0.62, p.z);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.8, 12), stone);
      pillar.position.set(p.x, 0.9, p.z);
      pillar.castShadow = true;
      g.add(basin, water, pillar);
    }
  }
  if (hydrants.length) {
    g.add(
      makeInstanced(
        new THREE.CylinderGeometry(0.16, 0.2, 0.8, 10),
        new THREE.MeshStandardMaterial({ color: 0xc8312b, roughness: 0.5 }),
        hydrants,
      ),
    );
  }
  if (trunks.length) {
    g.add(
      makeInstanced(
        new THREE.CylinderGeometry(0.18, 0.26, 1.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 }),
        trunks,
      ),
    );
    g.add(
      makeInstanced(
        new THREE.IcosahedronGeometry(1.5, 0),
        new THREE.MeshStandardMaterial({ color: 0x4e8f3a, roughness: 0.8, flatShading: true }),
        crowns,
      ),
    );
  }
  return g;
}

function buildLamps(): THREE.Group {
  const g = new THREE.Group();
  const poles: THREE.Matrix4[] = [];
  const heads: THREE.Matrix4[] = [];
  for (const l of DECOR.filter((d) => d.kind === 'lamp')) {
    poles.push(trs(l.x, 1.7, l.z, 0, 1, 1, 1));
    const hx = l.x + Math.cos(l.rot) * 0.6;
    const hz = l.z + Math.sin(l.rot) * 0.6;
    heads.push(trs(hx, 3.4, hz, -l.rot, 1, 1, 1));
  }
  g.add(
    makeInstanced(
      new THREE.CylinderGeometry(0.06, 0.09, 3.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.5, metalness: 0.5 }),
      poles,
    ),
  );
  g.add(
    makeInstanced(
      new THREE.BoxGeometry(0.35, 0.18, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x2b2f33, emissive: 0xffe9b0, emissiveIntensity: 0.25 }),
      heads,
    ),
  );
  return g;
}
