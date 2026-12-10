import { expect, test, type Page } from '@playwright/test';
import { info } from './helpers.ts';

// Shared by the nest specs that run on the real sim (nest-real.spec.ts, nest-golden.spec.ts).

export interface NestInfo {
  viewLayer: number;
  soil: { layer: number; sectionW: number; sectionD: number; chunks: number; rooms: number } | null;
}
export const nestInfo = (page: Page): Promise<NestInfo> =>
  info(page) as unknown as Promise<NestInfo>;

interface Fm {
  renderer: {
    cellToScreen(x: number, y: number): { x: number; y: number };
    soilCellAt(x: number, y: number): { soil: number; mark: number } | null;
  };
  client: {
    status: { tick: number } | null;
    step(n: number): void;
    send(i: object): void;
    setSpeed(l: number): void;
  };
  store: { get(): Record<string, unknown> };
  stats: { blueprintIntents: number; blueprintAcks: number; siteIntents: number };
}
/** Inside `page.evaluate` callbacks (serialised: they cannot share a helper): `const fm = FM();` */

export const cellPx = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([cx, cy]) =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.cellToScreen(
        cx as number,
        cy as number,
      ),
    [x, y],
  );
export const cellAt = (
  page: Page,
  x: number,
  y: number,
): Promise<{ soil: number; mark: number } | null> =>
  page.evaluate(
    ([cx, cy]) =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.renderer.soilCellAt(
        cx as number,
        cy as number,
      ),
    [x, y],
  );
export const siteStats = (page: Page): Promise<Fm['stats']> =>
  page.evaluate(() => (globalThis as unknown as { __formicarium: Fm }).__formicarium.stats);

/** The material (high nibble of the soil byte) of a cell, or -1 when no soil is drawn there. */
export async function materialAt(page: Page, x: number, y: number): Promise<number> {
  const c = await cellAt(page, x, y);
  return c === null ? -1 : c.soil >> 4;
}

/** Skip when the browser cannot draw (no WebGL on this host's Firefox): there is no canvas to click. */
export async function needCanvas(page: Page): Promise<void> {
  await expect(page.locator('#hud')).toBeAttached();
  await expect
    .poll(
      async () =>
        (await page.locator('#view canvas').count()) + (await page.locator('#problem').count()),
    )
    .toBeGreaterThan(0);
  test.skip((await page.locator('#view canvas').count()) === 0, 'no WebGL here: nothing is drawn');
}

/** The worker's own tick (status messages, 4 Hz). */
export const workerTick = (page: Page): Promise<number> =>
  page.evaluate(
    () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.status?.tick ?? -1,
  );

/**
 * Pause and run the sim until its tick reaches `target`: many 100-tick debug steps are queued in
 * one go (the worker takes them in order), then the status messages are awaited. Far faster than
 * the pacer, which caps the sim at 10x.
 */
export async function stepTo(page: Page, target: number, timeoutMs = 120_000): Promise<void> {
  await page.evaluate(() => {
    (
      globalThis as unknown as { __formicarium: { client: { setPaused(p: boolean): void } } }
    ).__formicarium.client.setPaused(true);
  });
  await page.waitForFunction(
    () =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get()['paused'] === true,
  );
  // the worker's tick may still move for a status or two after the pause was acknowledged
  let at = await workerTick(page);
  await expect.poll(async () => workerTick(page), { intervals: [100] }).toBeGreaterThanOrEqual(at);
  at = await workerTick(page);
  while (at < target) {
    const batch = Math.min(40, Math.ceil((target - at) / 100));
    const upTo = Math.min(target, at + batch * 100);
    await page.evaluate(
      ([n, ticks]) => {
        const fm = (globalThis as unknown as { __formicarium: Fm }).__formicarium;
        let left = ticks as number;
        for (let i = 0; i < (n as number); i++) {
          const k = Math.min(100, left);
          fm.client.step(k);
          left -= k;
        }
      },
      [batch, upTo - at],
    );
    await page.waitForFunction(
      (t) =>
        ((globalThis as unknown as { __formicarium: Fm }).__formicarium.client.status?.tick ??
          -1) >= t,
      upTo,
      {
        timeout: timeoutMs,
      },
    );
    at = upTo;
  }
  await page.waitForFunction(
    (t) =>
      ((globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get()[
        'tick'
      ] as number) >= t,
    target,
    { timeout: timeoutMs },
  );
}

/** Wait until the nest view stopped moving: panels opening or folding refit the camera. */
export async function settle(page: Page): Promise<void> {
  let prev = '';
  await expect
    .poll(
      async () => {
        const k = JSON.stringify([await cellPx(page, 0, 0), await cellPx(page, 127, 95)]);
        const same = k === prev;
        prev = k;
        await page.waitForTimeout(400);
        return same;
      },
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
}

export async function dragCells(
  page: Page,
  a: { x: number; y: number },
  b: { x: number; y: number },
): Promise<void> {
  await settle(page);
  const pa = await cellPx(page, a.x, a.y);
  const pb = await cellPx(page, b.x, b.y);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
}

export async function chooseBlueprint(page: Page): Promise<void> {
  if (await page.locator('#tool-panel-body').isHidden())
    await page.locator('#btn-tools-toggle').click();
  await page.locator('#tool-blueprint').click();
  await expect(page.locator('#tool-blueprint')).toHaveAttribute('aria-pressed', 'true');
}
