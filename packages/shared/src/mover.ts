/**
 * Player movement state machine (walk / sprint / crouch / jump / roll / climb), shared so client
 * prediction runs exactly the same code as the server. Pure: (state, input, dt) → new state.
 *
 * Height (v1.2): players have feet height `y` and vertical speed `vy`. Jumping is real physics
 * (same 1.1 m / 0.62 s arc as before); you can stand on the tops of props, walk off edges and fall,
 * and mid-jump you climb ("mantle") onto anything whose top is within MANTLE_REACH of your feet —
 * cars, dumpsters, crates, the fountain. Props you're above don't block you.
 */
import { floorAt, mantleTarget, moveCircle, worldAbove } from './collision.js';
import {
  CROUCH_SPEED,
  GRAVITY,
  JUMP_COOLDOWN,
  JUMP_VELOCITY,
  MANTLE_REACH,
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
  STEP_UP,
} from './constants.js';
import { dirFromAngle, sanitizeMoveVector } from './math.js';

/** Radius of the "feet" used to find what you stand on (smaller than the body). */
const FOOT_RADIUS = PLAYER_RADIUS * 0.6;

export interface MoverState {
  x: number;
  z: number;
  /** Feet height (0 = street; e.g. 1.5 standing on a car). */
  y: number;
  /** Vertical speed (m/s, up is positive). */
  vy: number;
  stamina: number;
  /** Seconds airborne (jumping or falling); -1 when standing on something. */
  jumpT: number;
  jumpCd: number;
  /** Seconds since the roll started; -1 when not rolling. */
  rollT: number;
  rollDirX: number;
  rollDirZ: number;
  rollCd: number;
  /** Seconds since stamina was last spent (regen starts after STAMINA_REGEN_DELAY). */
  restT: number;
  /** Current horizontal velocity (m/s) — movement has momentum. */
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

export function initialMover(x: number, z: number): MoverState {
  return {
    x,
    z,
    y: 0,
    vy: 0,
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

export function isAirborne(s: MoverState): boolean {
  return s.jumpT >= 0;
}

export function isRolling(s: MoverState): boolean {
  return s.rollT >= 0;
}

export function isInvulnerable(s: MoverState): boolean {
  return s.rollT >= 0 && s.rollT < ROLL_IFRAMES;
}

/**
 * Advances the mover by one step. `slowed` = attacking / reloading (no sprint, slower walk).
 * Rolls and jumps only start on a press, and only when allowed (on the ground, cooldowns,
 * stamina), so spamming the buttons can't do more than the rules permit.
 */
export function stepMover(prev: MoverState, input: MoverInput, slowed: boolean, dt: number): MoverState {
  const s: MoverState = { ...prev };
  // Timers.
  s.jumpCd = Math.max(0, s.jumpCd - dt);
  s.rollCd = Math.max(0, s.rollCd - dt);
  if (s.rollT >= 0) {
    s.rollT += dt;
    if (s.rollT >= ROLL_DURATION - 1e-6) s.rollT = -1;
  }

  const move = sanitizeMoveVector(input.moveX, input.moveZ);
  const moving = move.x !== 0 || move.z !== 0;
  const grounded = s.jumpT < 0;

  // Starts.
  if (input.roll && s.rollT < 0 && grounded && s.rollCd <= 0 && s.stamina >= ROLL_STAMINA) {
    const dir = moving ? move : dirFromAngle(input.aim);
    const len = Math.hypot(dir.x, dir.z) || 1;
    s.rollT = 0;
    s.rollDirX = dir.x / len;
    s.rollDirZ = dir.z / len;
    s.rollCd = ROLL_COOLDOWN;
    s.stamina -= ROLL_STAMINA;
    s.restT = 0;
  }
  if (input.jump && grounded && s.rollT < 0 && s.jumpCd <= 0) {
    s.jumpT = 0;
    s.vy = JUMP_VELOCITY;
  }

  // Horizontal velocity: rolls set it directly; walking/sprinting accelerates toward the target.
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

  // Horizontal move: only props taller than feet + step block you.
  if (vx !== 0 || vz !== 0) {
    const wantX = s.x + vx * dt;
    const wantZ = s.z + vz * dt;
    const p = moveCircle({ x: s.x, z: s.z }, PLAYER_RADIUS, vx * dt, vz * dt, worldAbove(s.y + STEP_UP));
    const blocked = Math.hypot(wantX - p.x, wantZ - p.z) > 1e-4;
    // Mid-air into something you can reach the top of → climb onto it.
    const climb =
      blocked && s.jumpT >= 0
        ? mantleTarget({ x: wantX, z: wantZ }, PLAYER_RADIUS, s.y, STEP_UP, MANTLE_REACH)
        : null;
    if (climb) {
      const inset = 0.25;
      s.x = Math.min(climb.maxX - inset, Math.max(climb.minX + inset, wantX + Math.sign(vx) * 0.2));
      s.z = Math.min(climb.maxZ - inset, Math.max(climb.minZ + inset, wantZ + Math.sign(vz) * 0.2));
      s.y = climb.height;
      s.vy = 0;
      s.jumpT = -1;
      s.jumpCd = JUMP_COOLDOWN;
    } else {
      // Blocked by a wall → lose that part of the velocity (no speed build-up against walls).
      if (s.rollT < 0) {
        s.vx = (p.x - s.x) / dt;
        s.vz = (p.z - s.z) / dt;
      }
      s.x = p.x;
      s.z = p.z;
    }
  }

  // Vertical: gravity while airborne; walking off an edge starts a fall.
  const floor = floorAt({ x: s.x, z: s.z }, s.y + STEP_UP, FOOT_RADIUS);
  if (s.jumpT >= 0) {
    s.jumpT += dt;
    // Exact for constant gravity (no height lost to the 20 Hz step).
    s.y += s.vy * dt - 0.5 * GRAVITY * dt * dt;
    s.vy -= GRAVITY * dt;
    if (s.y <= floor && s.vy <= 0) {
      s.y = floor;
      s.vy = 0;
      s.jumpT = -1;
      s.jumpCd = JUMP_COOLDOWN;
    }
  } else if (floor < s.y - STEP_UP - 1e-3) {
    s.jumpT = 0; // stepped off an edge: fall
    s.vy = 0;
  } else {
    // Walking down a step or onto something slightly higher.
    s.y = floor; // small steps up / staying on top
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
