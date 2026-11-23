/** Shapes of the decoded Colyseus state (mirrors apps/server/src/schema/ArenaState.ts). */
import type { MoverState } from '@street-arena/shared';
export interface SchemaMap<V> {
  get(key: string): V | undefined;
  forEach(cb: (value: V, key: string) => void): void;
  readonly size: number;
}

export interface PlayerView {
  id: string;
  name: string;
  isBot: boolean;
  /** Character model + accent colour index (cosmetic). */
  skin: number;
  accent: number;
  /** Packed appearance (skin tone / hair / top / bottom, shared look.ts). */
  paint: number;
  /** Helmet choice (shared look.ts). */
  gear: number;
  x: number;
  z: number;
  /** Feet height + vertical speed (cars, jumps). */
  y: number;
  vy: number;
  aim: number;
  hp: number;
  armor: number;
  points: number;
  kills: number;
  deaths: number;
  weapon: string;
  mag: number;
  reserve: number;
  durability: number;
  alive: boolean;
  protected: boolean;
  reloading: boolean;
  slowed: boolean;
  ack: number;
  respawnIn: number;
  stamina: number;
  jumpT: number;
  jumpCd: number;
  rollT: number;
  rollDirX: number;
  rollDirZ: number;
  rollCd: number;
  restT: number;
  vx: number;
  vz: number;
  sprinting: boolean;
  crouching: boolean;
  /** 0 visible, 1 sneaking (off radar), 2 hidden in a hedge, 3 in a dumpster. */
  stealth: number;
  /** Whole seconds left in the dumpster. */
  hideLeft: number;
  /** Whole seconds until the next shield wall (0 = ready). */
  barrierCd: number;
  /** Hunt target id ('' = none), golden tracker charges, tracked player id + seconds left. */
  huntTargetId: string;
  trackers: number;
  trackTargetId: string;
  trackLeft: number;
  slot: string;
  meleeWeapon: string;
  gunWeapon: string;
  gunMag: number;
  gunReserve: number;
  grenades: number;
}

export interface GrenadeView {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
  t0: number;
  flight: number;
  explodeAt: number;
}

/** Mover state of a player as synced by the server (for reconciliation). */
export function moverFromView(p: PlayerView): MoverState {
  return {
    x: p.x,
    z: p.z,
    y: p.y,
    vy: p.vy,
    stamina: p.stamina,
    jumpT: p.jumpT,
    jumpCd: p.jumpCd,
    rollT: p.rollT,
    rollDirX: p.rollDirX,
    rollDirZ: p.rollDirZ,
    rollCd: p.rollCd,
    restT: p.restT,
    vx: p.vx,
    vz: p.vz,
  };
}

export interface CoinView {
  x: number;
  z: number;
  gold: boolean;
}

export interface ItemView {
  kind: string;
  x: number;
  z: number;
  active: boolean;
  dropped: boolean;
}

/** A shield wall (everyone sees them). */
export interface BarrierView {
  x: number;
  z: number;
  alongX: boolean;
  /** 360° dome around (x, z) instead of a wall. */
  dome: boolean;
  /** 0..1 of full strength. */
  health: number;
  /** Server sim time when it fades. */
  expiresAt: number;
}

/** Public scoreboard row (every player, no position). */
export interface RosterView {
  name: string;
  isBot: boolean;
  points: number;
  kills: number;
  deaths: number;
}

/** A roster row with its player id (for the HUD). */
export interface ScoreRow extends RosterView {
  id: string;
}

export const StealthLevel = { Visible: 0, Sneaking: 1, Hedge: 2, Dumpster: 3 } as const;

export interface ArenaStateView {
  /** Only the players the server lets you see. */
  players: SchemaMap<PlayerView>;
  roster: SchemaMap<RosterView>;
  barriers: SchemaMap<BarrierView>;
  coins: SchemaMap<CoinView>;
  items: SchemaMap<ItemView>;
  grenades: SchemaMap<GrenadeView>;
  time: number;
  /** Shared time of day, 0..1 (0 = midnight, 0.5 = noon). */
  dayTime: number;
  /** District theme of this match (shared MATCH_THEMES). */
  theme: string;
}
