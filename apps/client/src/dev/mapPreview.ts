/**
 * Dev-only map QA: renders the real map with the in-game camera at several player positions
 * (grid of viewports in one frame) so occlusion/cutaway glitches are easy to spot.
 * /asset-preview.html?mode=map[&points=x,z;x,z...][&times=0.5,0.8,0 (time of day per viewport)]
 */
import * as THREE from 'three';
import { CAMERA_DISTANCE, CAMERA_PITCH_DEG } from '@street-arena/shared';
import { loadAssets } from '../render/assets';
import { updateCutaway } from '../render/cutaway';
import { DayNightLighting } from '../render/dayNight';
import { buildMap, groundTexturesReady } from '../render/mapBuilder';
import { SceneContext } from '../render/scene';

const DEFAULT_POINTS: [number, number][] = [
  [-9.5, -20],
  [-20, -13],
  [0, -13],
  [20, -30],
  [27, -24],
  [-30, 0],
  [30, 0],
  [-20, 13],
  [20, 22.5],
  [14, 10],
  [3, 30],
  [-6, 18],
];

export async function mapPreview(): Promise<void> {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const ctx = new SceneContext(canvas);
  ctx.applySettings({ shadows: true, shadowMapSize: 2048, anisotropy: 4, pixelRatio: 1, postFx: false });
  const models = await loadAssets(() => undefined);
  const built = buildMap(models);
  ctx.scene.add(built.group);
  await groundTexturesReady();
  const lighting = new DayNightLighting(ctx, built.group, built.lampHeads);
  const times = (new URLSearchParams(location.search).get('times') ?? '')
    .split(',')
    .filter((v) => v !== '')
    .map(Number);
  const marker = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.45, 1.1, 4, 12),
    new THREE.MeshStandardMaterial({ color: 0x3d8bff, emissive: 0x112244 }),
  );
  ctx.scene.add(marker);
  const yaw = Number(new URLSearchParams(location.search).get('yaw') ?? 0);
  const param = new URLSearchParams(location.search).get('points');
  const points: [number, number][] = param
    ? param.split(';').map((p) => p.split(',').map(Number) as [number, number])
    : DEFAULT_POINTS;
  const cols = Math.ceil(Math.sqrt(points.length * 1.6));
  const rows = Math.ceil(points.length / cols);
  const pitch = (CAMERA_PITCH_DEG * Math.PI) / 180;
  const r = ctx.renderer;
  r.setScissorTest(true);
  r.autoClear = false;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const vw = Math.floor(W / cols);
  const vh = Math.floor(H / rows);
  ctx.camera.aspect = vw / vh;
  ctx.camera.updateProjectionMatrix();
  r.clear();
  points.forEach(([x, z], i) => {
    const cx = (i % cols) * vw;
    const cy = H - (Math.floor(i / cols) + 1) * vh;
    marker.position.set(x, 1, z);
    lighting.update(times[i % Math.max(1, times.length)] ?? 0.5, x, z);
    const horiz = Math.cos(pitch) * CAMERA_DISTANCE;
    ctx.camera.position.set(
      x + Math.sin(yaw) * horiz,
      Math.sin(pitch) * CAMERA_DISTANCE,
      z + Math.cos(yaw) * horiz,
    );
    ctx.camera.lookAt(x, 0.8, z);
    ctx.camera.updateMatrixWorld();
    updateCutaway(ctx.camera, { x, z });
    r.setViewport(cx, cy, vw, vh);
    r.setScissor(cx, cy, vw, vh);
    r.render(ctx.scene, ctx.camera);
  });
  const info = document.getElementById('info');
  if (info) info.textContent = points.map(([x, z], i) => `#${i} (${x}, ${z})`).join('  ');
  Object.assign(window, { __previewReady: true });
}
