/**
 * Dev helper: screenshots the menu UI components (age gate with an open dropdown, date picker,
 * controls panel, settings) and an in-game frame with the controls panel + key prompts.
 * Requires `npm run dev`.   npx tsx scripts/ui-shots.ts <outDir>
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { pickOption } from './ui-helpers';

const URL = process.env.CLIENT_URL ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'ui-shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(180_000);
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90_000 });
await page.screenshot({ path: join(OUT, '1-menu.png') });

await page.click('#menu-controls-btn');
await page.waitForSelector('#controls-panel:not(.hidden)');
await page.screenshot({ path: join(OUT, '2-controls-kbm.png') });
await page.click('#controls-tabs .ui-seg:nth-child(2)');
await page.screenshot({ path: join(OUT, '3-controls-pad.png') });
await page.keyboard.press('Escape');

await page.click('#menu-settings-btn');
await page.waitForSelector('#settings:not(.hidden)');
await page.click('#set-quality .ui-select-trigger');
await page.screenshot({ path: join(OUT, '4-settings-select.png') });
await page.keyboard.press('Escape');
await page.click('#settings-close');

await page.fill('#name-input', 'UiShots');
await page.click('#play-btn');
await page.waitForSelector('#age-gate:not(.hidden)');
await page.click('#age-country .ui-select-trigger');
await page.fill('#age-country .ui-select-search', 'ken');
await page.screenshot({ path: join(OUT, '5-age-country.png') });
await page.keyboard.press('Enter');
await pickOption(page, '#age-birth .ui-select:nth-child(1)', '5');
await page.click('#age-birth .ui-select:nth-child(2) .ui-select-trigger');
await page.screenshot({ path: join(OUT, '6-age-month.png') });
await page.click('#age-birth .ui-select:nth-child(2) li[role=option]:text-is("May")');
await pickOption(page, '#age-birth .ui-select:nth-child(3)', '1990');
await page.screenshot({ path: join(OUT, '7-age-filled.png') });
await page.click('#age-form button[type=submit]');
await page.waitForSelector('#hud:not(.hidden)', { timeout: 60_000 });
await page.waitForTimeout(5000);
await page.screenshot({ path: join(OUT, '8-game-tips.png') });
await page.keyboard.press('KeyH');
await page.waitForSelector('#controls-panel:not(.hidden)');
await page.screenshot({ path: join(OUT, '9-game-controls.png') });
await browser.close();
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
