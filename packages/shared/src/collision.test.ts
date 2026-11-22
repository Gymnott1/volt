import { describe, expect, it } from 'vitest';
import { hasLineOfSight, moveCircle, resolveWorldCollision, type CollisionWorld } from './collision.js';
import { PLAYER_RADIUS, TICK_DT, MOVE_SPEED } from './constants.js';
import { BOX_PROPS, INTERIOR, isPositionFree, PICKUP_PADS, SPAWN_POINTS } from './map.js';
import { stepMovement } from './movement.js';

const wall: CollisionWorld = {
  boxes: [{ minX: 5, minZ: -10, maxX: 5.2, maxZ: 10 }],
  circles: [],
  bounds: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
};

describe('movement', () => {
  it('moves exactly speed * dt in open space', () => {
    const p = stepMovement({ x: 0, z: 0 }, { moveX: 1, moveZ: 0 }, false, TICK_DT, wall);
    expect(p.x).toBeCloseTo(MOVE_SPEED * TICK_DT);
  });
  it('diagonal input is not faster than straight input', () => {
    const p = stepMovement({ x: 0, z: 0 }, { moveX: 1, moveZ: 1 }, false, TICK_DT, wall);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(MOVE_SPEED * TICK_DT);
  });
  it('oversized input values cannot speed the player up', () => {
    const p = stepMovement({ x: 0, z: 0 }, { moveX: 1000, moveZ: 0 }, false, TICK_DT, wall);
    expect(p.x).toBeCloseTo(MOVE_SPEED * TICK_DT);
  });
  it('slowed movement uses the attacking speed', () => {
    const p = stepMovement({ x: 0, z: 0 }, { moveX: 1, moveZ: 0 }, true, TICK_DT, wall);
    expect(p.x).toBeCloseTo(4.5 * TICK_DT);
  });
  it('cannot pass through a thin wall even with a huge step', () => {
    const p = moveCircle({ x: 4, z: 0 }, PLAYER_RADIUS, 10, 0, wall);
    expect(p.x).toBeLessThanOrEqual(5 - PLAYER_RADIUS + 1e-6);
  });
  it('slides along walls', () => {
    const start = { x: 5 - PLAYER_RADIUS, z: 0 };
    const p = stepMovement(start, { moveX: 1, moveZ: 1 }, false, TICK_DT, wall);
    expect(p.x).toBeLessThanOrEqual(5 - PLAYER_RADIUS + 1e-6);
    expect(p.z).toBeGreaterThan(0.1);
  });
  it('keeps players inside the arena bounds', () => {
    const p = resolveWorldCollision({ x: 1000, z: -1000 }, PLAYER_RADIUS);
    expect(p.x).toBeLessThanOrEqual(INTERIOR.maxX);
    expect(p.z).toBeGreaterThanOrEqual(INTERIOR.minZ);
  });
});

describe('line of sight', () => {
  it('is blocked by walls', () => {
    expect(hasLineOfSight({ x: 0, z: 0 }, { x: 10, z: 0 }, wall)).toBe(false);
    expect(hasLineOfSight({ x: 0, z: 0 }, { x: 4, z: 0 }, wall)).toBe(true);
  });
  it('parked cars block shots on the real map', () => {
    const car = BOX_PROPS.find((b) => b.kind === 'car');
    expect(car).toBeDefined();
    if (!car) return;
    const cz = (car.minZ + car.maxZ) / 2;
    const cx = (car.minX + car.maxX) / 2;
    expect(hasLineOfSight({ x: cx, z: cz - 3 }, { x: cx, z: cz + 3 })).toBe(false);
  });
});

describe('map data', () => {
  it('all spawn points are free', () => {
    for (const s of SPAWN_POINTS) expect(isPositionFree(s, PLAYER_RADIUS), JSON.stringify(s)).toBe(true);
  });
  it('all pickup pads are free', () => {
    for (const p of PICKUP_PADS) expect(isPositionFree(p, PLAYER_RADIUS), p.id).toBe(true);
  });
  it('prop ids are unique', () => {
    const ids = new Set(BOX_PROPS.map((b) => b.id));
    expect(ids.size).toBe(BOX_PROPS.length);
  });
});
