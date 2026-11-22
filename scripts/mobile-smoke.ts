/**
 * Mobile smoke test: emulated touch phone (landscape + portrait) → menu → age gate → play,
 * activates the touch controls and takes screenshots. Fails on console errors.
 *   npx tsx scripts/mobile-smoke.ts [outDir]
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const URL = process.env.CLIENT_URL ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'smoke-output/mobile';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  // Portrait must show the rotate prompt (landscape-only game).
  {
    const browser = await chromium.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(180_000);
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    const shown = await page.$eval('#rotate-overlay', (e) => getComputedStyle(e).display !== 'none');
    console.log(`portrait: rotate prompt ${shown ? 'shown' : 'MISSING'}`);
    if (!shown) errors.push('[portrait] rotate prompt not shown');
    await page.screenshot({ path: join(OUT, 'portrait-rotate.png'), timeout: 180_000 });
    await browser.close();
  }
  for (const [label, w, h] of [
    ['phone', 844, 390],
    ['tablet', 1180, 820],
  ] as const) {
    const browser = await chromium.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(180_000);
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[${label}] ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#menu:not(.hidden)');
    await page.screenshot({ path: join(OUT, `${label}-menu.png`), timeout: 180_000 });
    await page.fill('#name-input', `Phone_${label}`);
    await page.tap('#play-btn');
    await page.waitForSelector('#age-gate:not(.hidden)');
    await page.selectOption('#age-country', 'DE');
    await page.fill('#age-birth', '1995-05-05');
    await page.tap('#age-form button[type=submit]');
    await page.waitForSelector('#hud:not(.hidden)');
    await page.touchscreen.tap(w * 0.25, h * 0.75); // first touch → touch controls
    await page.waitForTimeout(1500);
    const touchOn = await page.evaluate(() => document.body.classList.contains('touch-on'));
    console.log(`${label}: touch controls ${touchOn ? 'on' : 'OFF'}`);
    if (!touchOn) errors.push(`[${label}] touch controls did not activate`);
    await page.tap('[data-touch="jump"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT, `${label}-game.png`), timeout: 180_000 });
    await browser.close();
  }
  if (errors.length > 0) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log(`OK — screenshots in ${OUT}/`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
