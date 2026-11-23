/**
 * Network protocol: message names, zod schemas for everything the client sends,
 * and TypeScript shapes of server → client events.
 *
 * RULE: the client sends INPUTS ONLY. Never add a client message carrying positions,
 * hits, damage, scores, ammo or pickup claims.
 */
import { z } from 'zod';
import { BIRTH_DATE } from './age.js';
import { ACCENT_COLORS, NAME_MAX, SKIN_COUNT } from './constants.js';
import { isValidGear, isValidPaint } from './look.js';
import type { PickupKind } from './map.js';
import type { WeaponId } from './weapons.js';

export const ROOM_NAME = 'arena';

/** Client → server message types. Anything else is ignored by the server. */
export const ClientMsg = {
  Input: 'input',
} as const;

/** Server → client event types. */
export const ServerMsg = {
  Hit: 'hit',
  Kill: 'kill',
  Shot: 'shot',
  Swing: 'swing',
  Pickup: 'pickup',
  /** Someone took a weapon out of another player's hands (E). */
  Grab: 'grab',
  Reload: 'reload',
  Throw: 'throw',
  Explosion: 'explosion',
  /** Private: your own player code (sent on join / reconnect). */
  You: 'you',
  /** Private: hunt / tracker news (target set, not found, you're hunted, bounty…). */
  Hunt: 'hunt',
  /** Private: periodic position of your hunt target. */
  HuntPing: 'huntPing',
  Kicked: 'kicked',
} as const;

const finite = z.number().finite();

export const InputMessageSchema = z
  .object({
    seq: z
      .number()
      .int()
      .min(0)
      .max(2 ** 31 - 1),
    moveX: finite,
    moveZ: finite,
    aim: finite,
    attack: z.boolean(),
    interact: z.boolean(),
    reload: z.boolean(),
    // v1.1 intents (all optional on the wire; the server clamps / validates every value)
    /** Press: jump. */
    jump: z.boolean().default(false),
    /** Press: dodge roll. */
    roll: z.boolean().default(false),
    /** Held: sprint. */
    sprint: z.boolean().default(false),
    /** Held: crouch / sneak. */
    crouch: z.boolean().default(false),
    /** Press: deploy a shield wall in front of you. */
    barrier: z.boolean().default(false),
    /** With `barrier`: a 360° dome around you instead of a wall (the key was held). */
    dome: z.boolean().default(false),
    /** Set your hunt target by their player code ('-' clears it, '' = no change). */
    hunt: z
      .string()
      .regex(/^([A-Z2-9]{5}|-)?$/)
      .default(''),
    /**
     * Your own hunt code: "<minutes>x<max hunters>" opens it (a fresh code; values must be from
     * HUNT_CODE_MINUTES / HUNT_CODE_MAX_HUNTERS), "off" closes it, '' = no change.
     */
    myCode: z
      .string()
      .regex(/^(off|\d{1,2}x\d{1,2})?$/)
      .default(''),
    /** Use a golden tracker on this player id ('' = no). */
    track: z
      .string()
      .max(40)
      .regex(/^[A-Za-z0-9_-]*$/)
      .default(''),
    /** Press: throw a grenade toward the cursor. */
    throw: z.boolean().default(false),
    /** Press: drop the active weapon. */
    drop: z.boolean().default(false),
    /** Weapon slot request: 0 = none, 1 = fists, 2 = melee, 3 = gun, 4 = next. */
    slot: z.number().int().min(0).max(4).default(0),
    /** Distance from the player to the cursor on the ground (grenade throws). */
    aimDist: z.number().finite().min(0).max(1000).default(0),
  })
  .strict();
export type InputMessage = z.infer<typeof InputMessageSchema>;

/** An input with every intent off (bots, tests, idle frames). */
export function neutralInput(seq: number, aim = 0): InputMessage {
  return {
    seq,
    moveX: 0,
    moveZ: 0,
    aim,
    attack: false,
    interact: false,
    reload: false,
    jump: false,
    roll: false,
    sprint: false,
    crouch: false,
    barrier: false,
    dome: false,
    hunt: '',
    myCode: '',
    track: '',
    throw: false,
    drop: false,
    slot: 0,
    aimDist: 0,
  };
}

/** Options passed to `joinOrCreate`. Only the token — identity comes from it, never from the body. */
export const JoinOptionsSchema = z.object({ token: z.string().min(1).max(2048) }).strict();
export type JoinOptions = z.infer<typeof JoinOptionsSchema>;

// --- HTTP ----------------------------------------------------------------------
export const GuestRequestSchema = z
  .object({
    name: z.string().max(NAME_MAX * 4),
    /** Age gate (required unless the existing token is already age-verified). */
    birthDate: z.string().regex(BIRTH_DATE).optional(),
    /** Chosen character look (model index + accent colour index). */
    look: z
      .object({
        skin: z
          .number()
          .int()
          .min(0)
          .max(SKIN_COUNT - 1),
        accent: z
          .number()
          .int()
          .min(0)
          .max(ACCENT_COLORS.length - 1),
        /** Skin tone / hair / top / bottom colours, packed (look.ts). 0 = the model's own. */
        paint: z.number().int().refine(isValidPaint, 'invalid paint').optional(),
        /** Helmet: 0 = model default, 1 = none, 2.. = HELMETS (look.ts). */
        gear: z.number().int().refine(isValidGear, 'invalid gear').optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Error codes the guest endpoint can return besides a message. */
export const GuestErrorCode = {
  AgeRequired: 'AGE_REQUIRED',
  AgeRestricted: 'AGE_RESTRICTED',
} as const;
export type GuestRequest = z.infer<typeof GuestRequestSchema>;

export interface GuestResponse {
  token: string;
  playerId: string;
  name: string;
}

export const LeaderboardQuerySchema = z.object({ period: z.enum(['all', 'today']).default('all') }).strict();

// --- Player reports (POST /api/reports) ------------------------------------------------
export const REPORT_KINDS = ['bug', 'cheat', 'feature', 'other'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Removes control characters (keeps newlines / tabs) — reports are plain text everywhere. */
function plainText(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

/** Diagnostics the player may attach (opt-in toggle in the dialog). No personal data. */
export const ReportContextSchema = z
  .object({
    version: z.string().max(32),
    userAgent: z.string().max(300),
    screen: z.string().regex(/^\d{2,5}x\d{2,5}$/),
    graphics: z.enum(['low', 'medium', 'high']),
    device: z.enum(['kbm', 'gamepad', 'touch']),
    fps: z.number().int().min(0).max(1000),
    pingMs: z.number().int().min(0).max(60_000),
    online: z.boolean(),
    inGame: z.boolean(),
  })
  .strict();

export type ReportContext = z.infer<typeof ReportContextSchema>;

export const ReportRequestSchema = z
  .object({
    kind: z.enum(REPORT_KINDS),
    message: z.string().max(1200).transform(plainText).pipe(z.string().min(10).max(1000)),
    /** Cheat reports: the player's display name (as shown in game). */
    suspect: z
      .string()
      .max(24)
      .regex(/^[A-Za-z0-9_ [\]]*$/)
      .optional(),
    /** The match it happened in, if any. */
    roomId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{4,32}$/)
      .optional(),
    context: ReportContextSchema.optional(),
  })
  .strict();
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export interface ReportResponse {
  /** Short reference the player can quote. */
  ref: string;
}
export type LeaderboardPeriod = z.infer<typeof LeaderboardQuerySchema>['period'];

export interface LeaderboardEntry {
  rank: number;
  name: string;
  score: number;
  kills: number;
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod;
  entries: LeaderboardEntry[];
}

export interface MeResponse {
  playerId: string;
  name: string;
  totalKills: number;
  totalDeaths: number;
  totalCoins: number;
  bestScore: number;
  /** ISO dates. */
  createdAt: string;
  lastSeenAt: string;
  /** Matches played. */
  matches: number;
  /** Leaderboard position by best score (1 = top) and how many players there are. */
  rank: number;
  players: number;
  /** Weapon with the most kills, if any. */
  favoriteWeapon: string | null;
  /** Latest matches, newest first. */
  recent: { startedAt: string; peakScore: number; kills: number; deaths: number }[];
}

export interface ApiError {
  error: string;
  code?: string;
}

// --- Server → client events -------------------------------------------------------
export interface HitEvent {
  targetId: string;
  attackerId: string;
  damage: number;
  absorbed: number;
  x: number;
  z: number;
  weapon: WeaponId;
  /** Precision hit through the target's core (bonus damage). */
  headshot?: boolean;
}

export interface KillEvent {
  killerId: string;
  killerName: string;
  victimId: string;
  victimName: string;
  weapon: WeaponId;
  pointsLost: number;
}

export interface ShotEvent {
  shooterId: string;
  weapon: WeaponId;
  fromX: number;
  fromZ: number;
  /** End points of each pellet/bullet tracer (flat array: x0, z0, x1, z1, ...). */
  ends: number[];
}

export interface SwingEvent {
  attackerId: string;
  weapon: WeaponId;
  /** 1-based index in the combo chain (fists), else 1. */
  combo: number;
}

export type PickupEventKind = PickupKind | 'coin_silver' | 'coin_gold';
export interface PickupEvent {
  playerId: string;
  kind: PickupEventKind;
  x: number;
  z: number;
}

export interface GrabEvent {
  /** Who took it. */
  byId: string;
  /** Who lost it. */
  fromId: string;
  weapon: string;
  x: number;
  z: number;
}

export interface ReloadEvent {
  playerId: string;
}

export interface ThrowEvent {
  playerId: string;
}

export interface ExplosionEvent {
  ownerId: string;
  x: number;
  z: number;
  radius: number;
}

/** Private: the state of your own hunt code. */
export interface YouEvent {
  /** Your open code, or '' while it's closed (nobody can hunt you by code). */
  code: string;
  /** Seconds until it closes by itself (0 while closed). */
  expiresIn: number;
  /** How many players may hunt you through it at once. */
  maxHunters: number;
  /** How many are hunting you right now. */
  hunters: number;
}

export type HuntEventKind =
  | 'set' // you now hunt `name`
  | 'not_found' // no open code like that in this match
  | 'full' // that code already has as many hunters as its owner allows
  | 'code_closed' // the code of the player you hunted was closed / expired: hunt over
  | 'cleared' // your hunt ended (target left / you cleared it)
  | 'hunted' // `name` is now hunting you
  | 'code_expired' // your own code closed by itself (its time ran out)
  | 'bounty' // you took out your target: +points
  | 'tracking' // golden tracker running on `name`
  | 'tracked'; // someone used a golden tracker on you

export interface HuntEvent {
  /** Recipient (private event). */
  to: string;
  kind: HuntEventKind;
  name?: string;
  targetId?: string;
  points?: number;
}

export interface HuntPingEvent {
  /** Recipient (private event). */
  to: string;
  targetId: string;
  name: string;
  x: number;
  z: number;
  /** Target is hidden in a dumpster: signal lost (position is the last known). */
  lost: boolean;
}

export interface KickedEvent {
  reason: string;
}
