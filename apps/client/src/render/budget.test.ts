import { describe, expect, it } from 'vitest';
import { assetOverBudget, gpuTextureBytes, overBudget, RENDER_BUDGET } from './budget';
import { carPartOfSwatch } from './cars';
import { blobFor } from './contactShadows';

describe('render budget', () => {
  it('flags only the lines that are over', () => {
    expect(overBudget({ triangles: 300_000, drawCalls: 120, textureMB: 150 })).toEqual([]);
    const over = overBudget({ triangles: RENDER_BUDGET.triangles + 1, drawCalls: 201, textureMB: 401 });
    expect(over).toHaveLength(3);
  });

  it('checks optimised assets against their kind', () => {
    expect(
      assetOverBudget('vehicle', { triangles: 29_000, textureBytes: 10 * 2 ** 20, bytes: 2 ** 20 }),
    ).toEqual([]);
    expect(assetOverBudget('vehicle', { triangles: 31_000, textureBytes: 0, bytes: 0 })[0]).toMatch(
      /triangles/,
    );
    expect(assetOverBudget('heroVehicle', { triangles: 31_000, textureBytes: 0, bytes: 0 })).toEqual([]);
  });

  it('estimates GPU texture memory (compressed ≈ 1 B/px, RGBA8 = 4 B/px, +⅓ for mipmaps)', () => {
    expect(gpuTextureBytes(1024, 1024, false, false)).toBe(4 * 2 ** 20);
    expect(gpuTextureBytes(1024, 1024, true)).toBe(Math.round((2 ** 20 * 4) / 3));
  });
});

describe('car parts from the Kenney atlas', () => {
  it('maps the measured swatches', () => {
    expect(carPartOfSwatch(0, 3)).toBe('glass');
    expect(carPartOfSwatch(1, 3)).toBe('head');
    expect(carPartOfSwatch(2, 3)).toBe('tail');
    expect(carPartOfSwatch(2, 2)).toBe('rubber');
    expect(carPartOfSwatch(5, 2)).toBe('chrome');
    expect(carPartOfSwatch(6, 1)).toBe('paint');
  });
});

describe('character contact shadows', () => {
  it('grow and fade while in the air', () => {
    const ground = blobFor(0);
    const air = blobFor(1.2);
    expect(air.size).toBeGreaterThan(ground.size);
    expect(air.opacity).toBeLessThan(ground.opacity);
  });
});
