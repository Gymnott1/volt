/**
 * Procedural low-poly humanoid built as ONE rigid-skinned mesh (1 draw call per character).
 * Each box is weighted 100% to a bone; colors come from vertex colors.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ProceduralRig {
  mesh: THREE.SkinnedMesh;
  material: THREE.MeshStandardMaterial;
  base: THREE.Bone;
  hips: THREE.Bone;
  torso: THREE.Bone;
  head: THREE.Bone;
  armL: THREE.Bone;
  armR: THREE.Bone;
  hand: THREE.Bone;
  legL: THREE.Bone;
  legR: THREE.Bone;
  ring: THREE.Bone;
}

export interface CharacterColors {
  shirt: number;
  skin: number;
  pants: number;
  hair: number;
  ring: number;
}

const HIP_Y = 0.86;

function bone(name: string, x: number, y: number, z: number, parent?: THREE.Bone): THREE.Bone {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  parent?.add(b);
  return b;
}

/** A box placed in model (bind-pose) space, bound to bone `index`, painted `color`. */
function part(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  index: number,
  color: number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const colors = new Float32Array(n * 3);
  const c = new THREE.Color(color).convertSRGBToLinear();
  for (let i = 0; i < n; i += 1) {
    skinIndex[i * 4] = index;
    skinWeight[i * 4] = 1;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

export function buildProceduralCharacter(colors: CharacterColors): ProceduralRig {
  const base = bone('base', 0, 0, 0);
  const ring = bone('ring', 0, 0, 0, base);
  const hips = bone('hips', 0, HIP_Y, 0, base);
  const torso = bone('torso', 0, 0, 0, hips);
  const head = bone('head', 0, 0.66, 0, torso);
  const armL = bone('armL', -0.35, 0.56, 0, torso);
  const armR = bone('armR', 0.35, 0.56, 0, torso);
  const hand = bone('hand', 0, -0.6, 0.04, armR);
  const legL = bone('legL', -0.13, 0, 0, hips);
  const legR = bone('legR', 0.13, 0, 0, hips);
  const bones = [base, ring, hips, torso, head, armL, armR, hand, legL, legR];
  const idx = (b: THREE.Bone): number => bones.indexOf(b);

  const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
  const torsoY = HIP_Y;
  const shoulderY = HIP_Y + 0.56;
  const parts = [
    part(box(0.52, 0.62, 0.3), 0, torsoY + 0.31, 0, idx(torso), colors.shirt),
    part(box(0.34, 0.34, 0.34), 0, torsoY + 0.82, 0, idx(head), colors.skin),
    part(box(0.36, 0.1, 0.36), 0, torsoY + 1.01, 0, idx(head), colors.hair),
    // eyes give a readable facing direction
    part(box(0.06, 0.06, 0.02), -0.08, torsoY + 0.86, 0.175, idx(head), 0x1b1b1b),
    part(box(0.06, 0.06, 0.02), 0.08, torsoY + 0.86, 0.175, idx(head), 0x1b1b1b),
    part(box(0.16, 0.5, 0.16), -0.35, shoulderY - 0.25, 0, idx(armL), colors.shirt),
    part(box(0.14, 0.14, 0.14), -0.35, shoulderY - 0.56, 0, idx(armL), colors.skin),
    part(box(0.16, 0.5, 0.16), 0.35, shoulderY - 0.25, 0, idx(armR), colors.shirt),
    part(box(0.14, 0.14, 0.14), 0.35, shoulderY - 0.56, 0, idx(armR), colors.skin),
    part(box(0.2, 0.7, 0.22), -0.13, HIP_Y - 0.35, 0, idx(legL), colors.pants),
    part(box(0.2, 0.12, 0.3), -0.13, HIP_Y - 0.78, 0.04, idx(legL), 0x222222),
    part(box(0.2, 0.7, 0.22), 0.13, HIP_Y - 0.35, 0, idx(legR), colors.pants),
    part(box(0.2, 0.12, 0.3), 0.13, HIP_Y - 0.78, 0.04, idx(legR), 0x222222),
    part(new THREE.RingGeometry(0.52, 0.64, 28).rotateX(-Math.PI / 2), 0, 0.06, 0, idx(ring), colors.ring),
  ];
  const geometry = mergeGeometries(parts, false);
  if (!geometry) throw new Error('failed to merge character geometry');
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.add(base);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  return { mesh, material, base, hips, torso, head, armL, armR, hand, legL, legR, ring };
}

export const PROCEDURAL_HIP_Y = HIP_Y;
