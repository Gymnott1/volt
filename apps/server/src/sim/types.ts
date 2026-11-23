/** Server-side simulation entities (plain objects; mirrored into Colyseus schema each tick). */
import type {
  Aabb,
  InputMessage,
  MoverState,
  PickupKind,
  PickupWeaponId,
  Vec2,
  HeldWeaponId,
  WeaponId,
  WeaponSlot,
} from '@street-arena/shared';

/** Mover fields other than the position (which lives in SimPlayer.pos). */
export type MoverFields = Omit<MoverState, 'x' | 'z'>;

export interface HeldWeapon {
  id: HeldWeaponId;
  /** Rounds in the magazine (hitscan only). */
  mag: number;
  /** Reserve rounds (hitscan only). */
  reserve: number;
  /** Swings left (breakable melee only); -1 = infinite. */
  durability: number;
}

export interface InputState {
  moveX: number;
  moveZ: number;
  aim: number;
  attack: boolean;
  interact: boolean;
  reload: boolean;
}

export interface PositionSample {
  t: number;
  x: number;
  z: number;
}

export interface SimPlayer {
  id: string;
  /** DB Player id from the JWT; null for bots. */
  accountId: string | null;
  name: string;
  isBot: boolean;
  /** Character model index + accent colour index (cosmetic). */
  skin: number;
  accent: number;
  /** Packed appearance: skin tone / hair / top / bottom (shared look.ts). */
  paint: number;
  /** Helmet choice (shared look.ts): 0 = model default, 1 = none, 2.. = HELMETS. */
  gear: number;
  pos: Vec2;
  /** Jump / roll / stamina state (see shared mover.ts). */
  mv: MoverFields;
  /** Whether the last processed input was sprinting (animation only). */
  sprinting: boolean;
  /** Crouched during the last processed input (slower, harder to spot). */
  crouching: boolean;
  /** Hedge the player stands in (recomputed every tick), or null. */
  hedgeId: string | null;
  /** Dumpster the player is hiding in, or null. */
  dumpsterId: string | null;
  /** Sim time when the player is pushed out of the dumpster. */
  dumpsterUntil: number;
  /** Sim time when the player may climb into a dumpster again. */
  dumpsterReadyAt: number;
  /** Visible to everyone until this sim time (attacking, throwing, getting hit). */
  revealUntil: number;
  /** Short code others can enter to hunt this player, '' while closed (see systems/hunting.ts). */
  code: string;
  /** Sim time when the open code closes by itself. */
  codeUntil: number;
  /** Hunters allowed at once through the code. */
  codeMaxHunters: number;
  /** Hunter count last reported to the player (a change sends a fresh 'you' event). */
  codeHunters: number;
  /** Who this player is hunting (by code), or null. */
  huntTargetId: string | null;
  nextHuntPingAt: number;
  /** Last pinged position of the hunt target (kept while they hide in a dumpster). */
  lastPing: Vec2 | null;
  /** Golden tracker charges carried. */
  trackers: number;
  /** Player being tracked with a golden tracker, until `trackUntil`. */
  trackTargetId: string | null;
  trackUntil: number;
  /** Sim time when the next shield wall may be deployed. */
  nextBarrierAt: number;
  /** Last player who damaged this one, and when (bots shoot back even beyond their sight range). */
  lastAttackerId: string | null;
  lastHitAt: number;
  /** Sim time when the next weapon grab (E on an armed enemy) may be tried. */
  nextGrabAt: number;
  prevBarrier: boolean;
  aim: number;
  hp: number;
  armor: number;
  points: number;
  kills: number;
  deaths: number;
  /** Highest points reached this session. */
  peakPoints: number;
  /** Total coin value collected this session. */
  coinsCollected: number;
  alive: boolean;
  respawnAt: number;
  protectedUntil: number;
  /** The ACTIVE weapon (fists, or the object in the melee / gun slot). */
  weapon: HeldWeapon;
  /** Inventory: one melee weapon + one gun, plus fists. */
  melee: HeldWeapon | null;
  gun: HeldWeapon | null;
  slot: WeaponSlot;
  grenades: number;
  /** Shots fired (drives the deterministic recoil pattern). */
  shots: number;
  /** Can't attack until this sim time (weapon switch). */
  switchUntil: number;
  nextThrowAt: number;
  prevThrow: boolean;
  prevDrop: boolean;
  /** Sim time when the next attack is allowed. */
  nextAttackAt: number;
  /** Sim time until which the player moves at the slowed speed. */
  slowUntil: number;
  /** Sim time when the current reload completes; 0 = not reloading. */
  reloadEndsAt: number;
  comboCount: number;
  lastMeleeAt: number;
  /** Knockback still to apply (meters along x/z), consumed over a few ticks. */
  knockback: Vec2;
  /** Pending client inputs (validated), oldest first. */
  inputQueue: InputMessage[];
  /** Move credits: one per tick, capped — a client can never process more inputs than ticks elapsed. */
  moveCredits: number;
  /** The most recently applied input (held buttons persist between ticks). */
  input: InputState;
  prevInteract: boolean;
  prevReload: boolean;
  /** Last processed input seq (sent back for reconciliation). */
  ack: number;
  /** Recent positions for lag compensation. */
  history: PositionSample[];
  /** Measured round-trip time in ms (for lag compensation). */
  rttMs: number;
  lastKillTimes: number[];
  lastDamagedBy: { id: string; weapon: WeaponId; at: number } | null;
}

export interface SimCoin {
  id: string;
  x: number;
  z: number;
  gold: boolean;
  /** Sim time at which a dropped coin disappears; Infinity for map coins. */
  expiresAt: number;
}

export interface SimItem {
  id: string;
  kind: PickupKind;
  x: number;
  z: number;
  active: boolean;
  /** Pad id when the item lives on a pickup pad; null for dropped weapons. */
  padId: string | null;
  respawnAt: number;
  expiresAt: number;
  /** Ammo/durability carried by dropped weapons. */
  weaponState: HeldWeapon | null;
}

export function isPickupWeapon(kind: PickupKind): kind is PickupWeaponId {
  return kind !== 'armor' && kind !== 'medkit' && kind !== 'tracker';
}

/** Weapons that go into a hand slot (not grenades). */
export function isHeldWeapon(kind: PickupKind): kind is Exclude<PickupWeaponId, 'grenade'> {
  return isPickupWeapon(kind) && kind !== 'grenade';
}

/** A deployed shield wall (see systems/barriers.ts). */
export interface SimBarrier {
  id: string;
  ownerId: string;
  x: number;
  z: number;
  alongX: boolean;
  /** 360° dome (circle of DOME_RADIUS around x, z) instead of a wall. */
  dome: boolean;
  /** Footprint (the dome's bounding square for domes). */
  box: Aabb;
  hp: number;
  expiresAt: number;
}

export interface SimGrenade {
  id: string;
  ownerId: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Thrower's feet height and the landing height (roofs). */
  y0: number;
  y1: number;
  t0: number;
  flight: number;
  explodeAt: number;
}
