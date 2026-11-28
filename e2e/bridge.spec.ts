import { expect, test } from '@playwright/test';
import { MODES, STUB_MODES, countPixels, tickOf, watchErrors } from './helpers.ts';

for (const { mode, url } of MODES) {
  test.describe(`bridge: ${mode}`, () => {
    test('loads without console errors and reports the bridge mode', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-bridge')).toHaveAttribute('data-value', mode);
      // the default world is the trail-toy scenario with its 300 real ants
      await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '300');
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
      await expect(page.locator('#hud-error')).toHaveCount(0);
    });

    test('tick counter advances', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
      const a = await tickOf(page);
      await page.waitForTimeout(1500);
      expect(await tickOf(page)).toBeGreaterThan(a + 8);
    });

    test('pause stops the tick counter and resume restarts it', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      await page.locator('#btn-pause').click();
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(500); // let in-flight publishes land
      const paused = await tickOf(page);
      await page.waitForTimeout(1500);
      expect(await tickOf(page)).toBe(paused);
      await page.locator('#btn-speed-1').click();
      await expect.poll(() => tickOf(page), { timeout: 5000 }).toBeGreaterThan(paused + 3);
    });

    test('3x advances about three times faster than 1x', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
      const measure = async (): Promise<number> => {
        await page.waitForTimeout(500);
        const t0 = await tickOf(page);
        const w0 = Date.now();
        await page.waitForTimeout(3000);
        const t1 = await tickOf(page);
        return (t1 - t0) / ((Date.now() - w0) / 1000);
      };
      const rate1 = await measure();
      await page.locator('#btn-speed-3').click();
      await expect(page.locator('#btn-speed-3')).toHaveAttribute('aria-pressed', 'true');
      const rate3 = await measure();
      expect(rate1).toBeGreaterThan(7);
      expect(rate1).toBeLessThan(13);
      expect(rate3 / rate1).toBeGreaterThan(2.4);
      expect(rate3 / rate1).toBeLessThan(3.6);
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
      await page.waitForTimeout(1500);
      expect(await sumPositions()).not.toBe(first);
      // and the canvas changes with them
      const a = await canvas.screenshot();
      await page.waitForTimeout(1200);
      expect((await canvas.screenshot()).equals(a)).toBe(false);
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
    const first = await canvas.screenshot();
    expect(await countPixels(page, first, 'bright')).toBeGreaterThan(500);
    await page.waitForTimeout(1200);
    expect((await canvas.screenshot()).equals(first)).toBe(false);
    expect(errors).toEqual([]);
  });
}
