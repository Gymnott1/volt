/** Playwright helpers that drive the game's custom UI components like a player would. */
import type { Page } from 'playwright-core';

/** Opens the custom select inside `root` and picks the option labelled `label`. */
export async function pickOption(page: Page, root: string, label: string, search = false): Promise<void> {
  await page.click(`${root} .ui-select-trigger`);
  if (search) {
    await page.fill(`${root} .ui-select-search`, label);
    await page.keyboard.press('Enter');
  } else {
    await page.click(`${root} li[role=option]:text-is("${label}")`);
  }
}

/** Fills the age gate: country + date of birth (day / month / year selects), then submits. */
export async function fillAgeGate(
  page: Page,
  country = 'Germany',
  dob = { d: '5', m: 'May', y: '1995' },
): Promise<void> {
  await page.waitForSelector('#age-gate:not(.hidden)');
  await pickOption(page, '#age-country', country, true);
  await pickOption(page, '#age-birth .ui-select:nth-child(1)', dob.d);
  await pickOption(page, '#age-birth .ui-select:nth-child(2)', dob.m);
  await pickOption(page, '#age-birth .ui-select:nth-child(3)', dob.y);
  await page.click('#age-form button[type=submit]');
}
