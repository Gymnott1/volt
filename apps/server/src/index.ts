/** Bootstrap: Express (HTTP API) + Colyseus (WebSocket game rooms) on one HTTP server. */
import { createServer } from 'node:http';
import { matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@street-arena/shared';
import { TokenService } from './auth/jwt.js';
import { loadConfig } from './config.js';
import { prisma } from './db/prisma.js';
import { StatsWriter } from './db/statsWriter.js';
import { createApp } from './http/app.js';
import { log } from './logger.js';
import { ArenaRoom, configureArena } from './rooms/ArenaRoom.js';
import { roomMetrics } from './rooms/metrics.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const tokens = new TokenService(config.JWT_SECRET);
  const stats = new StatsWriter(prisma);
  stats.start();

  const app = createApp({
    config,
    prisma,
    tokens,
    health: { rooms: () => roomMetrics.rooms.size, players: () => roomMetrics.totalPlayers() },
  });
  const httpServer = createServer(app);

  // Strict CORS for Colyseus' matchmaking HTTP routes too.
  const defaultCors = matchMaker.controller.getCorsHeaders.bind(matchMaker.controller);
  matchMaker.controller.getCorsHeaders = (req) => {
    const headers = defaultCors(req);
    const origin = req.headers.origin;
    headers['Access-Control-Allow-Origin'] =
      origin && config.allowedOrigins.includes(origin) ? origin : 'null';
    headers['Vary'] = 'Origin';
    return headers;
  };

  configureArena({
    tokens,
    prisma,
    stats,
    allowedOrigins: config.allowedOrigins,
    trustProxy: config.TRUST_PROXY,
    botsEnabled: !config.DISABLE_BOTS,
  });
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      maxPayload: 4 * 1024,
      // Heartbeat: drop a client after ~15 s without a pong (default 6-9 s is harsh on mobile data).
      pingInterval: 5000,
      pingMaxRetries: 3,
    }),
    greet: false,
  });
  gameServer.define(ROOM_NAME, ArenaRoom);

  await gameServer.listen(config.PORT);
  log.info('server listening', { port: config.PORT, origins: config.allowedOrigins });

  // Periodic monitoring line (room count, player count, worst tick).
  const monitor = setInterval(() => {
    let worst = 0;
    for (const r of roomMetrics.rooms) worst = Math.max(worst, r.maxTickMs);
    log.info('status', {
      rooms: roomMetrics.rooms.size,
      players: roomMetrics.totalPlayers(),
      worstTickMs: Math.round(worst * 10) / 10,
    });
  }, 60_000);
  monitor.unref();

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('shutting down', { signal });
    try {
      await gameServer.gracefullyShutdown(false);
      await stats.stop();
      await prisma.$disconnect();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  log.error('fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
