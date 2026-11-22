/**
 * Dev helper: screenshots a dev page that sets window.__previewReady (e.g. the asset preview).
 *   npx tsx scripts/shot.ts "http://localhost:5173/asset-preview.html?mode=map" out.png [width] [height]
 */
import { chromium } from 'playwright-core';

const [url, out = 'shot.png', w = '1400', h = '800'] = process.argv.slice(2);
if (!url) throw new Error('usage: shot.ts <url> [out.png] [w] [h]');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
page.setDefaultTimeout(240_000);
page.on('console', (m) => {
  if (m.type() === 'warning' || m.type() === 'error') console.log(`[${m.type()}] ${m.text().slice(0, 160)}`);
});
page.on('pageerror', (e) => {
  if (e.message !== 'stop') console.log('pageerror', e.message);
});
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => (window as unknown as { __previewReady?: boolean }).__previewReady === true);
await page.waitForTimeout(1500);
await page.screenshot({ path: out, timeout: 240_000 });
console.log(await page.textContent('#info'));
await browser.close();
