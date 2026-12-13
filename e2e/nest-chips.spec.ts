import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SHOT, pauseSim, pixelsAt, setLang, watchErrors } from './helpers.ts';

// Room chips (docs/design/nest-detail-view.md 3.1, owner decision D1): one DOM layer over the 2D
// and the 3D nest view. Geometry at three viewports, both themes, 2D and 3D; the `[` `]` keys;
// and the Room colour choice. Chromium and WebKit (Firefox has no WebGL on this host).
// Set CHIPS_SHOTS=<dir> to also write a screenshot of every case.

interface Rect {
  id: number;
  tag: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Host {
  mode: '2d' | '3d';
  soilSection: { w: number; d: number } | null;
  viewInsets: { left: number; right: number; top: number; bottom: number };
  roomRects(): Rect[];
}
const host = <T>(page: Page, f: (h: Host) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(globalThis.__formicarium.view)`) as Promise<T>;

const SIZES = [
  { name: '1280x800', w: 1280, h: 800, phone: false },
  { name: '390x844', w: 390, h: 844, phone: true },
  { name: '568x320', w: 568, h: 320, phone: true },
] as const;
const SHOTS = process.env['CHIPS_SHOTS'];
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

/** Open the stub nest in the nest view; skip where nothing can be drawn (no WebGL). */
async function openNest(page: Page, view: '2d' | '3d'): Promise<void> {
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
    // the saved choice is 3D; a browser that cannot do it stays in 2D (the page says so)
    await expect.poll(() => host(page, (h) => h.mode), { timeout: 90_000 }).toMatch(/2d|3d/);
    await page.waitForTimeout(500);
    test.skip((await host(page, (h) => h.mode)) !== '3d', 'no WebGL2: the page stays in 2D');
  }
  await page.locator('#btn-view-toggle').click();
  await expect.poll(() => host(page, (h) => h.soilSection), { timeout: 60_000 }).not.toBeNull();
  await pauseSim(page);
}

interface Chip {
  room: number;
  tag: number;
  level: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hitsCanvas: boolean;
  bg: string;
}
/** The visible chips, with whether the canvas (not a HUD panel) is under their corners and centre. */
const chips = (page: Page): Promise<Chip[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.room-chip')]
      .filter((e) => !e.hidden && e.style.visibility !== 'hidden')
      .map((e) => {
        const r = e.getBoundingClientRect();
        const pts = [
          [r.left + 1, r.top + 1],
          [r.right - 1, r.top + 1],
          [r.left + 1, r.bottom - 1],
          [r.right - 1, r.bottom - 1],
          [r.left + r.width / 2, r.top + r.height / 2],
        ] as const;
        // painted HUD (an element with a fill or an edge) at a corner or the centre
        const painted = (x: number, y: number): boolean => {
          let el: Element | null = document.elementFromPoint(x, y);
          while (el !== null && el.id !== 'hud') {
            const cs = getComputedStyle(el);
            if (
              cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
              cs.backgroundImage !== 'none' ||
              (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0)
            )
              return el.closest('#hud') !== null;
            el = el.parentElement;
          }
          return false;
        };
        const hitsCanvas = pts.every(([x, y]) => !painted(x as number, y as number));
        return {
          room: Number(e.dataset['room']),
          tag: Number(e.dataset['tag']),
          level: e.dataset['level'] ?? '',
          text: e.textContent ?? '',
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          hitsCanvas,
          bg: getComputedStyle(e).backgroundColor,
        };
      }),
  );

const overlap = (a: Chip, b: Chip): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test.describe('room chips: geometry in the nest view', () => {
  test.setTimeout(240_000);
  for (const view of ['2d', '3d'] as const) {
    for (const scheme of ['dark', 'light'] as const) {
      for (const size of SIZES) {
        test(`${view} ${scheme} ${size.name}: every room has a chip, none overlap, none under the HUD`, async ({
          browser,
          browserName,
        }) => {
          test.skip(browserName === 'firefox', 'no WebGL on this host');
          const { ctx, page } = await device(browser, browserName, size, scheme, view);
          const errors = watchErrors(page);
          await openNest(page, view);
          // the camera eases into place in 3D: wait for the chips to settle
          let prev = '';
          await expect
            .poll(
              async () => {
                const k = JSON.stringify((await chips(page)).map((c) => [c.room, c.x, c.y]));
                const same = k === prev && k !== '[]';
                prev = k;
                await page.waitForTimeout(300);
                return same;
              },
              { timeout: 30_000, intervals: [100] },
            )
            .toBe(true);
          const rooms = await host(page, (h) => h.roomRects());
          const all = await chips(page);
          const insets = await host(page, (h) => h.viewInsets);
          expect(rooms.length).toBe(3); // queen, brood and store of the stub:v4 fixture
          // every room has a visible chip; at 1280 and 390 a name or a count, not the bare glyph
          if (size.name === '568x320') {
            // a landscape phone: the story card covers part of the nest; a chip under it is hidden
            expect(all.length).toBeGreaterThan(0);
            expect(all.map((c) => c.room).filter((id) => !rooms.some((r) => r.id === id))).toEqual(
              [],
            );
          } else expect(all.map((c) => c.room).sort()).toEqual(rooms.map((r) => r.id).sort());
          if (size.name !== '568x320')
            for (const c of all) expect(['full', 'compact'], `room ${c.room}`).toContain(c.level);
          for (let i = 0; i < all.length; i++) {
            const c = all[i] as Chip;
            expect(c.hitsCanvas, `room ${c.room} chip is under a HUD panel`).toBe(true);
            expect(c.x).toBeGreaterThanOrEqual(insets.left - 1);
            expect(c.x + c.w).toBeLessThanOrEqual(size.w - insets.right + 1);
            expect(c.y).toBeGreaterThanOrEqual(insets.top - 1);
            expect(c.y + c.h).toBeLessThanOrEqual(size.h - insets.bottom + 1);
            for (let j = i + 1; j < all.length; j++)
              expect(
                overlap(c, all[j] as Chip),
                `chips ${c.room} and ${(all[j] as Chip).room}`,
              ).toBe(false);
          }
          // the plate follows the theme (--surface-panel)
          expect(all[0]?.bg).toBe(scheme === 'dark' ? 'rgb(23, 19, 14)' : 'rgb(251, 246, 234)');
          // a full chip shows the department's name
          const full = all.filter((c) => c.level === 'full').map((c) => c.text.trim());
          for (const t of full) expect(t).toMatch(/^(Queen|Brood|Store)\d*$/);
          if (SHOTS !== undefined) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              ...SHOT,
              path: `${SHOTS}/chips-${view}-${size.name}-${scheme}-${browserName}.png`,
            });
          }
          expect(errors).toEqual([]);
          await ctx.close();
        });
      }
    }
  }
});

test.describe('room chips: keyboard and room colour', () => {
  test.setTimeout(240_000);
  for (const view of ['2d', '3d'] as const) {
    test(`${view}: [ and ] step the focus through the rooms, largest first`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await openNest(page, view);
      await expect.poll(async () => (await chips(page)).length).toBe(3);
      const rooms = await host(page, (h) => h.roomRects());
      const order = [...rooms]
        .sort((a, b) => b.w * b.h - a.w * a.h || a.id - b.id)
        .map((r) => r.id);
      const focused = (): Promise<number | null> =>
        page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return el?.classList.contains('room-chip') ? Number(el.dataset['room']) : null;
        });
      await page.locator('#view canvas:visible').focus();
      await page.keyboard.press(']');
      expect(await focused()).toBe(order[0]);
      await page.keyboard.press(']');
      expect(await focused()).toBe(order[1]);
      await page.keyboard.press('[');
      expect(await focused()).toBe(order[0]);
      await page.keyboard.press('[');
      expect(await focused()).toBe(order[order.length - 1]);
      // the chip is a button with a name for a screen reader
      const label = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      expect(label).toMatch(/Queen|Brood|Store/);
      await ctx.close();
    });

    test(`${view}: Room colour is one exclusive choice; a climate scale recolours the rooms`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'no WebGL on this host');
      const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', view);
      await openNest(page, view);
      await expect(page.locator('#room-colour-departments')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      for (const id of ['departments', 'temperature', 'humidity', 'co2', 'none'])
        await expect(page.locator(`#room-colour-${id}`)).toBeVisible();
      await expect.poll(async () => (await chips(page)).length).toBe(3);
      // the 3D camera eases into place: wait until the brood room stopped moving
      const broodRect = async (): Promise<Rect> =>
        (await host(page, (h) => h.roomRects())).find((r) => r.tag === 2) as Rect;
      let last = '';
      await expect
        .poll(
          async () => {
            const k = JSON.stringify(await broodRect().catch(() => null));
            const same = k === last;
            last = k;
            await page.waitForTimeout(400);
            return same;
          },
          { timeout: 30_000, intervals: [100] },
        )
        .toBe(true);
      const probe = async (): Promise<number> => {
        await page.waitForTimeout(600);
        const brood = await broodRect();
        const png = await page.screenshot({
          ...SHOT,
          clip: {
            x: Math.round(brood.x + brood.w / 2) - 2,
            y: Math.round(brood.y + brood.h / 2) - 2,
            width: 4,
            height: 4,
          },
        });
        return (await pixelsAt(page, png, [{ x: 2, y: 2 }], 4))[0] as number;
      };
      const dist = (a: number, b: number): number =>
        [16, 8, 0].reduce((s, sh) => s + Math.abs(((a >> sh) & 255) - ((b >> sh) & 255)), 0);
      const departments = await probe();
      await page.locator('#room-colour-temperature').click();
      await expect(page.locator('#room-colour-temperature')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.locator('#room-colour-departments')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      const temperature = await probe();
      expect(dist(departments, temperature)).toBeGreaterThan(40);
      // the chips stay in a climate mode: names never go away
      expect((await chips(page)).length).toBe(3);
      await page.locator('#room-colour-none').click();
      const off = await probe();
      expect(dist(temperature, off)).toBeGreaterThan(40);
      await ctx.close();
    });
  }
});

test('room chips: the names follow the language live', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'no WebGL on this host');
  test.setTimeout(120_000);
  const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', '2d');
  await openNest(page, '2d');
  const label = (tag: number): Promise<string | null> =>
    page.locator(`.room-chip[data-tag="${tag}"]`).getAttribute('aria-label');
  // the worker's occupancy adds the workers of the room: "Brood: 3 workers"
  await expect.poll(() => label(2)).toMatch(/^Brood(: \d+ workers?)?$/);
  await setLang(page, 'sk');
  await expect.poll(() => label(2)).toMatch(/^Plod(: \d+ robotn(ica|ice|íc))?$/);
  await expect.poll(() => label(1)).toMatch(/^Kráľovná/);
  await setLang(page, 'en');
  await expect.poll(() => label(3)).toMatch(/^Store/);
  await ctx.close();
});
