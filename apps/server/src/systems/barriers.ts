/**
 * Shield walls and 360° domes: deployed by a player (B / D-pad down / WALL — tap for a wall, hold
 * for a dome), they stop bullets and grenade blasts for everyone until they break or fade.
 * Players can walk through them (energy, not concrete), and melee goes through too.
 * A shot that starts inside a shield ignores it (shooting out of your own cover).
 */
import {
  BARRIER_COOLDOWN,
  BARRIER_DURATION,
  BARRIER_HP,
  DOME_DURATION,
  DOME_HP,
  DOME_RADIUS,
  barrierBox,
  distSq,
  pointInAabb,
  placeBarrier,
  segmentAabb,
  segmentCircle,
  type Vec2,
} from '@street-arena/shared';
import type { SimBarrier, SimPlayer } from '../sim/types.js';
import { reveal } from './hiding.js';

export interface BarrierWorld {
  time: number;
  barriers: Map<string, SimBarrier>;
  nextId(prefix: string): string;
}

/**
 * Deploys a shield if allowed: a wall in front of the player, or (`dome`) a 360° dome around them.
 * Returns it, or null.
 */
export function deployBarrier(
  world: BarrierWorld,
  p: SimPlayer,
  now: number,
  dome = false,
): SimBarrier | null {
  if (!p.alive || p.dumpsterId || now < p.nextBarrierAt || p.mv.rollT >= 0) return null;
  const id = world.nextId('w');
  let wall: SimBarrier;
  if (dome) {
    const r = DOME_RADIUS;
    wall = {
      id,
      ownerId: p.id,
      x: p.pos.x,
      z: p.pos.z,
      alongX: true,
      dome: true,
      box: { minX: p.pos.x - r, maxX: p.pos.x + r, minZ: p.pos.z - r, maxZ: p.pos.z + r },
      hp: DOME_HP,
      expiresAt: now + DOME_DURATION,
    };
  } else {
    const place = placeBarrier(p.pos, p.aim);
    if (!place) return null;
    wall = {
      id,
      ownerId: p.id,
      ...place,
      dome: false,
      box: barrierBox(place),
      hp: BARRIER_HP,
      expiresAt: now + BARRIER_DURATION,
    };
  }
  world.barriers.set(id, wall);
  p.nextBarrierAt = now + BARRIER_COOLDOWN;
  reveal(p, now); // deploying gives you away
  return wall;
}

/** Removes broken and expired walls. */
export function updateBarriers(world: BarrierWorld, now: number): void {
  for (const [id, w] of world.barriers) {
    if (w.hp <= 0 || now >= w.expiresAt) world.barriers.delete(id);
  }
}

/**
 * First wall hit by the segment from → to: its id and the hit fraction (0..1) along the segment.
 * Walls that contain `from` are ignored.
 */
export function barrierHit(
  barriers: Map<string, SimBarrier>,
  from: Vec2,
  to: Vec2,
): { id: string; t: number } | null {
  let best: { id: string; t: number } | null = null;
  for (const w of barriers.values()) {
    if (insideShield(w, from)) continue; // shooting out of your own cover
    const t = w.dome
      ? segmentCircle(from, to, { x: w.x, z: w.z, r: DOME_RADIUS })
      : segmentAabb(from, to, w.box);
    if (t !== null && (!best || t < best.t)) best = { id: w.id, t };
  }
  return best;
}

export function insideShield(w: SimBarrier, p: Vec2): boolean {
  return w.dome ? distSq(p, w) <= DOME_RADIUS * DOME_RADIUS : pointInAabb(p, w.box);
}

/** Distance from `p` to the shield's surface (0 inside). */
export function distToShield(w: SimBarrier, p: Vec2): number {
  if (w.dome) return Math.max(0, Math.sqrt(distSq(p, w)) - DOME_RADIUS);
  const cx = Math.max(w.box.minX, Math.min(p.x, w.box.maxX));
  const cz = Math.max(w.box.minZ, Math.min(p.z, w.box.maxZ));
  return Math.hypot(p.x - cx, p.z - cz);
}

export function damageBarrier(barriers: Map<string, SimBarrier>, id: string, amount: number): void {
  const w = barriers.get(id);
  if (w) w.hp = Math.max(0, w.hp - amount);
}
