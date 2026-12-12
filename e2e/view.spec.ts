import { expect, test } from '@playwright/test';
import {
  STUB_MODES,
  countPixels,
  expectTickStill,
  settledTick,
  closeMenu,
  info,
  openMenu,
  screenToWorld,
  setZoom,
  stats,
  tickOf,
  viewShot,
  watchErrors,
} from './helpers.ts';

// The view and tool tests run on the stub backend (5,000 dots: deterministic density and
// instant fields); real.spec.ts covers the same pipelines with the real sim.
for (const { mode, url } of STUB_MODES) {
  test.describe(`view and tools (stub): ${mode}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(url);
      await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
      await expect.poll(async () => (await info(page)).piles).toBeGreaterThanOrEqual(2);
    });

    test('wheel zoom changes scale about the cursor', async ({ page }) => {
      const errors = watchErrors(page);
      const before = await info(page);
      const vp = page.viewportSize() ?? { width: 1280, height: 720 };
      const at = { x: vp.width / 2 + 40, y: vp.height / 2 - 30 };
      await page.mouse.move(at.x, at.y);
      const w0 = await screenToWorld(page, at.x, at.y);
      await page.mouse.wheel(0, -800);
      await expect.poll(async () => (await info(page)).zoom).toBeGreaterThan(before.zoom * 1.5);
      const w1 = await screenToWorld(page, at.x, at.y);
      expect(w1.x).toBeCloseTo(w0.x, 3);
      expect(w1.y).toBeCloseTo(w0.y, 3);
      // zooming out is clamped at "whole world fits"
      await page.mouse.wheel(0, 20_000);
      await expect.poll(async () => (await info(page)).zoom).toBeCloseTo(before.zoom, 3);
      expect(errors).toEqual([]);
    });

    test('right-drag, left-drag in pan mode and arrow keys pan the view', async ({ page }) => {
      await setZoom(page, 12);
      const c0 = await info(page);
      await page.mouse.move(400, 300);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(500, 340, { steps: 4 });
      await page.mouse.up({ button: 'right' });
      const c1 = await info(page);
      expect(c1.centerX).toBeCloseTo(c0.centerX - 100 / 12, 1);
      expect(c1.centerY).toBeCloseTo(c0.centerY - 40 / 12, 1);

      await page.mouse.move(400, 300);
      await page.mouse.down();
      await page.mouse.move(380, 300, { steps: 3 });
      await page.mouse.up();
      const c2 = await info(page);
      expect(c2.centerX).toBeGreaterThan(c1.centerX);

      await page.keyboard.down('ArrowRight');
      await expect.poll(async () => (await info(page)).centerX).toBeGreaterThan(c2.centerX + 1);
      await page.keyboard.up('ArrowRight');
      const c3 = await info(page);
      await page.keyboard.down('a');
      await expect.poll(async () => (await info(page)).centerX).toBeLessThan(c3.centerX - 1);
      await page.keyboard.up('a');
    });

    test('space + drag pans without toggling pause', async ({ page }) => {
      await setZoom(page, 12);
      const c0 = await info(page);
      await page.mouse.move(400, 300);
      await page.keyboard.down(' ');
      await page.mouse.down();
      await page.mouse.move(450, 300, { steps: 3 });
      await page.mouse.up();
      await page.keyboard.up(' ');
      expect((await info(page)).centerX).toBeLessThan(c0.centerX);
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'false');
    });

    test('level of detail follows zoom and ants stay drawn', async ({ page }) => {
      await setZoom(page, 0.001);
      await expect.poll(async () => (await info(page)).lod).toBe('far');
      expect(await countPixels(page, await viewShot(page), 'bright')).toBeGreaterThan(50);
      await setZoom(page, 5);
      await expect.poll(async () => (await info(page)).lod).toBe('mid');
      expect(await countPixels(page, await viewShot(page), 'bright')).toBeGreaterThan(50);
      await setZoom(page, 30);
      await expect.poll(async () => (await info(page)).lod).toBe('close');
      await expect.poll(async () => (await info(page)).drawn).toBeGreaterThan(0);
      expect((await info(page)).drawn).toBeLessThan(5000);
    });

    test('world objects: entrance and food piles that shrink', async ({ page }) => {
      const i0 = await info(page);
      expect(i0.entrances).toBe(1);
      expect(i0.piles).toBe(3);
      await page.locator('#btn-speed-10').click();
      await expect
        .poll(async () => (await info(page)).pileRadiiCm[0] as number, { timeout: 15_000 })
        .toBeLessThan(i0.pileRadiiCm[0] as number);
    });

    test('brush stroke sends intents, is acknowledged and shows in the overlay', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await page.keyboard.press('b');
      await expect(page.locator('#tool-brush')).toHaveAttribute('aria-pressed', 'true');
      await setZoom(page, 8);
      const before = await countPixels(page, await viewShot(page), 'yellow');
      await page.mouse.move(500, 300);
      await expect.poll(async () => (await info(page)).zoom).toBeGreaterThan(0);
      await page.mouse.down();
      await page.mouse.move(700, 340, { steps: 12 });
      await page.mouse.up();
      await expect.poll(async () => (await stats(page)).brushIntents).toBeGreaterThan(0);
      await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
      await expect
        .poll(async () => (await info(page)).overlayChunks, { timeout: 5000 })
        .toBeGreaterThan(0);
      await expect
        .poll(async () => countPixels(page, await viewShot(page), 'yellow'), {
          timeout: 20_000,
        })
        .toBeGreaterThan(before + 200);
      expect(errors).toEqual([]);
    });

    test('no-entry brush draws in its own colour; toggles hide and restore overlays', async ({
      page,
    }) => {
      await setZoom(page, 8);
      await page.locator('#tool-brush').click();
      await page.locator('#brush-noentry').click();
      await page.mouse.move(400, 250);
      await page.mouse.down();
      await page.mouse.move(600, 250, { steps: 10 });
      await page.mouse.up();
      await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
      await expect.poll(async () => (await info(page)).overlayChunks).toBeGreaterThan(0);
      await expect
        .poll(async () => countPixels(page, await viewShot(page), 'purple'), { timeout: 20_000 })
        .toBeGreaterThan(200);
      // hide with the button
      await page.locator('#overlay-4').click();
      await expect(page.locator('#overlay-4')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(async () => (await info(page)).overlayChunks).toBe(0);
      await expect
        .poll(async () => countPixels(page, await viewShot(page), 'purple'), { timeout: 20_000 })
        .toBeLessThan(50);
      // show again with key 3: the worker re-sends within a cadence
      await page.mouse.move(10, 10);
      await page.keyboard.press('3');
      await expect(page.locator('#overlay-4')).toHaveAttribute('aria-pressed', 'true');
      await expect
        .poll(async () => (await info(page)).overlayChunks, { timeout: 5000 })
        .toBeGreaterThan(0);
    });

    test('brush ring and sliders', async ({ page }) => {
      await page.locator('#tool-brush').click();
      await page.locator('#brush-size').fill('9');
      await expect(page.locator('output[for="brush-size"]')).toHaveText('9');
      await page.locator('#brush-strength').fill('200');
      await expect(page.locator('output[for="brush-strength"]')).toHaveText('200');
      await page.locator('#brush-size').focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('output[for="brush-size"]')).toHaveText('10');
    });

    test('focus intents are throttled', async ({ page }) => {
      const s0 = (await stats(page)).focusIntents;
      expect(s0).toBeGreaterThanOrEqual(1); // initial viewport
      await setZoom(page, 20);
      for (let i = 0; i < 6; i++) {
        const x = (await info(page)).centerX;
        await page.keyboard.down('ArrowRight');
        await expect.poll(async () => (await info(page)).centerX).toBeGreaterThan(x);
        await page.keyboard.up('ArrowRight');
      }
      const s1 = (await stats(page)).focusIntents;
      expect(s1 - s0).toBeLessThanOrEqual(3);
    });

    test('time bar by mouse and keyboard', async ({ page }) => {
      await expect(page.locator('#clock-day')).toContainText('Day 1');
      await page.locator('#btn-speed-3').click();
      await expect(page.locator('#btn-speed-3')).toHaveAttribute('aria-pressed', 'true');
      // keyboard: focus a speed button and activate with Enter
      await page.locator('#btn-speed-10').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#btn-speed-10')).toHaveAttribute('aria-pressed', 'true');
      // Space on the canvas toggles pause (button not focused)
      await page.locator('#btn-speed-10').evaluate((el) => (el as HTMLElement).blur());
      await page.keyboard.press(' ');
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
      const t = await settledTick(page);
      await expectTickStill(page, 800);
      await page.keyboard.press(' ');
      await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(() => tickOf(page), { timeout: 5000 }).toBeGreaterThan(t + 2);
    });

    test('the developer panel is hidden until the menu shows it; it collapses; tools collapse', async ({
      page,
    }) => {
      const body = page.locator('#debug-body');
      await expect(page.locator('#debug-readout')).toBeHidden();
      await openMenu(page);
      await page.locator('#menu-developer').click();
      await expect(page.locator('#menu-developer')).toHaveAttribute('aria-pressed', 'true');
      await closeMenu(page);
      await expect(page.locator('#debug-readout')).toBeVisible();
      await expect(body).toBeVisible(); // switching it on expands it
      await expect(page.locator('#hud-skipped')).toBeVisible();
      await page.locator('#btn-debug-toggle').click();
      await expect(body).toBeHidden();
      await page.locator('#btn-debug-toggle').click();
      await expect(body).toBeVisible();
      await page.locator('#btn-tools-toggle').click();
      await expect(page.locator('#tool-panel-body')).toBeHidden();
    });
  });
}

test.describe('layout', () => {
  for (const vp of [
    { w: 1024, h: 600 },
    { w: 1180, h: 820 },
    { w: 2560, h: 1440 },
  ]) {
    test(`panels fit and do not overlap at ${vp.w}x${vp.h}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto('/');
      await expect(page.locator('#hud-bridge')).not.toHaveAttribute('data-value', '-');
      await page.locator('#tool-brush').click();
      await openMenu(page);
      await page.locator('#menu-developer').click(); // shows the panel, expanded
      await closeMenu(page);
      const box = async (sel: string) => {
        const b = await page.locator(sel).boundingBox();
        if (!b) throw new Error(`no box for ${sel}`);
        return b;
      };
      const bar = await box('#hud-topbar');
      const dock = await box('.dock');
      const tools = await box('.tool-panel');
      const debug = await box('.debug-readout');
      for (const b of [bar, dock, tools, debug]) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(vp.w);
        expect(b.y + b.height).toBeLessThanOrEqual(vp.h);
      }
      expect(tools.x + tools.width).toBeLessThanOrEqual(debug.x + 1);
      // nothing floats over the top bar, and the panels end above the dock
      expect(tools.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
      expect(debug.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
      expect(tools.y + tools.height).toBeLessThanOrEqual(dock.y + 1);
      expect(debug.y + debug.height).toBeLessThanOrEqual(dock.y + 1);
    });
  }

  test('touch targets are at least 44 px on a coarse pointer', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'coarse pointer emulation is chromium only');
    const ctx = await browser.newContext({
      viewport: { width: 1180, height: 820 },
      hasTouch: true,
      isMobile: true,
    });
    await ctx.addInitScript(() => localStorage.setItem('formicarium.view.v1', '2d')); // flat view
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('#btn-pause')).toBeVisible();
    await page.locator('#tool-brush').tap();
    for (const sel of ['button:visible', 'input[type=range]:visible']) {
      const boxes = await page.locator(sel).evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect();
          return { id: e.id, w: r.width, h: r.height };
        }),
      );
      for (const b of boxes) {
        expect(b.h, `${b.id} height`).toBeGreaterThanOrEqual(44);
        expect(b.w, `${b.id} width`).toBeGreaterThanOrEqual(44);
      }
    }
    await ctx.close();
  });
});
