/**
 * The arena: one ~80 × 80 m city block (spec §3).
 * Defined ONCE here. The server uses it for collision + line of sight, the client uses it to place models.
 *
 * Coordinates: X = east, Z = south, Y = up. Origin is the block center. Units are meters.
 * Buildings ring the outside; the playable interior is INTERIOR (64 × 64 m).
 */
import { DUMPSTER_RANGE, HEDGE_HEIGHT } from './constants.js';
import type { Aabb, Circle, Vec2 } from './math.js';
import { circleIntersectsAabb, circleIntersectsCircle, clamp, pointInAabb } from './math.js';
import type { PickupWeaponId } from './weapons.js';

export const WORLD_HALF = 40;
export const INTERIOR: Readonly<Aabb> = { minX: -32, minZ: -32, maxX: 32, maxZ: 32 };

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
const STAIR_STEPS = 16;
const STAIR_RISE = ROOF_DECK_HEIGHT / STAIR_STEPS;
const STAIR_RUN = 0.42;

/** Staircase boxes against the deck's north wall (z 10.6..12), bottom step at the east end. */
function stairs(): BoxProp[] {
  const out: BoxProp[] = [];
  for (let i = 1; i <= STAIR_STEPS; i += 1) {
    const maxX = 20 - STAIR_RUN * (i - 1);
    out.push(bounds('step', maxX - STAIR_RUN, 10.6, maxX, 12, STAIR_RISE * i));
  }
  return out;
}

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
  // --- Outer ring of buildings (boundary) ---
  bounds('building', -40, -40, -20, -32, 14, 0),
  bounds('building', -20, -40, 0, -32, 10, 1),
  bounds('building', 0, -40, 20, -32, 18, 2),
  bounds('building', 20, -40, 40, -32, 12, 3),
  bounds('building', -40, 32, -18, 40, 12, 1),
  bounds('building', -18, 32, 4, 40, 16, 3),
  bounds('building', 4, 32, 22, 40, 11, 0),
  bounds('building', 22, 32, 40, 40, 15, 2),
  bounds('building', -40, -32, -32, -6, 13, 2),
  bounds('barrier', -40, -6, -32, 6, 2.2, 0),
  bounds('building', -40, 6, -32, 32, 11, 0),
  bounds('building', 32, -32, 40, -6, 12, 1),
  bounds('barrier', 32, -6, 40, 6, 2.2, 0),
  bounds('building', 32, 6, 40, 32, 14, 3),

  // --- Interior buildings ---
  bounds('building', -32, -32, -12, -15, 12, 1), // N1
  bounds('building', -7, -32, 10, -16, 16, 0), // N2
  bounds('building', -32, 15, -14, 32, 14, 2), // S1
  // S2: a 4 m flat-roof annex (west, walkable via the stairs below) + the tall block (east).
  bounds('deck', 8, 12, 20, 20, ROOF_DECK_HEIGHT, 0),
  bounds('building', 20, 12, 32, 20, 10, 3),
  bounds('building', 8, 25, 32, 32, 13, 1), // S3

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
  { kind: 'road', minX: -32, maxX: 32, minZ: -4, maxZ: 4 },
  { kind: 'sidewalk', minX: -32, maxX: 32, minZ: -6, maxZ: -4 },
  { kind: 'sidewalk', minX: -32, maxX: 32, minZ: 4, maxZ: 6 },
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
  { kind: 'sign', x: -30.4, z: -4.7, rot: 0 },
  { kind: 'sign', x: 30.4, z: 4.7, rot: Math.PI },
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
];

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
