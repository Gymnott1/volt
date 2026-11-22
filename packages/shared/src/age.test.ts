import { describe, expect, it } from 'vitest';
import { ageOn, checkAge, minAgeFor } from './age.js';

const today = new Date(Date.UTC(2026, 10, 22)); // 22 Nov 2026

describe('age gate', () => {
  it('Kenya requires 18, everywhere else 15', () => {
    expect(minAgeFor('KE')).toBe(18);
    expect(minAgeFor('ke')).toBe(18);
    expect(minAgeFor('US')).toBe(15);
    expect(minAgeFor('DE')).toBe(15);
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
  });
  it('a 16-year-old may play in Germany but not in Kenya', () => {
    expect(checkAge('2010-06-01', ['DE'], today).ok).toBe(true);
    expect(checkAge('2010-06-01', ['KE'], today)).toEqual({ ok: false, reason: 'too_young', minAge: 18 });
  });
  it('uses the strictest rule when declared and detected countries differ', () => {
    expect(checkAge('2010-06-01', ['DE', 'KE'], today).ok).toBe(false);
  });
  it('under 15 is rejected everywhere', () => {
    expect(checkAge('2013-01-01', ['US'], today).ok).toBe(false);
  });
});
