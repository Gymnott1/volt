/**
 * Targets:
 *  - Hunt codes (opt-in): a player's code is closed until they open it, for a time they choose and
 *    for a limited number of hunters. Entering an open code makes that player your hunt target: you
 *    get their position as a map ping every few seconds (even when they hide — except inside a
 *    dumpster), they're warned, and taking them out pays a bounty. Closing the code (or its expiry)
 *    ends every hunt on them; each opening issues a new code, so old shared codes stop working.
 *  - Golden tracker: a rare pickup; use it on any player to see them live (and get a route) for a
 *    while. While it runs the server simply makes them visible to you (see visibility.ts).
 * The client only sends intents (a code / a player id); everything else is decided here.
 */
import {
  BOUNTY_BONUS,
  HUNT_CODE_MAX_HUNTERS,
  HUNT_CODE_MINUTES,
  HUNT_PING_INTERVAL,
  PLAYER_CODE_ALPHABET,
  PLAYER_CODE_LENGTH,
  TRACKER_DURATION,
} from '@street-arena/shared';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { addPoints } from './coins.js';

export interface HuntWorld {
  time: number;
  players: Map<string, SimPlayer>;
  rand: () => number;
  emit(e: GameEvent): void;
}

/** A fresh code not used by anyone else in the room. */
export function newPlayerCode(players: Iterable<SimPlayer>, rand: () => number): string {
  const taken = new Set([...players].map((p) => p.code).filter((c) => c !== ''));
  const A = PLAYER_CODE_ALPHABET;
  const encode = (n: number): string => {
    let out = '';
    let v = n;
    for (let i = 0; i < PLAYER_CODE_LENGTH; i += 1) {
      out += A[v % A.length] ?? 'X';
      v = Math.floor(v / A.length);
    }
    return out;
  };
  const space = A.length ** PLAYER_CODE_LENGTH;
  // Random start, then walk forward (always terminates, even with a constant test rng).
  const start = Math.floor(rand() * space);
  for (let k = 0; k < space; k += 1) {
    const code = encode((start + k * 7919) % space);
    if (!taken.has(code)) return code;
  }
  return encode(taken.size);
}

function notify(
  world: { emit(e: GameEvent): void },
  to: SimPlayer,
  data: Omit<Extract<GameEvent, { type: 'hunt' }>['data'], 'to'>,
): void {
  if (to.isBot) return;
  world.emit({ type: 'hunt', data: { to: to.id, ...data } });
}

function huntersOf(world: HuntWorld, target: SimPlayer): SimPlayer[] {
  return [...world.players.values()].filter((h) => h.huntTargetId === target.id);
}

/** Sends `p` the state of their own code (private). */
export function reportCode(world: HuntWorld, p: SimPlayer, now: number): void {
  p.codeHunters = p.code ? huntersOf(world, p).length : 0;
  if (p.isBot) return;
  world.emit({
    type: 'you',
    data: {
      to: p.id,
      code: p.code,
      expiresIn: p.code ? Math.max(0, Math.ceil(p.codeUntil - now)) : 0,
      maxHunters: p.code ? p.codeMaxHunters : 0,
      hunters: p.codeHunters,
    },
  });
}

/** Closes `p`'s code and ends every hunt on them. */
export function closeCode(world: HuntWorld, p: SimPlayer, now: number, expired: boolean): void {
  if (!p.code) return;
  p.code = '';
  for (const h of huntersOf(world, p)) {
    h.huntTargetId = null;
    h.lastPing = null;
    notify(world, h, { kind: 'code_closed', name: p.name });
  }
  if (expired) notify(world, p, { kind: 'code_expired' });
  reportCode(world, p, now);
}

/**
 * `value` from the input: "<minutes>x<max hunters>" opens a fresh code (only the listed choices
 * are accepted), "off" closes it.
 */
export function setMyCode(world: HuntWorld, p: SimPlayer, value: string, now: number): void {
  if (value === 'off') {
    closeCode(world, p, now, false);
    return;
  }
  const [m, n] = value.split('x').map(Number);
  const minutes = HUNT_CODE_MINUTES.find((v) => v === m);
  const max = HUNT_CODE_MAX_HUNTERS.find((v) => v === n);
  if (minutes === undefined || max === undefined) return;
  p.code = newPlayerCode(
    [...world.players.values()].filter((o) => o.id !== p.id),
    world.rand,
  );
  p.codeUntil = now + minutes * 60;
  p.codeMaxHunters = max;
  reportCode(world, p, now);
}

/** `code` from the input: an open player code, or '-' to stop hunting. */
export function setHunt(world: HuntWorld, p: SimPlayer, code: string, now: number): void {
  if (code === '-') {
    const prev = p.huntTargetId ? world.players.get(p.huntTargetId) : undefined;
    if (p.huntTargetId) notify(world, p, { kind: 'cleared' });
    p.huntTargetId = null;
    if (prev) reportCode(world, prev, now);
    return;
  }
  const target = [...world.players.values()].find((t) => t.code !== '' && t.code === code && t.id !== p.id);
  if (!target) {
    notify(world, p, { kind: 'not_found' });
    return;
  }
  if (p.huntTargetId === target.id) return; // already hunting them
  if (huntersOf(world, target).length >= target.codeMaxHunters) {
    notify(world, p, { kind: 'full', name: target.name });
    return;
  }
  const prev = p.huntTargetId ? world.players.get(p.huntTargetId) : undefined;
  p.huntTargetId = target.id;
  p.nextHuntPingAt = now; // first ping right away
  notify(world, p, { kind: 'set', name: target.name, targetId: target.id });
  notify(world, target, { kind: 'hunted', name: p.name });
  reportCode(world, target, now);
  if (prev) reportCode(world, prev, now);
}

/** Uses a golden tracker charge on player `targetId`. */
export function useTracker(world: HuntWorld, p: SimPlayer, targetId: string, now: number): boolean {
  if (p.trackers <= 0 || targetId === p.id) return false;
  const target = world.players.get(targetId);
  if (!target) return false;
  p.trackers -= 1;
  p.trackTargetId = target.id;
  p.trackUntil = now + TRACKER_DURATION;
  notify(world, p, { kind: 'tracking', name: target.name, targetId: target.id });
  notify(world, target, { kind: 'tracked', name: p.name });
  return true;
}

/**
 * Closes expired codes, keeps hunter counts current, sends map pings to hunters, and ends hunts /
 * tracking whose target is gone or whose time is up.
 */
export function updateHunting(world: HuntWorld, now: number): void {
  for (const p of world.players.values()) {
    if (p.code && now >= p.codeUntil) closeCode(world, p, now, true);
    else if (p.code && huntersOf(world, p).length !== p.codeHunters) reportCode(world, p, now);
  }
  for (const p of world.players.values()) {
    if (p.trackTargetId && (now >= p.trackUntil || !world.players.has(p.trackTargetId))) {
      p.trackTargetId = null;
    }
    if (!p.huntTargetId) continue;
    const t = world.players.get(p.huntTargetId);
    if (!t) {
      p.huntTargetId = null;
      notify(world, p, { kind: 'cleared' });
      continue;
    }
    if (now < p.nextHuntPingAt) continue;
    p.nextHuntPingAt = now + HUNT_PING_INTERVAL;
    if (p.isBot) continue;
    const lost = t.dumpsterId !== null;
    if (!lost) p.lastPing = { x: Math.round(t.pos.x * 2) / 2, z: Math.round(t.pos.z * 2) / 2 };
    const at = p.lastPing ?? { x: t.pos.x, z: t.pos.z };
    world.emit({
      type: 'huntPing',
      data: { to: p.id, targetId: t.id, name: t.name, x: at.x, z: at.z, lost },
    });
  }
}

/** Bounty: called when `killer` takes out `victim`. */
export function onHuntKill(world: { emit(e: GameEvent): void }, killer: SimPlayer, victim: SimPlayer): void {
  if (killer.id === victim.id || killer.huntTargetId !== victim.id) return;
  addPoints(killer, BOUNTY_BONUS);
  killer.huntTargetId = null;
  notify(world, killer, { kind: 'bounty', name: victim.name, points: BOUNTY_BONUS });
}
