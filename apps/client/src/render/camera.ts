/**
 * Player camera with three modes:
 *  - top: angled (~55° pitch) follow camera, rotatable 360° (yaw), tiltable and zoomable, with a
 *    small look-ahead toward the aim;
 *  - shoulder: over-the-shoulder third person, mouse-look (yaw + pitch), pulled in against walls;
 *  - first: first person at eye height, mouse-look.
 * In shoulder / first, the aim is where the camera looks (see `lookAngle`).
 */
import * as THREE from 'three';
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG, PLAYER_RADIUS, raycastWorld } from '@street-arena/shared';

export type CameraMode = 'top' | 'shoulder' | 'first';
export const CAMERA_MODES: readonly CameraMode[] = ['top', 'shoulder', 'first'];
/** Eye height in first person (lower when crouched). */
const EYE_HEIGHT = 1.62;
const CROUCH_EYE_HEIGHT = 1.12;
const SHOULDER_BACK = 3.4;
const SHOULDER_SIDE = 0.75;
const SHOULDER_UP = 1.95;
/** Look pitch limits (radians, negative = down). */
const MIN_PITCH = -1.05;
const MAX_PITCH = 0.7;

const FOLLOW_RATE = 9;
const YAW_RATE = 12;
const ZOOM_RATE = 10;
export const MIN_DISTANCE = 9;
export const MAX_DISTANCE = 24;
/** Tilt range around the default pitch (degrees): flatter to look around, steeper for overview. */
export const MIN_TILT = -27;
export const MAX_TILT = 22;

export class FollowCamera {
  private readonly target = new THREE.Vector3();
  private shakeTime = 0;
  private shakeStrength = 0;
  shakeEnabled = true;
  /** Rendered yaw (smoothed toward `targetYaw`). 0 = camera south of the player, looking north. */
  yaw = 0;
  private targetYaw = 0;
  private distance = CAMERA_DISTANCE;
  private targetDistance = CAMERA_DISTANCE;
  private height = 0;
  private tiltDeg = 0;
  private targetTiltDeg = 0;
  /** Current mode, and the look pitch used by shoulder / first. */
  mode: CameraMode = 'top';
  pitch = -0.12;
  private crouch = false;
  private readonly look = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Rotates the view (radians, positive = clockwise seen from above). */
  rotate(delta: number): void {
    this.targetYaw += delta;
  }

  /** Tilts the view (degrees, negative = flatter / more horizon). */
  tilt(deltaDeg: number): void {
    this.targetTiltDeg = THREE.MathUtils.clamp(this.targetTiltDeg + deltaDeg, MIN_TILT, MAX_TILT);
  }

  /** Back to the default view (nearest north-facing yaw, default tilt). */
  resetView(): void {
    this.targetYaw = Math.round(this.targetYaw / (Math.PI * 2)) * Math.PI * 2;
    this.targetTiltDeg = 0;
  }

  /** Zooms in (negative) / out (positive), in meters. */
  zoom(delta: number): void {
    this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + delta, MIN_DISTANCE, MAX_DISTANCE);
  }

  /** Steps the zoom: near → default → far → near (gamepad D-pad up). */
  stepZoom(): void {
    const steps = [MIN_DISTANCE + 1, CAMERA_DISTANCE, MAX_DISTANCE - 4];
    const next = steps.find((d) => d > this.targetDistance + 0.5) ?? steps[0] ?? CAMERA_DISTANCE;
    this.targetDistance = next;
  }

  /** Default distance adapted to the screen (narrow / portrait screens zoom out a bit). */
  setBaseDistance(d: number): void {
    this.targetDistance = THREE.MathUtils.clamp(d, MIN_DISTANCE, MAX_DISTANCE);
  }

  snapTo(x: number, z: number, y = 0): void {
    this.target.set(x, 0, z);
    this.height = y;
    this.yaw = this.targetYaw;
    this.distance = this.targetDistance;
    this.tiltDeg = this.targetTiltDeg;
    this.apply(0);
  }

  shake(strength: number): void {
    if (!this.shakeEnabled) return;
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTime = 0.25;
  }

  /** Follows (x, z) at floor height y, nudged toward the look-ahead point. */
  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.camera.fov =
      this.zoomFov ?? (mode === 'first' ? 72 : mode === 'shoulder' ? 62 : this.camera.aspect < 1.4 ? 50 : 45);
    this.camera.near = mode === 'top' ? 0.5 : 0.08;
    this.camera.updateProjectionMatrix();
    this.yaw = this.targetYaw;
  }

  /** Scope zoom: field of view while looking through a scope (null = the mode's own). */
  zoomFov: number | null = null;

  /** Turns the first-person / shoulder view to look along an aim angle. */
  faceAim(aim: number): void {
    this.targetYaw = Math.atan2(-Math.cos(aim), -Math.sin(aim));
    this.yaw = this.targetYaw;
    this.pitch = 0;
  }

  /** View direction state, to restore after a temporary view (the scope). */
  saveView(): { yaw: number; targetYaw: number; pitch: number } {
    return { yaw: this.yaw, targetYaw: this.targetYaw, pitch: this.pitch };
  }

  restoreView(v: { yaw: number; targetYaw: number; pitch: number }): void {
    this.yaw = v.yaw;
    this.targetYaw = v.targetYaw;
    this.pitch = v.pitch;
  }

  /** Mouse / stick look in shoulder / first (radians). */
  lookBy(dYaw: number, dPitch: number): void {
    this.targetYaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, MIN_PITCH, MAX_PITCH);
  }

  /** Crouching lowers the first-person eye. */
  setCrouching(c: boolean): void {
    this.crouch = c;
  }

  /** Direction the camera looks, as an aim angle (x/z convention: dir = (cos, sin)). */
  get lookAngle(): number {
    return Math.atan2(-Math.cos(this.yaw), -Math.sin(this.yaw));
  }

  /** Where the look ray meets the ground (meters ahead), for grenade throws. */
  get lookDistance(): number {
    const eye = this.mode === 'first' ? EYE_HEIGHT : SHOULDER_UP;
    if (this.pitch > -0.06) return 15;
    return THREE.MathUtils.clamp(eye / Math.tan(-this.pitch), 3, 15);
  }

  update(x: number, z: number, dt: number, lookX = 0, lookZ = 0, y = 0): void {
    if (this.mode !== 'top') {
      this.applyLook(x, z, y, dt);
      return;
    }
    const k = 1 - Math.exp(-FOLLOW_RATE * dt);
    this.target.x += (x + lookX - this.target.x) * k;
    this.target.z += (z + lookZ - this.target.z) * k;
    this.height += (y - this.height) * k;
    this.yaw += (this.targetYaw - this.yaw) * (1 - Math.exp(-YAW_RATE * dt));
    this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-ZOOM_RATE * dt));
    this.tiltDeg += (this.targetTiltDeg - this.tiltDeg) * (1 - Math.exp(-YAW_RATE * dt));
    this.apply(dt);
  }

  /** Shoulder / first person: camera follows the player exactly, mouse-look direction. */
  private applyLook(x: number, z: number, y: number, dt: number): void {
    this.yaw = this.targetYaw; // 1:1 mouse look, no smoothing
    this.target.set(x, 0, z);
    this.height = y;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    if (this.mode === 'first') {
      const eye = (this.crouch ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) + y;
      this.camera.position.set(x + fx * 0.18, eye, z + fz * 0.18);
    } else {
      // Behind and over the right shoulder; pulled in when a wall is behind the player.
      const rx = -fz;
      const rz = fx;
      let back = SHOULDER_BACK;
      const want = { x: x - fx * back + rx * SHOULDER_SIDE, z: z - fz * back + rz * SHOULDER_SIDE };
      const hit = raycastWorld({ x, z }, want);
      if (hit !== null) back = Math.max(0.6, back * hit - PLAYER_RADIUS);
      this.camera.position.set(
        x - fx * back * cp + rx * SHOULDER_SIDE,
        SHOULDER_UP + y - sp * back * 0.6,
        z - fz * back * cp + rz * SHOULDER_SIDE,
      );
    }
    this.look.set(
      this.camera.position.x + fx * cp * 10,
      this.camera.position.y + sp * 10,
      this.camera.position.z + fz * cp * 10,
    );
    this.camera.lookAt(this.look);
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const amp = this.shakeStrength * 0.4 * (this.shakeTime / 0.25);
      this.camera.rotation.x += (Math.random() - 0.5) * amp * 0.2;
      this.camera.rotation.y += (Math.random() - 0.5) * amp * 0.2;
      if (this.shakeTime === 0) this.shakeStrength = 0;
    }
  }

  private apply(dt: number): void {
    // Slightly flatter pitch when zoomed out for a more "3D" view of the street.
    const pitch = THREE.MathUtils.degToRad(
      CAMERA_PITCH_DEG + this.tiltDeg + (CAMERA_DISTANCE - this.distance) * 0.6,
    );
    const horiz = Math.cos(pitch) * this.distance;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * horiz,
      this.height + Math.sin(pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.lookAt(this.target.x, this.height + 0.8, this.target.z);
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const amp = this.shakeStrength * (this.shakeTime / 0.25);
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
      if (this.shakeTime === 0) this.shakeStrength = 0;
    }
  }
}

/** Rotates a screen-space move vector (x right, z down/back) into world space for a camera yaw. */
export function cameraRelative(mx: number, mz: number, yaw: number): { x: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: mx * c + mz * s, z: -mx * s + mz * c };
}
