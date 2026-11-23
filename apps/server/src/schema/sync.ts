/** Mirrors simulation entities into the Colyseus schema (only changed fields are sent). */
import { BARRIER_HP, DOME_HP, RESPAWN_DELAY } from '@street-arena/shared';
import type { World } from '../sim/World.js';
import { stealthLevel } from '../systems/hiding.js';
import { isSlowed } from '../systems/movement.js';
import {
  ArenaState,
  BarrierState,
  CoinState,
  GrenadeState,
  ItemState,
  PlayerState,
  RosterState,
} from './ArenaState.js';

/** Rounds to 2 decimals so tiny float noise doesn't produce patches. */
const q = (v: number): number => Math.round(v * 100) / 100;

export function syncState(world: World, state: ArenaState): void {
  const now = world.time;
  state.time = now;
  // ~0.6 s steps of the 20-minute day: smooth enough for lighting, few patches.
  state.dayTime = Math.round(world.dayTime * 2000) / 2000;
  for (const [id, g] of world.grenades) {
    if (state.grenades.has(id)) continue;
    const s = new GrenadeState();
    s.x0 = g.x0;
    s.z0 = g.z0;
    s.x1 = g.x1;
    s.z1 = g.z1;
    s.y0 = g.y0;
    s.y1 = g.y1;
    s.t0 = g.t0;
    s.flight = g.flight;
    s.explodeAt = g.explodeAt;
    state.grenades.set(id, s);
  }
  for (const id of [...state.grenades.keys()]) if (!world.grenades.has(id)) state.grenades.delete(id);

  for (const [id, w] of world.barriers) {
    let s = state.barriers.get(id);
    if (!s) {
      s = new BarrierState();
      s.x = w.x;
      s.z = w.z;
      s.alongX = w.alongX;
      s.dome = w.dome;
      s.expiresAt = w.expiresAt;
      state.barriers.set(id, s);
    }
    s.health = Math.round((w.hp / (w.dome ? DOME_HP : BARRIER_HP)) * 100) / 100;
  }
  for (const id of [...state.barriers.keys()]) if (!world.barriers.has(id)) state.barriers.delete(id);

  for (const [id, p] of world.players) {
    let s = state.players.get(id);
    if (!s) {
      s = new PlayerState();
      s.id = p.id;
      s.name = p.name;
      s.isBot = p.isBot;
      s.skin = p.skin;
      s.accent = p.accent;
      s.paint = p.paint;
      s.gear = p.gear;
      state.players.set(id, s);
    }
    // Exact positions (no rounding): the client replays its pending inputs from these.
    s.x = p.pos.x;
    s.z = p.pos.z;
    s.y = p.mv.y;
    s.vy = p.mv.vy;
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
    s.stamina = p.mv.stamina;
    s.jumpT = p.mv.jumpT;
    s.jumpCd = p.mv.jumpCd;
    s.rollT = p.mv.rollT;
    s.rollDirX = p.mv.rollDirX;
    s.rollDirZ = p.mv.rollDirZ;
    s.rollCd = p.mv.rollCd;
    // restT keeps growing while resting; it only matters until regen starts, so cap it.
    s.restT = Math.min(p.mv.restT, 5);
    s.vx = p.mv.vx;
    s.vz = p.mv.vz;
    s.sprinting = p.sprinting;
    s.crouching = p.crouching;
    s.stealth = stealthLevel(p, now);
    s.hideLeft = p.dumpsterId ? Math.max(0, Math.ceil(p.dumpsterUntil - now)) : 0;
    s.barrierCd = Math.max(0, Math.ceil(p.nextBarrierAt - now));
    s.huntTargetId = p.huntTargetId ?? '';
    s.trackers = p.trackers;
    s.trackTargetId = p.trackTargetId ?? '';
    s.trackLeft = p.trackTargetId ? Math.max(0, Math.ceil(p.trackUntil - now)) : 0;
    s.slot = p.slot;
    s.meleeWeapon = p.melee?.id ?? '';
    s.gunWeapon = p.gun?.id ?? '';
    s.gunMag = p.gun?.mag ?? 0;
    s.gunReserve = p.gun?.reserve ?? 0;
    s.grenades = p.grenades;
  }
  for (const id of [...state.players.keys()]) if (!world.players.has(id)) state.players.delete(id);

  for (const [id, p] of world.players) {
    let r = state.roster.get(id);
    if (!r) {
      r = new RosterState();
      r.name = p.name;
      r.isBot = p.isBot;
      state.roster.set(id, r);
    }
    r.points = p.points;
    r.kills = p.kills;
    r.deaths = p.deaths;
  }
  for (const id of [...state.roster.keys()]) if (!world.players.has(id)) state.roster.delete(id);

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
