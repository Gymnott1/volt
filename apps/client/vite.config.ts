import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const ASSET_DIR = fileURLToPath(new URL('./public/assets', import.meta.url));
const VIRTUAL_ID = 'virtual:asset-list';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

function listFiles(dir: string): string[] {
  let out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out = out.concat(listFiles(full));
    else out.push(relative(ASSET_DIR, full).split(sep).join('/'));
  }
  return out.sort();
}

/**
 * Exposes the list of files under public/assets as `virtual:asset-list`, so the client only
 * requests models/sounds that actually exist (dropping CC0 files in swaps them in automatically).
 */
function assetListPlugin(): Plugin {
  return {
    name: 'street-arena-asset-list',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      return `export default ${JSON.stringify(listFiles(ASSET_DIR))};`;
    },
    configureServer(server) {
      server.watcher.add(ASSET_DIR);
      const refresh = (file: string): void => {
        if (!file.startsWith(ASSET_DIR)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', refresh);
      server.watcher.on('unlink', refresh);
    },
  };
}

export default defineConfig({
  plugins: [assetListPlugin()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
