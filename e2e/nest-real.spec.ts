import { expect, test, type Page } from '@playwright/test';
import { hud, tickOf, watchErrors, worldToScreen } from './helpers.ts';
import {
  chooseBlueprint,
  dragCells,
  materialAt,
  needCanvas,
  nestInfo,
  siteStats,
  stepTo,
  workerTick,
} from './nest-helpers.ts';

// The nest on the real sim (lane M2-E-C): m2-founding through the worker's real backend, with no
// stub. The queen lands, the player picks the nest site, she digs in and the colony opens; the
// blueprint tool marks cells that the workers then dig; the nest layer is drawn from the real soil
// and rooms sections. Game time is fast-forwarded with debug steps while paused (the pacer caps
// the sim at 10x: the founding alone is 27,700 ticks, 46 minutes of real time at 10x), and the 10x
// speed control is checked on its own below.

const FOUNDING = '/?scenario=m2-founding&seed=5';
/** Section cells of the blueprint: soil next to the queen's chamber (x 128-131, y 10-13). */
const DIG = { x0: 132, y0: 10, x1: 141, y1: 12 };
/** Ticks (sim) until the colony is OPEN in the real sim (27,721 for seed 7; margin for the seed). */
const OPEN_BY_TICK = 30_000;
/** Game days to run in the "long run" test: FM_NEST_DAYS (default 8; 28 is a whole game year). */
const DAYS = Number(process.env['FM_NEST_DAYS'] ?? 8);
const TICKS_PER_DAY = 7_200;
/** Test timeout when FM_NEST_DAYS is set: 40 minutes. */
const LONG_RUN_MS = 2_400_000;

const phase = (page: Page): Promise<string | null> =>
  page.locator('#founding-state').getAttribute('data-value');

async function landed(page: Page): Promise<void> {
  await page.goto(FOUNDING);
  await needCanvas(page);
  await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '0', {
    timeout: 20_000,
  });
}

/** Click the ground 12 cm right of the queen (world cm 140, 300). */
async function pickSite(page: Page): Promise<void> {
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(5);
  const p = await worldToScreen(page, 140, 300);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await siteStats(page)).siteIntents).toBe(1);
}

test.describe('the nest on the real sim', () => {
  test.setTimeout(240_000);

  test('the queen lands, the player picks the site, she digs in and the colony opens', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await landed(page);
    await expect(page.locator('#founding-hint')).toContainText('Click the ground');
    await expect(page.locator('#btn-view-toggle')).toHaveCount(0); // no nest yet
    await pickSite(page);
    await expect.poll(() => phase(page), { timeout: 20_000 }).toMatch(/^[12]$/);
    // 10x: the sim digs in at ten times the real rate (about 100 ticks a second)
    await page.locator('#btn-speed-10').click();
    await expect(page.locator('#btn-speed-10')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '2', {
      timeout: 30_000,
    });
    await expect(page.locator('#btn-view-toggle')).toBeVisible(); // the nest exists now
    // sealed in, nanitics, open: the rest of the founding at the debug speed
    await stepTo(page, 4_000);
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '3');
    await stepTo(page, OPEN_BY_TICK);
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '5');
    await expect(page.locator('#founding-hint')).toContainText('The workers have opened the nest');
    expect(errors).toEqual([]);
  });

  test('the nest layer shows the real soil and rooms; a dig blueprint is dug by the workers', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await stepTo(page, OPEN_BY_TICK);
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '5');
    await page.locator('#btn-view-toggle').click();
    await expect.poll(async () => (await nestInfo(page)).soil?.chunks).toBeGreaterThan(0);
    const soil = (await nestInfo(page)).soil;
    expect(soil).toMatchObject({ layer: 2, sectionW: 256, sectionD: 200 });
    expect(soil?.rooms).toBeGreaterThan(0);
    // the queen's chamber is air, the soil beside it is not (material 0 is air)
    await expect.poll(() => materialAt(page, 129, 11)).toBe(0);
    expect(await materialAt(page, DIG.x1 + 4, 11)).toBeGreaterThan(0);
    const before = await dugCells(page);
    // mark the cells with the blueprint tool, confirm with Enter
    await chooseBlueprint(page);
    await dragCells(page, { x: DIG.x0, y: DIG.y0 }, { x: DIG.x1, y: DIG.y1 });
    await expect(page.locator('#blueprint-summary')).toContainText('30 cells to dig');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await siteStats(page)).blueprintAcks).toBe(1);
    // the sim is paused (stepTo): the intent applies on the next ticks, and the mark comes back in the soil stream
    await stepTo(page, (await workerTick(page)) + 20);
    await expect
      .poll(async () => ((await cellAtMark(page, DIG.x0 + 2, DIG.y0 + 1)) & 1) === 1)
      .toBe(true);
    // the workers dig it: cells turn to air (sim time, stepped while paused)
    const from = await workerTick(page);
    await stepTo(page, from + 4_000);
    await expect.poll(() => dugCells(page), { timeout: 20_000 }).toBeGreaterThan(before + 2);
    expect(errors).toEqual([]);
  });

  test('10x: the clock runs ten times faster, and the colony lives through game days', async ({
    page,
  }) => {
    // FM_NEST_DAYS set (e.g. 28, a whole game year): the run is long, so give it a long budget.
    // Run it with: FM_NEST_DAYS=28 pnpm exec playwright test -c e2e/playwright.config.ts nest-real -g "10x" --project=chromium
    // (after `pnpm --filter @formicarium/app run build:e2e`). It is not part of normal CI.
    if (process.env['FM_NEST_DAYS'] !== undefined) test.setTimeout(LONG_RUN_MS);
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await stepTo(page, OPEN_BY_TICK);
    // the speed control: at 10x the sim advances about 100 ticks a second
    await page.locator('#btn-speed-10').click();
    const t0 = await workerTick(page);
    const w0 = Date.now();
    await expect
      .poll(async () => (await workerTick(page)) - t0, { timeout: 30_000 })
      .toBeGreaterThan(300);
    const rate = ((await workerTick(page)) - t0) / ((Date.now() - w0) / 1000);
    test
      .info()
      .annotations.push({ type: 'rate', description: `${rate.toFixed(0)} ticks/s at 10x` });
    expect(rate).toBeGreaterThan(40); // 100 on an idle machine; the pacer drops ticks it cannot run
    // game days, as far as the budget allows: stepping while paused is 10x and more
    const target = Math.max(OPEN_BY_TICK + 1000, DAYS * TICKS_PER_DAY);
    const started = Date.now();
    await stepTo(
      page,
      target,
      process.env['FM_NEST_DAYS'] !== undefined ? LONG_RUN_MS - 60_000 : 200_000,
    );
    test.info().annotations.push({
      type: 'run',
      description: `${DAYS} game days in ${Date.now() - started} ms`,
    });
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '5');
    // the colony is alive and has grown: workers, brood and a queen in the panel
    await expect(page.locator('#colony-toggle, #btn-colony-toggle').first()).toBeVisible();
    const day = Number(await hud(page, 'tick')) / TICKS_PER_DAY;
    expect(day).toBeGreaterThanOrEqual(DAYS);
    const panel = await page.evaluate(
      () =>
        (
          globalThis as unknown as {
            __formicarium: {
              client: { colonyPanel: { living: boolean; workers?: number } | null };
            };
          }
        ).__formicarium.client.colonyPanel,
    );
    expect(panel?.living).toBe(true);
    test.info().annotations.push({ type: 'colony', description: JSON.stringify(panel) });
    if (process.env['FM_NEST_DAYS'] !== undefined)
      console.log(`NESTDAYS ${DAYS} ${JSON.stringify(panel)}`);
    expect(errors).toEqual([]);
  });
});

/** Mark bits of a section cell as drawn from the soil stream. */
async function cellAtMark(page: Page, x: number, y: number): Promise<number> {
  return page.evaluate(
    ([cx, cy]) =>
      (
        globalThis as unknown as {
          __formicarium: {
            renderer: { soilCellAt(x: number, y: number): { mark: number } | null };
          };
        }
      ).__formicarium.renderer.soilCellAt(cx as number, cy as number)?.mark ?? 0,
    [x, y],
  );
}

/** Dug (air) cells inside the blueprint rectangle. */
async function dugCells(page: Page): Promise<number> {
  let n = 0;
  for (let x = DIG.x0; x <= DIG.x1; x++)
    for (let y = DIG.y0; y <= DIG.y1; y++) if ((await materialAt(page, x, y)) === 0) n++;
  return n;
}
