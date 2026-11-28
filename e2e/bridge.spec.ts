import { expect, test } from '@playwright/test';
import {
  MODES,
  STUB_MODES,
  countPixels,
  expectTickStill,
  settledTick,
  SHOT,
  scenarioFacts,
  tickOf,
  watchErrors,
} from './helpers.ts';

for (const { mode, url } of MODES) {
  test.describe(`bridge: ${mode}`, () => {
    test('loads without console errors and reports the bridge mode', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-bridge')).toHaveAttribute('data-value', mode);
      // the default world is the trail-toy scenario with its 300 real ants
      await expect(page.locator('#hud-entities')).toHaveAttribute(
        'data-value',
        String(scenarioFacts('trail-toy').antCount),
      );
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      expect(errors).toEqual([]);
      await expect(page.locator('#hud-error')).toHaveCount(0);
    });

    test('tick counter advances', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
      const a = await tickOf(page);
      // about 10 ticks per second at 1x; a slow runner takes longer, never less ticks
      await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(a + 8);
    });

    test('pause stops the tick counter and resume restarts it', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      await page.locator('#btn-pause').click();
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
      // in-flight publishes land first: wait until two HUD updates agree, then it must stay
      const paused = await settledTick(page);
      await expectTickStill(page, 1500);
      await page.locator('#btn-speed-1').click();
      await expect.poll(() => tickOf(page), { timeout: 5000 }).toBeGreaterThan(paused + 3);
    });

    test('3x advances about three times faster than 1x', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      // tick and clock are read in one page call, so the rate does not include test-runner latency
      const sample = (): Promise<{ tick: number; now: number }> =>
        page.evaluate(() => ({
          tick: (
            globalThis as unknown as { __formicarium: { store: { get(): { tick: number } } } }
          ).__formicarium.store.get().tick,
          now: performance.now(),
        }));
      const measure = async (): Promise<number> => {
        const s0 = await sample();
        let s1 = s0;
        await expect
          .poll(async () => (s1 = await sample()).now - s0.now, { timeout: 15_000 })
          .toBeGreaterThan(3000);
        return (s1.tick - s0.tick) / ((s1.now - s0.now) / 1000);
      };
      const rate1 = await measure();
      await page.locator('#btn-speed-3').click();
      await expect(page.locator('#btn-speed-3')).toHaveAttribute('aria-pressed', 'true');
      const rate3 = await measure();
      // Nominal 10 and 30 ticks per second. Wide bands: HUD ticks arrive in 250 ms steps and a
      // loaded runner may lag, but 1x must not look like 3x and 3x must not look like 1x or 10x.
      expect(rate1).toBeGreaterThan(6);
      expect(rate1).toBeLessThan(14);
      expect(rate3 / rate1).toBeGreaterThan(2);
      expect(rate3 / rate1).toBeLessThan(4);
    });

    test('ants are drawn and move', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
      await page.locator('#btn-speed-10').click();
      const canvas = page.locator('#view canvas');
      await expect(canvas).toBeVisible();
      const sumPositions = (): Promise<number> =>
        page.evaluate(() => {
          const g = globalThis as unknown as {
            __formicarium: {
              client: {
                reader: {
                  acquire(): { latest: { posX: Int32Array; header: Uint32Array } } | null;
                  release(): void;
                };
              };
            };
          };
          const r = g.__formicarium.client.reader;
          const f = r.acquire();
          if (!f) return -1;
          let sum = 0;
          const hwm = f.latest.header[1] as number;
          for (let i = 0; i < hwm; i++) sum += f.latest.posX[i] as number;
          r.release();
          return sum;
        });
      const first = await sumPositions();
      await expect.poll(sumPositions, { timeout: 15_000 }).not.toBe(first);
      // and the canvas changes with them
      const a = await canvas.screenshot(SHOT);
      await expect
        .poll(async () => (await canvas.screenshot(SHOT)).equals(a), { timeout: 15_000 })
        .toBe(false);
    });
  });
}

// The stub backend stays selectable (`?scenario=stub:N`) for tests that need many cheap dots.
for (const { mode, url } of STUB_MODES) {
  test(`stub backend: ${mode} bridge shows 5,000 dots that move`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(url);
    await expect(page.locator('#hud-bridge')).toHaveAttribute('data-value', mode);
    await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '5000');
    await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
    const canvas = page.locator('#view canvas');
    const first = await canvas.screenshot(SHOT);
    expect(await countPixels(page, first, 'bright')).toBeGreaterThan(500);
    await expect
      .poll(async () => (await canvas.screenshot(SHOT)).equals(first), { timeout: 15_000 })
      .toBe(false);
    expect(errors).toEqual([]);
  });
}
