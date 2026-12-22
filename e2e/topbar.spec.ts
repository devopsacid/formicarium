import { expect, test, type Page } from '@playwright/test';
import {
  STUB_V2_MODES,
  closeMenu,
  fillWorld,
  freeRect,
  info,
  openMenu,
  openSaves,
  openWorld,
  recordToasts,
  startWorld,
  tickOf,
  watchErrors,
} from './helpers.ts';

// UX-F structure: the top bar in normal flow, the "..." menu, the World dialog, a fit that uses
// the free area, Tab that moves focus, the developer panel behind ?debug=1, and geometry at the
// sizes the owner uses.

const V2 = STUB_V2_MODES[0].url;
const WIDTHS = [
  { w: 600, h: 700 },
  { w: 768, h: 800 },
  { w: 1024, h: 600 },
  { w: 1280, h: 800 },
  { w: 1366, h: 768 },
  { w: 1920, h: 1080 },
] as const;

// The top bar, the menu and the fit do not depend on the simulation, so they run on the v2 stub
// (fixture colony, no data parse, no engine bundle in the worker): the real worker needs several
// seconds more to reach tick 1 on a loaded host. Only the tests that start another world and
// reload (the autosave before it is the real sim's) name the real scenario.
const REAL = '/?scenario=trail-toy';

async function ready(page: Page, url: string = V2): Promise<void> {
  await page.goto(url);
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const boxOf = async (page: Page, sel: string): Promise<Box | null> => {
  const loc = page.locator(sel).first();
  if (!(await loc.isVisible())) return null;
  const b = await loc.boundingBox();
  return b === null ? null : { x: b.x, y: b.y, w: b.width, h: b.height };
};

/**
 * The boxes of the first element of each selector (null: absent or not visible) in ONE round trip.
 * `boxOf` costs two: a call to the page waits for a turn of its main thread, and at 1920x1080 on
 * software GL a turn is a whole frame (0.5 s and more on a loaded host), so the geometry test below
 * with its 130 calls ran past its 90 s. Visible is what Playwright means: a box with an area and
 * not `visibility: hidden`.
 */
const boxesOf = (page: Page, sels: readonly string[]): Promise<(Box | null)[]> =>
  page.evaluate((list) => {
    return list.map((sel) => {
      const el = document.querySelector(sel);
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden')
        return null;
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
  }, sels);

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

test.describe('the "..." menu', () => {
  test('is a disclosure button: opens on click, lists every item, Escape closes it and returns focus', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await ready(page);
    const button = page.locator('#btn-menu');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(button).toHaveAttribute('aria-controls', 'app-menu-panel');
    for (const id of [
      'menu-saves',
      'menu-world',
      'language-switch',
      'theme-switch',
      'menu-scale-100',
      'menu-help',
      'menu-developer',
    ])
      await expect(page.locator(`#${id}`), id).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('keyboard: Enter opens with focus inside, arrows move, Tab leaves and closes it', async ({
    page,
  }) => {
    await ready(page);
    await page.locator('#btn-menu').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#menu-saves')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#menu-world')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#menu-saves')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('#menu-developer')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.locator('#menu-saves')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#btn-menu')).toBeFocused();
    // opened again, then tabbed out past the last item: it closes
    await page.keyboard.press('Enter');
    await expect(page.locator('#menu-saves')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('#menu-developer')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
  });

  test('a click outside closes it, an item that opens a dialog closes it too', async ({ page }) => {
    await ready(page);
    await openMenu(page);
    await page.mouse.click(640, 400);
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
    await openMenu(page);
    await page.locator('#menu-help').click();
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
    await expect(page.locator('#help-dialog')).toBeVisible();
    await expect(page.locator('#help-title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#help-dialog')).toHaveCount(0);
    await expect(page.locator('#btn-menu')).toBeFocused();
  });

  test('UI scale is applied as --ui-scale and remembered', async ({ page }) => {
    await ready(page);
    const scale = (): Promise<string> =>
      page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-scale'));
    expect(await scale()).toBe('1');
    await openMenu(page);
    await page.locator('#menu-scale-125').click();
    await expect(page.locator('#menu-scale-125')).toHaveAttribute('aria-pressed', 'true');
    expect(await scale()).toBe('1.25');
    expect(await page.evaluate(() => localStorage.getItem('formicarium.uiScale.v1'))).toBe('125');
    await page.reload();
    await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
    expect(await scale()).toBe('1.25');
    await openMenu(page);
    await expect(page.locator('#menu-scale-125')).toHaveAttribute('aria-pressed', 'true');
  });

  test('Saves is in the menu, F5 and F9 still work, and the fixed Saves button is gone', async ({
    page,
  }) => {
    await ready(page);
    await expect(page.locator('#btn-saves')).toHaveCount(0);
    await expect(page.locator('.saves-launcher')).toHaveCount(0);
    await openSaves(page);
    await expect(page.locator('#saves-h-auto')).toBeVisible();
    await expect(page.locator('#saves-h-quick')).toBeVisible();
    await expect(page.locator('#saves-h-slots')).toBeVisible();
    // twelve identical "Empty" rows are gone: only the quicksave row is listed while nothing is saved
    await expect(page.locator('.saves-row')).toHaveCount(1);
    await expect(page.locator('#saves-new-slot')).toBeVisible();
    // import, autosave and the log are reachable without scrolling
    for (const id of ['saves-import', 'saves-autosave', 'saves-export-log'])
      await expect(page.locator(`#${id}`)).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.locator('#btn-menu')).toBeFocused();
  });
});

test.describe('World dialog', () => {
  test('replaces the World fieldset of the tools: cards, Advanced seed and ants, Start', async ({
    page,
  }) => {
    await ready(page, '/'); // the default world
    await page.locator('#tool-brush').click();
    await expect(page.locator('.tool-panel #world-seed')).toHaveCount(0);
    await expect(page.locator('.tool-panel #btn-new-world')).toHaveCount(0);
    await openWorld(page);
    await expect(page.locator('#world-title')).toBeFocused();
    const cards = page.locator('.world-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(3);
    // a bare URL starts in the default world, env-garden; the toy is listed but not current
    await expect(page.locator('.world-card[data-scenario="env-garden"]')).toHaveAttribute(
      'data-current',
      'true',
    );
    await expect(page.locator('.world-card[data-scenario="trail-toy"]')).toHaveAttribute(
      'data-current',
      'false',
    );
    // every card has a title, a description and a tag
    for (const c of await cards.all()) {
      await expect(c.locator('.world-card-title')).not.toBeEmpty();
      await expect(c.locator('.world-card-desc')).not.toBeEmpty();
      await expect(c.locator('.world-tag').first()).toBeVisible();
    }
    // seed and ants are folded under Advanced
    await expect(page.locator('#world-seed')).toBeHidden();
    await page.locator('.world-advanced summary').click();
    await expect(page.locator('#world-seed')).toBeVisible();
    await expect(page.locator('#world-ants')).toBeVisible();
  });

  test('Start loads the chosen scenario, seed and ants; invalid values disable it', async ({
    page,
  }) => {
    const toasts = await recordToasts(page);
    await ready(page, REAL);
    await fillWorld(page, { scenario: 'two-sources', seed: '42', ants: '20001' });
    await expect(page.locator('#btn-new-world')).toBeDisabled();
    await expect(page.locator('#world-invalid')).toBeVisible();
    await page.locator('#world-ants').fill('300');
    await expect(page.locator('#btn-new-world')).toBeEnabled();
    await page.locator('#btn-new-world').click();
    await expect(page).toHaveURL(/scenario=two-sources/);
    // the player was told before the reload (seen by the recorder: the toast is short-lived)
    expect(toasts).toContain('Starting a new world…');
    await expect(page).toHaveURL(/seed=42/);
    await expect(page).toHaveURL(/ants=300/);
  });

  test('Escape and Close dismiss it, Tab stays inside, focus returns to the menu button', async ({
    page,
  }) => {
    await ready(page);
    await openWorld(page);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#world-dialog'))).toBe(
        true,
      );
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#world-dialog')).toHaveCount(0);
    await expect(page.locator('#btn-menu')).toBeFocused();
    await openWorld(page);
    await page.locator('#world-close').click();
    await expect(page.locator('#world-dialog')).toHaveCount(0);
    // game shortcuts do not fire behind the dialog
    await openWorld(page);
    await page.keyboard.press('b');
    await expect(page.locator('#tool-brush')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Fit uses the free area', () => {
  /** Where the world's edges are on the screen, from the renderer's own inverse mapping. */
  const worldOnScreen = (page: Page) =>
    page.evaluate(() => {
      const g = globalThis as unknown as {
        __formicarium: {
          renderer: { screenToWorld(x: number, y: number): { x: number; y: number } };
          client: { world: { widthPu: number; heightPu: number } };
        };
      };
      const { renderer, client } = g.__formicarium;
      const w = client.world as { widthPu: number; heightPu: number };
      const W = w.widthPu / 256;
      const H = w.heightPu / 256;
      return {
        W,
        H,
        a: renderer.screenToWorld(0, 0),
        b: renderer.screenToWorld(innerWidth, innerHeight),
      };
    });

  for (const vp of [
    { w: 1366, h: 768 },
    { w: 1920, h: 1080 },
  ]) {
    test(`at ${vp.w}x${vp.h} the whole world sits inside the free rectangle`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await ready(page);
      await expect.poll(async () => (await freeRect(page)).y0).toBeGreaterThan(20); // top bar published
      const free = await freeRect(page);
      expect(free.y1).toBeLessThan(vp.h - 20); // the dock is subtracted
      await page.locator('#btn-reset-view').click();
      const zoom = (await info(page)).zoom;
      const w = await worldOnScreen(page);
      // world rectangle on the screen
      const left = -w.a.x * zoom;
      const top = -w.a.y * zoom;
      const right = left + w.W * zoom;
      const bottom = top + w.H * zoom;
      const eps = 1.5;
      expect(left).toBeGreaterThanOrEqual(free.x0 - eps);
      expect(top).toBeGreaterThanOrEqual(free.y0 - eps);
      expect(right).toBeLessThanOrEqual(free.x1 + eps);
      expect(bottom).toBeLessThanOrEqual(free.y1 + eps);
      // and it is as big as it can be: one axis fills the free rectangle
      const fillsW = right - left >= free.x1 - free.x0 - 2;
      const fillsH = bottom - top >= free.y1 - free.y0 - 2;
      expect(fillsW || fillsH).toBe(true);
    });
  }

  test('an open colony drawer takes its room from the fit, and closing it gives it back', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await ready(page, V2);
    await expect(page.locator('#btn-colony-toggle')).toBeVisible({ timeout: 15_000 });
    await page.locator('#btn-reset-view').click();
    const closed = await freeRect(page);
    const zoomClosed = (await info(page)).zoom;
    await page.locator('#btn-colony-toggle').click();
    await expect(page.locator('#colony-body')).toBeVisible();
    await expect.poll(async () => (await freeRect(page)).x1).toBeLessThan(closed.x1 - 200);
    const open = await freeRect(page);
    // a fitted view stays fitted: it shrank to the new free rectangle
    await expect.poll(async () => (await info(page)).zoom).toBeLessThan(zoomClosed * 0.999);
    const zoomOpen = (await info(page)).zoom;
    expect(zoomOpen * 1).toBeLessThanOrEqual(zoomClosed);
    await page.locator('#btn-colony-toggle').click();
    await expect.poll(async () => (await freeRect(page)).x1).toBeCloseTo(closed.x1, 0);
    await expect.poll(async () => (await info(page)).zoom).toBeCloseTo(zoomClosed, 3);
    expect(open.x1).toBeLessThan(closed.x1);
  });

  test('keyboard zoom is anchored at the middle of the free area', async ({ page }) => {
    await ready(page);
    const cx = await page.evaluate(() => {
      const g = globalThis as unknown as {
        __formicarium: { renderer: { viewCentre: { x: number; y: number } } };
      };
      return g.__formicarium.renderer.viewCentre;
    });
    const free = await freeRect(page);
    expect(cx.x).toBeCloseTo((free.x0 + free.x1) / 2, 0);
    expect(cx.y).toBeCloseTo((free.y0 + free.y1) / 2, 0);
  });
});

test.describe('Tab', () => {
  test('moves focus off the canvas and never switches the view', async ({ page }) => {
    await ready(page, V2);
    await expect(page.locator('#btn-view-toggle')).toBeVisible({ timeout: 15_000 });
    await page.locator('#view canvas').focus();
    const layer = (): Promise<number> => info(page).then((i) => i.viewLayer);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('CANVAS');
    expect(await layer()).toBe(0);
    // thirty more presses walk through the page and never get stuck on the canvas
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      seen.add(
        await page.evaluate(
          () => document.activeElement?.id || document.activeElement?.tagName || '',
        ),
      );
    }
    expect(seen.size).toBeGreaterThan(8);
    expect(await layer()).toBe(0);
    // N still does it
    await page.locator('#view canvas').focus();
    await page.keyboard.press('n');
    await expect.poll(layer).not.toBe(0);
  });
});

test.describe('developer panel', () => {
  test('is hidden by default and shown, expanded, by ?debug=1', async ({ page }) => {
    await ready(page);
    await expect(page.locator('#debug-readout')).toBeHidden();
    await expect(page.locator('#btn-debug-toggle')).toBeHidden();
    await ready(page, `${V2}&debug=1`);
    await expect(page.locator('#debug-readout')).toBeVisible();
    await expect(page.locator('#debug-body')).toBeVisible();
    await expect(page.locator('#hud-tick')).toBeVisible();
    // the menu item shows the same state and can hide it again
    await openMenu(page);
    await expect(page.locator('#menu-developer')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#menu-developer').click();
    await expect(page.locator('#debug-readout')).toBeHidden();
    await closeMenu(page);
  });

  test('a new world keeps ?debug=1', async ({ page }) => {
    await ready(page, '/?debug=1');
    await startWorld(page, { seed: '3' });
    await expect(page).toHaveURL(/debug=1/);
    await expect(page).toHaveURL(/seed=3/);
  });
});

test.describe('top bar geometry', () => {
  for (const vp of WIDTHS) {
    test(`${vp.w}x${vp.h}: in flow above everything, nothing overlaps it, tab order follows the screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await ready(page, V2);
      await expect(page.locator('#btn-colony-toggle')).toBeVisible({ timeout: 15_000 });
      const partSels = ['.time-bar', '#btn-menu', '.hud-status'];
      const [bar, ...partBoxes] = (await boxesOf(page, ['#hud-topbar', ...partSels])) as [
        Box,
        ...(Box | null)[],
      ];
      expect(bar).not.toBeNull();
      expect(bar.y).toBeLessThanOrEqual(2);
      expect(bar.x).toBeGreaterThanOrEqual(0);
      expect(bar.x + bar.w).toBeLessThanOrEqual(vp.w + 1);
      // the controls inside the bar are on screen and do not overlap each other
      const parts: Box[] = [];
      for (const [i, sel] of partSels.entries()) {
        const b = partBoxes[i] ?? null;
        if (b === null) continue;
        expect(b.x, sel).toBeGreaterThanOrEqual(-1);
        expect(b.x + b.w, sel).toBeLessThanOrEqual(vp.w + 1);
        parts.push(b);
      }
      expect(parts.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++)
          expect(overlaps(parts[i] as Box, parts[j] as Box), `bar parts ${i} and ${j}`).toBe(false);
      // panels and cards start under it
      await page.locator('#btn-colony-toggle').click();
      const under = [
        '.tool-panel',
        '#colony-drawer',
        '.mission-slot > *',
        '#problem',
        '#intro-card',
        '.dock',
      ];
      for (const [i, b] of (await boxesOf(page, under)).entries()) {
        if (b === null) continue;
        expect(overlaps(bar, b), `${under[i]} overlaps the top bar`).toBe(false);
      }
      // the menu opens downward from the bar, over nothing the bar owns
      await openMenu(page);
      const [panel, trigger] = (await boxesOf(page, ['#app-menu-panel', '#btn-menu'])) as [
        Box,
        Box,
      ];
      expect(panel.y).toBeGreaterThanOrEqual(trigger.y + trigger.h);
      expect(panel.x + panel.w).toBeLessThanOrEqual(vp.w + 1);
      expect(panel.y + panel.h).toBeLessThanOrEqual(vp.h + 1);
      await closeMenu(page);
      // Tab order: top bar (left to right), tools, colony, then the dock
      await page.locator('#view canvas').focus();
      // the page records the focus order itself: one call per key, not two
      await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { __tabOrder: string[] }).__tabOrder = seen;
        document.addEventListener('focusin', () => seen.push(document.activeElement?.id ?? ''));
      });
      const tabOrder = (): Promise<string[]> =>
        page.evaluate(() => (window as unknown as { __tabOrder: string[] }).__tabOrder.slice());
      let order: string[] = [];
      for (let i = 0; i < 40 && !order.includes('btn-reset-view'); i++) {
        await page.keyboard.press('Tab');
        // the record is read every 8 keys; the keys after the target are cut off below
        if (i % 8 === 7) order = await tabOrder();
      }
      order = await tabOrder();
      order = order.slice(0, order.indexOf('btn-reset-view') + 1 || order.length);
      const ix = (id: string): number => order.indexOf(id);
      expect(ix('btn-pause')).toBeGreaterThanOrEqual(0);
      expect(ix('btn-pause')).toBeLessThan(ix('btn-speed-10'));
      expect(ix('btn-speed-10')).toBeLessThan(ix('btn-menu'));
      expect(ix('btn-menu')).toBeLessThan(ix('btn-tools-toggle'));
      expect(ix('btn-tools-toggle')).toBeLessThan(ix('btn-colony-toggle'));
      expect(ix('btn-colony-toggle')).toBeLessThan(ix('overlay-0'));
      // top bar controls read left to right
      const barIds = order.slice(ix('btn-pause'), ix('btn-menu') + 1);
      const xs: number[] = [];
      for (const b of await boxesOf(
        page,
        barIds.map((id) => `#${id}`),
      ))
        if (b !== null) xs.push(b.x);
      for (let i = 1; i < xs.length; i++)
        expect(xs[i] as number, `bar control ${i} is right of ${i - 1}`).toBeGreaterThanOrEqual(
          (xs[i - 1] as number) - 1,
        );
    });
  }

  test.describe('first run', () => {
    // 3D is the default view; these specs are written for the flat view
    test.use({
      storageState: {
        cookies: [],
        origins: [
          {
            origin: `http://localhost:${process.env['E2E_PORT'] ?? 4173}`,
            localStorage: [{ name: 'formicarium.view.v1', value: '2d' }],
          },
        ],
      },
    });
    test('the welcome card sits under the top bar at every size', async ({ page }) => {
      for (const vp of WIDTHS) {
        await page.setViewportSize({ width: vp.w, height: vp.h });
        await ready(page);
        await expect(page.locator('#intro-card')).toBeVisible();
        const bar = (await boxOf(page, '#hud-topbar')) as Box;
        const card = (await boxOf(page, '#intro-card')) as Box;
        expect(overlaps(bar, card), `${vp.w}x${vp.h}`).toBe(false);
        // the tutorial is the first button, "Just explore" the quiet second one
        await expect(page.locator('#btn-intro-tutorial')).toBeVisible();
        await expect(page.locator('#btn-intro-dismiss')).toHaveText('Just explore');
      }
    });
  });

  test('the unknown-scenario card sits under the top bar and offers two actions', async ({
    page,
  }) => {
    for (const vp of WIDTHS) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto('/?scenario=nope');
      const bar = (await boxOf(page, '#hud-topbar')) as Box;
      const card = (await boxOf(page, '#problem')) as Box;
      expect(overlaps(bar, card), `${vp.w}x${vp.h}`).toBe(false);
      await expect(page.locator('#problem-default')).toBeVisible();
      await expect(page.locator('#problem-choose')).toBeVisible();
      await expect(page.locator('#btn-menu')).toBeVisible();
      // only the menu is left in the bar: the sim is not running
      await expect(page.locator('.time-bar')).toHaveCount(0);
    }
  });
});
