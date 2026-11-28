import { expect, test } from '@playwright/test';
import { hud, info, setZoom, stepTicks, watchErrors } from './helpers.ts';

// One test at a time: timings are meaningless when two pages compete for the CPU.
test.describe.configure({ mode: 'serial' });

test('20,000 stub dots at far zoom keep a sane frame time (chromium)', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'frame time is measured in chromium');
  const errors = watchErrors(page);
  await page.goto('/?dots=20000');
  await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', '20000');
  const run = async (zoom: number): Promise<{ fps: number; renderMs: number; lod: string }> => {
    await setZoom(page, zoom);
    await page.waitForTimeout(500);
    return page.evaluate(
      () =>
        new Promise((resolve) => {
          const r = (
            globalThis as unknown as {
              __formicarium: { renderer: { lastRenderMs: number; info: { lod: string } } };
            }
          ).__formicarium.renderer;
          let frames = 0;
          let cpu = 0;
          const t0 = performance.now();
          const tick = (): void => {
            frames++;
            cpu += r.lastRenderMs;
            if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
            else
              resolve({
                fps: (frames * 1000) / (performance.now() - t0),
                renderMs: cpu / frames,
                lod: r.info.lod,
              });
          };
          requestAnimationFrame(tick);
        }),
    );
  };
  const far = await run(0.001);
  const mid = await run(5);
  const line = `20000 dots: far fps=${far.fps.toFixed(1)} cpu=${far.renderMs.toFixed(2)} ms, mid fps=${mid.fps.toFixed(1)} cpu=${mid.renderMs.toFixed(2)} ms`;
  console.log(line);
  testInfo.annotations.push({ type: 'frame-time', description: line });
  expect(far.lod).toBe('far');
  // This host renders with software GL: an empty scene also runs at about 13 fps here, so the
  // bar is low; the CPU time of the render call is the more telling number.
  expect(far.fps).toBeGreaterThan(8);
  expect(mid.fps).toBeGreaterThan(8);
  expect(far.renderMs).toBeLessThan(16);
  expect(mid.renderMs).toBeLessThan(16);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------
// Real sim: worker tick time and render CPU time at 5,000 and 20,000 ants (M0 exit gate).
// This host renders with software GL, so fps is not meaningful; the numbers that count are the
// worker's per-tick microseconds (aggregate word 200, the same counter the HUD shows) and the
// CPU time of the render call. Both are printed and attached to the test.
// ---------------------------------------------------------------------------------------

interface Window {
  renderMs: number;
  renderP95Ms: number;
  frames: number;
  tickUs: number[];
  lod: string;
  drawn: number;
}

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] as number;
};
const mean = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;

for (const ants of [5000, 20_000]) {
  test(`real sim with ${ants} ants: tick time and render CPU time (chromium)`, async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'timings are measured in chromium');
    test.setTimeout(300_000);
    const errors = watchErrors(page);
    await page.goto(`/?scenario=bench-20k&seed=1&ants=${ants}`);
    await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', String(ants), {
      timeout: 60_000,
    });
    // warm-up as in `pnpm bench`: 1,500 ticks while paused, then run at 3x
    await stepTicks(page, 1500);
    await page.locator('#btn-speed-3').click();
    await expect(page.locator('#btn-speed-3')).toHaveAttribute('aria-pressed', 'true');

    const run = async (zoom: number, ms: number): Promise<Window> => {
      await setZoom(page, zoom);
      await page.waitForTimeout(500);
      return page.evaluate(
        (windowMs) =>
          new Promise<Window>((resolve) => {
            const g = globalThis as unknown as {
              __formicarium: {
                renderer: { lastRenderMs: number; info: { lod: string; drawn: number } };
                client: {
                  reader: {
                    acquire(): {
                      latest: { header: Uint32Array; aggregates: Int32Array };
                    } | null;
                    release(): void;
                  };
                };
              };
            };
            const { renderer, client } = g.__formicarium;
            const render: number[] = [];
            const tickUs: number[] = [];
            let lastTick = -1;
            const t0 = performance.now();
            const frame = (): void => {
              render.push(renderer.lastRenderMs);
              const f = client.reader.acquire();
              if (f !== null) {
                const tick = f.latest.header[0] as number;
                if (tick !== lastTick) {
                  lastTick = tick;
                  tickUs.push(f.latest.aggregates[200] as number);
                }
                client.reader.release();
              }
              if (performance.now() - t0 < windowMs) requestAnimationFrame(frame);
              else {
                const sorted = [...render].sort((a, b) => a - b);
                resolve({
                  renderMs: render.reduce((a, b) => a + b, 0) / render.length,
                  renderP95Ms: sorted[Math.floor(0.95 * sorted.length)] as number,
                  frames: render.length,
                  tickUs,
                  lod: renderer.info.lod,
                  drawn: renderer.info.drawn,
                });
              }
            };
            requestAnimationFrame(frame);
          }),
        ms,
      );
    };

    const far = await run(0.001, 8000);
    const mid = await run(5, 8000);
    const close = await run(30, 8000);
    const tickUs = [...far.tickUs, ...mid.tickUs, ...close.tickUs];
    const tickMean = mean(tickUs) / 1000;
    const tickP95 = percentile(tickUs, 0.95) / 1000;
    const tickMax = Math.max(...tickUs) / 1000;
    const line =
      `${ants} ants: worker tick mean=${tickMean.toFixed(2)} ms p95=${tickP95.toFixed(2)} ms ` +
      `max=${tickMax.toFixed(2)} ms (${tickUs.length} samples, HUD ema ${await hud(page, 'tick-ms')} ms); ` +
      `render CPU per frame: far ${far.renderMs.toFixed(2)} ms (p95 ${far.renderP95Ms.toFixed(2)}, ${far.drawn} drawn), ` +
      `mid ${mid.renderMs.toFixed(2)} ms (p95 ${mid.renderP95Ms.toFixed(2)}, ${mid.drawn} drawn), ` +
      `close ${close.renderMs.toFixed(2)} ms (p95 ${close.renderP95Ms.toFixed(2)}, ${close.drawn} drawn); ` +
      `frames ${far.frames}/${mid.frames}/${close.frames} in 8 s each (software GL)`;
    console.log(line);
    testInfo.annotations.push({ type: 'real-sim-perf', description: line });

    expect([far.lod, mid.lod, close.lod]).toEqual(['far', 'mid', 'close']);
    expect(tickUs.length).toBeGreaterThan(30);
    // The benchmark gate is 10 ms mean in Node; the browser worker gets a looser bound here.
    expect(tickMean).toBeLessThan(25);
    expect(far.renderMs).toBeLessThan(33);
    expect(mid.renderMs).toBeLessThan(33);
    expect(close.renderMs).toBeLessThan(33);
    expect((await info(page)).lod).toBe('close');
    await expect(page.locator('#hud-error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
