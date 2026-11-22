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

/** Country detected by a trusted edge proxy (e.g. Cloudflare's CF-IPCountry), if any. */
function detectedCountry(req: Request, trustProxy: number): string | null {
  if (trustProxy <= 0) return null;
  const h = req.headers['cf-ipcountry'];
  const v = (Array.isArray(h) ? h[0] : h)?.toUpperCase();
  return v && /^[A-Z]{2}$/.test(v) && v !== 'XX' && v !== 'T1' ? v : null;
}

export function authRouter(prisma: PrismaClient, tokens: TokenService, trustProxy = 0): Router {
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

    // Age gate: 15+ worldwide, 18+ in Kenya. Strictest of declared and detected country wins.
    let ageCountry: string | null = claims?.age === true ? (claims.cc ?? null) : null;
    if (!ageCountry) {
      const { birthDate, country } = body.data;
      if (!birthDate || !country) {
        res.status(400).json({ error: 'Please confirm your age to play.', code: GuestErrorCode.AgeRequired });
        return;
      }
      const detected = detectedCountry(req, trustProxy);
      const check = checkAge(birthDate, detected ? [country, detected] : [country]);
      if (!check.ok) {
        res.status(check.reason === 'invalid' ? 400 : 403).json({
          error:
            check.reason === 'invalid'
              ? 'Please enter a valid date of birth.'
              : `Sorry — you must be ${check.minAge} or older to play in your country.`,
          code: GuestErrorCode.AgeRestricted,
        });
        return;
      }
      ageCountry = detected ?? country;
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
      token: await tokens.sign(player.id, player.displayName, { country: ageCountry }),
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
    const out: MeResponse = {
      playerId: p.id,
      name: p.displayName,
      totalKills: p.totalKills,
      totalDeaths: p.totalDeaths,
      totalCoins: p.totalCoins,
      bestScore: p.bestScore,
    };
    res.json(out);
  });

  return r;
}
