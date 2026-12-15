import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers.ts';

// ADR-012 section 8 "3D e2e" (lane R3D), on the dev-only 3D page: the real `Renderer3D` over a
// real sim worker running `env-garden`. Chromium and WebKit run it; Firefox has no WebGL on this
// host or on CI and skips it (the fallback itself is tested in view3d-spike.spec.ts). The low preset and a small viewport keep software GL fast.

interface Orbit {
  tx: number;
  ty: number;
  yaw: number;
  pitch: number;
  dist: number;
}
interface R3 {
  orbitState: Orbit;
  camera: { x: number; y: number; zoom: number; viewW: number; viewH: number };
  info: {
    viewLayer: number;
    quality: string;
    footprint: { x0: number; y0: number; x1: number; y1: number };
    terrain: { tw: number; th: number } | null;
    tiles: number[];
    waterSheets: number;
    props: number;
  };
  screenToWorld(x: number, y: number): { x: number; y: number };
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  adoptCamera(cam: unknown, yaw?: number, pitch?: number): void;
  rotateBy(rad: number): void;
  tiltBy(dy: number): void;
  setQuality(q: string): void;
  setViewLayer(layer: number): void;
  soilSection: { w: number; d: number } | null;
  screenToCell(x: number, y: number, clamp?: boolean): { x: number; y: number } | null;
  setOrbit(o: Orbit): void;
}
type G = {
  __r3d: {
    renderer: R3;
    client: {
      subscribeSoil(n: number): void;
      stopSoil(): void;
    };
    strokes: number[][];
    world: { nests?: { layer: number }[] } | null;
    stats(): { frames: number };
  };
};

const open = async (page: Page, query = '', scenario = 'env-garden'): Promise<void> => {
  await page.goto(`/view3d-spike.html?scenario=${scenario}&quality=low${query}`);
  // the page sets `data-r3d=fallback` just before it navigates to the 2D app (no WebGL: Firefox
  // on this host and on CI), so the state, not the URL, decides
  let state = '';
  await expect
    .poll(
      async () => {
        if (new URL(page.url()).pathname === '/') return (state = 'fallback');
        state = await page
          .evaluate(() => document.documentElement.dataset['r3d'] ?? '')
          .catch(() => 'fallback');
        return state;
      },
      { timeout: 60_000 },
    )
    .toMatch(/running|fallback/);
  test.skip(state === 'fallback', 'no WebGL on this browser: fallback');
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as G).__r3d.renderer.info.terrain?.tw), {
      timeout: 60_000,
    })
    .toBeGreaterThan(0);
};
const r = <T>(page: Page, f: (r: R3) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(globalThis.__r3d.renderer)`) as Promise<T>;
const frames = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis as unknown as G).__r3d.stats().frames);
const orbit = (page: Page): Promise<Orbit> => r(page, (x) => ({ ...x.orbitState }));
const nextFrames = async (page: Page, n = 3): Promise<void> => {
  const f = await frames(page);
  await expect.poll(() => frames(page), { timeout: 60_000 }).toBeGreaterThan(f + n);
};

test.describe('3D view', () => {
  test.setTimeout(180_000);
  test.use({ viewport: { width: 800, height: 520 } });

  test('the canvas fills the viewport at every breakpoint band, with no console error', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await open(page);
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
            const c = document.querySelector('canvas') as HTMLCanvasElement;
            const b = c.getBoundingClientRect();
            return [
              Math.round(b.left),
              Math.round(b.top),
              Math.round(b.width),
              Math.round(b.height),
            ];
          }),
        )
        .toEqual([0, 0, w, h]);
      // the drawing buffer follows the CSS size (pixel ratio 1 on the low preset)
      await expect
        .poll(() =>
          page.evaluate(() => {
            const c = document.querySelector('canvas') as HTMLCanvasElement;
            return [c.width, c.height];
          }),
        )
        .toEqual([w, h]);
    }
    await nextFrames(page);
    expect(errors).toEqual([]);
  });

  test('the 2D camera maps to the 3D orbit and back: centre and zoom survive rotate and tilt', async ({
    page,
  }) => {
    await open(page);
    const out = await r(page, (x) => {
      const cam = {
        x: 210,
        y: 180,
        zoom: 2,
        viewW: x.camera.viewW,
        viewH: x.camera.viewH,
        worldW: 600,
        worldH: 600,
      };
      x.adoptCamera(cam);
      const a = { ...x.camera };
      x.rotateBy(1.1);
      x.tiltBy(60);
      const b = { ...x.camera };
      return { a, b, pitch: x.orbitState.pitch };
    });
    expect(out.a.x).toBeCloseTo(210, 3);
    expect(out.a.y).toBeCloseTo(180, 3);
    expect(out.a.zoom).toBeCloseTo(2, 5);
    expect(out.b.x).toBeCloseTo(210, 3);
    expect(out.b.zoom).toBeCloseTo(2, 5);
    expect(out.pitch).toBeLessThan((89 * Math.PI) / 180);
  });

  test('picking: the ground point under a pixel projects back to that pixel', async ({ page }) => {
    await open(page);
    await r(page, (x) => x.setOrbit({ tx: 300, ty: 300, yaw: 0.6, pitch: 0.9, dist: 260 }));
    await nextFrames(page);
    const pts = [
      [400, 260],
      [250, 330],
      [560, 420],
      [400, 100],
    ];
    for (const [sx, sy] of pts) {
      const back = await page.evaluate(
        ([x, y]) => {
          const rr = (globalThis as unknown as G).__r3d.renderer;
          const w = rr.screenToWorld(x as number, y as number);
          const s = rr.worldToScreen(w.x, w.y);
          return { w, s };
        },
        [sx, sy],
      );
      expect(back.s).not.toBeNull();
      expect(Math.abs((back.s?.x ?? 0) - (sx as number))).toBeLessThan(4);
      expect(Math.abs((back.s?.y ?? 0) - (sy as number))).toBeLessThan(4);
    }
  });

  test('mouse and keys: right drag orbits, the wheel zooms, Q E rotate, R F tilt, Home resets', async ({
    page,
  }) => {
    await open(page);
    await page.mouse.move(400, 260);
    const o0 = await orbit(page);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(470, 230, { steps: 5 });
    await page.mouse.up({ button: 'right' });
    const o1 = await orbit(page);
    expect(o1.yaw).not.toBeCloseTo(o0.yaw, 2);
    expect(o1.pitch).not.toBeCloseTo(o0.pitch, 2);

    await page.mouse.move(400, 260);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await orbit(page)).dist).toBeLessThan(o1.dist);

    // keys act per animation frame (about 2 per second on software GL): hold until it shows
    const hold = async (key: string, done: (o: Orbit) => boolean): Promise<void> => {
      await page.keyboard.down(key);
      await expect.poll(async () => done(await orbit(page)), { timeout: 30_000 }).toBe(true);
      await page.keyboard.up(key);
    };
    const yaw = (await orbit(page)).yaw;
    await hold('e', (o) => o.yaw > yaw + 0.05);
    const yaw2 = (await orbit(page)).yaw;
    await hold('q', (o) => o.yaw < yaw2 - 0.05);
    const p = (await orbit(page)).pitch;
    await hold('f', (o) => o.pitch < p - 0.03);
    const p2 = (await orbit(page)).pitch;
    await hold('r', (o) => o.pitch > p2 + 0.03);

    await page.keyboard.press('Home');
    const h = await orbit(page);
    expect(h.yaw).toBe(0);
    expect(h.pitch).toBeCloseTo((50 * Math.PI) / 180, 5); // Home returns to the tilted start view
    expect(h.tx).toBeCloseTo(300, 3);
  });

  test('touch: two fingers pinch to zoom, twist to rotate and drag together to tilt', async ({
    page,
  }) => {
    await open(page);
    await r(page, (x) => x.setOrbit({ tx: 300, ty: 300, yaw: 0, pitch: 1.0, dist: 300 }));
    const touch = (kind: string, id: number, x: number, y: number): Promise<void> =>
      page.evaluate(
        ([k, i, px, py]) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement;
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

    // pinch out: the distance shrinks
    const o0 = await orbit(page);
    await touch('pointerdown', 1, 380, 260);
    await touch('pointerdown', 2, 420, 260);
    for (let k = 1; k <= 6; k++) {
      await touch('pointermove', 1, 380 - k * 12, 260);
      await touch('pointermove', 2, 420 + k * 12, 260);
    }
    await touch('pointerup', 1, 308, 260);
    await touch('pointerup', 2, 492, 260);
    const o1 = await orbit(page);
    expect(o1.dist).toBeLessThan(o0.dist);

    // twist: finger 2 goes up while finger 1 goes down
    await touch('pointerdown', 1, 350, 260);
    await touch('pointerdown', 2, 450, 260);
    for (let k = 1; k <= 6; k++) {
      await touch('pointermove', 2, 450, 260 - k * 8);
      await touch('pointermove', 1, 350, 260 + k * 8);
    }
    await touch('pointerup', 1, 350, 308);
    await touch('pointerup', 2, 450, 212);
    const o2 = await orbit(page);
    expect(Math.abs(o2.yaw - o1.yaw)).toBeGreaterThan(0.1);

    // tilt: both fingers drag up together
    await touch('pointerdown', 1, 350, 300);
    await touch('pointerdown', 2, 450, 300);
    for (let k = 1; k <= 8; k++) {
      await touch('pointermove', 1, 350, 300 - k * 8);
      await touch('pointermove', 2, 450, 300 - k * 8);
    }
    await touch('pointerup', 1, 350, 236);
    await touch('pointerup', 2, 450, 236);
    const o3 = await orbit(page);
    expect(o3.pitch).toBeGreaterThan(o2.pitch);
  });

  test('a brush stroke writes the same quantised points as the world stroke', async ({ page }) => {
    await open(page, '&tool=brush');
    await r(page, (x) => x.setOrbit({ tx: 300, ty: 300, yaw: 0.3, pitch: 0.8, dist: 300 }));
    await nextFrames(page);
    const start = [380, 300] as const;
    const end = [520, 360] as const;
    const expected = await page.evaluate(
      ([a, b]) => {
        const rr = (globalThis as unknown as G).__r3d.renderer;
        return [rr.screenToWorld(a![0]!, a![1]!), rr.screenToWorld(b![0]!, b![1]!)];
      },
      [start, end] as const,
    );
    await page.mouse.move(start[0], start[1]);
    await page.mouse.down();
    await page.mouse.move(end[0], end[1], { steps: 8 });
    await page.mouse.up();
    const q = (cm: number): number => Math.round(cm * 256);
    const strokePoints = async (): Promise<number[]> =>
      (await page.evaluate(() => (globalThis as unknown as G).__r3d.strokes)).flat();
    // one batch leaves per animation frame (a few per second on software GL), so wait for the
    // last point to arrive: it is where the button came up
    await expect
      .poll(
        async () => {
          const p = await strokePoints();
          return Math.max(
            Math.abs((p[p.length - 2] as number) - q(expected[1]!.x)),
            Math.abs((p[p.length - 1] as number) - q(expected[1]!.y)),
          );
        },
        { timeout: 60_000 },
      )
      .toBeLessThanOrEqual(1);
    const pts = await strokePoints();
    // pu pairs: the first point is where the button went down
    expect(Math.abs((pts[0] as number) - q(expected[0]!.x))).toBeLessThanOrEqual(1);
    expect(Math.abs((pts[1] as number) - q(expected[0]!.y))).toBeLessThanOrEqual(1);
  });

  test('the footprint stays inside the 12-chunk focus square toward the horizon', async ({
    page,
  }) => {
    await open(page);
    await r(page, (x) => x.setOrbit({ tx: 300, ty: 300, yaw: 0.2, pitch: 0.27, dist: 200 }));
    await nextFrames(page);
    const f = await r(page, (x) => x.info.footprint);
    expect(f.x1 - f.x0).toBeLessThanOrEqual(12 * 128 + 1e-6);
    expect(f.y1 - f.y0).toBeLessThanOrEqual(12 * 128 + 1e-6);
    expect(f.x1 - f.x0).toBeGreaterThan(20);
  });

  test('terrain, props and water are drawn, and the preset can change live', async ({ page }) => {
    await open(page);
    await nextFrames(page);
    const i = await r(page, (x) => x.info);
    expect(i.terrain).toMatchObject({ tw: 300, th: 300 });
    expect(i.tiles.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(i.props).toBeGreaterThan(0);
    await r(page, (x) => x.setQuality('high'));
    await nextFrames(page);
    expect((await r(page, (x) => x.info)).quality).toBe('high');
  });

  test('the nest slice: selecting a nest layer shows its section and picks cells', async ({
    page,
  }) => {
    // env-garden starts with a founding queen and no nest; the bench scenario has four
    await open(page, '&ants=300', 'bench-20k-terrain');
    await page.evaluate(() => (globalThis as unknown as G).__r3d.client.subscribeSoil(0));
    const layer = await page.evaluate(
      () => (globalThis as unknown as G).__r3d.world?.nests?.[0]?.layer ?? 0,
    );
    expect(layer).toBeGreaterThanOrEqual(2);
    await page.evaluate((l) => (globalThis as unknown as G).__r3d.renderer.setViewLayer(l), layer);
    await expect.poll(() => r(page, (x) => x.soilSection), { timeout: 60_000 }).not.toBeNull();
    // the camera eases to face the slice
    await expect.poll(async () => (await orbit(page)).pitch, { timeout: 20_000 }).toBeLessThan(0.6);
    await nextFrames(page);
    const cell = await r(page, (x) => x.screenToCell(400, 300, true));
    expect(cell).not.toBeNull();
    expect(await r(page, (x) => x.info.viewLayer)).toBe(layer);
    await r(page, (x) => x.setViewLayer(0));
    await expect
      .poll(async () => (await orbit(page)).pitch, { timeout: 20_000 })
      .toBeGreaterThan(0.6);
  });
});
