import {
  BOUNTY_BONUS,
  DUMPSTERS,
  HEDGES,
  HUNT_PING_INTERVAL,
  KILL_BONUS,
  PICKUP_PADS,
  PLAYER_CODE_LENGTH,
  TRACKER_DURATION,
  neutralInput,
  type InputMessage,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { killPlayer } from './combat.js';
import { autoPickup } from './pickups.js';

const NOON_MS = 240_000;

function setup(): { w: World; a: SimPlayer; b: SimPlayer } {
  const w = new World({ rand: Math.random, clock: () => NOON_MS });
  const a = w.addPlayer({ id: 'a', accountId: null, name: 'Hunter', isBot: false });
  const b = w.addPlayer({ id: 'b', accountId: null, name: 'Prey', isBot: false });
  a.protectedUntil = 0;
  b.protectedUntil = 0;
  a.pos = { x: -25, z: 0 };
  b.pos = { x: 25, z: 0 };
  w.time = 10;
  return { w, a, b };
}

/** B opens a code for 15 minutes, up to 3 hunters. */
function openB(w: World): void {
  send(w, 'b', { myCode: '15x3' });
}

let seq = 0;
function send(w: World, id: string, over: Partial<InputMessage>): GameEvent[] {
  seq += 1;
  w.pushInput(id, { ...neutralInput(seq), ...over });
  w.step();
  return w.drainEvents();
}

const hunt = (events: GameEvent[]): Extract<GameEvent, { type: 'hunt' }>['data'][] =>
  events.flatMap((e) => (e.type === 'hunt' ? [e.data] : []));
const pings = (events: GameEvent[]): Extract<GameEvent, { type: 'huntPing' }>['data'][] =>
  events.flatMap((e) => (e.type === 'huntPing' ? [e.data] : []));

const you = (events: GameEvent[]): Extract<GameEvent, { type: 'you' }>['data'][] =>
  events.flatMap((e) => (e.type === 'you' ? [e.data] : []));

describe('player codes (opt-in)', () => {
  it('are closed until the player opens one; opened codes are unique', () => {
    const w = new World({ rand: Math.random });
    const codes = new Set<string>();
    for (let i = 0; i < 24; i += 1) {
      const p = w.addPlayer({ id: `p${i}`, accountId: null, name: `P${i}`, isBot: false });
      expect(p.code).toBe('');
      w.pushInput(p.id, { ...neutralInput(1), myCode: '5x1' });
    }
    w.step();
    for (const p of w.players.values()) {
      expect(p.code).toMatch(new RegExp(`^[A-Z2-9]{${PLAYER_CODE_LENGTH}}$`));
      codes.add(p.code);
    }
    expect(codes.size).toBe(24);
  });

  it('nobody can hunt a closed code', () => {
    const { w, a } = setup();
    expect(hunt(send(w, 'a', { hunt: 'ABCDE' }))).toEqual([{ to: 'a', kind: 'not_found' }]);
    expect(a.huntTargetId).toBeNull();
  });

  it('opening tells you the code, expiry and hunter limit; only listed choices work', () => {
    const { w, b } = setup();
    const ev = you(send(w, 'b', { myCode: '15x3' }));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ to: 'b', code: b.code, expiresIn: 15 * 60, maxHunters: 3, hunters: 0 });
    const code = b.code;
    send(w, 'b', { myCode: '7x99' }); // not an offered choice: ignored
    expect(b.code).toBe(code);
    send(w, 'b', { myCode: '5x1' }); // re-opening issues a new code
    expect(b.code).not.toBe(code);
  });

  it('closing the code ends every hunt on you', () => {
    const { w, a, b } = setup();
    openB(w);
    send(w, 'a', { hunt: b.code });
    expect(a.huntTargetId).toBe('b');
    const events = send(w, 'b', { myCode: 'off' });
    expect(b.code).toBe('');
    expect(a.huntTargetId).toBeNull();
    expect(hunt(events)).toEqual(
      expect.arrayContaining([expect.objectContaining({ to: 'a', kind: 'code_closed', name: 'Prey' })]),
    );
    expect(you(events).at(-1)).toMatchObject({ to: 'b', code: '', hunters: 0 });
  });

  it('expires by itself after the chosen time', () => {
    const { w, a, b } = setup();
    send(w, 'b', { myCode: '5x1' });
    send(w, 'a', { hunt: b.code });
    w.time += 5 * 60;
    const events = send(w, 'a', {});
    expect(b.code).toBe('');
    expect(a.huntTargetId).toBeNull();
    expect(hunt(events)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: 'b', kind: 'code_expired' }),
        expect.objectContaining({ to: 'a', kind: 'code_closed' }),
      ]),
    );
  });

  it('limits how many players can hunt you at once', () => {
    const { w, a, b } = setup();
    w.addPlayer({ id: 'c', accountId: null, name: 'Third', isBot: false });
    send(w, 'b', { myCode: '15x1' });
    send(w, 'a', { hunt: b.code });
    expect(hunt(send(w, 'c', { hunt: b.code }))).toEqual([{ to: 'c', kind: 'full', name: 'Prey' }]);
    expect(w.players.get('c')?.huntTargetId).toBeNull();
    // A stops → room for C, and B hears the hunter count.
    const ev = send(w, 'a', { hunt: '-' });
    expect(you(ev).at(-1)).toMatchObject({ to: 'b', hunters: 0 });
    send(w, 'c', { hunt: b.code });
    expect(w.players.get('c')?.huntTargetId).toBe('b');
    expect(a.huntTargetId).toBeNull();
  });
});

describe('hunting by code', () => {
  it('sets the target, warns them, and pings their position to the hunter only', () => {
    const { w, a, b } = setup();
    openB(w);
    const events = send(w, 'a', { hunt: b.code });
    expect(a.huntTargetId).toBe('b');
    expect(hunt(events)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ to: 'a', kind: 'set', name: 'Prey' }),
        expect.objectContaining({ to: 'b', kind: 'hunted', name: 'Hunter' }),
      ]),
    );
    const first = pings(events);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ to: 'a', targetId: 'b', x: 25, z: 0, lost: false });
    // Next ping only after the interval.
    expect(pings(send(w, 'a', {}))).toHaveLength(0);
    w.time += HUNT_PING_INTERVAL;
    expect(pings(send(w, 'a', {}))).toHaveLength(1);
  });

  it('unknown codes are reported, "-" clears the hunt', () => {
    const { w, a } = setup();
    expect(hunt(send(w, 'a', { hunt: 'ZZZZZ' }))).toEqual([{ to: 'a', kind: 'not_found' }]);
    expect(a.huntTargetId).toBeNull();
  });

  it('a target hiding in a dumpster gives only the last known position', () => {
    const { w, b } = setup();
    openB(w);
    send(w, 'a', { hunt: b.code });
    const d = DUMPSTERS[0];
    if (!d) throw new Error('dumpster');
    b.dumpsterId = d.id;
    b.dumpsterUntil = w.time + 60;
    w.time += HUNT_PING_INTERVAL;
    const p = pings(send(w, 'a', {}))[0];
    expect(p).toMatchObject({ lost: true, x: 25, z: 0 });
  });

  it('taking out your target pays the bounty and ends the hunt', () => {
    const { w, a, b } = setup();
    openB(w);
    send(w, 'a', { hunt: b.code });
    const before = a.points;
    killPlayer(w, b, a, 'fists', w.time);
    expect(a.points - before).toBe(KILL_BONUS + BOUNTY_BONUS);
    expect(a.huntTargetId).toBeNull();
  });
});

describe('golden tracker', () => {
  it('is picked up from its pad and shows the target live, even hidden in a hedge', () => {
    const { w, a, b } = setup();
    w.init(); // pad items
    const pad = PICKUP_PADS.find((p) => p.kind === 'tracker');
    if (!pad) throw new Error('tracker pad');
    a.pos = { x: pad.x, z: pad.z };
    autoPickup(w, a);
    expect(a.trackers).toBe(1);
    const h = HEDGES[0];
    if (!h) throw new Error('hedge');
    b.pos = { x: (h.minX + h.maxX) / 2, z: (h.minZ + h.maxZ) / 2 };
    b.crouching = true;
    w.step();
    expect(w.canSee('a', 'b')).toBe(false);
    send(w, 'a', { track: 'b' });
    expect(a.trackers).toBe(0);
    expect(w.canSee('a', 'b')).toBe(true);
    w.time += TRACKER_DURATION;
    w.step();
    expect(w.canSee('a', 'b')).toBe(false);
    expect(a.trackTargetId).toBeNull();
  });

  it('does nothing without a charge', () => {
    const { w, a } = setup();
    send(w, 'a', { track: 'b' });
    expect(a.trackTargetId).toBeNull();
  });
});
