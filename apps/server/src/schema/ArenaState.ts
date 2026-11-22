/**
 * Colyseus state (server → client sync). Fields use `declare` + defineTypes so the schema's
 * prototype accessors are not shadowed by class-field initializers.
 */
import { MapSchema, Schema, defineTypes } from '@colyseus/schema';

export class PlayerState extends Schema {
  declare id: string;
  declare name: string;
  declare isBot: boolean;
  declare x: number;
  declare z: number;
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
  declare sprinting: boolean;

  constructor() {
    super();
    this.id = '';
    this.name = '';
    this.isBot = false;
    this.x = 0;
    this.z = 0;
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
    this.sprinting = false;
  }
}
defineTypes(PlayerState, {
  id: 'string',
  name: 'string',
  isBot: 'boolean',
  x: 'float32',
  z: 'float32',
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
  sprinting: 'boolean',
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

export class ArenaState extends Schema {
  declare players: MapSchema<PlayerState>;
  declare coins: MapSchema<CoinState>;
  declare items: MapSchema<ItemState>;

  constructor() {
    super();
    this.players = new MapSchema<PlayerState>();
    this.coins = new MapSchema<CoinState>();
    this.items = new MapSchema<ItemState>();
  }
}
defineTypes(ArenaState, {
  players: { map: PlayerState },
  coins: { map: CoinState },
  items: { map: ItemState },
});
