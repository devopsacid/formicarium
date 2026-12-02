import { expect, test, type Page } from '@playwright/test';
import {
  ColonyFlag,
  QueenState,
  fixtureColonyPanel,
  type ColonyPanel,
} from '../packages/protocol/src/index.ts';
import { STUB_MODES, STUB_V2_MODES, pauseSim, watchErrors } from './helpers.ts';

// The colony panel (M1-F2) on the v2 stub: the fixture numbers, open and close by mouse and
// keyboard, hidden without a living colony, and the drawer's room at each target viewport.

const V2 = STUB_V2_MODES[0].url;
const f = fixtureColonyPanel() as ColonyPanel;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
const rect = (page: Page, selector: string): Promise<Rect | null> =>
  page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null; // display: none
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, selector);
const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function ready(page: Page): Promise<void> {
  await page.goto(V2);
  await expect(page.locator('#btn-colony-toggle')).toBeVisible({ timeout: 15_000 });
}
const value = (page: Page, id: string): Promise<string | null> =>
  page.locator(`#${id}`).getAttribute('data-value');

test.describe('colony panel on the v2 stub', () => {
  test('starts folded with a summary, opens and closes by mouse, shows the fixture numbers', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await ready(page);
    const toggle = page.locator('#btn-colony-toggle');
    const body = page.locator('#colony-body');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(body).toBeHidden();
    await expect(page.locator('#colony-tab-meta')).toHaveText(`${f.workers} workers`);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(body).toBeVisible();

    // queen
    await expect(page.locator('#colony-queen-status')).toHaveText('Laying');
    expect(await value(page, 'colony-queen-rate')).toBe(String(f.queen.layRatePerGameDay));
    expect(await value(page, 'colony-queen-reserve')).toBe('86'); // 220 / 256
    // population
    expect(await value(page, 'colony-workers')).toBe(String(f.workers));
    expect(await value(page, 'colony-outside')).toBe(String(f.workersOutside));
    expect(await value(page, 'colony-idle')).toBe('24'); // 10 of 41
    const tasks = page.locator('#colony-tasks li');
    await expect(tasks).toHaveCount(f.taskCount.filter((c) => c > 0).length);
    await expect(page.locator('#colony-tasks li[data-task="2"]')).toHaveAttribute(
      'data-value',
      String(f.taskCount[2]),
    );
    await expect(page.locator('.pyramid-row')).toHaveCount(10);
    // food, in mg against the target
    await expect(page.locator('#colony-sugar-mass')).toHaveText('2.40 mg');
    await expect(page.locator('#colony-prey-mass')).toHaveText('0.31 mg');
    await expect(page.locator('#colony-sugar [role="meter"]')).toHaveAttribute(
      'aria-valuenow',
      '80',
    );
    // brood pipeline
    for (const [stage, n] of [
      ['eggs', f.eggs],
      ['larvae', f.larvae],
      ['pupae', f.pupae],
      ['eclosed', f.prevDay.eclosed],
    ] as const)
      expect(await value(page, `colony-brood-${stage}`)).toBe(String(n));
    await expect(page.locator('#colony-larvae-hungry')).toHaveText(`${f.larvaeHungry} hungry`);
    // births and deaths of the last game day, by cause
    expect(await value(page, 'colony-day-laid')).toBe(String(f.prevDay.eggsLaid));
    expect(await value(page, 'colony-day-born')).toBe(String(f.prevDay.eclosed));
    expect(await value(page, 'colony-day-died')).toBe(String(f.prevDay.adultDeaths));
    expect(await value(page, 'colony-day-net')).toBe(
      String(f.prevDay.eclosed - f.prevDay.adultDeaths),
    );
    const causes = page.locator('#colony-deaths li');
    await expect(causes).toHaveCount(3);
    await expect(causes.first()).toHaveAttribute('data-cause', '2'); // old age, 2, the largest
    // every chart has a text alternative
    await expect(page.locator('#colony-body table caption')).toHaveText([
      'Workers by age (share of their lifespan)',
      'Workers by task',
      'Deaths by cause',
    ]);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(body).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('opens and closes by keyboard; Escape closes and keeps focus on the toggle', async ({
    page,
  }) => {
    await ready(page);
    const toggle = page.locator('#btn-colony-toggle');
    // Reach it with Tab from the tool panel's last control (Inspect): DOM order is top bar, tools, colony, dock.
    await page.locator('#tool-inspect').focus();
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // next the panel's scroll area (arrow keys scroll it), then the dock (the developer panel is hidden)
    await page.keyboard.press('Tab');
    await expect(page.locator('#colony-body')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#overlay-0')).toBeFocused();
  });

  test('queen states, famine and a day without deaths render from the data', async ({ page }) => {
    await ready(page);
    await pauseSim(page);
    // The stub keeps publishing the fixture: from here on the store ignores the client's data.
    await page.evaluate(() => {
      const c = (
        globalThis as unknown as {
          __formicarium: { colony: { set(s: object): void; inject?: (s: object) => void } };
        }
      ).__formicarium.colony;
      const original = c.set.bind(c);
      c.inject = original;
      c.set = (s: object) => {
        if (!('panel' in s)) original(s);
      };
    });
    const set = (patch: Partial<ColonyPanel>): Promise<void> =>
      page.evaluate((p) => {
        const c = (
          globalThis as unknown as {
            __formicarium: {
              colony: { get(): { panel: ColonyPanel }; inject(s: object): void };
            };
          }
        ).__formicarium.colony;
        c.inject({ open: true, panel: { ...c.get().panel, ...p } });
      }, patch);
    await set({
      flags: ColonyFlag.LIVING_MODEL | ColonyFlag.FAMINE,
      queen: { ...f.queen, state: QueenState.DEAD },
      prevDayDeaths: new Array<number>(16).fill(0),
    });
    await expect(page.locator('#colony-queen-status')).toHaveText('Dead');
    await expect(page.locator('#colony-queen-rate')).toHaveCount(0);
    await expect(page.locator('#colony-famine')).toBeVisible();
    await expect(page.locator('#colony-day .colony-empty')).toHaveText('No deaths');
    await set({ flags: ColonyFlag.LIVING_MODEL, queen: { ...f.queen, reserveQ8: 30 } });
    await expect(page.locator('#colony-queen-status')).toHaveText('Starving');
    await expect(page.locator('#colony-drawer')).toHaveAttribute('data-queen', 'starving');
  });
});

test('no colony panel without a living colony (toy stub)', async ({ page }) => {
  await page.goto(STUB_MODES[0].url);
  await expect(page.locator('#btn-pause')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as unknown as { __formicarium?: { client: { colonyPanel: unknown } } })
            .__formicarium?.client.colonyPanel ?? null,
      ),
    )
    .not.toBeNull();
  await expect(page.locator('#colony-drawer')).toHaveCount(0);
  await expect(page.locator('#btn-debug-toggle')).toBeHidden(); // the developer panel is opt-in
});

const VIEWPORTS = [
  { width: 1024, height: 600 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 820, height: 1180 },
  // (phones have the drill-in under the status chip: see mobile.spec.ts)
] as const;

for (const viewport of VIEWPORTS) {
  test.describe(`colony panel room at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('stays above the dock, clear of the tool panel, without horizontal scroll', async ({
      page,
    }) => {
      await ready(page);
      await page.locator('#btn-colony-toggle').click();
      await expect(page.locator('#colony-body')).toBeVisible();
      const drawer = (await rect(page, '#colony-drawer')) as Rect;
      const viewBar = (await rect(page, '.view-bar')) as Rect;
      const topBar = (await rect(page, '#hud-topbar')) as Rect;
      const tools = await rect(page, '.tool-panel');
      const debug = await rect(page, '.debug-readout');
      expect(drawer.left).toBeGreaterThanOrEqual(0);
      expect(drawer.right).toBeLessThanOrEqual(viewport.width);
      expect(drawer.top).toBeGreaterThanOrEqual(0);
      expect(drawer.bottom).toBeLessThanOrEqual(viewBar.top);
      expect(drawer.top).toBeGreaterThanOrEqual(topBar.bottom - 1); // nothing over the top bar
      if (tools !== null) expect(overlaps(drawer, tools)).toBe(false);
      if (debug !== null) expect(overlaps(drawer, debug)).toBe(false);
      if (viewport.width < 600) {
        // phones: a drill-in over the whole area above the dock
        expect(drawer.width).toBeGreaterThanOrEqual(viewport.width - 16);
        expect(tools).toBeNull();
      } else {
        expect(drawer.width).toBeGreaterThanOrEqual(296);
        expect(drawer.width).toBeLessThanOrEqual(360);
      }
      const scroll = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(scroll[0]).toBeLessThanOrEqual(scroll[1] as number);
      // the last section can be scrolled into view inside the drawer
      const last = page.locator('#colony-day .colony-hint');
      await last.scrollIntoViewIfNeeded();
      const hint = (await rect(page, '#colony-day .colony-hint')) as Rect;
      expect(hint.bottom).toBeLessThanOrEqual(drawer.bottom);
      expect(hint.top).toBeGreaterThanOrEqual(drawer.top);
      // and nothing inside the drawer is wider than it
      const inner = await page.evaluate(() => {
        const b = document.querySelector('#colony-body') as HTMLElement;
        return [b.scrollWidth, b.clientWidth];
      });
      expect(inner[0]).toBeLessThanOrEqual(inner[1] as number);
    });

    test('folded, the toggle does not overlap the tool panel or the dock', async ({ page }) => {
      await ready(page);
      const toggle = (await rect(page, '#btn-colony-toggle')) as Rect;
      const tools = await rect(page, '.tool-panel');
      const viewBar = (await rect(page, '.view-bar')) as Rect;
      expect(toggle.right).toBeLessThanOrEqual(viewport.width);
      expect(toggle.bottom).toBeLessThanOrEqual(viewBar.top);
      if (tools !== null) expect(overlaps(toggle, tools)).toBe(false);
    });
  });
}

test.describe('colony drawer on a phone', () => {
  test('Escape closes it, and N does not switch the view behind it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(V2);
    await expect(page.locator('#hud-status')).toBeVisible({ timeout: 15_000 });
    const toggle = page.locator('#btn-colony-toggle');
    await page.locator('#hud-status').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const layer = (): Promise<number> =>
      page.evaluate(
        () =>
          (
            globalThis as unknown as {
              __formicarium: { store: { get(): { viewLayer: number } } };
            }
          ).__formicarium.store.get().viewLayer,
      );
    const before = await layer();
    await page.keyboard.press('n');
    expect(await layer()).toBe(before);
    await page.keyboard.press('Escape');
    await expect(toggle).not.toBeVisible();
    await page.keyboard.press('n'); // with the drawer closed, N works again
    await expect.poll(layer).not.toBe(before);
  });
});
