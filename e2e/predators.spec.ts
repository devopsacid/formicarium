import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SHOT, openSaves, stepTicks, watchErrors, workerTick, worldToScreen } from './helpers.ts';

// Predators (ADR-015, lane PRED-C): the World switch, the Predator tool, the animal inspect card,
// the colony panel lines and the refusal notices, against the predator stub backend
// (`stub:predators`: dev and e2e builds only) and against the real sim, which does not have
// predators yet (the switch is shown, the tool says so). SHOTS=<dir> also writes screenshots.

// The paused variant starts at tick 0 and stays there until the test steps it, so a phase of the
// script (a bird event every 300 ticks, a hunter phase every 200) is asserted at the tick the test
// names whatever the host load; the free-running stub makes the tick depend on the page load time.
const STUB = '/?scenario=stub:predators-paused';
const SHOTS = process.env['SHOTS'];
/** First tick of the day: the bird may be let loose from here (tick 1,764 of 7,200). */
const DAY = 1800;

interface Fm {
  client: { reader: { acquire(): { latest: { animals: Int32Array } } | null; release(): void } };
  stats: { predatorIntents: number };
  store: { get(): { tool: string; predators: string; tick: number } };
}

const hasCanvas = async (page: Page): Promise<boolean> => {
  await expect
    .poll(
      async () =>
        (await page.locator('#view canvas').count()) + (await page.locator('#problem').count()),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);
  return (await page.locator('#view canvas').count()) > 0;
};

async function openStub(page: Page, tool = '#tool-predator'): Promise<void> {
  await page.goto(STUB);
  test.skip(!(await hasCanvas(page)), 'no WebGL here: nothing is drawn');
  await expect(page.locator(tool)).toBeVisible({ timeout: 30_000 });
}

const predatorIntents = (page: Page): Promise<number> =>
  page.evaluate(
    () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.stats.predatorIntents,
  );

/** Screen position of animal row `slot` of the newest frame. */
const animalAt = (page: Page, slot: number): Promise<{ x: number; y: number } | null> =>
  page
    .evaluate((i) => {
      const fm = (globalThis as unknown as { __formicarium: Fm }).__formicarium;
      const f = fm.client.reader.acquire();
      if (f === null) return null;
      try {
        return { x: f.latest.animals[i * 6] as number, y: f.latest.animals[i * 6 + 1] as number };
      } finally {
        fm.client.reader.release();
      }
    }, slot)
    .then((pu) => (pu === null ? null : worldToScreen(page, pu.x / 256, pu.y / 256)));

const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS === undefined) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ ...SHOT, path: `${SHOTS}/${name}.png` });
};

test.describe('World dialog switch (real sim worlds)', () => {
  test('is on in the environments, round-trips through the URL and is hidden in the toy world', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/?scenario=env-garden&seed=3');
    await expect(page.locator('#btn-menu')).toBeVisible();
    await page.locator('#btn-menu').click();
    await page.locator('#menu-world').click();
    const sw = page.locator('#world-predators');
    await expect(sw).toBeChecked();
    await expect(page.locator('#world-predators-hint')).toHaveText(
      'Spiders, ground beetles and birds hunt your foragers outside the nest.',
    );
    await shot(page, 'world-switch-on');
    // the toy world has no switch
    await page.locator('#world-scenario-trail-toy').check({ force: true });
    await expect(sw).toHaveCount(0);
    await page.locator('#world-scenario-env-forest').check({ force: true });
    await expect(sw).toBeChecked();
    await sw.uncheck();
    await shot(page, 'world-switch-off');
    await page.locator('#btn-new-world').click();
    await page.waitForURL(/scenario=env-forest/, { timeout: 20_000 });
    expect(new URL(page.url()).searchParams.get('predators')).toBe('0');
    expect(errors).toEqual([]);
  });

  const predatorChunks = (page: Page): Promise<string[]> =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /\/predators-ui-[\w-]+\.js/.test(n)),
    );

  test('the predator UI chunk is fetched once the tool is offered, not before', async ({
    page,
  }) => {
    await page.goto('/?scenario=trail-toy');
    await expect(page.locator('#btn-menu')).toBeVisible();
    await expect(page.locator('#tool-predator')).toHaveCount(0);
    expect(await predatorChunks(page)).toEqual([]);
    await page.goto('/?scenario=env-garden&seed=3');
    await expect(page.locator('#tool-predator')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => predatorChunks(page).then((c) => c.length)).toBe(1);
  });

  test('a world without the switch drops ?predators=', async ({ page }) => {
    await page.goto('/?scenario=trail-toy&predators=1');
    await expect(page.locator('#btn-menu')).toBeVisible();
    await expect(page.locator('#tool-predator')).toHaveCount(0);
    await expect(page.locator('#tool-inspect')).toBeVisible();
  });

  test('the tool is disabled with its reason while the run has no predators', async ({ page }) => {
    // the real sim answers `ready.predators` false when the run was started without the flag
    await page.goto('/?scenario=env-garden&predators=0');
    const tool = page.locator('#tool-predator');
    await expect(tool).toBeVisible({ timeout: 30_000 });
    await expect(tool).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#predator-reason')).toBeHidden();
    // aria-disabled: Playwright would wait for it to become enabled
    await tool.click({ force: true });
    await expect(page.locator('#predator-reason')).toBeVisible();
    await expect(page.locator('#predator-reason')).toHaveText(
      'Predators are off in this world. Turn them on in Choose a world.',
    );
    await expect(tool).toHaveAttribute('aria-pressed', 'false');
    await shot(page, 'tool-disabled');
  });
});

test.describe('Predator tool (stub backend)', () => {
  test('picks a kind, lets it loose with a click and refuses the fourth', async ({ page }) => {
    const errors = watchErrors(page);
    await openStub(page);
    await stepTicks(page, DAY);
    await page.locator('#tool-predator').click();
    await expect(page.locator('#tool-predator')).toHaveAttribute('aria-pressed', 'true');
    const picker = page.locator('#predator-picker');
    await expect(picker).toBeVisible();
    await expect(picker.locator('button')).toHaveText([
      'Wolf spider',
      'Jumping spider',
      'Ground beetle',
      'Bird',
    ]);
    await expect(page.locator('#predator-mode')).toHaveText('Letting loose: Wolf spider');
    await page.locator('#predator-kind-ground_beetle').click();
    await expect(page.locator('#predator-mode')).toHaveText('Letting loose: Ground beetle');
    await expect(page.locator('#predator-hint')).toContainText('click the ground');
    await shot(page, 'picker');
    for (let i = 0; i < 3; i++) {
      const p = await worldToScreen(page, 60 + i * 25, 120);
      await page.mouse.click(p.x, p.y);
      await expect.poll(() => predatorIntents(page)).toBe(i + 1);
    }
    await stepTicks(page, 5);
    // the colony panel counts them and the fourth drop is refused with the reason
    const p = await worldToScreen(page, 150, 150);
    await page.mouse.click(p.x, p.y);
    await expect.poll(() => predatorIntents(page)).toBe(4);
    await stepTicks(page, 5);
    await expect(page.locator('#saves-toast-text')).toHaveText(
      'Too many predators at once. Wait until one hides.',
    );
    await shot(page, 'refusal');
    // Escape leaves the tool
    await page.locator('#view canvas').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('#tool-pan')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

  test('the bird says why it is unavailable at night and nothing is sent', async ({ page }) => {
    await openStub(page); // tick 0 is the middle of the night
    await page.locator('#tool-predator').click();
    const bird = page.locator('#predator-kind-bird');
    await expect(bird).toHaveAttribute('aria-disabled', 'true');
    await expect(bird).toHaveAttribute('title', 'Birds hunt only by day.');
    await bird.click({ force: true });
    await expect(page.locator('#predator-mode')).toHaveText('Letting loose: Wolf spider');
    // by day it can be picked
    await stepTicks(page, DAY);
    await expect(bird).not.toHaveAttribute('aria-disabled', 'true');
    await bird.click();
    await expect(page.locator('#predator-mode')).toHaveText('Letting loose: Bird');
  });

  test('Enter on the view lets the predator loose at its centre (keyboard route)', async ({
    page,
  }) => {
    await openStub(page);
    await stepTicks(page, DAY);
    await page.locator('#tool-predator').click();
    await page.locator('#view canvas').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => predatorIntents(page)).toBe(1);
  });

  test('is unavailable in the nest view, and says so', async ({ page }) => {
    await openStub(page);
    await page.locator('#tool-predator').click();
    await page.evaluate(() =>
      (
        globalThis as unknown as { __formicarium: { store: { set(p: object): void } } }
      ).__formicarium.store.set({ viewLayer: 2 }),
    );
    await expect(page.locator('#tool-predator')).toHaveAttribute('aria-disabled', 'true');
    // the store drops the tool back to Pan
    await expect(page.locator('#tool-pan')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('Predators on the screen (stub backend)', () => {
  test('the renderer draws the stub hunters, and none with the switch off', async ({ page }) => {
    const hunters = (): Promise<number> =>
      page.evaluate(
        () =>
          (
            globalThis as unknown as {
              __formicarium: { renderer: { info: { predators: { hunters: number } } } };
            }
          ).__formicarium.renderer.info.predators.hunters,
      );
    await openStub(page);
    await stepTicks(page, 20);
    await expect.poll(hunters, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.goto(STUB + '&predators=0');
    await hasCanvas(page);
    await expect(page.locator('#tool-predator')).toBeVisible({ timeout: 30_000 });
    await stepTicks(page, 20);
    expect(await hunters()).toBe(0);
  });

  test('inspect card of a spider, with its field-guide note', async ({ page }) => {
    await openStub(page);
    await stepTicks(page, 20);
    await page.locator('#tool-inspect').click();
    const at = await animalAt(page, 0);
    expect(at).not.toBeNull();
    const p = at as { x: number; y: number };
    await page.mouse.click(p.x, p.y);
    const card = page.locator('#inspect-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-kind', 'animal');
    await expect(page.locator('#inspect-card-title')).toHaveText('Wolf spider');
    await expect(page.locator('#inspect-doing .inspect-value')).toHaveText('Searching');
    await expect(page.locator('#inspect-origin .inspect-value')).toHaveText('Wild');
    await expect(card.locator('.guide-note')).toContainText('A hunter without a web');
    await shot(page, 'inspect-card');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });

  test('the colony panel lists the predators and the legend names the patches', async ({
    page,
  }) => {
    await openStub(page);
    await stepTicks(page, 20);
    await page.locator('#btn-colony-toggle').click();
    await expect(page.locator('#colony-predators')).toBeVisible();
    await expect(page.locator('#predator-hunters')).toHaveText('3');
    await expect(page.locator('#predator-bird')).toHaveText('Circling overhead');
    await expect(page.locator('#predator-caught-total')).toHaveText('0');
    await expect(page.locator('#overlay-4')).toHaveAttribute(
      'title',
      /Also marks where predators struck/,
    );
    await shot(page, 'colony-panel');
  });

  test('the bird landing is announced once', async ({ page }) => {
    await openStub(page);
    await stepTicks(page, 40);
    await stepTicks(page, 30); // tick 70: STRIKING since 50
    await expect(page.locator('#saves-toast-text')).toHaveText(
      'A bird is feeding on your foragers!',
    );
  });

  test('with ?predators=0 the run has none: no animals, the tool is off', async ({ page }) => {
    await page.goto(STUB + '&predators=0');
    test.skip(!(await hasCanvas(page)), 'no WebGL here: nothing is drawn');
    await expect(page.locator('#tool-predator')).toHaveAttribute('aria-disabled', 'true', {
      timeout: 30_000,
    });
    await expect(page.locator('#colony-predators')).toHaveCount(0);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the dock has the Predator tool with a 44 px target and a picker strip', async ({
    page,
  }) => {
    await openStub(page, '#dock-tool-predator');
    const tool = page.locator('#dock-tool-predator');
    await expect(tool).toBeVisible({ timeout: 30_000 });
    const box = await tool.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    await tool.tap();
    const strip = page.locator('#tool-strip[data-tool="predator"]');
    await expect(strip).toBeVisible();
    for (const b of await strip.locator('button').all()) {
      const r = await b.boundingBox();
      expect(r?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.locator('#predator-hint')).toContainText('tap the ground');
    await shot(page, 'phone-picker');
  });
});

// The real sim with predators (lane PRED-W): the worker builds the run with the flag, publishes the
// animal rows, saves and loads the flag, and replays the golden log of the flag. Dev and e2e
// builds only: the production build does not offer predators yet (PREDATORS_REAL_ENABLED).
type RealFm = {
  renderer: { info: { predators: { hunters: number } } };
  client: { predators: boolean };
};
const huntersOf = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __formicarium: RealFm }).__formicarium.renderer.info.predators
        .hunters,
  );
const clientPredators = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => (globalThis as unknown as { __formicarium: RealFm }).__formicarium.client.predators,
  );

test.describe('Predators on the real sim', () => {
  test.setTimeout(180_000);
  const REAL = '/?scenario=env-garden&seed=3';

  test('a run with the flag has predators: the tool works and a placed spider is drawn', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(REAL);
    test.skip(!(await hasCanvas(page)), 'no WebGL here: nothing is drawn');
    await expect(page.locator('#tool-predator')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#tool-predator')).not.toHaveAttribute('aria-disabled', 'true');
    expect(await clientPredators(page)).toBe(true);
    await stepTicks(page, 30);
    // the sim seeds its own hunters at the start (the world has some before the player drops one)
    await expect.poll(() => huntersOf(page), { timeout: 30_000 }).toBeGreaterThan(0);
    const before = await huntersOf(page);
    await page.locator('#tool-predator').click();
    await page.locator('#view canvas').focus();
    await page.keyboard.press('Enter'); // the centre of the view, a wolf spider
    await expect.poll(() => predatorIntents(page)).toBe(1);
    await stepTicks(page, 10);
    await expect.poll(() => huntersOf(page), { timeout: 30_000 }).toBe(before + 1);
    await shot(page, 'real-placed');
    expect(errors).toEqual([]);
  });

  test('save, reload and load: the run still has predators', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(REAL);
    test.skip(!(await hasCanvas(page)), 'no WebGL here: nothing is drawn');
    await expect(page.locator('#tool-predator')).toBeVisible({ timeout: 30_000 });
    await page.locator('#tool-predator').click();
    await page.locator('#view canvas').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => predatorIntents(page)).toBe(1);
    await stepTicks(page, 20);
    const tick = await workerTick(page);
    await openSaves(page);
    await page.locator('#saves-new-slot').click();
    await expect(page.locator('.saves-row[data-slot="slot-1"]')).toHaveAttribute(
      'data-filled',
      'true',
    );
    // the same world without the flag, then the save brings the flag back
    await page.goto(REAL + '&predators=0');
    await expect(page.locator('#tool-predator')).toHaveAttribute('aria-disabled', 'true', {
      timeout: 30_000,
    });
    await openSaves(page);
    await page.locator('.saves-row[data-slot="slot-1"] [data-action="load"]').click();
    await page.waitForURL(/load=slot-1/);
    // visible first: a negated attribute check passes at once while the new page has not drawn the
    // tool (the old page is gone, the new one is booting), and the next line reads the booted app
    await expect(page.locator('#tool-predator')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#tool-predator')).not.toHaveAttribute('aria-disabled', 'true', {
      timeout: 30_000,
    });
    expect(await clientPredators(page)).toBe(true);
    await expect.poll(() => workerTick(page)).toBeGreaterThanOrEqual(tick);
    await expect.poll(() => huntersOf(page), { timeout: 30_000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('with ?predators=0 nothing is drawn and the tool says why it is off', async ({ page }) => {
    await page.goto(REAL + '&predators=0');
    test.skip(!(await hasCanvas(page)), 'no WebGL here: nothing is drawn');
    await expect(page.locator('#tool-predator')).toHaveAttribute('aria-disabled', 'true', {
      timeout: 30_000,
    });
    expect(await clientPredators(page)).toBe(false);
    await stepTicks(page, DAY);
    expect(await huntersOf(page)).toBe(0);
    await page.locator('#tool-predator').click({ force: true });
    await expect(page.locator('#predator-reason')).toHaveText(
      'Predators are off in this world. Turn them on in Choose a world.',
    );
  });
});

// The predators golden (ADR-015 section 7): the committed env-predators log replays in the worker
// of every browser to the final hash of its sidecar, which is what Node computed.
const goldenDir = new URL('../packages/tools/fixtures/golden/', import.meta.url);
const goldenLog = readFileSync(new URL('env-predators.flg', goldenDir));
const goldenMeta = JSON.parse(
  readFileSync(new URL('env-predators.flg.json', goldenDir), 'utf8'),
) as { finalHash: string; ticks: number; seed: number; scenario: string };

test.describe('predators golden replay @golden', () => {
  test.setTimeout(240_000);
  test('replays the committed env-predators log to the Node final hash', async ({
    page,
    browserName,
  }, testInfo) => {
    const errors = watchErrors(page);
    await page.route(
      (u) => u.pathname === '/fixtures/env-predators.flg',
      (route) =>
        route.fulfill({ status: 200, contentType: 'application/octet-stream', body: goldenLog }),
    );
    await page.goto('/?replay=/fixtures/env-predators.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', /ok|failed/, {
      timeout: 200_000,
    });
    const report = await page.evaluate(
      () => (globalThis as unknown as { __formicariumReplay: unknown }).__formicariumReplay,
    );
    const line = `predators golden replay ${browserName}: ${JSON.stringify(report)}`;
    console.log(line);
    testInfo.annotations.push({ type: 'golden-replay', description: line });
    expect(report).toMatchObject({
      ok: true,
      endTick: goldenMeta.ticks,
      finalHash: goldenMeta.finalHash,
      scenario: goldenMeta.scenario,
      seed: goldenMeta.seed,
    });
    await expect(page.locator('#replay-hash')).toHaveAttribute('data-value', goldenMeta.finalHash);
    expect(errors).toEqual([]);
  });
});
