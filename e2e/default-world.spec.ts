import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// Owner decision 2026-12-15: a bare `/` starts in env-garden, in 3D, with the camera tilted about
// 50 degrees so the terrain relief shows at first load. trail-toy stays selectable. Chromium and
// WebKit run the 3D checks; Firefox has no WebGL on this host (its fallback is view-default.spec.ts).
// DEFAULT_WORLD_SHOTS=<dir> writes the screenshots.

const ORIGIN = `http://localhost:${Number(process.env['E2E_PORT'] ?? 4173)}`;
const SHOTS = process.env['DEFAULT_WORLD_SHOTS'];

interface Host {
  mode: '2d' | '3d';
  renderer3d: { orbitState: { pitch: number; dist: number } } | null;
}
type G = { __formicarium?: { view?: Host; store: { get(): { scenario: string } } } };

const mode = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (globalThis as unknown as G).__formicarium?.view?.mode);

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

async function settle(page: Page): Promise<boolean> {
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

const SIZES = [
  { tag: 'desktop', width: 1280, height: 800 },
  { tag: 'phone', width: 390, height: 844 },
] as const;

for (const scheme of ['dark', 'light'] as const) {
  for (const size of SIZES) {
    test(`a bare / loads env-garden in 3D with a tilted camera (${size.tag}, ${scheme})`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: size.width, height: size.height });
      const errors = watchErrors(page);
      await page.goto('/');
      const on3d = await settle(page);
      await expect
        .poll(() =>
          page.evaluate(() => (globalThis as unknown as G).__formicarium?.store.get().scenario),
        )
        .toBe('env-garden');
      if (on3d) {
        const pitchDeg = await page.evaluate(
          () =>
            ((globalThis as unknown as G).__formicarium?.view?.renderer3d?.orbitState.pitch ?? 0) *
            (180 / Math.PI),
        );
        expect(pitchDeg).toBeGreaterThan(40);
        expect(pitchDeg).toBeLessThan(60);
        await expect(page.locator('canvas[data-renderer="3d"]')).toBeVisible();
      } else {
        await expect(page.locator('canvas[data-renderer="2d"]')).toBeVisible();
      }
      if (SHOTS !== undefined) {
        mkdirSync(SHOTS, { recursive: true });
        await page.waitForTimeout(1500);
        await page.screenshot({
          path: `${SHOTS}/${testInfo.project.name}-${size.tag}-${scheme}.png`,
        });
      }
      expect(errors).toEqual([]);
    });
  }
}

test('?scenario=trail-toy still starts the toy, and Home returns to the tilted whole-world view', async ({
  page,
}) => {
  await page.goto('/?scenario=trail-toy');
  const on3d = await settle(page);
  await expect
    .poll(() =>
      page.evaluate(() => (globalThis as unknown as G).__formicarium?.store.get().scenario),
    )
    .toBe('trail-toy');
  test.skip(!on3d, 'no WebGL on this browser');
  await page.keyboard.press('Home');
  const pitchDeg = await page.evaluate(
    () =>
      ((globalThis as unknown as G).__formicarium?.view?.renderer3d?.orbitState.pitch ?? 0) *
      (180 / Math.PI),
  );
  expect(pitchDeg).toBeGreaterThan(40);
  expect(pitchDeg).toBeLessThan(60);
});

test('the first-run help and the founding banner agree with the default world', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#btn-help')).toBeVisible();
  await page.locator('#btn-help').click();
  const help = page.locator('#help-dialog');
  await expect(help).toContainText('A young queen has landed');
  await expect(help).toContainText('Once the nest is open');
  await expect(help).not.toContainText('Ants leave the nest');
  await page.keyboard.press('Escape');
  await expect(page.locator('.founding-banner')).toContainText('The young queen has landed');
});

test.describe('a new player', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const [url, text] of [
    ['/', 'A young queen has landed'],
    ['/?scenario=trail-toy', 'Ants leave the nest, find food and lay trails'],
  ] as const) {
    test(`the intro card of ${url} reads "${text}"`, async ({ page }) => {
      await page.goto(url);
      await expect(page.locator('#intro-card')).toContainText(text);
    });
  }
});
