/**
 * Soft contact shadows under characters: a feathered dark disc on whatever they stand above
 * (street, car roof, roof deck), larger and fainter while they are in the air. All characters share
 * one InstancedMesh, so this is a single draw call however many players there are.
 */
import * as THREE from 'three';
import { floorAt } from '@street-arena/shared';

const MAX = 64;

function discTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.75)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Shadow size / strength for a character `air` meters above the surface below them. */
export function blobFor(air: number): { size: number; opacity: number } {
  const a = Math.max(0, Math.min(3, air));
  return { size: 1.05 + a * 0.35, opacity: 0.5 / (1 + a * 1.4) };
}

export class CharacterShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly opacity: THREE.InstancedBufferAttribute;
  private n = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: discTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    // Per-instance opacity (one material for everyone).
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float blobOpacity;\nvarying float vBlob;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlob = blobOpacity;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBlob;')
        .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vBlob;');
    };
    mat.customProgramCacheKey = () => 'volt-contact-blob';
    const geo = new THREE.PlaneGeometry(1, 1);
    this.opacity = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    geo.setAttribute('blobOpacity', this.opacity);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'character-contact-shadows';
  }

  begin(): void {
    this.n = 0;
  }

  /** A character at (x, z) with feet at `feetY`; `strength` 0..1 (e.g. faded while hiding). */
  add(x: number, z: number, feetY: number, strength = 1): void {
    if (this.n >= MAX || strength <= 0) return;
    const floor = floorAt({ x, z }, feetY + 0.05);
    const blob = blobFor(feetY - floor);
    this.p.set(x, floor + 0.03, z);
    this.s.set(blob.size, blob.size, 1);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.n, this.m);
    this.opacity.setX(this.n, blob.opacity * strength);
    this.n += 1;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.opacity.needsUpdate = true;
  }
}
