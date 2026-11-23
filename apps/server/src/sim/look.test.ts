import { isValidPaint, packPaint, ACCENT_COLORS, SKIN_COUNT } from '@street-arena/shared';
import { describe, expect, it } from 'vitest';
import { TokenService } from '../auth/jwt.js';
import { World } from './World.js';

describe('character look', () => {
  it('keeps the chosen look and wraps out-of-range values', () => {
    const w = new World({ rand: () => 0.5 });
    const a = w.addPlayer({ id: 'a', accountId: null, name: 'A', isBot: false, skin: 3, accent: 5 });
    expect([a.skin, a.accent]).toEqual([3, 5]);
    const b = w.addPlayer({
      id: 'b',
      accountId: null,
      name: 'B',
      isBot: false,
      skin: SKIN_COUNT + 2,
      accent: 99,
    });
    expect(b.skin).toBe(2);
    expect(b.accent).toBe(99 % ACCENT_COLORS.length);
  });
  it('picks a random look when none was chosen (bots, old tokens)', () => {
    const w = new World({ rand: () => 0.99 });
    const p = w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: true });
    expect(p.skin).toBe(SKIN_COUNT - 1);
    expect(p.accent).toBe(ACCENT_COLORS.length - 1);
  });
  it('rides in the session token', async () => {
    const svc = new TokenService('x'.repeat(48));
    const token = await svc.sign('5f0e7f43-6a52-4a0c-9d4b-2b6f8f1a9c11', 'Neo', true, { skin: 4, accent: 2 });
    const claims = await svc.verify(token);
    expect(claims?.sk).toBe(4);
    expect(claims?.ac).toBe(2);
  });

  it('keeps a valid appearance, drops an invalid one, and gives bots a random look', () => {
    const w = new World({ rand: () => 0.42 });
    const paint = packPaint({ tone: 3, hair: 2, top: 5, bottom: 1 });
    expect(w.addPlayer({ id: 'p', accountId: null, name: 'P', isBot: false, paint }).paint).toBe(paint);
    expect(w.addPlayer({ id: 'q', accountId: null, name: 'Q', isBot: false, paint: 0xffff }).paint).toBe(0);
    const bot = w.addPlayer({ id: 'b', accountId: null, name: 'B', isBot: true });
    expect(isValidPaint(bot.paint)).toBe(true);
  });
});
