import { describe, expect, it, vi } from 'vitest';
import { defaultPreset, FpsWatch, QUALITY } from './quality';

describe('graphics presets', () => {
  it('picks Low for touch devices and integrated / software GPUs', () => {
    expect(defaultPreset(false, 'NVIDIA GeForce RTX 3060')).toBe('low');
    expect(defaultPreset(true, 'ANGLE (Intel, Mesa Intel(R) UHD Graphics (CML GT2), OpenGL 4.6)')).toBe(
      'low',
    );
    expect(defaultPreset(true, 'Google SwiftShader')).toBe('low');
    expect(defaultPreset(true, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)')).toBe('high');
    expect(defaultPreset(true, 'Intel(R) Iris(R) Xe Graphics')).toBe('medium');
    expect(defaultPreset(true, '')).toBe('medium');
  });

  it('get cheaper from High to Low', () => {
    expect(QUALITY.low.pixelRatio).toBeLessThan(QUALITY.medium.pixelRatio);
    expect(QUALITY.low.shadows).toBe(false);
    expect(QUALITY.low.lod).toBeGreaterThan(QUALITY.high.lod);
    expect(QUALITY.high.shadowMapSize).toBeGreaterThan(QUALITY.medium.shadowMapSize);
  });
});

describe('FpsWatch', () => {
  const run = (w: FpsWatch, fps: number, ms: number, from = 0): number => {
    let t = from;
    for (; t < from + ms; t += 1000 / fps) w.frame(t);
    return t;
  };

  it('fires once when the game stays slow after the warm-up', () => {
    const w = new FpsWatch(26, 1000, 2000);
    const slow = vi.fn();
    w.onSlow = slow;
    run(w, 15, 10_000);
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('stays quiet at a good frame rate and ignores the warm-up', () => {
    const w = new FpsWatch(26, 3000, 2000);
    const slow = vi.fn();
    w.onSlow = slow;
    const t = run(w, 5, 2900); // slow loading frames during warm-up
    run(w, 60, 10_000, t);
    expect(slow).not.toHaveBeenCalled();
  });
});
