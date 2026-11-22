/** World collision + line of sight against the shared map geometry. */
import { INTERIOR, SHOT_BOXES, SHOT_CIRCLES, SOLID_BOXES, SOLID_CIRCLES } from './map.js';
import type { Aabb, Circle, Vec2 } from './math.js';
import { clamp, resolveCircleAabb, resolveCircleCircle, segmentAabb, segmentCircle } from './math.js';

export interface CollisionWorld {
  boxes: readonly Aabb[];
  circles: readonly Circle[];
  bounds: Aabb;
}

/** Uniform-grid broadphase over a CollisionWorld (built lazily, cached per world object). */
const BROAD_CELL = 4;
interface Broadphase {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  boxes: Aabb[][];
  circles: Circle[][];
}
const broadCache = new WeakMap<CollisionWorld, Broadphase>();

function cellRange(min: number, max: number, origin: number, count: number): [number, number] {
  const a = Math.max(0, Math.floor((min - origin) / BROAD_CELL));
  const b = Math.min(count - 1, Math.floor((max - origin) / BROAD_CELL));
  return [a, b];
}

function getBroadphase(world: CollisionWorld): Broadphase {
  let bp = broadCache.get(world);
  if (bp) return bp;
  const pad = 2; // colliders may poke slightly outside the bounds (outer buildings)
  const minX = world.bounds.minX - pad * BROAD_CELL;
  const minZ = world.bounds.minZ - pad * BROAD_CELL;
  const cols = Math.ceil((world.bounds.maxX - world.bounds.minX) / BROAD_CELL) + pad * 2;
  const rows = Math.ceil((world.bounds.maxZ - world.bounds.minZ) / BROAD_CELL) + pad * 2;
  const boxes: Aabb[][] = Array.from({ length: cols * rows }, () => []);
  const circles: Circle[][] = Array.from({ length: cols * rows }, () => []);
  for (const b of world.boxes) {
    const [c0, c1] = cellRange(b.minX, b.maxX, minX, cols);
    const [r0, r1] = cellRange(b.minZ, b.maxZ, minZ, rows);
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) boxes[r * cols + c]?.push(b);
  }
  for (const ci of world.circles) {
    const [c0, c1] = cellRange(ci.x - ci.r, ci.x + ci.r, minX, cols);
    const [r0, r1] = cellRange(ci.z - ci.r, ci.z + ci.r, minZ, rows);
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) circles[r * cols + c]?.push(ci);
  }
  bp = { minX, minZ, cols, rows, boxes, circles };
  broadCache.set(world, bp);
  return bp;
}

/** Scratch buffers for allocation-free broadphase queries (stamp-based dedupe). */
const boxStamp = new WeakMap<Aabb, number>();
const circleStamp = new WeakMap<Circle, number>();
let queryStamp = 0;
const nearBoxes: Aabb[] = [];
const nearCircles: Circle[] = [];

/** Fills nearBoxes / nearCircles with colliders whose cells overlap the square around p. */
function gatherNearby(world: CollisionWorld, p: Vec2, reach: number): void {
  const bp = getBroadphase(world);
  queryStamp += 1;
  nearBoxes.length = 0;
  nearCircles.length = 0;
  const [c0, c1] = cellRange(p.x - reach, p.x + reach, bp.minX, bp.cols);
  const [r0, r1] = cellRange(p.z - reach, p.z + reach, bp.minZ, bp.rows);
  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      for (const b of bp.boxes[r * bp.cols + c] ?? []) {
        if (boxStamp.get(b) !== queryStamp) {
          boxStamp.set(b, queryStamp);
          nearBoxes.push(b);
        }
      }
      for (const ci of bp.circles[r * bp.cols + c] ?? []) {
        if (circleStamp.get(ci) !== queryStamp) {
          circleStamp.set(ci, queryStamp);
          nearCircles.push(ci);
        }
      }
    }
  }
}

export const ARENA_WORLD: CollisionWorld = { boxes: SOLID_BOXES, circles: SOLID_CIRCLES, bounds: INTERIOR };
export const SHOT_WORLD: CollisionWorld = { boxes: SHOT_BOXES, circles: SHOT_CIRCLES, bounds: INTERIOR };

/** Builds the collision broadphase up front so it never happens inside a simulation tick. */
export function prepareCollision(): void {
  getBroadphase(ARENA_WORLD);
}

const RESOLVE_ITERATIONS = 4;

/** Pushes a circle out of all solid geometry and keeps it inside the bounds. */
export function resolveWorldCollision(p: Vec2, r: number, world: CollisionWorld = ARENA_WORLD): Vec2 {
  let cur: Vec2 = { x: p.x, z: p.z };
  // A resolve step pushes at most ~r, so colliders within r * 3 cover every iteration.
  gatherNearby(world, p, r * 3 + 0.5);
  for (let iter = 0; iter < RESOLVE_ITERATIONS; iter += 1) {
    let moved = false;
    for (const b of nearBoxes) {
      const out = resolveCircleAabb(cur, r, b);
      if (out) {
        cur = out;
        moved = true;
      }
    }
    for (const c of nearCircles) {
      const out = resolveCircleCircle(cur, r, c);
      if (out) {
        cur = out;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return {
    x: clamp(cur.x, world.bounds.minX + r, world.bounds.maxX - r),
    z: clamp(cur.z, world.bounds.minZ + r, world.bounds.maxZ - r),
  };
}

/**
 * Moves a circle by (dx, dz), sub-stepping so a single step never exceeds half the radius
 * (prevents tunnelling through thin geometry), resolving collisions after each sub-step.
 */
export function moveCircle(
  p: Vec2,
  r: number,
  dx: number,
  dz: number,
  world: CollisionWorld = ARENA_WORLD,
): Vec2 {
  const distance = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(distance / (r * 0.5)));
  let cur: Vec2 = { x: p.x, z: p.z };
  for (let i = 0; i < steps; i += 1) {
    cur = resolveWorldCollision({ x: cur.x + dx / steps, z: cur.z + dz / steps }, r, world);
  }
  return cur;
}

/** Returns the parameter t ∈ [0,1] where the segment first hits shot-blocking geometry, or null. */
export function raycastWorld(from: Vec2, to: Vec2, world: CollisionWorld = SHOT_WORLD): number | null {
  let best: number | null = null;
  for (const b of world.boxes) {
    const t = segmentAabb(from, to, b);
    if (t !== null && (best === null || t < best)) best = t;
  }
  for (const c of world.circles) {
    const t = segmentCircle(from, to, c);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** True when nothing that blocks shots lies between a and b. */
export function hasLineOfSight(a: Vec2, b: Vec2, world: CollisionWorld = SHOT_WORLD): boolean {
  return raycastWorld(a, b, world) === null;
}
