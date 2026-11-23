/**
 * Portraits of every character model for the character picker, rendered once with the game's own
 * renderer from the real animated models (idle pose, 3/4 view, transparent background).
 */
import * as THREE from 'three';
import type { ModelLibrary } from './assets';
import { CharacterView } from './character';
import type { SceneContext } from './scene';

const W = 160;
const H = 200;

export function renderCharacterThumbs(ctx: SceneContext, models: ModelLibrary): HTMLCanvasElement[] {
  const { renderer } = ctx;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xeef4ff, 0x40362c, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 4, 3);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(28, W / H, 0.1, 20);
  cam.position.set(0, 1.15, 3.6);
  cam.lookAt(0, 0.92, 0);
  const target = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const pixels = new Uint8Array(W * H * 4);
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const shadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0x000000, 0);
  const out: HTMLCanvasElement[] = [];
  for (let i = 0; i < models.characters.length; i += 1) {
    const view = new CharacterView(`thumb-${i}`, models, false, false, { skin: i, accent: 6 });
    scene.add(view.root);
    const frame = {
      x: 0,
      z: 0,
      aim: Math.PI / 2 - 0.45, // 3/4 view toward the camera
      alive: true,
      protected: false,
      weapon: 'fists',
      height: 0,
      airborne: false,
      rolling: false,
      sprinting: false,
      reloading: false,
      crouching: false,
      stealth: 0,
    };
    for (let k = 0; k < 4; k += 1) view.update(0.25, frame); // settle into the idle pose
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    view.dispose();
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (g) {
      const img = g.createImageData(W, H);
      const row = W * 4;
      for (let y = 0; y < H; y += 1) img.data.set(pixels.subarray((H - 1 - y) * row, (H - y) * row), y * row);
      g.putImageData(img, 0, 0);
    }
    out.push(c);
  }
  renderer.setClearColor(prevClear, prevAlpha);
  renderer.shadowMap.enabled = shadows;
  target.dispose();
  return out;
}
