/**
 * Connection quality for the player: ping (from input acks), jitter, how many server updates
 * arrive per second (20 expected), stalls (gaps in updates), render FPS, plus what the browser
 * knows (online / offline, connection type, downlink). Pure bookkeeping — easy to unit-test.
 */
export type NetGrade = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';

export interface NetSnapshot {
  grade: NetGrade;
  /** Smoothed round trip (ms), or null before the first sample. */
  ping: number | null;
  /** Average change between consecutive pings (ms). */
  jitter: number;
  /** Server state updates received per second (the server sends 20). */
  updatesPerSec: number;
  /** Gaps of more than STALL_MS between updates during the last minute. */
  stalls: number;
  fps: number;
  online: boolean;
}

/** Expected server update rate (Hz). */
export const EXPECTED_UPDATES = 20;
const STALL_MS = 400;
const WINDOW_MS = 1000;
const STALL_WINDOW_MS = 60_000;

export class NetMonitor {
  private ping: number | null = null;
  private lastPing: number | null = null;
  private jitter = 0;
  private patches: number[] = [];
  private lastPatch = 0;
  private stalls: number[] = [];
  private frames: number[] = [];
  online = true;

  addPing(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.ping = this.ping === null ? ms : this.ping * 0.8 + ms * 0.2;
    if (this.lastPing !== null) this.jitter = this.jitter * 0.8 + Math.abs(ms - this.lastPing) * 0.2;
    this.lastPing = ms;
  }

  addPatch(now: number): void {
    if (this.lastPatch > 0 && now - this.lastPatch > STALL_MS) this.stalls.push(now);
    this.lastPatch = now;
    this.patches.push(now);
  }

  addFrame(now: number): void {
    this.frames.push(now);
  }

  private trim(now: number): void {
    while (this.patches.length > 0 && (this.patches[0] ?? 0) < now - WINDOW_MS) this.patches.shift();
    while (this.frames.length > 0 && (this.frames[0] ?? 0) < now - WINDOW_MS) this.frames.shift();
    while (this.stalls.length > 0 && (this.stalls[0] ?? 0) < now - STALL_WINDOW_MS) this.stalls.shift();
  }

  snapshot(now: number): NetSnapshot {
    this.trim(now);
    const updatesPerSec = this.patches.length;
    const silentFor = this.lastPatch > 0 ? now - this.lastPatch : 0;
    const snap: Omit<NetSnapshot, 'grade'> = {
      ping: this.ping,
      jitter: this.jitter,
      updatesPerSec,
      stalls: this.stalls.length,
      fps: this.frames.length,
      online: this.online,
    };
    return { ...snap, grade: gradeOf(snap, silentFor) };
  }
}

/** Overall quality from the numbers (worst factor wins). */
export function gradeOf(s: Omit<NetSnapshot, 'grade'>, silentForMs = 0): NetGrade {
  if (!s.online || silentForMs > 3000) return 'offline';
  const ping = s.ping ?? 0;
  const score = Math.max(
    ping < 60 ? 0 : ping < 120 ? 1 : ping < 220 ? 2 : 3,
    s.jitter < 15 ? 0 : s.jitter < 40 ? 1 : s.jitter < 90 ? 2 : 3,
    s.updatesPerSec >= EXPECTED_UPDATES * 0.85 ? 0 : s.updatesPerSec >= EXPECTED_UPDATES * 0.6 ? 2 : 3,
    s.stalls < 2 ? 0 : s.stalls < 6 ? 1 : 2,
  );
  return (['excellent', 'good', 'fair', 'poor'] as const)[score] ?? 'poor';
}

/** What the browser reports about the network (Chrome / Android), if anything. */
export function browserConnection(): string | null {
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
  };
  const c = nav.connection;
  if (!c) return null;
  const parts: string[] = [];
  if (c.effectiveType) parts.push(c.effectiveType.toUpperCase());
  if (typeof c.downlink === 'number' && c.downlink > 0) parts.push(`~${c.downlink} Mbps`);
  if (c.saveData) parts.push('data saver');
  return parts.length > 0 ? parts.join(' · ') : null;
}
