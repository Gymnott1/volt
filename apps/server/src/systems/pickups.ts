/** Pickups: armor vests, medkits, weapon pads and dropped weapons (spec §2.3, §2.4). */
import {
  ARMOR_VEST_AMOUNT,
  DROPPED_WEAPON_TTL,
  HEALTH_PICKUP_RESPAWN,
  ITEM_PICKUP_RADIUS,
  MAX_ARMOR,
  MAX_HP,
  MEDKIT_AMOUNT,
  PICKUP_PADS,
  WEAPONS,
  WEAPON_PAD_RESPAWN,
  distSq,
  type PickupWeaponId,
  type WeaponId,
} from '@street-arena/shared';
import { isPickupWeapon, type HeldWeapon, type SimItem, type SimPlayer } from '../sim/types.js';

export interface ItemWorld {
  time: number;
  items: Map<string, SimItem>;
  nextId(prefix: string): string;
}

export function freshWeapon(id: WeaponId): HeldWeapon {
  const def = WEAPONS[id];
  if (def.kind === 'hitscan') return { id, mag: def.magazine, reserve: def.reserve, durability: -1 };
  return { id, mag: 0, reserve: 0, durability: def.durability ?? -1 };
}

export const FISTS: Readonly<HeldWeapon> = { id: 'fists', mag: 0, reserve: 0, durability: -1 };

/** Creates the pad items (once, at room start). */
export function createPadItems(world: ItemWorld): void {
  for (const pad of PICKUP_PADS) {
    world.items.set(pad.id, {
      id: pad.id,
      kind: pad.kind,
      x: pad.x,
      z: pad.z,
      active: true,
      padId: pad.id,
      respawnAt: 0,
      expiresAt: Number.POSITIVE_INFINITY,
      weaponState: null,
    });
  }
}

/** Respawns pad items and expires dropped weapons. */
export function updateItems(world: ItemWorld): void {
  for (const [id, it] of world.items) {
    if (it.padId === null) {
      if (world.time >= it.expiresAt) world.items.delete(id);
    } else if (!it.active && world.time >= it.respawnAt) {
      it.active = true;
    }
  }
}

function inReach(p: SimPlayer, it: SimItem): boolean {
  return it.active && distSq(p.pos, it) <= ITEM_PICKUP_RADIUS * ITEM_PICKUP_RADIUS;
}

function consume(world: ItemWorld, it: SimItem, respawn: number): void {
  if (it.padId === null) {
    world.items.delete(it.id);
  } else {
    it.active = false;
    it.respawnAt = world.time + respawn;
  }
}

/**
 * Auto-pickups (armor, medkit) — only consumed when the player actually benefits.
 * Returns the kinds picked up.
 */
export function autoPickup(world: ItemWorld, p: SimPlayer): SimItem[] {
  if (!p.alive) return [];
  const got: SimItem[] = [];
  for (const it of world.items.values()) {
    if (!inReach(p, it)) continue;
    if (it.kind === 'armor' && p.armor < MAX_ARMOR) {
      p.armor = Math.min(MAX_ARMOR, p.armor + ARMOR_VEST_AMOUNT);
      consume(world, it, HEALTH_PICKUP_RESPAWN);
      got.push(it);
    } else if (it.kind === 'medkit' && p.hp < MAX_HP) {
      p.hp = Math.min(MAX_HP, p.hp + MEDKIT_AMOUNT);
      consume(world, it, HEALTH_PICKUP_RESPAWN);
      got.push(it);
    }
  }
  return got;
}

/** Finds the nearest weapon item the player could pick up with E. */
export function nearestWeaponItem(world: ItemWorld, p: SimPlayer): SimItem | null {
  let best: SimItem | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const it of world.items.values()) {
    if (!isPickupWeapon(it.kind) || !inReach(p, it)) continue;
    const d = distSq(p.pos, it);
    if (d < bestD) {
      bestD = d;
      best = it;
    }
  }
  return best;
}

/** Drops a weapon as a world item (keeps its ammo / durability). */
export function dropWeapon(world: ItemWorld, weapon: HeldWeapon, x: number, z: number): void {
  if (weapon.id === 'fists') return;
  const id = world.nextId('w');
  world.items.set(id, {
    id,
    kind: weapon.id,
    x,
    z,
    active: true,
    padId: null,
    respawnAt: 0,
    expiresAt: world.time + DROPPED_WEAPON_TTL,
    weaponState: { ...weapon },
  });
}

/**
 * E pressed: swap to the nearest weapon in reach. The held weapon (if any) drops on the floor.
 * Returns the picked-up weapon id, or null.
 */
export function interactPickup(world: ItemWorld, p: SimPlayer): PickupWeaponId | null {
  if (!p.alive) return null;
  const it = nearestWeaponItem(world, p);
  if (!it || !isPickupWeapon(it.kind)) return null;
  const kind = it.kind;
  const next = it.weaponState ? { ...it.weaponState } : freshWeapon(kind);
  consume(world, it, WEAPON_PAD_RESPAWN);
  // Drop the current weapon slightly offset so it isn't immediately re-picked by mistake.
  dropWeapon(world, p.weapon, p.pos.x + 0.3, p.pos.z + 0.3);
  p.weapon = next;
  p.reloadEndsAt = 0;
  p.comboCount = 0;
  return kind;
}
