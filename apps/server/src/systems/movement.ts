/** Server movement system: applies queued inputs with the server's own fixed dt. */
import {
  MAX_INPUT_QUEUE,
  PLAYER_RADIUS,
  TICK_DT,
  STEP_UP,
  initialMover,
  worldAbove,
  isCrouching,
  isSprinting,
  moveCircle,
  stepMover,
  wrapAngle,
  type InputMessage,
  type MoverState,
} from '@street-arena/shared';
import type { MoverFields, SimPlayer } from '../sim/types.js';

export function freshMoverFields(): MoverFields {
  const { x: _x, z: _z, ...rest } = initialMover(0, 0);
  return rest;
}

export function moverOf(p: SimPlayer): MoverState {
  return { ...p.mv, x: p.pos.x, z: p.pos.z };
}

/** Max inputs that may be processed in one tick (1 per tick + catch-up after jitter). */
export const MAX_MOVE_CREDITS = 3;
/** Knockback is applied over this many seconds. */
const KNOCKBACK_TIME = 0.15;

/** Queues a validated input. Oldest inputs are discarded when the queue is full. */
export function enqueueInput(p: SimPlayer, input: InputMessage): void {
  if (input.seq <= p.ack) return; // stale / replayed
  const last = p.inputQueue[p.inputQueue.length - 1];
  if (last && input.seq <= last.seq) return; // out of order / duplicate
  p.inputQueue.push(input);
  while (p.inputQueue.length > MAX_INPUT_QUEUE) p.inputQueue.shift();
}

export function isSlowed(p: SimPlayer, now: number): boolean {
  return now < p.slowUntil || p.reloadEndsAt > 0;
}

/** Applies one input's movement + aim. The client's values are only intentions. */
export function applyMovementInput(p: SimPlayer, input: InputMessage, now: number): void {
  p.aim = wrapAngle(input.aim);
  const slowed = isSlowed(p, now);
  const before = moverOf(p);
  p.sprinting = isSprinting(before, input, slowed);
  p.crouching = isCrouching(before, input, slowed);
  const { x, z, ...rest } = stepMover(before, input, slowed, TICK_DT);
  p.pos = { x, z };
  p.mv = rest;
}

/**
 * Pops inputs for this tick, limited by move credits so a client can never move faster
 * than one input per server tick on average (speed-hack proof).
 */
export function takeInputsForTick(p: SimPlayer): InputMessage[] {
  p.moveCredits = Math.min(MAX_MOVE_CREDITS, p.moveCredits + 1);
  const out: InputMessage[] = [];
  while (p.moveCredits >= 1 && p.inputQueue.length > 0) {
    const next = p.inputQueue.shift();
    if (!next) break;
    out.push(next);
    p.moveCredits -= 1;
  }
  return out;
}

/** Starts a knockback push of `distance` meters away from `from`. */
export function startKnockback(p: SimPlayer, fromX: number, fromZ: number, distance: number): void {
  let dx = p.pos.x - fromX;
  let dz = p.pos.z - fromZ;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) {
    dx = Math.cos(p.aim + Math.PI);
    dz = Math.sin(p.aim + Math.PI);
  } else {
    dx /= len;
    dz /= len;
  }
  p.knockback = { x: dx * distance, z: dz * distance };
}

/** Applies a slice of the pending knockback, colliding with the world. */
export function applyKnockback(p: SimPlayer): void {
  const k = p.knockback;
  const remaining = Math.hypot(k.x, k.z);
  if (remaining < 1e-3) {
    p.knockback = { x: 0, z: 0 };
    return;
  }
  const fraction = Math.min(1, TICK_DT / KNOCKBACK_TIME);
  const sx = k.x * fraction;
  const sz = k.z * fraction;
  p.pos = moveCircle(p.pos, PLAYER_RADIUS, sx, sz, worldAbove(p.mv.y + STEP_UP));
  p.knockback = { x: k.x - sx, z: k.z - sz };
}
