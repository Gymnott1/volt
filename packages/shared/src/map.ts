/**
 * The arena: a 128 × 128 m district (v1.5: the original 80 m block plus an outer belt with
 * watchtowers). Spec §3 / §16.
 * Defined ONCE here. The server uses it for collision + line of sight, the client uses it to place models.
 *
 * Coordinates: X = east, Z = south, Y = up. Origin is the block center. Units are meters.
 * Buildings ring the outside; the playable interior is INTERIOR (112 × 112 m). The old outer
 * ring of buildings (±32..40) now stands inside, with passages into the outer belt.
 */
import { DUMPSTER_RANGE, HEDGE_HEIGHT } from './constants.js';
import type { Aabb, Circle, Vec2 } from './math.js';
import { circleIntersectsAabb, circleIntersectsCircle, clamp, pointInAabb } from './math.js';
import type { PickupWeaponId } from './weapons.js';

export const WORLD_HALF = 64;
export const INTERIOR: Readonly<Aabb> = { minX: -56, minZ: -56, maxX: 56, maxZ: 56 };

export type BoxPropKind =
  | 'building'
  | 'barrier'
  | 'car'
  | 'crate'
  | 'dumpster'
  | 'bench'
  | 'trash'
  /** Low flat-roofed annex you can stand on (reached by stairs). */
  | 'deck'
  /** One step of a staircase (rise ≤ STEP_UP, so you walk up them). */
  | 'step';
export type RoundPropKind = 'fountain' | 'tree' | 'hydrant';

export interface BoxProp extends Aabb {
  id: string;
  kind: BoxPropKind;
  /** Visual height in meters. */
  height: number;
  /** Model / color variant index (client picks a model from it). */
  variant: number;
  /** Whether this prop stops bullets (all solid cover does; low benches don't). */
  blocksShots: boolean;
}

export interface RoundProp extends Circle {
  id: string;
  kind: RoundPropKind;
  height: number;
  blocksShots: boolean;
}

/** Ground surfaces for the renderer (no collision). */
export type GroundKind = 'road' | 'sidewalk' | 'plaza' | 'lot' | 'alley';
export interface GroundZone extends Aabb {
  kind: GroundKind;
}

/** Decorative props with no collision (street lamps, traffic lights, signs). */
export interface DecorProp {
  kind: 'lamp' | 'trafficLight' | 'sign';
  x: number;
  z: number;
  /** Facing angle (radians), same convention as aim. */
  rot: number;
}

export type PickupKind = PickupWeaponId | 'armor' | 'medkit' | 'tracker';

export interface PickupPad {
  id: string;
  kind: PickupKind;
  x: number;
  z: number;
}

let boxSeq = 0;
/** Box centered at (cx, cz) with width w (along X) and depth d (along Z). */
function box(
  kind: BoxPropKind,
  cx: number,
  cz: number,
  w: number,
  d: number,
  height: number,
  variant = 0,
  blocksShots = true,
): BoxProp {
  boxSeq += 1;
  return {
    id: `${kind}-${boxSeq}`,
    kind,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    height,
    variant,
    blocksShots,
  };
}

/** Box from explicit bounds. */
function bounds(
  kind: BoxPropKind,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  height: number,
  variant = 0,
): BoxProp {
  return box(kind, (minX + maxX) / 2, (minZ + maxZ) / 2, maxX - minX, maxZ - minZ, height, variant);
}

/** Roof height of the S2 annex (16 steps of 0.25 m). */
export const ROOF_DECK_HEIGHT = 4;
/** Watchtowers in the corners of the outer belt (20 steps of 0.25 m). */
export const TOWER_HEIGHT = 5;
/** Every stair step rises this much (≤ STEP_UP, so stairs are walked, not climbed). */
export const STAIR_RISE = 0.25;

/**
 * A straight staircase along a wall: steps run along `axis` from `from` (bottom) toward `to`
 * (top, `run` m each) across the strip [a, b] of the other axis, rising STAIR_RISE per step up to
 * `height`. `variant` records which side each step's front (the lower side) faces, for the renderer:
 * 0 = +x, 1 = −x, 2 = +z, 3 = −z.
 */
function wallStairs(
  axis: 'x' | 'z',
  a: number,
  b: number,
  from: number,
  to: number,
  height: number,
  run: number,
): BoxProp[] {
  const n = Math.round(height / STAIR_RISE);
  const s = Math.sign(to - from);
  const variant = axis === 'x' ? (s < 0 ? 0 : 1) : s < 0 ? 2 : 3;
  const out: BoxProp[] = [];
  for (let i = 1; i <= n; i += 1) {
    const p0 = from + s * run * (i - 1);
    const p1 = from + s * run * i;
    const lo = Math.min(p0, p1);
    const hi = Math.max(p0, p1);
    out.push(
      axis === 'x'
        ? bounds('step', lo, a, hi, b, STAIR_RISE * i, variant)
        : bounds('step', a, lo, b, hi, STAIR_RISE * i, variant),
    );
  }
  return out;
}

/** The S2 deck stairs: against its north wall (z 10.6..12), bottom step at the east end. */
const stairs = (): BoxProp[] => wallStairs('x', 10.6, 12, 20, 20 - 0.42 * 16, ROOF_DECK_HEIGHT, 0.42);

/** Corner watchtowers of the outer belt: 8 × 8 m decks, stairs along the inner wall. */
const TOWERS: { minX: number; minZ: number; maxX: number; maxZ: number; stairs: BoxProp[] }[] = [
  {
    minX: -54,
    minZ: -54,
    maxX: -46,
    maxZ: -46,
    stairs: wallStairs('x', -46, -44.6, -46, -54, TOWER_HEIGHT, 0.4),
  },
  {
    minX: 46,
    minZ: -54,
    maxX: 54,
    maxZ: -46,
    stairs: wallStairs('x', -46, -44.6, 46, 54, TOWER_HEIGHT, 0.4),
  },
  {
    minX: -54,
    minZ: 46,
    maxX: -46,
    maxZ: 54,
    stairs: wallStairs('x', 44.6, 46, -46, -54, TOWER_HEIGHT, 0.4),
  },
  { minX: 46, minZ: 46, maxX: 54, maxZ: 54, stairs: wallStairs('x', 44.6, 46, 46, 54, TOWER_HEIGHT, 0.4) },
];

// Matches the proportions of the Kenney car models (they are chunkier than real cars).
const CAR_LEN = 4.0;
const CAR_WID = 2.3;
const CAR_H = 1.5;
const carX = (cx: number, cz: number, v: number): BoxProp => box('car', cx, cz, CAR_LEN, CAR_WID, CAR_H, v);
const carZ = (cx: number, cz: number, v: number): BoxProp => box('car', cx, cz, CAR_WID, CAR_LEN, CAR_H, v);
const crate = (cx: number, cz: number, v = 0): BoxProp => box('crate', cx, cz, 1.2, 1.2, 1.2, v);
const dumpsterX = (cx: number, cz: number): BoxProp => box('dumpster', cx, cz, 2.0, 1.2, 1.4);
const dumpsterZ = (cx: number, cz: number): BoxProp => box('dumpster', cx, cz, 1.2, 2.0, 1.4);
const benchX = (cx: number, cz: number): BoxProp => box('bench', cx, cz, 2.0, 0.6, 0.5, 0, false);
const benchZ = (cx: number, cz: number): BoxProp => box('bench', cx, cz, 0.6, 2.0, 0.5, 0, false);
/** Trash bags piled against a wall (low, don't stop bullets). */
const trash = (cx: number, cz: number, alongX: boolean): BoxProp =>
  box('trash', cx, cz, alongX ? 0.9 : 0.6, alongX ? 0.6 : 0.9, 0.55, 0, false);

export const BOX_PROPS: readonly BoxProp[] = [
  // --- Outer ring of buildings (boundary, v1.5) ---
  bounds('building', -64, -64, -30, -56, 14, 0),
  bounds('building', -30, -64, 0, -56, 18, 2),
  bounds('building', 0, -64, 30, -56, 12, 1),
  bounds('building', 30, -64, 64, -56, 16, 3),
  bounds('building', -64, 56, -25, 64, 13, 1),
  bounds('building', -25, 56, 5, 64, 17, 3),
  bounds('building', 5, 56, 35, 64, 11, 0),
  bounds('building', 35, 56, 64, 64, 15, 2),
  bounds('building', -64, -56, -56, -6, 13, 2),
  bounds('barrier', -64, -6, -56, 6, 2.2, 0),
  bounds('building', -64, 6, -56, 56, 12, 0),
  bounds('building', 56, -56, 64, -6, 12, 1),
  bounds('barrier', 56, -6, 64, 6, 2.2, 0),
  bounds('building', 56, 6, 64, 56, 14, 3),

  // --- The original block's ring (now inside), with passages into the outer belt ---
  bounds('building', -40, -40, -26, -32, 14, 0), // walk-through passage x −26..−23
  bounds('building', -23, -40, -12, -32, 14, 0), // passage x −12..−7 (north alley)
  bounds('building', -7, -40, 0, -32, 18, 2), // walk-through passage x 0..3
  bounds('building', 3, -40, 12, -32, 18, 2), // passage x 12..17 (plaza)
  bounds('building', 17, -40, 40, -32, 12, 3),
  bounds('building', -40, 32, -12, 40, 12, 1), // passage x −12..−6 (parking lot)
  bounds('building', -6, 32, 18, 40, 16, 3), // walk-through passage x 18..21
  bounds('building', 21, 32, 40, 40, 16, 3),
  bounds('building', -40, -32, -32, -6, 13, 2), // the main street runs through z −6..6
  bounds('building', -40, 6, -32, 22, 11, 0), // walk-through passage z 22..25
  bounds('building', -40, 25, -32, 32, 11, 0),
  bounds('building', 32, -32, 40, -6, 12, 1),
  bounds('building', 32, 6, 40, 20, 14, 3), // passage z 20..25 (south alley)
  bounds('building', 32, 25, 40, 32, 10, 0),

  // --- Watchtowers (outer belt corners) and their stairs ---
  ...TOWERS.map((t) => bounds('deck', t.minX, t.minZ, t.maxX, t.maxZ, TOWER_HEIGHT, 1)),
  ...TOWERS.flatMap((t) => t.stairs),

  // --- Outer belt: parked cars, crates, dumpsters ---
  carX(-30, -48, 1),
  carX(-18, -48.5, 3),
  carX(8, -48, 0),
  carX(22, -47.5, 2),
  carX(34, -48, 4),
  carX(-32, 48, 4),
  carX(-10, 48.5, 0),
  carX(12, 48, 3),
  carX(30, 47.5, 1),
  carZ(-48, -24, 2),
  carZ(-48, 18, 1),
  carZ(-47.5, 30, 3),
  carZ(48, -28, 0),
  carZ(48, -14, 4),
  carZ(47.5, 22, 2),
  carZ(48, 34, 1),
  crate(-36, -44, 0),
  crate(-34.8, -44, 1),
  crate(36, 44, 1),
  crate(37.2, 44, 0),
  crate(-44, 8, 0),
  crate(44, -8, 1),
  crate(0, -51, 0),
  crate(1.2, -51, 1),
  crate(-2, 51, 1),
  dumpsterX(-24, -54.6),
  dumpsterZ(54.6, 12),
  dumpsterX(20, 54.6),

  // --- Interior buildings ---
  bounds('building', -32, -32, -26, -15, 12, 1), // N1 (west part; walk-through x −26..−23)
  bounds('building', -23, -32, -12, -15, 12, 1), // N1 (east part)
  bounds('building', -7, -32, 0, -16, 16, 0), // N2 (west part; walk-through x 0..3)
  bounds('building', 3, -32, 10, -16, 16, 0), // N2 (east part)
  bounds('building', -32, 15, -14, 22, 14, 2), // S1 (south part; walk-through z 22..25)
  bounds('building', -32, 25, -14, 32, 14, 2), // S1 (north part)
  // S2: a 4 m flat-roof annex (west, walkable via the stairs below) + the tall block (east).
  bounds('deck', 8, 12, 20, 20, ROOF_DECK_HEIGHT, 0),
  bounds('building', 20, 12, 32, 20, 10, 3),
  bounds('building', 8, 25, 18, 32, 13, 1), // S3 (west part; walk-through x 18..21)
  bounds('building', 21, 25, 32, 32, 13, 1), // S3 (east part)

  // --- Stairs up to the S2 roof deck: along its north wall, rising westward ---
  ...stairs(),

  // --- Cars parked along the main street (cover; not drivable in v1) ---
  carX(-26, -2.6, 0),
  carX(-15, -2.6, 1),
  carX(-3, -2.6, 2),
  carX(9, -2.6, 3),
  carX(23, -2.6, 4),
  carX(-21, 2.6, 2),
  carX(-9, 2.6, 4),
  carX(3, 2.6, 0),
  carX(15, 2.6, 1),
  carX(27, 2.6, 3),

  // --- Parking lot (south-center) ---
  carZ(-11, 12, 1),
  carZ(-6, 12, 3),
  carZ(0, 12, 4),
  carZ(-9, 24, 0),
  carZ(-3, 24, 2),
  carZ(3, 24, 1),

  // --- Crates ---
  crate(-22, -11, 0),
  crate(-20.8, -11, 1),
  crate(-22, -9.8, 1),
  crate(2, -12, 0),
  crate(3.2, -12, 1),
  crate(30, -9, 0),
  crate(30, -10.2, 1),
  crate(-2, 30, 0),
  crate(-0.8, 30, 1),
  crate(13, 21.2, 0),
  crate(-28, 12, 1),
  crate(-26.8, 12, 0),
  crate(28, 10, 0),

  // --- Dumpsters ---
  dumpsterZ(-11.4, -24),
  dumpsterZ(-7.6, -28),
  dumpsterX(16, 20.6),
  dumpsterX(24, 24.4),
  dumpsterX(4, -15.4),

  // --- Plaza benches (don't block shots) ---
  benchX(21, -14.5),
  benchX(21, -25.5),
  benchZ(16.5, -20),
  benchZ(25.5, -20),

  // --- Trash bags next to the dumpsters ---
  trash(-11.7, -22.4, false),
  trash(17.8, 20.3, true),
  trash(5.8, -15.7, true),
];

export const ROUND_PROPS: readonly RoundProp[] = [
  { id: 'fountain-1', kind: 'fountain', x: 21, z: -20, r: 2.6, height: 1.1, blocksShots: true },
  { id: 'tree-1', kind: 'tree', x: 13, z: -29, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'tree-2', kind: 'tree', x: 29, z: -29, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'tree-3', kind: 'tree', x: 13, z: -10, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'tree-4', kind: 'tree', x: 29, z: -13, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'tree-5', kind: 'tree', x: -13, z: 30, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'tree-6', kind: 'tree', x: 7, z: 30, r: 0.35, height: 4.5, blocksShots: true },
  { id: 'hydrant-1', kind: 'hydrant', x: -21, z: -5.5, r: 0.25, height: 0.8, blocksShots: false },
  { id: 'hydrant-2', kind: 'hydrant', x: 2, z: 5.5, r: 0.25, height: 0.8, blocksShots: false },
  { id: 'hydrant-3', kind: 'hydrant', x: 20, z: -5.5, r: 0.25, height: 0.8, blocksShots: false },
];

export const GROUND_ZONES: readonly GroundZone[] = [
  // Outer belt (v1.5): asphalt lanes all round (drawn first, the original block on top).
  { kind: 'lot', minX: -56, maxX: 56, minZ: -56, maxZ: -40 },
  { kind: 'lot', minX: -56, maxX: 56, minZ: 40, maxZ: 56 },
  { kind: 'alley', minX: -56, maxX: -40, minZ: -40, maxZ: 40 },
  { kind: 'alley', minX: 40, maxX: 56, minZ: -40, maxZ: 40 },
  { kind: 'road', minX: -56, maxX: 56, minZ: -4, maxZ: 4 },
  { kind: 'sidewalk', minX: -56, maxX: 56, minZ: -6, maxZ: -4 },
  { kind: 'sidewalk', minX: -56, maxX: 56, minZ: 4, maxZ: 6 },
  { kind: 'plaza', minX: 10, maxX: 32, minZ: -32, maxZ: -6 },
  { kind: 'alley', minX: -12, maxX: -7, minZ: -32, maxZ: -6 },
  { kind: 'alley', minX: 8, maxX: 32, minZ: 20, maxZ: 25 },
  { kind: 'lot', minX: -14, maxX: 8, minZ: 6, maxZ: 32 },
];

export const DECOR: readonly DecorProp[] = [
  { kind: 'lamp', x: -28, z: -5.6, rot: Math.PI / 2 },
  { kind: 'lamp', x: -8, z: -5.6, rot: Math.PI / 2 },
  { kind: 'lamp', x: 14, z: -5.6, rot: Math.PI / 2 },
  { kind: 'lamp', x: -18, z: 5.6, rot: -Math.PI / 2 },
  { kind: 'lamp', x: 6, z: 5.6, rot: -Math.PI / 2 },
  { kind: 'lamp', x: 24, z: 5.6, rot: -Math.PI / 2 },
  // Traffic lights at the two pedestrian crossings (one each side of the street).
  { kind: 'trafficLight', x: 1.8, z: -5.3, rot: Math.PI / 2 },
  { kind: 'trafficLight', x: -2.8, z: 5.3, rot: -Math.PI / 2 },
  { kind: 'trafficLight', x: 12.4, z: -5.3, rot: Math.PI / 2 },
  { kind: 'trafficLight', x: 7.6, z: 5.3, rot: -Math.PI / 2 },
  // Warning signs before the construction barriers at both street ends.
  { kind: 'sign', x: -54.4, z: -4.7, rot: 0 },
  { kind: 'sign', x: 54.4, z: 4.7, rot: Math.PI },
  // Outer belt lamps.
  { kind: 'lamp', x: -44, z: -5.6, rot: Math.PI / 2 },
  { kind: 'lamp', x: 44, z: 5.6, rot: -Math.PI / 2 },
  { kind: 'lamp', x: -20, z: -41, rot: Math.PI / 2 },
  { kind: 'lamp', x: 20, z: -41, rot: Math.PI / 2 },
  { kind: 'lamp', x: -20, z: 41, rot: -Math.PI / 2 },
  { kind: 'lamp', x: 20, z: 41, rot: -Math.PI / 2 },
  { kind: 'lamp', x: -41, z: -20, rot: 0 },
  { kind: 'lamp', x: -41, z: 20, rot: 0 },
  { kind: 'lamp', x: 41, z: -20, rot: Math.PI },
  { kind: 'lamp', x: 41, z: 20, rot: Math.PI },
];

/** Pedestrian crossings (zebra stripes) across the main street, by center X. */
export const CROSSINGS: readonly number[] = [-0.5, 10];

export const SPAWN_POINTS: readonly Vec2[] = [
  { x: -24, z: -8 },
  { x: -2, z: -9 },
  { x: 0, z: 0 },
  { x: 18, z: -9 },
  { x: 27, z: -24 },
  { x: -9.5, z: -20 },
  { x: -28, z: 0 },
  { x: 28, z: 0 },
  { x: -20, z: 9 },
  { x: -4, z: 8 },
  { x: 14, z: 9 },
  { x: 25, z: 8 },
  { x: -6, z: 18 },
  { x: 3, z: 29 },
  { x: 20, z: 22.5 },
  { x: 15, z: -24 },
  // Outer belt (v1.5)
  { x: -44, z: -30 },
  { x: 44, z: -32 },
  { x: -44, z: 32 },
  { x: 44, z: 30 },
  { x: -10, z: -45 },
  { x: 14, z: -44 },
  { x: -14, z: 45 },
  { x: 16, z: 44 },
  { x: -50, z: 0 },
  { x: 50, z: 0 },
];

/**
 * Walk-through passages under buildings (v1.6): the gap between two building boxes is open at
 * street level; this is the covered roof the renderer draws over it (no collision — it's above
 * head height).
 */
export interface Passage extends Aabb {
  /** Underside of the roof (m). */
  clearance: number;
  /** Roof top (m), the lower of the two buildings. */
  top: number;
}
export const PASSAGES: readonly Passage[] = [
  { minX: -26, maxX: -23, minZ: -40, maxZ: -15, clearance: 3.6, top: 12 },
  { minX: 0, maxX: 3, minZ: -40, maxZ: -16, clearance: 3.6, top: 16 },
  { minX: -40, maxX: -14, minZ: 22, maxZ: 25, clearance: 3.6, top: 11 },
  { minX: 18, maxX: 21, minZ: 25, maxZ: 40, clearance: 3.6, top: 13 },
];

/** Raised vantage points (deck tops) — bots with long guns head here. */
export const PERCHES: readonly Vec2[] = BOX_PROPS.filter((b) => b.kind === 'deck').map((b) => ({
  x: (b.minX + b.maxX) / 2,
  z: (b.minZ + b.maxZ) / 2,
}));

export const PICKUP_PADS: readonly PickupPad[] = [
  { id: 'pad-bat-1', kind: 'bat', x: -9.5, z: -14 },
  { id: 'pad-bat-2', kind: 'bat', x: -6, z: 30 },
  { id: 'pad-knife-1', kind: 'knife', x: -26, z: 9 },
  { id: 'pad-knife-2', kind: 'knife', x: 11, z: 22.5 },
  { id: 'pad-pistol-1', kind: 'pistol', x: 21, z: -11 },
  { id: 'pad-pistol-2', kind: 'pistol', x: 12, z: 0 },
  { id: 'pad-shotgun-1', kind: 'shotgun', x: -9.5, z: -30 },
  { id: 'pad-shotgun-2', kind: 'shotgun', x: 30, z: 22.5 },
  { id: 'pad-armor-1', kind: 'armor', x: 26, z: -28 },
  { id: 'pad-armor-2', kind: 'armor', x: -28, z: 8 },
  { id: 'pad-armor-3', kind: 'armor', x: 5, z: 18 },
  { id: 'pad-medkit-1', kind: 'medkit', x: 14, z: -28 },
  { id: 'pad-medkit-2', kind: 'medkit', x: -11, z: 30 },
  { id: 'pad-medkit-3', kind: 'medkit', x: 20, z: 9 },
  // v1.1 weapons
  { id: 'pad-smg-1', kind: 'smg', x: -17, z: 10 },
  { id: 'pad-smg-2', kind: 'smg', x: 26, z: -8 },
  { id: 'pad-rifle-1', kind: 'rifle', x: 0, z: 19 },
  { id: 'pad-sniper-1', kind: 'sniper', x: -30, z: -10 },
  { id: 'pad-axe-1', kind: 'axe', x: 8, z: -10 },
  { id: 'pad-grenade-1', kind: 'grenade', x: 6, z: 0 },
  { id: 'pad-grenade-2', kind: 'grenade', x: -12, z: 18 },
  // v1.5: outer belt (long guns at the watchtower stairs)
  { id: 'pad-sniper-2', kind: 'sniper', x: 44, z: -43 },
  { id: 'pad-rifle-2', kind: 'rifle', x: -44, z: 43 },
  { id: 'pad-armor-4', kind: 'armor', x: -44, z: -16 },
  { id: 'pad-medkit-4', kind: 'medkit', x: 44, z: 16 },
  { id: 'pad-smg-3', kind: 'smg', x: 0, z: -44 },
  { id: 'pad-shotgun-3', kind: 'shotgun', x: 4, z: 44 },
  // v1.2: the golden tracker (rare — one pad, long respawn)
  { id: 'pad-tracker-1', kind: 'tracker', x: -1, z: -12 },
];

/**
 * Hedges: walk-through planters you can hide in (no collision, don't stop bullets).
 * Concealment rules live on the server (systems/visibility.ts).
 */
export interface Hedge extends Aabb {
  id: string;
  height: number;
}

let hedgeSeq = 0;
function hedge(cx: number, cz: number, w: number, d: number): Hedge {
  hedgeSeq += 1;
  return {
    id: `hedge-${hedgeSeq}`,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    height: HEDGE_HEIGHT,
  };
}

export const HEDGES: readonly Hedge[] = [
  hedge(13.6, -18, 1.6, 4.2), // plaza, west side
  hedge(28.8, -21, 1.6, 4.2), // plaza, east side
  hedge(-14, -5.1, 3.6, 1.4), // north sidewalk
  hedge(18, 5.1, 3.6, 1.4), // south sidewalk
  hedge(-3, 17.8, 3.2, 1.6), // parking lot median
  hedge(-22, 13.6, 3.4, 1.5), // south-west yard
  hedge(-4.5, -13.2, 1.6, 3.4), // north court
  hedge(30.6, 8.2, 1.4, 3.4), // east corner
  hedge(-27.5, -13, 3.4, 1.5), // west yard
  hedge(-44, -2, 1.4, 3.4), // west belt, by the street
  hedge(44, 2, 1.4, 3.4), // east belt, by the street
  hedge(-2, -44, 3.4, 1.4), // north belt
  hedge(28, 44, 3.4, 1.4), // south belt
];

/** The hedge whose footprint contains `p`, if any. */
export function hedgeAt(p: Vec2): Hedge | null {
  for (const h of HEDGES) if (pointInAabb(p, h)) return h;
  return null;
}

export const DUMPSTERS: readonly BoxProp[] = BOX_PROPS.filter((b) => b.kind === 'dumpster');

/** Distance from `p` to the edge of box `b` (0 inside). */
export function distToAabb(p: Vec2, b: Aabb): number {
  const dx = p.x - clamp(p.x, b.minX, b.maxX);
  const dz = p.z - clamp(p.z, b.minZ, b.maxZ);
  return Math.hypot(dx, dz);
}

/** Closest dumpster within reach of a player of radius `r` standing at `p`. */
export function dumpsterNear(p: Vec2, r: number): BoxProp | null {
  let best: BoxProp | null = null;
  let bestD = r + DUMPSTER_RANGE;
  for (const d of DUMPSTERS) {
    const dd = distToAabb(p, d);
    if (dd <= bestD) {
      bestD = dd;
      best = d;
    }
  }
  return best;
}

/** Solid (movement-blocking) geometry. */
export const SOLID_BOXES: readonly BoxProp[] = BOX_PROPS;
export const SOLID_CIRCLES: readonly RoundProp[] = ROUND_PROPS;

/** Geometry that blocks line of sight / bullets. */
export const SHOT_BOXES: readonly BoxProp[] = BOX_PROPS.filter((b) => b.blocksShots);
export const SHOT_CIRCLES: readonly RoundProp[] = ROUND_PROPS.filter((c) => c.blocksShots);

/** True when a circle of radius r at p is inside the interior and overlaps no solid geometry. */
export function isPositionFree(p: Vec2, r: number): boolean {
  if (p.x - r < INTERIOR.minX || p.x + r > INTERIOR.maxX) return false;
  if (p.z - r < INTERIOR.minZ || p.z + r > INTERIOR.maxZ) return false;
  for (const b of SOLID_BOXES) if (circleIntersectsAabb(p, r, b)) return false;
  for (const c of SOLID_CIRCLES) if (circleIntersectsCircle(p, r, c)) return false;
  return true;
}

/** Picks a random free point inside the interior (rejection sampling). */
export function randomFreePoint(r: number, rand: () => number = Math.random, margin = 1): Vec2 | null {
  for (let i = 0; i < 64; i += 1) {
    const p = {
      x: INTERIOR.minX + margin + rand() * (INTERIOR.maxX - INTERIOR.minX - margin * 2),
      z: INTERIOR.minZ + margin + rand() * (INTERIOR.maxZ - INTERIOR.minZ - margin * 2),
    };
    if (isPositionFree(p, r)) return p;
  }
  return null;
}
