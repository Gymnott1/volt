/**
 * Repeatable visual check: fixed camera views (day + night) of parked cars, the character picker,
 * and render stats per view. Used for before / after comparisons of rendering changes.
 * Requires `npm run dev`.
 *   npx tsx scripts/visual-shots.ts <outDir> [graphics preset: low|medium|high]
 * GPU=1 renders on this machine's GPU (real FPS); otherwise software WebGL (FPS meaningless).
 * INGAME=1 also joins a match and samples FPS in the default top-down view.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { QUALITY, type GraphicsPreset } from '../apps/client/src/render/quality';
import { fillAgeGate } from './ui-helpers';

const URL = process.env.CLIENT_URL ?? 'http://localhost:5173';
const OUT = process.argv[2] ?? 'smoke-output/visual';
const PRESET = process.argv[3] as GraphicsPreset | undefined;
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

interface View {
  name: string;
  pos: number[];
  target: number[];
  /** Time of day (0 = midnight, 0.5 = noon). */
  time: number;
}

const VIEWS: View[] = [
  { name: 'cars-day', pos: [-0.5, 2.6, 7.2], target: [-5, 0.7, 0], time: 0.42 },
  { name: 'cars-night', pos: [-0.5, 2.6, 7.2], target: [-5, 0.7, 0], time: 0.02 },
  { name: 'street-day', pos: [-30, 14, 20], target: [-6, 0, 0], time: 0.42 },
  { name: 'street-night', pos: [-30, 14, 20], target: [-6, 0, 0], time: 0.02 },
];

type Stats = { fps: number; calls: number; triangles: number; textureMB?: number };

async function stats(page: Page): Promise<Stats> {
  return page.evaluate(() => {
    const fn = (window as unknown as { __streetArenaStats?: () => Stats }).__streetArenaStats;
    return fn ? fn() : { fps: 0, calls: 0, triangles: 0 };
  });
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args:
      process.env.GPU === '1'
        ? ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The whole preset, as choosing it in Settings would store it.
  const preset = PRESET
    ? {
        graphics: PRESET,
        shadows: QUALITY[PRESET].shadows,
        postFx: QUALITY[PRESET].postFx,
        pixelRatio: QUALITY[PRESET].pixelRatio,
      }
    : null;
  await page.addInitScript((p) => {
    // Same look + settings every run.
    localStorage.setItem('volt-district.look', JSON.stringify({ skin: 4, accent: 0 }));
    if (p) localStorage.setItem('street-arena.settings', JSON.stringify(p));
  }, preset);
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#menu:not(.hidden)', { timeout: 120_000 });
  const report: Record<string, Stats> = {};
  await page.addStyleTag({ content: '#menu { visibility: hidden !important; }' });
  for (const v of VIEWS) {
    await page.evaluate((view) => {
      const set = (window as unknown as { __streetArenaView?: (x: unknown) => void }).__streetArenaView;
      set?.(view);
    }, v);
    await page.waitForTimeout(4500); // let a few frames (and the fps window) settle
    await page.screenshot({ path: join(OUT, `${v.name}.png`) });
    report[v.name] = await stats(page);
  }
  await page.addStyleTag({ content: '#menu { visibility: visible !important; }' });
  await page.click('#menu-character');
  await page.waitForSelector('#character-panel:not(.hidden)');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'characters.png') });
  writeFileSync(join(OUT, 'stats.json'), JSON.stringify(report, null, 2));
  if (process.env.INGAME === '1') {
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      (window as unknown as { __streetArenaView?: (x: unknown) => void }).__streetArenaView?.(null);
    });
    await page.fill('#name-input', 'Visual_Check');
    await page.click('#play-btn');
    await fillAgeGate(page);
    await page.waitForSelector('#hud:not(.hidden)', { timeout: 90_000 });
    await page.waitForTimeout(6000);
    await page.screenshot({ path: join(OUT, 'ingame.png') });
    report.ingame = await stats(page);
  }
  writeFileSync(join(OUT, 'stats.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length > 0) console.log('page errors:', errors);
  await browser.close();
}

void main();
