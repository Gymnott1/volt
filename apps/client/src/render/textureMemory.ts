/**
 * GPU texture memory estimate for the render budget (dev overlay + browser smoke). WebGL can't
 * report real usage, so this adds up every texture the scene's materials use, plus the big render
 * targets (shadow map, post-processing buffers).
 */
import * as THREE from 'three';
import { gpuTextureBytes } from './budget';

const SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'lightMap',
  'bumpMap',
  'envMap',
  'clearcoatNormalMap',
] as const;

interface Sized {
  width?: number;
  height?: number;
}

/** Bytes one texture takes on the GPU (compressed data as stored; RGBA8 / float targets otherwise). */
export function textureBytes(t: THREE.Texture): number {
  if (t instanceof THREE.CompressedTexture) {
    return t.mipmaps.reduce(
      (sum: number, m: { data?: ArrayBufferView }) => sum + (m.data?.byteLength ?? 0),
      0,
    );
  }
  const img = t.image as Sized | null;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w <= 0 || h <= 0) return 0;
  const float = t.type === THREE.HalfFloatType ? 2 : t.type === THREE.FloatType ? 4 : 1;
  return gpuTextureBytes(w, h, false, t.generateMipmaps) * float;
}

/** Unique textures used by the scene's materials. */
export function sceneTextures(scene: THREE.Object3D): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) && !(o instanceof THREE.Points)) return;
    const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      const rec = m as unknown as Record<string, unknown>;
      for (const slot of SLOTS) {
        const t = rec[slot];
        if (t instanceof THREE.Texture) out.add(t);
      }
    }
  });
  if (scene instanceof THREE.Scene && scene.environment) out.add(scene.environment);
  return out;
}

/** Estimated MB: scene textures + shadow map + screen-sized buffers (`screenBuffers` RGBA16F). */
export function estimateTextureMB(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  shadowMapSize: number,
  screenBuffers: number,
): number {
  let bytes = 0;
  for (const t of sceneTextures(scene)) bytes += textureBytes(t);
  if (renderer.shadowMap.enabled) bytes += shadowMapSize * shadowMapSize * 4;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  bytes += size.x * size.y * 8 * screenBuffers;
  return bytes / 2 ** 20;
}
