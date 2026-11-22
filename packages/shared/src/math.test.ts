import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  isInArc,
  resolveCircleAabb,
  resolveCircleCircle,
  sanitizeMoveVector,
  segmentAabb,
  segmentCircle,
  wrapAngle,
} from './math.js';

describe('sanitizeMoveVector', () => {
  it('clamps axes and normalizes diagonals to length 1', () => {
    const v = sanitizeMoveVector(5, 5);
    expect(Math.hypot(v.x, v.z)).toBeCloseTo(1, 6);
    expect(v.x).toBeCloseTo(Math.SQRT1_2);
  });
  it('keeps analog values below 1 untouched', () => {
    expect(sanitizeMoveVector(0.3, -0.4)).toEqual({ x: 0.3, z: -0.4 });
  });
  it('treats NaN / Infinity as 0', () => {
    expect(sanitizeMoveVector(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({ x: 0, z: 0 });
  });
  it('can never produce a vector longer than 1', () => {
    for (const [x, z] of [
      [1e9, -1e9],
      [-1, -1],
      [1, 0.999],
      [-7, 3],
    ] as const) {
      const v = sanitizeMoveVector(x, z);
      expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe('angles', () => {
  it('wraps to (-PI, PI]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5);
  });
  it('angleDiff takes the shortest path', () => {
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2);
  });
  it('isInArc respects the full arc angle', () => {
    const o = { x: 0, z: 0 };
    const half = Math.PI / 4; // 90° arc
    expect(isInArc(o, 0, Math.PI / 2, { x: 1, z: Math.tan(half - 0.01) })).toBe(true);
    expect(isInArc(o, 0, Math.PI / 2, { x: 1, z: Math.tan(half + 0.05) })).toBe(false);
    expect(isInArc(o, 0, Math.PI / 2, { x: -1, z: 0 })).toBe(false);
  });
});

describe('circle vs AABB', () => {
  const box = { minX: 0, minZ: 0, maxX: 2, maxZ: 2 };
  it('returns null without overlap', () => {
    expect(resolveCircleAabb({ x: -1, z: 1 }, 0.45, box)).toBeNull();
  });
  it('pushes out along the contact normal', () => {
    const out = resolveCircleAabb({ x: -0.2, z: 1 }, 0.45, box);
    expect(out).not.toBeNull();
    expect(out?.x).toBeCloseTo(-0.45);
    expect(out?.z).toBeCloseTo(1);
  });
  it('handles a center inside the box', () => {
    const out = resolveCircleAabb({ x: 1.9, z: 1 }, 0.45, box);
    expect(out?.x).toBeCloseTo(2.45);
  });
});

describe('circle vs circle', () => {
  it('pushes apart to touching distance', () => {
    const out = resolveCircleCircle({ x: 0.5, z: 0 }, 0.45, { x: 0, z: 0, r: 1 });
    expect(out?.x).toBeCloseTo(1.45);
  });
});

describe('segment tests', () => {
  const box = { minX: 4, minZ: -1, maxX: 6, maxZ: 1 };
  it('segment hits box at the entry face', () => {
    expect(segmentAabb({ x: 0, z: 0 }, { x: 10, z: 0 }, box)).toBeCloseTo(0.4);
  });
  it('segment misses box', () => {
    expect(segmentAabb({ x: 0, z: 2 }, { x: 10, z: 2 }, box)).toBeNull();
    expect(segmentAabb({ x: 0, z: 0 }, { x: 3, z: 0 }, box)).toBeNull();
  });
  it('axis-parallel segment inside slab works', () => {
    expect(segmentAabb({ x: 5, z: -5 }, { x: 5, z: 5 }, box)).toBeCloseTo(0.4);
  });
  it('segment vs circle', () => {
    expect(segmentCircle({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 5, z: 0, r: 1 })).toBeCloseTo(0.4);
    expect(segmentCircle({ x: 0, z: 3 }, { x: 10, z: 3 }, { x: 5, z: 0, r: 1 })).toBeNull();
  });
});
