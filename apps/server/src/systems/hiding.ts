/**
 * Hiding: hedges (walk-in concealment), dumpsters (climb in with E, search them to flush someone
 * out) and the "reveal" timer that attacking, throwing or getting hit sets.
 * Pure functions of simulation state; visibility itself is decided in visibility.ts.
 */
import {
  DUMPSTER_COOLDOWN,
  DUMPSTER_MAX_TIME,
  PLAYER_RADIUS,
  REVEAL_AFTER_ACTION,
  STEP_UP,
  dumpsterNear,
  hedgeAt,
  type InputMessage,
} from '@street-arena/shared';
import type { SimPlayer } from '../sim/types.js';

export interface HidingWorld {
  time: number;
  players: Map<string, SimPlayer>;
}

/** Stealth level shown on the player's own HUD. */
export const Stealth = {
  Visible: 0,
  /** Crouched in the open: off the radar for anyone far away or without line of sight. */
  Sneaking: 1,
  /** In a hedge and not revealed. */
  Hedge: 2,
  /** Inside a dumpster. */
  Dumpster: 3,
} as const;
export type StealthLevel = (typeof Stealth)[keyof typeof Stealth];

/** Makes the player visible to everyone for a moment. */
export function reveal(p: SimPlayer, now: number, seconds = REVEAL_AFTER_ACTION): void {
  p.revealUntil = Math.max(p.revealUntil, now + seconds);
}

export function isRevealed(p: SimPlayer, now: number): boolean {
  return now < p.revealUntil;
}

export function stealthLevel(p: SimPlayer, now: number): StealthLevel {
  if (!p.alive) return Stealth.Visible;
  if (p.dumpsterId) return Stealth.Dumpster;
  if (isRevealed(p, now)) return Stealth.Visible;
  if (p.hedgeId) return Stealth.Hedge;
  if (p.crouching) return Stealth.Sneaking;
  return Stealth.Visible;
}

/** Who is hiding in a dumpster (one player per dumpster). */
export function dumpsterOccupant(world: HidingWorld, dumpsterId: string): SimPlayer | null {
  for (const p of world.players.values()) if (p.dumpsterId === dumpsterId) return p;
  return null;
}

export function exitDumpster(p: SimPlayer, now: number, revealed: boolean): void {
  if (!p.dumpsterId) return;
  p.dumpsterId = null;
  p.dumpsterReadyAt = now + DUMPSTER_COOLDOWN;
  if (revealed) reveal(p, now);
}

export type DumpsterAction = 'enter' | 'search' | null;

/**
 * E pressed next to a dumpster (and nothing to pick up): climb in if it's free, or search it
 * and flush out whoever is hiding inside. The server checks the distance, never the client.
 */
export function useDumpster(world: HidingWorld, p: SimPlayer, now: number): DumpsterAction {
  if (!p.alive || p.dumpsterId || p.mv.jumpT >= 0 || p.mv.rollT >= 0 || p.mv.y > STEP_UP) return null;
  const d = dumpsterNear(p.pos, PLAYER_RADIUS);
  if (!d) return null;
  const occupant = dumpsterOccupant(world, d.id);
  if (occupant) {
    exitDumpster(occupant, now, true);
    reveal(occupant, now, REVEAL_AFTER_ACTION * 2);
    return 'search';
  }
  // No hiding in the middle of a fight or right after leaving one.
  if (now < p.dumpsterReadyAt || isRevealed(p, now)) return null;
  p.dumpsterId = d.id;
  p.dumpsterUntil = now + DUMPSTER_MAX_TIME;
  p.reloadEndsAt = 0;
  p.mv = { ...p.mv, vx: 0, vz: 0 };
  return 'enter';
}

/** Ways out of a dumpster: E, jump or attack (ambush). Moving alone doesn't climb out. */
export function wantsOut(input: InputMessage, interactPressed: boolean): boolean {
  return interactPressed || input.jump || input.attack;
}

/** While inside a dumpster the player can't move or act (timers keep running). */
export function insideInput(input: InputMessage): InputMessage {
  return {
    ...input,
    moveX: 0,
    moveZ: 0,
    jump: false,
    roll: false,
    sprint: false,
    crouch: false,
    barrier: false,
    dome: false,
    attack: false,
    throw: false,
    drop: false,
    reload: false,
    slot: 0,
  };
}

/** Per-tick bookkeeping: which hedge each player stands in, dumpster time limit. */
export function updateHiding(world: HidingWorld, now: number): void {
  for (const p of world.players.values()) {
    if (!p.alive) {
      p.dumpsterId = null;
      p.hedgeId = null;
      continue;
    }
    if (p.dumpsterId && now >= p.dumpsterUntil) exitDumpster(p, now, false);
    p.hedgeId = p.dumpsterId ? null : (hedgeAt(p.pos)?.id ?? null);
  }
}
