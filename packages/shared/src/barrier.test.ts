import { describe, expect, it } from 'vitest';
import { barrierBox, placeBarrier } from './barrier.js';
import { BARRIER_DISTANCE, BARRIER_LENGTH } from './constants.js';

describe('shield wall placement', () => {
  it('goes across your aim, in front of you, snapped to an axis', () => {
    const east = placeBarrier({ x: -12, z: 0 }, 0.2);
    expect(east).toEqual({ x: -12 + BARRIER_DISTANCE, z: 0, alongX: false });
    const south = placeBarrier({ x: -15, z: 0 }, Math.PI / 2 - 0.3);
    expect(south).toEqual({ x: -15, z: BARRIER_DISTANCE, alongX: true });
    if (!south) throw new Error('placement');
    const box = barrierBox(south);
    expect(box.maxX - box.minX).toBeCloseTo(BARRIER_LENGTH);
  });
  it('is refused inside solid props and outside the arena', () => {
    // A parked car sits at (-15, -2.6): aiming at it from right next to it.
    expect(placeBarrier({ x: -15, z: -4.9 }, Math.PI / 2)).toBeNull();
    expect(placeBarrier({ x: 55.6, z: 0 }, 0)).toBeNull(); // the arena edge (x 56)
  });
});
