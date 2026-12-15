import { expect, test, type Page } from '@playwright/test';
import { pauseSim, pileAmounts, stats, stepTicks, tickOf, worldToScreen } from './helpers.ts';

// The core promise of the toy: paint a food trail from the nest to a pile and the colony takes
// more food from that pile than an unpainted run of the same world. Same seed, same number of
// ticks (stepped while paused, so no wall-clock noise); measured with the pile amounts the
// worker reports, not with pixels.

const TICKS = 3000;

interface Layout {
  nest: { x: number; y: number };
  piles: { x: number; y: number }[];
}

async function layout(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const w = (
      globalThis as unknown as {
        __formicarium: {
          client: {
            world: {
              entrances: { x: number; y: number }[];
              piles: { x: number; y: number }[];
            } | null;
          };
        };
      }
    ).__formicarium.client.world;
    if (!w) throw new Error('no world yet');
    const cm = (v: number): number => v / 256;
    return {
      nest: { x: cm(w.entrances[0]!.x), y: cm(w.entrances[0]!.y) },
      piles: w.piles.map((p) => ({ x: cm(p.x), y: cm(p.y) })),
    };
  });
}

async function start(page: Page): Promise<Layout> {
  await page.goto('/?scenario=trail-toy&ants=300&seed=11');
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
  await expect.poll(async () => (await pileAmounts(page)).length).toBeGreaterThan(0);
  await pauseSim(page);
  return layout(page);
}

/** Food taken from pile `index` over the run: initial minus final amount. */
async function taken(page: Page, index: number, initial: number): Promise<number> {
  await expect
    .poll(async () => (await pileAmounts(page))[index] ?? initial, { timeout: 20_000 })
    .toBeLessThanOrEqual(initial);
  return initial - ((await pileAmounts(page))[index] ?? initial);
}

test('a painted food trail to a pile brings more pickups there than the same run unpainted', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName === 'firefox', 'a sim property, checked in chromium and webkit');
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => localStorage.setItem('formicarium.view.v1', '2d')); // flat-view test

  // control: nothing painted
  const control = await ctx.newPage();
  const geo = await start(control);
  // the pile nearest to the nest is the target
  const dist = (p: { x: number; y: number }): number =>
    Math.hypot(p.x - geo.nest.x, p.y - geo.nest.y);
  const target = geo.piles.map((p, i) => ({ i, d: dist(p) })).sort((a, b) => a.d - b.d)[0]!.i;
  const initial = (await pileAmounts(control))[target]!;
  await stepTicks(control, TICKS);
  const controlTaken = await taken(control, target, initial);
  await control.close();

  // painted: one stroke from the nest to the pile before the first tick
  const painted = await ctx.newPage();
  const geo2 = await start(painted);
  expect(geo2).toEqual(geo);
  await painted.keyboard.press('b');
  await painted.locator('#brush-strength').fill('255');
  const a = await worldToScreen(painted, geo.nest.x, geo.nest.y);
  const b = await worldToScreen(painted, geo.piles[target]!.x, geo.piles[target]!.y);
  await painted.mouse.move(a.x, a.y);
  await painted.mouse.down();
  await painted.mouse.move(b.x, b.y, { steps: 25 });
  await painted.mouse.up();
  await expect.poll(async () => (await stats(painted)).brushAcks).toBeGreaterThan(0);
  await stepTicks(painted, TICKS);
  const paintedTaken = await taken(painted, target, initial);
  await ctx.close();

  test.info().annotations.push({
    type: 'pickups',
    description: `painted ${paintedTaken} vs control ${controlTaken} (ticks ${TICKS})`,
  });
  // Measurably more, not merely different: at least a quarter more than the control, and a
  // minimum of food that rules out two near-zero runs.
  expect(paintedTaken, `painted ${paintedTaken} vs control ${controlTaken}`).toBeGreaterThan(
    controlTaken * 1.25,
  );
  expect(paintedTaken).toBeGreaterThan(0);
});
