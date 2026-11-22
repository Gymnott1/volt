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
  app.use('/api', apiLimiter);
  app.use('/api/guest', guestLimiter);
  app.use('/api', authRouter(prisma, tokens, config.TRUST_PROXY));
  app.use('/api', leaderboardRouter(prisma));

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
