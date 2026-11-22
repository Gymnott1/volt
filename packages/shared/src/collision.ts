/** World collision + line of sight against the shared map geometry. */
import { INTERIOR, SHOT_BOXES, SHOT_CIRCLES, SOLID_BOXES, SOLID_CIRCLES } from './map.js';
import type { Aabb, Circle, Vec2 } from './math.js';
import { clamp, resolveCircleAabb, resolveCircleCircle, segmentAabb, segmentCircle } from './math.js';

export interface CollisionWorld {
  boxes: readonly Aabb[];
  circles: readonly Circle[];
  bounds: Aabb;
}

export const ARENA_WORLD: CollisionWorld = { boxes: SOLID_BOXES, circles: SOLID_CIRCLES, bounds: INTERIOR };
export const SHOT_WORLD: CollisionWorld = { boxes: SHOT_BOXES, circles: SHOT_CIRCLES, bounds: INTERIOR };

const RESOLVE_ITERATIONS = 4;

/** Pushes a circle out of all solid geometry and keeps it inside the bounds. */
export function resolveWorldCollision(p: Vec2, r: number, world: CollisionWorld = ARENA_WORLD): Vec2 {
  let cur: Vec2 = { x: p.x, z: p.z };
  for (let iter = 0; iter < RESOLVE_ITERATIONS; iter += 1) {
    let moved = false;
    for (const b of world.boxes) {
      const out = resolveCircleAabb(cur, r, b);
      if (out) {
        cur = out;
        moved = true;
      }
    }
    for (const c of world.circles) {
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
