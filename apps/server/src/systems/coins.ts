/** Coins & points: map coin spawning, pickup, death drops (spec §2.2). */
import {
  COIN_PICKUP_RADIUS,
  COIN_RESPAWN_INTERVAL,
  COIN_TARGET,
  DEATH_DROP_FRACTION,
  DROP_SCATTER_RADIUS,
  DROPPED_COIN_TTL,
  GOLD_COIN_SPAWN_CHANCE,
  GOLD_COIN_VALUE,
  MAX_DROP_COINS,
  PLAYER_RADIUS,
  SILVER_COIN_VALUE,
  isPositionFree,
  randomFreePoint,
  resolveWorldCollision,
  type Vec2,
} from '@street-arena/shared';
import type { SimCoin, SimPlayer } from '../sim/types.js';

const COIN_RADIUS = 0.3;
/** Max map coins spawned per respawn interval (refills gradually rather than all at once). */
const COINS_PER_INTERVAL = 6;

export interface CoinDrop {
  /** Points removed from the dying player. */
  lost: number;
  gold: number;
  silver: number;
}

/**
 * Computes the death drop: lose floor(points * 50%), paid out as gold (5) first, then silver (1).
 * To keep room state bounded, at most MAX_DROP_COINS gold coins are spawned; any value beyond that
 * (only reachable above ~1500 points) is removed from play rather than dropped.
 */
export function computeDeathDrop(points: number): CoinDrop {
  const safe = Math.max(0, Math.floor(points));
  const lost = Math.floor(safe * DEATH_DROP_FRACTION);
  const gold = Math.min(MAX_DROP_COINS, Math.floor(lost / GOLD_COIN_VALUE));
  const silver = lost - Math.floor(lost / GOLD_COIN_VALUE) * GOLD_COIN_VALUE;
  return { lost, gold, silver };
}

export function coinValue(c: SimCoin): number {
  return c.gold ? GOLD_COIN_VALUE : SILVER_COIN_VALUE;
}

export interface CoinWorld {
  time: number;
  coins: Map<string, SimCoin>;
  rand: () => number;
  nextId(prefix: string): string;
}

export class CoinSystem {
  private nextSpawnAt = 0;

  /** Fills the map up to the target immediately (room start). */
  fill(world: CoinWorld): void {
    while (this.mapCoinCount(world) < COIN_TARGET) {
      if (!this.spawnMapCoin(world)) break;
    }
    this.nextSpawnAt = world.time + COIN_RESPAWN_INTERVAL;
  }

  private mapCoinCount(world: CoinWorld): number {
    let n = 0;
    for (const c of world.coins.values()) if (c.expiresAt === Number.POSITIVE_INFINITY) n += 1;
    return n;
  }

  private spawnMapCoin(world: CoinWorld): boolean {
    const p = randomFreePoint(COIN_RADIUS + 0.2, world.rand);
    if (!p) return false;
    const id = world.nextId('c');
    world.coins.set(id, {
      id,
      x: p.x,
      z: p.z,
      gold: world.rand() < GOLD_COIN_SPAWN_CHANCE,
      expiresAt: Number.POSITIVE_INFINITY,
    });
    return true;
  }

  /** Expires dropped coins and tops up map coins every COIN_RESPAWN_INTERVAL. */
  update(world: CoinWorld): void {
    for (const [id, c] of world.coins) if (world.time >= c.expiresAt) world.coins.delete(id);
    if (world.time >= this.nextSpawnAt) {
      this.nextSpawnAt = world.time + COIN_RESPAWN_INTERVAL;
      let deficit = Math.min(COINS_PER_INTERVAL, COIN_TARGET - this.mapCoinCount(world));
      while (deficit > 0 && this.spawnMapCoin(world)) deficit -= 1;
    }
  }

  /** Collects every coin within reach of a living player. Returns the collected coins. */
  collect(world: CoinWorld, p: SimPlayer): SimCoin[] {
    if (!p.alive || p.mv.y > 1) return []; // coins lie on the street, not on car roofs
    const r = COIN_PICKUP_RADIUS;
    const r2 = r * r;
    const px = p.pos.x;
    const pz = p.pos.z;
    let got: SimCoin[] | null = null;
    for (const c of world.coins.values()) {
      const dx = c.x - px;
      if (dx > r || dx < -r) continue;
      const dz = c.z - pz;
      if (dz > r || dz < -r || dx * dx + dz * dz > r2) continue;
      (got ??= []).push(c);
    }
    if (!got) return [];
    for (const c of got) {
      world.coins.delete(c.id);
      addPoints(p, coinValue(c), true);
    }
    return got;
  }

  /** Scatters dropped coins around a death spot (only at valid positions). */
  drop(world: CoinWorld, at: Vec2, drop: CoinDrop): void {
    const total = drop.gold + drop.silver;
    for (let i = 0; i < total; i += 1) {
      const gold = i < drop.gold;
      const angle = world.rand() * Math.PI * 2;
      const dist = Math.sqrt(world.rand()) * DROP_SCATTER_RADIUS;
      let pos: Vec2 = { x: at.x + Math.cos(angle) * dist, z: at.z + Math.sin(angle) * dist };
      if (!isPositionFree(pos, COIN_RADIUS))
        pos = resolveWorldCollision(pos, Math.max(COIN_RADIUS, PLAYER_RADIUS));
      const id = world.nextId('d');
      world.coins.set(id, { id, x: pos.x, z: pos.z, gold, expiresAt: world.time + DROPPED_COIN_TTL });
    }
  }
}

/** Adds points and keeps the session peak up to date. */
export function addPoints(p: SimPlayer, amount: number, fromCoins = false): void {
  p.points += amount;
  if (fromCoins) p.coinsCollected += amount;
  if (p.points > p.peakPoints) p.peakPoints = p.points;
}
