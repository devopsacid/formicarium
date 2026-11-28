import { expect, test } from '@playwright/test';
import { setZoom, watchErrors } from './helpers.ts';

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
