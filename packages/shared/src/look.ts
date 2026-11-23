/**
 * Character appearance on top of the chosen model: skin tone, hair colour, top and bottom colour.
 * Cosmetic only. Packed into one 16-bit number ("paint", 4 bits each) that rides in the sign-in
 * body, the token and the player state. 0 in a slot = keep the model's own colour.
 */

/** sRGB hex colours. */
export const SKIN_TONES: readonly number[] = [0xffdfc4, 0xf0c8a0, 0xdba373, 0xc0844f, 0x8d5524, 0x5a3720];
export const HAIR_COLORS: readonly number[] = [
  0x141414, 0x3b2314, 0x6b4423, 0xb98c4e, 0xe6d3a3, 0x9e3b1f, 0x8a8f98, 0xd6458f,
];
export const OUTFIT_COLORS: readonly number[] = [
  0x1b1c20, 0xe9e9ec, 0x6b6f78, 0x1f2f5c, 0xb3262b, 0xe0702a, 0xe5b72e, 0x2f8f4e, 0x1f9e9a, 0x2d6fd6,
  0x6b3fb5, 0xd6468f,
];

export interface Paint {
  /** 0 = model's own, 1..SKIN_TONES.length */
  tone: number;
  /** 0 = model's own, 1..HAIR_COLORS.length */
  hair: number;
  /** 0 = model's own, 1..OUTFIT_COLORS.length */
  top: number;
  bottom: number;
}

export const NO_PAINT: Paint = { tone: 0, hair: 0, top: 0, bottom: 0 };

const inRange = (v: number, n: number): boolean => Number.isInteger(v) && v >= 0 && v <= n;

export function packPaint(p: Paint): number {
  return (p.tone & 15) | ((p.hair & 15) << 4) | ((p.top & 15) << 8) | ((p.bottom & 15) << 12);
}

/** Every slot within its palette (0 = own colour). */
export function isValidPaint(n: number): boolean {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) return false;
  const p = unpackRaw(n);
  return (
    inRange(p.tone, SKIN_TONES.length) &&
    inRange(p.hair, HAIR_COLORS.length) &&
    inRange(p.top, OUTFIT_COLORS.length) &&
    inRange(p.bottom, OUTFIT_COLORS.length)
  );
}

function unpackRaw(n: number): Paint {
  return { tone: n & 15, hair: (n >> 4) & 15, top: (n >> 8) & 15, bottom: (n >> 12) & 15 };
}

/** Unpacks; anything out of range becomes 0 (model's own colour). */
export function unpackPaint(n: number): Paint {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) return { ...NO_PAINT };
  const p = unpackRaw(n);
  return {
    tone: inRange(p.tone, SKIN_TONES.length) ? p.tone : 0,
    hair: inRange(p.hair, HAIR_COLORS.length) ? p.hair : 0,
    top: inRange(p.top, OUTFIT_COLORS.length) ? p.top : 0,
    bottom: inRange(p.bottom, OUTFIT_COLORS.length) ? p.bottom : 0,
  };
}

/** A random look (bots), with a fair chance of keeping the model's own colours. */
export function randomPaint(rand: () => number): number {
  const pick = (n: number): number => (rand() < 0.3 ? 0 : 1 + Math.floor(rand() * n));
  return packPaint({
    tone: pick(SKIN_TONES.length),
    hair: pick(HAIR_COLORS.length),
    top: pick(OUTFIT_COLORS.length),
    bottom: pick(OUTFIT_COLORS.length),
  });
}

/** Helmet types (`gear`): 0 = the model's default, 1 = none, then these. */
export const HELMETS = ['tactical', 'moto', 'bike', 'hardhat', 'riot', 'police'] as const;
export type HelmetType = (typeof HELMETS)[number];
export const GEAR_MAX = HELMETS.length + 1;

export function isValidGear(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= GEAR_MAX;
}
