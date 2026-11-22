import { describe, expect, it } from 'vitest';
import { resolveClientIp } from './clientIp.js';

describe('resolveClientIp', () => {
  it('uses the socket address when no proxy is trusted (XFF is ignored)', () => {
    expect(resolveClientIp('::ffff:10.0.0.5', { 'x-forwarded-for': '1.2.3.4' }, 0)).toBe('10.0.0.5');
  });
  it('behind one proxy, uses the last XFF hop', () => {
    expect(resolveClientIp('172.16.0.1', { 'x-forwarded-for': '203.0.113.9' }, 1)).toBe('203.0.113.9');
  });
  it('a spoofed XFF prefix cannot change the result', () => {
    expect(resolveClientIp('172.16.0.1', { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, 1)).toBe(
      '203.0.113.9',
    );
  });
  it('two proxies', () => {
    expect(resolveClientIp('172.16.0.1', { 'x-forwarded-for': '6.6.6.6, 203.0.113.9, 10.1.1.1' }, 2)).toBe(
      '203.0.113.9',
    );
  });
  it('missing XFF falls back to the socket address', () => {
    expect(resolveClientIp('172.16.0.1', {}, 1)).toBe('172.16.0.1');
  });
});
