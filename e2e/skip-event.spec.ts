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

/** Press the skip button and wait for the worker to stop at an event; returns the note text. */
async function skipOnce(page: Page): Promise<string> {
  await skip(page).click();
  await expect(note(page)).toHaveAttribute('data-state', 'stopped', { timeout: 60_000 });
  await expect(skip(page)).toHaveAttribute('aria-pressed', 'false');
  return (await note(page).textContent()) ?? '';
}

test.describe('skip to the next event', () => {
  test.setTimeout(240_000);

  test('is blocked while the queen waits for a site, and says why', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page);
    await expect(skip(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(skip(page)).toHaveAttribute('title', /nest site/);
    const tick = await workerTick(page);
    await skip(page).click();
    await expect(note(page)).toContainText('nest site');
    await page.keyboard.press('k');
    await expect(note(page)).toContainText('nest site');
    expect(await workerTick(page)).toBeLessThan(tick + 200); // nothing ran away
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
    // sealed in, then the brood and the first workers, one press each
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
    expect(errors).toEqual([]);
  });

  test('Pause, a speed button and the key itself cancel a skip', async ({ page }) => {
    const errors = watchErrors(page);
    await landed(page);
    await pickSite(page);
    await page.locator('#btn-speed-3').click();
    // dug in is the first stop; seal is far enough away to cancel while it runs
    await skipOnce(page);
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
});
