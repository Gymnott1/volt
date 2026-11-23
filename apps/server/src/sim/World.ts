/**
 * Authoritative game simulation. Independent of Colyseus so it can be unit-tested directly.
 * The room feeds it validated inputs, calls step() at 20 Hz, mirrors entities into the schema
 * and broadcasts the queued events.
 */
import {
  MAX_HP,
  PLAYER_RADIUS,
  SPAWN_POINTS,
  SPAWN_PROTECTION,
  TICK_DT,
  distSq,
  isPositionFree,
  nightRangeScale,
  ACCENT_COLORS,
  GEAR_MAX,
  isValidGear,
  isValidPaint,
  randomPaint,
  SKIN_COUNT,
  timeOfDay,
  prepareCollision,
  prepareNavGrid,
  type InputMessage,
  type Vec2,
} from '@street-arena/shared';
import { CoinSystem, type CoinDrop } from '../systems/coins.js';
import {
  recordHistory,
  respawnIfReady,
  startReload,
  throwGrenade,
  tryAttack,
  updateGrenades,
  updateReload,
} from '../systems/combat.js';
import {
  applyKnockback,
  applyMovementInput,
  enqueueInput,
  freshMoverFields,
  takeInputsForTick,
} from '../systems/movement.js';
import {
  autoPickup,
  createPadItems,
  dropActive,
  interactPickup,
  requestSlot,
  updateItems,
} from '../systems/pickups.js';
import { deployBarrier, updateBarriers } from '../systems/barriers.js';
import { tryGrab } from '../systems/grab.js';
import { setHunt, setMyCode, updateHunting, useTracker } from '../systems/hunting.js';
import { insideInput, updateHiding, useDumpster, wantsOut, exitDumpster } from '../systems/hiding.js';
import { computeVisibility, type VisibilityMap } from '../systems/visibility.js';
import type { GameEvent } from './events.js';
import type { SimBarrier, SimCoin, SimGrenade, SimItem, SimPlayer } from './types.js';

export interface WorldOptions {
  rand?: () => number;
  /** Wall clock in ms (the shared day / night cycle); injectable for tests. */
  clock?: () => number;
}

export interface NewPlayer {
  id: string;
  accountId: string | null;
  name: string;
  isBot: boolean;
  /** Chosen look; -1 / missing = random. */
  skin?: number;
  accent?: number;
  /** Packed appearance (shared look.ts); missing = random for bots, model colours for players. */
  paint?: number;
  gear?: number;
}

export class World {
  /** Simulation time in seconds. */
  time = 0;
  readonly players = new Map<string, SimPlayer>();
  readonly coins = new Map<string, SimCoin>();
  readonly items = new Map<string, SimItem>();
  readonly grenades = new Map<string, SimGrenade>();
  readonly barriers = new Map<string, SimBarrier>();
  /** Who can see whom after the last step (drives per-client state filtering and bots). */
  visibility: VisibilityMap = new Map();
  /** Events produced during the last step(); drained by the room. */
  events: GameEvent[] = [];
  readonly rand: () => number;
  private readonly clock: () => number;
  /** Shared time of day (0..1), see shared/dayNight.ts. */
  dayTime = 0.5;
  readonly coinSystem = new CoinSystem();
  private idSeq = 0;

  constructor(opts: WorldOptions = {}) {
    this.rand = opts.rand ?? Math.random;
    this.clock = opts.clock ?? Date.now;
    this.dayTime = timeOfDay(this.clock());
  }

  /** Spawns pads and initial coins. Call once when the room starts. */
  init(): void {
    prepareNavGrid();
    prepareCollision();
    createPadItems(this);
    this.coinSystem.fill(this);
  }

  nextId(prefix: string): string {
    this.idSeq += 1;
    return `${prefix}${this.idSeq.toString(36)}`;
  }

  addPlayer(info: NewPlayer): SimPlayer {
    const spawn = this.pickSpawn();
    const p: SimPlayer = {
      id: info.id,
      accountId: info.accountId,
      name: info.name,
      isBot: info.isBot,
      skin:
        info.skin !== undefined && info.skin >= 0
          ? info.skin % SKIN_COUNT
          : Math.floor(this.rand() * SKIN_COUNT),
      accent:
        info.accent !== undefined && info.accent >= 0
          ? info.accent % ACCENT_COLORS.length
          : Math.floor(this.rand() * ACCENT_COLORS.length),
      paint:
        info.paint !== undefined && isValidPaint(info.paint)
          ? info.paint
          : info.isBot
            ? randomPaint(this.rand)
            : 0,
      gear:
        info.gear !== undefined && isValidGear(info.gear)
          ? info.gear
          : info.isBot
            ? Math.floor(this.rand() * (GEAR_MAX + 1))
            : 0,
      pos: { x: spawn.x, z: spawn.z },
      mv: freshMoverFields(),
      sprinting: false,
      crouching: false,
      hedgeId: null,
      dumpsterId: null,
      dumpsterUntil: 0,
      dumpsterReadyAt: 0,
      revealUntil: 0,
      nextBarrierAt: 0,
      nextGrabAt: 0,
      lastAttackerId: null,
      lastHitAt: -Infinity,
      prevBarrier: false,
      code: '', // closed until the player opens it
      codeUntil: 0,
      codeMaxHunters: 0,
      codeHunters: 0,
      huntTargetId: null,
      nextHuntPingAt: 0,
      lastPing: null,
      trackers: 0,
      trackTargetId: null,
      trackUntil: 0,
      aim: 0,
      hp: MAX_HP,
      armor: 0,
      points: 0,
      kills: 0,
      deaths: 0,
      peakPoints: 0,
      coinsCollected: 0,
      alive: true,
      respawnAt: 0,
      protectedUntil: this.time + SPAWN_PROTECTION,
      weapon: { id: 'fists', mag: 0, reserve: 0, durability: -1 },
      melee: null,
      gun: null,
      slot: 'fists',
      grenades: 0,
      shots: 0,
      switchUntil: 0,
      nextThrowAt: 0,
      prevThrow: false,
      prevDrop: false,
      nextAttackAt: 0,
      slowUntil: 0,
      reloadEndsAt: 0,
      comboCount: 0,
      lastMeleeAt: Number.NEGATIVE_INFINITY,
      knockback: { x: 0, z: 0 },
      inputQueue: [],
      moveCredits: 1,
      input: { moveX: 0, moveZ: 0, aim: 0, attack: false, interact: false, reload: false },
      prevInteract: false,
      prevReload: false,
      ack: 0,
      history: [],
      rttMs: 0,
      lastKillTimes: [],
      lastDamagedBy: null,
    };
    this.players.set(p.id, p);
    return p;
  }

  removePlayer(id: string): SimPlayer | undefined {
    const p = this.players.get(id);
    this.players.delete(id);
    return p;
  }

  dropCoins(at: Vec2, drop: CoinDrop): void {
    this.coinSystem.drop(this, at, drop);
  }

  /** Queues a validated input for a player. */
  pushInput(id: string, input: InputMessage): void {
    const p = this.players.get(id);
    if (p) enqueueInput(p, input);
  }

  /** Spawn point farthest from living players (random among the best few). */
  pickSpawn(excludeId?: string): Vec2 {
    const others = [...this.players.values()].filter((p) => p.alive && p.id !== excludeId);
    const scored = SPAWN_POINTS.filter((s) => isPositionFree(s, PLAYER_RADIUS)).map((s) => {
      let nearest = Number.POSITIVE_INFINITY;
      for (const o of others) nearest = Math.min(nearest, distSq(s, o.pos));
      return { s, nearest };
    });
    scored.sort((a, b) => b.nearest - a.nearest);
    const top = scored.slice(0, Math.max(1, Math.min(4, scored.length)));
    const choice = top[Math.floor(this.rand() * top.length)] ?? scored[0];
    return choice ? { ...choice.s } : { x: 0, z: 0 };
  }

  /** Advances the simulation by one fixed tick. */
  step(): void {
    this.time += TICK_DT;
    const now = this.time;
    this.dayTime = timeOfDay(this.clock());
    for (const p of this.players.values()) {
      if (respawnIfReady(this, p, now)) p.inputQueue = [];
      updateReload(p, now);
      const inputs = takeInputsForTick(p);
      for (const raw of inputs) {
        p.ack = raw.seq;
        // Target requests (menu actions; work even while dead or hiding).
        if (raw.myCode) setMyCode(this, p, raw.myCode, now);
        if (raw.hunt) setHunt(this, p, raw.hunt, now);
        if (raw.track) useTracker(this, p, raw.track, now);
        let interactPressed = raw.interact && !p.prevInteract;
        p.prevInteract = raw.interact;
        if (!p.alive) {
          p.prevReload = raw.reload;
          p.input = raw;
          continue;
        }
        // In a dumpster: E, jump or attack climbs out (that same input then acts normally).
        if (p.dumpsterId && wantsOut(raw, interactPressed)) {
          exitDumpster(p, now, raw.attack);
          interactPressed = false;
        }
        const input = p.dumpsterId ? insideInput(raw) : raw;
        const reloadPressed = input.reload && !p.prevReload;
        p.prevReload = input.reload;
        p.input = input;
        applyMovementInput(p, input, now);
        if (p.dumpsterId) {
          p.prevThrow = raw.throw;
          p.prevDrop = raw.drop;
          p.prevBarrier = raw.barrier;
          continue;
        }
        if (interactPressed) {
          const picked = interactPickup(this, p);
          if (picked)
            this.emit({ type: 'pickup', data: { playerId: p.id, kind: picked, x: p.pos.x, z: p.pos.z } });
          else if (!tryGrab(this, p, now)) useDumpster(this, p, now);
        }
        const barrierPressed = input.barrier && !p.prevBarrier;
        p.prevBarrier = input.barrier;
        if (barrierPressed) deployBarrier(this, p, now, input.dome);
        const throwPressed = input.throw && !p.prevThrow;
        const dropPressed = input.drop && !p.prevDrop;
        p.prevThrow = input.throw;
        p.prevDrop = input.drop;
        if (input.slot > 0) requestSlot(p, input.slot, now);
        if (dropPressed) dropActive(this, p);
        if (throwPressed) throwGrenade(this, p, input.aimDist, now);
        if (reloadPressed) startReload(this, p, now);
        if (input.attack) tryAttack(this, p, now);
      }
      if (!p.alive) continue;
      applyKnockback(p);
      recordHistory(p, now);
      if (p.dumpsterId) continue; // no coin / item pickups from inside a dumpster
      for (const c of this.coinSystem.collect(this, p)) {
        this.emit({
          type: 'pickup',
          data: { playerId: p.id, kind: c.gold ? 'coin_gold' : 'coin_silver', x: c.x, z: c.z },
        });
      }
      for (const it of autoPickup(this, p)) {
        this.emit({ type: 'pickup', data: { playerId: p.id, kind: it.kind, x: it.x, z: it.z } });
      }
    }
    this.coinSystem.update(this);
    updateItems(this);
    updateGrenades(this, now);
    updateBarriers(this, now);
    updateHiding(this, now);
    updateHunting(this, now);
    this.visibility = computeVisibility(
      this.players.values(),
      now,
      this.visibility,
      nightRangeScale(this.dayTime),
    );
  }

  /** Whether `viewerId` could see `targetId` after the last step. */
  canSee(viewerId: string, targetId: string): boolean {
    return viewerId === targetId || (this.visibility.get(viewerId)?.has(targetId) ?? false);
  }

  emit(e: GameEvent): void {
    this.events.push(e);
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
