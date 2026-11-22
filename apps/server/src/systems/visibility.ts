/**
 * Who can see whom. The server only sends each client the players it can see (Colyseus
 * StateView), so hidden positions never leave the server — no wallhack can reveal them.
 *
 * - Players in a dumpster are invisible.
 * - Attacking, throwing or getting hit reveals you to everyone for a moment.
 * - In a hedge you're seen only from close up (closer still if crouched / standing still), or by
 *   someone in the same hedge.
 * - Crouched in the open you're off the radar: only seen nearby with a clear line of sight.
 * - Everyone else is visible everywhere (the minimap shows them).
 */
import {
  HEDGE_REVEAL_MOVING,
  HEDGE_REVEAL_STILL,
  SNEAK_REVEAL_RANGE,
  VISIBILITY_HYSTERESIS,
  dist,
  hasLineOfSight,
} from '@street-arena/shared';
import type { SimPlayer } from '../sim/types.js';

/** Moving faster than this inside a hedge (upright) rustles the leaves. */
const RUSTLE_SPEED = 0.5;

export function canSee(viewer: SimPlayer, target: SimPlayer, now: number, wasVisible = false): boolean {
  if (viewer.id === target.id || !target.alive) return true;
  if (target.dumpsterId) return false;
  if (now < target.revealUntil) return true;
  const margin = wasVisible ? VISIBILITY_HYSTERESIS : 0;
  if (target.hedgeId) {
    if (viewer.alive && viewer.hedgeId === target.hedgeId) return true;
    const rustling = !target.crouching && Math.hypot(target.mv.vx, target.mv.vz) > RUSTLE_SPEED;
    const range = (rustling ? HEDGE_REVEAL_MOVING : HEDGE_REVEAL_STILL) + margin;
    return dist(viewer.pos, target.pos) <= range;
  }
  if (target.crouching) {
    return (
      dist(viewer.pos, target.pos) <= SNEAK_REVEAL_RANGE + margin && hasLineOfSight(viewer.pos, target.pos)
    );
  }
  return true;
}

/** viewer id → ids of the players that viewer can see (always including itself). */
export type VisibilityMap = Map<string, Set<string>>;

export function computeVisibility(
  players: Iterable<SimPlayer>,
  now: number,
  prev: VisibilityMap = new Map(),
): VisibilityMap {
  const list = [...players];
  const out: VisibilityMap = new Map();
  for (const viewer of list) {
    const before = prev.get(viewer.id);
    const seen = new Set<string>();
    for (const target of list) {
      if (canSee(viewer, target, now, before?.has(target.id) ?? false)) seen.add(target.id);
    }
    out.set(viewer.id, seen);
  }
  return out;
}
