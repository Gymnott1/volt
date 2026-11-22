/**
 * Batched, async stats writer. Game code only enqueues; a timer flushes everything in one
 * transaction so DB latency never blocks the simulation tick. Bots are never written.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { log } from '../logger.js';

interface PlayerDelta {
  kills: number;
  deaths: number;
  coins: number;
  best: number;
}

interface SessionUpdate {
  peakScore: number;
  kills: number;
  deaths: number;
  ended: boolean;
}

interface KillRow {
  killerId: string;
  victimId: string;
  weapon: string;
  pointsTaken: number;
}

interface FlagRow {
  playerId: string;
  type: string;
  details: Prisma.InputJsonValue;
}

export interface StatsSink {
  startSession(accountId: string, roomId: string): string;
  updateSession(sessionId: string, u: SessionUpdate): void;
  addPlayerDelta(accountId: string, d: Partial<PlayerDelta>): void;
  recordKill(row: KillRow): void;
  flag(row: FlagRow): void;
}

export class StatsWriter implements StatsSink {
  private sessionsToCreate: { id: string; playerId: string; roomId: string }[] = [];
  private sessionUpdates = new Map<string, SessionUpdate>();
  private playerDeltas = new Map<string, PlayerDelta>();
  private kills: KillRow[] = [];
  private flags: FlagRow[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly intervalMs = 2000,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), this.intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }

  startSession(accountId: string, roomId: string): string {
    const id = randomUUID();
    this.sessionsToCreate.push({ id, playerId: accountId, roomId });
    return id;
  }

  updateSession(sessionId: string, u: SessionUpdate): void {
    const prev = this.sessionUpdates.get(sessionId);
    this.sessionUpdates.set(sessionId, { ...u, ended: u.ended || (prev?.ended ?? false) });
  }

  addPlayerDelta(accountId: string, d: Partial<PlayerDelta>): void {
    const cur = this.playerDeltas.get(accountId) ?? { kills: 0, deaths: 0, coins: 0, best: 0 };
    cur.kills += d.kills ?? 0;
    cur.deaths += d.deaths ?? 0;
    cur.coins += d.coins ?? 0;
    cur.best = Math.max(cur.best, d.best ?? 0);
    this.playerDeltas.set(accountId, cur);
  }

  recordKill(row: KillRow): void {
    this.kills.push(row);
  }

  flag(row: FlagRow): void {
    this.flags.push(row);
  }

  get pending(): number {
    return (
      this.sessionsToCreate.length +
      this.sessionUpdates.size +
      this.playerDeltas.size +
      this.kills.length +
      this.flags.length
    );
  }

  /** Writes everything queued so far. Concurrent calls share one in-flight flush. */
  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;
    }
    if (this.pending === 0) return;
    const sessions = this.sessionsToCreate;
    const updates = this.sessionUpdates;
    const deltas = this.playerDeltas;
    const kills = this.kills;
    const flags = this.flags;
    this.sessionsToCreate = [];
    this.sessionUpdates = new Map();
    this.playerDeltas = new Map();
    this.kills = [];
    this.flags = [];

    const now = new Date();
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (sessions.length > 0) ops.push(this.prisma.session.createMany({ data: sessions }));
    for (const [id, u] of updates) {
      ops.push(
        this.prisma.session.updateMany({
          where: { id },
          data: {
            peakScore: u.peakScore,
            kills: u.kills,
            deaths: u.deaths,
            ...(u.ended ? { endedAt: now } : {}),
          },
        }),
      );
    }
    if (kills.length > 0) ops.push(this.prisma.killEvent.createMany({ data: kills }));
    for (const [id, d] of deltas) {
      ops.push(
        this.prisma.player.updateMany({
          where: { id },
          data: {
            totalKills: { increment: d.kills },
            totalDeaths: { increment: d.deaths },
            totalCoins: { increment: d.coins },
            lastSeenAt: now,
          },
        }),
      );
      if (d.best > 0) {
        ops.push(
          this.prisma.player.updateMany({
            where: { id, bestScore: { lt: d.best } },
            data: { bestScore: d.best },
          }),
        );
      }
    }
    if (flags.length > 0) ops.push(this.prisma.cheatFlag.createMany({ data: flags }));

    this.flushing = this.prisma
      .$transaction(ops)
      .then(() => undefined)
      .catch((err: unknown) => {
        log.error('stats flush failed', {
          error: err instanceof Error ? err.message : String(err),
          ops: ops.length,
        });
      })
      .finally(() => {
        this.flushing = null;
      });
    await this.flushing;
  }
}

/** No-op sink for tests. */
export class NullStatsSink implements StatsSink {
  startSession(): string {
    return randomUUID();
  }
  updateSession(): void {}
  addPlayerDelta(): void {}
  recordKill(): void {}
  flag(): void {}
}
