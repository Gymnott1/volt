import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { restoreCrouch, rotateBoneWorld, type CrouchBones } from './crouchPose';

describe('crouch pose', () => {
  it('does not build up on bones the animation leaves alone', () => {
    const root = new THREE.Object3D();
    const spine = new THREE.Bone();
    root.add(spine);
    const c: CrouchBones = { thighs: [], shins: [], feet: [], spine, saved: [] };
    const axis = new THREE.Vector3(1, 0, 0);
    const frame = (): void => {
      restoreCrouch(c); // (the mixer would run here; it doesn't touch this bone)
      c.saved.push({ bone: spine, q: spine.quaternion.clone() });
      rotateBoneWorld(spine, axis, -0.38);
    };
    frame();
    const once = spine.quaternion.clone();
    for (let i = 0; i < 120; i += 1) frame();
    expect(spine.quaternion.angleTo(once)).toBeLessThan(1e-6);
    expect(2 * Math.acos(Math.min(1, Math.abs(once.w)))).toBeCloseTo(0.38, 5);
    restoreCrouch(c);
    expect(spine.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  });
});
