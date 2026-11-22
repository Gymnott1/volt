/**
 * Dev-only: renders the game's real CharacterView (loadAssets → CharacterView) with each weapon,
 * to tune character + weapon presentation. Served at /asset-preview.html?mode=characters.
 */
import * as THREE from 'three';
import { loadAssets } from '../render/assets';
import { CharacterView } from '../render/character';

export async function characterPreview(): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2f38);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  scene.add(new THREE.GridHelper(20, 20));
  const models = await loadAssets(() => undefined);
  const weapons = ['fists', 'bat', 'knife', 'pistol', 'shotgun'];
  const views: CharacterView[] = [];
  weapons.forEach((w, i) => {
    const v = new CharacterView(`preview-${i}`, models, i === 0, false);
    v.setWeapon(w);
    v.setTransform(
      i * 1.6 - 3.2,
      0,
      Math.PI / 2 + (new URLSearchParams(location.search).has('side') ? -Math.PI / 2 : 0),
    );
    scene.add(v.root);
    views.push(v);
  });
  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 2.2, 7.5);
  camera.lookAt(0, 0.9, 0);
  const info = document.getElementById('info');
  const box = new THREE.Box3().setFromObject(views[0]?.root ?? new THREE.Object3D());
  if (info)
    info.textContent = `characters=${models.characters.length} first bbox=${box
      .getSize(new THREE.Vector3())
      .toArray()
      .map((n) => n.toFixed(2))
      .join('x')}`;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    for (const v of views) v.update(dt);
    renderer.render(scene, camera);
  });
  Object.assign(window, { __previewReady: true });
}
