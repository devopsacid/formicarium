import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// ADR-012 section 6.1 (R3D-S) and lane R3D: the dev-only 3D page (the real `Renderer3D` over a
// real sim worker) under the production CSP. Chromium and WebKit render it; Firefox here has no
// WebGL, so it must fall back to the 2D app cleanly. The page only exists in the e2e build
// (VITE_FM_E2E_STUB).

interface Stats {
  frames: number;
  cpuMs: number[];
  frameMs: number[];
  heapMb: number | null;
  info: {
    drawn: number;
    drawCalls: number;
    triangles: number;
    textures: number;
    geometries: number;
    contextLost: boolean;
    restores: number;
    band: string;
    quality: string;
  } | null;
}
type HookGlobal = { __r3d: { stats(): Stats; loseContext(): boolean; restoreContext(): boolean } };
const stats = (page: Page): Promise<Stats> =>
  page.evaluate(() => (globalThis as unknown as HookGlobal).__r3d.stats());

async function watchCsp(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.exposeFunction('__reportCsp', (text: string) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (globalThis as unknown as { __reportCsp(t: string): Promise<void> }).__reportCsp(
        `${e.violatedDirective} ${e.blockedURI}`,
      );
    });
  });
  return violations;
}

async function waitState(page: Page): Promise<string> {
  let last = '';
  await expect
    .poll(
      async () => {
        // The fallback navigates away, which destroys the context under a running evaluate.
        if (new URL(page.url()).pathname === '/') return (last = 'fallback');
        last = await page
          .evaluate(() => document.documentElement.dataset['r3d'] ?? '')
          .catch(() => 'fallback');
        return last;
      },
      { timeout: 60_000 },
    )
    .toMatch(/running|fallback|error/);
  return last;
}

const percentile = (a: number[], p: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))] as number;
};

test('the 3D renderer runs a 20,000-ant sim under the strict CSP, then survives context loss', async ({
  page,
  browserName,
}, testInfo) => {
  test.setTimeout(300_000); // software GL is slow
  const violations = await watchCsp(page);
  const errors = watchErrors(page);
  await page.goto('/view3d-spike.html?scenario=bench-20k-terrain&ants=20000&quality=medium');
  const state = await waitState(page);
  test.skip(browserName === 'firefox' && state === 'fallback', 'no WebGL here: fallback test');
  expect(state).toBe('running');

  await expect
    .poll(async () => (await stats(page)).frames, { timeout: 120_000 })
    .toBeGreaterThan(5);
  // the sim worker starts its ants and the first snapshot arrives
  await expect
    .poll(async () => (await stats(page)).info?.drawn ?? 0, { timeout: 120_000 })
    .toBeGreaterThan(1000);
  const s1 = await stats(page);
  expect(s1.info?.drawCalls).toBeGreaterThan(0);

  // Non-empty canvas: a flat clear colour compresses to a tiny PNG, a lit terrain does not.
  const shot = await page.screenshot();
  expect(shot.byteLength).toBeGreaterThan(30_000);
  if (process.env['R3D_SHOTS']) {
    mkdirSync('/home/claude/share/formicarium-m0/ter-3d', { recursive: true });
    writeFileSync(`/home/claude/share/formicarium-m0/ter-3d/r3d-20k-${browserName}.png`, shot);
  }

  // Mouse: left drag pans, right drag orbits, wheel zooms.
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(480, 340, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(400, 300);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(430, 280, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await page.mouse.wheel(0, -300);
  const f0 = (await stats(page)).frames;
  await expect
    .poll(async () => (await stats(page)).frames, { timeout: 60_000 })
    .toBeGreaterThan(f0 + 3);

  // Measurement: main-thread CPU ms per frame over a settled window.
  await page.waitForTimeout(8000);
  const s2 = await stats(page);
  const report = {
    browser: browserName,
    quality: s2.info?.quality,
    ants: s2.info?.drawn,
    band: s2.info?.band,
    frames: s2.frames,
    cpuMsMedian: percentile(s2.cpuMs, 0.5),
    cpuMsP95: percentile(s2.cpuMs, 0.95),
    frameMsMedian: percentile(s2.frameMs, 0.5),
    triangles: s2.info?.triangles,
    drawCalls: s2.info?.drawCalls,
    textures: s2.info?.textures,
    geometries: s2.info?.geometries,
    heapMb: s2.heapMb,
    loadavg: loadavg().map((v) => Math.round(v * 100) / 100),
  };
  console.log(`R3D ${JSON.stringify(report)}`);
  await testInfo.attach('r3d-report', {
    body: JSON.stringify(report),
    contentType: 'application/json',
  });

  // Context loss and restore (WEBGL_lose_context).
  await page.evaluate(() => (globalThis as unknown as HookGlobal).__r3d.loseContext());
  await expect.poll(async () => (await stats(page)).info?.contextLost).toBe(true);
  await page.waitForTimeout(300);
  await page.evaluate(() => (globalThis as unknown as HookGlobal).__r3d.restoreContext());
  await expect.poll(async () => (await stats(page)).info?.restores, { timeout: 30_000 }).toBe(1);
  const f1 = (await stats(page)).frames;
  await expect
    .poll(async () => (await stats(page)).frames, { timeout: 60_000 })
    .toBeGreaterThan(f1 + 3);
  expect((await page.screenshot()).byteLength).toBeGreaterThan(30_000);

  // WebKit's page.screenshot injects an inline stylesheet that the CSP refuses (see
  // helpers.watchErrors); everything else, scripts above all, must be clean.
  expect(
    violations.filter((v) => !(browserName === 'webkit' && v === 'style-src-elem inline')),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test('without WebGL the 3D page returns to the 2D app without an error', async ({ page }) => {
  const violations = await watchCsp(page);
  const errors = watchErrors(page);
  await page.goto('/view3d-spike.html?webgl=off');
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/');
  await expect(page.locator('#view canvas').first()).toBeAttached({ timeout: 30_000 });
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('Firefox without WebGL falls back by itself', async ({ page, browserName }) => {
  test.skip(browserName !== 'firefox', 'firefox only');
  const errors = watchErrors(page);
  await page.goto('/view3d-spike.html');
  const state = await waitState(page);
  if (state === 'fallback') {
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/');
  } else {
    expect(state).toBe('running'); // CI's Firefox has WebGL
  }
  expect(errors).toEqual([]);
});
