import { describe, expect, it } from 'vitest';
import { MIN_AGE, ageOn, checkAge } from './age.js';

const today = new Date(Date.UTC(2026, 10, 22)); // 22 Nov 2026

describe('age gate (one international rating)', () => {
  it('the minimum age is 15 everywhere', () => {
    expect(MIN_AGE).toBe(15);
  });
  it('computes ages around birthdays', () => {
    expect(ageOn('2008-11-22', today)).toBe(18);
    expect(ageOn('2008-11-23', today)).toBe(17);
    expect(ageOn('2011-11-22', today)).toBe(15);
  });
  it('rejects invalid and future dates', () => {
    expect(ageOn('2010-02-30', today)).toBeNull();
    expect(ageOn('2030-01-01', today)).toBeNull();
    expect(ageOn('22/11/2000', today)).toBeNull();
    expect(checkAge('2010-02-30', today)).toEqual({ ok: false, reason: 'invalid', minAge: 15 });
  });
  it('15 on their birthday is allowed, a day younger is not', () => {
    expect(checkAge('2011-11-22', today).ok).toBe(true);
    expect(checkAge('2011-11-23', today)).toEqual({ ok: false, reason: 'too_young', minAge: 15 });
  });
});
