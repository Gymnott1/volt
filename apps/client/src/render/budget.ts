/**
 * Render budgets (visual only — no gameplay numbers here). Checked by the dev overlay, the browser
 * smoke test (whole scene) and the asset pipeline report (per asset). Pure: no three.js imports, so
 * scripts can use it too.
 */

/** Whole scene, per frame (all passes). */
export const RENDER_BUDGET = {
  triangles: 1_500_000,
  drawCalls: 200,
  textureMB: 400,
} as const;

export type AssetKind = 'vehicle' | 'heroVehicle' | 'character' | 'prop';

/** Per optimised asset at LOD 0 (docs/ASSET_SHORTLIST.md). */
export const ASSET_BUDGET: Record<AssetKind, { triangles: number; textureMB: number; fileMB: number }> = {
  vehicle: { triangles: 30_000, textureMB: 24, fileMB: 3 },
  heroVehicle: { triangles: 45_000, textureMB: 48, fileMB: 6 },
  character: { triangles: 40_000, textureMB: 24, fileMB: 4 },
  prop: { triangles: 8_000, textureMB: 8, fileMB: 1 },
};

/** Max texture edge (px) per asset kind at LOD 0; LOD 1 / 2 use smaller textures. */
export const TEXTURE_MAX: Record<AssetKind, readonly [number, number, number]> = {
  vehicle: [1024, 1024, 512],
  heroVehicle: [2048, 1024, 512],
  character: [1024, 1024, 512],
  prop: [1024, 512, 256],
};

/** LOD simplification ratios (share of triangles kept). */
export const LOD_RATIOS = [1, 0.5, 0.15] as const;

export interface RenderStats {
  triangles: number;
  drawCalls: number;
  textureMB: number;
}

/** Budget lines that are exceeded (empty = within budget). */
export function overBudget(s: RenderStats): string[] {
  const out: string[] = [];
  if (s.triangles > RENDER_BUDGET.triangles)
    out.push(
      `triangles ${s.triangles.toLocaleString('en')} > ${RENDER_BUDGET.triangles.toLocaleString('en')}`,
    );
  if (s.drawCalls > RENDER_BUDGET.drawCalls)
    out.push(`draw calls ${s.drawCalls} > ${RENDER_BUDGET.drawCalls}`);
  if (s.textureMB > RENDER_BUDGET.textureMB)
    out.push(`texture memory ${s.textureMB.toFixed(0)} MB > ${RENDER_BUDGET.textureMB} MB`);
  return out;
}

/** Per-asset budget problems for one LOD 0 (empty = OK). */
export function assetOverBudget(
  kind: AssetKind,
  a: { triangles: number; textureBytes: number; bytes: number },
): string[] {
  const b = ASSET_BUDGET[kind];
  const out: string[] = [];
  if (a.triangles > b.triangles) out.push(`triangles ${a.triangles} > ${b.triangles}`);
  const tex = a.textureBytes / 2 ** 20;
  if (tex > b.textureMB) out.push(`textures ${tex.toFixed(1)} MB > ${b.textureMB} MB`);
  const file = a.bytes / 2 ** 20;
  if (file > b.fileMB) out.push(`file ${file.toFixed(1)} MB > ${b.fileMB} MB`);
  return out;
}

/** Bytes per pixel on the GPU for a texture format family (mipmaps add a third). */
export function gpuTextureBytes(width: number, height: number, compressed: boolean, mipmaps = true): number {
  const bpp = compressed ? 1 : 4; // KTX2 → BC7 / ASTC 4x4 ≈ 1 byte per pixel; RGBA8 = 4
  return Math.round(width * height * bpp * (mipmaps ? 4 / 3 : 1));
}
