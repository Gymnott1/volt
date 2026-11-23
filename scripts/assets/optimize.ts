/**
 * Optimisation + LODs with gltf-transform: dedup, prune, weld, resample (animations), simplify
 * (LOD 1 ≈ 50 %, LOD 2 ≈ 15 %), textures resized (≤ 1024 px, 2048 for hero cars) and compressed
 * to KTX2 / Basis when the `ktx` tool is installed (WebP otherwise), meshopt geometry compression.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ImageUtils, type Document, type NodeIO, type Texture } from '@gltf-transform/core';
import { KHRTextureBasisu } from '@gltf-transform/extensions';
import {
  cloneDocument,
  dedup,
  getTextureColorSpace,
  listTextureSlots,
  meshopt,
  prune,
  resample,
  simplify,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { gpuTextureBytes, LOD_RATIOS } from '../../apps/client/src/render/budget.js';

export type TextureMode = 'ktx2' | 'webp';

export interface LodResult {
  bytes: Uint8Array;
  triangles: number;
  textureBytes: number;
  maxTexture: number;
}

/** Triangles drawn for the default scene (instanced nodes counted once per node). */
export function countTriangles(doc: Document): number {
  let tris = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES only
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : (prim.getAttribute('POSITION')?.getCount() ?? 0);
      tris += Math.floor(count / 3);
    }
  }
  return tris;
}

/** GPU memory estimate for all textures (compressed KTX2 ≈ 1 B/px, others RGBA8), with mipmaps. */
export function textureStats(doc: Document): { bytes: number; maxEdge: number } {
  let bytes = 0;
  let maxEdge = 0;
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage();
    if (!img) continue;
    const size = ImageUtils.getSize(img, t.getMimeType());
    if (!size) continue;
    const [w, h] = size;
    maxEdge = Math.max(maxEdge, w, h);
    bytes += gpuTextureBytes(w, h, t.getMimeType() === 'image/ktx2');
  }
  return { bytes, maxEdge };
}

function isColorTexture(doc: Document, t: Texture): boolean {
  return getTextureColorSpace(t) === 'srgb' || listTextureSlots(t).some((s) => /baseColor|emissive|diffuse/i.test(s));
}

/** KTX2 encode one PNG with the KTX-Software CLI (`ktx create`, v4.3+). */
function encodeKtx2(png: Uint8Array, color: boolean, normal: boolean): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'volt-ktx-'));
  try {
    const src = join(dir, 'in.png');
    const dst = join(dir, 'out.ktx2');
    writeFileSync(src, png);
    const args = [
      'create',
      '--format',
      color ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM',
      '--assign-tf',
      color ? 'srgb' : 'linear',
      '--generate-mipmap',
      // ETC1S is small and fine for colour; normal / data maps need UASTC to stay accurate.
      ...(normal || !color
        ? ['--encode', 'uastc', '--uastc-quality', '2', '--zstd', '18']
        : ['--encode', 'basis-lz', '--clevel', '2', '--qlevel', '160']),
      src,
      dst,
    ];
    const r = spawnSync('ktx', args, { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ktx create failed: ${(r.stderr || r.stdout).trim()}`);
    return new Uint8Array(readFileSync(dst));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Topology-ignoring simplification (meshopt "sloppy") for drastic reductions — raw 3D scans made
 * of thousands of fragments, where the regular simplifier can't merge across pieces.
 */
async function sloppySimplify(doc: Document, ratio: number): Promise<void> {
  await MeshoptSimplifier.ready;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const posArr = pos?.getArray();
      const idxArr = idx?.getArray();
      if (!pos || !idx || !(posArr instanceof Float32Array) || !idxArr) continue;
      const indices = idxArr instanceof Uint32Array ? idxArr : new Uint32Array(idxArr);
      const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
      const [out] = MeshoptSimplifier.simplifySloppy(indices, posArr, 3, null, target, 0.05);
      idx.setArray(new Uint32Array(out));
    }
  }
  await doc.transform(prune(), weld());
}

/** Largest power of two ≤ n (KTX / mipmaps like power-of-two sizes). */
function floorPow2(n: number): number {
  return 2 ** Math.floor(Math.log2(Math.max(1, n)));
}

async function compressTextures(doc: Document, maxEdge: number, mode: TextureMode): Promise<void> {
  if (mode === 'webp') {
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxEdge, maxEdge], quality: 82 }));
    return;
  }
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage();
    if (!img || t.getMimeType() === 'image/ktx2') continue;
    const meta = await sharp(img).metadata();
    const w = Math.min(maxEdge, floorPow2(meta.width ?? maxEdge));
    const h = Math.min(maxEdge, floorPow2(meta.height ?? maxEdge));
    const png = await sharp(img).resize(w, h, { fit: 'fill' }).png().toBuffer();
    const normal = listTextureSlots(t).some((s) => /normal/i.test(s));
    t.setImage(encodeKtx2(new Uint8Array(png), isColorTexture(doc, t), normal)).setMimeType('image/ktx2');
  }
}

/**
 * Builds LOD `level` (0, 1, 2) from a normalised document and returns the .glb bytes + stats.
 * `textureMax` is the max texture edge for this level.
 */
export async function buildLod(
  io: NodeIO,
  source: Document,
  level: 0 | 1 | 2,
  textureMax: number,
  mode: TextureMode,
  /** Share of the source's triangles kept at LOD 0 (≤ 1; sidecar `targetTriangles`). */
  baseRatio = 1,
): Promise<LodResult> {
  const doc = cloneDocument(source).setLogger(source.getLogger());
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  await doc.transform(dedup(), prune({ keepAttributes: false }), resample(), weld());
  const ratio = LOD_RATIOS[level] * baseRatio;
  if (ratio < 0.05) {
    await sloppySimplify(doc, ratio);
  } else if (ratio < 1) {
    // Error bound grows with the reduction so the ratio can actually be reached.
    const error = ratio < 0.05 ? 0.12 : level === 0 ? 0.03 : level === 1 ? 0.02 : 0.06;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error }));
  }
  await compressTextures(doc, textureMax, mode);
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const tex = textureStats(doc);
  const triangles = countTriangles(doc);
  const bytes = await io.writeBinary(doc);
  return { bytes, triangles, textureBytes: tex.bytes, maxTexture: tex.maxEdge };
}
