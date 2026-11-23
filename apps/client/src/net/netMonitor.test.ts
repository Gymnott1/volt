import { describe, expect, it } from 'vitest';
import { EXPECTED_UPDATES, NetMonitor, gradeOf } from './netMonitor';

function feed(m: NetMonitor, ping: number, start: number, seconds: number, rate = EXPECTED_UPDATES): number {
  let t = start;
  for (let i = 0; i < seconds * rate; i += 1) {
    t += 1000 / rate;
    m.addPatch(t);
    if (i % 10 === 0) m.addPing(ping);
  }
  return t;
}

describe('connection quality', () => {
  it('a fast steady connection is excellent', () => {
    const m = new NetMonitor();
    const t = feed(m, 35, 1000, 3);
    const s = m.snapshot(t);
    expect(s.grade).toBe('excellent');
    expect(s.updatesPerSec).toBeGreaterThanOrEqual(EXPECTED_UPDATES - 1);
    expect(s.ping).toBeCloseTo(35);
  });
  it('high ping or missing updates are poor', () => {
    const m = new NetMonitor();
    const t = feed(m, 320, 1000, 3);
    expect(m.snapshot(t).grade).toBe('poor');
    const slow = new NetMonitor();
    const t2 = feed(slow, 40, 1000, 3, 8);
    expect(slow.snapshot(t2).grade).toBe('poor');
  });
  it('counts stalls and reports offline after silence or when the browser is offline', () => {
    const m = new NetMonitor();
    let t = feed(m, 40, 1000, 2);
    t += 900; // a stall
    m.addPatch(t);
    t = feed(m, 40, t, 1);
    expect(m.snapshot(t).stalls).toBe(1);
    expect(m.snapshot(t + 5000).grade).toBe('offline');
    m.online = false;
    expect(m.snapshot(t).grade).toBe('offline');
  });
  it('jitter counts against the grade', () => {
    expect(gradeOf({ ping: 40, jitter: 120, updatesPerSec: 20, stalls: 0, fps: 60, online: true })).toBe(
      'poor',
    );
  });
});
