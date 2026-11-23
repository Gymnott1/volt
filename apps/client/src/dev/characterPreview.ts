/**
 * Dev-only: renders the game's real CharacterView (loadAssets → CharacterView) holding weapons,
 * to tune character + weapon presentation. /asset-preview.html?mode=characters
 * Params: weapons=fists,bat,... · side=1 (side view) · attack=<seconds> · run=1 · crouch=1 · seed=<n>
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
  scene.add(new THREE.GridHelper(40, 40));
  const models = await loadAssets(() => undefined);
  const params = new URLSearchParams(location.search);
  const weapons = (params.get('weapons') ?? 'fists,bat,knife,pistol,shotgun').split(',');
  const aim = Math.PI / 2 + (params.has('side') ? -Math.PI / 2 : 0);
  const seed = Number(params.get('seed') ?? 0);
  const views = weapons.map((w, i) => {
    const v = new CharacterView(`preview-${i + seed}`, models, i === 0, false);
    scene.add(v.root);
    return { v, w, x: (i - (weapons.length - 1) / 2) * 1.6 };
  });
  const attackEvery = Number(params.get('attack') ?? 0);
  const run = params.has('run');
  const crouch = params.has('crouch');
  let nextAttack = 0.4;
  let t = 0;
  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 100);
  const info = document.getElementById('info');
  const meshCounts = views.map(({ v }) => {
    let n = 0;
    v.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) n += 1;
    });
    return n;
  });
  if (info) {
    info.textContent = `characters=${models.characters.length} weapons=${weapons.join(',')} skinnedMeshes=${meshCounts.join(',')}`;
  }
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    t += dt;
    if (attackEvery > 0 && t >= nextAttack) {
      nextAttack = t + attackEvery;
      for (const { v, w } of views) v.playAttack(w, 1);
    }
    const dz = run ? t * (crouch ? 3.2 : 5) : 0;
    for (const { v, w, x } of views) {
      v.update(dt, {
        x,
        z: dz,
        aim,
        alive: true,
        protected: false,
        weapon: w,
        height: 0,
        airborne: false,
        rolling: false,
        sprinting: false,
        reloading: false,
        crouching: crouch,
        stealth: 0,
      });
    }
    camera.position.set(0, 2.2, 7.5 + dz);
    camera.lookAt(0, 0.9, dz);
    renderer.render(scene, camera);
  });
  Object.assign(window, { __previewReady: true });
}
