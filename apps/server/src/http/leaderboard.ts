/** GET /api/leaderboard?period=all|today — top 20, cached 30 s. */
import type { PrismaClient } from '@prisma/client';
import {
  LeaderboardQuerySchema,
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type LeaderboardResponse,
} from '@street-arena/shared';
import { Router } from 'express';

const CACHE_MS = 30_000;
const LIMIT = 20;

function startOfTodayUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function queryLeaderboard(
  prisma: PrismaClient,
  period: LeaderboardPeriod,
): Promise<LeaderboardEntry[]> {
  if (period === 'all') {
    const rows = await prisma.player.findMany({
      where: { isBanned: false, bestScore: { gt: 0 } },
      orderBy: [{ bestScore: 'desc' }, { totalKills: 'desc' }],
      take: LIMIT,
      select: { displayName: true, bestScore: true, totalKills: true },
    });
    return rows.map((r, i) => ({
      rank: i + 1,
      name: r.displayName,
      score: r.bestScore,
      kills: r.totalKills,
    }));
  }

  const grouped = await prisma.session.groupBy({
    by: ['playerId'],
    where: { startedAt: { gte: startOfTodayUtc() }, peakScore: { gt: 0 }, player: { isBanned: false } },
    _max: { peakScore: true },
    _sum: { kills: true },
    orderBy: { _max: { peakScore: 'desc' } },
    take: LIMIT,
  });
  const players = await prisma.player.findMany({
    where: { id: { in: grouped.map((g) => g.playerId) } },
    select: { id: true, displayName: true },
  });
  const names = new Map(players.map((p) => [p.id, p.displayName]));
  return grouped.map((g, i) => ({
    rank: i + 1,
    name: names.get(g.playerId) ?? 'Unknown',
    score: g._max.peakScore ?? 0,
    kills: g._sum.kills ?? 0,
  }));
}

export function leaderboardRouter(prisma: PrismaClient): Router {
  const r = Router();
  const cache = new Map<LeaderboardPeriod, { at: number; body: LeaderboardResponse }>();

  r.get('/leaderboard', async (req, res) => {
    const q = LeaderboardQuerySchema.safeParse(req.query);
    if (!q.success) {
      res.status(400).json({ error: 'Invalid query.' });
      return;
    }
    const period = q.data.period;
    const hit = cache.get(period);
    const now = Date.now();
    if (hit && now - hit.at < CACHE_MS) {
      res.set('Cache-Control', 'public, max-age=30').json(hit.body);
      return;
    }
    const body: LeaderboardResponse = { period, entries: await queryLeaderboard(prisma, period) };
    cache.set(period, { at: now, body });
    res.set('Cache-Control', 'public, max-age=30').json(body);
  });

  return r;
}
