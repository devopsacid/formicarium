import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// ADR-012 section 6.1 (R3D-S): the dev-only spike page under the production CSP. Chromium and
// WebKit render it; Firefox here has no WebGL, so it must fall back to the 2D app cleanly.
// The page only exists in the e2e build (VITE_FM_E2E_STUB).

interface Hook {
  state: string;
  handle: {
    stats(): {
      frames: number;
      cpuMs: number[];
      frameMs: number[];
      packMs: number[];
      antsDrawn: number;
      contextLost: boolean;
      restores: number;
      triangles: number;
      calls: number;
    };
    loseContext(): boolean;
    restoreContext(): boolean;
  } | null;
}
const stats = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __r3d: Hook }).__r3d.handle!.stats());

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
      { timeout: 30_000 },
    )
    .toMatch(/running|fallback|error/);
  return last;
}

const percentile = (a: number[], p: number): number => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))] as number;
};

test('the spike renders 20,000 ants under the strict CSP, then survives context loss', async ({
  page,
  browserName,
}, testInfo) => {
  test.setTimeout(240_000); // software GL is slow
  const violations = await watchCsp(page);
  const errors = watchErrors(page);
  await page.goto('/view3d-spike.html');
  const state = await waitState(page);
  test.skip(browserName === 'firefox' && state === 'fallback', 'no WebGL here: fallback test');
  expect(state).toBe('running');

  await expect.poll(async () => (await stats(page)).frames, { timeout: 90_000 }).toBeGreaterThan(5);
  const s1 = await stats(page);
  expect(s1.antsDrawn).toBe(20_000);
  expect(s1.calls).toBeGreaterThan(0);

  // Non-empty canvas: a flat clear colour compresses to a tiny PNG, a lit terrain does not.
  const shot = await page.screenshot();
  expect(shot.byteLength).toBeGreaterThan(30_000);
  if (process.env['R3D_SHOTS']) {
    mkdirSync('/home/claude/share/formicarium-m0/r3d-spike', { recursive: true });
    writeFileSync(`/home/claude/share/formicarium-m0/r3d-spike/${browserName}.png`, shot);
  }

  // Mouse: left drag pans, shift drag orbits, wheel zooms.
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(480, 340, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.down('Shift');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(430, 280, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.mouse.wheel(0, -300);
  const f0 = (await stats(page)).frames;
  await expect
    .poll(async () => (await stats(page)).frames, { timeout: 60_000 })
    .toBeGreaterThan(f0 + 3);

  // Measurement: main-thread CPU ms per frame over a settled window.
  await page.waitForTimeout(8000);
  const s2 = await stats(page);
  const cpu = s2.cpuMs;
  const report = {
    browser: browserName,
    ants: s2.antsDrawn,
    frames: s2.frames,
    cpuMsMedian: percentile(cpu, 0.5),
    packMsMedian: percentile(s2.packMs, 0.5),
    frameMsMedian: percentile(s2.frameMs, 0.5),
    cpuMsP95: percentile(cpu, 0.95),
    triangles: s2.triangles,
    drawCalls: s2.calls,
    loadavg: loadavg().map((v) => Math.round(v * 100) / 100),
  };
  console.log(`R3D-SPIKE ${JSON.stringify(report)}`);
  await testInfo.attach('r3d-spike-report', {
    body: JSON.stringify(report),
    contentType: 'application/json',
  });

  // Context loss and restore (WEBGL_lose_context).
  await page.evaluate(() => (globalThis as unknown as { __r3d: Hook }).__r3d.handle!.loseContext());
  await expect.poll(async () => (await stats(page)).contextLost).toBe(true);
  await page.waitForTimeout(300);
  await page.evaluate(() =>
    (globalThis as unknown as { __r3d: Hook }).__r3d.handle!.restoreContext(),
  );
  await expect.poll(async () => (await stats(page)).restores, { timeout: 30_000 }).toBe(1);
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

test('without WebGL the spike returns to the 2D app without an error', async ({ page }) => {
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
