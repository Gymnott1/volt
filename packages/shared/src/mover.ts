/**
 * Player movement state machine (walk / sprint / jump / roll), shared so client prediction runs
 * exactly the same code as the server. Pure: (state, input, dt) → new state.
 */
import { ARENA_WORLD, moveCircle, type CollisionWorld } from './collision.js';
import { INTERIOR, SOLID_BOXES, SOLID_CIRCLES } from './map.js';
import {
  CROUCH_SPEED,
  JUMP_CLEAR_HEIGHT,
  JUMP_COOLDOWN,
  JUMP_DURATION,
  JUMP_HEIGHT,
  MOVE_ACCEL,
  MOVE_DECEL,
  MOVE_SPEED,
  MOVE_SPEED_ATTACKING,
  PLAYER_RADIUS,
  ROLL_COOLDOWN,
  ROLL_DURATION,
  ROLL_IFRAMES,
  ROLL_SPEED,
  ROLL_STAMINA,
  SPRINT_DRAIN,
  SPRINT_SPEED,
  STAMINA_MAX,
  STAMINA_REGEN,
  STAMINA_REGEN_DELAY,
} from './constants.js';
import { dirFromAngle, sanitizeMoveVector } from './math.js';

export interface MoverState {
  x: number;
  z: number;
  stamina: number;
  /** Seconds since the jump started; -1 when on the ground. */
  jumpT: number;
  jumpCd: number;
  /** Seconds since the roll started; -1 when not rolling. */
  rollT: number;
  rollDirX: number;
  rollDirZ: number;
  rollCd: number;
  /** Seconds since stamina was last spent (regen starts after STAMINA_REGEN_DELAY). */
  restT: number;
  /** Current velocity (m/s) — movement has momentum (accelerates / decelerates smoothly). */
  vx: number;
  vz: number;
}

export interface MoverInput {
  moveX: number;
  moveZ: number;
  aim: number;
  /** Press events (the client latches them for one input). */
  jump: boolean;
  roll: boolean;
  /** Held. */
  sprint: boolean;
  /** Held (toggled on the client): crouch-walk. Sprinting stands you up. */
  crouch: boolean;
}

/** Collision world while high in the air: low props (benches, trash, hydrants) are ignored. */
export const AIR_WORLD: CollisionWorld = {
  boxes: SOLID_BOXES.filter((b) => b.height > JUMP_CLEAR_HEIGHT),
  circles: SOLID_CIRCLES.filter((c) => c.height > JUMP_CLEAR_HEIGHT),
  bounds: INTERIOR,
};

export function initialMover(x: number, z: number): MoverState {
  return {
    x,
    z,
    stamina: STAMINA_MAX,
    jumpT: -1,
    jumpCd: 0,
    rollT: -1,
    rollDirX: 0,
    rollDirZ: 1,
    rollCd: 0,
    restT: 99,
    vx: 0,
    vz: 0,
  };
}

/** Height of a jump `t` seconds in (parabola, 0 at both ends). */
export function jumpHeight(jumpT: number): number {
  if (jumpT < 0 || jumpT >= JUMP_DURATION) return 0;
  const k = jumpT / JUMP_DURATION;
  return 4 * JUMP_HEIGHT * k * (1 - k);
}

export function isRolling(s: MoverState): boolean {
  return s.rollT >= 0;
}

export function isInvulnerable(s: MoverState): boolean {
  return s.rollT >= 0 && s.rollT < ROLL_IFRAMES;
}

/**
 * Advances the mover by one step. `slowed` = attacking / reloading (no sprint, slower walk).
 * Rolls and jumps only start on a press, and only when allowed (grounded, cooldowns, stamina),
 * so spamming the buttons can't do more than the rules permit.
 */
export function stepMover(prev: MoverState, input: MoverInput, slowed: boolean, dt: number): MoverState {
  const s: MoverState = { ...prev };
  // Timers.
  s.jumpCd = Math.max(0, s.jumpCd - dt);
  s.rollCd = Math.max(0, s.rollCd - dt);
  if (s.jumpT >= 0) {
    s.jumpT += dt;
    if (s.jumpT >= JUMP_DURATION - 1e-6) {
      s.jumpT = -1;
      s.jumpCd = JUMP_COOLDOWN;
    }
  }
  if (s.rollT >= 0) {
    s.rollT += dt;
    if (s.rollT >= ROLL_DURATION - 1e-6) s.rollT = -1;
  }

  const move = sanitizeMoveVector(input.moveX, input.moveZ);
  const moving = move.x !== 0 || move.z !== 0;

  // Starts.
  if (input.roll && s.rollT < 0 && s.jumpT < 0 && s.rollCd <= 0 && s.stamina >= ROLL_STAMINA) {
    const dir = moving ? move : dirFromAngle(input.aim);
    const len = Math.hypot(dir.x, dir.z) || 1;
    s.rollT = 0;
    s.rollDirX = dir.x / len;
    s.rollDirZ = dir.z / len;
    s.rollCd = ROLL_COOLDOWN;
    s.stamina -= ROLL_STAMINA;
    s.restT = 0;
  }
  if (input.jump && s.jumpT < 0 && s.rollT < 0 && s.jumpCd <= 0) s.jumpT = 0;

  // Velocity: rolls set it directly; walking/sprinting accelerates toward the target.
  let tx = 0;
  let tz = 0;
  let sprinting = false;
  if (s.rollT >= 0) {
    s.vx = s.rollDirX * ROLL_SPEED;
    s.vz = s.rollDirZ * ROLL_SPEED;
  } else {
    if (moving) {
      sprinting = input.sprint && !slowed && s.stamina > 0;
      const crouched = input.crouch && !sprinting;
      const speed = crouched
        ? CROUCH_SPEED
        : slowed
          ? MOVE_SPEED_ATTACKING
          : sprinting
            ? SPRINT_SPEED
            : MOVE_SPEED;
      tx = move.x * speed;
      tz = move.z * speed;
    }
    const dx = tx - s.vx;
    const dz = tz - s.vz;
    const dv = Math.hypot(dx, dz);
    if (dv > 1e-9) {
      const speeding = tx * tx + tz * tz >= s.vx * s.vx + s.vz * s.vz;
      const maxDv = (speeding ? MOVE_ACCEL : MOVE_DECEL) * dt;
      const k = Math.min(1, maxDv / dv);
      s.vx += dx * k;
      s.vz += dz * k;
    }
    if (Math.abs(s.vx) < 1e-4 && Math.abs(s.vz) < 1e-4) {
      s.vx = 0;
      s.vz = 0;
    }
  }
  const vx = s.vx;
  const vz = s.vz;

  // Stamina.
  if (sprinting) {
    s.stamina = Math.max(0, s.stamina - SPRINT_DRAIN * dt);
    s.restT = 0;
  } else {
    s.restT += dt;
    if (s.restT >= STAMINA_REGEN_DELAY) s.stamina = Math.min(STAMINA_MAX, s.stamina + STAMINA_REGEN * dt);
  }

  // Move with collision (low props don't block while high in the air).
  if (vx !== 0 || vz !== 0) {
    const world: CollisionWorld = jumpHeight(s.jumpT) > JUMP_CLEAR_HEIGHT * 0.5 ? AIR_WORLD : ARENA_WORLD;
    const p = moveCircle({ x: s.x, z: s.z }, PLAYER_RADIUS, vx * dt, vz * dt, world);
    // Blocked by a wall → lose that part of the velocity (no speed build-up against walls).
    if (s.rollT < 0) {
      s.vx = (p.x - s.x) / dt;
      s.vz = (p.z - s.z) / dt;
    }
    s.x = p.x;
    s.z = p.z;
  } else if (s.jumpT < 0) {
    // Landed on top of a low prop → step off it.
    const p = moveCircle({ x: s.x, z: s.z }, PLAYER_RADIUS, 0, 0, ARENA_WORLD);
    s.x = p.x;
    s.z = p.z;
  }
  return s;
}

/** True when the mover is sprinting this step (for animation / HUD). */
export function isSprinting(s: MoverState, input: MoverInput, slowed: boolean): boolean {
  const move = sanitizeMoveVector(input.moveX, input.moveZ);
  return input.sprint && !slowed && s.stamina > 0 && s.rollT < 0 && (move.x !== 0 || move.z !== 0);
}

/** True when the mover is crouched this step (not while sprinting, jumping or rolling). */
export function isCrouching(s: MoverState, input: MoverInput, slowed: boolean): boolean {
  return input.crouch && !isSprinting(s, input, slowed) && s.rollT < 0 && s.jumpT < 0;
}
