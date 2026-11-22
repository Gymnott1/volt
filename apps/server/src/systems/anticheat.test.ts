import { describe, expect, it } from 'vitest';
import { IpConnectionTracker, KillRateMonitor, MessageGuard, TokenBucket } from './anticheat.js';

describe('TokenBucket', () => {
  it('allows the burst then refills at the rate', () => {
    const b = new TokenBucket(30, 45, 0);
    let ok = 0;
    for (let i = 0; i < 100; i += 1) if (b.take(0)) ok += 1;
    expect(ok).toBe(45);
    expect(b.take(1000 / 30 + 1)).toBe(true);
    expect(b.take(1000 / 30 + 1)).toBe(false);
  });
});

describe('MessageGuard (rate limiter)', () => {
  it('lets a well-behaved 20 Hz client through forever', () => {
    const g = new MessageGuard(0);
    for (let t = 0; t < 60_000; t += 50) expect(g.onMessage(t)).toBe('ok');
  });

  it('accepts exactly 30/s sustained', () => {
    const g = new MessageGuard(0);
    for (let t = 0; t < 20_000; t += 1000 / 30) expect(g.onMessage(t)).toBe('ok');
  });

  it('drops excess messages and kicks after 3 violations within 10 s', () => {
    const g = new MessageGuard(0);
    const verdicts: string[] = [];
    // flood 100 msgs at t=0, t=1500, t=3000
    for (const t of [0, 1500, 3000]) for (let i = 0; i < 100; i += 1) verdicts.push(g.onMessage(t));
    expect(verdicts.filter((v) => v === 'ok').length).toBeLessThan(150);
    expect(verdicts).toContain('drop');
    expect(verdicts.indexOf('kick')).toBeGreaterThan(200); // only during the 3rd flood
  });

  it('a single network burst counts as one violation, not a kick', () => {
    const g = new MessageGuard(0);
    const verdicts: string[] = [];
    for (let i = 0; i < 200; i += 1) verdicts.push(g.onMessage(5000));
    expect(verdicts).not.toContain('kick');
  });

  it('violations spread over more than 10 s do not kick', () => {
    const g = new MessageGuard(0);
    const verdicts: string[] = [];
    for (const t of [0, 6000, 12_000, 18_000]) for (let i = 0; i < 100; i += 1) verdicts.push(g.onMessage(t));
    expect(verdicts).not.toContain('kick');
  });

  it('kicks after repeated invalid payloads', () => {
    const g = new MessageGuard(0);
    expect(g.onInvalid(0)).toBe('drop');
    expect(g.onInvalid(1)).toBe('drop');
    expect(g.onInvalid(2)).toBe('drop');
    expect(g.onInvalid(3)).toBe('drop');
    expect(g.onInvalid(4)).toBe('kick');
  });

  it('invalid payloads spaced out over time do not kick', () => {
    const g = new MessageGuard(0);
    for (let i = 0; i < 20; i += 1) expect(g.onInvalid(i * 3000)).toBe('drop');
  });
});

describe('IpConnectionTracker', () => {
  it('allows max 3 concurrent connections per IP', () => {
    const t = new IpConnectionTracker(3);
    expect(t.acquire('1.2.3.4')).toBe(true);
    expect(t.acquire('1.2.3.4')).toBe(true);
    expect(t.acquire('1.2.3.4')).toBe(true);
    expect(t.acquire('1.2.3.4')).toBe(false);
    expect(t.acquire('5.6.7.8')).toBe(true);
    t.release('1.2.3.4');
    expect(t.acquire('1.2.3.4')).toBe(true);
  });
});

describe('KillRateMonitor', () => {
  it('flags more than 10 kills in 30 s once', () => {
    const m = new KillRateMonitor();
    const flags = Array.from({ length: 15 }, (_, i) => m.onKill(i * 1000));
    expect(flags.filter(Boolean)).toHaveLength(1);
    expect(flags[10]).toBe(true);
  });
  it('does not flag a normal kill rate', () => {
    const m = new KillRateMonitor();
    for (let i = 0; i < 50; i += 1) expect(m.onKill(i * 4000)).toBe(false);
  });
});
