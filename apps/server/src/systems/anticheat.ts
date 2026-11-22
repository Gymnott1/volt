/** Anti-cheat primitives (spec §6). Pure and time-injected so they are unit-testable. */
import {
  INPUT_RATE_BURST,
  INPUT_RATE_LIMIT,
  INVALID_MESSAGE_WINDOW_MS,
  INVALID_MESSAGES_TO_KICK,
  KILL_RATE_FLAG_COUNT,
  KILL_RATE_FLAG_WINDOW_MS,
  MAX_CONNECTIONS_PER_IP,
  RATE_VIOLATION_WINDOW_MS,
  RATE_VIOLATIONS_TO_KICK,
} from '@street-arena/shared';

/** Classic token bucket: `capacity` burst, refilled at `ratePerSec`. */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly ratePerSec: number,
    private readonly capacity: number,
    now: number,
  ) {
    this.tokens = capacity;
    this.last = now;
  }

  /** Consumes one token. Returns false when the bucket is empty (message must be dropped). */
  take(now: number): boolean {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.last = now;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.ratePerSec);
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }
}

/** Counts events in a sliding time window. */
export class SlidingWindowCounter {
  private times: number[] = [];

  constructor(private readonly windowMs: number) {}

  add(now: number): number {
    this.times.push(now);
    return this.count(now);
  }

  count(now: number): number {
    const cutoff = now - this.windowMs;
    while (this.times.length > 0 && (this.times[0] ?? 0) <= cutoff) this.times.shift();
    return this.times.length;
  }
}

export type GuardVerdict = 'ok' | 'drop' | 'kick';

/**
 * Per-client message guard.
 * - Rate: 30 msgs/s, burst 45. A "violation" is a 1-second episode in which messages were dropped
 *   (so one network hiccup that delivers a burst counts once). 3 violations within 10 s → kick.
 * - Validity: 5 invalid payloads within 10 s → kick.
 */
export class MessageGuard {
  private readonly bucket: TokenBucket;
  private readonly rateViolations = new SlidingWindowCounter(RATE_VIOLATION_WINDOW_MS);
  private readonly invalid = new SlidingWindowCounter(INVALID_MESSAGE_WINDOW_MS);
  private lastViolationAt = Number.NEGATIVE_INFINITY;

  constructor(now: number, ratePerSec = INPUT_RATE_LIMIT, burst = INPUT_RATE_BURST) {
    this.bucket = new TokenBucket(ratePerSec, burst, now);
  }

  onMessage(now: number): GuardVerdict {
    if (this.bucket.take(now)) return 'ok';
    if (now - this.lastViolationAt >= 1000) {
      this.lastViolationAt = now;
      if (this.rateViolations.add(now) >= RATE_VIOLATIONS_TO_KICK) return 'kick';
    }
    return 'drop';
  }

  onInvalid(now: number): GuardVerdict {
    return this.invalid.add(now) >= INVALID_MESSAGES_TO_KICK ? 'kick' : 'drop';
  }
}

/** Tracks concurrent connections per IP across all rooms of this process. */
export class IpConnectionTracker {
  private readonly counts = new Map<string, number>();

  constructor(private readonly max = MAX_CONNECTIONS_PER_IP) {}

  canConnect(ip: string): boolean {
    return (this.counts.get(ip) ?? 0) < this.max;
  }

  /** Returns false (and does not count) when the IP is at the limit. */
  acquire(ip: string): boolean {
    const n = this.counts.get(ip) ?? 0;
    if (n >= this.max) return false;
    this.counts.set(ip, n + 1);
    return true;
  }

  release(ip: string): void {
    const n = this.counts.get(ip) ?? 0;
    if (n <= 1) this.counts.delete(ip);
    else this.counts.set(ip, n - 1);
  }

  count(ip: string): number {
    return this.counts.get(ip) ?? 0;
  }
}

export const ipConnections = new IpConnectionTracker();

/** Flags statistically absurd kill rates (> 10 kills / 30 s). Returns true once per window breach. */
export class KillRateMonitor {
  private readonly window = new SlidingWindowCounter(KILL_RATE_FLAG_WINDOW_MS);
  private flaggedAt = Number.NEGATIVE_INFINITY;

  onKill(now: number): boolean {
    const n = this.window.add(now);
    if (n > KILL_RATE_FLAG_COUNT && now - this.flaggedAt > KILL_RATE_FLAG_WINDOW_MS) {
      this.flaggedAt = now;
      return true;
    }
    return false;
  }
}
