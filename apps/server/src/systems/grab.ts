/**
 * Grab (E next to an armed enemy you face): take the weapon out of their hands. Server-only rules:
 * close (GRAB_RANGE), in front of you (GRAB_CONE), about the same height, not protected or
 * mid-roll, a cooldown after each success. The victim falls back to fists and is staggered
 * briefly; whatever you held in that slot drops at your feet.
 */
import {
  GRAB_CONE,
  GRAB_COOLDOWN,
  GRAB_RANGE,
  GRAB_STAGGER,
  angleDiff,
  isWeaponId,
  slotOf,
} from '@street-arena/shared';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { reveal } from './hiding.js';
import { dropWeapon, equip, loseActiveWeapon, type ItemWorld } from './pickups.js';

export interface GrabWorld extends ItemWorld {
  players: Map<string, SimPlayer>;
  emit(e: GameEvent): void;
}

/** The enemy whose weapon `p` would grab right now, or null. */
export function grabTarget(world: GrabWorld, p: SimPlayer, now: number): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestD = GRAB_RANGE * GRAB_RANGE;
  for (const t of world.players.values()) {
    if (t.id === p.id || !t.alive || t.dumpsterId || now < t.protectedUntil) continue;
    if (t.slot === 'fists' || !isWeaponId(t.weapon.id) || slotOf(t.weapon.id) === null) continue;
    if (t.mv.rollT >= 0) continue; // can't grab a rolling player
    if (Math.abs(t.mv.y - p.mv.y) > 0.6) continue;
    const dx = t.pos.x - p.pos.x;
    const dz = t.pos.z - p.pos.z;
    const d = dx * dx + dz * dz;
    if (d > bestD) continue;
    if (Math.abs(angleDiff(p.aim, Math.atan2(dz, dx))) > GRAB_CONE) continue;
    bestD = d;
    best = t;
  }
  return best;
}

/** E pressed with no item to pick up: try to take an enemy's weapon. True when it worked. */
export function tryGrab(world: GrabWorld, p: SimPlayer, now: number): boolean {
  if (!p.alive || p.dumpsterId || p.mv.rollT >= 0 || now < p.nextGrabAt) return false;
  const t = grabTarget(world, p, now);
  if (!t) return false;
  const weapon = { ...t.weapon };
  loseActiveWeapon(t, now);
  t.switchUntil = Math.max(t.switchUntil, now + GRAB_STAGGER);
  const previous = equip(p, weapon, now);
  dropWeapon(world, previous, p.pos.x - 0.3, p.pos.z - 0.3);
  p.nextGrabAt = now + GRAB_COOLDOWN;
  reveal(p, now);
  reveal(t, now);
  world.emit({ type: 'grab', data: { byId: p.id, fromId: t.id, weapon: weapon.id, x: t.pos.x, z: t.pos.z } });
  return true;
}
