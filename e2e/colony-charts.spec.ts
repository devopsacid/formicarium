import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SHOT, setLang, stepTicks, watchErrors } from './helpers.ts';
import {
  SIZES,
  boxOf,
  device,
  openColony,
  openNest,
  overlaps,
  type Box,
} from './room-card-helpers.ts';

// The colony charts (docs/design/nest-detail-view.md 3.3): "Work over the last 3 days" from the
// client's hourly TaskHistory and "Where the workers are" from the occupancy rows, in the colony
// panel's Population section. Game hours pass with debug steps while the sim is paused (300 ticks
// per game hour). Chromium and WebKit. COLONY_CHARTS_SHOTS=<dir> writes a screenshot per case.

const SHOTS = process.env['COLONY_CHARTS_SHOTS'];
const HOUR = 300;

test.use({ actionTimeout: 20_000 });

test.describe('colony charts', () => {
  test.setTimeout(240_000);
  for (const view of ['2d', '3d'] as const) {
    for (const scheme of ['dark', 'light'] as const) {
      for (const size of SIZES) {
        test(`${view} ${scheme} ${size.name}: the history chart fills as game hours pass, the where list sums the rooms`, async ({
          browser,
          browserName,
        }) => {
          test.skip(browserName === 'firefox', 'no WebGL on this host');
          const { ctx, page } = await device(browser, browserName, size, scheme, view);
          const errors = watchErrors(page);
          await openNest(page, view);
          // six game hours
          await stepTicks(page, 6 * HOUR + 50);
          await openColony(page);
          await expect(page.locator('#colony-body')).toBeVisible();
          const chart = page.locator('#colony-work-history svg.work-chart');
          await expect(chart).toBeVisible({ timeout: 30_000 }); // the charts chunk is fetched on first use
          const samples = Number(await chart.getAttribute('data-samples'));
          expect(samples).toBeGreaterThanOrEqual(6);
          expect(samples).toBeLessThanOrEqual(72);
          // eight stacked areas in the colony key, each with a drawn path
          await expect(chart.locator('path')).toHaveCount(8);
          const d = await chart.locator('path').first().getAttribute('d');
          expect(d).toMatch(/^M[\d. ]+L/);
          expect(d).not.toContain('NaN');
          // a text alternative: a summary as the name, and a table of the last hours
          await expect(chart).toHaveAttribute('role', 'img');
          expect(await chart.getAttribute('aria-label')).toMatch(/Nurse \d+ now/);
          expect(await page.locator('#colony-work-history table tbody tr').count()).toBeGreaterThan(
            5,
          );
          // the history is short of the window: the note says so
          await expect(page.locator('#colony-work-note')).toContainText(
            'Kept since this page opened',
          );
          // where the workers are: the rows add up to the occupancy (stub: 2 in tunnels) and the outside
          const where = page.locator('#colony-where');
          await where.scrollIntoViewIfNeeded();
          await expect(where).toBeVisible();
          await expect(where.locator('[data-where-row="tunnels"]')).toHaveAttribute(
            'data-value',
            '2',
          );
          expect(await where.locator('li[data-where-row^="tag-"]').count()).toBe(3);
          // the chart fits inside the drawer and the drawer stays clear of the dock
          const box = (await boxOf(page, '#colony-work-history svg')) as Box;
          const drawer = (await boxOf(page, '#colony-drawer')) as Box;
          expect(box.x).toBeGreaterThanOrEqual(drawer.x - 1);
          expect(box.x + box.w).toBeLessThanOrEqual(drawer.x + drawer.w + 1);
          expect(box.w).toBeGreaterThan(120);
          const dock = await boxOf(page, '.dock');
          if (dock !== null) expect(overlaps(drawer, dock)).toBe(false);
          // no horizontal scroll inside the panel
          expect(
            await page.evaluate(() => {
              const b = document.getElementById('colony-body');
              return b === null ? 0 : b.scrollWidth - b.clientWidth;
            }),
          ).toBeLessThanOrEqual(1);
          if (SHOTS !== undefined) {
            mkdirSync(SHOTS, { recursive: true });
            await page.locator('#colony-work-history').scrollIntoViewIfNeeded();
            await page.screenshot({
              ...SHOT,
              path: `${SHOTS}/charts-${view}-${size.name}-${scheme}-${browserName}.png`,
            });
          }
          expect(errors).toEqual([]);
          await ctx.close();
        });
      }
    }
  }

  test('the chart captions follow the language live', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', '2d');
    await openNest(page, '2d');
    await stepTicks(page, 3 * HOUR + 50);
    await openColony(page);
    const figure = page.locator('#colony-work-history');
    await expect(figure.locator('figcaption')).toHaveText('Work over the last 3 days', {
      timeout: 30_000,
    });
    await expect(page.locator('#colony-where figcaption')).toHaveText('Where the workers are');
    await setLang(page, 'sk');
    await expect(figure.locator('figcaption')).toHaveText('Práca za posledné 3 dni');
    await expect(page.locator('#colony-where figcaption')).toHaveText('Kde sú robotnice');
    await expect(page.locator('#colony-where [data-where-row="tunnels"]')).toContainText('Chodby');
    await ctx.close();
  });
});
