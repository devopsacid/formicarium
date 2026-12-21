import { mkdirSync } from 'node:fs';
import { loadavg } from 'node:os';
import { expect, test, type Page } from '@playwright/test';
import { tickOf, watchErrors, worldToScreen } from './helpers.ts';
import { needCanvas, siteStats, workerTick } from './nest-helpers.ts';

// "Skip to next event" (protocol 8) on the real sim: m2-founding, the queen picks a site and the
// player skips from event to event instead of waiting at 10x. The founding alone is 27,700 ticks.

const FOUNDING = '/?scenario=m2-founding&seed=5';
const note = (page: Page): ReturnType<Page['locator']> => page.locator('#skip-note');
const skip = (page: Page): ReturnType<Page['locator']> => page.locator('#btn-skip');
const phase = (page: Page): Promise<string | null> =>
  page.locator('#founding-state').getAttribute('data-value');

/**
 * The queen has landed. The pick timeout (120 s at 1x) would send her walking by herself, and a
 * loaded host easily takes that long: `pause` freezes the sim so LANDED stays.
 */
async function landed(page: Page, pause = false): Promise<void> {
  await page.goto(FOUNDING);
  await needCanvas(page);
  await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '0', {
    timeout: 20_000,
  });
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(5);
  if (pause) {
    await page.locator('#btn-pause').click();
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
  }
}

/** Click the ground 12 cm right of the queen (world cm 140, 300). */
async function pickSite(page: Page): Promise<void> {
  const p = await worldToScreen(page, 140, 300);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await siteStats(page)).siteIntents).toBe(1);
}

/** Press the skip button and wait for the worker to stop at an event; returns the note text. */
async function skipOnce(page: Page): Promise<string> {
  await skip(page).click();
  await expect(note(page)).toHaveAttribute('data-state', 'stopped', { timeout: 60_000 });
  await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
  return (await note(page).textContent()) ?? '';
}

/**
 * Skip from event to event until the colony has ten workers (about 31,000 ticks in). The next
 * event is the new season, 19,600 ticks further: seconds of skipping, long enough to cancel.
 */
async function skipToTenWorkers(page: Page): Promise<void> {
  let said = '';
  for (let i = 0; i < 14 && !/reached 10 workers/.test(said); i++) said = await skipOnce(page);
  expect(said).toContain('reached 10 workers');
}

/** The note is on screen, clear of the skip button, and the button is as tall as Pause (the touch target) on phones. */
async function expectNoteAndTarget(page: Page, tag: string): Promise<void> {
  const view = page.viewportSize() as { width: number; height: number };
  type Box = { x: number; y: number; width: number; height: number };
  const n = (await note(page).boundingBox()) as Box;
  const b = (await skip(page).boundingBox()) as Box;
  expect(n.x).toBeGreaterThanOrEqual(0);
  expect(n.x + n.width).toBeLessThanOrEqual(view.width);
  expect(n.y).toBeGreaterThanOrEqual(0);
  expect(n.y + n.height).toBeLessThanOrEqual(view.height);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(view.width);
  expect(b.y + b.height).toBeLessThanOrEqual(view.height);
  if (tag === 'desktop') {
    expect(n.y).toBeGreaterThanOrEqual(b.y + b.height - 1); // a row below the buttons
  } else {
    // the same touch size as the other time buttons (the --target token), and as wide as it is tall
    const p = (await page.locator('#btn-pause').boundingBox()) as Box;
    expect(b.height).toBeGreaterThanOrEqual(p.height - 1);
    expect(b.width).toBeGreaterThanOrEqual(p.height - 1);
    // portrait: the note floats above the dock; landscape: it sits left of the button in the chip
    if (tag === 'phone') expect(n.y + n.height).toBeLessThanOrEqual(b.y + 1);
    else expect(n.x + n.width).toBeLessThanOrEqual(b.x + 1);
  }
}

test.describe('skip to the next event', () => {
  test.setTimeout(240_000);

  test('is blocked while the queen waits for a site, and says why', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page, true);
    await expect(skip(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(skip(page)).toHaveAttribute('title', /nest site/);
    const tick = await workerTick(page);
    await skip(page).click({ force: true }); // aria-disabled: Playwright would wait for "enabled"

    await expect(note(page)).toContainText('nest site');
    await page.keyboard.press('k');
    await expect(note(page)).toContainText('nest site');
    expect(await workerTick(page)).toBe(tick); // nothing ran
    expect(errors).toEqual([]);
  });

  test('skips from event to event, and the speed comes back', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await expect(skip(page)).toHaveAttribute('aria-disabled', 'false');
    // dug in: a key press starts the skip
    await page.keyboard.press('k');
    await expect(note(page)).toHaveAttribute('data-state', 'stopped', { timeout: 60_000 });
    await expect(note(page)).toContainText('dug in');
    await expect(page.locator('#founding-state')).toHaveAttribute('data-value', '2');
    // back at the speed before: running at 1x, not paused
    await expect(page.locator('#btn-speed-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
    // sealed in, then the brood and the first workers, one press each (timed: dug in to first workers)
    const wall0 = Date.now();
    const tick0 = await workerTick(page);
    let said = await skipOnce(page);
    expect(said).toContain('sealed');
    const seen: string[] = [];
    for (let i = 0; i < 8 && !/first workers/.test(said); i++) {
      said = await skipOnce(page);
      seen.push(said);
    }
    expect(seen.join(' | ')).toMatch(/first egg/);
    expect(said).toContain('first workers');
    expect(await phase(page)).toBe('4');
    const secs = (Date.now() - wall0) / 1000;
    const ticks = (await workerTick(page)) - tick0;
    console.log(
      `skip speed: dug in -> first workers ${ticks} ticks in ${secs.toFixed(1)} s wall ` +
        `(${Math.round(ticks / secs)} ticks/s, load ${loadavg()[0]?.toFixed(1)})`,
    );
    expect(errors).toEqual([]);
  });

  test('Pause, a speed button and the key itself cancel a skip', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await page.locator('#btn-speed-3').click();
    // ten workers; the next event is a new season, far enough to cancel
    await skipToTenWorkers(page);
    await skip(page).click();
    await expect(skip(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(note(page)).toContainText('Skipping');
    await page.locator('#btn-pause').click();
    await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
    // the same key cancels, and 10x resumes at 10x
    await page.locator('#btn-speed-10').click();
    await skip(page).click();
    await expect(skip(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('k');
    await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#btn-speed-10')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

  test('a skip from Pause stays paused', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await page.locator('#btn-pause').click();
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
    const said = await skipOnce(page);
    expect(said).toContain('dug in');
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
    const t = await workerTick(page);
    await page.waitForTimeout(600);
    expect(await workerTick(page)).toBe(t);
    expect(errors).toEqual([]);
  });

  test('is listed in the help dialog', async ({ page }) => {
    await landed(page);
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-keys')).toContainText('Skip to the next event');
  });

  // SKIP_SHOTS=<dir> writes the screenshots of the control (desktop light and dark, phone)
  const SHOTS = process.env['SKIP_SHOTS'];
  for (const scheme of ['light', 'dark'] as const) {
    for (const size of [
      { tag: 'desktop', width: 1280, height: 800 },
      { tag: 'phone', width: 390, height: 844 },
      { tag: 'landscape', width: 568, height: 320 },
    ] as const) {
      test(`screenshots: ${size.tag} ${scheme}`, async ({ page }) => {
        test.skip(SHOTS === undefined, 'set SKIP_SHOTS=<dir>');
        mkdirSync(SHOTS as string, { recursive: true });
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: size.width, height: size.height });
        await landed(page, true);
        await skip(page).click({ force: true }); // blocked: the note says why
        await expect(note(page)).toContainText('nest site');
        await expectNoteAndTarget(page, size.tag);
        await page.screenshot({ path: `${SHOTS}/${size.tag}-${scheme}-blocked.png` });
        // the landscape phone's HUD covers the queen: no click to pick the site, the blocked chip is checked
        if (size.tag === 'landscape') return;
        await pickSite(page);
        await skipOnce(page);
        await page.screenshot({ path: `${SHOTS}/${size.tag}-${scheme}-stopped.png` });
        await skipToTenWorkers(page);
        await skip(page).click(); // a long skip, caught while it runs
        await expect(skip(page)).toHaveAttribute('aria-pressed', 'true');
        await page.screenshot({ path: `${SHOTS}/${size.tag}-${scheme}-running.png` });
        await page.keyboard.press('k'); // the same key stops it
        await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
      });
    }
  }
});
