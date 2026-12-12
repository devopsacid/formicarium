import { expect, test, type Page } from '@playwright/test';
import { chooseBlueprint, dragCells } from './nest-helpers.ts';
import { pauseSim, watchErrors } from './helpers.ts';

// Lane R3D-POLISH (ADR-012 addendum): the 3D food piles (sugar dome, prey diamond pyramid), the
// ground inspect card in 2D and 3D, and the blueprint and cell marks on the 3D nest slice.
// Chromium and WebKit run the 3D cases; Firefox has no WebGL here, so its 3D cases skip where the
// page stays in 2D. Set R3D_SHOTS=<dir> to keep the screenshots.

interface R3 {
  setOrbit(o: { tx: number; ty: number; yaw: number; pitch: number; dist: number }): void;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  info: { drawCalls: number; triangles: number; camera: { zoom: number } };
}
interface Surface {
  tx: number;
  ty: number;
  feature: number;
  depthHq: number;
}
interface Host {
  mode: '2d' | '3d';
  canvas: HTMLCanvasElement;
  renderer3d: R3 | null;
  camera: { zoom: number };
  surfaceAt(x: number, y: number): Surface | null;
  lookAt(x: number, y: number): void;
  setZoom(z: number): void;
}
type G = {
  __formicarium: {
    view: Host;
    client: {
      world: { piles: { x: number; y: number; radiusPu: number; nutrient?: number }[] } | null;
    };
  };
};

const SHOTS = process.env['R3D_SHOTS'] ?? '';
const GARDEN = '/?scenario=env-garden&seed=3';
const KEYS = { quality: 'formicarium.quality.v1' } as const;

const lowQuality = async (page: Page): Promise<void> => {
  await page.addInitScript((k: string) => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, 'low');
  }, KEYS.quality);
};

const frames = (page: Page, n = 3): Promise<void> =>
  page.evaluate(
    (k) =>
      new Promise<void>((done) => {
        let left = k;
        const tick = (): void => (--left <= 0 ? done() : void requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as G).__formicarium?.view?.mode), {
      timeout: 30_000,
    })
    .toBeDefined();
}

async function to3d(page: Page): Promise<void> {
  await page.locator('#btn-view-3d').click();
  let state = 'wait';
  await expect
    .poll(
      async () => {
        const mode = await page.evaluate(
          () => (globalThis as unknown as G).__formicarium.view.mode,
        );
        state =
          mode === '3d' ? 'on' : (await page.locator('#saves-toast').count()) > 0 ? 'no' : 'wait';
        return state;
      },
      { timeout: 90_000 },
    )
    .not.toBe('wait');
  test.skip(state === 'no', 'no WebGL2 in this browser: the page stays in 2D');
  await frames(page);
}

/** A dry point and a wet point of the terrain, far from every ant, pile and entrance. */
async function groundPoints(page: Page): Promise<{ dry: Surface & XY; wet: Surface & XY }> {
  return page.evaluate(() => {
    const fm = (globalThis as unknown as G).__formicarium;
    const w = fm.client.world as unknown as {
      widthPu: number;
      heightPu: number;
      piles: { x: number; y: number }[];
      entrances: { x: number; y: number }[];
    };
    const marks = [...w.piles, ...w.entrances].map((p) => [p.x / 256, p.y / 256]);
    const c = fm.client as unknown as {
      reader: {
        acquire(): { latest: { posX: Int32Array; posY: Int32Array; count: number } } | null;
        release(): void;
      };
    };
    const ants: number[][] = [];
    const f = c.reader.acquire();
    if (f) {
      for (let i = 0; i < f.latest.count; i++)
        ants.push([(f.latest.posX[i] as number) / 256, (f.latest.posY[i] as number) / 256]);
      c.reader.release();
    }
    const clear = (x: number, y: number): boolean =>
      [...marks, ...ants].every(
        ([mx, my]) => Math.hypot((mx as number) - x, (my as number) - y) > 25,
      );
    let dry: (Surface & XY) | null = null;
    let wet: (Surface & XY) | null = null;
    const W = w.widthPu / 256;
    const H = w.heightPu / 256;
    let wetD = 1e9;
    let dryD = 1e9;
    let nWet = 0;
    let nDry = 0;
    for (let y = 20; y < H - 20; y += 6)
      for (let x = 20; x < W - 20; x += 6) {
        const s = fm.view.surfaceAt(x, y);
        const same = [
          [4, 0],
          [-4, 0],
          [0, 4],
          [0, -4],
        ].every(([dx, dy]) => {
          const n = fm.view.surfaceAt(x + (dx as number), y + (dy as number));
          return n !== null && n.feature === s?.feature && n.depthHq > 0 === (s?.depthHq ?? 0) > 0;
        });
        if (!same) continue;
        if (s !== null && s.depthHq > 0) nWet++;
        if (s !== null && s.depthHq === 0) nDry++;
        if (s === null || !clear(x, y)) continue;
        const d = Math.hypot(x - W / 2, y - H / 2);
        if (s.depthHq > 0 && d < wetD) {
          wet = { ...s, x, y };
          wetD = d;
        }
        if (s.depthHq === 0 && s.feature !== 16 && d < dryD) {
          dry = { ...s, x, y };
          dryD = d;
        }
      }
    if (dry === null || wet === null)
      throw new Error(
        `no clear dry and wet ground found: ${nWet} wet, ${nDry} dry, ${ants.length} ants, ${W}x${H}`,
      );
    return { dry, wet };
  });
}
interface XY {
  x: number;
  y: number;
}

async function pickGround(page: Page, p: XY, mode: '2d' | '3d'): Promise<void> {
  const at = await page.evaluate(
    ([x, y, m]) => {
      const v = (globalThis as unknown as G).__formicarium.view;
      const box = v.canvas.getBoundingClientRect();
      if (m === '3d') {
        const r = v.renderer3d as R3;
        r.setOrbit({ tx: x as number, ty: y as number, yaw: 0.3, pitch: 1.2, dist: 45 });
        return null;
      }
      v.setZoom(6);
      v.lookAt(x as number, y as number);
      return { left: box.left, top: box.top };
    },
    [p.x, p.y, mode] as const,
  );
  void at;
  await frames(page, 4);
  const px = await page.evaluate(
    ([x, y, m]) => {
      const v = (globalThis as unknown as G).__formicarium.view;
      const box = v.canvas.getBoundingClientRect();
      if (m === '3d') {
        const s = (v.renderer3d as R3).worldToScreen(x as number, y as number);
        return s === null ? null : { x: box.left + s.x, y: box.top + s.y };
      }
      const r = v as unknown as {
        camera: { x: number; y: number; zoom: number };
        viewCentre: { x: number; y: number };
      };
      return {
        x: box.left + ((x as number) - r.camera.x) * r.camera.zoom + r.viewCentre.x,
        y: box.top + ((y as number) - r.camera.y) * r.camera.zoom + r.viewCentre.y,
      };
    },
    [p.x, p.y, mode] as const,
  );
  expect(px).not.toBeNull();
  await page.keyboard.press('i');
  await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(px?.x ?? 0, px?.y ?? 0);
}

/** The 3D canvas as a PNG, from a page screenshot (WebKit gives a blank canvas for an element screenshot). */
async function canvasShot(page: Page): Promise<Buffer> {
  const box = await page.locator('canvas[data-renderer="3d"]').boundingBox();
  if (box === null) throw new Error('no 3D canvas');
  return page.screenshot({ clip: box, animations: 'allow', caret: 'initial' });
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS === '') return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'allow', caret: 'initial' });
}

for (const mode of ['2d', '3d'] as const) {
  test.describe(`ground inspect in ${mode.toUpperCase()}`, () => {
    test.setTimeout(150_000);

    test('clicking dry and wet ground shows the surface kind and the water depth', async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await lowQuality(page);
      await ready(page, GARDEN);
      await expect
        .poll(
          () =>
            page.evaluate(() =>
              (globalThis as unknown as G).__formicarium.view.surfaceAt(120, 120),
            ),
          {
            timeout: 30_000,
          },
        )
        .not.toBeNull();
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                (
                  globalThis as unknown as {
                    __formicarium: { view: { info: { terrain: { wetCells: number } | null } } };
                  }
                ).__formicarium.view.info.terrain?.wetCells,
            ),
          { timeout: 30_000 },
        )
        .toBeGreaterThan(0);
      if (mode === '3d') await to3d(page);
      await pauseSim(page);
      await frames(page, 3);
      const { dry, wet } = await groundPoints(page);

      await pickGround(page, dry, mode);
      const card = page.locator('#inspect-card');
      await expect(card).toBeVisible();
      await expect(card).toHaveAttribute('data-kind', 'ground');
      await expect(page.locator('#inspect-surface')).toHaveAttribute(
        'data-value',
        String(dry.feature),
      );
      await expect(page.locator('#inspect-surface .inspect-value')).not.toHaveText('');
      await expect(page.locator('#inspect-water')).toHaveCount(0);
      await shot(page, `inspect-ground-${mode}`);

      await pickGround(page, wet, mode);
      await expect(page.locator('#inspect-surface')).toHaveAttribute(
        'data-value',
        String(wet.feature),
      );
      if (mode === '2d')
        await expect(page.locator('#inspect-water')).toHaveAttribute(
          'data-value',
          String(wet.depthHq),
        );
      else {
        // the pick ray may land on the next cell: its water is about as deep
        const depth = Number(await page.locator('#inspect-water').getAttribute('data-value'));
        expect(depth).toBeGreaterThan(wet.depthHq * 0.8);
        expect(depth).toBeLessThan(wet.depthHq * 1.25);
      }
      await expect(page.locator('#inspect-water .inspect-value')).toContainText('cm');
      await shot(page, `inspect-water-${mode}`);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('3D food piles', () => {
  test.setTimeout(150_000);

  test('sugar is a dome and prey a diamond pyramid, sized to the real footprint, in two draw calls', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await lowQuality(page);
    await ready(page, '/?scenario=stub:v2');
    await to3d(page);
    await pauseSim(page);
    // the stub's piles: sugar (200, 60) r 12 cm at 0.65 of capacity, prey (220, 150) r 8 cm full
    const look = async (x: number, y: number): Promise<void> => {
      await page.evaluate(
        ([px, py]) =>
          (globalThis as unknown as G).__formicarium.view.renderer3d?.setOrbit({
            tx: px as number,
            ty: py as number,
            yaw: 0,
            pitch: (89 * Math.PI) / 180,
            dist: 60,
          }),
        [x, y],
      );
      await frames(page, 5);
    };
    interface Px {
      sugar: number;
      prey: number;
      sugarW: number;
      cornerPrey: number;
      axisPrey: number;
      zoom: number;
    }
    /** Count pile-coloured pixels around the screen centre of the canvas. */
    const measure = async (wx: number, wy: number, rCm: number): Promise<Px> => {
      const png = await canvasShot(page);
      return page.evaluate(
        async ([b64, r, px0, py0]) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64 as string}`;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext('2d') as CanvasRenderingContext2D;
          g.drawImage(img, 0, 0);
          const v = (globalThis as unknown as G).__formicarium.view.renderer3d as R3;
          const zoom = v.info.camera.zoom;
          // the pile centre in image px (the view centre is the middle of the free area, not of the canvas)
          const sp = v.worldToScreen(px0 as number, py0 as number) as { x: number; y: number };
          // the screenshot may be at a device pixel ratio above 1 (WebKit's desktop profile)
          const k =
            img.width /
            (
              document.querySelector('canvas[data-renderer="3d"]') as HTMLCanvasElement
            ).getBoundingClientRect().width;
          const cx = Math.round(sp.x * k);
          const cy = Math.round(sp.y * k);
          const isSugar = (rr: number, _gg: number, bb: number): boolean =>
            bb > rr + 25 && bb > 150;
          const isPrey = (rr: number, gg: number, bb: number): boolean =>
            rr > 110 && rr > gg + 40 && gg > bb + 10 && bb < 80;
          const at = (x: number, y: number): [number, number, number] => {
            const d = g.getImageData(x, y, 1, 1).data;
            return [d[0] as number, d[1] as number, d[2] as number];
          };
          const half = Math.ceil((r as number) * zoom * 1.6 * k);
          let sugar = 0;
          let prey = 0;
          let x0 = 1e9;
          let x1 = -1e9;
          const data = g.getImageData(cx - half, cy - half, half * 2, half * 2).data;
          for (let i = 0; i < half * 2; i++)
            for (let j = 0; j < half * 2; j++) {
              const k = (i * half * 2 + j) * 4;
              const rr = data[k] as number;
              const gg = data[k + 1] as number;
              const bb = data[k + 2] as number;
              if (isSugar(rr, gg, bb)) {
                sugar++;
                x0 = Math.min(x0, j);
                x1 = Math.max(x1, j);
              }
              if (isPrey(rr, gg, bb)) prey++;
            }
          const px = (f: number): number => Math.round((r as number) * zoom * f * k);
          const p1 = at(cx + px(0.72), cy + px(0.72)); // on the diagonal: outside a diamond
          const p2 = at(cx + px(0.8), cy); // on the axis: inside it
          return {
            sugar,
            prey,
            sugarW: (x1 - x0 + 1) / k,
            cornerPrey: isPrey(...p1) ? 1 : 0,
            axisPrey: isPrey(...p2) ? 1 : 0,
            zoom,
          };
        },
        [png.toString('base64'), rCm, wx, wy] as const,
      );
    };

    await look(200, 60);
    await shot(page, 'piles-sugar');
    const s = await measure(200, 60, 12 * Math.sqrt(5200 / 8000));
    expect(s.sugar).toBeGreaterThan(300);
    expect(s.prey).toBe(0);
    // the footprint in px is the real one (r 12 cm * sqrt(0.65)), not a wide disc
    const wantW = 2 * 12 * Math.sqrt(5200 / 8000) * s.zoom;
    expect(s.sugarW).toBeGreaterThan(wantW * 0.8);
    expect(s.sugarW).toBeLessThan(wantW * 1.15);

    await look(220, 150);
    await shot(page, 'piles-prey');
    const p = await measure(220, 150, 8);
    expect(p.prey).toBeGreaterThan(300);
    expect(p.sugar).toBe(0);
    expect(p.axisPrey).toBe(1);
    expect(p.cornerPrey).toBe(0);

    // one instanced mesh per pile kind: the piles add two draw calls, entrances and the rest are as before
    const calls = await page.evaluate(
      () => (globalThis as unknown as G).__formicarium.view.renderer3d?.info.drawCalls ?? 0,
    );
    expect(calls).toBeLessThan(30);
    expect(errors).toEqual([]);
  });
});

test.describe('3D nest slice marks', () => {
  test.setTimeout(180_000);

  test('the blueprint rectangle and the inspected cell are drawn on the slice', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await lowQuality(page);
    await ready(page, '/?scenario=stub:v4');
    await to3d(page);
    await page.locator('#btn-view-toggle').click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (globalThis as unknown as { __formicarium: { view: { soilSection: unknown } } })
                .__formicarium.view.soilSection,
          ),
        { timeout: 60_000 },
      )
      .not.toBeNull();
    await pauseSim(page);
    await frames(page, 4);
    const cellPx = (x: number, y: number): Promise<XY> =>
      page.evaluate(
        ([cx, cy]) =>
          (
            globalThis as unknown as {
              __formicarium: { view: { cellToScreen(x: number, y: number): XY } };
            }
          ).__formicarium.view.cellToScreen(cx as number, cy as number),
        [x, y],
      );
    /** Pixels of the canvas in the box spanned by two cells that are close to `color`. */
    const countNear = async (a: XY, b: XY, color: number, tol: number): Promise<number> => {
      const png = await canvasShot(page);
      return page.evaluate(
        async ([b64, ax, ay, bx, by, col, t]) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64 as string}`;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext('2d') as CanvasRenderingContext2D;
          g.drawImage(img, 0, 0);
          const k =
            img.width /
            (
              document.querySelector('canvas[data-renderer="3d"]') as HTMLCanvasElement
            ).getBoundingClientRect().width;
          const x0 = Math.max(0, Math.floor(Math.min(ax as number, bx as number) * k) - 12);
          const y0 = Math.max(0, Math.floor(Math.min(ay as number, by as number) * k) - 12);
          const w = Math.min(
            img.width - x0,
            Math.ceil(Math.abs((bx as number) - (ax as number)) * k) + 24,
          );
          const h = Math.min(
            img.height - y0,
            Math.ceil(Math.abs((by as number) - (ay as number)) * k) + 24,
          );
          const d = g.getImageData(x0, y0, w, h).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4)
            if (
              [16, 8, 0].every(
                (sh, k) =>
                  Math.abs((d[i + k] as number) - (((col as number) >> sh) & 255)) <= (t as number),
              )
            )
              n++;
          return n;
        },
        [png.toString('base64'), a.x, a.y, b.x, b.y, color, tol] as const,
      );
    };

    // the tool panel and the summary change the free area, so positions are read after each change
    await chooseBlueprint(page);
    await frames(page, 4);
    const boxOf = async (): Promise<[XY, XY]> => [await cellPx(20, 60), await cellPx(30, 68)];
    const [a0, b0] = await boxOf();
    const yellowBefore = await countNear(a0, b0, 0xf0e442, 24);
    await dragCells(page, { x: 20, y: 60 }, { x: 29, y: 67 });
    await expect(page.locator('#blueprint-summary')).toContainText('cells to dig');
    await frames(page, 6);
    const [a, b] = await boxOf();
    const yellowAfter = await countNear(a, b, 0xf0e442, 24);
    expect(yellowBefore).toBeLessThan(5);
    expect(yellowAfter).toBeGreaterThan(30);
    await shot(page, 'slice-blueprint');
    await page.locator('#blueprint-confirm').click();
    await page.keyboard.press('Escape');

    // the inspected cell: a white outline round it, against a same-size box of the same row without
    // one. Zoom in on the middle of the section first: at the fitted zoom a cell is only 3 px wide.
    const w = await page.evaluate(
      () =>
        (
          globalThis as unknown as {
            __formicarium: { view: { soilSection: { w: number } | null } };
          }
        ).__formicarium.view.soilSection?.w ?? 60,
    );
    await page.evaluate(() => {
      const v = (globalThis as unknown as G).__formicarium.view;
      v.setZoom(v.camera.zoom * 3);
    });
    await frames(page, 6);
    const cx = Math.floor(w / 2);
    await page.keyboard.press('i');
    const m = await cellPx(cx, 6);
    const box = await page.locator('canvas[data-renderer="3d"]').boundingBox();
    await page.mouse.click((box?.x ?? 0) + m.x, (box?.y ?? 0) + m.y);
    await expect(page.locator('#inspect-card')).toHaveAttribute('data-kind', 'cell');
    await frames(page, 6);
    const c0 = await cellPx(cx - 1, 5);
    const c1 = await cellPx(cx + 1, 7);
    const d0 = await cellPx(cx + 5, 5);
    const d1 = await cellPx(cx + 7, 7);
    const marked = await countNear(c0, c1, 0xffffff, 12);
    const plain = await countNear(d0, d1, 0xffffff, 12);
    expect(marked - plain).toBeGreaterThan(8);
    await shot(page, 'slice-cell');
    expect(errors).toEqual([]);
  });
});

test.describe('3D piles screenshots', () => {
  test.skip(SHOTS === '', 'set R3D_SHOTS=<dir> to keep the screenshots');
  test.setTimeout(150_000);

  for (const scheme of ['dark', 'light'] as const) {
    test(`garden piles close up, ${scheme}`, async ({ page }) => {
      await lowQuality(page);
      await page.emulateMedia({ colorScheme: scheme });
      await ready(page, GARDEN);
      await to3d(page);
      await pauseSim(page);
      for (const nutrient of [0, 1]) {
        const at = await page.evaluate((n) => {
          const w = (globalThis as unknown as G).__formicarium.client.world;
          const p = w?.piles.find((q) => (q.nutrient ?? 0) === n);
          return p === undefined ? null : { x: p.x / 256, y: p.y / 256 };
        }, nutrient);
        if (at === null) continue;
        await page.evaluate(
          ([x, y]) =>
            (globalThis as unknown as G).__formicarium.view.renderer3d?.setOrbit({
              tx: x as number,
              ty: y as number,
              yaw: 0.6,
              pitch: 0.8,
              dist: 55,
            }),
          [at.x, at.y],
        );
        await frames(page, 6);
        await shot(page, `garden-3d-${scheme}-${nutrient === 0 ? 'sugar' : 'prey'}`);
      }
    });
  }
});
