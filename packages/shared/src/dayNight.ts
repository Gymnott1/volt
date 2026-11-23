/**
 * Shared day / night cycle. Every room uses the same wall clock, so the whole district has the same
 * time of day. The server syncs the time to clients and uses the night amount for stealth
 * (it's harder to spot sneaking players at night); clients use it for lighting.
 */

/** Real seconds per in-game day. */
export const DAY_LENGTH = 20 * 60;
/** Shifts the cycle so a fresh server isn't always at midnight (fraction of a day). */
const DAY_OFFSET = 0.3;
/** At full night, sneak / rustle reveal ranges shrink by this fraction. */
export const NIGHT_STEALTH_BONUS = 0.35;

/** Time of day in [0, 1): 0 = midnight, 0.25 = 06:00, 0.5 = noon, 0.75 = 18:00. */
export function timeOfDay(nowMs: number): number {
  const t = (nowMs / 1000 / DAY_LENGTH + DAY_OFFSET) % 1;
  return t < 0 ? t + 1 : t;
}

/** Sun height: -1 at midnight, 0 at 06:00 / 18:00, +1 at noon. */
export function sunElevation(t: number): number {
  return -Math.cos(t * Math.PI * 2);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return k * k * (3 - 2 * k);
}

/** 0 in daylight, 1 at full night (dusk and dawn blend smoothly). */
export function nightAmount(t: number): number {
  return 1 - smoothstep(-0.6, -0.15, sunElevation(t));
}

/** Multiplier for stealth reveal ranges (smaller at night). */
export function nightRangeScale(t: number): number {
  return 1 - NIGHT_STEALTH_BONUS * nightAmount(t);
}

/** "HH:MM" for the HUD clock. */
export function clockLabel(t: number): string {
  const minutes = Math.floor(t * 24 * 60) % (24 * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
