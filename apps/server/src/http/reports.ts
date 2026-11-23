/**
 * POST /api/reports — players report bugs, cheaters, ideas. Body validated with zod
 * (ReportRequestSchema); the reporter comes only from a verified token (optional: a player who
 * can't sign in can still report a bug). Plain text only, no IP addresses stored. Abuse limits: an
 * IP rate limit (app.ts) plus REPORTS_PER_HOUR per account.
 */
import type { PrismaClient } from '@prisma/client';
import { ReportRequestSchema, type ReportRequest, type ReportResponse } from '@street-arena/shared';
import { Router, type Request, type Response } from 'express';
import { bearerToken, type TokenService } from '../auth/jwt.js';
import { log } from '../logger.js';

/** Reports one signed-in player may send per hour. */
export const REPORTS_PER_HOUR = 6;

export interface ReportStore {
  /** Reports by this player since `since`. */
  countSince(reporterId: string, since: Date): Promise<number>;
  create(r: ReportRequest & { reporterId: string | null }): Promise<{ id: string }>;
}

export function prismaReportStore(prisma: PrismaClient): ReportStore {
  return {
    countSince: (reporterId, since) =>
      prisma.report.count({ where: { reporterId, createdAt: { gte: since } } }),
    create: (r) =>
      prisma.report.create({
        data: {
          kind: r.kind,
          message: r.message,
          reporterId: r.reporterId,
          suspect: r.suspect ?? null,
          roomId: r.roomId ?? null,
          context: r.context ?? undefined,
        },
        select: { id: true },
      }),
  };
}

export function reportsRouter(
  store: ReportStore,
  tokens: TokenService,
  now: () => number = Date.now,
): Router {
  const r = Router();
  r.post('/reports', async (req: Request, res: Response) => {
    const body = ReportRequestSchema.safeParse(req.body);
    if (!body.success) {
      const tooShort = body.error.issues.some((i) => i.path[0] === 'message');
      res
        .status(400)
        .json({ error: tooShort ? 'Please describe it in 10–1000 characters.' : 'Invalid report.' });
      return;
    }
    if (body.data.kind === 'cheat' && !body.data.suspect) {
      res.status(400).json({ error: 'Who was cheating? Pick or type their name.' });
      return;
    }
    const token = bearerToken(req.headers.authorization);
    const claims = token ? await tokens.verify(token) : null;
    const reporterId = claims?.sub ?? null;
    if (reporterId) {
      const recent = await store.countSince(reporterId, new Date(now() - 3600_000));
      if (recent >= REPORTS_PER_HOUR) {
        res.status(429).json({ error: 'Thanks — you have sent a lot of reports. Please try again later.' });
        return;
      }
    }
    try {
      const { id } = await store.create({ ...body.data, reporterId });
      log.info('report received', { kind: body.data.kind, id });
      const out: ReportResponse = { ref: id.slice(0, 8) };
      res.status(201).json(out);
    } catch (err) {
      log.error('report not saved', { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: 'Could not save the report. Please try again.' });
    }
  });
  return r;
}
