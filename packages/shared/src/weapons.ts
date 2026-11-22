/** Weapon definitions — the single source of balance (spec §2.3). */

export const WEAPON_IDS = ['fists', 'bat', 'knife', 'pistol', 'shotgun'] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];
export type PickupWeaponId = Exclude<WeaponId, 'fists'>;
export const PICKUP_WEAPON_IDS: readonly PickupWeaponId[] = ['bat', 'knife', 'pistol', 'shotgun'];

interface WeaponBase {
  id: WeaponId;
  displayName: string;
  /** Seconds between attacks. */
  cooldown: number;
  damage: number;
  /** Max reach in meters (melee: center-to-target-edge, hitscan: ray length). */
  range: number;
}

export interface MeleeWeapon extends WeaponBase {
  kind: 'melee';
  /** Full angle of the frontal hit arc, in degrees. */
  arcDeg: number;
  /** Max targets damaged by one swing. */
  maxTargets: number;
  /** Swings before the weapon breaks; null = infinite. */
  durability: number | null;
  /** Optional combo: every Nth consecutive hit deals `finisherDamage` and knocks back. */
  combo: { hits: number; finisherDamage: number; knockback: number; resetAfter: number } | null;
}

export interface HitscanWeapon extends WeaponBase {
  kind: 'hitscan';
  pellets: number;
  /** Full spread cone in degrees (pellets are distributed evenly across it). */
  spreadDeg: number;
  /** Damage is full up to this distance, then falls off linearly to `minFalloffMultiplier` at `range`. */
  falloffStart: number | null;
  minFalloffMultiplier: number;
  magazine: number;
  reserve: number;
  reloadTime: number;
}

export type WeaponDef = MeleeWeapon | HitscanWeapon;

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  fists: {
    id: 'fists',
    kind: 'melee',
    displayName: 'Fists',
    damage: 10,
    range: 1.4,
    cooldown: 0.4,
    arcDeg: 70,
    maxTargets: 1,
    durability: null,
    combo: { hits: 3, finisherDamage: 18, knockback: 1.5, resetAfter: 1.0 },
  },
  bat: {
    id: 'bat',
    kind: 'melee',
    displayName: 'Baseball Bat',
    damage: 22,
    range: 1.9,
    cooldown: 0.7,
    arcDeg: 90,
    maxTargets: 3,
    durability: 12,
    combo: null,
  },
  knife: {
    id: 'knife',
    kind: 'melee',
    displayName: 'Knife',
    damage: 16,
    range: 1.5,
    cooldown: 0.35,
    arcDeg: 60,
    maxTargets: 1,
    durability: 20,
    combo: null,
  },
  pistol: {
    id: 'pistol',
    kind: 'hitscan',
    displayName: 'Pistol',
    damage: 18,
    range: 30,
    cooldown: 0.3,
    pellets: 1,
    spreadDeg: 0,
    falloffStart: null,
    minFalloffMultiplier: 1,
    magazine: 12,
    reserve: 36,
    reloadTime: 1.2,
  },
  shotgun: {
    id: 'shotgun',
    kind: 'hitscan',
    displayName: 'Shotgun',
    damage: 9,
    range: 12,
    cooldown: 0.9,
    pellets: 6,
    spreadDeg: 12,
    falloffStart: 6,
    minFalloffMultiplier: 0.4,
    magazine: 6,
    reserve: 12,
    reloadTime: 2.0,
  },
};

export function isWeaponId(value: string): value is WeaponId {
  return (WEAPON_IDS as readonly string[]).includes(value);
}

export function getWeapon(id: WeaponId): WeaponDef {
  return WEAPONS[id];
}
