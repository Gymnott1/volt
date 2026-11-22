import { describe, expect, it } from 'vitest';
import { findPath, walkableLine } from './navgrid.js';
import { SPAWN_POINTS } from './map.js';

describe('navgrid', () => {
  it('finds a path between every pair of spawn points (the map is fully connected)', () => {
    const first = SPAWN_POINTS[0];
    if (!first) throw new Error('no spawns');
    for (const s of SPAWN_POINTS.slice(1)) {
      const path = findPath(first, s, 20_000);
      expect(path, JSON.stringify(s)).not.toBeNull();
      expect(path?.at(-1)).toEqual(s);
    }
  });

  it('smoothed paths only contain walkable straight segments', () => {
    const a = { x: -9.5, z: -20 }; // alley
    const b = { x: 20, z: 22.5 }; // other alley
    const path = findPath(a, b, 20_000);
    expect(path).not.toBeNull();
    let prev = a;
    for (const wp of path ?? []) {
      expect(walkableLine(prev, wp)).toBe(true);
      prev = wp;
    }
  });

  it('walls are not walkable', () => {
    expect(walkableLine({ x: -20, z: -10 }, { x: -20, z: -20 })).toBe(false); // into building N1
  });
});
