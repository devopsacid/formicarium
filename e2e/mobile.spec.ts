import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  STUB_V2_MODES,
  info,
  openMenu,
  openSaves,
  pauseSim,
  setLang,
  stats,
  stepTicks,
  tickOf,
  watchErrors,
} from './helpers.ts';

// UX-M: the phone layout (docs/design/ux-mobile.md). Geometry on device emulation (isMobile,
// hasTouch) at the sizes the owner uses: touch targets, nothing outside the screen, the dock and
// sheets, safe areas, the keyboard, the long-press and the pinch. Firefox cannot emulate a mobile
// device, so there it only gets the viewport (and no touch).

interface Device {
  name: string;
  w: number;
  h: number;
  band: 'P' | 'L' | 'D';
}
const DEVICES: readonly Device[] = [
  { name: '320x640', w: 320, h: 640, band: 'P' },
  { name: '360x740', w: 360, h: 740, band: 'P' },
  { name: '390x844', w: 390, h: 844, band: 'P' },
  { name: '568x320', w: 568, h: 320, band: 'L' },
  { name: '768x1024', w: 768, h: 1024, band: 'D' },
  { name: '1024x600', w: 1024, h: 600, band: 'D' },
];
const PHONES = DEVICES.filter((d) => d.band !== 'D');
const THEMES = ['dark', 'light'] as const;

const V2 = STUB_V2_MODES[0].url;

async function device(
  browser: Browser,
  browserName: string,
  d: { w: number; h: number },
  opts: { scheme?: 'dark' | 'light'; lang?: 'en' | 'sk'; intro?: boolean } = {},
): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({
    viewport: { width: d.w, height: d.h },
    hasTouch: browserName !== 'firefox',
    isMobile: browserName !== 'firefox',
    deviceScaleFactor: 1,
    colorScheme: opts.scheme ?? 'dark',
  });
  // (not storageState: Firefox races its own navigation to the origin) seed the keys once per context
  const seed: [string, string][] = [
    ['formicarium.view.v1', '2d'], // these specs test the flat view
    ...(opts.intro ? [] : ([['formicarium.intro.dismissed.v1', '1']] as [string, string][])),
    ...(opts.lang ? ([['formicarium.locale.v1', opts.lang]] as [string, string][]) : []),
  ];
  await ctx.addInitScript((pairs: [string, string][]) => {
    for (const [k, v] of pairs) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, seed);
  return { ctx, page: await ctx.newPage() };
}

async function ready(page: Page, url = '/'): Promise<void> {
  await page.goto(url);
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
  // the dock is measured once the HUD has laid out
  await page.waitForFunction(
    () => getComputedStyle(document.documentElement).getPropertyValue('--hud-bottom') !== '',
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const boxOf = async (page: Page, sel: string): Promise<Box | null> => {
  // a sheet slides in over 180 ms: measure where it comes to rest
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
  const loc = page.locator(sel).first();
  if (!(await loc.isVisible())) return null;
  const b = await loc.boundingBox();
  return b === null ? null : { x: b.x, y: b.y, w: b.width, h: b.height };
};
const need = async (page: Page, sel: string): Promise<Box> => {
  const b = await boxOf(page, sel);
  if (b === null) throw new Error(`${sel} is not visible`);
  return b;
};
const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

/** 48 px on a coarse pointer (a touch device), the 40 px of a mouse where there is none (Firefox). */
const targetMin = (page: Page): Promise<number> =>
  page.evaluate(() => (matchMedia('(pointer: coarse)').matches ? 47.5 : 39.5));

/** Every visible control of the HUD smaller than 44 px (touch) or 40 px (mouse); visually hidden ones excluded. */
async function smallTargets(page: Page): Promise<string[]> {
  const min = await targetMin(page);
  return page.evaluate((limit) => {
    const out: string[] = [];
    const sel = '#hud button, #hud summary, #hud select, #hud input, #saves-root button';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest('.sr-only, [hidden]') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el instanceof HTMLInputElement && el.type === 'radio') continue; // the card is the target
      if (el instanceof HTMLInputElement && el.type === 'checkbox') {
        // the whole label is the target
        const l = el.closest('label')?.getBoundingClientRect();
        if (l !== undefined && l.height >= limit - 4) continue;
      }
      if (r.width < limit - 4 || r.height < limit - 4)
        out.push(
          `${el.id || el.className || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
    }
    return out;
  }, min);
}

/** Visible controls with any part outside the viewport. */
async function outsideViewport(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const el of document.querySelectorAll<HTMLElement>('#hud button, #hud summary')) {
      if (el.closest('.sr-only, [hidden]') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < -0.5 || r.top < -0.5 || r.right > w + 0.5 || r.bottom > h + 0.5)
        out.push(
          `${el.id || el.className} ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`,
        );
    }
    return out;
  });
}

const noHScroll = (page: Page): Promise<boolean> =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth &&
      document.body.scrollWidth <= window.innerWidth,
  );

const cssPx = (page: Page, name: string): Promise<number> =>
  page.evaluate(
    (n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)),
    name,
  );

for (const d of DEVICES) {
  for (const scheme of THEMES) {
    test.describe(`${d.name} ${scheme}`, () => {
      test('the dock, top strip and zoom stack fit the screen, targets are 44 px, no scroll', async ({
        browser,
        browserName,
      }) => {
        const { ctx, page } = await device(browser, browserName, d, { scheme });
        const errors = watchErrors(page);
        await ready(page);
        await expect(page.locator('html')).toHaveAttribute('data-band', d.band);
        expect(await noHScroll(page)).toBe(true);
        expect(await outsideViewport(page)).toEqual([]);
        expect(await smallTargets(page)).toEqual([]);
        if (d.band === 'D') {
          // tablets and desktops keep the desktop arrangement
          await expect(page.locator('#btn-tools-toggle')).toBeVisible();
          await expect(page.locator('#dock-tool-brush')).toHaveCount(0);
        } else {
          const dock = await need(page, '.dock');
          const brush = await need(page, '#dock-tool-brush');
          const min = await targetMin(page);
          expect(brush.w).toBeGreaterThanOrEqual(min);
          expect(brush.h).toBeGreaterThanOrEqual(min);
          // in the thumb zone: the bottom 40 %
          expect(brush.y).toBeGreaterThanOrEqual(d.h * 0.6);
          expect(dock.y + dock.h).toBeCloseTo(d.h, 0);
          // P: two rows. L: one row where the tools and the time controls fit whole (about
          // 700 px and wider), else the time row wraps under the tools (2026-12 pass)
          if (d.band === 'P' || d.w < 700) expect(dock.h).toBeLessThanOrEqual(128);
          else expect(dock.h).toBeLessThanOrEqual(72);
          // --dock-h is the dock's height
          expect(Math.abs((await cssPx(page, '--dock-h')) - dock.h)).toBeLessThanOrEqual(1);
          // the world has room: at least 65 % (P) or 60 % (L) of the height
          const top = d.band === 'P' ? (await need(page, '#hud-topbar')).h : 0;
          expect((d.h - top - dock.h) / d.h).toBeGreaterThanOrEqual(d.band === 'P' ? 0.65 : 0.6);
          // the zoom stack is on the right edge and clear of the dock
          const zoom = await need(page, '#zoom-stack');
          expect(zoom.x + zoom.w).toBeLessThanOrEqual(d.w);
          expect(zoom.y + zoom.h).toBeLessThanOrEqual(dock.y + 0.5);
        }
        expect(errors).toEqual([]);
        await ctx.close();
      });
    });
  }
}

for (const d of PHONES) {
  test.describe(`${d.name} sheets`, () => {
    test('Menu: a sheet above the dock, rows of 48 px, one sheet at a time, Back closes it', async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      const opener = page.locator('#btn-menu');
      await opener.click();
      const panel = page.locator('#app-menu-panel');
      await expect(panel).toBeVisible();
      const dock = await need(page, '.dock');
      const sheet = await need(page, '#app-menu-panel');
      expect(sheet.y + sheet.h).toBeLessThanOrEqual(dock.y + 1);
      expect(sheet.x).toBeGreaterThanOrEqual(0);
      expect(sheet.x + sheet.w).toBeLessThanOrEqual(d.w + 0.5);
      // every row is at least 48 px (the segmented groups hold 48 px buttons)
      for (const sel of ['#menu-saves', '#menu-world', '#menu-help', '#menu-developer']) {
        // the sheet scrolls: bring the row in before measuring
        await page.locator(sel).scrollIntoViewIfNeeded();
        expect((await need(page, sel)).h).toBeGreaterThanOrEqual(await targetMin(page));
      }
      expect(await smallTargets(page)).toEqual([]);
      // opening Layers closes the Menu: exactly one sheet
      await page.locator('#btn-layers').click();
      await expect(page.locator('#layers-sheet')).toBeVisible();
      await expect(page.locator('.sheet')).toHaveCount(1);
      await expect(page.locator('#btn-menu')).toHaveAttribute('aria-expanded', 'false');
      // Back closes it and focus returns to the opener
      await page.goBack();
      await expect(page.locator('.sheet')).toHaveCount(0);
      await expect(page.locator('#btn-layers')).toBeFocused();
      await ctx.close();
    });

    test('Menu in Slovak: rows fit, Saves opens from the menu', async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d, { lang: 'sk' });
      await ready(page);
      await page.locator('#btn-menu').click();
      expect(await noHScroll(page)).toBe(true);
      const sheet = await need(page, '#app-menu-panel');
      expect(sheet.x + sheet.w).toBeLessThanOrEqual(d.w + 0.5);
      await page.locator('#menu-saves').click();
      await expect(page.locator('#saves-dialog')).toBeVisible();
      await ctx.close();
    });

    test('Layers: a toggle row per overlay with a visible description; it sets the overlays', async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      await page.locator('#btn-layers').click();
      await expect(page.locator('#layers-sheet')).toBeVisible();
      const food = page.locator('#overlay-0');
      await expect(food).toHaveAttribute('aria-pressed', 'true');
      // the description is plain text on the page, not a tooltip
      const desc = page.locator('#overlay-desc-0');
      await expect(desc).toBeVisible();
      expect((await desc.innerText()).length).toBeGreaterThan(10);
      expect((await need(page, '#overlay-0')).h).toBeGreaterThanOrEqual(await targetMin(page));
      await food.click();
      await expect(food).toHaveAttribute('aria-pressed', 'false');
      const dock = await need(page, '.dock');
      const sheet = await need(page, '#layers-sheet');
      expect(sheet.y + sheet.h).toBeLessThanOrEqual(dock.y + 1);
      expect(await noHScroll(page)).toBe(true);
      // Escape closes it
      await page.keyboard.press('Escape');
      await expect(page.locator('#layers-sheet')).toHaveCount(0);
      await ctx.close();
    });
  });
}

for (const d of PHONES) {
  test.describe(`${d.name} colony drill-in`, () => {
    test('the status chip opens the Colony drill-in above the dock; Menu and Colony are exclusive', async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d, { lang: 'sk' });
      await ready(page, V2);
      const chip = page.locator('#hud-status');
      await expect(chip).toBeVisible();
      const menu = await need(page, '#btn-menu');
      const chipBox = await need(page, '#hud-status');
      expect(overlaps(menu, chipBox)).toBe(false);
      expect(chipBox.h).toBeGreaterThanOrEqual(await targetMin(page));
      await chip.click();
      await expect(page.locator('#btn-colony-toggle')).toHaveAttribute('aria-expanded', 'true');
      const drawer = await need(page, '#colony-drawer');
      const dock = await need(page, '.dock');
      expect(drawer.y + drawer.h).toBeLessThanOrEqual(dock.y + 0.5);
      expect(drawer.x).toBeGreaterThanOrEqual(0);
      // a sticky header: the close control stays visible after scrolling the body
      await page.locator('#colony-body').evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const head = await need(page, '#btn-colony-toggle');
      expect(head.h).toBeGreaterThanOrEqual(await targetMin(page));
      expect(head.y).toBeGreaterThanOrEqual(0);
      // the last section scrolls into view inside the drawer, and nothing is wider than it
      await page.locator('#colony-day .colony-hint').scrollIntoViewIfNeeded();
      const hint = await need(page, '#colony-day .colony-hint');
      expect(hint.y + hint.h).toBeLessThanOrEqual(drawer.y + drawer.h + 0.5);
      const inner = await page
        .locator('#colony-body')
        .evaluate((b) => [b.scrollWidth, b.clientWidth]);
      expect(inner[0]).toBeLessThanOrEqual((inner[1] as number) + 1);
      // the time row stays usable while it is open
      expect((await need(page, '#btn-pause')).y).toBeGreaterThanOrEqual(dock.y);
      // opening the Menu closes the drill-in
      await page.locator('#btn-menu').click();
      await expect(page.locator('#app-menu-panel')).toBeVisible();
      await expect(page.locator('#btn-colony-toggle')).not.toBeVisible();
      await ctx.close();
    });
  });
}

for (const d of PHONES) {
  test.describe(`${d.name} safe areas`, () => {
    test('the dock and the top corners pad themselves with the safe-area insets', async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      // a test cannot inject a stylesheet (CSP): the env() insets are custom properties
      await page.evaluate(() => {
        const s = document.documentElement.style;
        s.setProperty('--sat', '24px');
        s.setProperty('--sab', '20px');
        s.setProperty('--sal', '16px');
        s.setProperty('--sar', '18px');
      });
      const dock = page.locator('.dock');
      const pad = await dock.evaluate((el) => {
        const c = getComputedStyle(el);
        return {
          b: parseFloat(c.paddingBottom),
          l: parseFloat(c.paddingLeft),
          r: parseFloat(c.paddingRight),
        };
      });
      expect(pad.b).toBeGreaterThanOrEqual(20);
      expect(pad.l).toBeGreaterThanOrEqual(16);
      expect(pad.r).toBeGreaterThanOrEqual(18);
      const menu = await need(page, '#btn-menu');
      expect(menu.y).toBeGreaterThanOrEqual(24);
      expect(menu.x).toBeGreaterThanOrEqual(16);
      const zoom = await need(page, '#zoom-stack');
      expect(zoom.x + zoom.w).toBeLessThanOrEqual(d.w - 18 + 0.5);
      await ctx.close();
    });
  });
}

test.describe('tools, zoom and gestures (360x740)', () => {
  const d = { w: 360, h: 740 };

  test('the dock tools are the tool switch: Brush paints with one finger', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'raw touch events through CDP');
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page);
    await page.locator('#dock-tool-brush').click();
    await expect(page.locator('#dock-tool-brush')).toHaveAttribute('aria-pressed', 'true');
    // the strip says what a drag does, in text
    await expect(page.locator('#brush-mode')).toContainText('Food');
    const before = (await stats(page)).brushIntents;
    const cdp = await ctx.newCDPSession(page);
    const drag = async (): Promise<void> => {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 120, y: 260 }],
      });
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: 120 + i * 12, y: 260 + i * 4 }],
        });
        await page.waitForTimeout(30);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await drag();
    await expect.poll(async () => (await stats(page)).brushIntents).toBeGreaterThan(before);
    await ctx.close();
  });

  test('a pinch in Brush mode zooms and leaves no dab', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'raw touch events through CDP');
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page);
    await page.locator('#dock-tool-brush').click();
    const before = (await stats(page)).brushIntents;
    const z0 = (await info(page)).zoom;
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 160, y: 300, id: 1 }],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: 160, y: 300, id: 1 },
        { x: 200, y: 300, id: 2 },
      ],
    });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: 160 - i * 6, y: 300, id: 1 },
          { x: 200 + i * 6, y: 300, id: 2 },
        ],
      });
      await page.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
    expect((await info(page)).zoom).toBeGreaterThan(z0);
    expect((await stats(page)).brushIntents).toBe(before);
    await ctx.close();
  });

  test('a 600 ms hold inspects with the Pan tool; a two-finger hold does not', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'raw touch events through CDP');
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page);
    await expect(page.locator('#dock-tool-pan')).toHaveAttribute('aria-pressed', 'true');
    const cdp = await ctx.newCDPSession(page);
    // hold on the first food pile of the world
    const pileScreen = (): Promise<{ x: number; y: number }> =>
      page.evaluate(() => {
        const fm = (
          globalThis as unknown as {
            __formicarium: {
              renderer: {
                camera: { x: number; y: number; zoom: number };
                viewCentre: { x: number; y: number };
              };
              client: { world: { piles: { x: number; y: number }[] } | null };
            };
          }
        ).__formicarium;
        const PU_PER_CM = 256;
        const pile = fm.client.world?.piles[0];
        if (!pile) throw new Error('no pile');
        const r = fm.renderer;
        return {
          x: (pile.x / PU_PER_CM - r.camera.x) * r.camera.zoom + r.viewCentre.x,
          y: (pile.y / PU_PER_CM - r.camera.y) * r.camera.zoom + r.viewCentre.y,
        };
      });
    const screen = await pileScreen();
    // two fingers held: nothing opens
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: screen.x, y: screen.y, id: 1 },
        { x: screen.x + 40, y: screen.y, id: 2 },
      ],
    });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#inspect-card')).toHaveCount(0);
    // one finger held 600 ms
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: screen.x, y: screen.y, id: 1 }],
    });
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#inspect-card')).toBeVisible();
    // the card is a peek above the dock and the picked thing is still on the free canvas
    const card = await need(page, '#inspect-card');
    const tools = await need(page, '#dock-tools');
    expect(card.y + card.h).toBeLessThanOrEqual(tools.y + 1);
    expect(card.h).toBeLessThanOrEqual(d.h * 0.4 + 1);
    // the picked pile is on the free canvas, not under the card
    await page.waitForTimeout(500);
    const after = await pileScreen();
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.tagName,
      [after.x, after.y],
    );
    expect(hit).toBe('CANVAS');
    await expect(page.locator('#dock-tool-pan')).toHaveAttribute('aria-pressed', 'true');
    await ctx.close();
  });

  test('+ and - zoom, Fit frames the nest and the food, ? opens the help', async ({
    browser,
    browserName,
  }) => {
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page);
    await page.locator('#btn-reset-view').click();
    const fit = await info(page);
    await page.locator('#btn-zoom-in').click();
    await expect.poll(async () => (await info(page)).zoom).toBeGreaterThan(fit.zoom);
    const zoomed = (await info(page)).zoom;
    await page.locator('#btn-zoom-out').click();
    await expect.poll(async () => (await info(page)).zoom).toBeLessThan(zoomed);
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-dialog')).toBeVisible();
    await ctx.close();
  });

  test('Fit on a portrait phone zooms in beyond the whole plot', async ({
    browser,
    browserName,
  }) => {
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page);
    await page.locator('#btn-reset-view').click();
    const framed = (await info(page)).zoom;
    await page.evaluate(() => {
      (
        globalThis as unknown as { __formicarium: { renderer: { resetView(): void } } }
      ).__formicarium.renderer.resetView();
    });
    const whole = (await info(page)).zoom;
    expect(framed).toBeGreaterThanOrEqual(whole);
    await ctx.close();
  });
});

test.describe('the keyboard (Saves rename)', () => {
  for (const d of [
    { w: 360, h: 740, kb: 296 },
    { w: 320, h: 640, kb: 256 },
    { w: 568, h: 320, kb: 176 },
  ]) {
    test(`${d.w}x${d.h}: the rename field stays above a ${d.kb} px keyboard`, async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d, { lang: 'sk' });
      await ready(page, '/?scenario=stub:300&seed=4');
      await pauseSim(page);
      await stepTicks(page, 10);
      await openSaves(page);
      await page.locator('#saves-new-slot').click();
      const row = page.locator('.saves-row[data-filled="true"]').first();
      await expect(row).toBeVisible();
      await row.locator('[data-action="rename"]').click();
      const input = page.locator('input[id^="saves-name-"]');
      await expect(input).toBeVisible();
      // force the inset the way iOS reports it (the layout viewport does not shrink)
      await page.evaluate((kb) => {
        document.documentElement.style.setProperty('--kb-inset', `${kb}px`);
      }, d.kb);
      await input.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      const b = await need(page, 'input[id^="saves-name-"]');
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.h).toBeLessThanOrEqual(d.h - d.kb + 0.5);
      // the header with Close stays reachable
      const close = await need(page, '#saves-close');
      expect(close.y).toBeGreaterThanOrEqual(0);
      await ctx.close();
    });
  }
});

test.describe('Saves header stays put', () => {
  for (const d of [
    { w: 320, h: 640 },
    { w: 568, h: 320 },
  ]) {
    test(`${d.w}x${d.h}: Close is on screen and hit-testable after scrolling to the end`, async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      await openSaves(page);
      await page.locator('#saves-dialog').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        el.querySelectorAll('*').forEach((c) => {
          if (c.scrollHeight > c.clientHeight + 2) c.scrollTop = c.scrollHeight;
        });
      });
      const close = await need(page, '#saves-close');
      expect(close.y).toBeGreaterThanOrEqual(0);
      expect(close.y + close.h).toBeLessThanOrEqual(d.h);
      const hit = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x as number, y as number)?.id,
        [close.x + close.w / 2, close.y + close.h / 2],
      );
      expect(hit).toBe('saves-close');
      await ctx.close();
    });
  }
});

test.describe('Slovak and the clock', () => {
  for (const d of PHONES) {
    test(`${d.name}: the time row fits in Slovak and --dock-h follows the language switch`, async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      await setLang(page, 'sk');
      await expect(page.locator('#btn-pause')).toHaveText('Pauza');
      expect(await outsideViewport(page)).toEqual([]);
      const dock = await need(page, '.dock');
      expect(Math.abs((await cssPx(page, '--dock-h')) - dock.h)).toBeLessThanOrEqual(1);
      const speeds = [await need(page, '#btn-speed-1'), await need(page, '#btn-speed-3')];
      expect(speeds[1]!.x - (speeds[0]!.x + speeds[0]!.w)).toBeGreaterThanOrEqual(7.5);
      expect(overlaps(await need(page, '#btn-pause'), speeds[0]!)).toBe(false);
      expect(await smallTargets(page)).toEqual([]);
      await openMenu(page);
      expect(await noHScroll(page)).toBe(true);
      await ctx.close();
    });
  }
});

// ---------------------------------------------------------------------------- war on a phone

for (const d of PHONES) {
  test.describe(`${d.name} war`, () => {
    test('the score chip opens the war drill-in; the colony switch is the first row of Layers; the end banner fits', async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
      const { ctx, page } = await device(browser, browserName, d, { lang: 'sk' });
      await ready(page, '/?scenario=stub:war');
      await expect(page.locator('#war-panel')).toBeAttached();
      // folded by default on a phone; the chip says the score
      await expect(page.locator('#btn-war-toggle')).toHaveAttribute('aria-expanded', 'false');
      const chip = await need(page, '#hud-status');
      const menu = await need(page, '#btn-menu');
      expect(overlaps(chip, menu)).toBe(false);
      await page.locator('#hud-status').click();
      await expect(page.locator('#war-body')).toBeVisible();
      const dock = await need(page, '.dock');
      const panel = await need(page, '#war-panel');
      expect(panel.y + panel.h).toBeLessThanOrEqual(dock.y + 0.5);
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.w).toBeLessThanOrEqual(d.w + 0.5);
      const table = await need(page, '#war-table');
      expect(table.x + table.w).toBeLessThanOrEqual(panel.x + panel.w + 0.5);
      // close with the header, open Layers: the A/B colony switch comes first
      await page.locator('#btn-war-toggle').click();
      await page.locator('#btn-layers').click();
      await expect(page.locator('#layers-sheet')).toBeVisible();
      const sw = await need(page, '#war-overlay-colony-1');
      const first = await need(page, '#overlay-0');
      expect(sw.y).toBeLessThan(first.y);
      expect(sw.h).toBeGreaterThanOrEqual(await targetMin(page));
      await page.locator('#war-overlay-colony-1').click();
      await expect(page.locator('#war-overlay-colony-1')).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      // the end banner stays on screen, above the tool row, with 48 px buttons
      await pauseSim(page);
      await stepTicks(page, 600);
      await expect(page.locator('#war-banner')).toBeVisible();
      for (const sel of ['#war-banner', '#war-new-battle', '#war-keep-watching']) {
        const b = await need(page, sel);
        expect(b.x).toBeGreaterThanOrEqual(-0.5);
        expect(b.y).toBeGreaterThanOrEqual(-0.5);
        expect(b.x + b.w).toBeLessThanOrEqual(d.w + 0.5);
        expect(b.y + b.h).toBeLessThanOrEqual(d.h + 0.5);
      }
      expect((await need(page, '#war-new-battle')).h).toBeGreaterThanOrEqual(await targetMin(page));
      expect((await need(page, '#btn-pause')).y + 1).toBeGreaterThanOrEqual(
        (await need(page, '.dock')).y,
      );
      // the dock never swallows the view
      expect((await need(page, '.dock')).y).toBeGreaterThan(d.h * 0.3);
      await ctx.close();
    });
  });
}

// ---------------------------------------------------------------------------- the nest on a phone

test.describe('the nest view on a phone (360x740)', () => {
  const d = { w: 360, h: 740 };
  test('the surface and nest switch is in the zoom stack; the blueprint strip and bar sit in the dock; Layers holds the room colour', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    const { ctx, page } = await device(browser, browserName, d);
    await ready(page, '/?scenario=stub:v4');
    await expect(page.locator('#btn-view-toggle')).toBeVisible();
    const toggle = await need(page, '#btn-view-toggle');
    const zoom = await need(page, '#zoom-stack');
    expect(toggle.x).toBeGreaterThanOrEqual(zoom.x - 0.5);
    expect(toggle.x + toggle.w).toBeLessThanOrEqual(d.w);
    await page.locator('#btn-view-toggle').click();
    await expect(page.locator('#dock-tool-blueprint')).toBeVisible({ timeout: 20_000 });
    await pauseSim(page);
    await page.locator('#dock-tool-blueprint').click();
    await expect(page.locator('#blueprint-panel')).toBeVisible();
    const dock = await need(page, '.dock');
    const strip = await need(page, '#tool-strip');
    expect(strip.y + strip.h).toBeLessThanOrEqual((await need(page, '#dock-tools')).y + 1);
    expect(strip.x).toBeGreaterThanOrEqual(0);
    expect(strip.x + strip.w).toBeLessThanOrEqual(d.w);
    expect(dock.y).toBeGreaterThan(d.h * 0.45); // the strip and the bar do not swallow the view
    expect(await smallTargets(page)).toEqual([]);
    expect(await noHScroll(page)).toBe(true);
    // Layers: the room colour and the soil key are there in the nest view
    await page.locator('#btn-layers').click();
    await expect(page.locator('#room-colour-temperature')).toBeVisible();
    await expect(page.locator('#soil-legend')).toBeVisible();
    await ctx.close();
  });
});

// ---------------------------------------------------------------------------- safe rectangle

test.describe('safe rectangle for floating hints', () => {
  for (const d of [...PHONES, { name: '768x1024', w: 768, h: 1024, band: 'D' as const }]) {
    test(`${d.name}: inside the viewport, clear of the dock, smaller with the keyboard`, async ({
      browser,
      browserName,
    }) => {
      const { ctx, page } = await device(browser, browserName, d);
      await ready(page);
      const safe = (): Promise<{ x: number; y: number; w: number; h: number }> =>
        page.evaluate(() =>
          (
            globalThis as unknown as {
              __formicarium: { safeRect(): { x: number; y: number; w: number; h: number } };
            }
          ).__formicarium.safeRect(),
        );
      const r = await safe();
      const dock = await need(page, '.dock');
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(d.w);
      expect(r.y + r.h).toBeLessThanOrEqual(dock.y + 0.5);
      expect(r.w).toBeGreaterThan(0);
      expect(r.h).toBeGreaterThan(0);
      await page.evaluate(() => document.documentElement.style.setProperty('--kb-inset', '300px'));
      const kb = await safe();
      expect(kb.y + kb.h).toBeLessThan(r.y + r.h);
      expect(kb.y + kb.h).toBeLessThanOrEqual(d.h - 300);
      await ctx.close();
    });
  }
});

// ---------------------------------------------------------------------------- landscape inspect

test.describe('inspect in landscape (568x320)', () => {
  test('the card is a left side sheet that stays clear of the chip and the dock', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'raw touch events through CDP');
    const d = { w: 568, h: 320 };
    const { ctx, page } = await device(browser, browserName, d);
    // the pile is placed with the flat camera's maths, so the toy runs in the 2D view
    await ready(page, '/?scenario=trail-toy&view=2d');
    await page.locator('#dock-tool-inspect').click();
    const pile = await page.evaluate(() => {
      const fm = (
        globalThis as unknown as {
          __formicarium: {
            renderer: {
              camera: { x: number; y: number; zoom: number };
              viewCentre: { x: number; y: number };
            };
            client: { world: { piles: { x: number; y: number }[] } | null };
          };
        }
      ).__formicarium;
      const p = fm.client.world?.piles[0];
      if (!p) throw new Error('no pile');
      const r = fm.renderer;
      return {
        x: (p.x / 256 - r.camera.x) * r.camera.zoom + r.viewCentre.x,
        y: (p.y / 256 - r.camera.y) * r.camera.zoom + r.viewCentre.y,
      };
    });
    await page.touchscreen.tap(pile.x, pile.y);
    await expect(page.locator('#inspect-card')).toBeVisible();
    const card = await need(page, '#inspect-card');
    const dock = await need(page, '.dock');
    expect(card.x).toBeLessThan(d.w / 2);
    expect(card.x + card.w).toBeLessThanOrEqual(d.w * 0.5 + 1);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.y + card.h).toBeLessThanOrEqual(dock.y + 0.5);
    expect(overlaps(card, await need(page, '#btn-menu'))).toBe(false);
    expect(await smallTargets(page)).toEqual([]);
    await ctx.close();
  });
});

// ---------------------------------------------------------------------------- the tutorial on a phone

for (const d of PHONES) {
  test.describe(`${d.name} tutorial`, () => {
    test('the tracker is a pill, the bubble stays in the safe area and the ring points at the dock tool', async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
      const { ctx, page } = await device(browser, browserName, d, { lang: 'sk' });
      await page.goto('/?scenario=tutorial-meadow&seed=1&tutorial=meadow&step=m3&hintScale=30');
      await expect(page.locator('#mission')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.hint')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('.coach-ring')).toBeVisible();
      const inside = (b: Box): boolean =>
        b.x >= -0.5 && b.y >= -0.5 && b.x + b.w <= d.w + 0.5 && b.y + b.h <= d.h + 0.5;
      const hint = await need(page, '.hint');
      const dock = await need(page, '.dock');
      const ring = await need(page, '.coach-ring');
      const brush = await need(page, '#dock-tool-brush');
      expect(inside(hint)).toBe(true);
      expect(hint.y + hint.h).toBeLessThanOrEqual(dock.y + 0.5);
      if (d.band === 'L' && d.w < 600) {
        // a short and narrow screen: the tip strip above the two-row dock reaches the top of the
        // free area, so the folded tracker steps aside while the tip shows (2026-12 pass)
        await expect(page.locator('#mission')).toBeHidden();
      } else {
        const mission = await need(page, '#mission');
        expect(inside(mission)).toBe(true);
        expect(mission.h).toBeLessThanOrEqual(64); // folded to its head
        expect(overlaps(hint, mission)).toBe(false);
      }
      // the ring is a ring around the dock tool, drawn outside it
      expect(ring.x).toBeLessThanOrEqual(brush.x);
      expect(ring.y).toBeLessThanOrEqual(brush.y);
      expect(ring.x + ring.w).toBeGreaterThanOrEqual(brush.x + brush.w);
      expect(overlaps(hint, brush)).toBe(false);
      expect(await noHScroll(page)).toBe(true);
      await ctx.close();
    });
  });
}

test.describe('tutorial wording on a phone', () => {
  test('a step names the dock and Layers, not the Tools panel or a key', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    const { ctx, page } = await device(browser, browserName, { w: 390, h: 844 }, { lang: 'en' });
    await page.goto('/?scenario=tutorial-meadow&seed=1&tutorial=meadow&step=m5&hintScale=30');
    await expect(page.locator('#mission')).toBeVisible({ timeout: 20_000 });
    const hint = page.locator('.hint');
    await expect(hint).toBeVisible({ timeout: 30_000 });
    await expect(hint).toContainText('Tap Layers');
    await expect(hint).not.toContainText(/Press 1|Pheromones/);
    await expect(page.locator('#btn-layers')).toBeVisible();
    await ctx.close();
  });
});

test.describe('tutorial card (S7)', () => {
  const MEADOW = '/?scenario=tutorial-meadow&seed=1&tutorial=meadow';

  test('390 wide: the first goal is shown, then the card folds by itself', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    const { ctx, page } = await device(browser, browserName, { w: 390, h: 844 }, { lang: 'en' });
    await page.goto(MEADOW);
    await expect(page.locator('#mission')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#mission-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#mission-goal')).toBeVisible();
    await expect(page.locator('#mission-toggle')).toHaveAttribute('aria-expanded', 'false', {
      timeout: 15_000,
    });
    await ctx.close();
  });

  test('568x320: the expanded card ends above the dock, its buttons scroll into reach', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    const { ctx, page } = await device(browser, browserName, { w: 568, h: 320 }, { lang: 'en' });
    await page.goto(MEADOW);
    await expect(page.locator('#mission')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#mission-toggle')).toHaveAttribute('aria-expanded', 'true');
    const dock = await need(page, '.dock');
    const mission = await need(page, '#mission');
    expect(mission.y + mission.h).toBeLessThanOrEqual(dock.y + 0.5);
    // scrolled to its end, the last control of the card is clear of the dock
    await page.locator('#mission').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.closest<HTMLElement>('#mission-slot')?.scrollTo(0, 99999);
    });
    const last = await need(page, '#tutorial-skip');
    expect(last.y + last.h).toBeLessThanOrEqual(dock.y + 0.5);
    // a scroll cue is drawn while the card scrolls
    const cue = await page
      .locator('#mission')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(cue).toContain('gradient');
    await ctx.close();
  });
});

test.describe('tutorial card on a laptop (S7)', () => {
  test('1366x768 duel step d2: the card folds off the fight', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/?scenario=tutorial-duel&seed=1&tutorial=duel&step=d2');
    await expect(page.locator('#mission')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#mission-toggle')).toHaveAttribute('aria-expanded', 'false', {
      timeout: 15_000,
    });
    const m = await need(page, '#mission');
    expect(m.h).toBeLessThanOrEqual(64);
  });
});

// ---------------------------------------------------------------------------- 2026-12 pass

/** Dock labels that are cut (an ellipsis) or run into a neighbour, and dock controls that overlap. */
async function dockDefects(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const els = [
      ...document.querySelectorAll<HTMLElement>('.dock-row button, .dock-row .clock'),
    ].filter((e) => e.getBoundingClientRect().width > 0);
    for (const el of els) {
      if (el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${el.id || el.className}`);
    }
    for (let i = 0; i < els.length; i++)
      for (let j = i + 1; j < els.length; j++) {
        const a = (els[i] as HTMLElement).getBoundingClientRect();
        const b = (els[j] as HTMLElement).getBoundingClientRect();
        if (
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5
        )
          out.push(`overlap: ${els[i]?.id} / ${els[j]?.id || els[j]?.className}`);
      }
    return out;
  });
}

test.describe('the dock holds four tools and the time row (2026-12 pass)', () => {
  const SIZES = [
    { name: '320x640', w: 320, h: 640, rows: 2 },
    { name: '360x640', w: 360, h: 640, rows: 2 },
    { name: '390x844', w: 390, h: 844, rows: 2 },
    { name: '568x320', w: 568, h: 320, rows: 2 },
    { name: '667x375', w: 667, h: 375, rows: 2 },
    { name: '844x390', w: 844, h: 390, rows: 1 },
  ] as const;
  for (const d of SIZES)
    for (const lang of ['en', 'sk'] as const)
      test(`${d.name} ${lang}: in the nest view no label is cut, nothing overlaps, the clock is on screen`, async ({
        browser,
        browserName,
      }) => {
        test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
        const { ctx, page } = await device(browser, browserName, d, { lang });
        await ready(page, '/?scenario=stub:v4');
        await page.locator('#btn-view-toggle').click();
        await expect(page.locator('#dock-tool-blueprint')).toBeVisible({ timeout: 20_000 });
        await pauseSim(page);
        expect(await dockDefects(page)).toEqual([]);
        expect(await outsideViewport(page)).toEqual([]);
        expect(await smallTargets(page)).toEqual([]);
        expect(await noHScroll(page)).toBe(true);
        const clock = await need(page, '.dock .clock');
        expect(clock.x).toBeGreaterThanOrEqual(0);
        expect(clock.x + clock.w).toBeLessThanOrEqual(d.w + 0.5);
        expect(clock.y + clock.h).toBeLessThanOrEqual(d.h + 0.5);
        // one row of 48 px where it fits, two rows otherwise, never more
        const dock = await need(page, '.dock');
        expect(dock.h).toBeLessThanOrEqual(d.rows === 1 ? 72 : 128);
        expect(Math.abs((await cssPx(page, '--dock-h')) - dock.h)).toBeLessThanOrEqual(1);
        // neighbours keep their gap
        const tools = await page
          .locator('#dock-tools > button')
          .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
        for (let i = 1; i < tools.length; i++)
          expect(
            (tools[i] as DOMRect).left - (tools[i - 1] as DOMRect).right,
          ).toBeGreaterThanOrEqual(7.5);
        await ctx.close();
      });
});

test.describe('a tablet with a touch screen (2026-12 pass)', () => {
  test('768x1024 nest view: the work rows and the soil key are 44 px targets', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
    const { ctx, page } = await device(browser, browserName, { w: 768, h: 1024 });
    await ready(page, '/?scenario=stub:v4');
    await page.locator('#btn-view-toggle').click();
    await expect(page.locator('#work-task-0')).toBeVisible({ timeout: 20_000 });
    await pauseSim(page);
    expect(await smallTargets(page)).toEqual([]);
    for (const sel of ['#work-task-0', '#soil-legend > summary']) {
      const b = await need(page, sel);
      expect(b.h, sel).toBeGreaterThanOrEqual(44);
    }
    expect(await outsideViewport(page)).toEqual([]);
    await ctx.close();
  });
});

test.describe('the skip note and the zoom buttons (2026-12 pass)', () => {
  test.setTimeout(120_000);
  for (const d of [
    { w: 320, h: 640 },
    { w: 390, h: 844 },
    { w: 568, h: 320 },
    { w: 844, h: 390 },
  ]) {
    for (const lang of ['en', 'sk'] as const) {
      test(`${d.w}x${d.h} ${lang}: the note is on screen and on no button`, async ({
        browser,
        browserName,
      }) => {
        test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
        const { ctx, page } = await device(browser, browserName, d, { lang });
        await ready(page, '/?scenario=m2-founding&seed=5');
        const skip = page.locator('#btn-skip');
        test.skip((await skip.count()) === 0, 'this build has no Skip control');
        await pauseSim(page); // the queen keeps waiting for a site, so the skip is blocked
        await expect(skip).toHaveAttribute('aria-disabled', 'true');
        await skip.click({ force: true }); // aria-disabled: Playwright would wait for "enabled"
        await expect(page.locator('#skip-note')).toBeVisible();
        const hits = await page.evaluate(() => {
          const n = (document.getElementById('skip-note') as HTMLElement).getBoundingClientRect();
          const out: string[] = [];
          if (n.left < -0.5 || n.top < -0.5 || n.right > innerWidth + 0.5) out.push('note outside');
          for (const b of document.querySelectorAll<HTMLElement>(
            '.zoom-stack > button, .hud-top button, .dock-row button',
          )) {
            const r = b.getBoundingClientRect();
            if (r.width === 0) continue;
            if (
              n.left < r.right - 0.5 &&
              r.left < n.right - 0.5 &&
              n.top < r.bottom - 0.5 &&
              r.top < n.bottom - 0.5
            )
              out.push(b.id);
          }
          return out;
        });
        expect(hits).toEqual([]);
        expect(await outsideViewport(page)).toEqual([]);
        await ctx.close();
      });
    }
  }
});
