/**
 * Source formats → glTF: .glb / .gltf are read as they are; .fbx goes through FBX2glTF (shipped by
 * the `fbx2gltf` npm package), or Blender's glTF exporter if FBX2glTF fails and Blender is installed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

function fbx2gltfBinary(): string | null {
  const dir = { linux: 'Linux', darwin: 'Darwin', win32: 'Windows_NT' }[process.platform as string];
  if (!dir) return null;
  const bin = join(ROOT, 'node_modules', 'fbx2gltf', 'bin', dir, dir === 'Windows_NT' ? 'FBX2glTF.exe' : 'FBX2glTF');
  if (!existsSync(bin)) return null;
  try {
    chmodSync(bin, 0o755); // npm doesn't always keep the executable bit
  } catch {
    // read-only install: try running it anyway
  }
  return bin;
}

export function hasCommand(cmd: string, args = ['--version']): boolean {
  const r = spawnSync(cmd, args, { stdio: 'ignore' });
  return r.status === 0;
}

/** Converts an FBX file to a temporary .glb and returns its path (caller deletes the temp dir). */
export function fbxToGlb(fbx: string): { glb: string; tmp: string } {
  const tmp = mkdtempSync(join(tmpdir(), 'volt-assets-'));
  const stem = join(tmp, basename(fbx, extname(fbx)));
  const bin = fbx2gltfBinary();
  const errors: string[] = [];
  if (bin) {
    // --pbr-metallic-roughness maps FBX materials to glTF PBR; 30 fps matches the Mixamo export.
    const r = spawnSync(bin, ['--binary', '--pbr-metallic-roughness', '--anim-framerate', 'bake30', '-o', stem, fbx], {
      encoding: 'utf8',
    });
    if (r.status === 0 && existsSync(`${stem}.glb`)) return { glb: `${stem}.glb`, tmp };
    errors.push(`FBX2glTF: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ')}`);
  } else {
    errors.push('FBX2glTF binary not found (npm install)');
  }
  if (hasCommand('blender', ['--version'])) {
    try {
      execFileSync(
        'blender',
        ['--background', '--factory-startup', '--python', join(HERE, 'blender_fbx2glb.py'), '--', fbx, `${stem}.glb`],
        { stdio: 'pipe' },
      );
      if (existsSync(`${stem}.glb`)) return { glb: `${stem}.glb`, tmp };
    } catch (err) {
      errors.push(`Blender: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  } else {
    errors.push('Blender not installed (optional fallback)');
  }
  rmSync(tmp, { recursive: true, force: true });
  throw new Error(`could not convert ${fbx}: ${errors.join('; ')}`);
}

/**
 * Finds the model file of a raw asset: `<dir>/<id>.glb|gltf|fbx`, or a folder `<dir>/<id>/` that
 * contains one (Sketchfab / Poly Haven zips unpack to a folder with scene.gltf + textures).
 */
export function findModelFile(dir: string, id: string): string | null {
  for (const ext of ['.glb', '.gltf', '.fbx']) {
    const p = join(dir, `${id}${ext}`);
    if (existsSync(p)) return p;
  }
  const folder = join(dir, id);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return null;
  const found: string[] = [];
  const walk = (d: string, depth: number): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        if (depth < 3) walk(p, depth + 1);
      } else if (/\.(glb|gltf|fbx)$/i.test(name)) found.push(p);
    }
  };
  walk(folder, 0);
  // Prefer glTF (Sketchfab's scene.gltf) over FBX copies in the same zip.
  found.sort((a, b) => rank(a) - rank(b));
  return found[0] ?? null;
}

function rank(p: string): number {
  return /\.glb$/i.test(p) ? 0 : /\.gltf$/i.test(p) ? 1 : 2;
}

/** Ids of raw assets in a folder: every sidecar `<id>.json`, plus models without one (reported). */
export function listRawIds(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const ids = new Set<string>();
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    // Asset folders (unzipped downloads); a loose texture folder next to .glb files isn't an asset.
    if (statSync(full).isDirectory()) {
      if (!/^(textures?|maps|images|source)$/i.test(name)) ids.add(name);
    }
    else if (/\.(json|glb|gltf|fbx)$/i.test(name)) ids.add(name.replace(/\.(json|glb|gltf|fbx)$/i, ''));
  }
  return [...ids].sort();
}
