import {
  MOVE_SPEED,
  PLAYER_RADIUS,
  TICK_DT,
  isPositionFree,
  neutralInput,
  type InputMessage,
} from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { World } from '../sim/World.js';
import { MAX_MOVE_CREDITS } from './movement.js';

const input = (seq: number, moveX: number, moveZ = 0): InputMessage => ({
  ...neutralInput(seq),
  moveX,
  moveZ,
});

function worldWithPlayer(): World {
  const w = new World({ rand: () => 0 });
  const p = w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: false });
  // Put the player in the middle of the open street, far from cover.
  p.pos = { x: -12, z: 0 };
  expect(isPositionFree(p.pos, PLAYER_RADIUS)).toBe(true);
  return w;
}

describe('server movement system', () => {
  it('accelerates to exactly MOVE_SPEED (momentum) and never beyond', () => {
    const w = worldWithPlayer();
    for (let i = 1; i <= 10; i += 1) {
      w.pushInput('p', input(i, 1));
      w.step();
    }
    const p = w.players.get('p');
    expect(p?.mv.vx).toBeCloseTo(MOVE_SPEED, 5);
    expect(p?.ack).toBe(10);
    expect((p?.pos.x ?? 0) + 12).toBeLessThanOrEqual(10 * MOVE_SPEED * TICK_DT);
  });

  it('a flood of inputs cannot move a player faster than one input per tick (+ small catch-up)', () => {
    const w = worldWithPlayer();
    for (let i = 1; i <= 100; i += 1) w.pushInput('p', input(i, 1));
    for (let t = 0; t < 10; t += 1) w.step();
    const dx = (w.players.get('p')?.pos.x ?? 0) + 12;
    const maxSteps = 10 + MAX_MOVE_CREDITS;
    expect(dx).toBeLessThanOrEqual(maxSteps * MOVE_SPEED * TICK_DT + 1e-6);
  });

  it('ignores replayed and out-of-order inputs', () => {
    const w = worldWithPlayer();
    w.pushInput('p', input(5, 1));
    w.step();
    const x = w.players.get('p')?.pos.x ?? 0;
    w.pushInput('p', input(5, 1)); // replay
    w.pushInput('p', input(3, 1)); // stale
    w.step();
    expect(w.players.get('p')?.pos.x).toBeCloseTo(x, 6);
  });

  it('standing still when no input arrives (no extrapolation)', () => {
    const w = worldWithPlayer();
    w.step();
    w.step();
    expect(w.players.get('p')?.pos).toEqual({ x: -12, z: 0 });
  });
});
