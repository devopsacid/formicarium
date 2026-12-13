import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SHOT, countChanged, pauseSim, setLang, viewShot, watchErrors } from './helpers.ts';

// Work marks (docs/design/nest-detail-view.md 3.2): a badge with a shape per task above each worker,
// on in the nest view and off on the surface by default, the key and the filter. Geometry at three
// viewports, both themes, 2D and 3D. Chromium and WebKit (Firefox has no WebGL on this host).
// The toggle key is M: W is the camera's pan up (WASD), so the design's "W" was not free.
// Set MARKS_SHOTS=<dir> to also write a screenshot of every geometry case.

interface WorkInfo {
  on: boolean;
  isolate: number | null;
  drawn: number;
  reduced: boolean;
  counts: number[];
}
interface Host {
  mode: '2d' | '3d';
  soilSection: { w: number; d: number } | null;
  info: { work: WorkInfo; viewLayer: number };
  roomRects(): { x: number; y: number; w: number; h: number }[];
}
const host = <T>(page: Page, f: (h: Host) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(globalThis.__formicarium.view)`) as Promise<T>;
const work = (page: Page): Promise<WorkInfo> => host(page, (h) => h.info.work);

const SIZES = [
  { name: '1280x800', w: 1280, h: 800, phone: false },
  { name: '390x844', w: 390, h: 844, phone: true },
  { name: '568x320', w: 568, h: 320, phone: true },
] as const;
const SHOTS = process.env['MARKS_SHOTS'];
const V4 = '/?scenario=stub:v4';

async function device(
  browser: Browser,
  browserName: string,
  d: { w: number; h: number; phone: boolean },
  scheme: 'dark' | 'light',
  view: '2d' | '3d',
): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({
    viewport: { width: d.w, height: d.h },
    hasTouch: d.phone && browserName !== 'firefox',
    isMobile: d.phone && browserName !== 'firefox',
    deviceScaleFactor: 1,
    colorScheme: scheme,
  });
  await ctx.addInitScript((v: string) => {
    localStorage.setItem('formicarium.intro.dismissed.v1', '1');
    localStorage.setItem('formicarium.hints.v1', JSON.stringify({ enabled: false }));
    localStorage.setItem('formicarium.view.v1', v);
  }, view);
  return { ctx, page: await ctx.newPage() };
}

/** Start the stub colony; skip where nothing can be drawn. Stays on the surface unless `nest`. */
async function open(page: Page, view: '2d' | '3d', nest: boolean): Promise<void> {
  await page.goto(V4);
  await expect(page.locator('#hud')).toBeAttached();
  await expect
    .poll(
      async () =>
        (await page.locator('#view canvas').count()) + (await page.locator('#problem').count()),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);
  test.skip((await page.locator('#view canvas').count()) === 0, 'no WebGL here: nothing is drawn');
  await expect(page.locator('#btn-view-toggle')).toBeVisible({ timeout: 30_000 });
  if (view === '3d') {
    await expect.poll(() => host(page, (h) => h.mode), { timeout: 90_000 }).toMatch(/2d|3d/);
    await page.waitForTimeout(500);
    test.skip((await host(page, (h) => h.mode)) !== '3d', 'no WebGL2: the page stays in 2D');
  }
  if (nest) {
    await page.locator('#btn-view-toggle').click();
    await expect.poll(() => host(page, (h) => h.soilSection), { timeout: 60_000 }).not.toBeNull();
  }
  await pauseSim(page);
}

/** The camera eases into place in 3D: wait until the rooms stopped moving. */
async function settle(page: Page): Promise<void> {
  let prev = '';
  await expect
    .poll(
      async () => {
        const k = JSON.stringify(await host(page, (h) => h.roomRects()));
        const same = k === prev && k !== '[]';
        prev = k;
        await page.waitForTimeout(300);
        return same;
      },
      { timeout: 30_000, intervals: [100] },
    )
    .toBe(true);
}

/** Phones keep the key in the Layers sheet. */
async function showLegend(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    if ((await page.locator('#layers-sheet').count()) === 0)
      await page.locator('#btn-layers').click();
    await expect(page.locator('#layers-sheet')).toBeVisible();
  }
  await page.locator('#work-legend').scrollIntoViewIfNeeded();
  await expect(page.locator('#work-task-legend')).toBeVisible();
}

const rect = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r === undefined ? null : { x: r.x, y: r.y, w: r.width, h: r.height };
  }, sel);

for (const view of ['2d', '3d'] as const) {
  test.describe(`work marks, ${view}`, () => {
    test.setTimeout(240_000);

    for (const scheme of ['dark', 'light'] as const) {
      for (const size of SIZES) {
        test(`${scheme} ${size.name}: the key lists the tasks, no row overlaps, nothing is clipped or under a room chip`, async ({
          browser,
          browserName,
        }) => {
          test.skip(browserName === 'firefox', 'no WebGL on this host');
          const { ctx, page } = await device(browser, browserName, size, scheme, view);
          const errors = watchErrors(page);
          await open(page, view, true);
          await settle(page);
          await showLegend(page, size.phone);
          // the nest shows marks by default
          await expect(page.locator('#work-marks-toggle')).toHaveAttribute('aria-pressed', 'true');
          const w = await work(page);
          expect(w.on).toBe(true);
          expect(w.drawn).toBeGreaterThan(0);
          const rows = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('#work-task-legend button')].map((b) => {
              const r = b.getBoundingClientRect();
              const name = b.querySelector<HTMLElement>('.name');
              return {
                task: Number(b.dataset['task']),
                x: r.x,
                y: r.y,
                w: r.width,
                h: r.height,
                n: Number(b.querySelector('.n')?.textContent),
                empty: b.classList.contains('empty'),
                clipped: name !== null && name.scrollWidth > name.clientWidth + 1,
                badge: b.querySelector('svg.work-badge') !== null,
              };
            }),
          );
          // Idle..Scout are always listed (Fight only in a war); Store and Scout muted at 0
          expect(rows.map((r) => r.task)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
          expect(rows.every((r) => r.badge)).toBe(true);
          expect(rows.map((r) => r.n)).toEqual(w.counts.slice(0, 8));
          for (const r of rows) expect(r.empty).toBe(r.n === 0);
          expect(rows.some((r) => r.n > 0)).toBe(true);
          for (const r of rows) {
            expect(r.clipped, `task ${r.task} name is cut off`).toBe(false);
            expect(r.x).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w).toBeLessThanOrEqual(size.w + 1);
            expect(r.h).toBeGreaterThanOrEqual(size.phone ? 44 : 26);
          }
          for (let i = 0; i < rows.length; i++)
            for (let j = i + 1; j < rows.length; j++) {
              const a = rows[i]!;
              const b = rows[j]!;
              const o =
                a.x < b.x + b.w - 1 &&
                b.x < a.x + a.w - 1 &&
                a.y < b.y + b.h - 1 &&
                b.y < a.y + a.h - 1;
              expect(o, `rows ${a.task} and ${b.task} overlap`).toBe(false);
            }
          // the legend is in the viewport once scrolled to, and never covers a room chip
          const legend = (await rect(page, '#work-task-legend'))!;
          if (legend.h < size.h - 40) {
            expect(legend.y).toBeGreaterThanOrEqual(-1);
            expect(legend.y + legend.h).toBeLessThanOrEqual(size.h + 1);
          } else {
            // a short screen: the sheet scrolls, every row must be reachable inside the viewport
            for (const r of rows) {
              await page.locator(`#work-task-${r.task}`).scrollIntoViewIfNeeded();
              const at = (await rect(page, `#work-task-${r.task}`))!;
              expect(at.y, `row ${r.task} top`).toBeGreaterThanOrEqual(-1);
              expect(at.y + at.h, `row ${r.task} bottom`).toBeLessThanOrEqual(size.h + 1);
            }
          }
          if (!size.phone) {
            const chips = await page.evaluate(() =>
              [...document.querySelectorAll<HTMLElement>('.room-chip')]
                .filter((e) => !e.hidden && e.style.visibility !== 'hidden')
                .map((e) => e.getBoundingClientRect())
                .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
            );
            for (const c of chips)
              expect(
                legend.x < c.x + c.w &&
                  c.x < legend.x + legend.w &&
                  legend.y < c.y + c.h &&
                  c.y < legend.y + legend.h,
                'a room chip is under the legend',
              ).toBe(false);
          }
          if (SHOTS !== undefined) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              ...SHOT,
              path: `${SHOTS}/marks-${view}-${size.name}-${scheme}-${browserName}.png`,
            });
          }
          expect(errors).toEqual([]);
          await ctx.close();
        });
      }
    }

    test('M toggles the marks in the nest; the pixels change and the toggle follows', async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await open(page, view, true);
      await settle(page);
      await expect.poll(async () => (await work(page)).drawn).toBeGreaterThan(0);
      const on = await viewShot(page);
      await page.locator('#view canvas:visible').focus();
      await page.keyboard.press('m');
      await expect(page.locator('#work-marks-toggle')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(async () => (await work(page)).drawn).toBe(0);
      await page.waitForTimeout(300);
      const off = await viewShot(page);
      // badges are a few hundred pixels of plate, rim and shape
      expect(await countChanged(page, on, off)).toBeGreaterThan(150);
      await page.keyboard.press('m');
      await expect(page.locator('#work-marks-toggle')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await work(page)).drawn).toBeGreaterThan(0);
      // the choice is remembered for the nest view: a reload keeps it off
      await page.keyboard.press('m');
      await page.reload();
      await open(page, view, true);
      await expect(page.locator('#work-marks-toggle')).toHaveAttribute('aria-pressed', 'false');
      expect((await work(page)).drawn).toBe(0);
      await ctx.close();
    });

    test('the surface starts without marks; M turns them on', async ({ browser, browserName }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await open(page, view, false);
      await page.waitForTimeout(500);
      expect((await work(page)).on).toBe(false);
      expect((await work(page)).drawn).toBe(0);
      await page.locator('#view canvas:visible').focus();
      await page.keyboard.press('m');
      await expect.poll(async () => (await work(page)).on).toBe(true);
      // the stub's surface ants are dots at the fit zoom; the badge rule needs an ant 5 px long
      await expect(page.locator('#work-marks-toggle')).toHaveCount(0); // the key is a nest-view panel
      await page.keyboard.press('m');
      await expect.poll(async () => (await work(page)).on).toBe(false);
      await ctx.close();
    });

    test('a row isolates its task, the same row or Escape clears it, Store and Scout stay listed', async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await open(page, view, true);
      await settle(page);
      await showLegend(page, false);
      const counts = (await work(page)).counts;
      const task = counts.findIndex((n) => n > 1);
      expect(task).toBeGreaterThanOrEqual(0);
      await expect(page.locator('#work-task-6')).toBeVisible();
      await expect(page.locator('#work-task-7')).toBeVisible();
      await page.locator(`#work-task-${task}`).click();
      await expect(page.locator(`#work-task-${task}`)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await work(page)).isolate).toBe(task);
      await expect.poll(async () => (await work(page)).drawn).toBe(counts[task]);
      // another row switches; only one is pressed
      const other = counts.findIndex((n, i) => n > 0 && i !== task);
      await page.locator(`#work-task-${other}`).click();
      await expect(page.locator(`#work-task-${task}`)).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(async () => (await work(page)).drawn).toBe(counts[other]);
      await page.locator(`#work-task-${other}`).click();
      await expect.poll(async () => (await work(page)).isolate).toBeNull();
      await page.locator(`#work-task-${task}`).click();
      await page.locator('#view canvas:visible').focus();
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await work(page)).isolate).toBeNull();
      await expect(page.locator(`#work-task-${task}`)).toHaveAttribute('aria-pressed', 'false');
      await ctx.close();
    });

    test('the key and its help row follow the language', async ({ browser, browserName }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await open(page, view, true);
      await expect(page.locator('#work-task-2 .name')).toHaveText('Nurse');
      await page.locator('#btn-help').click();
      await expect(page.locator('#help-keys')).toContainText('Mark ants by work');
      await page.keyboard.press('Escape');
      await setLang(page, 'sk');
      await expect(page.locator('#work-task-2 .name')).toHaveText('Ošetrovateľky');
      await expect(page.locator('#work-marks-toggle')).toContainText('Označiť mravce podľa práce');
      await ctx.close();
    });
  });
}
