import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { pauseSim, stepTicks } from './helpers.ts';

// Shared by the room card and colony chart specs (lane O3b): a device with a theme and a saved
// 2D/3D choice, the stub:v4 nest opened in the nest view, and reads of the view host.

export interface Rect {
  id: number;
  tag: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Host {
  mode: '2d' | '3d';
  soilSection: { w: number; d: number } | null;
  viewInsets: { left: number; right: number; top: number; bottom: number };
  roomRects(): Rect[];
}
export const host = <T>(page: Page, f: (h: Host) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(globalThis.__formicarium.view)`) as Promise<T>;

export const SIZES = [
  { name: '1280x800', w: 1280, h: 800, phone: false },
  { name: '390x844', w: 390, h: 844, phone: true },
  { name: '568x320', w: 568, h: 320, phone: true },
] as const;
export type Size = (typeof SIZES)[number];
export const V4 = '/?scenario=stub:v4';

export async function device(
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

/**
 * Open the stub nest in the nest view; skip where nothing can be drawn (no WebGL). `runTicks`
 * lets the sim run first: the stub's soil toggles every 100 ticks, and a loaded host takes that
 * long (or longer) to reach the nest view, so the toggled state has to work as well.
 */
export async function openNest(page: Page, view: '2d' | '3d', runTicks = 0): Promise<void> {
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
  if (runTicks > 0) await stepTicks(page, runTicks);
  await page.locator('#btn-view-toggle').click();
  await expect.poll(() => host(page, (h) => h.soilSection), { timeout: 60_000 }).not.toBeNull();
  await pauseSim(page);
}

/** Wait until the room boxes stopped moving (the 3D camera eases into place). */
export async function settled(page: Page): Promise<Rect[]> {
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
  return host(page, (h) => h.roomRects());
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const boxOf = (page: Page, selector: string): Promise<Box | null> =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el === null || (el as HTMLElement).hidden) return null;
    const r = el.getBoundingClientRect();
    return r.width === 0 ? null : { x: r.x, y: r.y, w: r.width, h: r.height };
  }, selector);

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Choose the inspect tool through the store (the tool strip is folded on a phone). */
export const chooseInspect = (page: Page): Promise<void> =>
  page.evaluate(() =>
    (
      globalThis as unknown as { __formicarium: { store: { set(p: object): void } } }
    ).__formicarium.store.set({ tool: 'inspect' }),
  );

/** Open the colony panel: the drawer toggle on a desktop, the status chip on a phone. */
export async function openColony(page: Page): Promise<void> {
  const toggle = page.locator('#btn-colony-toggle');
  if (!(await toggle.isVisible())) await page.locator('#hud-status').click();
  else await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
