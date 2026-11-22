/**
 * The authoritative arena room. Clients may only send `input`; everything else is computed here.
 */
import { Room, ServerError, type AuthContext, type Client } from '@colyseus/core';
import type { PrismaClient } from '@prisma/client';
import {
  ClientMsg,
  InputMessageSchema,
  MAX_PLAYERS_PER_ROOM,
  ServerMsg,
  TICK_MS,
  type KickedEvent,
} from '@street-arena/shared';
import type { TokenService } from '../auth/jwt.js';
import type { StatsSink } from '../db/statsWriter.js';
import { log } from '../logger.js';
import { ArenaState } from '../schema/ArenaState.js';
import { syncState } from '../schema/sync.js';
import { World } from '../sim/World.js';
import { ipConnections, MessageGuard } from '../systems/anticheat.js';
import { roomMetrics } from './metrics.js';

export interface ArenaDeps {
  tokens: TokenService;
  prisma: PrismaClient;
  stats: StatsSink;
  allowedOrigins: string[];
}

export interface ArenaAuth {
  accountId: string;
  name: string;
  ip: string;
}

interface ClientData {
  guard: MessageGuard;
  sessionDbId: string;
}

let deps: ArenaDeps | null = null;

export function configureArena(d: ArenaDeps): void {
  deps = d;
}

function requireDeps(): ArenaDeps {
  if (!deps) throw new Error('ArenaRoom used before configureArena()');
  return deps;
}

function clientIp(context: AuthContext): string {
  const ip = Array.isArray(context.ip) ? context.ip[0] : context.ip;
  return ip ?? 'unknown';
}

/** WebSocket close codes (4000-4999 are application-defined). */
const CLOSE_KICKED = 4001;

export class ArenaRoom extends Room<ArenaState, unknown, ClientData, ArenaAuth> {
  override maxClients = MAX_PLAYERS_PER_ROOM;
  override autoDispose = true;

  private world = new World();
  private tickTimes: number[] = [];

  /** Runs at matchmaking time with the Bearer token from the HTTP request. */
  static override async onAuth(token: string, _options: unknown, context: AuthContext): Promise<ArenaAuth> {
    const d = requireDeps();
    const origin = context.headers.origin;
    if (origin && !d.allowedOrigins.includes(origin)) throw new ServerError(403, 'Origin not allowed.');

    const claims = token ? await d.tokens.verify(token) : null;
    if (!claims) throw new ServerError(401, 'Invalid session. Please rejoin.');

    const player = await d.prisma.player.findUnique({
      where: { id: claims.sub },
      select: { id: true, displayName: true, isBanned: true },
    });
    if (!player || player.isBanned) throw new ServerError(403, 'Account not allowed.');

    const ip = clientIp(context);
    if (!ipConnections.canConnect(ip)) throw new ServerError(429, 'Too many connections from your network.');

    return { accountId: player.id, name: player.displayName, ip };
  }

  override onCreate(): void {
    this.setState(new ArenaState());
    this.world.init();
    syncState(this.world, this.state);
    this.setPatchRate(TICK_MS);
    this.setSimulationInterval(() => this.tick(), TICK_MS);

    this.onMessage(ClientMsg.Input, (client, raw: unknown) => this.handleInput(client, raw));
    // Unknown message types are ignored (but still rate-limited).
    this.onMessage('*', (client) => this.guardMessage(client));

    roomMetrics.rooms.add(this);
    log.info('room created', { roomId: this.roomId });
  }

  override onJoin(client: Client<ClientData, ArenaAuth>, _options: unknown, auth?: ArenaAuth): void {
    if (!auth) throw new ServerError(401, 'Unauthorized.');
    if (!ipConnections.acquire(auth.ip))
      throw new ServerError(429, 'Too many connections from your network.');
    const d = requireDeps();
    client.userData = {
      guard: new MessageGuard(Date.now()),
      sessionDbId: d.stats.startSession(auth.accountId, this.roomId),
    };
    this.world.addPlayer({ id: client.sessionId, accountId: auth.accountId, name: auth.name, isBot: false });
    syncState(this.world, this.state);
  }

  override onLeave(client: Client<ClientData, ArenaAuth>): void {
    const auth = client.auth;
    if (auth) ipConnections.release(auth.ip);
    const p = this.world.removePlayer(client.sessionId);
    const d = requireDeps();
    if (p && p.accountId && client.userData) {
      d.stats.updateSession(client.userData.sessionDbId, {
        peakScore: p.peakPoints,
        kills: p.kills,
        deaths: p.deaths,
        ended: true,
      });
      d.stats.addPlayerDelta(p.accountId, { coins: p.coinsCollected, best: p.peakPoints });
    }
    syncState(this.world, this.state);
  }

  override onDispose(): void {
    roomMetrics.rooms.delete(this);
    log.info('room disposed', { roomId: this.roomId });
  }

  /** Number of human players in this room. */
  get humanCount(): number {
    return this.clients.length;
  }

  /** Recent tick durations (ms) for monitoring. */
  get maxTickMs(): number {
    return this.tickTimes.length > 0 ? Math.max(...this.tickTimes) : 0;
  }

  private guardMessage(client: Client<ClientData, ArenaAuth>): boolean {
    const data = client.userData;
    if (!data) return false;
    const verdict = data.guard.onMessage(Date.now());
    if (verdict === 'kick') {
      this.kick(client, 'rate_limit', { limit: 'input' });
      return false;
    }
    return verdict === 'ok';
  }

  private handleInput(client: Client<ClientData, ArenaAuth>, raw: unknown): void {
    if (!this.guardMessage(client)) return;
    const parsed = InputMessageSchema.safeParse(raw);
    if (!parsed.success) {
      const data = client.userData;
      if (data && data.guard.onInvalid(Date.now()) === 'kick') this.kick(client, 'invalid_messages', {});
      return;
    }
    this.world.pushInput(client.sessionId, parsed.data);
  }

  private kick(
    client: Client<ClientData, ArenaAuth>,
    type: string,
    details: Record<string, string | number>,
  ): void {
    const auth = client.auth;
    if (auth) {
      requireDeps().stats.flag({
        playerId: auth.accountId,
        type,
        details: { ...details, roomId: this.roomId },
      });
    }
    log.warn('kicking client', { type, sessionId: client.sessionId, accountId: auth?.accountId });
    const msg: KickedEvent = { reason: type };
    client.send(ServerMsg.Kicked, msg);
    client.leave(CLOSE_KICKED);
  }

  private tick(): void {
    const start = performance.now();
    this.world.step();
    for (const e of this.world.drainEvents()) this.broadcast(e.type, e.data);
    syncState(this.world, this.state);
    const ms = performance.now() - start;
    this.tickTimes.push(ms);
    if (this.tickTimes.length > 100) this.tickTimes.shift();
    if (ms > 15) log.warn('slow tick', { roomId: this.roomId, ms: Math.round(ms * 10) / 10 });
  }
}
