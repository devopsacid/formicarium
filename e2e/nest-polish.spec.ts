import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { watchErrors } from './helpers.ts';
import {
  boxOf,
  device,
  host,
  openColony,
  openNest,
  overlaps,
  settled,
  type Box,
} from './room-card-helpers.ts';

// Nest-detail polish: (1) in 3D, Enter on a room chip centres the room on the slice, inside the
// free view and not under the HUD; (4) the tools panel keeps its heading in view when the nest
// view's legend makes it scroll. Set POLISH_SHOTS=<dir> to also write screenshots.

const SHOTS = process.env['POLISH_SHOTS'];
const HUD = ['.tool-panel', '#hud-topbar', '.dock', '.colony-drawer', '#room-card'];

test.use({ actionTimeout: 20_000 });
test.setTimeout(240_000);

test.describe('3D centre on a room', () => {
  for (const scheme of ['dark', 'light'] as const) {
    test(`${scheme} 1280x800: Enter on a chip frames the room on the slice`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(
        browser,
        browserName,
        { w: 1280, h: 800, phone: false },
        scheme,
        '3d',
      );
      const errors = watchErrors(page);
      await openNest(page, '3d');
      await settled(page);
      const shown = await page
        .locator('.room-chip')
        .evaluateAll((els) =>
          (els as HTMLElement[])
            .filter((e) => !e.hidden && e.style.visibility !== 'hidden')
            .map((e) => ({ id: Number(e.dataset['room']), tag: Number(e.dataset['tag']) })),
        );
      const room = shown.find((c) => c.tag === 2) ?? shown[0];
      expect(room, 'no chip on screen').toBeDefined();
      const id = (room as { id: number }).id;
      await page.locator(`.room-chip[data-room="${id}"]`).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#room-card')).toBeVisible({ timeout: 30_000 });
      // the card changes the free area after the camera was sent: the centring follows it
      await page.waitForTimeout(1800);
      const rects = await settled(page);
      const r = rects.find((x) => x.id === id);
      expect(r, 'the room is projected (the slice faces the camera)').toBeDefined();
      const box = r as Box;
      const ins = await host(page, (h) => h.viewInsets);
      // inside the free area of the view ...
      expect(box.x).toBeGreaterThanOrEqual(ins.left - 1);
      expect(box.y).toBeGreaterThanOrEqual(ins.top - 1);
      expect(box.x + box.w).toBeLessThanOrEqual(1280 - ins.right + 1);
      expect(box.y + box.h).toBeLessThanOrEqual(800 - ins.bottom + 1);
      // ... near its centre, and under no HUD panel
      const cx = ins.left + (1280 - ins.left - ins.right) / 2;
      const cy = ins.top + (800 - ins.top - ins.bottom) / 2;
      expect(Math.abs(box.x + box.w / 2 - cx)).toBeLessThan(40);
      expect(Math.abs(box.y + box.h / 2 - cy)).toBeLessThan(40);
      for (const sel of HUD) {
        const b = await boxOf(page, sel);
        if (b !== null) expect(overlaps(box, b), `${sel} covers the room`).toBe(false);
      }
      if (SHOTS !== undefined) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/centre-3d-${scheme}-${browserName}.png` });
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
});

test.describe('tools panel heading', () => {
  for (const scheme of ['dark', 'light'] as const) {
    for (const size of [
      { name: '1280x800', w: 1280, h: 800 },
      { name: '1280x720', w: 1280, h: 720 },
    ]) {
      test(`${scheme} ${size.name}: the heading stays visible in the nest view`, async ({
        browser,
        browserName,
      }) => {
        test.skip(browserName === 'firefox', 'no WebGL on this host');
        const { ctx, page } = await device(
          browser,
          browserName,
          { ...size, phone: false },
          scheme,
          '2d',
        );
        await openNest(page, '2d');
        const panel = page.locator('.tool-panel');
        const head = page.locator('#btn-tools-toggle');
        await expect(page.locator('#work-legend')).toBeVisible();
        const geo = () =>
          page.evaluate(() => {
            const p = document.querySelector('.tool-panel') as HTMLElement;
            const h = (
              document.querySelector('#btn-tools-toggle') as HTMLElement
            ).getBoundingClientRect();
            const pr = p.getBoundingClientRect();
            return {
              scrollTop: p.scrollTop,
              overflows: p.scrollHeight > p.clientHeight,
              headTop: h.top - pr.top,
              headBottom: h.bottom - pr.top,
              panelH: pr.height,
              hit: (() => {
                const at = document.elementFromPoint(h.x + h.width / 2, h.y + h.height / 2);
                return at !== null && (at as HTMLElement).closest('#btn-tools-toggle') !== null;
              })(),
            };
          });
        // it opens unscrolled with the heading at the top ...
        const start = await geo();
        expect(start.scrollTop).toBe(0);
        expect(start.hit).toBe(true);
        // ... and keeps it there when scrolled to the end and when the legend takes focus
        await panel.evaluate((p) => (p.scrollTop = p.scrollHeight));
        await page.locator('#work-task-5').focus();
        for (const g of [await geo()]) {
          expect(g.headTop).toBeLessThan(8);
          expect(g.headBottom).toBeGreaterThan(0);
          expect(g.hit, 'the heading is covered by the scrolled content').toBe(true);
        }
        await expect(head).toBeInViewport();
        if (SHOTS !== undefined) {
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: `${SHOTS}/tools-${size.name}-${scheme}-${browserName}.png`,
          });
        }
        await ctx.close();
      });
    }
  }
});

const DESKTOP = { w: 1280, h: 800, phone: false } as const;

/** The chips that show (not hidden, not under the HUD): id, tag. */
const shownChips = (page: import('@playwright/test').Page) =>
  page
    .locator('.room-chip')
    .evaluateAll((els) =>
      (els as HTMLElement[])
        .filter((e) => !e.hidden && e.style.visibility !== 'hidden')
        .map((e) => ({ id: Number(e.dataset['room']), tag: Number(e.dataset['tag']) })),
    );

test.describe('Ants key and the colony drawer', () => {
  test('the colony charts do not restyle the Ants fieldset; the chart key shows the live counts', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, DESKTOP, 'light', '2d');
    await openNest(page, '2d');
    const geo = () =>
      page.evaluate(() => {
        const r = (sel: string) => {
          const b = (document.querySelector(sel) as HTMLElement).getBoundingClientRect();
          return { w: Math.round(b.width), h: Math.round(b.height) };
        };
        const grid = getComputedStyle(document.querySelector('#work-task-legend') as HTMLElement);
        return {
          fieldset: r('#work-legend'),
          toggle: r('#work-marks-toggle'),
          legend: r('#work-task-legend'),
          cols: grid.gridTemplateColumns.split(' ').length,
          margin: grid.marginTop,
        };
      });
    const before = await geo();
    await openColony(page);
    // the charts chunk (and its CSS) loads with the drawer
    await expect(page.locator('#colony-where')).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('#colony-where')).toBeVisible();
    expect(await geo()).toEqual(before);
    expect(before.toggle.w).toBeGreaterThan(before.fieldset.w * 0.8);
    // the chart's key shows the live colony-wide counts, as the key above it does
    if ((await page.locator('#colony-work-history').count()) > 0) {
      const live = await page
        .locator('#colony-tasks li')
        .evaluateAll((els) =>
          els.map((e) => [e.getAttribute('data-task'), e.getAttribute('data-value')]),
        );
      for (const [task, value] of live)
        await expect(page.locator(`#colony-work-history li[data-task="${task}"]`)).toHaveAttribute(
          'data-value',
          value as string,
        );
    }
    await ctx.close();
  });
});

test.describe('room card focus return and chip stepping', () => {
  test('Escape gives the focus back to the chip that opened the card', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, DESKTOP, 'dark', '2d');
    await openNest(page, '2d');
    await settled(page);
    const room = (await shownChips(page))[0];
    expect(room, 'no chip on screen').toBeDefined();
    const chip = page.locator(`.room-chip[data-room="${room?.id}"]`);
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#room-card')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#room-card')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => (document.activeElement as HTMLElement).dataset['room']))
      .toBe(String(room?.id));
    await ctx.close();
  });

  test('] steps over hidden chips at 568x320 in 3D and never leaves the focus on the page', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(
      browser,
      browserName,
      { w: 568, h: 320, phone: true },
      'dark',
      '3d',
    );
    await openNest(page, '3d');
    await settled(page);
    const visible = await shownChips(page);
    test.skip(visible.length === 0, 'no chip shows at this size');
    const total = await page.locator('.room-chip').count();
    for (let i = 0; i < total + 1; i++) {
      await page.keyboard.press(']');
      const at = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement;
        return {
          chip: a.classList.contains('room-chip'),
          shown: !a.hidden && a.style.visibility !== 'hidden',
        };
      });
      expect(at, `step ${i}`).toEqual({ chip: true, shown: true });
    }
    await ctx.close();
  });
});

test.describe('phones: Escape and the work filter', () => {
  for (const size of [
    { name: '390x844', w: 390, h: 844 },
    { name: '568x320', w: 568, h: 320 },
  ]) {
    test(`${size.name}: the first Escape clears the isolate, the next closes the Layers sheet`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(
        browser,
        browserName,
        { ...size, phone: true },
        'dark',
        '2d',
      );
      await openNest(page, '2d');
      await page.locator('#btn-layers').click();
      await expect(page.locator('#layers-sheet')).toBeVisible();
      const row = page.locator('#work-task-2');
      await row.scrollIntoViewIfNeeded();
      await row.click();
      await expect(row).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(row).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#layers-sheet')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#layers-sheet')).toHaveCount(0);
      await ctx.close();
    });
  }
});
