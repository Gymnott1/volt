/**
 * Browser smoke test: loads the client in headless Chrome, joins with a name, moves, and
 * captures screenshots + console errors. Requires `npm run dev` and a local Chrome.
 *   npx tsx scripts/browser-smoke.ts [outDir]
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { overBudget, type RenderStats } from '../apps/client/src/render/budget';
import { fillAgeGate } from './ui-helpers';

const URL = process.env.CLIENT_URL ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'smoke-output';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  const pages: Page[] = [];
  const browsers: Browser[] = [];
  for (let i = 0; i < 2; i += 1) {
    // One browser per tab: software WebGL (SwiftShader) stalls when two pages share a GPU process.
    const browser = await chromium.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    browsers.push(browser);
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    // Software WebGL renders very few frames per second; give actions plenty of time.
    page.setDefaultTimeout(180_000);
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[tab${i}] ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`[tab${i}] ${e.message}`));
    // Diagnostics: reloads, renderer crashes and dropped game connections, with timestamps.
    const t0 = Date.now();
    const note = (m: string): void =>
      console.log(`  · [tab${i} +${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) note(`navigated ${f.url()}`);
    });
    page.on('crash', () => note('renderer CRASHED'));
    page.on('websocket', (ws) => {
      if (ws.url().includes('5173')) return; // Vite HMR socket
      note('game socket open');
      ws.on('close', () => note('game socket closed'));
    });
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('#menu:not(.hidden)', { timeout: 180_000 }); // software WebGL loads slowly
    pages.push(page);
  }
  const [a, b] = pages;
  if (!a || !b) throw new Error('pages missing');
  await a.screenshot({ path: join(OUT, '1-menu.png'), timeout: 180_000 });
  await a.click('#menu-settings-btn');
  await a.waitForSelector('#settings:not(.hidden)');
  await a.screenshot({ path: join(OUT, '1b-settings.png'), timeout: 180_000 });
  await a.click('#settings-close');

  // Both tabs join in parallel (software WebGL is slow; a tab idling for minutes while the other
  // fills the age gate is needlessly fragile on a busy machine).
  await Promise.all(
    pages.map(async (p, i) => {
      await p.fill('#name-input', `Browser_${i}`);
      await p.click('#play-btn');
      // First visit: confirm age (country pre-selected from the browser; pick a fixed one here).
      await fillAgeGate(p);
      await p.waitForSelector('#hud:not(.hidden)', { timeout: 60_000 });
    }),
  );
  await a.waitForTimeout(800);
  await a.mouse.move(700, 250);
  await hold(a, 'KeyD', 700);
  await hold(a, 'KeyS', 500);
  // attack a few times (fists) to exercise animations, effects and audio paths
  for (let i = 0; i < 4; i += 1) {
    await a.mouse.down();
    await a.waitForTimeout(120);
    await a.mouse.up();
  }
  await a.waitForTimeout(500);
  await a.screenshot({ path: join(OUT, '2-game-a.png'), timeout: 180_000 });
  await a.keyboard.press('KeyB'); // shield wall
  await a.waitForTimeout(1200);
  await a.screenshot({ path: join(OUT, '2c-wall.png'), timeout: 180_000 });
  await a.keyboard.press('Escape');
  await a.waitForSelector('#pause-menu:not(.hidden)');
  await a.screenshot({ path: join(OUT, '2b-pause.png'), timeout: 180_000 });
  await a.click('#pause-resume');
  await b.screenshot({ path: join(OUT, '3-game-b.png'), timeout: 180_000 });
  const tags = await b.$$eval('.nametag', (n) => n.map((x) => x.textContent ?? ''));
  console.log('name tags visible in tab B:', tags);
  const stats = await a.evaluate(() => {
    const fn = (window as unknown as { __streetArenaStats?: () => unknown }).__streetArenaStats;
    return fn ? fn() : null;
  });
  console.log('render stats (tab A, software GL):', stats);
  const statsB = await b.evaluate(() => {
    const fn = (window as unknown as { __streetArenaStats?: () => unknown }).__streetArenaStats;
    return fn ? fn() : null;
  });
  console.log('render stats (tab B):', statsB);
  // Render budget (render/budget.ts): draw calls, triangles and texture memory of a game frame.
  for (const [tab, s] of [
    ['A', stats],
    ['B', statsB],
  ] as const) {
    const st = s as { calls?: number; triangles?: number; textureMB?: number } | null;
    if (!st || typeof st.calls !== 'number') {
      errors.push(`[tab${tab}] no render stats`);
      continue;
    }
    const rs: RenderStats = {
      drawCalls: st.calls,
      triangles: st.triangles ?? 0,
      textureMB: st.textureMB ?? 0,
    };
    const over = overBudget(rs);
    if (over.length > 0) errors.push(`[tab${tab}] over render budget: ${over.join(', ')}`);
    else
      console.log(
        `render budget OK (tab ${tab}): ${rs.drawCalls} calls, ${rs.triangles} tris, ${rs.textureMB} MB`,
      );
  }
  const points = await a.textContent('#points-value');
  console.log('points (tab A):', points);
  const ping = await a.textContent('#ping');
  console.log('ping (tab A):', ping);

  for (const br of browsers) await br.close();
  if (errors.length > 0) {
    console.log('CONSOLE ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log(`OK — screenshots in ${OUT}/`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
