import { expect, test, type Page } from '@playwright/test';
import { FIXTURE_TICK_A, fixtureColonyPanel } from '../packages/protocol/src/index.ts';
import {
  STUB_V2_MODES,
  closeMenu,
  frame,
  info,
  openMenu,
  pauseSim,
  pixelsAt,
  tickOf,
  watchErrors,
} from './helpers.ts';

// The nest view (ADR-008 b, spec 11): a Tab, button or entrance-click switch of the main viewport
// between the surface (layer 0) and the colony's nest cross-section (layer 2 on the v2 stub).

interface NestInfo {
  viewLayer: number;
  zoom: number;
  centerX: number;
  centerY: number;
  drawnByClass: number[];
  nestLabels: string[];
  nestStore: number[];
  chamberPx: number[];
  portalPx: number[];
  entrancePx: number[];
}
const nest = (page: Page): Promise<NestInfo> => info(page) as unknown as Promise<NestInfo>;
const viewLayer = async (page: Page): Promise<number> => (await nest(page)).viewLayer;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const rect = async (page: Page, sel: string): Promise<Rect | null> =>
  (await page.locator(sel).count()) === 0 ? null : page.locator(sel).first().boundingBox();
const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Chamber colour and a zone tint over it, as the renderer blends them (alpha 0.3). */
const CHAMBER = 0x1c140b;
const blend = (color: number): number => {
  const ch = (c: number, sh: number): number =>
    Math.round(0.3 * ((c >> sh) & 255) + 0.7 * ((CHAMBER >> sh) & 255));
  return (ch(color, 16) << 16) | (ch(color, 8) << 8) | ch(color, 0);
};

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(FIXTURE_TICK_A);
  await expect(page.locator('#btn-view-toggle')).toBeVisible();
  await expect.poll(async () => (await info(page)).piles).toBe(2);
}

/** Colour of the canvas at nest point (x, y) cm; the canvas sits at the page origin. */
async function colorAtNest(page: Page, x: number, y: number): Promise<number> {
  const i = await nest(page);
  const px = (i.chamberPx[0] as number) + x * i.zoom;
  const py = (i.chamberPx[1] as number) + y * i.zoom;
  const png = await page.screenshot({
    animations: 'allow',
    caret: 'initial',
    clip: { x: Math.round(px) - 6, y: Math.round(py) - 6, width: 12, height: 12 },
  });
  return (await pixelsAt(page, png, [{ x: 6, y: 6 }], 12))[0] as number;
}

const nextFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

for (const { mode, url } of STUB_V2_MODES) {
  test.describe(`nest view on the v2 stub: ${mode}`, () => {
    test.beforeEach(async ({ page }) => {
      await ready(page, url);
    });

    test('the button switches surface and nest and names the view it leads to', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      const button = page.locator('#btn-view-toggle');
      await expect(button).toHaveText(/Nest/);
      expect(await viewLayer(page)).toBe(0);
      await button.click();
      await expect.poll(() => viewLayer(page)).toBe(2);
      await expect(button).toHaveText(/Surface/);
      await expect(button).toHaveAttribute('data-layer', '2');
      await expect(button).toHaveAttribute('aria-label', /surface/i);
      await button.click();
      await expect.poll(() => viewLayer(page)).toBe(0);
      await expect(button).toHaveText(/Nest/);
      expect(errors).toEqual([]);
    });

    test('N toggles the view; Tab never does, it moves focus (no keyboard trap)', async ({
      page,
    }) => {
      const canvas = page.locator('#view canvas');
      await canvas.focus();
      await page.keyboard.press('n');
      await expect.poll(() => viewLayer(page)).toBe(2);
      await page.keyboard.press('N');
      await expect.poll(() => viewLayer(page)).toBe(0);
      // Tab leaves the canvas and does not toggle; Shift+Tab goes back to it
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('CANVAS');
      expect(await viewLayer(page)).toBe(0);
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('CANVAS');
      expect(await viewLayer(page)).toBe(0);
      // with focus on a HUD button Tab is plain traversal
      await page.locator('#btn-tools-toggle').focus();
      await page.keyboard.press('Tab');
      expect(await viewLayer(page)).toBe(0);
    });

    test('Escape leaves the canvas for the controls, so Tab is no keyboard trap', async ({
      page,
    }) => {
      await page.locator('#view canvas').focus();
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('btn-tools-toggle');
      expect(await viewLayer(page)).toBe(0);
    });

    test('the canvas help and the button title name the N shortcut, not Tab', async ({ page }) => {
      const help = await page.locator('#view canvas').getAttribute('aria-describedby');
      await expect(page.locator(`#${help}`)).toContainText(/\bN\b/);
      await expect(page.locator('#btn-view-toggle')).toHaveAttribute('title', /\bN\b/);
      await expect(page.locator('#btn-view-toggle')).not.toHaveAttribute('title', /Tab/);
    });

    test('clicking the entrance on the surface enters the nest, the portal returns', async ({
      page,
    }) => {
      await pauseSim(page);
      const canvasBox = (await rect(page, '#view canvas')) as Rect;
      const [ex, ey] = (await nest(page)).entrancePx as [number, number];
      // a click far from the entrance does nothing
      await page.mouse.click(canvasBox.x + ex + 120, canvasBox.y + ey + 120);
      expect(await viewLayer(page)).toBe(0);
      await page.mouse.click(canvasBox.x + ex, canvasBox.y + ey);
      await expect.poll(() => viewLayer(page)).toBe(2);
      await expect(page.locator('#btn-view-toggle')).toHaveText(/Surface/);
      await nextFrames(page);
      const [px, py] = (await nest(page)).portalPx as [number, number];
      await page.mouse.click(canvasBox.x + px, canvasBox.y + py);
      await expect.poll(() => viewLayer(page)).toBe(0);
    });

    test('a drag across the entrance pans and does not switch the view', async ({ page }) => {
      await pauseSim(page);
      const canvasBox = (await rect(page, '#view canvas')) as Rect;
      await frame(page, 60, 100, 10); // the entrance at the view centre
      await nextFrames(page);
      const [ex, ey] = (await nest(page)).entrancePx as [number, number];
      const before = await nest(page);
      await page.mouse.move(canvasBox.x + ex, canvasBox.y + ey);
      await page.mouse.down();
      await page.mouse.move(canvasBox.x + ex + 40, canvasBox.y + ey + 30, { steps: 5 });
      await page.mouse.up();
      expect(await viewLayer(page)).toBe(0);
      const after = await nest(page);
      expect([after.centerX, after.centerY]).not.toEqual([before.centerX, before.centerY]);
    });

    test('the nest view draws the nest entities by class and hides the surface ones', async ({
      page,
    }) => {
      await pauseSim(page);
      // worker, queen, egg, larva, pupa, corpse
      await expect.poll(async () => (await nest(page)).drawnByClass).toEqual([8, 0, 0, 0, 0, 1]);
      await page.locator('#btn-view-toggle').click();
      await expect.poll(async () => (await nest(page)).drawnByClass).toEqual([9, 1, 4, 3, 2, 1]);
      await page.locator('#btn-view-toggle').click();
      await expect.poll(async () => (await nest(page)).drawnByClass).toEqual([8, 0, 0, 0, 0, 1]);
    });

    test('the nest view names its zones and shows the store levels from the colony panel', async ({
      page,
    }) => {
      await pauseSim(page);
      await page.locator('#btn-view-toggle').click();
      await expect
        .poll(async () => (await nest(page)).nestLabels)
        .toEqual(
          expect.arrayContaining(['Entry', 'Queen', 'Brood', 'Store', 'Sugar', 'Prey', 'Surface']),
        );
      const p = fixtureColonyPanel();
      const scale = (stock: number, target: number): number =>
        Math.min(1, stock / Math.max(2 * target, stock, 1));
      await expect
        .poll(async () => (await nest(page)).nestStore)
        .toEqual([
          expect.closeTo(scale(p.storeSugarUg ?? 0, p.targetSugarUg ?? 0), 2),
          expect.closeTo(scale(p.storePreyUg ?? 0, p.targetPreyUg ?? 0), 2),
        ]);
    });

    test('zones are tinted distinctly', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name === 'firefox', 'software GL has no WebGL in firefox here');
      await pauseSim(page);
      await page.locator('#btn-view-toggle').click();
      // a point near each zone's top-left corner that no sprite or text covers (fixture cm)
      const spots = [
        { name: 'entry', x: 10.5, y: 6.5, tint: 0xe69f00 },
        { name: 'queen', x: 33, y: 14.5, tint: 0xcc79a7 },
        { name: 'brood', x: 9, y: 27, tint: 0xf0e442 },
        { name: 'store', x: 36.5, y: 36, tint: 0x56b4e9 },
      ];
      const seen = new Set<number>();
      for (const s of spots) {
        await frame(page, s.x, s.y, 40);
        const c = await colorAtNest(page, s.x, s.y);
        const want = blend(s.tint);
        for (const sh of [16, 8, 0]) {
          expect(
            Math.abs((((c as number) >> sh) & 255) - ((want >> sh) & 255)),
            `${s.name} tint ${(c as number).toString(16)} vs ${want.toString(16)}`,
          ).toBeLessThanOrEqual(10);
        }
        seen.add(c as number);
      }
      expect(seen.size).toBe(4);
      // plain chamber floor between the zones
      await frame(page, 4, 40, 40);
      const floor = await colorAtNest(page, 4, 40);
      expect(Math.abs((floor >> 16) - (CHAMBER >> 16))).toBeLessThanOrEqual(6);
    });

    test('each layer keeps its camera and the nest is fitted on first entry', async ({ page }) => {
      await pauseSim(page);
      const fitted = (): Promise<boolean> =>
        page.evaluate(
          () =>
            (globalThis as unknown as { __formicarium: { renderer: { isFitted: boolean } } })
              .__formicarium.renderer.isFitted,
        );
      await frame(page, 120, 90, 9);
      const surface = await nest(page);
      expect(await fitted()).toBe(false);
      await page.locator('#btn-view-toggle').click();
      await expect.poll(() => viewLayer(page)).toBe(2);
      await nextFrames(page);
      expect(await fitted()).toBe(true);
      const chamber = (await nest(page)).chamberPx;
      expect(chamber).toHaveLength(4);
      const view = (await rect(page, '#view canvas')) as Rect;
      expect(chamber[0]).toBeGreaterThanOrEqual(0);
      expect(chamber[2] as number).toBeLessThanOrEqual(view.width);
      expect(chamber[3] as number).toBeLessThanOrEqual(view.height);
      // move around in the nest, leave, and come back
      await frame(page, 40, 30, 14);
      const inNest = await nest(page);
      await page.locator('#btn-view-toggle').click();
      await expect.poll(() => viewLayer(page)).toBe(0);
      await nextFrames(page);
      const back = await nest(page);
      expect(back.zoom).toBeCloseTo(surface.zoom, 3);
      expect([back.centerX, back.centerY]).toEqual([surface.centerX, surface.centerY]);
      await page.locator('#btn-view-toggle').click();
      await nextFrames(page);
      const again = await nest(page);
      expect(again.zoom).toBeCloseTo(inNest.zoom, 3);
      expect([again.centerX, again.centerY]).toEqual([inNest.centerX, inNest.centerY]);
    });

    test('the scale bar follows the layer', async ({ page }) => {
      await pauseSim(page);
      const label = (): Promise<string | null> =>
        page.locator('#scale-bar .scale-text').getAttribute('data-cm');
      const surface = await label();
      await page.locator('#btn-view-toggle').click();
      await expect.poll(() => viewLayer(page)).toBe(2);
      // the nest is fitted at about 10 px per cm: a 10 cm bar; the surface at 3.8 px/cm: 20 cm
      await expect.poll(label).not.toBe(surface);
      const zoom = (await nest(page)).zoom;
      const px = (await page.locator('#scale-bar .scale-line').boundingBox())?.width ?? 0;
      const cm = Number(await label());
      expect(Math.abs(px / zoom - cm) / cm).toBeLessThan(0.05);
    });

    test('toy tools: the brush is off in the nest view', async ({ page }) => {
      await pauseSim(page);
      await page.keyboard.press('b');
      await page.locator('#btn-view-toggle').click();
      await expect.poll(() => viewLayer(page)).toBe(2);
      const view = (await rect(page, '#view canvas')) as Rect;
      await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
      await page.mouse.down();
      await page.mouse.move(view.x + view.width / 2 + 60, view.y + view.height / 2, { steps: 4 });
      await page.mouse.up();
      await nextFrames(page);
      const brush = await page.evaluate(
        () =>
          (
            globalThis as unknown as {
              __formicarium: { stats: { brushIntents: number } };
            }
          ).__formicarium.stats.brushIntents,
      );
      expect(brush).toBe(0);
    });
  });
}

test.describe('toy scenarios have no nest view', () => {
  test('no button, and Tab on the canvas keeps moving focus', async ({ page }) => {
    await page.goto('/?scenario=stub:5000');
    await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(page.locator('#btn-reset-view')).toBeVisible();
    await expect(page.locator('#btn-view-toggle')).toHaveCount(0);
    await page.locator('#view canvas').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('CANVAS');
    expect(await viewLayer(page)).toBe(0);
  });

  test('the real trail-toy has none either', async ({ page }) => {
    await page.goto('/?scenario=trail-toy');
    await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(page.locator('#btn-view-toggle')).toHaveCount(0);
  });
});

for (const vp of [
  { name: '1024x600', width: 1024, height: 600 },
  // (phones: the nest switch is in the zoom stack, see mobile.spec.ts)
]) {
  test(`layout at ${vp.name}: the toggle, the nest view and the bars do not overlap`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await ready(page, '/?scenario=stub:v2');
    await pauseSim(page);
    const check = async (layer: number): Promise<void> => {
      await nextFrames(page);
      const bars = {
        toggle: await rect(page, '#btn-view-toggle'),
        view: await rect(page, '.view-bar'),
        time: await rect(page, '.time-bar'),
      };
      for (const [k, v] of Object.entries(bars)) expect(v, k).not.toBeNull();
      const { toggle, view, time } = bars as Record<keyof typeof bars, Rect>;
      expect(toggle.x).toBeGreaterThanOrEqual(0);
      expect(toggle.x + toggle.width).toBeLessThanOrEqual(vp.width);
      expect(toggle.y + toggle.height).toBeLessThanOrEqual(vp.height);
      expect(overlap(view, time), 'view bar over time bar').toBe(false);
      // the toggle sits inside the view bar and clashes with none of its other controls
      const others = await page.locator('.view-bar button:not(#btn-view-toggle)').all();
      for (const o of others) {
        const b = await o.boundingBox();
        if (b !== null) expect(overlap(toggle, b), 'toggle over a view bar button').toBe(false);
      }
      // the colony panel and the tool panel never sit on the bars
      for (const sel of ['.colony-panel', '.tool-panel', '.debug-readout']) {
        const b = await rect(page, sel);
        if (b === null) continue;
        expect(overlap(b, view), `${sel} over the view bar`).toBe(false);
        expect(overlap(b, time), `${sel} over the time bar`).toBe(false);
      }
      expect((await nest(page)).viewLayer).toBe(layer);
    };
    await check(0);
    await page.locator('#btn-view-toggle').click();
    await expect.poll(() => viewLayer(page)).toBe(2);
    await check(2);
    // the whole chamber is above the bars, inside the canvas and clear of every open panel
    const chamberClear = async (what: string): Promise<void> => {
      await nextFrames(page);
      await expect
        .poll(
          async () => {
            const c = (await nest(page)).chamberPx as [number, number, number, number];
            const box = { x: c[0], y: c[1], width: c[2] - c[0], height: c[3] - c[1] };
            const bar = (await rect(page, '.view-bar')) as Rect;
            const top = (await rect(page, '#hud-topbar')) as Rect;
            const bad: string[] = [];
            if (box.x < 0 || box.x + box.width > vp.width || box.y < 0) bad.push('outside canvas');
            if (box.y < top.y + top.height - 1) bad.push('under the top bar');
            if (box.y + box.height > bar.y) bad.push('under the view bar');
            for (const sel of ['.colony-drawer', '.tool-panel', '.debug-readout']) {
              const b = await rect(page, sel);
              if (b !== null && b.height > 80 && overlap(box, b)) bad.push(`under ${sel}`);
            }
            return bad;
          },
          { message: `chamber ${what}` },
        )
        .toEqual([]);
    };
    await chamberClear('with the default panels');
    if (vp.width >= 1024) {
      // the colony drawer opens on the right: the nest view makes room for it
      await page.locator('#btn-colony-toggle').click();
      await expect(page.locator('#colony-drawer')).toBeVisible();
      await chamberClear('with the colony drawer open');
      await openMenu(page);
      await page.locator('#menu-developer').click();
      await closeMenu(page);
      await chamberClear('with the colony and developer panels open');
    }
  });
}
