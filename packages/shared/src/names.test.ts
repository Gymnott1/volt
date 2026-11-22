import { describe, expect, it } from 'vitest';
import { validateName } from './names.js';
import { InputMessageSchema } from './protocol.js';

describe('validateName', () => {
  it('accepts valid names and trims them', () => {
    expect(validateName('  Street_King 9 ')).toEqual({ ok: true, name: 'Street_King 9' });
  });
  it('rejects short / long / bad chars', () => {
    expect(validateName('ab')).toEqual({ ok: false, error: 'too_short' });
    expect(validateName('a'.repeat(17))).toEqual({ ok: false, error: 'too_long' });
    expect(validateName('<script>')).toEqual({ ok: false, error: 'invalid_chars' });
    expect(validateName('héllo')).toEqual({ ok: false, error: 'invalid_chars' });
  });
  it('rejects obfuscated profanity', () => {
    expect(validateName('sh1t_head')).toEqual({ ok: false, error: 'profanity' });
  });
});

describe('InputMessageSchema', () => {
  const good = { seq: 1, moveX: 0, moveZ: 1, aim: 0.5, attack: false, interact: false, reload: false };
  it('accepts a valid input', () => {
    expect(InputMessageSchema.safeParse(good).success).toBe(true);
  });
  it('rejects extra fields (e.g. a smuggled position)', () => {
    expect(InputMessageSchema.safeParse({ ...good, x: 10 }).success).toBe(false);
  });
  it('rejects wrong types and non-finite numbers', () => {
    expect(InputMessageSchema.safeParse({ ...good, attack: 'yes' }).success).toBe(false);
    expect(InputMessageSchema.safeParse({ ...good, moveX: Number.NaN }).success).toBe(false);
    expect(InputMessageSchema.safeParse({ ...good, seq: -1 }).success).toBe(false);
    expect(InputMessageSchema.safeParse(null).success).toBe(false);
  });
});
