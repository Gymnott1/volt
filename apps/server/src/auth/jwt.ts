/** Guest-session JWTs (HS256). The player id comes ONLY from a verified token. */
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';

const ISSUER = 'street-arena';
const AUDIENCE = 'street-arena-client';
const TOKEN_TTL = '30d';

const ClaimsSchema = z.object({
  sub: z.uuid(),
  name: z.string().min(1).max(16),
  /** Passed the age gate (no birth date is stored anywhere). */
  age: z.boolean().optional(),
  /** Legacy (country-based gate, removed); ignored. */
  cc: z.string().length(2).optional(),
  /** Character look: model index + accent colour index (validated at sign-up). */
  sk: z.number().int().min(0).max(63).optional(),
  ac: z.number().int().min(0).max(63).optional(),
  /** Appearance (skin tone / hair / top / bottom), packed — see shared look.ts. */
  pt: z.number().int().min(0).max(0xffff).optional(),
  /** Helmet choice (shared look.ts). */
  gr: z.number().int().min(0).max(15).optional(),
});

export interface Look {
  skin: number;
  accent: number;
  paint?: number;
  gear?: number;
}
export type TokenClaims = z.infer<typeof ClaimsSchema>;

export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  async sign(playerId: string, name: string, ageVerified = false, look?: Look): Promise<string> {
    return new SignJWT({
      name,
      ...(ageVerified ? { age: true } : {}),
      ...(look ? { sk: look.skin, ac: look.accent } : {}),
      ...(look?.paint ? { pt: look.paint } : {}),
      ...(look?.gear ? { gr: look.gear } : {}),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(playerId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(TOKEN_TTL)
      .sign(this.key);
  }

  /** Returns the verified claims, or null for any invalid/expired/tampered token. */
  async verify(token: string): Promise<TokenClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      const parsed = ClaimsSchema.safeParse(payload);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}

export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  return m?.[1] ?? null;
}
