/**
 * Mixamo animation retargeting: copies every clip from raw/animations/*.fbx onto a character so all
 * characters share one animation set.
 *
 * Mixamo rigs use the same bone names, so clips bind by name (after `canonicalBoneName`). Only
 * rotations are copied, plus the hips translation scaled by the ratio of hip heights (a shorter
 * character doesn't float or sink). Other bones' translations are dropped so each character keeps its
 * own proportions. Locomotion clips are made "in place" (the server moves the player).
 */
import type { Accessor, Document, Node } from '@gltf-transform/core';
import { CHARACTER_CLIPS, type CharacterClip } from '@street-arena/shared';
import { canonicalBoneName } from './normalize.js';

/** Clips whose root motion is removed (horizontal hips drift). */
const IN_PLACE: ReadonlySet<CharacterClip> = new Set(['run', 'walk', 'run-back', 'strafe-left', 'strafe-right']);

export function isClipName(s: string): s is CharacterClip {
  return (CHARACTER_CLIPS as readonly string[]).includes(s);
}

function bonesByName(doc: Document): Map<string, Node> {
  const out = new Map<string, Node>();
  for (const skin of doc.getRoot().listSkins())
    for (const j of skin.listJoints()) out.set(canonicalBoneName(j.getName()), j);
  // Animation-only files ("Without Skin") may have no skin: fall back to every node.
  if (out.size === 0) for (const n of doc.getRoot().listNodes()) out.set(canonicalBoneName(n.getName()), n);
  return out;
}

/** Rest height of the hips above the rig root (in the file's own units). */
function hipsHeight(doc: Document): number {
  const hips = bonesByName(doc).get('Hips');
  return hips ? Math.abs(hips.getTranslation()[1]) : 0;
}

function copyAccessor(target: Document, src: Accessor, map?: (a: Float32Array) => void): Accessor {
  const n = src.getCount();
  const size = src.getElementSize();
  const arr = new Float32Array(n * size);
  const el: number[] = [];
  // getElement also decodes normalised integer keys (quantised clips) to floats.
  for (let i = 0; i < n; i += 1) arr.set(src.getElement(i, el), i * size);
  map?.(arr);
  return target.createAccessor().setType(src.getType()).setArray(arr);
}

/**
 * Adds the first animation of `animDoc` to `charDoc` as clip `name`. Returns the number of channels
 * copied (0 = nothing matched the character's bones).
 */
export function addClip(charDoc: Document, animDoc: Document, name: CharacterClip): number {
  const src = animDoc.getRoot().listAnimations()[0];
  if (!src) return 0;
  const charBones = bonesByName(charDoc);
  const animBones = bonesByName(animDoc);
  const animNames = new Map<Node, string>();
  for (const [n, node] of animBones) animNames.set(node, n);
  const srcHips = hipsHeight(animDoc);
  const dstHips = hipsHeight(charDoc);
  const hipScale = srcHips > 0 && dstHips > 0 ? dstHips / srcHips : 1;
  const buffer = charDoc.getRoot().listBuffers()[0] ?? charDoc.createBuffer();
  const clip = charDoc.createAnimation(name);
  let copied = 0;
  for (const ch of src.listChannels()) {
    const node = ch.getTargetNode();
    const path = ch.getTargetPath();
    const sampler = ch.getSampler();
    const input = sampler?.getInput();
    const output = sampler?.getOutput();
    if (!node || !path || !sampler || !input || !output) continue;
    const bone = animNames.get(node) ?? canonicalBoneName(node.getName());
    const target = charBones.get(bone);
    if (!target) continue;
    const isHips = bone === 'Hips';
    if (path === 'scale' || path === 'weights') continue;
    if (path === 'translation' && !isHips) continue;
    const out = copyAccessor(charDoc, output, (a) => {
      if (path !== 'translation') return;
      const x0 = a[0] ?? 0;
      const z0 = a[2] ?? 0;
      for (let i = 0; i < a.length; i += 3) {
        a[i] = IN_PLACE.has(name) ? x0 : (a[i] ?? 0) * hipScale;
        a[i + 1] = (a[i + 1] ?? 0) * hipScale;
        a[i + 2] = IN_PLACE.has(name) ? z0 : (a[i + 2] ?? 0) * hipScale;
      }
    }).setBuffer(buffer);
    const inp = copyAccessor(charDoc, input).setBuffer(buffer);
    const s = charDoc.createAnimationSampler().setInput(inp).setOutput(out).setInterpolation(sampler.getInterpolation());
    clip.addSampler(s).addChannel(charDoc.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(s));
    copied += 1;
  }
  if (copied === 0) clip.dispose();
  return copied;
}

/** Removes animations that came with the character file (we use the shared set only). */
export function dropOwnAnimations(doc: Document): void {
  for (const a of doc.getRoot().listAnimations()) a.dispose();
}
