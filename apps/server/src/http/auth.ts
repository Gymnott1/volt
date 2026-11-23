/** Guest auth: POST /api/guest, GET /api/me. No passwords in v1. */
import type { PrismaClient } from '@prisma/client';
import {
  GuestErrorCode,
  GuestRequestSchema,
  checkAge,
  validateName,
  type GuestResponse,
  type MeResponse,
} from '@street-arena/shared';
import { Router, type Request, type Response } from 'express';
import { bearerToken, type TokenService } from '../auth/jwt.js';

const NAME_ERRORS: Record<string, string> = {
  too_short: 'Name must be at least 3 characters.',
  too_long: 'Name must be at most 16 characters.',
  invalid_chars: 'Use only letters, numbers, spaces and underscores.',
  profanity: 'Please pick a different name.',
};

export function authRouter(prisma: PrismaClient, tokens: TokenService): Router {
  const r = Router();

  r.post('/guest', async (req: Request, res: Response) => {
    const body = GuestRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }
    const name = validateName(body.data.name);
    if (!name.ok) {
      res.status(400).json({ error: NAME_ERRORS[name.error] ?? 'Invalid name.' });
      return;
    }

    // Returning player: refresh the existing guest account if their token is valid.
    const existingToken = bearerToken(req.headers.authorization);
    const claims = existingToken ? await tokens.verify(existingToken) : null;
    let player = claims ? await prisma.player.findUnique({ where: { id: claims.sub } }) : null;

    if (player?.isBanned) {
      res.status(403).json({ error: 'This account is banned.' });
      return;
    }

    // Age gate: one international minimum age (MIN_AGE). Only a "verified" flag is kept.
    if (claims?.age !== true) {
      const { birthDate } = body.data;
      if (!birthDate) {
        res.status(400).json({ error: 'Please confirm your age to play.', code: GuestErrorCode.AgeRequired });
        return;
      }
      const check = checkAge(birthDate);
      if (!check.ok) {
        res.status(check.reason === 'invalid' ? 400 : 403).json({
          error:
            check.reason === 'invalid'
              ? 'Please enter a valid date of birth.'
              : `Sorry — you must be ${check.minAge} or older to play.`,
          code: GuestErrorCode.AgeRestricted,
        });
        return;
      }
    }
    if (player) {
      player = await prisma.player.update({
        where: { id: player.id },
        data: { displayName: name.name, lastSeenAt: new Date() },
      });
    } else {
      player = await prisma.player.create({ data: { displayName: name.name } });
    }

    const out: GuestResponse = {
      // The chosen look rides in the token (keeps the previous one if none was sent).
      token: await tokens.sign(
        player.id,
        player.displayName,
        true,
        body.data.look ??
          (claims?.sk !== undefined
            ? { skin: claims.sk, accent: claims.ac ?? 0, paint: claims.pt ?? 0, gear: claims.gr ?? 0 }
            : undefined),
      ),
      playerId: player.id,
      name: player.displayName,
    };
    res.json(out);
  });

  r.get('/me', async (req: Request, res: Response) => {
    const token = bearerToken(req.headers.authorization);
    const claims = token ? await tokens.verify(token) : null;
    if (!claims) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const p = await prisma.player.findUnique({ where: { id: claims.sub } });
    if (!p || p.isBanned) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const [matches, better, players, weapons, recent] = await Promise.all([
      prisma.session.count({ where: { playerId: p.id } }),
      prisma.player.count({ where: { bestScore: { gt: p.bestScore }, isBanned: false } }),
      prisma.player.count({ where: { isBanned: false } }),
      prisma.killEvent.groupBy({
        by: ['weapon'],
        where: { killerId: p.id },
        _count: { _all: true },
        orderBy: { _count: { weapon: 'desc' } },
        take: 1,
      }),
      prisma.session.findMany({
        where: { playerId: p.id },
        orderBy: { startedAt: 'desc' },
        take: 5,
        select: { startedAt: true, peakScore: true, kills: true, deaths: true },
      }),
    ]);
    const out: MeResponse = {
      playerId: p.id,
      name: p.displayName,
      totalKills: p.totalKills,
      totalDeaths: p.totalDeaths,
      totalCoins: p.totalCoins,
      bestScore: p.bestScore,
      createdAt: p.createdAt.toISOString(),
      lastSeenAt: p.lastSeenAt.toISOString(),
      matches,
      rank: better + 1,
      players,
      favoriteWeapon: weapons[0]?.weapon ?? null,
      recent: recent.map((r) => ({ ...r, startedAt: r.startedAt.toISOString() })),
    };
    res.json(out);
  });

  return r;
}
