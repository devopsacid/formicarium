import { type Page } from '@playwright/test';

/** Real sim (default scenario trail-toy), in both bridge modes. */
export const MODES = [
  { mode: 'shared', url: '/' },
  { mode: 'copy', url: '/?bridge=copy' },
] as const;

/** The stub backend (5,000 random-walk dots): visual and tool tests that need many dots. */
export const STUB_MODES = [
  { mode: 'shared', url: '/?scenario=stub:5000' },
  { mode: 'copy', url: '/?scenario=stub:5000&bridge=copy' },
] as const;

export interface Info {
  lod: 'close' | 'mid' | 'far';
  zoom: number;
  centerX: number;
  centerY: number;
  drawn: number;
  overlayChunks: number;
  visibleOverlayChunks: number;
  piles: number;
  entrances: number;
  pileRadiiCm: number[];
}
export interface Stats {
  brushIntents: number;
  brushAcks: number;
  focusIntents: number;
}

export const info = (page: Page): Promise<Info> =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __formicarium: { renderer: { info: Info } } }).__formicarium
        .renderer.info,
  );

export const stats = (page: Page): Promise<Stats> =>
  page.evaluate(
    () => (globalThis as unknown as { __formicarium: { stats: Stats } }).__formicarium.stats,
  );

/** Jump to an exact zoom (px per cm) about the view centre. */
export const setZoom = (page: Page, zoom: number): Promise<void> =>
  page.evaluate((z) => {
    (
      globalThis as unknown as { __formicarium: { renderer: { setZoom(z: number): void } } }
    ).__formicarium.renderer.setZoom(z);
  }, zoom);

export const screenToWorld = (
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([sx, sy]) =>
      (
        globalThis as unknown as {
          __formicarium: {
            renderer: { screenToWorld(x: number, y: number): { x: number; y: number } };
          };
        }
      ).__formicarium.renderer.screenToWorld(sx as number, sy as number),
    [x, y],
  );

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function hud(page: Page, id: string): Promise<string> {
  return (await page.locator(`#hud-${id}`).getAttribute('data-value')) ?? '';
}
export const tickOf = async (page: Page): Promise<number> => Number(await hud(page, 'tick'));

/** Count pixels of a canvas screenshot that satisfy `test` (decoded inside the page). */
export async function countPixels(
  page: Page,
  png: Buffer,
  predicate: 'bright' | 'yellow' | 'purple',
): Promise<number> {
  return page.evaluate(
    async ([b64, kind]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return -1;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] ?? 0;
        const g = d[i + 1] ?? 0;
        const bl = d[i + 2] ?? 0;
        if (kind === 'bright' && r > 150 && g > 150) n++;
        // food trail: yellow (240, 228, 66) blended over dark ground
        else if (kind === 'yellow' && r > 120 && g > 110 && bl < r * 0.6 && Math.abs(r - g) < 40)
          n++;
        // no entry: reddish purple (204, 121, 167)
        else if (kind === 'purple' && r > 100 && bl > 100 && g < r - 30 && g < bl - 20) n++;
      }
      return n;
    },
    [png.toString('base64'), predicate] as const,
  );
}

/** Screenshot of the part of the view that no panel covers (panels sit at the edges). */
export async function viewShot(page: Page): Promise<Buffer> {
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  return page.screenshot({
    clip: { x: 300, y: 70, width: vp.width - 600, height: vp.height - 160 },
  });
}

export const num = async (page: Page, id: string): Promise<number> => Number(await hud(page, id));

/** Run ticks while paused (debug `step` message, at most 100 per message) and wait until done. */
export async function stepTicks(page: Page, ticks: number): Promise<void> {
  const target = (await tickOf(page)) + ticks;
  await page.evaluate(() => {
    (
      globalThis as unknown as { __formicarium: { client: { setPaused(p: boolean): void } } }
    ).__formicarium.client.setPaused(true);
  });
  await page.waitForFunction(
    () =>
      (
        globalThis as unknown as { __formicarium: { store: { get(): { paused: boolean } } } }
      ).__formicarium.store.get().paused,
  );
  for (let left = ticks; left > 0; left -= 100) {
    await page.evaluate(
      (n) => {
        (
          globalThis as unknown as { __formicarium: { client: { step(n: number): void } } }
        ).__formicarium.client.step(n);
      },
      Math.min(100, left),
    );
    await page.waitForTimeout(20);
  }
  await page.waitForFunction(
    (t) =>
      (
        globalThis as unknown as { __formicarium: { store: { get(): { tick: number } } } }
      ).__formicarium.store.get().tick >= t,
    target,
    { timeout: 60_000 },
  );
}

/** Number of pixels whose colour differs noticeably between two PNG screenshots of equal size. */
export async function countChanged(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([b64a, b64b]) => {
      const load = async (b64: string): Promise<Uint8ClampedArray> => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      const [da, db] = [await load(b64a as string), await load(b64b as string)];
      let n = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d =
          Math.abs((da[i] ?? 0) - (db[i] ?? 0)) +
          Math.abs((da[i + 1] ?? 0) - (db[i + 1] ?? 0)) +
          Math.abs((da[i + 2] ?? 0) - (db[i + 2] ?? 0));
        if (d > 24) n++;
      }
      return n;
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}
