/**
 * Shield walls (deployable barriers): where one goes and its footprint. Placement is decided by the
 * server from the player's position and aim; the client only renders what the server sends.
 */
import { BARRIER_DISTANCE, BARRIER_LENGTH, BARRIER_THICKNESS } from './constants.js';
import { INTERIOR, SOLID_BOXES, SOLID_CIRCLES } from './map.js';
import { circleIntersectsAabb, type Aabb, type Vec2 } from './math.js';

export interface BarrierPlacement {
  x: number;
  z: number;
  /** Long side along X (the wall faces north / south) or along Z (faces east / west). */
  alongX: boolean;
}

/** The wall's footprint (axis-aligned). */
export function barrierBox(b: BarrierPlacement): Aabb {
  const hx = (b.alongX ? BARRIER_LENGTH : BARRIER_THICKNESS) / 2;
  const hz = (b.alongX ? BARRIER_THICKNESS : BARRIER_LENGTH) / 2;
  return { minX: b.x - hx, maxX: b.x + hx, minZ: b.z - hz, maxZ: b.z + hz };
}

function overlaps(a: Aabb, b: Aabb): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

/**
 * A wall across your aim, BARRIER_DISTANCE in front of you, snapped to the nearest axis.
 * Null when it would end up inside a building, car or other solid prop, or outside the arena.
 */
export function placeBarrier(pos: Vec2, aim: number): BarrierPlacement | null {
  const cx = Math.cos(aim);
  const sz = Math.sin(aim);
  const facingX = Math.abs(cx) >= Math.abs(sz);
  const placement: BarrierPlacement = {
    x: pos.x + (facingX ? Math.sign(cx) * BARRIER_DISTANCE : 0),
    z: pos.z + (facingX ? 0 : Math.sign(sz) * BARRIER_DISTANCE),
    alongX: !facingX,
  };
  const box = barrierBox(placement);
  if (box.minX < INTERIOR.minX || box.maxX > INTERIOR.maxX) return null;
  if (box.minZ < INTERIOR.minZ || box.maxZ > INTERIOR.maxZ) return null;
  for (const b of SOLID_BOXES) if (overlaps(box, b)) return null;
  for (const c of SOLID_CIRCLES) {
    if (circleIntersectsAabb({ x: c.x, z: c.z }, c.r, box)) return null;
  }
  return placement;
}
