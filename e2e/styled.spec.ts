import { expect, test, type Page } from '@playwright/test';
import {
  SHOT,
  closeMenu,
  pixelsAt,
  fillWorld,
  openMenu,
  pauseSim,
  tickOf,
  watchErrors,
} from './helpers.ts';

// UX-S1 (docs/design/ux-direction.md): the two themes, the live canvas switch, AA contrast of
// the controls measured in the page, geometry at every width band in EN and SK, and screenshot
// regression of the styled HUD panels (decision D4: Playwright screenshots, no Storybook).

const THEME_KEY = 'formicarium.theme.v1';
const LOCALE_KEY = 'formicarium.locale.v1';
const TRAIL = '/?scenario=stub:300&seed=4';
const WAR = '/?scenario=stub:war-watch';
const SIZES = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [1024, 600],
  [1366, 768],
  [1920, 1080],
] as const;
/** Mean brightness (0-255) of a grid of points over the middle of the view. */
async function meanLuma(page: Page): Promise<number> {
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 6; j++)
      pts.push({
        x: vp.width * (0.3 + 0.08 * i),
        y: vp.height * (0.3 + 0.08 * j),
      });
  const colours = await pixelsAt(page, await page.screenshot(SHOT), pts, vp.width);
  const luma = colours.map((c) => 0.299 * (c >> 16) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255));
  return luma.reduce((a, b) => a + b, 0) / luma.length;
}

async function open(
  page: Page,
  url: string,
  opts: { theme?: string; locale?: string; tick?: boolean } = {},
) {
  await page.addInitScript(
    ([themeKey, theme, localeKey, locale]) => {
      try {
        if (theme) localStorage.setItem(themeKey as string, theme);
        if (locale) localStorage.setItem(localeKey as string, locale);
      } catch {
        // storage blocked: defaults
      }
    },
    [THEME_KEY, opts.theme ?? '', LOCALE_KEY, opts.locale ?? ''],
  );
  await page.goto(url);
  if (opts.tick === false) {
    // screenshot tests need the HUD and the renderer, not a running sim
    await page.waitForFunction(
      () =>
        (globalThis as unknown as { __formicarium?: { renderer?: unknown } }).__formicarium
          ?.renderer,
      undefined,
      { timeout: 60_000 },
    );
    return;
  }
  await expect.poll(() => tickOf(page), { timeout: 45_000 }).toBeGreaterThan(1);
}

const themeAttr = (page: Page) =>
  page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const canvasTheme = (page: Page) =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __formicarium: { renderer: { info: { theme: string } } } })
        .__formicarium.renderer.info.theme,
  );
const setTheme = (page: Page, pref: string) =>
  page.evaluate((p) => {
    (
      globalThis as unknown as { __formicarium: { theme: { set(p: string): void } } }
    ).__formicarium.theme.set(p);
  }, pref);

/** WCAG contrast of two computed `rgb()` colours, worked out in the page. */
async function contrast(page: Page, fg: string, fgProp: string, bg: string, bgProp: string) {
  return page.evaluate(
    ([fgSel, fp, bgSel, bp]) => {
      const rgb = (sel: string, prop: string): number[] => {
        const el = document.querySelector(sel);
        if (el === null) throw new Error(`no ${sel}`);
        const v = getComputedStyle(el).getPropertyValue(prop);
        return (v.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      };
      const lum = (c: number[]): number => {
        const [r, g, b] = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const a = lum(rgb(fgSel as string, fp as string));
      const b = lum(rgb(bgSel as string, bp as string));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    },
    [fg, fgProp, bg, bgProp] as const,
  );
}

test.describe('themes', () => {
  test('follow prefers-color-scheme when nothing is chosen', async ({ browser }) => {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ colorScheme: scheme });
      await ctx.addInitScript(() => localStorage.setItem('formicarium.view.v1', '2d')); // 2D canvas theme
      const page = await ctx.newPage();
      await open(page, TRAIL);
      expect(await themeAttr(page)).toBeNull();
      expect(await bodyBg(page)).toBe(scheme === 'light' ? 'rgb(239, 230, 208)' : 'rgb(15, 12, 8)');
      expect(await canvasTheme(page)).toBe(scheme);
      await ctx.close();
    }
  });

  test('a saved choice wins over the system setting from the first paint', async ({ page }) => {
    // the context is dark (playwright.config.ts); the saved choice is light
    await page.addInitScript((k) => localStorage.setItem(k, 'light'), THEME_KEY);
    await page.goto(TRAIL, { waitUntil: 'commit' });
    // theme-boot.js runs in <head>, before the module: the attribute is there at DOMContentLoaded
    await page.waitForLoadState('domcontentloaded');
    expect(await themeAttr(page)).toBe('light');
    expect(await bodyBg(page)).toBe('rgb(239, 230, 208)');
  });

  test('the switch changes HUD and canvas live, without a reload, and is remembered', async ({
    page,
    browserName,
  }) => {
    const errors = watchErrors(page);
    await open(page, TRAIL);
    await pauseSim(page);
    const nav = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    const dark = browserName === 'firefox' ? 0 : await meanLuma(page);
    await setTheme(page, 'light');
    expect(await themeAttr(page)).toBe('light');
    expect(await bodyBg(page)).toBe('rgb(239, 230, 208)');
    await expect.poll(() => canvasTheme(page)).toBe('light');
    if (browserName !== 'firefox') {
      // the ground repaints in the paper colours (the stub's terrain is drawn too, so the ground is
      // not one flat colour: the mean brightness of the middle of the view rises). Firefox has no
      // WebGL on this host.
      await expect.poll(() => meanLuma(page)).toBeGreaterThan(dark + 40);
    }
    await setTheme(page, 'dark');
    await expect.poll(() => canvasTheme(page)).toBe('dark');
    expect(await bodyBg(page)).toBe('rgb(15, 12, 8)');
    await setTheme(page, 'system');
    expect(await themeAttr(page)).toBeNull();
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(nav);
    expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe('system');
    expect(errors).toEqual([]);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: controls meet AA (text 4.5:1, edges and selected bar 3:1)`, async ({
      page,
    }) => {
      await open(page, TRAIL, { theme });
      const panel = '.tool-panel';
      const btn = '#tool-brush';
      const pressed = '#tool-pan[aria-pressed="true"]';
      await expect(page.locator(pressed)).toBeVisible();
      expect(await contrast(page, btn, 'color', btn, 'background-color')).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        await contrast(page, btn, 'border-top-color', panel, 'background-color'),
      ).toBeGreaterThanOrEqual(3);
      expect(
        await contrast(page, btn, 'border-top-color', btn, 'background-color'),
      ).toBeGreaterThanOrEqual(3);
      expect(
        await contrast(page, pressed, 'color', pressed, 'background-color'),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await contrast(page, pressed, 'border-top-color', pressed, 'background-color'),
      ).toBeGreaterThanOrEqual(3);
      // the menu panel: group labels read on its surface
      await openMenu(page);
      for (const label of ['#language-label', '#theme-label'])
        expect(
          await contrast(page, label, 'color', '.app-menu-panel', 'background-color'),
        ).toBeGreaterThanOrEqual(4.5);
      await closeMenu(page);
      // the selected state is more than a fill: an inset bar is drawn
      const shadow = await page.locator(pressed).evaluate((el) => getComputedStyle(el).boxShadow);
      expect(shadow).toContain('inset');
      // an overlay that is off shows a ring, not a dot
      await page.locator('#overlay-0').click();
      await expect(page.locator('#overlay-0')).toHaveAttribute('aria-pressed', 'false');
      const mask = await page
        .locator('#overlay-0 .swatch')
        .evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
      expect(mask).toContain('radial-gradient');
    });
  }
});

test.describe('geometry at every band', () => {
  for (const theme of ['dark', 'light'] as const)
    for (const locale of ['en', 'sk'] as const)
      test(`${theme} ${locale}: no horizontal scroll, panels inside the viewport`, async ({
        page,
      }) => {
        await open(page, WAR, { theme, locale });
        for (const [w, h] of SIZES) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(150);
          const g = await page.evaluate(() => {
            const r = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
            return {
              sw: document.documentElement.scrollWidth,
              cw: document.documentElement.clientWidth,
              view: r('.view-bar'),
              time: r('.time-bar'),
              sw2: r('#war-overlay-colony'),
            };
          });
          expect(g.sw, `${w}x${h}`).toBeLessThanOrEqual(g.cw);
          for (const box of [g.view, g.time, g.sw2]) {
            if (box === null || box.width === 0) continue;
            expect(box.left, `${w}x${h}`).toBeGreaterThanOrEqual(0);
            expect(box.right, `${w}x${h}`).toBeLessThanOrEqual(w + 0.5);
          }
          // the colony switch sits on its own row above the view bar, never over it
          if (g.sw2 !== null && g.view !== null && g.sw2.width > 0)
            expect(g.sw2.bottom, `${w}x${h}`).toBeLessThanOrEqual(g.view.top + 0.5);
        }
      });

  test('SK: the World dialog fields have one-line labels that sit left of or above the field', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await open(page, TRAIL, { locale: 'sk' });
    await fillWorld(page, { seed: '3', ants: '50' });
    for (const id of ['#world-seed', '#world-ants']) {
      const g = await page.locator(id).evaluate((input) => {
        const label = input.closest('label')?.querySelector('span');
        const a = label?.getBoundingClientRect();
        const b = input.getBoundingClientRect();
        return a
          ? {
              labelRight: a.right,
              labelBottom: a.bottom,
              inputTop: b.top,
              inputLeft: b.left,
              labelH: a.height,
            }
          : null;
      });
      expect(g).not.toBeNull();
      expect(g!.labelBottom <= g!.inputTop + 0.5 || g!.labelRight <= g!.inputLeft + 0.5).toBe(true);
      expect(g!.labelH).toBeLessThan(26); // one line
    }
  });
});

test.describe('screenshot regression (chromium)', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'one engine keeps the baselines stable',
  );
  // The baselines are rendered with this host's fonts; CI runners have others. Set UX_SNAPSHOTS=1
  // to run them anywhere (and regenerate with --update-snapshots after a deliberate change).
  test.skip(!!process.env['CI'] && !process.env['UX_SNAPSHOTS'], 'font-dependent baselines');
  test.use({ viewport: { width: 1366, height: 768 } });

  for (const theme of ['dark', 'light'] as const)
    for (const locale of ['en', 'sk'] as const)
      test(`${theme} ${locale}: tool panel, view bar and colony switch`, async ({ page }) => {
        await open(page, WAR, { theme, locale, tick: false });
        await expect(page.locator('.war-panel')).toBeVisible({ timeout: 30_000 });
        await pauseSim(page);
        // the live canvas shows through the rounded corners: hide it (CSSOM, allowed by the CSP)
        await page.evaluate(() => {
          const view = document.getElementById('view');
          if (view !== null) view.style.visibility = 'hidden';
        });
        const opts = {
          maxDiffPixelRatio: 0.01,
          animations: 'disabled' as const,
          timeout: 30_000,
        };
        await expect(page.locator('.tool-panel')).toHaveScreenshot(
          `tools-${theme}-${locale}.png`,
          opts,
        );
        await expect(page.locator('.view-bar')).toHaveScreenshot(
          `viewbar-${theme}-${locale}.png`,
          opts,
        );
        await expect(page.locator('#war-overlay-colony')).toHaveScreenshot(
          `colony-switch-${theme}-${locale}.png`,
          opts,
        );
      });
});
