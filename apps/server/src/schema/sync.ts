/** Mirrors simulation entities into the Colyseus schema (only changed fields are sent). */
import { RESPAWN_DELAY } from '@street-arena/shared';
import type { World } from '../sim/World.js';
import { isSlowed } from '../systems/movement.js';
import { ArenaState, CoinState, ItemState, PlayerState } from './ArenaState.js';

/** Rounds to 2 decimals so tiny float noise doesn't produce patches. */
const q = (v: number): number => Math.round(v * 100) / 100;

export function syncState(world: World, state: ArenaState): void {
  const now = world.time;

  for (const [id, p] of world.players) {
    let s = state.players.get(id);
    if (!s) {
      s = new PlayerState();
      s.id = p.id;
      s.name = p.name;
      s.isBot = p.isBot;
      state.players.set(id, s);
    }
    s.x = q(p.pos.x);
    s.z = q(p.pos.z);
    s.aim = q(p.aim);
    s.hp = Math.max(0, Math.ceil(p.hp));
    s.armor = Math.max(0, Math.ceil(p.armor));
    s.points = p.points;
    s.kills = p.kills;
    s.deaths = p.deaths;
    s.weapon = p.weapon.id;
    s.mag = p.weapon.mag;
    s.reserve = p.weapon.reserve;
    s.durability = p.weapon.durability;
    s.alive = p.alive;
    s.protected = p.alive && now < p.protectedUntil;
    s.reloading = p.reloadEndsAt > 0;
    s.slowed = isSlowed(p, now);
    s.ack = p.ack;
    s.respawnIn = p.alive ? 0 : Math.max(0, Math.min(RESPAWN_DELAY, q(p.respawnAt - now)));
  }
  for (const id of [...state.players.keys()]) if (!world.players.has(id)) state.players.delete(id);

  for (const [id, c] of world.coins) {
    if (!state.coins.has(id)) {
      const s = new CoinState();
      s.x = q(c.x);
      s.z = q(c.z);
      s.gold = c.gold;
      state.coins.set(id, s);
    }
  }
  for (const id of [...state.coins.keys()]) if (!world.coins.has(id)) state.coins.delete(id);

  for (const [id, it] of world.items) {
    let s = state.items.get(id);
    if (!s) {
      s = new ItemState();
      s.kind = it.kind;
      s.dropped = it.padId === null;
      state.items.set(id, s);
    }
    s.x = q(it.x);
    s.z = q(it.z);
    s.active = it.active;
  }
  for (const id of [...state.items.keys()]) if (!world.items.has(id)) state.items.delete(id);
}
