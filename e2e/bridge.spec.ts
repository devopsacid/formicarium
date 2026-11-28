import { expect, test, type Page } from '@playwright/test';

const MODES = [
  { mode: 'shared', url: '/' },
  { mode: 'copy', url: '/?bridge=copy' },
] as const;

async function hud(page: Page, id: string): Promise<string> {
  return (await page.locator(`#hud-${id}`).getAttribute('data-value')) ?? '';
}
const tickOf = async (page: Page): Promise<number> => Number(await hud(page, 'tick'));

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Count bright pixels in a PNG by decoding it inside the page. */
async function brightPixels(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    if (!ctx) return -1;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if ((d[i] ?? 0) > 150 && (d[i + 1] ?? 0) > 150) n++;
    return n;
  }, png.toString('base64'));
}

for (const { mode, url } of MODES) {
  test.describe(`bridge: ${mode}`, () => {
    test('loads without console errors and reports the bridge mode', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(url);
      await expect(page.locator('#hud-bridge')).toHaveAttribute('data-value', mode);
      await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '5000');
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

    test('dots are drawn and move', async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
      const canvas = page.locator('#view canvas');
      await expect(canvas).toBeVisible();
      const first = await canvas.screenshot();
      expect(await brightPixels(page, first)).toBeGreaterThan(500);
      await page.waitForTimeout(1200);
      const second = await canvas.screenshot();
      expect(second.equals(first)).toBe(false);
    });
  });
}
