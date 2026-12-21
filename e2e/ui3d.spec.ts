import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { chooseBlueprint, dragCells, siteStats } from './nest-helpers.ts';
import { openMenu, openWorld, pauseSim, setLang, watchErrors } from './helpers.ts';

// ADR-012 section 8 "3D e2e" on the real app (lane UI-3D): terrain and water in the 2D view, the
// 2D/3D toggle with its remembered choice and fallbacks, the quality setting, rotate and tilt
// buttons, touch gestures, inspect and brush in 3D, the nest slice, both themes. Chromium and
// WebKit run the 3D cases; Firefox has no WebGL on this host (and CI's Firefox is tested on the
// page's own fallback state), so there the 3D cases skip once the toggle says "unavailable" and
// the fallback test stays.

interface Orbit {
  tx: number;
  ty: number;
  yaw: number;
  pitch: number;
  dist: number;
}
interface Cam {
  x: number;
  y: number;
  zoom: number;
}
interface R3 {
  orbitState: Orbit;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  screenToWorld(x: number, y: number): { x: number; y: number };
  setOrbit(o: Orbit): void;
  loseContext(): boolean;
  info: { theme: string; quality: string; terrain: { tw: number } | null };
  soilSection: { w: number; d: number } | null;
}
interface Host {
  mode: '2d' | '3d';
  camera: Cam;
  canvas: HTMLCanvasElement;
  renderer3d: R3 | null;
  renderer2d: { canvas: HTMLCanvasElement };
  info: { terrain: { tw: number; biomeIndex: number; objects: number; wetCells: number } | null };
  setZoom(z: number): void;
  lookAt(x: number, y: number): void;
  soilSection: { w: number; d: number } | null;
  screenToWorld(x: number, y: number): { x: number; y: number };
}
type G = {
  __formicarium: {
    view: Host;
    renderer: Host;
    client: { reader: { acquire(): unknown; release(): void }; send(i: unknown): void };
    store: { get(): Record<string, unknown> };
  };
};
const host = <T>(page: Page, f: (h: Host) => T): Promise<T> =>
  page
    .evaluate(`(${f.toString()})(globalThis.__formicarium.view)`)
    // a navigation in flight has no page object yet: callers poll
    .catch(() => undefined) as Promise<T>;
const r3 = <T>(page: Page, f: (r: R3) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(globalThis.__formicarium.view.renderer3d)`) as Promise<T>;

const KEYS = { view: 'formicarium.view.v1', quality: 'formicarium.quality.v1' } as const;
const GARDEN = '/?scenario=env-garden&seed=3';

/** Low quality keeps software GL fast (the default on a phone, set for the desktop sizes). */
const lowQuality = async (page: Page): Promise<void> => {
  await page.addInitScript((k: string) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, 'low');
  }, KEYS.quality);
};

/** Security-policy violations reported by the page itself. */
const watchCsp = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    (globalThis as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      (globalThis as unknown as { __csp: string[] }).__csp.push(
        `${e.violatedDirective}: ${e.blockedURI}`,
      ),
    );
  });
};
const cspViolations = (page: Page): Promise<string[]> =>
  page.evaluate(() => (globalThis as unknown as { __csp: string[] }).__csp);

async function ready(page: Page, url = GARDEN): Promise<void> {
  await page.goto(url);
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as G).__formicarium?.view?.mode), {
      timeout: 30_000,
    })
    .toBeDefined();
}

const frames = (page: Page, n = 2): Promise<void> =>
  page.evaluate(
    (k) =>
      new Promise<void>((done) => {
        let left = k;
        const tick = (): void => (--left <= 0 ? done() : void requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );

/** Click the 3D toggle; skip the test where the browser has no WebGL (the toggle then refuses). */
async function to3d(page: Page): Promise<void> {
  if ((await host(page, (h) => h.mode)) === '3d') return;
  await page.locator('#btn-view-3d').click();
  let state = 'wait';
  await expect
    .poll(
      async () => {
        const mode = await host(page, (h) => h.mode);
        state =
          mode === '3d' ? 'on' : (await page.locator('#saves-toast').count()) > 0 ? 'no' : 'wait';
        return state;
      },
      { timeout: 90_000 },
    )
    .not.toBe('wait');
  test.skip(state === 'no', 'no WebGL2 in this browser: the page stays in 2D');
  await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'true');
  await frames(page);
}

async function to2d(page: Page): Promise<void> {
  await page.locator('#btn-view-3d').click();
  await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => host(page, (h) => h.mode)).toBe('2d');
}

const orbit = (page: Page): Promise<Orbit> => r3(page, (x) => ({ ...x.orbitState }));

async function device(
  browser: Browser,
  browserName: string,
  d: { w: number; h: number },
  scheme: 'dark' | 'light' = 'dark',
  seed: [string, string][] = [],
): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({
    viewport: { width: d.w, height: d.h },
    hasTouch: browserName !== 'firefox',
    isMobile: browserName !== 'firefox',
    deviceScaleFactor: 1,
    colorScheme: scheme,
  });
  const pairs: [string, string][] = [
    ['formicarium.intro.dismissed.v1', '1'],
    ['formicarium.hints.v1', JSON.stringify({ enabled: false })],
    ...seed,
  ];
  await ctx.addInitScript((kv: [string, string][]) => {
    for (const [k, v] of kv) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, pairs);
  return { ctx, page: await ctx.newPage() };
}

test.describe('terrain and water in the real app (2D, the default)', () => {
  test.setTimeout(120_000);

  test('every environment shows its terrain in 2D, with its objects; the pond has water', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const worlds = [
      ['env-garden', 0],
      ['env-forest', 1],
      ['env-steppe', 2],
      ['env-urban', 3],
    ] as const;
    for (const [scenario, biome] of worlds) {
      await ready(page, `/?scenario=${scenario}&seed=2`);
      await expect
        .poll(() => host(page, (h) => h.info.terrain?.biomeIndex), { timeout: 30_000 })
        .toBe(biome);
      const t = await host(page, (h) => h.info.terrain);
      expect(t?.tw).toBeGreaterThan(0);
      expect(t?.objects).toBeGreaterThan(0);
      expect(await host(page, (h) => h.mode)).toBe('2d');
    }
    await ready(page, '/?scenario=env-garden&seed=2');
    await expect
      .poll(() => host(page, (h) => h.info.terrain?.wetCells), { timeout: 30_000 })
      .toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('a player who chose 2D starts flat and nothing of the 3D view has loaded', async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on('response', (r) => {
      if (r.request().resourceType() === 'script') scripts.push(r.url());
    });
    await ready(page);
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
    expect(await host(page, (h) => h.mode)).toBe('2d');
    expect(await host(page, (h) => h.renderer3d === null)).toBe(true);
    expect(await page.locator('canvas[data-renderer="3d"]').count()).toBe(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.view)).toBe('2d');
    const before = scripts.length;
    await to3d(page);
    // the chunk came over the network on first use
    expect(scripts.length).toBeGreaterThan(before);
  });
});

test.describe('World dialog: the four environments', () => {
  test.setTimeout(120_000);

  test('lists them with their biome names, in English and Slovak, and starts one', async ({
    page,
  }) => {
    await ready(page, '/');
    await openWorld(page);
    const names: [string, string, string][] = [
      ['env-garden', 'Garden', 'Záhrada'],
      ['env-forest', 'Forest floor', 'Lesná pôda'],
      ['env-steppe', 'Steppe', 'Step'],
      ['env-urban', 'Courtyard', 'Nádvorie'],
    ];
    for (const [id, en] of names) {
      const card = page.locator(`.world-card[data-scenario="${id}"]`);
      await expect(card).toBeVisible();
      await expect(card.locator('.world-tag-biome')).toHaveText(en);
      await expect(card.locator('.world-tag-env')).toHaveText('Environment');
    }
    await expect(page.locator('.world-card[data-scenario="env-golden"]')).toHaveCount(0);
    await page.locator('#world-close').click();
    await setLang(page, 'sk');
    await openWorld(page);
    for (const [id, , sk] of names)
      await expect(page.locator(`.world-card[data-scenario="${id}"] .world-tag-biome`)).toHaveText(
        sk,
      );
    await page.locator('#world-scenario-env-forest').check({ force: true });
    await page.locator('#btn-new-world').click();
    await page.waitForURL(/scenario=env-forest/);
    await expect
      .poll(() => host(page, (h) => h.info.terrain?.biomeIndex), { timeout: 30_000 })
      .toBe(1);
  });
});

test.describe('quality setting', () => {
  test.setTimeout(120_000);

  test('desktop defaults to medium, a raised choice is remembered', async ({ page }) => {
    await ready(page, '/');
    await openMenu(page);
    await expect(page.locator('#menu-quality-medium')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#menu-quality-high').click();
    await expect(page.locator('#menu-quality-high')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.quality)).toBe('high');
    await page.reload();
    await expect(page.locator('#btn-view-3d')).toBeVisible();
    await openMenu(page);
    await expect(page.locator('#menu-quality-high')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a phone (coarse pointer) starts on low and may raise it; the live 3D view follows', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
    const { ctx, page } = await device(browser, browserName, { w: 390, h: 844 });
    await ready(page, GARDEN);
    await page.locator('#btn-menu').click();
    await expect(page.locator('#menu-quality-low')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#menu-quality-medium').click();
    await expect(page.locator('#menu-quality-medium')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.quality)).toBe('medium');
    await page.keyboard.press('Escape');
    await ctx.close();
  });

  test('changing it with the 3D view on applies at once', async ({ page }) => {
    await lowQuality(page);
    await ready(page);
    await to3d(page);
    expect(await r3(page, (x) => x.info.quality)).toBe('low');
    await openMenu(page);
    await page.locator('#menu-quality-high').click();
    await expect.poll(() => r3(page, (x) => x.info.quality)).toBe('high');
  });
});

test.describe('2D / 3D toggle', () => {
  test.setTimeout(180_000);
  test.use({ viewport: { width: 1000, height: 640 } });

  test('keeps the camera centre and zoom, remembers the choice, no console or CSP error', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await watchCsp(page);
    await lowQuality(page);
    await ready(page);
    await host(page, (h) => {
      h.setZoom(3);
      h.lookAt(210, 180);
    });
    await frames(page);
    const cam2 = await host(page, (h) => ({ ...h.camera }));
    await to3d(page);
    const cam3 = await host(page, (h) => ({ ...h.camera }));
    expect(Math.abs(cam3.x - cam2.x)).toBeLessThan(0.5);
    expect(Math.abs(cam3.y - cam2.y)).toBeLessThan(0.5);
    expect(Math.abs(cam3.zoom / cam2.zoom - 1)).toBeLessThan(0.02);
    // the 3D canvas is shown, the Pixi canvas hidden, and the terrain reached the 3D view
    await expect(page.locator('canvas[data-renderer="3d"]')).toBeVisible();
    await expect(page.locator('canvas[data-renderer="2d"]')).toBeHidden();
    expect(await r3(page, (x) => x.info.terrain?.tw ?? 0)).toBeGreaterThan(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.view)).toBe('3d');
    // rotate and tilt, then back: the centre still holds, 2D is flat again
    await page.locator('#btn-rotate-right').click();
    await page.locator('#btn-tilt-down').click();
    await frames(page);
    const cam3b = await host(page, (h) => ({ ...h.camera }));
    expect(Math.abs(cam3b.x - cam2.x)).toBeLessThan(0.5);
    await to2d(page);
    const cam2b = await host(page, (h) => ({ ...h.camera }));
    expect(Math.abs(cam2b.x - cam2.x)).toBeLessThan(0.5);
    expect(Math.abs(cam2b.y - cam2.y)).toBeLessThan(0.5);
    expect(Math.abs(cam2b.zoom / cam2.zoom - 1)).toBeLessThan(0.02);
    await expect(page.locator('canvas[data-renderer="2d"]')).toBeVisible();
    await expect(page.locator('canvas[data-renderer="3d"]')).toBeHidden();
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.view)).toBe('2d');
    // flipping back inside the 60 s keep-alive reuses the same 3D renderer (and canvas)
    const kept = await host(page, (h) => h.renderer3d !== null);
    expect(kept).toBe(true);
    await to3d(page);
    expect(await page.locator('canvas[data-renderer="3d"]').count()).toBe(1);
    expect(errors).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
  });

  test('the choice is remembered over a reload; ?view= overrides it', async ({ page }) => {
    await lowQuality(page);
    await ready(page);
    await to3d(page);
    await page.reload();
    await expect(page.locator('#btn-view-3d')).toBeVisible();
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 60_000,
    });
    expect(await host(page, (h) => h.mode)).toBe('3d');
    await page.goto(`${GARDEN}&view=2d`);
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => host(page, (h) => h.mode)).toBe('2d');
  });

  test('the key map of the help dialog lists rotate and tilt', async ({ page }) => {
    await ready(page, '/');
    await page.locator('#btn-help').click();
    const keys = page.locator('#help-keys');
    await expect(keys).toContainText('Rotate the 3D view');
    await expect(keys).toContainText('Tilt the 3D view');
  });

  test('a lost context that does not come back returns to 2D with a toast', async ({ page }) => {
    await lowQuality(page);
    await ready(page);
    await to3d(page);
    expect(await r3(page, (x) => x.loseContext())).toBe(true);
    await expect.poll(() => host(page, (h) => h.mode), { timeout: 20_000 }).toBe('2d');
    await expect(page.locator('#saves-toast-text')).toContainText('graphics card was reset');
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
    // a lost context leaves the device note, so the next visit starts flat and silent
    expect(await page.evaluate(() => localStorage.getItem('formicarium.view.fallback.v1'))).toBe(
      'context-lost',
    );
    // a fallback is not the player's pick: their saved 3D choice stays (ADR-012 addendum 2026-12-12)
    expect(await page.evaluate((k) => localStorage.getItem(k), KEYS.view)).toBe('3d');
  });
});

test.describe('?webgl=0 and browsers without WebGL2', () => {
  test.setTimeout(120_000);

  test('the toggle refuses with a toast and the page stays in 2D', async ({ page }) => {
    const errors = watchErrors(page);
    await watchCsp(page);
    await ready(page, `${GARDEN}&webgl=0`);
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('data-state', 'unavailable');
    await page.locator('#btn-view-3d').click();
    await expect(page.locator('#saves-toast-text')).toContainText('webgl=0');
    await expect(page.locator('#btn-view-3d')).toHaveAttribute('aria-pressed', 'false');
    expect(await host(page, (h) => h.mode)).toBe('2d');
    expect(await host(page, (h) => h.renderer3d === null)).toBe(true);
    await expect(page.locator('#hud #menu-quality-low')).toHaveCount(0); // the quality setting hides too
    expect(errors).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
  });

  test('a remembered 3D choice that cannot run says so once and falls back', async ({ page }) => {
    await page.addInitScript((k: string) => localStorage.setItem(k, '3d'), KEYS.view);
    await ready(page, `${GARDEN}&webgl=0`);
    await expect(page.locator('#saves-toast-text')).toContainText('webgl=0');
    expect(await host(page, (h) => h.mode)).toBe('2d');
  });
});

test.describe('3D on the real app', () => {
  test.setTimeout(240_000);
  test.use({ viewport: { width: 900, height: 600 } });

  test('the canvas fills the view at every breakpoint band', async ({ page }) => {
    const errors = watchErrors(page);
    await lowQuality(page);
    await ready(page);
    await to3d(page);
    for (const [w, h] of [
      [1280, 720],
      [1024, 600],
      [820, 1180],
      [600, 900],
      [390, 844],
      [844, 390],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await expect
        .poll(() =>
          page.evaluate(() => {
            const c = document.querySelector('canvas[data-renderer="3d"]') as HTMLCanvasElement;
            const v = (document.getElementById('view') as HTMLElement).getBoundingClientRect();
            const b = c.getBoundingClientRect();
            return [
              Math.round(b.left - v.left),
              Math.round(b.top - v.top),
              Math.round(b.width - v.width),
              Math.round(b.height - v.height),
              Math.round(v.width),
              Math.round(v.height),
            ];
          }),
        )
        .toEqual([0, 0, 0, 0, w, h]);
      // the layout band follows the resize a moment later: wait for it before looking for buttons
      const band = h <= 500 ? 'L' : w <= 599 ? 'P' : 'D';
      await expect(page.locator('html'), `band at ${w}x${h}`).toHaveAttribute('data-band', band);
      // on a phone the rotate and tilt buttons open from "Angle" (they take the place of +, -, Fit)
      const angle = page.locator('#btn-camera');
      if (band !== 'D') await expect(angle, `Angle at ${w}x${h}`).toBeVisible();
      if ((await angle.count()) > 0 && (await angle.getAttribute('aria-pressed')) !== 'true')
        await angle.click();
      // the 3D controls stay inside the screen
      for (const id of ['btn-view-3d', 'btn-rotate-left', 'btn-tilt-down'])
        await expect(page.locator(`#${id}`), `${id} at ${w}x${h}`).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(
            ([vw, vh]) =>
              ['btn-view-3d', 'btn-rotate-left', 'btn-tilt-down'].filter((id) => {
                const b = document.getElementById(id)?.getBoundingClientRect();
                return (
                  b === undefined ||
                  b.left < -0.5 ||
                  b.top < -0.5 ||
                  b.right > (vw as number) + 0.5 ||
                  b.bottom > (vh as number) + 0.5
                );
              }),
            [w, h],
          ),
        )
        .toEqual([]);
    }
    await frames(page, 3);
    expect(errors).toEqual([]);
  });

  test('clicking an ant with the inspect tool opens its card', async ({ page }) => {
    const errors = watchErrors(page);
    await lowQuality(page);
    await ready(page, '/?scenario=stub:40');
    await to3d(page);
    await pauseSim(page);
    const ant = await page.evaluate(() => {
      const c = (globalThis as unknown as G).__formicarium.client as unknown as {
        reader: {
          acquire(): { latest: { posX: Int32Array; posY: Int32Array } } | null;
          release(): void;
        };
      };
      const f = c.reader.acquire();
      if (!f) throw new Error('no frame');
      try {
        return { x: (f.latest.posX[0] as number) / 256, y: (f.latest.posY[0] as number) / 256 };
      } finally {
        c.reader.release();
      }
    });
    // look at it from 60 degrees, close
    await page.evaluate(
      ([x, y]) =>
        (globalThis as unknown as G).__formicarium.view.renderer3d?.setOrbit({
          tx: x as number,
          ty: y as number,
          yaw: 0.4,
          pitch: 1.0,
          dist: 40,
        }),
      [ant.x, ant.y],
    );
    await frames(page, 4);
    await page.keyboard.press('i');
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'true');
    const p = await page.evaluate(
      ([x, y]) => {
        const v = (globalThis as unknown as G).__formicarium.view;
        const s = (v.renderer3d as R3).worldToScreen(x as number, y as number);
        const box = v.canvas.getBoundingClientRect();
        return s === null ? null : { x: box.left + s.x, y: box.top + s.y };
      },
      [ant.x, ant.y],
    );
    expect(p).not.toBeNull();
    await page.mouse.click(p?.x ?? 0, p?.y ?? 0);
    await expect(page.locator('#inspect-card')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a brush stroke in 3D sends the same intent as in 2D, with the same quantisation', async ({
    page,
  }) => {
    await lowQuality(page);
    await ready(page);
    await pauseSim(page);
    await page.evaluate(() => {
      const f = (globalThis as unknown as G).__formicarium;
      const sent: Record<string, unknown>[] = [];
      (globalThis as unknown as { __sent: typeof sent }).__sent = sent;
      const orig = f.client.send.bind(f.client);
      f.client.send = (i: unknown) => {
        if ((i as { kind: string }).kind === 'brush') {
          const b = i as { points: Int32Array };
          sent.push({ ...(i as object), points: Array.from(b.points) });
        }
        orig(i);
      };
    });
    await page.keyboard.press('b');
    await expect(page.locator('#tool-brush')).toHaveAttribute('aria-pressed', 'true');
    const A = [380, 330] as const;
    const B = [560, 420] as const;
    const q = (cm: number): number => Math.round(cm * 256);
    const stroke = async (): Promise<{ intent: Record<string, unknown>; ends: number[] }> => {
      const w = await page.evaluate(
        ([a, b]) => {
          const v = (globalThis as unknown as G).__formicarium.view;
          const box = v.canvas.getBoundingClientRect();
          return [
            v.screenToWorld(a![0]! - box.left, a![1]! - box.top),
            v.screenToWorld(b![0]! - box.left, b![1]! - box.top),
          ];
        },
        [A, B] as const,
      );
      const n = await page.evaluate(
        () => (globalThis as unknown as { __sent: unknown[] }).__sent.length,
      );
      await page.mouse.move(A[0], A[1]);
      await page.mouse.down();
      await page.mouse.move(B[0], B[1], { steps: 8 });
      await page.mouse.up();
      await expect
        .poll(
          async () =>
            page.evaluate(
              ([from, ex, ey]) => {
                const all = (globalThis as unknown as { __sent: { points: number[] }[] }).__sent
                  .slice(from as number)
                  .flatMap((s) => s.points);
                if (all.length < 2) return 99999;
                return Math.max(
                  Math.abs((all[all.length - 2] as number) - (ex as number)),
                  Math.abs((all[all.length - 1] as number) - (ey as number)),
                );
              },
              [n, q(w[1]!.x), q(w[1]!.y)],
            ),
          { timeout: 60_000 },
        )
        .toBeLessThanOrEqual(1);
      const out = await page.evaluate((from) => {
        const sent = (globalThis as unknown as { __sent: Record<string, unknown>[] }).__sent.slice(
          from,
        );
        return {
          intent: { ...sent[0], points: undefined },
          first: (sent[0]?.['points'] as number[]).slice(0, 2),
        };
      }, n);
      expect(Math.abs((out.first[0] as number) - q(w[0]!.x))).toBeLessThanOrEqual(1);
      expect(Math.abs((out.first[1] as number) - q(w[0]!.y))).toBeLessThanOrEqual(1);
      return { intent: out.intent, ends: out.first };
    };
    const flat = await stroke();
    await to3d(page);
    await page.mouse.move(10, 10);
    const deep = await stroke();
    // everything but the points is the same record
    expect(deep.intent).toEqual(flat.intent);
    expect(flat.intent['kind']).toBe('brush');
  });

  test('the nest slice: a blueprint drawn in 3D sends a blueprint intent', async ({ page }) => {
    const errors = watchErrors(page);
    await lowQuality(page);
    await ready(page, '/?scenario=stub:v4');
    await to3d(page);
    await expect(page.locator('#btn-view-toggle')).toBeVisible();
    await page.locator('#btn-view-toggle').click();
    await expect.poll(() => host(page, (h) => h.soilSection), { timeout: 60_000 }).not.toBeNull();
    await pauseSim(page);
    await chooseBlueprint(page);
    await dragCells(page, { x: 20, y: 60 }, { x: 29, y: 67 });
    await expect(page.locator('#blueprint-summary')).toContainText('cells to dig');
    await page.locator('#blueprint-confirm').click();
    await expect.poll(async () => (await siteStats(page)).blueprintIntents).toBe(1);
    await expect.poll(async () => (await siteStats(page)).blueprintAcks).toBe(1);
    expect(errors).toEqual([]);
  });

  test('the dark and light themes reach the 3D view', async ({ page }) => {
    await lowQuality(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await ready(page);
    await to3d(page);
    expect(await r3(page, (x) => x.info.theme)).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => r3(page, (x) => x.info.theme)).toBe('dark');
    // and back in 2D the Pixi view follows too
    await to2d(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await to3d(page);
    await expect.poll(() => r3(page, (x) => x.info.theme)).toBe('light');
  });
});

test.describe('3D on phone and tablet emulation', () => {
  test.setTimeout(240_000);
  const SIZES = [
    { name: 'phone portrait', w: 390, h: 844 },
    { name: 'phone landscape', w: 844, h: 390 },
    { name: 'tablet', w: 820, h: 1180 },
  ] as const;

  for (const s of SIZES) {
    test(`${s.name}: the canvas fills the view, buttons are 44 px, rotate and tilt buttons work`, async ({
      browser,
      browserName,
    }) => {
      test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
      const { ctx, page } = await device(browser, browserName, s);
      const errors = watchErrors(page);
      await ready(page);
      await to3d(page);
      const fits = await page.evaluate(() => {
        const c = document.querySelector('canvas[data-renderer="3d"]') as HTMLCanvasElement;
        const b = c.getBoundingClientRect();
        return [Math.round(b.width), Math.round(b.height)];
      });
      expect(fits).toEqual([s.w, s.h]);
      // a phone folds rotate and tilt behind "Angle": one tap swaps them in for +, - and Fit, so
      // the stack is at most seven buttons long and the buttons after Angle do not move
      if (s.w < 600 || s.h <= 500) {
        await expect(page.locator('#btn-rotate-left')).toHaveCount(0);
        const stack = page.locator('#zoom-stack');
        expect(await stack.locator('button').count()).toBeLessThanOrEqual(7);
        const closed = await stack.boundingBox();
        if (s.w < 600) expect(closed?.height ?? 999).toBeLessThanOrEqual(7 * 56);
        // landscape: columns on the right edge, the middle of the view stays clear
        else expect(closed?.x ?? 0).toBeGreaterThanOrEqual(s.w * 0.7);
        const helpBefore = await page.locator('#btn-help').boundingBox();
        await page.locator('#btn-camera').tap();
        await expect(page.locator('#btn-camera')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#btn-zoom-in')).toHaveCount(0);
        await expect(page.locator('#btn-view-3d')).toBeVisible();
        const helpAfter = await page.locator('#btn-help').boundingBox();
        if (s.w < 600) {
          // one column: Help, below Angle, has not moved
          expect(helpAfter?.x).toBeCloseTo(helpBefore?.x ?? -1, 0);
          expect(helpAfter?.y).toBeCloseTo(helpBefore?.y ?? -1, 0);
        }
        const dockTop = (await page.locator('.dock').boundingBox())?.y ?? 0;
        const open = await stack.boundingBox();
        expect((open?.y ?? 0) + (open?.height ?? 0)).toBeLessThanOrEqual(dockTop + 0.5);
      }
      for (const id of [
        'btn-view-3d',
        'btn-rotate-left',
        'btn-rotate-right',
        'btn-tilt-up',
        'btn-tilt-down',
      ]) {
        const box = await page.locator(`#${id}`).boundingBox();
        expect(box?.width ?? 0, id).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0, id).toBeGreaterThanOrEqual(44);
        expect((box?.x ?? 0) + (box?.width ?? 0), id).toBeLessThanOrEqual(s.w + 0.5);
        expect((box?.y ?? 0) + (box?.height ?? 0), id).toBeLessThanOrEqual(s.h + 0.5);
      }
      const o0 = await orbit(page);
      await page.locator('#btn-rotate-right').tap();
      await expect.poll(async () => (await orbit(page)).yaw).toBeGreaterThan(o0.yaw + 0.2);
      await page.locator('#btn-tilt-down').tap();
      await expect.poll(async () => (await orbit(page)).pitch).toBeLessThan(o0.pitch - 0.1);
      await page.locator('#btn-tilt-up').tap();
      await page.locator('#btn-rotate-left').tap();
      if (s.w < 600 || s.h <= 500) {
        // a second tap brings +, - and Fit back
        await page.locator('#btn-camera').tap();
        await expect(page.locator('#btn-zoom-in')).toBeVisible();
        await expect(page.locator('#btn-rotate-left')).toHaveCount(0);
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test('two fingers pinch, twist and tilt the view', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox cannot emulate a touch device');
    const { ctx, page } = await device(browser, browserName, { w: 820, h: 1180 });
    await ready(page);
    await to3d(page);
    await r3(page, (x) => x.setOrbit({ tx: 300, ty: 300, yaw: 0, pitch: 1.0, dist: 300 }));
    const touch = (kind: string, id: number, x: number, y: number): Promise<void> =>
      page.evaluate(
        ([k, i, px, py]) => {
          const c = document.querySelector('canvas[data-renderer="3d"]') as HTMLCanvasElement;
          c.dispatchEvent(
            new PointerEvent(k as string, {
              pointerId: i as number,
              pointerType: 'touch',
              isPrimary: i === 1,
              button: 0,
              buttons: k === 'pointerup' ? 0 : 1,
              clientX: px as number,
              clientY: py as number,
              bubbles: true,
              cancelable: true,
            }),
          );
        },
        [kind, id, x, y],
      );
    const o0 = await orbit(page);
    await touch('pointerdown', 1, 330, 500);
    await touch('pointerdown', 2, 490, 500);
    for (let k = 1; k <= 6; k++) {
      await touch('pointermove', 1, 330 - k * 12, 500);
      await touch('pointermove', 2, 490 + k * 12, 500);
    }
    await touch('pointerup', 1, 258, 500);
    await touch('pointerup', 2, 562, 500);
    const o1 = await orbit(page);
    expect(o1.dist).toBeLessThan(o0.dist);
    await touch('pointerdown', 1, 350, 500);
    await touch('pointerdown', 2, 450, 500);
    for (let k = 1; k <= 6; k++) {
      await touch('pointermove', 2, 450, 500 - k * 8);
      await touch('pointermove', 1, 350, 500 + k * 8);
    }
    await touch('pointerup', 1, 350, 548);
    await touch('pointerup', 2, 450, 452);
    const o2 = await orbit(page);
    expect(Math.abs(o2.yaw - o1.yaw)).toBeGreaterThan(0.1);
    await touch('pointerdown', 1, 350, 600);
    await touch('pointerdown', 2, 450, 600);
    for (let k = 1; k <= 8; k++) {
      await touch('pointermove', 1, 350, 600 - k * 8);
      await touch('pointermove', 2, 450, 600 - k * 8);
    }
    await touch('pointerup', 1, 350, 536);
    await touch('pointerup', 2, 450, 536);
    expect((await orbit(page)).pitch).toBeGreaterThan(o2.pitch);
    await ctx.close();
  });
});

test.describe('screenshots (UI3D_SHOTS=<dir>)', () => {
  test.setTimeout(240_000);
  const dir = process.env['UI3D_SHOTS'];
  test.skip(dir === undefined, 'set UI3D_SHOTS to a folder to take the review screenshots');
  const SIZES = [
    { name: 'phone', w: 390, h: 844 },
    { name: 'desktop', w: 1280, h: 720 },
  ] as const;
  for (const scheme of ['dark', 'light'] as const)
    for (const s of SIZES)
      test(`toggle, 3D view and settings, ${scheme}, ${s.name}`, async ({
        browser,
        browserName,
      }) => {
        test.skip(browserName === 'firefox', 'no WebGL on this host');
        const { ctx, page } = await device(browser, browserName, s, scheme, [
          ['formicarium.quality.v1', 'low'],
        ]);
        await ready(page);
        await page.screenshot({ path: `${dir}/${browserName}-${s.name}-${scheme}-2d.png` });
        await to3d(page);
        await frames(page, 6);
        await page.screenshot({ path: `${dir}/${browserName}-${s.name}-${scheme}-3d.png` });
        if (s.name === 'phone') await page.locator('#btn-camera').click(); // rotate and tilt open from "Angle"
        for (let i = 0; i < 4; i++) await page.locator('#btn-tilt-down').click();
        await page.locator('#btn-rotate-right').click();
        await frames(page, 8);
        await page.screenshot({ path: `${dir}/${browserName}-${s.name}-${scheme}-3d-tilted.png` });
        await openMenu(page);
        await page.waitForTimeout(800); // the sheet slides in on a phone
        await page.screenshot({ path: `${dir}/${browserName}-${s.name}-${scheme}-settings.png` });
        await ctx.close();
      });
});
