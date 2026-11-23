import { describe, expect, it } from 'vitest';
import { DAY_LENGTH, clockLabel, nightAmount, nightRangeScale, sunElevation, timeOfDay } from './dayNight.js';

describe('day / night cycle', () => {
  it('wraps once per DAY_LENGTH and stays in [0, 1)', () => {
    const a = timeOfDay(0);
    const b = timeOfDay(DAY_LENGTH * 1000);
    expect(b).toBeCloseTo(a, 6);
    for (let ms = 0; ms < DAY_LENGTH * 1000; ms += 37_000) {
      const t = timeOfDay(ms);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(1);
    }
  });
  it('noon is day, midnight is night, dusk is in between', () => {
    expect(sunElevation(0.5)).toBeCloseTo(1);
    expect(nightAmount(0.5)).toBe(0);
    expect(nightAmount(0)).toBe(1);
    const dusk = nightAmount(0.8);
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
  });
  it('night is a minority of the day', () => {
    let night = 0;
    const n = 1000;
    for (let i = 0; i < n; i += 1) night += nightAmount(i / n);
    expect(night / n).toBeLessThan(0.4);
  });
  it('stealth ranges shrink at night only', () => {
    expect(nightRangeScale(0.5)).toBe(1);
    expect(nightRangeScale(0)).toBeCloseTo(0.65);
  });
  it('formats the clock', () => {
    expect(clockLabel(0)).toBe('00:00');
    expect(clockLabel(0.5)).toBe('12:00');
    expect(clockLabel(0.75 + 1 / 1440)).toBe('18:01');
  });
});
