/**
 * Normalises a model: 1 unit = 1 m, forward = +Z, pivot at the ground centre (vehicles, props) or
 * the feet (characters). Also strips brand traces: logo / badge / emblem nodes are removed and
 * every non-bone node, mesh, material and texture is renamed neutrally.
 */
import { getBounds, type Document, type Node } from '@gltf-transform/core';
import { findBrand } from './sidecar.js';

export type Forward = '+z' | '-z' | '+x' | '-x';

const LOGO_NODE = /logo|badge|emblem|brand|decal|licen[cs]e.?plate|number.?plate|plate.?number/i;

export interface NormalizeOptions {
  kind: 'vehicle' | 'character' | 'prop';
  id: string;
  forward?: Forward;
  scale?: number;
  warn(msg: string): void;
}

function jointNodes(doc: Document): Set<Node> {
  const joints = new Set<Node>();
  for (const skin of doc.getRoot().listSkins()) for (const j of skin.listJoints()) joints.add(j);
  return joints;
}

/** Removes logo-like nodes (with their meshes) and renames everything that isn't a bone. */
export function scrubBrands(doc: Document, o: NormalizeOptions): void {
  const root = doc.getRoot();
  const joints = jointNodes(doc);
  for (const node of root.listNodes()) {
    if (joints.has(node)) continue;
    const name = node.getName();
    const logo = LOGO_NODE.test(name) || LOGO_NODE.test(node.getMesh()?.getName() ?? '');
    if (o.kind === 'vehicle' && logo) {
      o.warn(`removed "${name}" (looks like a logo / badge / plate)`);
      node.dispose();
      continue;
    }
    const brand = findBrand(name);
    if (brand) o.warn(`node "${name}" mentioned "${brand}" — renamed; check the model for logos`);
  }
  for (const m of root.listMaterials()) {
    const brand = findBrand(m.getName());
    if (brand) o.warn(`material "${m.getName()}" mentioned "${brand}" — check its textures for logos`);
  }
  for (const t of root.listTextures()) {
    const brand = findBrand(`${t.getName()} ${t.getURI()}`);
    if (brand) o.warn(`texture "${t.getName() || t.getURI()}" mentioned "${brand}" — check it for logos`);
  }
  let i = 0;
  for (const node of root.listNodes()) if (!joints.has(node)) node.setName(`${o.id}-n${i++}`);
  root.listMeshes().forEach((m, k) => m.setName(`${o.id}-mesh${k}`));
  root.listMaterials().forEach((m, k) => m.setName(`${o.id}-mat${k}`));
  root.listTextures().forEach((t, k) => t.setName(`${o.id}-tex${k}`).setURI(''));
}

/** Mixamo bone names → plain names ("mixamorig5:LeftArm" → "LeftArm"), the same in every file. */
export function canonicalBoneName(name: string): string {
  return name.replace(/^mixamorig\d*[:_]?/i, '');
}

export function renameBones(doc: Document): void {
  for (const j of jointNodes(doc)) j.setName(canonicalBoneName(j.getName()));
}

function sceneBounds(doc: Document): { min: number[]; max: number[] } {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  return getBounds(scene);
}

/**
 * Wraps the scene in one root node that scales, turns and moves it into game space.
 * Returns the final size in meters [x, y, z].
 */
export function normalize(doc: Document, o: NormalizeOptions): [number, number, number] {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  const pivot = doc.createNode(`${o.id}-root`);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    pivot.addChild(child);
  }
  scene.addChild(pivot);

  const b0 = sceneBounds(doc);
  const size0 = [0, 1, 2].map((k) => (b0.max[k] ?? 0) - (b0.min[k] ?? 0));
  const [sx = 0, sy = 0, sz = 0] = size0;
  // Units: FBX / Sketchfab files come in cm, mm or m. Pick the factor that gives a sane size.
  const span = o.kind === 'character' ? sy : Math.max(sx, sz, sy);
  const expected = o.kind === 'character' ? 1.75 : o.kind === 'vehicle' ? 4.5 : 1;
  let unit = 1;
  for (const f of [1, 0.01, 0.001, 100, 0.1, 10]) {
    const s = span * f;
    if (s > expected / 4 && s < expected * 4) {
      unit = f;
      break;
    }
  }
  if (unit !== 1) o.warn(`scaled by ${unit} (source units were not meters)`);
  const scale = unit * (o.scale ?? 1);

  // Forward: vehicles are long along their forward axis; characters (Mixamo) face +Z already.
  let forward: Forward = o.forward ?? '+z';
  if (!o.forward && o.kind === 'vehicle' && sx > sz) forward = '+x';
  const yaw = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[forward];
  pivot.setScale([scale, scale, scale]);
  pivot.setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);

  // Pivot: centre over the ground (vehicles / props) or the feet (characters): min y = 0.
  const b1 = sceneBounds(doc);
  const cx = ((b1.min[0] ?? 0) + (b1.max[0] ?? 0)) / 2;
  const cz = ((b1.min[2] ?? 0) + (b1.max[2] ?? 0)) / 2;
  pivot.setTranslation([-cx, -(b1.min[1] ?? 0), -cz]);
  const b2 = sceneBounds(doc);
  const size = [0, 1, 2].map((k) => Math.round(((b2.max[k] ?? 0) - (b2.min[k] ?? 0)) * 1000) / 1000);
  return [size[0] ?? 0, size[1] ?? 0, size[2] ?? 0];
}
