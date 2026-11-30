import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// M0 exit gate: the committed golden log (trail-toy, brush, speed 10x, pause and focus intents)
// replays headless in the worker of every browser to the final hash that Node computes.
// The log is served by the test (`page.route`), so it is not part of the production bundle.

const dir = new URL('../packages/tools/fixtures/golden/', import.meta.url);
const log = readFileSync(new URL('trail-toy.flg', dir));
const meta = JSON.parse(readFileSync(new URL('trail-toy.flg.json', dir), 'utf8')) as {
  finalHash: string;
  ticks: number;
  seed: number;
};
const checkpoints = meta.ticks / 100 + 1; // every 100 ticks plus the end record

test.describe('golden replay @golden', () => {
  test.setTimeout(240_000);

  test('replays the committed log to the Node final hash with every checkpoint matching', async ({
    page,
    browserName,
  }, testInfo) => {
    const errors = watchErrors(page);
    await page.route(
      (u) => u.pathname === '/fixtures/trail-toy.flg',
      (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: log }),
    );
    await page.goto('/?replay=/fixtures/trail-toy.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', /ok|failed/, {
      timeout: 200_000,
    });
    const report = await page.evaluate(
      () => (globalThis as unknown as { __formicariumReplay: unknown }).__formicariumReplay,
    );
    const line = `golden replay ${browserName}: ${JSON.stringify(report)}`;
    console.log(line);
    testInfo.annotations.push({ type: 'golden-replay', description: line });
    expect(report).toMatchObject({
      ok: true,
      checkpointsChecked: checkpoints,
      endTick: meta.ticks,
      finalHash: meta.finalHash,
      scenario: 'trail-toy',
      seed: meta.seed,
    });
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', 'ok');
    await expect(page.locator('#replay-hash')).toHaveAttribute('data-value', meta.finalHash);
    await expect(page.locator('#replay-checkpoints')).toHaveAttribute(
      'data-value',
      String(checkpoints),
    );
    expect(errors).toEqual([]);
  });

  test('a corrupted log is reported as failed at the diverging tick', async ({ page }) => {
    const bad = Buffer.from(log);
    bad[bad.length - 3] = (bad[bad.length - 3] ?? 0) ^ 0xff; // the end record's hash
    await page.route(
      (u) => u.pathname === '/fixtures/bad.flg',
      (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: bad }),
    );
    await page.goto('/?replay=/fixtures/bad.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', 'failed', {
      timeout: 200_000,
    });
    await expect(page.locator('#replay-diverged')).toHaveAttribute('data-value', '3000');
  });
});

// ADR-011 G4, browser half: the committed war-duel log (two AI colonies, seed 7) replays in the
// worker of every browser to the final hash of its sidecar, which is what Node computed.
const warLog = readFileSync(new URL('war-duel.flg', dir));
const warMeta = JSON.parse(readFileSync(new URL('war-duel.flg.json', dir), 'utf8')) as {
  finalHash: string;
  ticks: number;
  seed: number;
  scenario: string;
};

test.describe('war golden replay @golden', () => {
  test.setTimeout(240_000);

  test('replays the committed war-duel log to the Node final hash', async ({
    page,
    browserName,
  }, testInfo) => {
    const errors = watchErrors(page);
    await page.route(
      (u) => u.pathname === '/fixtures/war-duel.flg',
      (route) =>
        route.fulfill({ status: 200, contentType: 'application/octet-stream', body: warLog }),
    );
    await page.goto('/?replay=/fixtures/war-duel.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', /ok|failed/, {
      timeout: 200_000,
    });
    const report = await page.evaluate(
      () => (globalThis as unknown as { __formicariumReplay: unknown }).__formicariumReplay,
    );
    const line = `war golden replay ${browserName}: ${JSON.stringify(report)}`;
    console.log(line);
    testInfo.annotations.push({ type: 'golden-replay', description: line });
    expect(report).toMatchObject({
      ok: true,
      endTick: warMeta.ticks,
      finalHash: warMeta.finalHash,
      scenario: warMeta.scenario,
      seed: warMeta.seed,
    });
    await expect(page.locator('#replay-hash')).toHaveAttribute('data-value', warMeta.finalHash);
    expect(errors).toEqual([]);
  });
});
