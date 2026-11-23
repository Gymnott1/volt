/** Weapon definitions — the single source of balance (spec §2.3, v1.1 additions). */

export const WEAPON_IDS = [
  'fists',
  'bat',
  'knife',
  'axe',
  'pistol',
  'smg',
  'rifle',
  'shotgun',
  'sniper',
  'grenade',
] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];
/** Anything that can lie on a pad / the floor. */
export type PickupWeaponId = Exclude<WeaponId, 'fists'>;
/** Weapons that go into a hand slot (grenades are a separate counter). */
export type HeldWeaponId = Exclude<WeaponId, 'grenade'>;
export const PICKUP_WEAPON_IDS: readonly PickupWeaponId[] = [
  'bat',
  'knife',
  'axe',
  'pistol',
  'smg',
  'rifle',
  'shotgun',
  'sniper',
  'grenade',
];

interface WeaponBase {
  id: WeaponId;
  displayName: string;
  /** Seconds between attacks. */
  cooldown: number;
  damage: number;
  /** Max reach in meters (melee: center-to-target-edge, hitscan: ray length, throwable: max throw). */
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
  /** Per-shot deviation (full cone, degrees), applied with a fixed recoil pattern. */
  inaccuracyDeg: number;
  /** Damage is full up to this distance, then falls off linearly to `minFalloffMultiplier` at `range`. */
  falloffStart: number | null;
  minFalloffMultiplier: number;
  /** Damage multiplier when the bullet's line passes through the target's core (HEADSHOT_RADIUS). */
  headshot: number;
  magazine: number;
  reserve: number;
  reloadTime: number;
}

export interface ThrowableWeapon extends WeaponBase {
  kind: 'throwable';
  /** Damage at the center falls off linearly to `edgeDamage` at `radius`. */
  edgeDamage: number;
  radius: number;
  /** Seconds from the throw to the explosion. */
  fuse: number;
  minRange: number;
  maxCarry: number;
  perPickup: number;
  knockback: number;
  /** Fraction of damage the thrower takes from their own grenade. */
  selfDamage: number;
}

export type WeaponDef = MeleeWeapon | HitscanWeapon | ThrowableWeapon;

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
  axe: {
    id: 'axe',
    kind: 'melee',
    displayName: 'Fire Axe',
    damage: 34,
    range: 1.9,
    cooldown: 0.95,
    arcDeg: 100,
    maxTargets: 2,
    durability: 10,
    combo: null,
  },
  pistol: {
    id: 'pistol',
    kind: 'hitscan',
    displayName: 'Pistol',
    damage: 18,
    range: 38,
    cooldown: 0.3,
    pellets: 1,
    spreadDeg: 0,
    inaccuracyDeg: 0,
    falloffStart: null,
    headshot: 1.5,
    minFalloffMultiplier: 1,
    magazine: 12,
    reserve: 36,
    reloadTime: 1.2,
  },
  smg: {
    id: 'smg',
    kind: 'hitscan',
    displayName: 'SMG',
    damage: 9,
    range: 28,
    cooldown: 0.085,
    pellets: 1,
    spreadDeg: 0,
    inaccuracyDeg: 6,
    falloffStart: 12,
    headshot: 1.3,
    minFalloffMultiplier: 0.6,
    magazine: 30,
    reserve: 90,
    reloadTime: 1.7,
  },
  rifle: {
    id: 'rifle',
    kind: 'hitscan',
    displayName: 'Assault Rifle',
    damage: 15,
    range: 60,
    cooldown: 0.13,
    pellets: 1,
    spreadDeg: 0,
    inaccuracyDeg: 2.5,
    falloffStart: null,
    headshot: 1.6,
    minFalloffMultiplier: 1,
    magazine: 25,
    reserve: 75,
    reloadTime: 2.1,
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
    inaccuracyDeg: 0,
    falloffStart: 6,
    headshot: 1, // pellets: no precision bonus
    minFalloffMultiplier: 0.4,
    magazine: 6,
    reserve: 12,
    reloadTime: 2.0,
  },
  sniper: {
    id: 'sniper',
    kind: 'hitscan',
    displayName: 'Sniper Rifle',
    damage: 85,
    range: 110,
    cooldown: 1.35,
    pellets: 1,
    spreadDeg: 0,
    inaccuracyDeg: 0,
    falloffStart: null,
    headshot: 2.0,
    minFalloffMultiplier: 1,
    magazine: 5,
    reserve: 10,
    reloadTime: 2.6,
  },
  grenade: {
    id: 'grenade',
    kind: 'throwable',
    displayName: 'Grenade',
    damage: 80,
    edgeDamage: 15,
    radius: 4.5,
    range: 15,
    minRange: 3,
    cooldown: 0.8,
    fuse: 1.6,
    maxCarry: 3,
    perPickup: 2,
    knockback: 2.2,
    selfDamage: 0.5,
  },
};

export type WeaponSlot = 'fists' | 'melee' | 'gun';

export function isWeaponId(value: string): value is WeaponId {
  return (WEAPON_IDS as readonly string[]).includes(value);
}

export function getWeapon(id: WeaponId): WeaponDef {
  return WEAPONS[id];
}

/** Which hand slot a weapon goes into (null for grenades). */
export function slotOf(id: WeaponId): WeaponSlot | null {
  if (id === 'fists') return 'fists';
  const def = WEAPONS[id];
  if (def.kind === 'melee') return 'melee';
  if (def.kind === 'hitscan') return 'gun';
  return null;
}

/** Fixed recoil pattern (deterministic → fair and testable), values in [-1, 1]. */
export const RECOIL_PATTERN: readonly number[] = [0, 0.55, -0.45, 0.9, -0.8, 0.3, -0.15, -1, 0.7, -0.6];
