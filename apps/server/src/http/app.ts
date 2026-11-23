/** Express app: security middleware + API routes. */
import type { PrismaClient } from '@prisma/client';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { TokenService } from '../auth/jwt.js';
import type { Config } from '../config.js';
import { log } from '../logger.js';
import { authRouter } from './auth.js';
import { healthRouter, type HealthInfo } from './health.js';
import { leaderboardRouter } from './leaderboard.js';
import { prismaReportStore, reportsRouter } from './reports.js';

export interface AppDeps {
  config: Config;
  prisma: PrismaClient;
  tokens: TokenService;
  health: HealthInfo;
}

export function createApp({ config, prisma, tokens, health }: AppDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY > 0) app.set('trust proxy', config.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // Same-origin / non-browser requests carry no Origin header.
        if (!origin || config.allowedOrigins.includes(origin)) cb(null, true);
        else cb(null, false);
      },
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  // Reports carry up to 1000 characters of text (+ diagnostics); every other body stays tiny.
  app.use('/api/reports', express.json({ limit: '8kb' }));
  app.use(express.json({ limit: '2kb' }));

  app.use(healthRouter(health));

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
  const guestLimiter = rateLimit({
    windowMs: 10 * 60_000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
  const reportLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 8,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many reports from this network. Please try again later.' },
  });
  app.use('/api', apiLimiter);
  app.use('/api/guest', guestLimiter);
  app.use('/api/reports', reportLimiter);
  app.use('/api', authRouter(prisma, tokens));
  app.use('/api', leaderboardRouter(prisma));
  app.use('/api', reportsRouter(prismaReportStore(prisma), tokens));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    if (status >= 500) log.error('http error', { error: err instanceof Error ? err.message : String(err) });
    res.status(status).json({ error: status >= 500 ? 'Internal error.' : 'Bad request.' });
  });

  return app;
}
