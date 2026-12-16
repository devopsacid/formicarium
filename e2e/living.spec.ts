import { expect, test, type Page } from '@playwright/test';
import { info, openWorld, pauseSim, startWorld, stepTicks, watchErrors } from './helpers.ts';

// The living colony (ADR-008, M1-B4): `m1-colony` starts from the World dialog and from
// `?scenario=`, draws ants and a nest, and the colony panel numbers move while the sim runs.

const URL = '/?scenario=m1-colony';

const value = async (page: Page, id: string): Promise<number> =>
  Number(await page.locator(`#${id}`).getAttribute('data-value'));

async function expectLiving(page: Page): Promise<void> {
  const toggle = page.locator('#btn-colony-toggle');
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.locator('#colony-body')).toBeVisible();
  await expect.poll(async () => (await info(page)).drawn, { timeout: 30_000 }).toBeGreaterThan(0);
  expect((await info(page)).nests).toBeGreaterThan(0);
  await pauseSim(page);
  const before = {
    workers: await value(page, 'colony-workers'),
    eggs: await value(page, 'colony-brood-eggs'),
    reserve: await value(page, 'colony-queen-reserve'),
  };
  expect(before.workers).toBeGreaterThan(0);
  // half a game day (3,600 ticks) while paused: the panel follows the world
  await stepTicks(page, 3600);
  await expect
    .poll(
      async () => {
        const now = {
          workers: await value(page, 'colony-workers'),
          eggs: await value(page, 'colony-brood-eggs'),
          reserve: await value(page, 'colony-queen-reserve'),
        };
        return JSON.stringify(now) !== JSON.stringify(before);
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

test.describe('living colony', () => {
  test('starts from ?scenario=m1-colony: ants, a nest, colony numbers that move', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(URL);
    await expectLiving(page);
    expect(errors).toEqual([]);
  });

  test('starts from the World dialog', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/?scenario=trail-toy');
    await expect(page.locator('#btn-colony-toggle')).toHaveCount(0);
    await startWorld(page, { scenario: 'm1-colony' });
    await expectLiving(page);
    expect(errors).toEqual([]);
  });

  test('the World dialog lists the living colony and none of the test scenarios', async ({
    page,
  }) => {
    await page.goto('/?scenario=trail-toy');
    await openWorld(page);
    await expect(page.locator('.world-card[data-scenario="m1-colony"]')).toBeVisible();
    for (const id of ['m1-sugar-cut', 'm1-protein-cut', 'm1-queen-removed', 'm1-colony-lean'])
      await expect(page.locator(`.world-card[data-scenario="${id}"]`)).toHaveCount(0);
  });
});
