import { describe, expect, it } from 'vitest';
import { TokenService, bearerToken } from './jwt.js';

const secret = 'x'.repeat(48);
const id = '6f1c2a5e-8d1b-4c3a-9f2e-1a2b3c4d5e6f';

describe('TokenService', () => {
  it('round-trips a signed token', async () => {
    const svc = new TokenService(secret);
    const token = await svc.sign(id, 'Player_1');
    expect(await svc.verify(token)).toMatchObject({ sub: id, name: 'Player_1' });
  });
  it('rejects tokens signed with another secret', async () => {
    const token = await new TokenService('y'.repeat(48)).sign(id, 'Player_1');
    expect(await new TokenService(secret).verify(token)).toBeNull();
  });
  it('rejects tampered tokens', async () => {
    const svc = new TokenService(secret);
    const token = await svc.sign(id, 'Player_1');
    const [h, p, s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: id, name: 'Admin' })).toString('base64url');
    expect(await svc.verify(`${h}.${forged}.${s}`)).toBeNull();
    expect(p).toBeDefined();
  });
  it('rejects garbage', async () => {
    expect(await new TokenService(secret).verify('not-a-token')).toBeNull();
  });
});

describe('bearerToken', () => {
  it('extracts bearer tokens', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });
});
