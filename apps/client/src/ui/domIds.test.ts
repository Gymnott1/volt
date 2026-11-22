/** Guards against UI code referencing elements that don't exist in index.html. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('index.html ↔ UI code', () => {
  it('every byId() target exists in index.html', () => {
    const html = readFileSync(join(CLIENT, 'index.html'), 'utf8');
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const missing: string[] = [];
    for (const file of sources(join(CLIENT, 'src'))) {
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(/byId(?:<[^>]+>)?\('([^']+)'\)/g)) {
        const id = m[1];
        if (id && !ids.has(id)) missing.push(`${id} (${file.split('/src/')[1]})`);
      }
    }
    expect(missing).toEqual([]);
  });
});
