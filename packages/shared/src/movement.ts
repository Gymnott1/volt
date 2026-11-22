/**
 * Player movement step — shared so the client's prediction runs the exact same code as the server.
 */
import { moveCircle, type CollisionWorld, ARENA_WORLD } from './collision.js';
import { MOVE_SPEED, MOVE_SPEED_ATTACKING, PLAYER_RADIUS } from './constants.js';
import type { Vec2 } from './math.js';
import { sanitizeMoveVector } from './math.js';

export interface MoveIntent {
  moveX: number;
  moveZ: number;
}

export function moveSpeed(slowed: boolean): number {
  return slowed ? MOVE_SPEED_ATTACKING : MOVE_SPEED;
}

/**
 * Advances a player position by one simulation step.
 * The intent is sanitized (clamped to [-1,1] per axis, normalized), so no input can exceed `speed`.
 */
export function stepMovement(
  pos: Vec2,
  intent: MoveIntent,
  slowed: boolean,
  dt: number,
  world: CollisionWorld = ARENA_WORLD,
): Vec2 {
  const dir = sanitizeMoveVector(intent.moveX, intent.moveZ);
  if (dir.x === 0 && dir.z === 0) return { x: pos.x, z: pos.z };
  const speed = moveSpeed(slowed);
  return moveCircle(pos, PLAYER_RADIUS, dir.x * speed * dt, dir.z * speed * dt, world);
}
