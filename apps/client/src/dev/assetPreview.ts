/**
 * Dev-only asset preview (served by `vite` at /asset-preview.html, not part of the production build).
 * Shows every model under public/assets/models with axes (red = +X, green = +Y, blue = +Z).
 * Query: ?filter=weapons to show one folder.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import assetList from 'virtual:asset-list';

import { characterPreview } from './characterPreview';
import { mapPreview } from './mapPreview';

const params = new URLSearchParams(location.search);
if (params.get('mode') === 'characters') {
  await characterPreview();
  throw new Error('stop'); // characters mode replaces the model grid
}
if (params.get('mode') === 'map') {
  await mapPreview();
  throw new Error('stop');
}
const filter = params.get('filter') ?? '';
const files = assetList.filter((f) => f.endsWith('.glb') && f.includes(filter));
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2f38);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(3, 6, 4);
scene.add(sun);
const cols = Math.ceil(Math.sqrt(files.length));
const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 500);
const span = Math.max(cols * 3, 5);
const mid = ((cols - 1) * 3) / 2;
camera.position.set(mid + span * 0.35, span * 0.55, mid + span * 1.1);
camera.lookAt(mid, 0.8, mid);
const info = document.getElementById('info');
const lines: string[] = [];
const loader = new GLTFLoader();
const mixers: THREE.AnimationMixer[] = [];

await Promise.all(
  files.map(async (f, i) => {
    const gltf = await loader.loadAsync(`/assets/${f}`);
    const obj = gltf.scene;
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const s = 2 / Math.max(size.x, size.y, size.z);
    const holder = new THREE.Group();
    obj.scale.setScalar(s);
    holder.add(obj);
    holder.add(new THREE.AxesHelper(1.2));
    holder.position.set((i % cols) * 3, 0, Math.floor(i / cols) * 3);
    scene.add(holder);
    const bones: string[] = [];
    obj.traverse((o) => {
      if (o instanceof THREE.Bone && /hand|arm|wrist|fist/i.test(o.name)) bones.push(o.name);
    });
    if (gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(obj);
      const idle = gltf.animations.find((a) => /idle/i.test(a.name)) ?? gltf.animations[0];
      if (idle) mixer.clipAction(idle).play();
      mixers.push(mixer);
    }
    lines.push(
      `#${i} ${f}  size=${size
        .toArray()
        .map((v) => v.toFixed(2))
        .join('x')}  bones=${bones.join(',')}`,
    );
  }),
);
if (info) info.textContent = lines.sort().join('\n');
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  for (const m of mixers) m.update(dt);
  renderer.render(scene, camera);
});
Object.assign(window, { __previewReady: true });
