/**
 * Server-measured round-trip time for lag compensation, using WebSocket ping frames.
 * Browsers answer ping frames automatically at the protocol level, so the client still sends
 * nothing but inputs. Each ping carries a random nonce; a pong is only accepted if it echoes the
 * outstanding nonce, so a client can't forge a lower RTT (only delay pongs — and the rewind is
 * capped at LAG_COMP_MAX_REWIND_MS anyway).
 */
import { randomBytes } from 'node:crypto';
import type { EventEmitter } from 'node:events';

interface PingableSocket extends EventEmitter {
  ping(data?: Buffer): void;
  readyState: number;
}

function isPingable(ref: EventEmitter): ref is PingableSocket {
  return typeof (ref as { ping?: unknown }).ping === 'function';
}

const OPEN = 1;

export class RttTracker {
  private nonce: string | null = null;
  private sentAt = 0;
  private ema: number | null = null;
  private readonly socket: PingableSocket | null;

  constructor(ref: EventEmitter) {
    this.socket = isPingable(ref) ? ref : null;
    this.socket?.on('pong', this.onPong);
  }

  /** Sends a ping (call every ~2 s). */
  ping(now: number): void {
    const s = this.socket;
    if (!s || s.readyState !== OPEN) return;
    this.nonce = randomBytes(6).toString('hex');
    this.sentAt = now;
    s.ping(Buffer.from(this.nonce));
  }

  private readonly onPong = (data: Buffer): void => {
    if (!this.nonce || data.toString() !== this.nonce) return; // heartbeat pong or forged
    this.nonce = null;
    this.record(Date.now() - this.sentAt);
  };

  /** Exposed for tests. */
  record(sample: number): void {
    if (!Number.isFinite(sample) || sample < 0 || sample > 5000) return;
    this.ema = this.ema === null ? sample : this.ema * 0.8 + sample * 0.2;
  }

  get rttMs(): number {
    return this.ema ?? 0;
  }

  dispose(): void {
    this.socket?.off('pong', this.onPong);
  }
}
