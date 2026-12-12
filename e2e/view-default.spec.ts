import { expect, test, type Page } from '@playwright/test';
import { openMenu, watchErrors } from './helpers.ts';

// Owner decision 2026-12-12: 3D is the default view, the player chooses 3D or 2D in the settings
// (the menu) and the choice is remembered in formicarium.view.v1. Where 3D cannot run the page
// starts in 2D cleanly. Firefox has no WebGL on this host: there the 3D cases check that the page
// falls back without an error and without a toast.

const VIEW_KEY = 'formicarium.view.v1';
const WORLD = '/?scenario=env-garden&seed=3';
const ORIGIN = `http://localhost:${Number(process.env['E2E_PORT'] ?? 4173)}`;

// a new player: no remembered view (the intro card and tips are only switched off)
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: ORIGIN,
        localStorage: [
          { name: 'formicarium.intro.dismissed.v1', value: '1' },
          { name: 'formicarium.hints.v1', value: JSON.stringify({ enabled: false }) },
          { name: 'formicarium.quality.v1', value: 'low' },
        ],
      },
    ],
  },
});
test.setTimeout(150_000);

type Win = { __formicarium?: { view?: { mode: '2d' | '3d' } } };
const mode = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (globalThis as unknown as Win).__formicarium?.view?.mode);
const stored = (page: Page): Promise<string | null> =>
  page.evaluate((k) => localStorage.getItem(k), VIEW_KEY);

/** True when this browser can run the 3D view (the toggle is not marked unavailable). */
async function can3d(page: Page): Promise<boolean> {
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect
    .poll(
      async () => {
        if ((await mode(page)) === '3d') return 'on';
        if ((await page.locator('#btn-view-3d').getAttribute('data-state')) === 'unavailable')
          return 'off';
        return 'wait';
      },
      { timeout: 90_000 },
    )
    .not.toBe('wait');
  return (await mode(page)) === '3d';
}

test('a new player starts in 3D (or cleanly in 2D without WebGL), and nothing is stored', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(WORLD);
  if (await can3d(page)) {
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('canvas[data-renderer="3d"]')).toBeVisible();
    await expect(page.locator('#btn-rotate-left')).toBeVisible();
  } else {
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('canvas[data-renderer="2d"]')).toBeVisible();
    await expect(page.locator('#saves-toast')).toHaveCount(0); // no toast for a default that cannot run
  }
  expect(await stored(page)).toBeNull(); // the default is not a choice
  expect(errors).toEqual([]);
});

test('the menu has a View choice that follows the quick toggle and is remembered', async ({
  page,
}) => {
  await page.goto(WORLD);
  const on3d = await can3d(page);
  await openMenu(page);
  if (!on3d) {
    await expect(page.locator('#view-setting')).toHaveCount(0);
    return;
  }
  const v3 = page.locator('#menu-view-3d');
  const v2 = page.locator('#menu-view-2d');
  await expect(v3).toHaveAttribute('aria-pressed', 'true');
  await expect(v2).toHaveAttribute('aria-pressed', 'false');
  await v2.click();
  await expect.poll(() => mode(page)).toBe('2d');
  await expect(v2).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
  expect(await stored(page)).toBe('2d');
  await page.reload();
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => mode(page)).toBe('2d');
  // the quick toggle moves the setting too
  await page.locator('#btn-view-3d').click();
  await expect.poll(() => mode(page), { timeout: 90_000 }).toBe('3d');
  await openMenu(page);
  await expect(page.locator('#menu-view-3d')).toHaveAttribute('aria-pressed', 'true');
  expect(await stored(page)).toBe('3d');
});

test('?webgl=0 starts in 2D for a new player: no toast, no error, no View choice', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(`${WORLD}&webgl=0`);
  await expect(page.locator('#btn-view-3d')).toHaveAttribute('data-state', 'unavailable');
  await expect.poll(() => mode(page)).toBe('2d');
  await expect(page.locator('#saves-toast')).toHaveCount(0);
  await openMenu(page);
  await expect(page.locator('#view-setting')).toHaveCount(0);
  expect(await stored(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('a saved 3D choice that cannot run falls back with a toast and stays saved', async ({
  page,
}) => {
  await page.addInitScript((k) => localStorage.setItem(k, '3d'), VIEW_KEY);
  await page.goto(`${WORLD}&webgl=0`);
  await expect(page.locator('#saves-toast-text')).toContainText('webgl=0');
  await expect.poll(() => mode(page)).toBe('2d');
  expect(await stored(page)).toBe('3d');
});

test('the tutorial starts in 2D whatever the setting', async ({ page }) => {
  await page.addInitScript((k) => localStorage.setItem(k, '3d'), VIEW_KEY);
  await page.goto('/?scenario=tutorial-meadow&seed=1&tutorial=meadow&step=m1');
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect.poll(() => mode(page)).toBe('2d');
  await expect(page.locator('canvas[data-renderer="3d"]')).toHaveCount(0);
  expect(await stored(page)).toBe('3d'); // the player's choice is untouched
});

test('a phone starts in 3D on the low preset, which it may raise', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await ctx.addInitScript(() => {
    localStorage.setItem('formicarium.intro.dismissed.v1', '1');
    localStorage.setItem('formicarium.hints.v1', JSON.stringify({ enabled: false }));
  });
  const page = await ctx.newPage();
  await page.goto(WORLD);
  expect(await can3d(page)).toBe(true);
  await page.locator('#btn-menu').click();
  await expect(page.locator('#menu-view-3d')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#menu-quality-low')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#menu-quality-medium').click();
  await expect(page.locator('#menu-quality-medium')).toHaveAttribute('aria-pressed', 'true');
  await ctx.close();
});

test('a device note from a slow fallback starts 2D silently; picking 3D clears it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'firefox', 'needs WebGL for the 3D pick');
  await page.addInitScript(() => {
    localStorage.setItem('formicarium.view.v1', '3d');
    localStorage.setItem('formicarium.view.fallback.v1', 'slow');
  });
  await page.goto(WORLD);
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect.poll(() => mode(page)).toBe('2d');
  await expect(page.locator('#saves-toast')).toHaveCount(0);
  await page.locator('#btn-view-3d').click();
  await expect.poll(() => mode(page), { timeout: 90_000 }).toBe('3d');
  expect(await page.evaluate(() => localStorage.getItem('formicarium.view.fallback.v1'))).toBe('');
});
