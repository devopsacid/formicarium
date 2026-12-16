import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openSaves, watchErrors } from './helpers.ts';
import { stepTo } from './nest-helpers.ts';

// Cross-load of the golden save (ADR-007 section 7): the committed m2-nest.fmsave is loaded in the
// browser through the real backend, the run continues for the sidecar's tick count, and the state
// hash must equal the sidecar's continued hash (the same one `fm load` and the Node golden test
// reach). The expected values are read from the sidecar, never written here: the sim lane may
// re-pin the save.

const dir = new URL('../packages/tools/fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('m2-nest.fmsave.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  tick: number;
  hash: string;
  continueTicks: number;
  finalHash: string;
};
const file = new URL('m2-nest.fmsave', dir).pathname;

interface Fm {
  stats: { focusIntents: number };
  client: { loaded: { tick: number; rebased: boolean } | null };
  store: {
    get(): {
      scenario: string;
      seed: number;
      paused: boolean;
      checkpointTick: number;
      checkpointHash: string;
    };
  };
}

test.describe('golden save @golden', () => {
  test.setTimeout(180_000);

  test('the committed m2-nest save loads in the browser and continues to the sidecar hash', async ({
    page,
    browserName,
  }, testInfo) => {
    const errors = watchErrors(page);
    // The view sends `focus` intents (which part of the world is near the camera) from its first
    // frame. They are inputs like any other and change the state hash (a Node continuation with one
    // focus rectangle ends on another hash than the sidecar's), so the page drops them: the sidecar
    // is the continuation of the file with no input at all. `window.__droppedFocus` counts the drops
    // and the test checks that the view sent no more than that.
    await page.addInitScript(() => {
      let fm: unknown;
      Object.defineProperty(globalThis, '__formicarium', {
        configurable: true,
        get: () => fm,
        set: (v: { client: { send(i: { kind: string }): void } }) => {
          fm = v;
          const send = v.client.send.bind(v.client);
          v.client.send = (i): void => {
            if (i.kind === 'focus') {
              const w = globalThis as unknown as { __droppedFocus?: number };
              w.__droppedFocus = (w.__droppedFocus ?? 0) + 1;
            } else send(i);
          };
        },
      });
    });
    await page.goto('/?scenario=trail-toy');
    await openSaves(page);
    await page.locator('#saves-file').setInputFiles(file);
    await expect(page.locator('#saves-offer')).toBeVisible();
    await page.locator('#saves-offer-load').click();
    await page.waitForURL(/load=pending-load/);
    await page.waitForFunction(
      () => (globalThis as unknown as { __formicarium?: Fm }).__formicarium?.client.loaded != null,
    );
    const loaded = await page.evaluate(
      () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.loaded,
    );
    // the file's own header: the tick it was saved at, restored with no rebase of the log
    expect(loaded).toEqual({ tick: meta.tick, rebased: false });
    // a loaded run starts paused, on the saved scenario and seed
    await expect
      .poll(() =>
        page.evaluate(() => {
          const { scenario, seed, paused } = (
            globalThis as unknown as { __formicarium: Fm }
          ).__formicarium.store.get();
          return { scenario, seed, paused };
        }),
      )
      .toEqual({ scenario: meta.scenario, seed: meta.seed, paused: true });
    const end = meta.tick + meta.continueTicks;
    await stepTo(page, end);
    // the checkpoint of tick `end - 1` is the state hash at tick `end`, the sidecar's final hash
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const s = (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get();
            return `${s.checkpointTick} ${s.checkpointHash}`;
          }),
        { timeout: 20_000 },
      )
      .toBe(`${end - 1} ${meta.finalHash}`);
    const sent = await page.evaluate(() => {
      const g = globalThis as unknown as { __droppedFocus?: number; __formicarium: Fm };
      return { dropped: g.__droppedFocus ?? 0, counted: g.__formicarium.stats.focusIntents };
    });
    expect(sent.counted).toBe(sent.dropped); // none reached the worker
    testInfo.annotations.push({
      type: 'golden-save',
      description: `m2-nest ${browserName}: loaded at ${meta.tick}, ${meta.continueTicks} ticks, hash ${meta.finalHash}`,
    });
    expect(errors).toEqual([]);
  });
});
