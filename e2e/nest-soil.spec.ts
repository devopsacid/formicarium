import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TICK_A, fixtureSoilCell0 } from '../packages/protocol/src/index.ts';
import { soilTexelColor } from '../packages/render/src/soil-colors.ts';
import { SHOT, info, pauseSim, pixelsAt, setLang, tickOf, watchErrors } from './helpers.ts';

// Nest soil view, blueprint tool, founding story, run-end screen and cell inspect (lane M2-F-N),
// against the scripted stubs: stub:v4 (soil-v1 fixtures, a founding queen digging then sealed in),
// stub:v4-founding (LANDED to OPEN after a nestSite intent) and stub:v4-ended (dies of predation).

const V4 = '/?scenario=stub:v4';
const FOUNDING = '/?scenario=stub:v4-founding';
const ENDED = '/?scenario=stub:v4-ended';

interface SoilInfo {
  layer: number;
  sectionW: number;
  sectionD: number;
  chunks: number;
  rooms: number;
  revision: number;
}
interface NestInfo {
  viewLayer: number;
  nestLabels: string[];
  soil: SoilInfo | null;
  climate: string;
  zoom: number;
}
const nest = (page: Page): Promise<NestInfo> => info(page) as unknown as Promise<NestInfo>;

interface Fm {
  renderer: {
    cellToScreen(x: number, y: number): { x: number; y: number };
    soilCellAt(x: number, y: number): { soil: number; mark: number } | null;
    lookAt(x: number, y: number): void;
    setZoom(z: number): void;
  };
  stats: { blueprintIntents: number; blueprintAcks: number; siteIntents: number };
  store: { get(): { tool: string; viewLayer: number; soilReady: boolean } };
}
const cellPx = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([cx, cy]) =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.cellToScreen(
        cx as number,
        cy as number,
      ),
    [x, y],
  );
const cellAt = (page: Page, x: number, y: number): Promise<{ soil: number; mark: number } | null> =>
  page.evaluate(
    ([cx, cy]) =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.soilCellAt(
        cx as number,
        cy as number,
      ),
    [x, y],
  );
const stats = (page: Page): Promise<Fm['stats']> =>
  page.evaluate(() => (globalThis as unknown as { __formicarium: Fm }).__formicarium.stats);

async function colorAtCell(page: Page, x: number, y: number): Promise<number> {
  await settle(page);
  const p = await cellPx(page, x, y);
  const png = await page.screenshot({
    ...SHOT,
    clip: { x: Math.round(p.x) - 6, y: Math.round(p.y) - 6, width: 12, height: 12 },
  });
  return (await pixelsAt(page, png, [{ x: 6, y: 6 }], 12))[0] as number;
}
const close = (a: number, b: number, tol = 12): boolean =>
  [16, 8, 0].every((sh) => Math.abs(((a >> sh) & 255) - ((b >> sh) & 255)) <= tol);

/** Skip when the browser cannot draw (no WebGL here: there is no canvas to look at or click). */
async function needCanvas(page: Page): Promise<void> {
  await expect(page.locator('#hud')).toBeAttached();
  await expect
    .poll(
      async () =>
        (await page.locator('#view canvas').count()) + (await page.locator('#problem').count()),
    )
    .toBeGreaterThan(0);
  test.skip((await page.locator('#view canvas').count()) === 0, 'no WebGL here: nothing is drawn');
}

async function readyNest(page: Page, url = V4): Promise<void> {
  await page.goto(url);
  await needCanvas(page);
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(FIXTURE_TICK_A);
  await page.locator('#btn-view-toggle').click();
  await expect.poll(async () => (await nest(page)).soil?.chunks).toBe(4);
}

/** Wait until the nest view stopped moving: panels opening or folding refit the camera. */
async function settle(page: Page): Promise<void> {
  let prev = '';
  await expect
    .poll(
      async () => {
        const k = JSON.stringify([await cellPx(page, 0, 0), await cellPx(page, 127, 95)]);
        const same = k === prev;
        prev = k;
        await page.waitForTimeout(400);
        return same;
      },
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
}

async function drag(
  page: Page,
  a: { x: number; y: number },
  b: { x: number; y: number },
): Promise<void> {
  await settle(page);
  const pa = await cellPx(page, a.x, a.y);
  const pb = await cellPx(page, b.x, b.y);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
}
async function clickCell(page: Page, x: number, y: number): Promise<void> {
  await settle(page);
  const p = await cellPx(page, x, y);
  await page.mouse.click(p.x, p.y);
}

async function chooseBlueprint(page: Page): Promise<void> {
  if (await page.locator('#tool-panel-body').isHidden())
    await page.locator('#btn-tools-toggle').click();
  await page.locator('#tool-blueprint').click();
  await expect(page.locator('#tool-blueprint')).toHaveAttribute('aria-pressed', 'true');
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const box = async (page: Page, sel: string): Promise<Rect | null> =>
  (await page.locator(sel).count()) === 0 || !(await page.locator(sel).first().isVisible())
    ? null
    : page.locator(sel).first().boundingBox();

test.describe('soil in the nest view', () => {
  test('draws the soil planes: materials, dug air, tags, marks and the mound', async ({ page }) => {
    const errors = watchErrors(page);
    await readyNest(page);
    await pauseSim(page); // a still picture: the stub toggles the brood chamber every 10 s
    const i = await nest(page);
    expect(i.soil).toMatchObject({ layer: 2, sectionW: 128, sectionD: 96, chunks: 4, rooms: 3 });
    // (x, y) cells away from the ants and from the room outlines
    const probes = [
      { x: 110, y: 60, what: 'clay' },
      { x: 110, y: 90, what: 'sand' },
      { x: 106, y: 72, what: 'stone' },
      { x: 100, y: 10, what: 'root' },
      { x: 56, y: -2, what: 'loose mound' },
      { x: 62, y: 10, what: 'shaft air' },
      { x: 60, y: -20, what: 'sky' },
      { x: 92, y: 42, what: 'dig mark (pupa chamber)' },
      { x: 35, y: 37, what: 'wet store' },
      { x: 66, y: 22, what: 'queen room tag' },
    ];
    for (const p of probes) {
      const cell = fixtureSoilCell0(0, p.x, p.y);
      const expected = soilTexelColor(cell.soil, cell.mark, p.x, p.y);
      const got = await colorAtCell(page, p.x, p.y);
      expect(
        close(got, expected),
        `${p.what} at ${p.x},${p.y}: ${got.toString(16)} vs ${expected.toString(16)}`,
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });

  test('the soil updates when a delta arrives (the brood chamber widens)', async ({ page }) => {
    await readyNest(page);
    await page.locator('#btn-speed-10').click();
    const before = (await nest(page)).soil?.revision ?? 0;
    const states = new Set<number>();
    await expect
      .poll(
        async () => {
          states.add(((await cellAt(page, 86, 25)) as { soil: number }).soil);
          return states.size;
        },
        { timeout: 20_000, intervals: [50] },
      )
      .toBe(2);
    expect((await nest(page)).soil?.revision).toBeGreaterThan(before);
    // the picture follows the planes: once the sim is paused and the last delta arrived, the
    // texel of the cell has the colour the planes give
    await pauseSim(page);
    await expect
      .poll(
        async () => {
          // an interior cell of the brood chamber, away from the room outline and the ants
          const c = (await cellAt(page, 78, 27)) as { soil: number; mark: number };
          return close(await colorAtCell(page, 78, 27), soilTexelColor(c.soil, c.mark, 78, 27), 14);
        },
        { timeout: 15_000 },
      )
      .toBe(true);
  });

  test('draws room names and the climate overlay with its values, and the key', async ({
    page,
  }) => {
    await readyNest(page);
    await pauseSim(page);
    // the room names are DOM chips now (nest-chips.spec.ts covers their geometry)
    // (with the worker's occupancy the label carries the workers of the room: "Brood: 3 workers")
    await expect(page.locator('.room-chip[data-tag="2"]')).toHaveAttribute(
      'aria-label',
      /^Brood(: \d+ workers?)?$/,
    );
    // work badges (on by default in the nest, work-marks.spec.ts) would sit on the probed cell
    await page.evaluate(() => {
      (
        globalThis as unknown as { __formicarium: { store: { set(p: object): void } } }
      ).__formicarium.store.set({ workMarks: false });
    });
    const off = await colorAtCell(page, 76, 27);
    await page.locator('#btn-tools-toggle').isVisible();
    if (await page.locator('#tool-panel-body').isHidden())
      await page.locator('#btn-tools-toggle').click();
    await page.locator('#room-colour-temperature').click();
    await expect(page.locator('#room-colour-temperature')).toHaveAttribute('aria-pressed', 'true');
    expect((await nest(page)).climate).toBe('temperature');
    // the room is filled with the scale colour now
    await expect.poll(async () => close(await colorAtCell(page, 76, 27), off, 6)).toBe(false);
    await expect(page.locator('#climate-scale')).toBeVisible();
    // zoomed in on the rooms: a label is drawn only where it fits, and fonts differ per machine
    await page.evaluate(() => {
      const r = (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer;
      r.setZoom(14);
      r.lookAt(70, 27);
    });
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => /°C/.test(l)))
      .toBe(true);
    await page.locator('#room-colour-co2').click();
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => /CO₂ /.test(l)))
      .toBe(true);
    await page.locator('#soil-legend summary').click();
    await expect(page.locator('#soil-legend li')).toHaveCount(10);
  });
});

test.describe('blueprint tool', () => {
  test.beforeEach(async ({ page }) => {
    await readyNest(page);
    await pauseSim(page);
  });

  test('the tool exists in the nest view only, and P selects it', async ({ page }) => {
    await page.locator('#btn-view-toggle').click(); // back to the surface
    await expect.poll(async () => (await nest(page)).viewLayer).toBe(0);
    await expect(page.locator('#tool-blueprint')).toHaveCount(0);
    await page.locator('#btn-view-toggle').click();
    await expect.poll(async () => (await nest(page)).soil?.chunks).toBe(4);
    await page.locator('#view canvas').focus();
    await page.keyboard.press('p');
    await expect(page.locator('#tool-blueprint')).toHaveAttribute('aria-pressed', 'true');
    // leaving the nest drops the tool
    await page.locator('#btn-view-toggle').click();
    await expect.poll(async () => (await nest(page)).viewLayer).toBe(0);
    await expect(page.locator('#tool-pan')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a dig drag shows its preview first; Confirm sends the intent and it is acknowledged', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await chooseBlueprint(page);
    await drag(page, { x: 20, y: 60 }, { x: 29, y: 67 }); // 10 x 8 clay cells
    await expect(page.locator('#blueprint-summary')).toHaveText('80 cells to dig');
    await expect(page.locator('#blueprint-size')).toHaveText('10 × 8');
    expect((await stats(page)).blueprintIntents).toBe(0); // a preview, not yet sent
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => l === '80 cells to dig'))
      .toBe(true);
    await page.locator('#blueprint-confirm').click();
    await expect(page.locator('#blueprint-status')).toHaveText('Plan sent to the colony.');
    expect(await stats(page)).toMatchObject({ blueprintIntents: 1, blueprintAcks: 1 });
    await expect(page.locator('#blueprint-summary')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Enter confirms and Escape discards a draft', async ({ page }) => {
    await chooseBlueprint(page);
    await drag(page, { x: 20, y: 60 }, { x: 24, y: 64 });
    await expect(page.locator('#blueprint-summary')).toHaveText('25 cells to dig');
    await page.keyboard.press('Escape');
    await expect(page.locator('#blueprint-summary')).toHaveCount(0);
    expect((await stats(page)).blueprintIntents).toBe(0);
    await drag(page, { x: 20, y: 60 }, { x: 24, y: 64 });
    await expect(page.locator('#blueprint-summary')).toHaveText('25 cells to dig');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stats(page)).blueprintAcks).toBe(1);
  });

  test('a rectangle wider than 64 cells is sent in pieces, clamped to the section', async ({
    page,
  }) => {
    await chooseBlueprint(page);
    // from outside the left edge to x 119: clamped to 0..119 = 120 wide, 2 pieces
    await drag(page, { x: 0, y: 55 }, { x: 119, y: 58 });
    await expect(page.locator('#blueprint-size')).toContainText('120 × 4');
    await expect(page.locator('#blueprint-size')).toContainText('2 pieces');
    await page.locator('#blueprint-confirm').click();
    await expect.poll(async () => (await stats(page)).blueprintAcks).toBe(2);
    expect((await stats(page)).blueprintIntents).toBe(2);
  });

  test('says what cannot be dug and has nothing to confirm on an already dug area', async ({
    page,
  }) => {
    await chooseBlueprint(page);
    await drag(page, { x: 98, y: 10 }, { x: 102, y: 11 }); // topsoil with the root column
    await expect(page.locator('#blueprint-summary')).toContainText('8 cells to dig');
    await expect(page.locator('#blueprint-summary')).toContainText('2 cells cannot be dug');
    await page.keyboard.press('Escape');
    await drag(page, { x: 60, y: 2 }, { x: 61, y: 6 }); // the shaft: air
    await expect(page.locator('#blueprint-summary')).toHaveText('Nothing here to do');
    await expect(page.locator('#blueprint-confirm')).toBeDisabled();
  });

  test('cancel marks clears marked cells; tag room and seal send one intent each', async ({
    page,
  }) => {
    await chooseBlueprint(page);
    await page.locator('#blueprint-mode-cancel').click();
    await drag(page, { x: 90, y: 40 }, { x: 99, y: 47 }); // the planned pupa chamber, 80 marked cells
    await expect(page.locator('#blueprint-summary')).toHaveText('80 marks to clear');
    await page.locator('#blueprint-confirm').click();
    await expect.poll(async () => (await stats(page)).blueprintAcks).toBe(1);

    await page.locator('#blueprint-mode-room').click();
    await page.locator('#blueprint-tag').selectOption('3'); // store
    await clickCell(page, 62, 24); // the queen room
    await expect(page.locator('#blueprint-summary')).toHaveText('Tag this room');
    await page.locator('#blueprint-confirm').click();
    await expect.poll(async () => (await stats(page)).blueprintAcks).toBe(2);

    await page.locator('#blueprint-mode-seal').click();
    await clickCell(page, 61, 4); // near the shaft: snaps to the entrance cell on the ground line
    await expect(page.locator('#blueprint-summary')).toHaveText('Seal this entrance');
    await page.locator('#blueprint-confirm').click();
    await expect.poll(async () => (await stats(page)).blueprintAcks).toBe(3);
    // a click on solid rock has no room to tag and no entrance to seal
    await clickCell(page, 110, 60);
    await expect(page.locator('#blueprint-summary')).toHaveCount(0);
  });

  test('keyboard route: Enter sets the first corner at the view centre, Enter again the second', async ({
    page,
  }) => {
    await chooseBlueprint(page);
    await page.locator('#view canvas').focus();
    // zoomed in as far as it goes, so that the view centre (the middle of the free area, which the
    // camera cannot move past the section's edge) can reach the points below on a wide screen
    await page.evaluate(() =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.setZoom(40),
    );
    await page.evaluate(() =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.lookAt(40.5, 60.5),
    );
    await page.keyboard.press('Enter');
    await page.evaluate(() =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.lookAt(44.5, 63.5),
    );
    await page.keyboard.press('Enter');
    await expect(page.locator('#blueprint-summary')).toHaveText('20 cells to dig');
  });

  test('the intent is refused by the worker when it breaks the protocol bounds (error shown)', async ({
    page,
  }) => {
    await chooseBlueprint(page);
    await page.evaluate(() => {
      const fm = (
        globalThis as unknown as { __formicarium: { client: { send(i: unknown): void } } }
      ).__formicarium;
      fm.client.send({ kind: 'blueprint', nest: 0, op: 0, tag: 0, x0: 5, y0: 5, x1: 500, y1: 9 });
    });
    await expect
      .poll(async () => await page.locator('#blueprint-status').getAttribute('data-kind'))
      .toBe('rejected');
    await expect(page.locator('#blueprint-status')).toContainText('The plan was refused');
  });
});

test.describe('cell inspect', () => {
  test('a click on a soil cell with the inspect tool opens its card', async ({ page }) => {
    const errors = watchErrors(page);
    await readyNest(page);
    await pauseSim(page);
    await page.locator('#view canvas').focus();
    await page.keyboard.press('i');
    await clickCell(page, 61, 10); // shaft cell
    const card = page.locator('#inspect-card');
    await expect(card).toHaveAttribute('data-kind', 'cell');
    await expect(card.locator('#inspect-material')).toContainText('Dug air');
    await expect(card.locator('#inspect-exit')).toContainText('cm');
    await expect(card.locator('#inspect-position')).toContainText('61 cm across, 10 cm down');
    // a cell of a room opens the room card; the cell's rows are in its "Cell details" disclosure
    await clickCell(page, 75, 26);
    const roomCard = page.locator('#room-card');
    await expect(roomCard).toHaveAttribute('data-room', '2', { timeout: 30_000 });
    await roomCard.locator('summary').click();
    await expect(roomCard.locator('#inspect-tag')).toContainText('Brood chamber');
    await expect(roomCard.locator('#inspect-room')).toContainText('Room 2');
    await expect(roomCard.locator('#inspect-temperature')).toContainText('°C');
    // solid soil: material and grains
    await clickCell(page, 75, 45);
    await expect(card.locator('#inspect-material')).toContainText('Clay');
    await expect(card.locator('#inspect-grains')).toContainText('8 of 8');
    await expect(card.locator('#inspect-exit')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('founding story', () => {
  test('banners follow the stub from LANDED to OPEN, with the field-guide notes', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(FOUNDING);
    await needCanvas(page);
    const state = page.locator('#founding-state');
    await expect(state).toHaveAttribute('data-value', '0', { timeout: 15_000 });
    await expect(state).toHaveText('Landed');
    await expect(page.locator('#founding-hint')).toContainText('Click the ground');
    await expect(page.locator('.founding-banner [data-guide="foundingQueen"]')).toHaveCount(1);
    await expect(page.locator('#btn-view-toggle')).toHaveCount(0); // no nest yet
    // pick the site: a click on the ground sends a nestSite intent
    const canvas = page.locator('#view canvas');
    const b = (await canvas.boundingBox()) as Rect;
    await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.4);
    await expect.poll(async () => (await stats(page)).siteIntents).toBe(1);
    await expect(state).toHaveAttribute('data-value', '1', { timeout: 15_000 });
    await expect(state).toHaveText('Walking to the site');
    await expect(state).toHaveAttribute('data-value', '2', { timeout: 15_000 });
    await expect(state).toHaveText('Digging in');
    await expect(page.locator('#btn-view-toggle')).toBeVisible(); // the nest exists now
    await expect(state).toHaveAttribute('data-value', '3', { timeout: 15_000 });
    await expect(page.locator('.founding-banner [data-guide="claustralReserves"]')).toHaveCount(1);
    await expect(state).toHaveAttribute('data-value', '4', { timeout: 15_000 });
    await expect(page.locator('.founding-banner [data-guide="nanitics"]')).toHaveCount(1);
    await expect(page.locator('#founding-nanitics')).toContainText('first worker');
    await expect(state).toHaveAttribute('data-value', '5', { timeout: 15_000 });
    await expect(page.locator('#founding-hint')).toContainText('The workers have opened the nest');
    await page.locator('#founding-dismiss').click();
    await expect(page.locator('#founding-banner')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the banner of a colony that starts with a nest follows the stub (digging, sealed) and the Slovak texts', async ({
    page,
  }) => {
    await page.goto(V4);
    await needCanvas(page);
    const state = page.locator('#founding-state');
    await expect(state).toBeVisible({ timeout: 15_000 });
    await expect(state).toHaveAttribute('data-value', /^[23]$/);
    await page.locator('#btn-tools-toggle').isVisible();
    if (await page.locator('#tool-panel-body').isHidden())
      await page.locator('#btn-tools-toggle').click();
    await setLang(page, 'sk');
    await expect(page.locator('#founding-banner')).toHaveAttribute(
      'aria-label',
      'Zakladanie kolónie',
    );
    await expect(state).toHaveText(/Zakopáva sa|Uzavretá/);
  });

  test('the run-end screen shows the cause, can be kept open to watch, and starts a new world', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(ENDED);
    await needCanvas(page);
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '0', {
      timeout: 15_000,
    });
    const b = (await page.locator('#view canvas').boundingBox()) as Rect;
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
    const dialog = page.locator('#run-end');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toHaveAttribute('data-cause', '3');
    await expect(dialog).toHaveAttribute('data-founding', 'true');
    await expect(page.locator('#runend-cause')).toHaveText('Last death: Predators');
    await expect(page.locator('#runend-new')).toBeFocused();
    await expect(page.locator('#founding-banner')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    // the sim keeps ticking; the screen stays closed
    const t = await tickOf(page);
    await expect.poll(() => tickOf(page)).toBeGreaterThan(t);
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('"Start a new world" reloads the same scenario with the next seed', async ({ page }) => {
    await page.goto(`${ENDED}&seed=7`);
    await needCanvas(page);
    const b = (await page.locator('#view canvas').boundingBox()) as Rect;
    await expect(page.locator('#founding-state')).toBeVisible({ timeout: 15_000 });
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
    await expect(page.locator('#run-end')).toBeVisible({ timeout: 15_000 });
    await page.locator('#runend-new').click();
    await expect(page).toHaveURL(/seed=8/);
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '0', {
      timeout: 15_000,
    });
  });

  test('the Slovak run-end screen', async ({ page }) => {
    await page.goto(ENDED);
    await needCanvas(page);
    await expect(page.locator('#founding-state')).toBeVisible({ timeout: 15_000 });
    if (await page.locator('#tool-panel-body').isHidden())
      await page.locator('#btn-tools-toggle').click();
    await setLang(page, 'sk');
    await expect(page.locator('#founding-state')).toHaveText('Pristála');
    const b = (await page.locator('#view canvas').boundingBox()) as Rect;
    await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.5);
    await expect(page.locator('#run-end')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#runend-title')).toHaveText('Kolónia zanikla');
    await expect(page.locator('#runend-cause')).toHaveText('Posledné úmrtie: Predátori');
    await expect(page.locator('#runend-new')).toHaveText('Začať nový svet');
  });
});

test.describe('Slovak nest UI', () => {
  test('blueprint, climate, cell card and previews switch language live', async ({ page }) => {
    await readyNest(page);
    await pauseSim(page);
    await chooseBlueprint(page);
    await setLang(page, 'sk');
    await expect(page.locator('#tool-blueprint')).toContainText('Plán');
    await expect(page.locator('#blueprint-mode-dig')).toHaveText('Kopať');
    await expect(page.locator('#blueprint-mode-room')).toHaveText('Označiť komoru');
    await drag(page, { x: 20, y: 60 }, { x: 29, y: 67 });
    await expect(page.locator('#blueprint-summary')).toHaveText('Vykopať 80 buniek');
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => l === 'Vykopať 80 buniek'))
      .toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('#room-colour-humidity').click();
    await expect(page.locator('#room-colour-humidity')).toHaveText('Vlhkosť');
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => /^\d+ %$/.test(l)))
      .toBe(true);
    await page.locator('#room-colour-temperature').click();
    await expect
      .poll(async () => (await nest(page)).nestLabels.some((l) => /^\d+,\d °C$/.test(l)))
      .toBe(true);
    await page.locator('#tool-inspect').click();
    await clickCell(page, 75, 26);
    await expect(page.locator('#inspect-tag')).toContainText('Komora plodu');
    await expect(page.locator('#inspect-material')).toContainText('Vykopaný priestor');
    await setLang(page, 'en');
    await expect(page.locator('#inspect-material')).toContainText('Dug air');
  });
});

test.describe('layout', () => {
  for (const vp of [
    { w: 1024, h: 600 },
    { w: 1366, h: 768 },
    // (phones: the blueprint strip and bar are in the dock, see mobile.spec.ts)
  ]) {
    test(`nest view with the blueprint panel and a draft at ${vp.w}x${vp.h}: no overlaps, all in view`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await readyNest(page);
      await pauseSim(page);
      await chooseBlueprint(page);
      await drag(page, { x: 20, y: 60 }, { x: 29, y: 67 });
      await expect(page.locator('#blueprint-summary')).toBeVisible();
      const panel = await box(page, '.tool-panel');
      const dock = await box(page, '.dock');
      const colony = await box(page, '.colony-drawer');
      const inspect = await box(page, '.inspect-card');
      expect(panel).not.toBeNull();
      expect(dock).not.toBeNull();
      const inView = (r: Rect): boolean =>
        r.x >= -1 && r.y >= -1 && r.x + r.width <= vp.w + 1 && r.y + r.height <= vp.h + 1;
      for (const r of [panel, dock, colony, inspect]) if (r !== null) expect(inView(r)).toBe(true);
      expect(overlap(panel as Rect, dock as Rect)).toBe(false);
      if (vp.w >= 600) {
        for (const r of [colony, inspect])
          if (r !== null) expect(overlap(panel as Rect, r)).toBe(false);
      }
      // the draft's bar is a row of the dock: above the view bar, clear of the time bar, in view
      const bar = (await box(page, '#blueprint-bar')) as Rect;
      const viewBar = (await box(page, '.view-bar')) as Rect;
      const timeBar = (await box(page, '.time-bar')) as Rect;
      expect(inView(bar)).toBe(true);
      expect(overlap(bar, viewBar)).toBe(false);
      expect(overlap(bar, timeBar)).toBe(false);
      const confirm = (await box(page, '#blueprint-confirm')) as Rect;
      expect(inView(confirm)).toBe(true);
      expect(confirm.height).toBeGreaterThanOrEqual(32);
      // the view is fitted to the free part: the soil frame is not under the panel (the dock grew
      // with the bar, so the camera refits first)
      await settle(page);
      const c0 = await cellPx(page, 0, 0);
      const c1 = await cellPx(page, 127, 95);
      expect(c0.x).toBeGreaterThanOrEqual(0);
      expect(c1.x).toBeLessThanOrEqual(vp.w);
      expect(c1.y).toBeLessThanOrEqual((dock as Rect).y + 1);
    });

    test(`founding banner at ${vp.w}x${vp.h} sits above the view bar and clear of the panels`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto(FOUNDING);
      await needCanvas(page);
      await expect(page.locator('#founding-banner')).toBeVisible({ timeout: 15_000 });
      const banner = (await box(page, '#founding-banner')) as Rect;
      const bar = (await box(page, '.view-bar')) as Rect;
      const times = (await box(page, '.time-bar')) as Rect;
      const panel = await box(page, '.tool-panel');
      expect(banner.x).toBeGreaterThanOrEqual(0);
      expect(banner.x + banner.width).toBeLessThanOrEqual(vp.w + 1);
      expect(overlap(banner, bar)).toBe(false);
      expect(overlap(banner, times)).toBe(false);
      if (panel !== null) expect(overlap(banner, panel)).toBe(false);
      expect(banner.y + banner.height).toBeLessThanOrEqual(vp.h);
    });
  }
});
