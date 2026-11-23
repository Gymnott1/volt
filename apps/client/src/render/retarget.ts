/**
 * Runtime animation retargeting between rigs with the same bone names but differently oriented
 * bones (the Quaternius women use other rest rotations than the men whose clips we share — played
 * as-is their arms bend backwards). For each sampled frame, every bone's world-space rotation
 * relative to the source rest pose is applied to the target's own rest pose, then turned back into
 * local rotations down the target hierarchy. Done once per rig at load.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const SAMPLE_FPS = 30;

function nodesByName(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const m = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    if (o.name && !m.has(o.name)) m.set(o.name, o);
  });
  return m;
}

/** Largest rest-rotation difference (radians) between same-named bones of two rigs. */
export function restDifference(a: THREE.Object3D, b: THREE.Object3D, names: readonly string[]): number {
  const na = nodesByName(a);
  const nb = nodesByName(b);
  let worst = 0;
  for (const n of names) {
    const x = na.get(n);
    const y = nb.get(n);
    if (x && y) worst = Math.max(worst, x.quaternion.angleTo(y.quaternion));
  }
  return worst;
}

/**
 * Re-bakes `clip` (made for `sourceRig`) for `targetRig`. Both rigs must be in their rest pose.
 * Rotation tracks are re-sampled at SAMPLE_FPS; position tracks are kept as they are.
 */
export function retargetClip(
  clip: THREE.AnimationClip,
  sourceRig: THREE.Object3D,
  targetRig: THREE.Object3D,
): THREE.AnimationClip {
  const src = cloneSkinned(sourceRig);
  src.updateMatrixWorld(true);
  targetRig.updateMatrixWorld(true);
  const srcNodes = nodesByName(src);
  const animated = new Set(
    clip.tracks
      .filter((t) => t.name.endsWith('.quaternion'))
      .map((t) => t.name.slice(0, -'.quaternion'.length)),
  );
  // Target bones in parent-before-child order that the clip animates.
  const order: THREE.Object3D[] = [];
  targetRig.traverse((o) => {
    if (animated.has(o.name) && srcNodes.has(o.name)) order.push(o);
  });
  const srcRestW = new Map<string, THREE.Quaternion>();
  const tgtRestW = new Map<string, THREE.Quaternion>();
  for (const o of order) {
    srcRestW.set(
      o.name,
      srcNodes.get(o.name)?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion(),
    );
    tgtRestW.set(o.name, o.getWorldQuaternion(new THREE.Quaternion()));
  }
  // World rotation of each target bone's parent at rest (used when the parent isn't animated).
  const parentRestW = new Map<string, THREE.Quaternion>();
  for (const o of order)
    parentRestW.set(o.name, o.parent?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion());

  const mixer = new THREE.AnimationMixer(src);
  mixer.clipAction(clip).play();
  const frames = Math.max(2, Math.ceil(clip.duration * SAMPLE_FPS) + 1);
  const times = new Float32Array(frames);
  const values = new Map<string, Float32Array>();
  for (const o of order) values.set(o.name, new Float32Array(frames * 4));
  const animW = new Map<string, THREE.Quaternion>();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  for (let f = 0; f < frames; f += 1) {
    const t = Math.min(clip.duration, f / SAMPLE_FPS);
    times[f] = t;
    mixer.setTime(t);
    src.updateMatrixWorld(true);
    animW.clear();
    for (const o of order) {
      const s = srcNodes.get(o.name);
      if (!s) continue;
      // delta = srcWorld · srcRestWorld⁻¹ ; targetWorld = delta · targetRestWorld
      s.getWorldQuaternion(qa);
      const delta = qa.multiply(qb.copy(srcRestW.get(o.name) ?? qb.identity()).invert());
      const world = delta.clone().multiply(tgtRestW.get(o.name) ?? new THREE.Quaternion());
      animW.set(o.name, world);
      const parentW =
        (o.parent && animW.get(o.parent.name)) ?? parentRestW.get(o.name) ?? new THREE.Quaternion();
      const local = parentW.clone().invert().multiply(world);
      values.get(o.name)?.set([local.x, local.y, local.z, local.w], f * 4);
    }
  }
  mixer.stopAllAction();
  const tracks: THREE.KeyframeTrack[] = [];
  for (const o of order) {
    const v = values.get(o.name);
    if (v) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, v));
  }
  for (const t of clip.tracks) if (!t.name.endsWith('.quaternion')) tracks.push(t.clone());
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
