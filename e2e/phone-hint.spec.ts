import { expect, test, type Page } from '@playwright/test';
import { setLang } from './helpers.ts';

// The founding hint card must never sit under the view controls (+, -, Fit, 3D, rotate, tilt, ?)
// and its text must be readable (fits, or scrolls inside the card) on a short landscape phone and
// a tall portrait phone, in 2D and in 3D. Also: the canvas aria-label follows the language.

const SIZES = [
  { w: 568, h: 320 },
  { w: 390, h: 844 },
  { w: 320, h: 640 },
] as const;

const seed = async (page: Page, view: '2d' | '3d', lang: 'en' | 'sk' = 'en'): Promise<void> => {
  await page.addInitScript(
    ([v, l]: [string, string]) => {
      localStorage.setItem('formicarium.view.v1', v);
      localStorage.setItem('formicarium.quality.v1', 'low');
      localStorage.setItem('formicarium.locale.v1', l);
    },
    [view, lang] as [string, string],
  );
};

const ready = async (page: Page, view: '2d' | '3d'): Promise<void> => {
  await page.goto('/?scenario=m2-founding&seed=5');
  await expect(page.locator('#founding-banner')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  if (view === '3d') {
    const unsupported = await page.locator('#btn-view-3d').evaluate(async (el: HTMLElement) => {
      await new Promise((r) => setTimeout(r, 4000));
      return el.getAttribute('aria-pressed') !== 'true';
    });
    test.skip(unsupported, 'no WebGL2 in this browser');
  }
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
};

for (const view of ['2d', '3d'] as const) {
  for (const size of SIZES) {
    test(`hint card clear of the view controls, ${view} ${size.w}x${size.h}`, async ({
      browser,
      browserName,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: size.w, height: size.h },
        hasTouch: browserName !== 'firefox',
        isMobile: browserName !== 'firefox',
        deviceScaleFactor: 1,
      });
      const page = await ctx.newPage();
      await seed(page, view);
      await ready(page, view);
      const r = await page.evaluate(() => {
        const rect = (e: Element): { x: number; y: number; r: number; b: number } => {
          const b = e.getBoundingClientRect();
          return { x: b.left, y: b.top, r: b.right, b: b.bottom };
        };
        const card = document.querySelector('#founding-banner');
        const hint = document.querySelector('#founding-hint');
        const zoom = document.querySelector('.zoom-stack');
        if (!card || !hint || !zoom) return null;
        const c = rect(card);
        const buttons = [...zoom.querySelectorAll('button')]
          .filter((b) => b.getClientRects().length > 0)
          .map(rect);
        const overlap = buttons.filter(
          (b) => b.x < c.r - 0.5 && c.x < b.r - 0.5 && b.y < c.b - 0.5 && c.y < b.b - 0.5,
        ).length;
        // the card's own scroll container: the slot or the card
        const slot = card.closest('.mission-slot') ?? card;
        const hr = rect(hint);
        const sr = rect(slot);
        const scrolls = slot.scrollHeight > slot.clientHeight + 1;
        return {
          overlap,
          buttons: buttons.length,
          card: c,
          inViewport: c.x >= 0 && c.y >= 0 && c.r <= innerWidth && c.b <= innerHeight,
          // the whole sentence, or (when the card scrolls, as at 568x320 where the Skip button makes the
          // dock two rows) at least its first line, with the rest a scroll away
          hintTopVisible: hr.y >= sr.y - 0.5 && (hr.b <= sr.b + 0.5 || scrolls),
          fitsOrScrolls: !scrolls || getComputedStyle(slot).overflowY !== 'visible',
          docOverflow: document.documentElement.scrollWidth > innerWidth,
          title: rect(document.querySelector('#founding-state') as Element),
          slotTop: sr.y,
        };
      });
      await page.screenshot({
        path: `${process.env['HOME']}/.tmp/formicarium-phone-hint/${browserName}-${view}-${size.w}x${size.h}.png`,
      });
      expect(r).not.toBeNull();
      expect(r?.buttons).toBeGreaterThan(3);
      expect(r?.overlap, 'no view control over the hint card').toBe(0);
      expect(r?.inViewport).toBe(true);
      expect(r?.hintTopVisible).toBe(true);
      expect(r?.fitsOrScrolls).toBe(true);
      expect(r?.docOverflow).toBe(false);
      await page.screenshot({
        path: `${process.env['HOME']}/.tmp/formicarium-phone-hint/${browserName}-${view}-${size.w}x${size.h}.png`,
      });
      await ctx.close();
    });
  }
}

test('the 3D canvas label follows the language, including a canvas made after the switch', async ({
  page,
}) => {
  await seed(page, '3d', 'en');
  await ready(page, '3d');
  const labels = (): Promise<string[]> =>
    page.evaluate(() =>
      [...document.querySelectorAll('canvas[aria-label]')].map(
        (c) => c.getAttribute('aria-label') ?? '',
      ),
    );
  expect(await labels()).toContain('Simulation view');
  await setLang(page, 'sk');
  const sk = await labels();
  expect(sk.length).toBeGreaterThan(0);
  expect(sk).not.toContain('Simulation view');
  // flip to 2D and back: the canvases made now carry the Slovak label too
  await page.locator('#btn-view-3d').click();
  await page.locator('#btn-view-3d').click();
  await page.waitForTimeout(2000);
  expect(await labels()).not.toContain('Simulation view');
});
