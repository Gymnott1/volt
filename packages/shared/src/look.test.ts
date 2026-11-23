import { describe, expect, it } from 'vitest';
import { isValidPaint, NO_PAINT, packPaint, randomPaint, unpackPaint } from './look.js';

describe('character paint', () => {
  it('packs and unpacks every slot', () => {
    const p = { tone: 6, hair: 8, top: 12, bottom: 1 };
    expect(unpackPaint(packPaint(p))).toEqual(p);
    expect(packPaint(NO_PAINT)).toBe(0);
  });

  it('rejects values outside the palettes', () => {
    expect(isValidPaint(packPaint({ tone: 7, hair: 0, top: 0, bottom: 0 }))).toBe(false);
    expect(isValidPaint(packPaint({ tone: 0, hair: 0, top: 13, bottom: 0 }))).toBe(false);
    expect(isValidPaint(-1)).toBe(false);
    expect(isValidPaint(0x10000)).toBe(false);
    expect(unpackPaint(packPaint({ tone: 9, hair: 2, top: 15, bottom: 3 }))).toEqual({
      tone: 0,
      hair: 2,
      top: 0,
      bottom: 3,
    });
  });

  it('random looks are always valid', () => {
    let s = 1;
    const rand = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i += 1) expect(isValidPaint(randomPaint(rand))).toBe(true);
  });
});
