import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname } from 'node:path';
import { stepTicks, watchErrors, workerTick } from './helpers.ts';

// Save and load budgets at 20k ants (ADR-007 section 9: save <= 2 s, load <= 2 s), measured in
// the page on the real backend with the bench-20k-nest scenario (a tools-only scenario that the
// e2e build accepts by URL). Median of three runs. The numbers go to the test annotations and,
// when FM_BUDGET_OUT is set, to that JSON file. Chromium asserts the budget; Firefox and WebKit
// report only (software GL and a loaded host make them slow without meaning anything).

const URL_BENCH = '/?scenario=bench-20k-nest&seed=4';
const BUDGET_MS = 2000;
const RUNS = 3;
const WARM_TICKS = 600;

const median = (a: number[]): number =>
  [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;

/** Install a watcher that, in a page opened for a load, stamps the first frame of the restored state. */
async function watchFirstFrame(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const g = globalThis as unknown as {
      __fmFirstFrame?: number;
      __formicarium?: {
        client: { loaded: { tick: number } | null; status: { tick: number } | null };
      };
    };
    const poll = (): void => {
      const fm = g.__formicarium;
      const tickEl = document.getElementById('hud-tick');
      const hudTick = Number(tickEl?.getAttribute('data-value') ?? 'NaN');
      const loaded = fm?.client.loaded ?? null;
      // the HUD tick is written from the frame loop after the renderer drew the loaded snapshot
      const drawn = document.querySelector('#view canvas') !== null;
      const reached = drawn ? hudTick : (fm?.client.status?.tick ?? -1);
      if (loaded !== null && reached >= loaded.tick && g.__fmFirstFrame === undefined) {
        g.__fmFirstFrame = Date.now();
        return;
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}

test.describe('save and load budget at 20k ants', () => {
  test.setTimeout(300_000);

  test('save and load each stay within 2 s (median of 3)', async ({ page, browserName }) => {
    const errors = watchErrors(page);
    const saveMs: number[] = [];
    const loadMs: number[] = [];
    let ants = 0;
    let tick = 0;
    const load0 = loadavg()[0] ?? 0;
    await watchFirstFrame(page);
    for (let run = 0; run < RUNS; run++) {
      await page.goto(URL_BENCH);
      await page.waitForFunction(
        () => (globalThis as unknown as { __formicarium?: unknown }).__formicarium !== undefined,
        undefined,
        { timeout: 60_000 },
      );
      await expect.poll(() => workerTick(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(0);
      await stepTicks(page, WARM_TICKS);
      tick = await workerTick(page);
      ants = Number((await page.locator('#hud-entities').getAttribute('data-value')) ?? 0);
      // save: the request (F5) to the stored slot (worker serialisation, transfer, IndexedDB write)
      const saveT = await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const t0 = performance.now();
            const obs = new MutationObserver(() => {
              const toast = document.getElementById('saves-toast');
              if (toast?.getAttribute('data-tone') === 'info') {
                obs.disconnect();
                resolve(performance.now() - t0);
              }
            });
            obs.observe(document.body, { subtree: true, childList: true, attributes: true });
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true }));
            globalThis.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true }));
          }),
      );
      saveMs.push(saveT);
      // load: the request (F9) to the first frame that shows the restored tick, across the reload
      const t0 = await page.evaluate(() => Date.now());
      await page.keyboard.press('F9');
      await page.waitForURL(/load=quick/, { timeout: 30_000 });
      await page.waitForFunction(
        () => (globalThis as unknown as { __fmFirstFrame?: number }).__fmFirstFrame !== undefined,
        undefined,
        { timeout: 60_000 },
      );
      const t1 = await page.evaluate(
        () => (globalThis as unknown as { __fmFirstFrame: number }).__fmFirstFrame,
      );
      loadMs.push(t1 - t0);
    }
    const result = {
      browser: browserName,
      scenario: 'bench-20k-nest',
      ants,
      tick,
      saveMs: saveMs.map(Math.round),
      loadMs: loadMs.map(Math.round),
      saveMedianMs: Math.round(median(saveMs)),
      loadMedianMs: Math.round(median(loadMs)),
      loadAvgBefore: load0,
      loadAvgAfter: loadavg()[0] ?? 0,
    };
    test.info().annotations.push({ type: 'budget', description: JSON.stringify(result) });
    const out = process.env['FM_BUDGET_OUT'];
    if (out !== undefined) {
      mkdirSync(dirname(out), { recursive: true });
      let all: unknown[] = [];
      try {
        all = JSON.parse(readFileSync(out, 'utf8')) as unknown[];
      } catch {
        /* first write */
      }
      writeFileSync(out, JSON.stringify([...all, result], null, 1));
    }
    console.log(`BUDGET ${JSON.stringify(result)}`);
    expect(errors).toEqual([]);
    if (browserName === 'chromium') {
      expect(loadMs).toHaveLength(RUNS);
      expect(result.saveMedianMs).toBeLessThanOrEqual(BUDGET_MS);
      expect(result.loadMedianMs).toBeLessThanOrEqual(BUDGET_MS);
    }
  });
});
