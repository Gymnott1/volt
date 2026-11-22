/**
 * Browser smoke test: loads the client in headless Chrome, joins with a name, moves, and
 * captures screenshots + console errors. Requires `npm run dev` and a local Chrome.
 *   npx tsx scripts/browser-smoke.ts [outDir]
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';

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
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('#menu:not(.hidden)', { timeout: 90_000 });
    pages.push(page);
  }
  const [a, b] = pages;
  if (!a || !b) throw new Error('pages missing');
  await a.screenshot({ path: join(OUT, '1-menu.png'), timeout: 180_000 });
  await a.click('#menu-settings-btn');
  await a.waitForSelector('#settings:not(.hidden)');
  await a.screenshot({ path: join(OUT, '1b-settings.png'), timeout: 180_000 });
  await a.click('#settings-close');

  for (const [i, p] of pages.entries()) {
    await p.fill('#name-input', `Browser_${i}`);
    await p.click('#play-btn');
    // First visit: confirm age (country pre-selected from the browser; pick a fixed one here).
    await p.waitForSelector('#age-gate:not(.hidden)');
    await p.selectOption('#age-country', 'DE');
    await p.fill('#age-birth', '1995-05-05');
    await p.click('#age-form button[type=submit]');
    await p.waitForSelector('#hud:not(.hidden)', { timeout: 60_000 });
  }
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
