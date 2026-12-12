import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// ADR-012 section 8 and 10 (E-ENV): the committed env-garden golden log (garden terrain, a rain
// event on game day 1, brush strokes over the pond and the paving) replays in the worker of
// every browser to the final hash of its sidecar, which is what Node computed. The worker runs
// the terrain and water sim, so Firefox (no WebGL) runs it too. The log is served by the test.

const dir = new URL('../packages/tools/fixtures/golden/', import.meta.url);
const log = readFileSync(new URL('env-garden.flg', dir));
const meta = JSON.parse(readFileSync(new URL('env-garden.flg.json', dir), 'utf8')) as {
  finalHash: string;
  ticks: number;
  seed: number;
  scenario: string;
};
const checkpoints = meta.ticks / 100 + 1; // every 100 ticks plus the end record

test.describe('env-garden golden replay @golden', () => {
  test.setTimeout(240_000);

  test('replays the committed log to the Node final hash with every checkpoint matching', async ({
    page,
    browserName,
  }, testInfo) => {
    const errors = watchErrors(page);
    await page.route(
      (u) => u.pathname === '/fixtures/env-garden.flg',
      (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: log }),
    );
    await page.goto('/?replay=/fixtures/env-garden.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', /ok|failed/, {
      timeout: 200_000,
    });
    const report = await page.evaluate(
      () => (globalThis as unknown as { __formicariumReplay: unknown }).__formicariumReplay,
    );
    const line = `env golden replay ${browserName}: ${JSON.stringify(report)}`;
    console.log(line);
    testInfo.annotations.push({ type: 'golden-replay', description: line });
    expect(report).toMatchObject({
      ok: true,
      checkpointsChecked: checkpoints,
      endTick: meta.ticks,
      finalHash: meta.finalHash,
      scenario: meta.scenario,
      seed: meta.seed,
    });
    await expect(page.locator('#replay-hash')).toHaveAttribute('data-value', meta.finalHash);
    expect(errors).toEqual([]);
  });
});
