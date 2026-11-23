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
import { BOX_PROPS, ROOF_DECK_HEIGHT } from './map.js';
import {
  initialMover,
  isCrouching,
  isInvulnerable,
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

describe('mover: jump and climb', () => {
  it('jumps about JUMP_HEIGHT high and lands after about JUMP_DURATION', () => {
    let s = run(initialMover(-12, 0), { jump: true }, 1);
    expect(s.jumpT).toBeGreaterThanOrEqual(0);
    let peak = s.y;
    let ticks = 1;
    while (s.jumpT >= 0 && ticks < 40) {
      s = run(s, {}, 1);
      peak = Math.max(peak, s.y);
      ticks += 1;
    }
    expect(peak).toBeGreaterThan(JUMP_HEIGHT * 0.85);
    expect(peak).toBeLessThan(JUMP_HEIGHT * 1.15);
    expect(Math.abs(ticks * TICK_DT - JUMP_DURATION)).toBeLessThanOrEqual(TICK_DT * 2);
    expect(s.y).toBe(0);
  });
  it('cannot double-jump', () => {
    const s = run(initialMover(-12, 0), { jump: true }, 1);
    const s2 = run(s, { jump: true }, 1);
    expect(s2.vy).toBeLessThan(s.vy); // still falling back, no second take-off
  });
  it('gets over a low bench with a jump', () => {
    const bench = BOX_PROPS.find((b) => b.kind === 'bench' && b.maxX - b.minX > 1);
    if (!bench) throw new Error('bench');
    const bx = (bench.minX + bench.maxX) / 2;
    let s = initialMover(bx, bench.minZ - 1.0);
    s = run(s, { moveZ: 1, jump: true }, 1);
    s = run(s, { moveZ: 1 }, 30);
    expect(s.z).toBeGreaterThan(bench.maxZ);
    expect(s.y).toBe(0);
  });
  it('a car blocks you on foot, but a jump climbs onto its roof; walking off drops you', () => {
    const car = BOX_PROPS.find((b) => b.kind === 'car' && b.maxX - b.minX > 3);
    if (!car) throw new Error('car');
    const cx = (car.minX + car.maxX) / 2;
    // On foot: blocked.
    const walk = run(initialMover(cx, car.minZ - 1.0), { moveZ: 1 }, 20);
    expect(walk.z).toBeLessThan(car.minZ);
    // Jump into it: on the roof.
    let s = run(initialMover(cx, car.minZ - 0.8), { moveZ: 1, jump: true }, 1);
    let onRoof = false;
    for (let i = 0; i < 20 && !onRoof; i += 1) {
      s = run(s, { moveZ: 0.4 }, 1);
      onRoof = s.jumpT < 0 && s.y === car.height;
    }
    expect(onRoof).toBe(true);
    expect(s.z).toBeGreaterThan(car.minZ);
    // Keep walking: off the far side, back on the street.
    s = run(s, { moveZ: 1 }, 30);
    expect(s.z).toBeGreaterThan(car.maxZ);
    expect(s.y).toBe(0);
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

describe('mover: stairs and the roof deck', () => {
  it('walks up the stairs onto the 4 m roof and back down without falling', () => {
    // Bottom step at the east end (x 19.58..20), stairs rise westward along z 10.6..12.
    let s = initialMover(20.8, 11.3);
    let maxY = 0;
    for (let i = 0; i < 60 && s.y < ROOF_DECK_HEIGHT; i += 1) {
      s = run(s, { moveX: -1 }, 1);
      maxY = Math.max(maxY, s.y);
    }
    expect(maxY).toBeCloseTo(ROOF_DECK_HEIGHT, 5);
    // Step south onto the deck.
    s = run(s, { moveZ: 1 }, 20);
    expect(s.z).toBeGreaterThan(12.5);
    expect(s.y).toBe(ROOF_DECK_HEIGHT);
    expect(s.jumpT).toBe(-1);
    // Back down: north onto the top step, then east down the stairs (no falls on the way).
    for (let i = 0; i < 40 && s.z > 11.4; i += 1) s = run(s, { moveZ: -1 }, 1);
    expect(s.y).toBe(ROOF_DECK_HEIGHT); // on the top step
    let fell = false;
    for (let i = 0; i < 80 && s.x < 20.6; i += 1) {
      s = run(s, { moveX: 1 }, 1);
      if (s.jumpT >= 0) fell = true;
    }
    expect(fell).toBe(false);
    expect(s.y).toBe(0);
  });
});
