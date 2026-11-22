/** Fixed angled third-person camera (≈55° pitch, ~14 m) smoothly following a target. No free orbit. */
import * as THREE from 'three';
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG } from '@street-arena/shared';

const pitch = (CAMERA_PITCH_DEG * Math.PI) / 180;
const OFFSET = new THREE.Vector3(0, Math.sin(pitch) * CAMERA_DISTANCE, Math.cos(pitch) * CAMERA_DISTANCE);
const FOLLOW_RATE = 8;

export class FollowCamera {
  private readonly target = new THREE.Vector3();
  private shakeTime = 0;
  private shakeStrength = 0;
  shakeEnabled = true;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  snapTo(x: number, z: number): void {
    this.target.set(x, 0, z);
    this.apply(0);
  }

  shake(strength: number): void {
    if (!this.shakeEnabled) return;
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTime = 0.25;
  }

  update(x: number, z: number, dt: number): void {
    const k = 1 - Math.exp(-FOLLOW_RATE * dt);
    this.target.x += (x - this.target.x) * k;
    this.target.z += (z - this.target.z) * k;
    this.apply(dt);
  }

  private apply(dt: number): void {
    this.camera.position.copy(this.target).add(OFFSET);
    this.camera.lookAt(this.target.x, 0.8, this.target.z);
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const amp = this.shakeStrength * (this.shakeTime / 0.25);
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
      if (this.shakeTime === 0) this.shakeStrength = 0;
    }
  }
}
