/**
 * `npm run assets` — turns hand-downloaded assets (docs/ASSET_SHORTLIST.md) into game-ready files:
 *
 *   apps/client/public/assets/raw/{vehicles,characters,animations,props}
 *     → apps/client/public/assets/optimized/{vehicles,characters,props}/<id>.lod{0,1,2}.glb
 *     + apps/client/public/assets/optimized/manifest.json  (read by the client loader)
 *
 * Steps per asset: license / brand check (sidecar) → FBX→glTF → Mixamo clips merged onto each
 * character → normalise (meters, +Z forward, pivot) → dedup / prune / weld → LODs (100 / 50 / 15 %)
 * → textures ≤ 1024 px (2048 hero cars) as KTX2 or WebP → meshopt → report vs budget.
 *
 * Options: --only vehicles|characters|props   --dry-run   --raw <dir>   --out <dir>
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import {
  AssetManifestSchema,
  CHARACTER_CLIPS,
  type AssetManifest,
  type CharacterClip,
  type ManifestAsset,
} from '@street-arena/shared';
import { assetOverBudget, TEXTURE_MAX, type AssetKind } from '../../apps/client/src/render/budget.js';
import { fbxToGlb, findModelFile, hasCommand, listRawIds } from './convert.js';
import { normalize, renameBones, scrubBrands } from './normalize.js';
import { buildLod, countTriangles, type TextureMode } from './optimize.js';
import { addClip, dropOwnAnimations, isClipName } from './retarget.js';
import { readSidecar, type RawKind, type Sidecar } from './sidecar.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSETS = join(ROOT, 'apps', 'client', 'public', 'assets');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const RAW = arg('raw') ?? join(ASSETS, 'raw');
const OUT = arg('out') ?? join(ASSETS, 'optimized');
const ONLY = arg('only') as RawKind | undefined;
const DRY = process.argv.includes('--dry-run');

const KIND_OF: Record<RawKind, ManifestAsset['kind']> = {
  vehicles: 'vehicle',
  characters: 'character',
  props: 'prop',
};

const quiet = new Logger(Logger.Verbosity.WARN);
const io = new NodeIO()
  .setLogger(quiet)
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const problems: string[] = [];
const warnings: string[] = [];

async function readModel(path: string): Promise<{ doc: Document; cleanup: () => void }> {
  if (extname(path).toLowerCase() === '.fbx') {
    const { glb, tmp } = fbxToGlb(path);
    const doc = (await io.read(glb)).setLogger(quiet);
    return { doc, cleanup: () => rmSync(tmp, { recursive: true, force: true }) };
  }
  return { doc: (await io.read(path)).setLogger(quiet), cleanup: () => undefined };
}

/** Loads raw/animations/<clip>.fbx|glb (file name = clip name). */
async function loadAnimations(): Promise<Map<CharacterClip, Document>> {
  const dir = join(RAW, 'animations');
  const out = new Map<CharacterClip, Document>();
  if (!existsSync(dir)) return out;
  for (const file of readdirSync(dir).sort()) {
    const ext = extname(file).toLowerCase();
    if (!['.fbx', '.glb', '.gltf'].includes(ext)) continue;
    const clip = basename(file, extname(file)).toLowerCase();
    if (!isClipName(clip)) {
      warnings.push(`animations/${file}: unknown clip name (expected one of ${CHARACTER_CLIPS.join(', ')})`);
      continue;
    }
    try {
      const { doc, cleanup } = await readModel(join(dir, file));
      cleanup();
      if (doc.getRoot().listAnimations().length === 0) {
        problems.push(`animations/${file}: no animation inside`);
        continue;
      }
      out.set(clip, doc);
    } catch (err) {
      problems.push(`animations/${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  for (const need of ['idle', 'run'] as const)
    if (out.size > 0 && !out.has(need)) problems.push(`animations: ${need}.fbx is required`);
  return out;
}

interface Built {
  asset: ManifestAsset;
  budgetKind: AssetKind;
}

async function processAsset(
  kind: RawKind,
  id: string,
  sidecar: Sidecar,
  anims: Map<CharacterClip, Document>,
  mode: TextureMode,
): Promise<Built | null> {
  const file = findModelFile(join(RAW, kind), id);
  if (!file) {
    problems.push(`${kind}/${id}: no .glb / .gltf / .fbx found`);
    return null;
  }
  const warn = (m: string): void => {
    warnings.push(`${kind}/${id}: ${m}`);
  };
  const { doc, cleanup } = await readModel(file);
  try {
    const kindOne = KIND_OF[kind];
    const clips: CharacterClip[] = [];
    if (kind === 'characters') {
      renameBones(doc);
      dropOwnAnimations(doc);
      if (doc.getRoot().listSkins().length === 0) {
        problems.push(`characters/${id}: no skeleton (export from Mixamo "With Skin", T-pose)`);
        return null;
      }
      for (const [clip, animDoc] of anims) {
        const n = addClip(doc, animDoc, clip);
        if (n > 0) clips.push(clip);
        else warn(`clip ${clip}: no bones matched this character`);
      }
      if (anims.size === 0) warn('no animations in raw/animations/ — the character will not move');
    } else {
      dropOwnAnimations(doc);
    }
    scrubBrands(doc, { kind: kindOne, id, warn });
    const size = normalize(doc, { kind: kindOne, id, forward: sidecar.forward, scale: sidecar.scale, warn });
    const budgetKind: AssetKind =
      kind === 'vehicles' ? (sidecar.hero ? 'heroVehicle' : 'vehicle') : kind === 'characters' ? 'character' : 'prop';
    const dir = kind;
    const lods: ManifestAsset['lods'] = [];
    const sourceTris = countTriangles(doc);
    const baseRatio = sidecar.targetTriangles ? Math.min(1, sidecar.targetTriangles / Math.max(1, sourceTris)) : 1;
    if (baseRatio < 1) warn(`simplified from ${sourceTris.toLocaleString('en')} triangles (targetTriangles)`);
    for (const level of [0, 1, 2] as const) {
      const maxTex = Math.min(TEXTURE_MAX[budgetKind][level], sidecar.textureMax ?? Infinity);
      const res = await buildLod(io, doc, level, maxTex, mode, baseRatio);
      const rel = `${dir}/${id}.lod${level}.glb`;
      if (!DRY) {
        mkdirSync(join(OUT, dir), { recursive: true });
        writeFileSync(join(OUT, rel), res.bytes);
      }
      lods.push({
        file: rel,
        triangles: res.triangles,
        textureBytes: res.textureBytes,
        bytes: res.bytes.byteLength,
        maxTexture: res.maxTexture,
      });
    }
    return {
      budgetKind,
      asset: {
        id,
        kind: kindOne,
        role: sidecar.role,
        name: sidecar.name,
        lods,
        size,
        clips,
        credit: {
          title: sidecar.creditTitle ?? sidecar.title,
          author: sidecar.author,
          license: sidecar.license,
          url: sidecar.url,
        },
      },
    };
  } finally {
    cleanup();
  }
}

function mb(bytes: number): string {
  return (bytes / 2 ** 20).toFixed(2);
}

function printReport(built: Built[]): number {
  const rows: string[][] = [['asset', 'LOD', 'triangles', 'tex MB (GPU)', 'max tex', 'file MB', 'budget']];
  let over = 0;
  for (const b of built) {
    b.asset.lods.forEach((l, i) => {
      const issues = i === 0 ? assetOverBudget(b.budgetKind, l) : [];
      if (issues.length > 0) over += 1;
      rows.push([
        `${b.asset.kind}/${b.asset.id}`,
        String(i),
        l.triangles.toLocaleString('en'),
        mb(l.textureBytes),
        `${l.maxTexture}px`,
        mb(l.bytes),
        i === 0 ? (issues.length > 0 ? `⚠ OVER: ${issues.join('; ')}` : 'ok') : '',
      ]);
    });
  }
  const widths = rows[0]?.map((_, c) => Math.max(...rows.map((r) => (r[c] ?? '').length))) ?? [];
  for (const r of rows) console.log(r.map((v, c) => v.padEnd(widths[c] ?? 0)).join('  '));
  return over;
}

async function main(): Promise<void> {
  const kinds: RawKind[] = ONLY ? [ONLY] : ['vehicles', 'characters', 'props'];
  const mode: TextureMode = hasCommand('ktx', ['--version']) ? 'ktx2' : 'webp';
  console.log(`Raw assets:  ${relative(ROOT, RAW) || RAW}`);
  console.log(`Output:      ${relative(ROOT, OUT) || OUT}${DRY ? '  (dry run: nothing written)' : ''}`);
  console.log(
    `Textures:    ${mode === 'ktx2' ? 'KTX2 / Basis (ktx found)' : 'WebP — install KTX-Software for KTX2 GPU compression (docs/ASSET_SHORTLIST.md §4)'}`,
  );
  const anims = kinds.includes('characters') ? await loadAnimations() : new Map<CharacterClip, Document>();
  if (anims.size > 0) console.log(`Animations:  ${[...anims.keys()].join(', ')}`);

  const built: Built[] = [];
  for (const kind of kinds) {
    for (const id of listRawIds(join(RAW, kind))) {
      if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id)) {
        problems.push(`${kind}/${id}: ids must be lowercase letters, digits, - or _`);
        continue;
      }
      const sc = readSidecar(join(RAW, kind, `${id}.json`), kind, `${kind}/${id}.json`);
      if ('errors' in sc) {
        problems.push(...sc.errors);
        continue;
      }
      process.stdout.write(`• ${kind}/${id} (${sc.sidecar.license}) … `);
      try {
        const b = await processAsset(kind, id, sc.sidecar, anims, mode);
        console.log(b ? 'done' : 'skipped');
        if (b) built.push(b);
      } catch (err) {
        console.log('failed');
        problems.push(`${kind}/${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // Manifest: keep entries of kinds not processed in this run (--only).
  const manifestPath = join(OUT, 'manifest.json');
  let previous: ManifestAsset[] = [];
  if (existsSync(manifestPath)) {
    const old = AssetManifestSchema.safeParse(JSON.parse(readFileSync(manifestPath, 'utf8')));
    if (old.success) previous = old.data.assets.filter((a) => !kinds.some((k) => KIND_OF[k] === a.kind));
  }
  const manifest: AssetManifest = {
    version: 1,
    generated: new Date().toISOString(),
    textures: mode,
    assets: [...previous, ...built.map((b) => b.asset)],
  };
  AssetManifestSchema.parse(manifest);
  if (!DRY) {
    // Remove stale files of the processed kinds (assets deleted from raw/).
    const keep = new Set(manifest.assets.flatMap((a) => a.lods.map((l) => l.file)));
    for (const kind of kinds) {
      const dir = join(OUT, kind);
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) if (!keep.has(`${kind}/${f}`)) rmSync(join(dir, f));
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    if (mode === 'ktx2') {
      // Basis transcoder for the client's KTX2Loader.
      const basis = join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis');
      mkdirSync(join(OUT, 'basis'), { recursive: true });
      for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copyFileSync(join(basis, f), join(OUT, 'basis', f));
    }
  }

  console.log('');
  const over = built.length > 0 ? printReport(built) : 0;
  if (built.length === 0) console.log('No assets processed. Put files in raw/ as described in docs/ASSET_SHORTLIST.md.');
  for (const w of warnings) console.log(`  note: ${w}`);
  for (const p of problems) console.log(`  ✖ ${p}`);
  console.log('');
  console.log(
    `${built.length} asset(s) written, ${over} over budget, ${problems.length} problem(s).` +
      (built.length > 0 && !DRY ? ' Reload the game to see them.' : ''),
  );
  if (built.some((b) => b.asset.credit.license.startsWith('CC-BY')))
    console.log('Remember: add the CC-BY credits to CREDITS.md (the in-game Credits screen reads the manifest).');
  process.exitCode = problems.length > 0 ? 1 : 0;
}

void main();
