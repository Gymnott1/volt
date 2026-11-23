/**
 * Renders the real 3D district once from straight above (orthographic, north up) into a canvas,
 * used as the minimap image — so the map shows the actual streets, cars, roofs and hedges.
 */
import * as THREE from 'three';
import { WORLD_HALF } from '@street-arena/shared';
import type { SceneContext } from './scene';

export function renderMapSnapshot(ctx: SceneContext, size = 1024): HTMLCanvasElement {
  const { renderer, scene } = ctx;
  const cam = new THREE.OrthographicCamera(-WORLD_HALF, WORLD_HALF, WORLD_HALF, -WORLD_HALF, 1, 300);
  cam.position.set(0, 150, 0);
  cam.up.set(0, 0, -1); // screen up = north (-Z), screen right = east (+X)
  cam.lookAt(0, 0, 0);
  const target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;

  const fog = scene.fog;
  const shadows = renderer.shadowMap.enabled;
  scene.fog = null;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(target);
  renderer.render(scene, cam);
  renderer.setRenderTarget(null);
  scene.fog = fog;
  renderer.shadowMap.enabled = shadows;

  const pixels = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
  target.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const img = g.createImageData(size, size);
  // WebGL rows are bottom-up; canvas rows are top-down.
  const row = size * 4;
  for (let y = 0; y < size; y += 1) {
    img.data.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
  }
  g.putImageData(img, 0, 0);
  return canvas;
}
