import { describe, expect, it } from 'vitest';
import {
  CROUCH_SPEED,
  JUMP_DURATION,
  JUMP_HEIGHT,
  MOVE_SPEED,
  ROLL_DURATION,
  ROLL_SPEED,
  ROLL_STAMINA,
  SPRINT_SPEED,
  STAMINA_MAX,
  TICK_DT,
} from './constants.js';
import { BOX_PROPS } from './map.js';
import {
  initialMover,
  isCrouching,
  isInvulnerable,
  jumpHeight,
  stepMover,
  type MoverInput,
  type MoverState,
} from './mover.js';

const idle: MoverInput = {
  moveX: 0,
  moveZ: 0,
  aim: 0,
  jump: false,
  roll: false,
  sprint: false,
  crouch: false,
};
const run = (s: MoverState, input: Partial<MoverInput>, ticks: number, slowed = false): MoverState => {
  let cur = s;
  for (let i = 0; i < ticks; i += 1) cur = stepMover(cur, { ...idle, ...input }, slowed, TICK_DT);
  return cur;
};

describe('mover: crouch', () => {
  it('crouch-walks slower than walking and never faster', () => {
    const s = run(initialMover(-12, 0), { moveX: 1, crouch: true }, 10);
    expect(s.vx).toBeCloseTo(CROUCH_SPEED, 4);
    expect(isCrouching(s, { ...idle, moveX: 1, crouch: true }, false)).toBe(true);
  });
  it('sprinting stands you up (sprint speed, not crouched)', () => {
    const input = { ...idle, moveX: 1, crouch: true, sprint: true };
    const s = run(initialMover(-12, 0), input, 10);
    expect(s.vx).toBeCloseTo(SPRINT_SPEED, 4);
    expect(isCrouching(s, input, false)).toBe(false);
  });
  it('not crouched while jumping', () => {
    const s = run(initialMover(-12, 0), { jump: true, crouch: true }, 1);
    expect(isCrouching(s, { ...idle, crouch: true }, false)).toBe(false);
  });
});

describe('mover: sprint', () => {
  it('accelerates smoothly to walking / sprinting speed and drains stamina while sprinting', () => {
    const walk = run(initialMover(-12, 0), { moveX: 1 }, 10);
    const sprint = run(initialMover(-12, 0), { moveX: 1, sprint: true }, 10);
    expect(walk.vx).toBeCloseTo(MOVE_SPEED, 4);
    expect(sprint.vx).toBeCloseTo(SPRINT_SPEED, 4);
    // the first step is slower than full speed (momentum), but top speed is reached within ~0.25 s
    const first = run(initialMover(-12, 0), { moveX: 1 }, 1);
    expect(first.vx).toBeLessThan(MOVE_SPEED);
    expect(run(initialMover(-12, 0), { moveX: 1 }, 5).vx).toBeCloseTo(MOVE_SPEED, 4);
    expect(sprint.x + 12).toBeGreaterThan(walk.x + 12);
    expect(sprint.stamina).toBeLessThan(STAMINA_MAX);
  });
  it('slows down smoothly and stops against walls without storing speed', () => {
    let s = run(initialMover(-12, 0), { moveX: 1 }, 10);
    s = run(s, {}, 1);
    expect(s.vx).toBeGreaterThan(0);
    expect(run(s, {}, 6).vx).toBe(0);
  });
  it('falls back to walking when stamina runs out, then regenerates after a pause', () => {
    let s = run(initialMover(-12, 0), { moveX: 0.01, sprint: true }, 20 * 8);
    expect(s.stamina).toBe(0);
    s = run(s, { moveX: 1, sprint: true }, 10);
    expect(s.vx).toBeCloseTo(MOVE_SPEED, 4); // no stamina → walking speed
    s = run(s, {}, 20 * 3);
    expect(s.stamina).toBeGreaterThan(30);
  });
  it('no sprinting while attacking (slowed)', () => {
    const s = run(initialMover(-12, 0), { moveX: 1, sprint: true }, 1, true);
    expect(s.stamina).toBe(STAMINA_MAX);
  });
});

describe('mover: jump', () => {
  it('follows a parabola and lands after JUMP_DURATION', () => {
    expect(jumpHeight(JUMP_DURATION / 2)).toBeCloseTo(JUMP_HEIGHT);
    let s = run(initialMover(-12, 0), { jump: true }, 1);
    expect(s.jumpT).toBeGreaterThanOrEqual(0);
    s = run(s, {}, Math.ceil(JUMP_DURATION / TICK_DT) + 1);
    expect(s.jumpT).toBe(-1);
  });
  it('cannot double-jump', () => {
    const s = run(initialMover(-12, 0), { jump: true }, 1);
    const t = s.jumpT;
    const s2 = run(s, { jump: true }, 1);
    expect(s2.jumpT).toBeCloseTo(t + TICK_DT);
  });
  it('clears a low bench but not a car', () => {
    const bench = BOX_PROPS.find((b) => b.kind === 'bench' && b.maxX - b.minX > 1);
    const car = BOX_PROPS.find((b) => b.kind === 'car' && b.maxX - b.minX > 3);
    if (!bench || !car) throw new Error('map props missing');
    // Approach the bench from the north, jump, keep running south.
    const bx = (bench.minX + bench.maxX) / 2;
    let s = initialMover(bx, bench.minZ - 1.0);
    s = run(s, { moveZ: 1, jump: true }, 1);
    s = run(s, { moveZ: 1 }, 14);
    expect(s.z).toBeGreaterThan(bench.maxZ);
    // Same against a car: blocked.
    const cx = (car.minX + car.maxX) / 2;
    let c = initialMover(cx, car.minZ - 1.0);
    c = run(c, { moveZ: 1, jump: true }, 1);
    c = run(c, { moveZ: 1 }, 14);
    expect(c.z).toBeLessThan(car.minZ);
  });
});

describe('mover: roll', () => {
  it('dashes, costs stamina, has i-frames and a cooldown', () => {
    let s = run(initialMover(-12, 0), { moveX: 1, roll: true }, 1);
    expect(s.rollT).toBeGreaterThanOrEqual(0);
    expect(isInvulnerable(s)).toBe(true);
    expect(s.stamina).toBe(STAMINA_MAX - ROLL_STAMINA);
    s = run(s, { moveX: 1 }, Math.round(ROLL_DURATION / TICK_DT));
    expect(s.rollT).toBe(-1);
    expect(s.x + 12).toBeGreaterThan(ROLL_SPEED * ROLL_DURATION * 0.85);
    const again = run(s, { moveX: 1, roll: true }, 1);
    expect(again.rollT).toBe(-1); // cooldown
  });
  it('needs stamina', () => {
    const tired: MoverState = { ...initialMover(-12, 0), stamina: ROLL_STAMINA - 1, restT: 0 };
    expect(run(tired, { roll: true }, 1).rollT).toBe(-1);
  });
});
