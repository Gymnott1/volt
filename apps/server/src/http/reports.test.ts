import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TokenService } from '../auth/jwt.js';
import { REPORTS_PER_HOUR, reportsRouter, type ReportStore } from './reports.js';

const tokens = new TokenService('test-secret-test-secret-test-secret-1234');
const saved: Parameters<ReportStore['create']>[0][] = [];
const store: ReportStore = {
  countSince: async (id) => saved.filter((r) => r.reporterId === id).length,
  create: async (r) => {
    saved.push(r);
    return { id: `rep-${saved.length}-0000000000` };
  },
};

let base = '';
let server: ReturnType<express.Express['listen']>;
beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', reportsRouter(store, tokens));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

async function post(
  body: unknown,
  token?: string,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('POST /api/reports', () => {
  it('saves a bug report without an account and returns a short reference', async () => {
    const r = await post({ kind: 'bug', message: 'The minimap froze after I respawned.' });
    expect(r.status).toBe(201);
    expect(r.json.ref).toBe('rep-1-00');
    expect(saved[0]).toMatchObject({ kind: 'bug', reporterId: null });
  });

  it('takes the reporter only from a valid token', async () => {
    const t = await tokens.sign('11111111-1111-4111-8111-111111111111', 'Tester', true);
    await post({ kind: 'feature', message: 'Please add a replay of the last kill.' }, t);
    expect(saved.at(-1)?.reporterId).toBe('11111111-1111-4111-8111-111111111111');
    await post({ kind: 'feature', message: 'Another idea with a forged token.' }, 'forged.token.here');
    expect(saved.at(-1)?.reporterId).toBeNull();
  });

  it('validates input: kinds, length, control characters, unknown fields, cheat needs a name', async () => {
    expect((await post({ kind: 'spam', message: 'hello there world' })).status).toBe(400);
    expect((await post({ kind: 'bug', message: 'short' })).status).toBe(400);
    expect((await post({ kind: 'bug', message: 'x'.repeat(1001) })).status).toBe(400);
    expect((await post({ kind: 'bug', message: 'valid message here', score: 9999 })).status).toBe(400);
    expect((await post({ kind: 'cheat', message: 'He moves through walls all the time' })).status).toBe(400);
    const ok = await post({
      kind: 'cheat',
      message: 'He moves through walls all the time',
      suspect: 'Speedy_1',
    });
    expect(ok.status).toBe(201);
    await post({ kind: 'bug', message: 'Bell\u0007 and\u0000 nulls are stripped' });
    expect(saved.at(-1)?.message).toBe('Bell and nulls are stripped');
  });

  it('limits reports per account per hour', async () => {
    const t = await tokens.sign('22222222-2222-4222-8222-222222222222', 'Chatty', true);
    let last = 0;
    for (let i = 0; i <= REPORTS_PER_HOUR; i += 1)
      last = (await post({ kind: 'other', message: `Report number ${i} here` }, t)).status;
    expect(last).toBe(429);
  });
});
