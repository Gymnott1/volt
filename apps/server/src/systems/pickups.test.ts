import {
  ARMOR_VEST_AMOUNT,
  MAX_ARMOR,
  MAX_HP,
  MEDKIT_AMOUNT,
  WEAPONS,
  WEAPON_PAD_RESPAWN,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { SimItem } from '../sim/types.js';
import {
  autoPickup,
  dropActive,
  dropWeapon,
  freshWeapon,
  interactPickup,
  requestSlot,
  updateItems,
} from './pickups.js';

function item(kind: SimItem['kind'], x: number, z: number, pad = true): SimItem {
  return {
    id: `${kind}-${x}`,
    kind,
    x,
    z,
    active: true,
    padId: pad ? `pad-${kind}` : null,
    respawnAt: 0,
    expiresAt: Infinity,
    weaponState: null,
  };
}

function setup(): World {
  const w = new World({ rand: () => 0 });
  const p = w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: false });
  p.pos = { x: 0, z: 0 };
  return w;
}

describe('pickups', () => {
  it('armor vest adds 25 armor up to 50 and respawns later', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    const vest = item('armor', 0.5, 0);
    w.items.set(vest.id, vest);
    autoPickup(w, p);
    expect(p.armor).toBe(ARMOR_VEST_AMOUNT);
    expect(vest.active).toBe(false);
    w.time += 25.01;
    updateItems(w);
    expect(vest.active).toBe(true);
    autoPickup(w, p);
    autoPickup(w, p);
    expect(p.armor).toBe(MAX_ARMOR);
  });

  it('full-armor / full-HP players do not waste pickups', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    p.armor = MAX_ARMOR;
    const vest = item('armor', 0.5, 0);
    const med = item('medkit', -0.5, 0);
    w.items.set(vest.id, vest);
    w.items.set(med.id, med);
    expect(autoPickup(w, p)).toHaveLength(0);
    expect(vest.active && med.active).toBe(true);
  });

  it('medkit heals 40 up to 100', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    p.hp = 75;
    w.items.set('m', { ...item('medkit', 0, 0.5), id: 'm' });
    autoPickup(w, p);
    expect(p.hp).toBe(MAX_HP);
    p.hp = 10;
    w.items.set('m2', { ...item('medkit', 0, -0.5), id: 'm2' });
    autoPickup(w, p);
    expect(p.hp).toBe(10 + MEDKIT_AMOUNT);
  });

  it('pickups out of reach are ignored (server-owned positions only)', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    p.hp = 10;
    w.items.set('m', { ...item('medkit', 5, 0), id: 'm' });
    autoPickup(w, p);
    expect(p.hp).toBe(10);
    w.items.set('gun', { ...item('pistol', 5, 0), id: 'gun' });
    expect(interactPickup(w, p)).toBeNull();
  });

  it('E takes a weapon into its slot: pad goes on cooldown, same-slot weapon drops with its ammo', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    const pad = { ...item('pistol', 0.4, 0), id: 'pad-pistol' };
    w.items.set(pad.id, pad);
    expect(interactPickup(w, p)).toBe('pistol');
    const pistol = WEAPONS.pistol;
    if (pistol.kind !== 'hitscan') throw new Error('pistol must be hitscan');
    expect(p.weapon).toEqual({ id: 'pistol', mag: pistol.magazine, reserve: pistol.reserve, durability: -1 });
    expect(p.slot).toBe('gun');
    expect(pad.active).toBe(false);
    expect(pad.respawnAt).toBeCloseTo(w.time + WEAPON_PAD_RESPAWN);

    // A melee weapon goes into the melee slot; the pistol stays in the gun slot.
    p.weapon.mag = 3;
    w.items.set('bat', { ...item('bat', 0, 0.4), id: 'bat' });
    expect(interactPickup(w, p)).toBe('bat');
    expect(p.slot).toBe('melee');
    expect(p.melee?.durability).toBe(12);
    expect(p.gun?.mag).toBe(3);

    // A second gun replaces the first one, which drops with its ammo.
    w.items.set('sg', { ...item('shotgun', -0.4, 0), id: 'sg' });
    expect(interactPickup(w, p)).toBe('shotgun');
    expect(p.gun?.id).toBe('shotgun');
    const dropped = [...w.items.values()].find((i) => i.padId === null && i.kind === 'pistol');
    expect(dropped?.weaponState?.mag).toBe(3);
  });

  it('slot switching, G drops the active weapon, and grenades are auto-picked up', () => {
    const w = setup();
    const p = w.players.get('p');
    if (!p) throw new Error('no player');
    w.items.set('bat', { ...item('bat', 0, 0.4), id: 'bat' });
    w.items.set('gun', { ...item('smg', 0.4, 0), id: 'gun' });
    interactPickup(w, p);
    interactPickup(w, p);
    expect(p.melee).not.toBeNull();
    expect(p.gun).not.toBeNull();
    requestSlot(p, 1, w.time);
    expect(p.weapon.id).toBe('fists');
    requestSlot(p, 4, w.time); // next → melee
    expect(p.slot).toBe('melee');
    requestSlot(p, 4, w.time); // next → gun
    expect(p.slot).toBe('gun');
    expect(dropActive(w, p)).toBe(true);
    expect(p.gun).toBeNull();
    expect(p.weapon.id).toBe('fists');
    expect([...w.items.values()].some((i) => i.kind === 'smg' && i.padId === null)).toBe(true);

    w.items.set('gr', { ...item('grenade', 0, -0.4), id: 'gr' });
    autoPickup(w, p);
    expect(p.grenades).toBe(2);
  });

  it('dropped weapons despawn and fists are never dropped', () => {
    const w = setup();
    dropWeapon(w, freshWeapon('fists'), 0, 0);
    expect(w.items.size).toBe(0);
    dropWeapon(w, freshWeapon('knife'), 0, 0);
    expect(w.items.size).toBe(1);
    w.time += 31;
    updateItems(w);
    expect(w.items.size).toBe(0);
  });
});
