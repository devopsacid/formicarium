import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  MODES,
  countChanged,
  expectTickStill,
  settledTick,
  hud,
  info,
  fillWorld,
  num,
  openSaves,
  scenarioFacts,
  setZoom,
  startWorld,
  stats,
  stepTicks,
  tickOf,
  viewShot,
  watchErrors,
} from './helpers.ts';

// The real sim in the browser, in both bridge modes: foraging, delivery, pheromone overlays,
// the brush, the log export and the new-world control.

const repoRoot = new URL('..', import.meta.url).pathname;
const tsx = join(repoRoot, 'node_modules/.bin/tsx');
const cli = join(repoRoot, 'packages/tools/src/cli.ts');

/** `url` with `params` added; a parameter already in `url` (the default `scenario=trail-toy`) is replaced. */
const withParams = (url: string, params: string): string => {
  const [path = '', query = ''] = url.split('?');
  const q = new URLSearchParams(query);
  for (const [k, v] of new URLSearchParams(params)) q.set(k, v);
  return `${path}?${q.toString()}`;
};

for (const { mode, url } of MODES) {
  test.describe(`real sim: ${mode}`, () => {
    test('default page is the trail-toy world with 300 live ants and food piles', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-entities')).toHaveAttribute(
        'data-value',
        String(scenarioFacts('trail-toy').antCount),
      );
      await expect
        .poll(async () => (await info(page)).piles)
        .toBe(scenarioFacts('trail-toy').foodPiles.length);
      expect((await info(page)).entrances).toBe(1);
      await expect.poll(() => num(page, 'remaining')).toBeGreaterThan(0);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      expect(errors).toEqual([]);
      await expect(page.locator('#hud-error')).toHaveCount(0);
    });

    test('ants forage: carrying and food delivered rise, piles shrink, fields grow', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await page.goto(withParams(url, 'scenario=two-sources&ants=400'));
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
      await page.waitForFunction(
        () =>
          (globalThis as unknown as { __formicarium?: { store: unknown } }).__formicarium !==
          undefined,
      );
      const remaining0 = await num(page, 'remaining');
      expect(await num(page, 'delivered')).toBe(0);
      // real time at 10x: the first loads arrive after about 1,000 ticks
      await page.locator('#btn-speed-10').click();
      await expect.poll(() => num(page, 'carrying'), { timeout: 45_000 }).toBeGreaterThan(0);
      await expect.poll(() => num(page, 'delivered'), { timeout: 60_000 }).toBeGreaterThan(0);
      const d1 = await num(page, 'delivered');
      await expect.poll(() => num(page, 'delivered'), { timeout: 30_000 }).toBeGreaterThan(d1);
      expect(await num(page, 'remaining')).toBeLessThan(remaining0);
      expect(await num(page, 'chunks')).toBeGreaterThan(0);
      expect(await num(page, 'phase-movement')).toBeGreaterThanOrEqual(0);
      await expect(page.locator('#hud-checkpoint')).not.toHaveAttribute('data-value', '');
      expect(errors).toEqual([]);
    });

    test('the world panel in the HUD tracks the live run: checkpoint hash and tick ms', async ({
      page,
    }) => {
      await page.goto(withParams(url, 'scenario=two-sources&ants=100'));
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
      await stepTicks(page, 300);
      await expect
        .poll(async () => hud(page, 'checkpoint'), { timeout: 10_000 })
        .toMatch(/^299:[0-9a-f]{16}$/);
      expect(Number(await hud(page, 'tick-ms'))).toBeGreaterThanOrEqual(0);
    });

    test('brush deposits real pheromone: chunks, overlay and pixels change', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(withParams(url, 'ants=10'));
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
      await expect
        .poll(async () => (await info(page)).piles)
        .toBe(scenarioFacts('trail-toy').foodPiles.length);
      await page.keyboard.press('b');
      await setZoom(page, 8);
      await expect.poll(() => num(page, 'chunks')).toBeGreaterThanOrEqual(0);
      const chunks0 = await num(page, 'chunks');
      await page.locator('#brush-strength').fill('255');
      await page.locator('#brush-size').fill('8');
      const shot0 = await viewShot(page);
      await page.mouse.move(500, 300);
      await page.mouse.down();
      await page.mouse.move(700, 340, { steps: 12 });
      await page.mouse.up();
      await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
      await expect.poll(() => num(page, 'chunks'), { timeout: 10_000 }).toBeGreaterThan(chunks0);
      await expect
        .poll(async () => (await info(page)).overlayChunks, { timeout: 10_000 })
        .toBeGreaterThan(0);
      await expect
        .poll(async () => countChanged(page, shot0, await viewShot(page)), { timeout: 20_000 })
        .toBeGreaterThan(1500);
      expect(errors).toEqual([]);
    });

    test('a reload starts the sim again (revalidated worker script keeps its COEP header)', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-entities')).toHaveAttribute(
        'data-value',
        String(scenarioFacts('trail-toy').antCount),
      );
      await page.reload();
      await expect(page.locator('#hud-entities')).toHaveAttribute(
        'data-value',
        String(scenarioFacts('trail-toy').antCount),
      );
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
      expect(errors).toEqual([]);
    });

    test('pause and the 1x, 3x, 10x buttons drive the real sim', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
      await page.locator('#btn-pause').click();
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
      const t = await settledTick(page);
      await expectTickStill(page, 1000);
      await page.locator('#btn-speed-10').click();
      await expect(page.locator('#btn-speed-10')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => tickOf(page), { timeout: 8000 }).toBeGreaterThan(t + 20);
    });

    test('Export log downloads an FLG1 log that fm replay verifies in Node', async ({
      page,
    }, testInfo) => {
      await page.goto(withParams(url, 'scenario=two-sources&ants=150&seed=5'));
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
      // a brush stroke and a speed change end up in the log
      await page.keyboard.press('b');
      await setZoom(page, 8);
      await page.mouse.move(500, 300);
      await page.mouse.down();
      await page.mouse.move(650, 330, { steps: 8 });
      await page.mouse.up();
      await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
      await page.locator('#btn-speed-3').click();
      await stepTicks(page, 250); // pauses; two checkpoints at ticks 99 and 199
      await openSaves(page);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#saves-export-log').click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^formicarium-two-sources-seed5-t\d+\.flg$/);
      const dir = mkdtempSync(join(tmpdir(), `fm-export-${testInfo.workerIndex}-`));
      try {
        const file = join(dir, 'export.flg');
        await download.saveAs(file);
        const bytes = readFileSync(file);
        expect(bytes.subarray(0, 4).toString('latin1')).toBe('FLG1');
        const r = spawnSync(tsx, [cli, 'replay', file], { encoding: 'utf8' });
        expect(r.stdout + r.stderr).toMatch(/replay ok: [2-9]\d* checkpoints/);
        expect(r.status).toBe(0);
        // a flipped byte in the final hash is caught
        const bad = Buffer.from(bytes);
        bad[bad.length - 2] = (bad[bad.length - 2] ?? 0) ^ 0xff;
        writeFileSync(join(dir, 'bad.flg'), bad);
        const rb = spawnSync(tsx, [cli, 'replay', join(dir, 'bad.flg')], { encoding: 'utf8' });
        expect(rb.status).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    test('New world restarts with the chosen scenario, seed and ant count', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-entities')).toHaveAttribute(
        'data-value',
        String(scenarioFacts('trail-toy').antCount),
      );
      await startWorld(page, { scenario: 'two-sources', seed: '42', ants: '1200' });
      await expect(page).toHaveURL(/scenario=two-sources/);
      await expect(page).toHaveURL(/seed=42/);
      await expect(page).toHaveURL(/ants=1200/);
      await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '1200');
      expect(await page.evaluate(() => new URLSearchParams(location.search).get('bridge'))).toBe(
        new URL(url, 'http://x').searchParams.get('bridge'),
      );
      await expect
        .poll(async () => (await info(page)).piles)
        .toBe(scenarioFacts('two-sources').foodPiles.length);
      // out of range values disable the button
      await fillWorld(page, { ants: '20001' });
      await expect(page.locator('#btn-new-world')).toBeDisabled();
      await expect(page.locator('#world-invalid')).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}

test('the bench scenario starts with 20,000 ants (URL parameters)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?scenario=bench-20k&seed=3');
  await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '20000', {
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});
