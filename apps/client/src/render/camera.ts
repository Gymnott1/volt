/**
 * Third-person follow camera: angled (~55° pitch), smoothly following the player, rotatable
 * 360° around them (yaw) and zoomable. A small look-ahead toward the aim keeps the action in view.
 */
import * as THREE from 'three';
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG } from '@street-arena/shared';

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
  update(x: number, z: number, dt: number, lookX = 0, lookZ = 0, y = 0): void {
    const k = 1 - Math.exp(-FOLLOW_RATE * dt);
    this.target.x += (x + lookX - this.target.x) * k;
    this.target.z += (z + lookZ - this.target.z) * k;
    this.height += (y - this.height) * k;
    this.yaw += (this.targetYaw - this.yaw) * (1 - Math.exp(-YAW_RATE * dt));
    this.distance += (this.targetDistance - this.distance) * (1 - Math.exp(-ZOOM_RATE * dt));
    this.tiltDeg += (this.targetTiltDeg - this.tiltDeg) * (1 - Math.exp(-YAW_RATE * dt));
    this.apply(dt);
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
