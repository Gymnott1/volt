import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { RttTracker } from './rtt.js';

class FakeSocket extends EventEmitter {
  readyState = 1;
  lastPing: Buffer | null = null;
  ping(data?: Buffer): void {
    this.lastPing = data ?? null;
  }
}

describe('RttTracker', () => {
  it('measures RTT from echoed ping nonces', async () => {
    const s = new FakeSocket();
    const t = new RttTracker(s);
    t.ping(Date.now() - 40);
    s.emit('pong', s.lastPing);
    expect(t.rttMs).toBeGreaterThanOrEqual(39);
    expect(t.rttMs).toBeLessThan(200);
  });
  it('ignores forged or heartbeat pongs', () => {
    const s = new FakeSocket();
    const t = new RttTracker(s);
    t.ping(Date.now() - 1000);
    s.emit('pong', Buffer.from('forged'));
    s.emit('pong', Buffer.alloc(0));
    expect(t.rttMs).toBe(0);
  });
  it('rejects absurd samples', () => {
    const t = new RttTracker(new FakeSocket());
    t.record(-5);
    t.record(99_999);
    expect(t.rttMs).toBe(0);
  });
});
