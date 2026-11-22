import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from './constants.js';
import {
  DUMPSTERS,
  HEDGES,
  INTERIOR,
  PICKUP_PADS,
  SOLID_BOXES,
  SOLID_CIRCLES,
  SPAWN_POINTS,
  dumpsterNear,
  hedgeAt,
} from './map.js';
import { circleIntersectsCircle, pointInAabb, type Aabb } from './math.js';

const overlaps = (a: Aabb, b: Aabb): boolean =>
  a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

describe('hedges (hide spots)', () => {
  it('sit inside the interior without overlapping solid props', () => {
    for (const h of HEDGES) {
      expect(h.minX).toBeGreaterThanOrEqual(INTERIOR.minX);
      expect(h.maxX).toBeLessThanOrEqual(INTERIOR.maxX);
      expect(h.minZ).toBeGreaterThanOrEqual(INTERIOR.minZ);
      expect(h.maxZ).toBeLessThanOrEqual(INTERIOR.maxZ);
      for (const b of SOLID_BOXES) expect(overlaps(h, b), `${h.id} vs ${b.id}`).toBe(false);
      for (const c of SOLID_CIRCLES) {
        const cx = Math.max(h.minX, Math.min(c.x, h.maxX));
        const cz = Math.max(h.minZ, Math.min(c.z, h.maxZ));
        expect(circleIntersectsCircle({ x: cx, z: cz }, 0, c), `${h.id} vs ${c.id}`).toBe(false);
      }
    }
  });
  it('never cover pickup pads or spawn points', () => {
    for (const h of HEDGES) {
      for (const p of PICKUP_PADS) expect(pointInAabb(p, h), `${h.id} covers ${p.id}`).toBe(false);
      for (const s of SPAWN_POINTS) expect(pointInAabb(s, h)).toBe(false);
    }
  });
  it('hedgeAt finds the hedge under a point', () => {
    const h = HEDGES[0];
    if (!h) throw new Error('no hedges');
    expect(hedgeAt({ x: (h.minX + h.maxX) / 2, z: (h.minZ + h.maxZ) / 2 })?.id).toBe(h.id);
    expect(hedgeAt({ x: 0, z: 0 })).toBeNull();
  });
});

describe('dumpsters', () => {
  it('can be reached from next to them, not from afar', () => {
    const d = DUMPSTERS[0];
    if (!d) throw new Error('no dumpsters');
    const beside = { x: d.maxX + PLAYER_RADIUS + 0.2, z: (d.minZ + d.maxZ) / 2 };
    expect(dumpsterNear(beside, PLAYER_RADIUS)?.id).toBe(d.id);
    expect(dumpsterNear({ x: d.maxX + 4, z: d.minZ }, PLAYER_RADIUS)).toBeNull();
  });
});
