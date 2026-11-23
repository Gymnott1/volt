/**
 * Shield walls: deployed by a player (B / D-pad down / WALL), they stop bullets and grenade blasts
 * for everyone until they break or fade. Players can walk through them (energy, not concrete), and
 * melee goes through too. A shot that starts inside a wall ignores that wall (shooting out of it).
 */
import {
  BARRIER_COOLDOWN,
  BARRIER_DURATION,
  BARRIER_HP,
  barrierBox,
  pointInAabb,
  placeBarrier,
  segmentAabb,
  type Vec2,
} from '@street-arena/shared';
import type { SimBarrier, SimPlayer } from '../sim/types.js';
import { reveal } from './hiding.js';

export interface BarrierWorld {
  time: number;
  barriers: Map<string, SimBarrier>;
  nextId(prefix: string): string;
}

/** Deploys a wall in front of the player if allowed. Returns it, or null. */
export function deployBarrier(world: BarrierWorld, p: SimPlayer, now: number): SimBarrier | null {
  if (!p.alive || p.dumpsterId || now < p.nextBarrierAt || p.mv.rollT >= 0) return null;
  const place = placeBarrier(p.pos, p.aim);
  if (!place) return null;
  const id = world.nextId('w');
  const wall: SimBarrier = {
    id,
    ownerId: p.id,
    ...place,
    box: barrierBox(place),
    hp: BARRIER_HP,
    expiresAt: now + BARRIER_DURATION,
  };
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
    if (pointInAabb(from, w.box)) continue;
    const t = segmentAabb(from, to, w.box);
    if (t !== null && (!best || t < best.t)) best = { id: w.id, t };
  }
  return best;
}

export function damageBarrier(barriers: Map<string, SimBarrier>, id: string, amount: number): void {
  const w = barriers.get(id);
  if (w) w.hp = Math.max(0, w.hp - amount);
}
