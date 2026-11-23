/**
 * The authoritative arena room. Clients may only send `input`; everything else is computed here.
 */
import { Room, ServerError, type AuthContext, type Client } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import type { PrismaClient } from '@prisma/client';
import {
  ClientMsg,
  InputMessageSchema,
  MAX_PLAYERS_PER_ROOM,
  ServerMsg,
  TICK_MS,
  type KickedEvent,
  type YouEvent,
  MATCH_THEMES,
  type MatchTheme,
} from '@street-arena/shared';
import type { TokenService } from '../auth/jwt.js';
import type { StatsSink } from '../db/statsWriter.js';
import { resolveClientIp } from '../http/clientIp.js';
import { log } from '../logger.js';
import { ArenaState } from '../schema/ArenaState.js';
import { syncState } from '../schema/sync.js';
import { World } from '../sim/World.js';
import type { GameEvent } from '../sim/events.js';
import type { SimPlayer } from '../sim/types.js';
import { ipConnections, KillRateMonitor, MessageGuard } from '../systems/anticheat.js';
import {
  COP_BOT_SHARE,
  copLook,
  BotBrain,
  desiredBotCount,
  pickBotName,
  resetBotPathBudget,
} from '../systems/bots.js';
import { RttTracker } from '../systems/rtt.js';
import { roomMetrics } from './metrics.js';

export interface ArenaDeps {
  tokens: TokenService;
  prisma: PrismaClient;
  stats: StatsSink;
  allowedOrigins: string[];
  trustProxy: number;
  botsEnabled: boolean;
}

export interface ArenaAuth {
  accountId: string;
  name: string;
  ip: string;
  skin: number;
  accent: number;
  /** Packed appearance (shared look.ts); 0 = model colours. */
  paint: number;
  /** Helmet (shared look.ts); 0 = model default. */
  gear: number;
}

interface ClientData {
  guard: MessageGuard;
  sessionDbId: string;
  rtt: RttTracker;
}

let deps: ArenaDeps | null = null;

export function configureArena(d: ArenaDeps): void {
  deps = d;
}

function requireDeps(): ArenaDeps {
  if (!deps) throw new Error('ArenaRoom used before configureArena()');
  return deps;
}

/** The player whose position an event gives away (null = public event). */
export function eventActor(e: GameEvent): string | null {
  switch (e.type) {
    case 'shot':
      return e.data.shooterId;
    case 'swing':
      return e.data.attackerId;
    case 'grab':
      return e.data.byId;
    case 'pickup':
    case 'reload':
    case 'throw':
      return e.data.playerId;
    case 'hit':
      return e.data.targetId;
    case 'kill':
    case 'explosion':
    case 'hunt':
    case 'huntPing':
    case 'you':
      return null;
  }
}

/** District themes rotate per new match: Gold first, then the others in turn. */
let themeTurn = 0;
function nextMatchTheme(): MatchTheme {
  const t = MATCH_THEMES[themeTurn % MATCH_THEMES.length] ?? 'gold';
  themeTurn += 1;
  return t;
}

/** How long a dropped player's spot is kept for a reconnect (seconds). */
const RECONNECT_SECONDS = 20;

/** WebSocket close codes (4000-4999 are application-defined). */
const CLOSE_KICKED = 4001;

export class ArenaRoom extends Room<ArenaState, unknown, ClientData, ArenaAuth> {
  override maxClients = MAX_PLAYERS_PER_ROOM;
  override autoDispose = true;

  private world = new World();
  private tickTimes: number[] = [];
  /** DB session row id per human player id. */
  private readonly sessionRows = new Map<string, string>();
  private readonly killMonitors = new Map<string, KillRateMonitor>();
  private readonly bots = new Map<string, BotBrain>();
  private botSeq = 0;

  /** Runs at matchmaking time with the Bearer token from the HTTP request. */
  static override async onAuth(token: string, _options: unknown, context: AuthContext): Promise<ArenaAuth> {
    const d = requireDeps();
    const origin = context.headers.origin;
    if (origin && !d.allowedOrigins.includes(origin)) throw new ServerError(403, 'Origin not allowed.');

    const claims = token ? await d.tokens.verify(token) : null;
    if (!claims) throw new ServerError(401, 'Invalid session. Please rejoin.');
    if (claims.age !== true) throw new ServerError(403, 'Please confirm your age to play.');

    const player = await d.prisma.player.findUnique({
      where: { id: claims.sub },
      select: { id: true, displayName: true, isBanned: true },
    });
    if (!player || player.isBanned) throw new ServerError(403, 'Account not allowed.');

    const ip = resolveClientIp(context.ip, context.headers, d.trustProxy);
    if (!ipConnections.canConnect(ip)) throw new ServerError(429, 'Too many connections from your network.');

    return {
      accountId: player.id,
      name: player.displayName,
      ip,
      skin: claims.sk ?? -1,
      accent: claims.ac ?? -1,
      paint: claims.pt ?? 0,
      gear: claims.gr ?? 0,
    };
  }

  override onCreate(): void {
    this.setState(new ArenaState());
    this.state.theme = nextMatchTheme();
    this.world.init();
    syncState(this.world, this.state);
    this.setPatchRate(TICK_MS);
    this.setSimulationInterval(() => this.tick(), TICK_MS);

    this.onMessage(ClientMsg.Input, (client, raw: unknown) => this.handleInput(client, raw));
    // RTT for lag compensation: protocol-level ping frames, no client message involved.
    this.clock.setInterval(() => {
      const now = Date.now();
      for (const c of this.clients) {
        const data = c.userData as ClientData | undefined;
        if (!data) continue;
        data.rtt.ping(now);
        const p = this.world.players.get(c.sessionId);
        if (p) p.rttMs = data.rtt.rttMs;
      }
    }, 2000);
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
    const sessionDbId = d.stats.startSession(auth.accountId, this.roomId);
    client.userData = { guard: new MessageGuard(Date.now()), sessionDbId, rtt: new RttTracker(client.ref) };
    // Per-client view of `players`: hidden players are never sent (see systems/visibility.ts).
    client.view = new StateView();
    this.sessionRows.set(client.sessionId, sessionDbId);
    this.killMonitors.set(client.sessionId, new KillRateMonitor());
    this.world.addPlayer({
      id: client.sessionId,
      accountId: auth.accountId,
      name: auth.name,
      isBot: false,
      skin: auth.skin,
      accent: auth.accent,
      paint: auth.paint,
      gear: auth.gear,
    });
    this.rebalanceBots(this.clients.length);
    syncState(this.world, this.state);
    this.syncViews();
    this.sendYou(client);
  }

  /** Tells a client the state of its own hunt code (private; not in the shared state). */
  private sendYou(client: Client<ClientData, ArenaAuth>): void {
    const p = this.world.players.get(client.sessionId);
    if (!p) return;
    const you: YouEvent = {
      code: p.code,
      expiresIn: p.code ? Math.max(0, Math.ceil(p.codeUntil - this.world.time)) : 0,
      maxHunters: p.code ? p.codeMaxHunters : 0,
      hunters: p.codeHunters,
    };
    client.send(ServerMsg.You, you);
  }

  override async onLeave(client: Client<ClientData, ArenaAuth>, consented?: boolean): Promise<void> {
    log.info('player left', {
      roomId: this.roomId,
      sessionId: client.sessionId,
      consented: consented === true,
    });
    // Dropped connection (not a deliberate leave): keep the player in the match for a while so
    // the client can reconnect (mobile data hiccups, a laptop lid, a busy device).
    const p = this.world.players.get(client.sessionId);
    if (!consented && p) {
      p.inputQueue = [];
      try {
        await this.allowReconnection(client, RECONNECT_SECONDS);
        const data = client.userData;
        if (data) {
          data.rtt.dispose();
          data.rtt = new RttTracker(client.ref); // `client.ref` is the new socket now
        }
        log.info('player reconnected', { roomId: this.roomId, sessionId: client.sessionId });
        this.sendYou(client);
        return;
      } catch {
        // timed out — remove the player below
      }
    }
    this.removeClient(client);
  }

  private removeClient(client: Client<ClientData, ArenaAuth>): void {
    client.userData?.rtt.dispose();
    const auth = client.auth;
    if (auth) ipConnections.release(auth.ip);
    const p = this.world.removePlayer(client.sessionId);
    const d = requireDeps();
    if (p && p.accountId) {
      this.writeSession(p, true);
      d.stats.addPlayerDelta(p.accountId, { coins: p.coinsCollected, best: p.peakPoints });
    }
    this.sessionRows.delete(client.sessionId);
    this.killMonitors.delete(client.sessionId);
    // During onLeave the leaving client may still be counted in this.clients.
    this.rebalanceBots(this.clients.filter((c) => c.sessionId !== client.sessionId).length);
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

  /** Keeps humans + bots at BOT_FILL_TARGET while fewer humans are playing. */
  private rebalanceBots(humans: number): void {
    const want = requireDeps().botsEnabled ? desiredBotCount(humans) : 0;
    while (this.bots.size < want) {
      this.botSeq += 1;
      const id = `bot-${this.botSeq}`;
      const taken = new Set([...this.world.players.values()].map((p) => p.name));
      // Some bots are police (SWAT, or officers in navy uniform and cap).
      const cop = this.world.rand() < COP_BOT_SHARE;
      this.world.addPlayer({
        id,
        accountId: null,
        name: pickBotName(taken, this.world.rand, cop),
        isBot: true,
        ...(cop ? copLook(this.world.rand) : {}),
      });
      this.bots.set(id, new BotBrain(id));
    }
    while (this.bots.size > want) {
      // The lowest-scoring bot leaves first.
      const ids = [...this.bots.keys()];
      ids.sort((a, b) => (this.world.players.get(a)?.points ?? 0) - (this.world.players.get(b)?.points ?? 0));
      const id = ids[0];
      if (!id) break;
      this.bots.delete(id);
      this.world.removePlayer(id);
    }
  }

  /** Adds / removes players from each client's view to match server visibility. */
  private syncViews(): void {
    for (const c of this.clients) {
      const view = c.view;
      if (!view) continue;
      this.state.players.forEach((s, id) => {
        const should = this.world.canSee(c.sessionId, id);
        const has = view.has(s);
        if (should && !has) view.add(s);
        else if (!should && has) view.remove(s);
      });
    }
  }

  /**
   * Events that reveal where a player is (shots, swings, pickups, reloads, hits) only go to
   * clients that can see that player. Kills and explosions are public.
   */
  private sendEvent(e: GameEvent): void {
    // Private events go to one player only.
    if (e.type === 'hunt' || e.type === 'huntPing' || e.type === 'you') {
      this.clients.find((c) => c.sessionId === e.data.to)?.send(e.type, e.data);
      return;
    }
    const actor = eventActor(e);
    if (actor === null) {
      this.broadcast(e.type, e.data);
      return;
    }
    const attacker = e.type === 'hit' ? e.data.attackerId : null;
    for (const c of this.clients) {
      if (c.sessionId === attacker || this.world.canSee(c.sessionId, actor)) c.send(e.type, e.data);
    }
  }

  private writeSession(p: SimPlayer, ended: boolean): void {
    const row = this.sessionRows.get(p.id);
    if (!row) return;
    requireDeps().stats.updateSession(row, {
      peakScore: p.peakPoints,
      kills: p.kills,
      deaths: p.deaths,
      ended,
    });
  }

  /** Persists kill/death stats (humans only — bots are never stored) and flags absurd kill rates. */
  private onKill(e: Extract<GameEvent, { type: 'kill' }>): void {
    const stats = requireDeps().stats;
    const killer = this.world.players.get(e.data.killerId);
    const victim = this.world.players.get(e.data.victimId);
    if (killer?.accountId && victim?.accountId && killer.id !== victim.id) {
      stats.recordKill({
        killerId: killer.accountId,
        victimId: victim.accountId,
        weapon: e.data.weapon,
        pointsTaken: e.data.pointsLost,
      });
    }
    if (killer?.accountId) {
      stats.addPlayerDelta(killer.accountId, { kills: 1, best: killer.peakPoints });
      this.writeSession(killer, false);
      if (this.killMonitors.get(killer.id)?.onKill(Date.now())) {
        stats.flag({
          playerId: killer.accountId,
          type: 'kill_rate',
          details: { roomId: this.roomId, kills: killer.kills },
        });
        log.warn('kill rate flagged', { accountId: killer.accountId });
      }
    }
    if (victim?.accountId) {
      stats.addPlayerDelta(victim.accountId, { deaths: 1, best: victim.peakPoints });
      this.writeSession(victim, false);
    }
  }

  private tick(): void {
    const start = performance.now();
    resetBotPathBudget();
    for (const [id, brain] of this.bots) {
      const bot = this.world.players.get(id);
      if (bot) this.world.pushInput(id, brain.think(this.world, bot));
    }
    this.world.step();
    for (const e of this.world.drainEvents()) {
      this.sendEvent(e);
      if (e.type === 'kill') this.onKill(e);
    }
    syncState(this.world, this.state);
    this.syncViews();
    const ms = performance.now() - start;
    this.tickTimes.push(ms);
    if (this.tickTimes.length > 100) this.tickTimes.shift();
    if (ms > 15) log.warn('slow tick', { roomId: this.roomId, ms: Math.round(ms * 10) / 10 });
  }
}
