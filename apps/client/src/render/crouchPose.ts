/**
 * Crouch pose helpers: bend bones about a world-space axis on top of whatever the animation set,
 * without the offsets building up from frame to frame.
 */
import * as THREE from 'three';

const qParent = new THREE.Quaternion();
const qAxis = new THREE.Quaternion();
const qTmp = new THREE.Quaternion();

export interface CrouchBones {
  thighs: THREE.Object3D[];
  shins: THREE.Object3D[];
  feet: THREE.Object3D[];
  spine: THREE.Object3D | null;
  /**
   * Each bent bone's rotation from before the crouch offset was added. It's restored before the
   * next mixer update: bones the playing clips don't animate would otherwise keep the offset
   * and bend further every frame (the body folding over / spinning).
   */
  saved: { bone: THREE.Object3D; q: THREE.Quaternion }[];
}

/** Undoes last frame's crouch offsets (see CrouchBones.saved). */
export function restoreCrouch(c: CrouchBones): void {
  for (const { bone, q } of c.saved) bone.quaternion.copy(q);
  c.saved.length = 0;
}

/** Rotates `bone` by `angle` about a world-space axis (keeps the animated pose underneath). */
export function rotateBoneWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  const parent = bone.parent;
  if (!parent) return;
  parent.updateWorldMatrix(true, false);
  parent.getWorldQuaternion(qParent);
  qAxis.setFromAxisAngle(axis, angle);
  // local' = P⁻¹ · R · P · local
  qTmp.copy(qParent).invert().multiply(qAxis).multiply(qParent);
  bone.quaternion.premultiply(qTmp);
  bone.updateMatrixWorld(true);
}
