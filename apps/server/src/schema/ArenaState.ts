/**
 * Colyseus state (server → client sync). Fields use `declare` + defineTypes so the schema's
 * prototype accessors are not shadowed by class-field initializers.
 */
import { MapSchema, Schema, defineTypes, view } from '@colyseus/schema';

export class PlayerState extends Schema {
  declare id: string;
  declare name: string;
  declare isBot: boolean;
  /** Character model + accent colour (cosmetic). */
  declare skin: number;
  declare accent: number;
  /** Packed appearance (skin tone / hair / top / bottom, shared look.ts). */
  declare paint: number;
  /** Helmet choice (shared look.ts). */
  declare gear: number;
  declare x: number;
  declare z: number;
  /** Feet height + vertical speed (standing on cars, jumping, falling). */
  declare y: number;
  declare vy: number;
  declare aim: number;
  declare hp: number;
  declare armor: number;
  declare points: number;
  declare kills: number;
  declare deaths: number;
  declare weapon: string;
  declare mag: number;
  declare reserve: number;
  declare durability: number;
  declare alive: boolean;
  declare protected: boolean;
  declare reloading: boolean;
  declare slowed: boolean;
  /** Last processed input seq (for client reconciliation). */
  declare ack: number;
  /** Seconds until respawn (only meaningful while dead). */
  declare respawnIn: number;
  // Mover state (for client reconciliation of jump / roll / sprint).
  declare stamina: number;
  declare jumpT: number;
  declare jumpCd: number;
  declare rollT: number;
  declare rollDirX: number;
  declare rollDirZ: number;
  declare rollCd: number;
  declare restT: number;
  declare vx: number;
  declare vz: number;
  declare sprinting: boolean;
  // Stealth (v1.2)
  declare crouching: boolean;
  /** 0 visible, 1 sneaking, 2 hidden in a hedge, 3 in a dumpster (see systems/hiding.ts). */
  declare stealth: number;
  /** Whole seconds left in the dumpster. */
  declare hideLeft: number;
  /** Whole seconds until the next shield wall (0 = ready). */
  declare barrierCd: number;
  /** Who this player hunts ('' = nobody). */
  declare huntTargetId: string;
  /** Golden tracker charges. */
  declare trackers: number;
  /** Player being tracked ('' = nobody) and whole seconds left. */
  declare trackTargetId: string;
  declare trackLeft: number;
  // Inventory (v1.1)
  declare slot: string;
  declare meleeWeapon: string;
  declare gunWeapon: string;
  declare gunMag: number;
  declare gunReserve: number;
  declare grenades: number;

  constructor() {
    super();
    this.id = '';
    this.name = '';
    this.isBot = false;
    this.skin = 0;
    this.accent = 0;
    this.paint = 0;
    this.gear = 0;
    this.x = 0;
    this.z = 0;
    this.y = 0;
    this.vy = 0;
    this.aim = 0;
    this.hp = 100;
    this.armor = 0;
    this.points = 0;
    this.kills = 0;
    this.deaths = 0;
    this.weapon = 'fists';
    this.mag = 0;
    this.reserve = 0;
    this.durability = -1;
    this.alive = true;
    this.protected = false;
    this.reloading = false;
    this.slowed = false;
    this.ack = 0;
    this.respawnIn = 0;
    this.stamina = 100;
    this.jumpT = -1;
    this.jumpCd = 0;
    this.rollT = -1;
    this.rollDirX = 0;
    this.rollDirZ = 1;
    this.rollCd = 0;
    this.restT = 99;
    this.vx = 0;
    this.vz = 0;
    this.sprinting = false;
    this.crouching = false;
    this.stealth = 0;
    this.hideLeft = 0;
    this.barrierCd = 0;
    this.huntTargetId = '';
    this.trackers = 0;
    this.trackTargetId = '';
    this.trackLeft = 0;
    this.slot = 'fists';
    this.meleeWeapon = '';
    this.gunWeapon = '';
    this.gunMag = 0;
    this.gunReserve = 0;
    this.grenades = 0;
  }
}
defineTypes(PlayerState, {
  id: 'string',
  name: 'string',
  isBot: 'boolean',
  skin: 'uint8',
  accent: 'uint8',
  paint: 'uint16',
  gear: 'uint8',
  x: 'float32',
  z: 'float32',
  y: 'float32',
  vy: 'float32',
  aim: 'float32',
  hp: 'uint8',
  armor: 'uint8',
  points: 'uint32',
  kills: 'uint16',
  deaths: 'uint16',
  weapon: 'string',
  mag: 'uint8',
  reserve: 'uint8',
  durability: 'int8',
  alive: 'boolean',
  protected: 'boolean',
  reloading: 'boolean',
  slowed: 'boolean',
  ack: 'uint32',
  respawnIn: 'float32',
  stamina: 'float32',
  jumpT: 'float32',
  jumpCd: 'float32',
  rollT: 'float32',
  rollDirX: 'float32',
  rollDirZ: 'float32',
  rollCd: 'float32',
  restT: 'float32',
  vx: 'float32',
  vz: 'float32',
  sprinting: 'boolean',
  crouching: 'boolean',
  stealth: 'uint8',
  hideLeft: 'uint8',
  barrierCd: 'uint8',
  huntTargetId: 'string',
  trackers: 'uint8',
  trackTargetId: 'string',
  trackLeft: 'uint8',
  slot: 'string',
  meleeWeapon: 'string',
  gunWeapon: 'string',
  gunMag: 'uint8',
  gunReserve: 'uint8',
  grenades: 'uint8',
});

/**
 * Public scoreboard row for every player (no position) — `players` is filtered per client,
 * so the top-5 / scoreboard read this instead.
 */
export class RosterState extends Schema {
  declare name: string;
  declare isBot: boolean;
  declare points: number;
  declare kills: number;
  declare deaths: number;

  constructor() {
    super();
    this.name = '';
    this.isBot = false;
    this.points = 0;
    this.kills = 0;
    this.deaths = 0;
  }
}
defineTypes(RosterState, {
  name: 'string',
  isBot: 'boolean',
  points: 'uint32',
  kills: 'uint16',
  deaths: 'uint16',
});

/** A shield wall (public: everyone sees walls). */
export class BarrierState extends Schema {
  declare x: number;
  declare z: number;
  declare alongX: boolean;
  /** 360° dome around (x, z) instead of a wall. */
  declare dome: boolean;
  /** 0..1 of full strength. */
  declare health: number;
  /** Sim time when it fades. */
  declare expiresAt: number;

  constructor() {
    super();
    this.x = 0;
    this.z = 0;
    this.alongX = true;
    this.dome = false;
    this.health = 1;
    this.expiresAt = 0;
  }
}
defineTypes(BarrierState, {
  x: 'float32',
  z: 'float32',
  alongX: 'boolean',
  dome: 'boolean',
  health: 'float32',
  expiresAt: 'float64',
});

export class CoinState extends Schema {
  declare x: number;
  declare z: number;
  declare gold: boolean;

  constructor() {
    super();
    this.x = 0;
    this.z = 0;
    this.gold = false;
  }
}
defineTypes(CoinState, { x: 'float32', z: 'float32', gold: 'boolean' });

export class ItemState extends Schema {
  declare kind: string;
  declare x: number;
  declare z: number;
  declare active: boolean;
  /** True for weapons dropped by players (not sitting on a pad). */
  declare dropped: boolean;

  constructor() {
    super();
    this.kind = '';
    this.x = 0;
    this.z = 0;
    this.active = true;
    this.dropped = false;
  }
}
defineTypes(ItemState, { kind: 'string', x: 'float32', z: 'float32', active: 'boolean', dropped: 'boolean' });

export class GrenadeState extends Schema {
  declare x0: number;
  declare z0: number;
  declare x1: number;
  declare z1: number;
  declare y0: number;
  declare y1: number;
  declare t0: number;
  declare flight: number;
  declare explodeAt: number;

  constructor() {
    super();
    this.x0 = 0;
    this.z0 = 0;
    this.x1 = 0;
    this.z1 = 0;
    this.y0 = 0;
    this.y1 = 0;
    this.t0 = 0;
    this.flight = 0;
    this.explodeAt = 0;
  }
}
defineTypes(GrenadeState, {
  x0: 'float32',
  z0: 'float32',
  x1: 'float32',
  z1: 'float32',
  y0: 'float32',
  y1: 'float32',
  t0: 'float64',
  flight: 'float32',
  explodeAt: 'float64',
});

export class ArenaState extends Schema {
  /** Filtered per client (StateView): you only receive the players you can see. */
  declare players: MapSchema<PlayerState>;
  declare roster: MapSchema<RosterState>;
  declare coins: MapSchema<CoinState>;
  declare items: MapSchema<ItemState>;
  declare grenades: MapSchema<GrenadeState>;
  declare barriers: MapSchema<BarrierState>;
  /** Simulation time (seconds) — lets clients place grenades along their arc. */
  declare time: number;
  /** Shared time of day, 0..1 (day / night lighting). */
  declare dayTime: number;
  /** The match's district theme (shared MATCH_THEMES) — the same for everyone in the room. */
  declare theme: string;

  constructor() {
    super();
    this.players = new MapSchema<PlayerState>();
    this.roster = new MapSchema<RosterState>();
    this.coins = new MapSchema<CoinState>();
    this.items = new MapSchema<ItemState>();
    this.grenades = new MapSchema<GrenadeState>();
    this.barriers = new MapSchema<BarrierState>();
    this.time = 0;
    this.dayTime = 0.5;
    this.theme = 'gold';
  }
}
defineTypes(ArenaState, {
  players: { map: PlayerState },
  roster: { map: RosterState },
  coins: { map: CoinState },
  items: { map: ItemState },
  grenades: { map: GrenadeState },
  barriers: { map: BarrierState },
  time: 'float64',
  dayTime: 'float32',
  theme: 'string',
});
// Per-client filtering of `players` (StateView). Note: `defineTypes` ignores a `view: true` key,
// so the tag must be applied with the decorator function. Covered by schema/view.test.ts.
view()(ArenaState.prototype, 'players');
