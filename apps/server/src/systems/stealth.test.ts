import {
  DUMPSTER_COOLDOWN,
  DUMPSTER_MAX_TIME,
  DUMPSTERS,
  HEDGES,
  HEDGE_REVEAL_MOVING,
  HEDGE_REVEAL_STILL,
  SNEAK_REVEAL_RANGE,
  TICK_DT,
  WEAPONS,
  neutralInput,
  type InputMessage,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import type { SimPlayer } from '../sim/types.js';
import { BotBrain } from './bots.js';
import { throwGrenade, tryAttack, updateGrenades } from './combat.js';
import { Stealth, stealthLevel, updateHiding, useDumpster } from './hiding.js';
import { canSee, computeVisibility } from './visibility.js';

/** Wall-clock times (ms) for noon and midnight in the shared day cycle (see shared/dayNight.ts). */
const NOON_MS = 240_000;
const MIDNIGHT_MS = 840_000;

function setup(clockMs = NOON_MS): { w: World; a: SimPlayer; b: SimPlayer } {
  const w = new World({ rand: () => 0.5, clock: () => clockMs });
  const a = w.addPlayer({ id: 'a', accountId: null, name: 'Seeker', isBot: false });
  const b = w.addPlayer({ id: 'b', accountId: null, name: 'Hider', isBot: false });
  a.protectedUntil = 0;
  b.protectedUntil = 0;
  w.time = 10;
  return { w, a, b };
}

const hedge = HEDGES[0];
const dumpster = DUMPSTERS[0];
if (!hedge || !dumpster) throw new Error('map needs hedges and dumpsters');
const hedgeCenter = { x: (hedge.minX + hedge.maxX) / 2, z: (hedge.minZ + hedge.maxZ) / 2 };
/** Just east of the first dumpster (in reach). */
const besideDumpster = { x: dumpster.maxX + 0.75, z: (dumpster.minZ + dumpster.maxZ) / 2 };

let seq = 0;
function input(over: Partial<InputMessage> = {}): InputMessage {
  seq += 1;
  return { ...neutralInput(seq), ...over };
}

/** Runs one tick with the given inputs (by player id). */
function tick(w: World, inputs: Record<string, Partial<InputMessage>> = {}): void {
  for (const [id, over] of Object.entries(inputs)) w.pushInput(id, input(over));
  w.step();
}

describe('visibility: hedges', () => {
  it('hides a player standing still or crouching in a hedge, except from close up', () => {
    const { w, a, b } = setup();
    b.pos = { ...hedgeCenter };
    updateHiding(w, w.time);
    expect(b.hedgeId).toBe(hedge.id);
    a.pos = { x: hedgeCenter.x + 8, z: hedgeCenter.z };
    expect(canSee(a, b, w.time)).toBe(false);
    a.pos = { x: hedgeCenter.x + HEDGE_REVEAL_STILL - 0.2, z: hedgeCenter.z };
    expect(canSee(a, b, w.time)).toBe(true);
    expect(stealthLevel(b, w.time)).toBe(Stealth.Hedge);
  });

  it('walking upright through a hedge rustles (seen from further), crouch-walking does not', () => {
    const { w, a, b } = setup();
    b.pos = { ...hedgeCenter };
    updateHiding(w, w.time);
    b.mv = { ...b.mv, vx: 3, vz: 0 };
    a.pos = { x: hedgeCenter.x + HEDGE_REVEAL_MOVING - 0.5, z: hedgeCenter.z };
    expect(canSee(a, b, w.time)).toBe(true);
    b.crouching = true;
    expect(canSee(a, b, w.time)).toBe(false);
  });

  it('players in the same hedge see each other', () => {
    const { w, a, b } = setup();
    a.pos = { x: hedgeCenter.x, z: hedge.minZ + 0.3 };
    b.pos = { x: hedgeCenter.x, z: hedge.maxZ - 0.3 };
    b.crouching = true;
    updateHiding(w, w.time);
    expect(canSee(a, b, w.time)).toBe(true);
  });

  it('attacking from a hedge reveals you for a moment', () => {
    const { w, a, b } = setup();
    b.pos = { ...hedgeCenter };
    a.pos = { x: hedgeCenter.x + 10, z: hedgeCenter.z };
    updateHiding(w, w.time);
    expect(canSee(a, b, w.time)).toBe(false);
    b.aim = Math.PI; // swing at nothing
    expect(tryAttack(w, b, w.time)).toBe(true);
    expect(canSee(a, b, w.time)).toBe(true);
    expect(canSee(a, b, w.time + 2)).toBe(false);
  });

  it('a visible player stays visible a little past the edge (no flicker)', () => {
    const { w, a, b } = setup();
    b.pos = { ...hedgeCenter };
    updateHiding(w, w.time);
    a.pos = { x: hedgeCenter.x + HEDGE_REVEAL_STILL + 0.5, z: hedgeCenter.z };
    expect(canSee(a, b, w.time, false)).toBe(false);
    expect(canSee(a, b, w.time, true)).toBe(true);
    const vis = computeVisibility([a, b], w.time, new Map([['a', new Set(['a', 'b'])]]));
    expect(vis.get('a')?.has('b')).toBe(true);
    expect(vis.get('b')?.has('a')).toBe(true);
  });
});

describe('visibility: crouching in the open (off the radar)', () => {
  it('standing players are visible everywhere, crouched ones only nearby with line of sight', () => {
    const { w, a, b } = setup();
    a.pos = { x: -12, z: 0 };
    b.pos = { x: -12 + SNEAK_REVEAL_RANGE + 5, z: 0 };
    expect(canSee(a, b, w.time)).toBe(true);
    b.crouching = true;
    expect(canSee(a, b, w.time)).toBe(false);
    b.pos = { x: -4, z: 0 };
    expect(canSee(a, b, w.time)).toBe(true);
    // Behind a parked car (blocks shots and sight).
    a.pos = { x: -15, z: -5.5 };
    b.pos = { x: -15, z: 0.5 };
    expect(canSee(a, b, w.time)).toBe(false);
    expect(stealthLevel(b, w.time)).toBe(Stealth.Sneaking);
  });

  it('crouching comes from the input and slows the player', () => {
    const { w, b } = setup();
    b.pos = { x: -12, z: 0 };
    for (let i = 0; i < 10; i += 1) tick(w, { b: { moveX: 1, crouch: true } });
    expect(b.crouching).toBe(true);
    const x = b.pos.x;
    tick(w, { b: { moveX: 1, crouch: true } });
    expect(b.pos.x - x).toBeLessThan(6 * TICK_DT * 0.7);
    tick(w, { b: { moveX: 1, crouch: true, sprint: true } });
    expect(b.crouching).toBe(false);
  });
});

describe('visibility: night', () => {
  it('the world clock drives the shared time of day', () => {
    expect(setup(NOON_MS).w.dayTime).toBeCloseTo(0.5);
    expect(setup(MIDNIGHT_MS).w.dayTime).toBeCloseTo(0);
  });
  it('sneaking players are noticed from closer at night', () => {
    for (const [clock, seen] of [
      [NOON_MS, true],
      [MIDNIGHT_MS, false],
    ] as const) {
      const { w, a, b } = setup(clock);
      a.pos = { x: -12, z: 0 };
      b.pos = { x: 0, z: 0 }; // 12 m down the open street
      b.crouching = true;
      w.step();
      expect(w.canSee('a', 'b'), `clock ${clock}`).toBe(seen);
    }
  });
});

describe('dumpsters', () => {
  it('E next to a dumpster climbs in: hidden, frozen, safe from bullets and blades', () => {
    const { w, a, b } = setup();
    b.pos = { ...besideDumpster };
    tick(w, { b: { interact: true } });
    expect(b.dumpsterId).toBe(dumpster.id);
    expect(stealthLevel(b, w.time)).toBe(Stealth.Dumpster);
    a.pos = { x: b.pos.x + 1, z: b.pos.z };
    expect(w.canSee('a', 'b')).toBe(false);
    // Moving doesn't move you while inside.
    const at = { ...b.pos };
    for (let i = 0; i < 5; i += 1) tick(w, { b: { moveX: 1, interact: false } });
    expect(b.pos).toEqual(at);
    // A melee swing right at them does nothing.
    a.aim = Math.PI;
    const hp = b.hp;
    tryAttack(w, a, w.time);
    expect(b.hp).toBe(hp);
  });

  it('jump climbs out; then a cooldown before climbing back in', () => {
    const { w, b } = setup();
    b.pos = { ...besideDumpster };
    tick(w, { b: { interact: true } });
    tick(w, { b: { interact: false } });
    tick(w, { b: { jump: true } });
    expect(b.dumpsterId).toBeNull();
    expect(useDumpster(w, b, w.time + 1)).toBeNull();
    b.mv = { ...b.mv, jumpT: -1, y: 0, vy: 0 }; // landed
    expect(useDumpster(w, b, w.time + DUMPSTER_COOLDOWN + 0.1)).toBe('enter');
  });

  it('you are pushed out after the time limit', () => {
    const { w, b } = setup();
    b.pos = { ...besideDumpster };
    tick(w, { b: { interact: true } });
    expect(b.dumpsterId).not.toBeNull();
    w.time += DUMPSTER_MAX_TIME;
    tick(w);
    expect(b.dumpsterId).toBeNull();
  });

  it('searching an occupied dumpster flushes the hider out and reveals them', () => {
    const { w, a, b } = setup();
    b.pos = { ...besideDumpster };
    tick(w, { b: { interact: true } });
    a.pos = { x: dumpster.minX - 0.75, z: besideDumpster.z };
    tick(w, { a: { interact: true } });
    expect(b.dumpsterId).toBeNull();
    expect(w.canSee('a', 'b')).toBe(true);
    expect(a.dumpsterId).toBeNull(); // the searcher doesn't climb in
  });

  it("can't hide right after attacking", () => {
    const { w, b } = setup();
    b.pos = { ...besideDumpster };
    b.aim = 0;
    expect(tryAttack(w, b, w.time)).toBe(true);
    expect(useDumpster(w, b, w.time)).toBeNull();
  });

  it('a grenade blast reaches inside and throws the hider out', () => {
    const { w, a, b } = setup();
    b.pos = { ...besideDumpster };
    tick(w, { b: { interact: true } });
    a.pos = { x: b.pos.x, z: b.pos.z + 6 }; // up the alley
    a.aim = -Math.PI / 2;
    a.grenades = 1;
    expect(throwGrenade(w, a, 6, w.time)).toBe(true);
    const def = WEAPONS.grenade;
    if (def.kind !== 'throwable') throw new Error('grenade');
    updateGrenades(w, w.time + def.fuse + 0.01);
    expect(b.hp).toBeLessThan(100);
    expect(b.dumpsterId).toBeNull();
  });
});

describe('bots and hiding', () => {
  it('bots ignore a player hidden in a hedge but attack them once revealed', () => {
    const w = new World({ rand: () => 0.5, clock: () => NOON_MS });
    const bot = w.addPlayer({ id: 'bot', accountId: null, name: '[BOT] T', isBot: true });
    const h = w.addPlayer({ id: 'h', accountId: null, name: 'Hider', isBot: false });
    bot.protectedUntil = 0;
    h.protectedUntil = 0;
    w.time = 10;
    h.pos = { ...hedgeCenter };
    bot.pos = { x: hedgeCenter.x, z: hedgeCenter.z + 6 };
    w.step();
    const brain = new BotBrain('bot');
    brain.think(w, bot);
    expect(brain.state).not.toBe('attack');
    h.revealUntil = w.time + 1;
    w.step();
    brain.think(w, bot);
    expect(brain.state).toBe('attack');
  });
});
