/**
 * Pickups and inventory: armor vests, medkits, grenades, weapon pads and dropped weapons
 * (spec §2.3, §2.4; v1.1: one melee + one gun slot, plus fists).
 */
import {
  ARMOR_VEST_AMOUNT,
  DROPPED_WEAPON_TTL,
  HEALTH_PICKUP_RESPAWN,
  ITEM_PICKUP_RADIUS,
  MAX_ARMOR,
  MAX_HP,
  MEDKIT_AMOUNT,
  PICKUP_PADS,
  TRACKER_MAX,
  TRACKER_RESPAWN,
  WEAPONS,
  WEAPON_PAD_RESPAWN,
  distSq,
  slotOf,
  type HeldWeaponId,
  type PickupWeaponId,
  type WeaponSlot,
} from '@street-arena/shared';
import { isHeldWeapon, isPickupWeapon, type HeldWeapon, type SimItem, type SimPlayer } from '../sim/types.js';

/** Seconds a weapon switch takes before you can attack. */
export const SWITCH_TIME = 0.25;

export interface ItemWorld {
  time: number;
  items: Map<string, SimItem>;
  nextId(prefix: string): string;
}

export function freshWeapon(id: HeldWeaponId): HeldWeapon {
  const def = WEAPONS[id];
  if (def.kind === 'hitscan') return { id, mag: def.magazine, reserve: def.reserve, durability: -1 };
  if (def.kind === 'melee') return { id, mag: 0, reserve: 0, durability: def.durability ?? -1 };
  return { id, mag: 0, reserve: 0, durability: -1 };
}

export const FISTS: Readonly<HeldWeapon> = { id: 'fists', mag: 0, reserve: 0, durability: -1 };

// --- Inventory ------------------------------------------------------------------

/** Makes `slot` the active hand (falls back to fists if that slot is empty). */
export function setActiveSlot(p: SimPlayer, slot: WeaponSlot, now: number): void {
  const w = slot === 'melee' ? p.melee : slot === 'gun' ? p.gun : null;
  const target: WeaponSlot = w ? slot : 'fists';
  if (target === p.slot && p.weapon === (w ?? p.weapon)) return;
  p.slot = target;
  p.weapon = w ?? { ...FISTS };
  p.reloadEndsAt = 0;
  p.comboCount = 0;
  p.switchUntil = now + SWITCH_TIME;
}

/** Handles a slot request from input: 1 fists, 2 melee, 3 gun, 4 next available. */
export function requestSlot(p: SimPlayer, req: number, now: number): void {
  if (req <= 0) return;
  if (req === 1) setActiveSlot(p, 'fists', now);
  else if (req === 2 && p.melee) setActiveSlot(p, 'melee', now);
  else if (req === 3 && p.gun) setActiveSlot(p, 'gun', now);
  else if (req === 4) {
    const order: WeaponSlot[] = ['fists', 'melee', 'gun'];
    const available = order.filter((s) => s === 'fists' || (s === 'melee' ? p.melee : p.gun));
    const i = available.indexOf(p.slot);
    const next = available[(i + 1) % available.length] ?? 'fists';
    if (next !== p.slot) setActiveSlot(p, next, now);
  }
}

/** The active weapon broke / ran dry: empty its slot and fall back to fists. */
export function loseActiveWeapon(p: SimPlayer, now: number): void {
  if (p.slot === 'melee') p.melee = null;
  if (p.slot === 'gun') p.gun = null;
  setActiveSlot(p, 'fists', now);
}

/** Puts a weapon into its slot (returning whatever was there) and makes it active. */
export function equip(p: SimPlayer, w: HeldWeapon, now: number): HeldWeapon | null {
  const slot = slotOf(w.id);
  let previous: HeldWeapon | null = null;
  if (slot === 'melee') {
    previous = p.melee;
    p.melee = w;
  } else if (slot === 'gun') {
    previous = p.gun;
    p.gun = w;
  }
  if (slot === 'melee' || slot === 'gun') {
    p.slot = 'fists'; // force setActiveSlot to switch
    setActiveSlot(p, slot, now);
  }
  return previous;
}

// --- Items ---------------------------------------------------------------------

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
  // Pickups sit on the street: no grabbing them from a car roof.
  return it.active && p.mv.y <= 1 && distSq(p.pos, it) <= ITEM_PICKUP_RADIUS * ITEM_PICKUP_RADIUS;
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
 * Auto-pickups (armor, medkit, grenades) — only consumed when the player actually benefits.
 * Returns the items picked up.
 */
export function autoPickup(world: ItemWorld, p: SimPlayer): SimItem[] {
  if (!p.alive) return [];
  const got: SimItem[] = [];
  const grenade = WEAPONS.grenade;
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
    } else if (it.kind === 'tracker' && p.trackers < TRACKER_MAX) {
      p.trackers += 1;
      consume(world, it, TRACKER_RESPAWN);
      got.push(it);
    } else if (it.kind === 'grenade' && grenade.kind === 'throwable' && p.grenades < grenade.maxCarry) {
      p.grenades = Math.min(grenade.maxCarry, p.grenades + grenade.perPickup);
      consume(world, it, WEAPON_PAD_RESPAWN);
      got.push(it);
    }
  }
  return got;
}

/** Finds the nearest hand weapon the player could pick up with E. */
export function nearestWeaponItem(world: ItemWorld, p: SimPlayer): SimItem | null {
  let best: SimItem | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const it of world.items.values()) {
    if (!isHeldWeapon(it.kind) || !inReach(p, it)) continue;
    const d = distSq(p.pos, it);
    if (d < bestD) {
      bestD = d;
      best = it;
    }
  }
  return best;
}

/** Drops a weapon as a world item (keeps its ammo / durability). */
export function dropWeapon(world: ItemWorld, weapon: HeldWeapon | null, x: number, z: number): void {
  if (!weapon || weapon.id === 'fists') return;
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

/** G pressed: drop the active weapon on the floor. */
export function dropActive(world: ItemWorld, p: SimPlayer): boolean {
  if (!p.alive || p.slot === 'fists') return false;
  dropWeapon(world, p.weapon, p.pos.x, p.pos.z);
  loseActiveWeapon(p, world.time);
  return true;
}

/** Death: everything in the hands drops. */
export function dropInventory(world: ItemWorld, p: SimPlayer): void {
  dropWeapon(world, p.melee, p.pos.x - 0.35, p.pos.z);
  dropWeapon(world, p.gun, p.pos.x + 0.35, p.pos.z);
  p.melee = null;
  p.gun = null;
  p.slot = 'fists';
  p.weapon = { ...FISTS };
  p.grenades = 0;
}

/**
 * E pressed: take the nearest weapon in reach into its slot. Whatever was in that slot drops on
 * the floor. Returns the picked-up weapon id, or null.
 */
export function interactPickup(world: ItemWorld, p: SimPlayer): PickupWeaponId | null {
  if (!p.alive) return null;
  const it = nearestWeaponItem(world, p);
  if (!it || !isPickupWeapon(it.kind) || !isHeldWeapon(it.kind)) return null;
  const kind = it.kind;
  const next = it.weaponState ? { ...it.weaponState } : freshWeapon(kind);
  consume(world, it, WEAPON_PAD_RESPAWN);
  const previous = equip(p, next, world.time);
  // Drop the replaced weapon slightly offset so it isn't immediately re-picked by mistake.
  dropWeapon(world, previous, p.pos.x + 0.3, p.pos.z + 0.3);
  return kind;
}
