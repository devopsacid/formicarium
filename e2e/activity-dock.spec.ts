import { expect, test, type Page } from '@playwright/test';

// The founding activity card docks in the right column, directly under the Colony chip/drawer
// (owner request 2026-12-21). Measured geometry, desktop sizes, both themes.

const SIZES = [
  { w: 1280, h: 800 },
  { w: 1280, h: 720 },
  { w: 1440, h: 900 },
  { w: 1024, h: 768 },
] as const;

interface R {
  l: number;
  t: number;
  r: number;
  b: number;
}
const rect = async (page: Page, sel: string): Promise<R | null> =>
  page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return { l: b.left, t: b.top, r: b.right, b: b.bottom };
  }, sel);
const hit = (a: R, b: R): boolean =>
  a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

async function ready(page: Page, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.addInitScript(() => {
    localStorage.setItem('formicarium.intro.dismissed.v1', '1');
    localStorage.setItem('formicarium.hints.v1', JSON.stringify({ enabled: false }));
    localStorage.setItem('formicarium.quality.v1', 'low');
  });
  await page.goto('/?scenario=m2-founding&seed=5');
  await expect(page.locator('#founding-banner')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#btn-colony-toggle')).toBeVisible();
}

for (const scheme of ['light', 'dark'] as const) {
  for (const s of SIZES) {
    test(`activity card under the colony chip, ${s.w}x${s.h} ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: s.w, height: s.h });
      await ready(page, scheme);
      const check = async (open: boolean): Promise<void> => {
        const chip = (await rect(page, '#colony-drawer')) as R;
        const card = (await rect(page, '#founding-banner')) as R;
        const bar = (await rect(page, '.time-bar')) as R | null;
        expect(hit(chip, card)).toBe(false);
        expect(card.t).toBeGreaterThanOrEqual(chip.b - 0.5);
        expect(Math.abs(card.r - chip.r)).toBeLessThanOrEqual(1);
        expect(card.l).toBeGreaterThanOrEqual(0);
        expect(card.r).toBeLessThanOrEqual(s.w);
        expect(card.b).toBeLessThanOrEqual(s.h);
        if (bar) expect(hit(card, bar)).toBe(false);
        const tools = await rect(page, '.tool-panel');
        if (tools) expect(hit(card, tools)).toBe(false);
        if (open) expect(card.b - card.t).toBeGreaterThan(40);
      };
      await check(false);
      await page.locator('#btn-colony-toggle').click();
      await expect(page.locator('#colony-drawer')).toHaveAttribute('data-open', 'true');
      await check(true);
    });
  }
}

test('activity card follows the colony chip in DOM (focus) order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, 'light');
  const order = await page.evaluate(() => {
    const a = document.querySelector('#colony-drawer');
    const b = document.querySelector('#founding-banner');
    return a && b ? a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING : 0;
  });
  expect(order).toBeTruthy();
});
