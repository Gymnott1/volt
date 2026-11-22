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
  x: number;
  z: number;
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
  sprinting: boolean;
}

/** Mover state of a player as synced by the server (for reconciliation). */
export function moverFromView(p: PlayerView): MoverState {
  return {
    x: p.x,
    z: p.z,
    stamina: p.stamina,
    jumpT: p.jumpT,
    jumpCd: p.jumpCd,
    rollT: p.rollT,
    rollDirX: p.rollDirX,
    rollDirZ: p.rollDirZ,
    rollCd: p.rollCd,
    restT: p.restT,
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

export interface ArenaStateView {
  players: SchemaMap<PlayerView>;
  coins: SchemaMap<CoinView>;
  items: SchemaMap<ItemView>;
}
