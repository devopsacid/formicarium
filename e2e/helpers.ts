import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

interface ScenarioFacts {
  id: string;
  antCount: number;
  foodPiles: unknown[];
}
const scenarios = JSON.parse(
  readFileSync(new URL('../packages/data/src/scenarios.json', import.meta.url), 'utf8'),
) as ScenarioFacts[];

/** Facts of a scenario from the data file, so tests follow retuning instead of hard-coding it. */
export function scenarioFacts(id: string): ScenarioFacts {
  const s = scenarios.find((x) => x.id === id);
  if (!s) throw new Error(`no scenario ${id}`);
  return s;
}

/** Real sim (default scenario trail-toy), in both bridge modes. */
export const MODES = [
  { mode: 'shared', url: '/?scenario=trail-toy' },
  { mode: 'copy', url: '/?scenario=trail-toy&bridge=copy' },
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
  pileNutrients: number[];
  pileFill: number[];
  nests: number;
  viewLayer: number;
  drawnByClass: number[];
  drawnCrumbs: number[];
  drawnMarkers: number[];
  previews: number;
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
    if (m.type() !== 'error') return;
    // WebKit's page.screenshot injects a stylesheet that our CSP refuses; the page's own CSP
    // behaviour is covered by csp.spec.ts, which never takes screenshots.
    if (/^Refused to apply a stylesheet/.test(m.text())) return;
    // WebKit logs the viewport meta key it does not know (iOS ignores `interactive-widget`: the page
    // sets --kb-inset from visualViewport instead)
    if (/Viewport argument key "interactive-widget"/.test(m.text())) return;
    // Playwright's Firefox driver (juggler) aborts the worker load when the page reloads; the
    // message names the driver's own chrome:// script, not the app.
    if (/NS_BINDING_ABORTED.*chrome:\/\/juggler\//.test(m.text())) return;
    errors.push(`console: ${m.text()}`);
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

/** Screenshot of the part of the view that no panel covers (panels at the sides, the dock below). */
export async function viewShot(page: Page): Promise<Buffer> {
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  return page.screenshot({
    ...SHOT,
    clip: { x: 300, y: 70, width: vp.width - 600, height: vp.height - 240 },
  });
}

/**
 * Screenshot options that add nothing to the page: by default WebKit's screenshots inject a
 * stylesheet (hide caret, freeze animations), which the page's CSP refuses and logs.
 */
export const SHOT = { animations: 'allow', caret: 'initial' } as const;

export const num = async (page: Page, id: string): Promise<number> => Number(await hud(page, id));

type Fm = {
  client: {
    status: { tick: number } | null;
    step(n: number): void;
    setPaused(p: boolean): void;
    world: { piles: { amount: number }[] } | null;
  };
  store: { get(): { paused: boolean; tick: number } };
};

/** Pause the sim and wait until the worker confirmed it. */
export async function pauseSim(page: Page): Promise<void> {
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
}

/** The worker's own tick (status messages), unlike the HUD tick which updates at 4 Hz. */
export const workerTick = (page: Page): Promise<number> =>
  page.evaluate(
    () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.status?.tick ?? -1,
  );

/** Run ticks while paused (debug `step` message, at most 100 per message) and wait until done. */
export async function stepTicks(page: Page, ticks: number): Promise<void> {
  await pauseSim(page);
  let target = await workerTick(page);
  const end = target + ticks;
  while (target < end) {
    const n = Math.min(100, end - target);
    target += n;
    await page.evaluate(
      (n) => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.step(n),
      n,
    );
    // the worker answers every step with a status message that carries its tick
    await page.waitForFunction(
      (t) =>
        ((globalThis as unknown as { __formicarium: Fm }).__formicarium.client.status?.tick ??
          -1) >= t,
      target,
      {
        timeout: 60_000,
      },
    );
  }
  await page.waitForFunction(
    (t) => (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get().tick >= t,
    end,
    { timeout: 60_000 },
  );
}

/**
 * After a pause: wait until the HUD tick equals the worker's final tick. (Two equal HUD reads
 * are not enough: the HUD updates at 4 Hz, so a running sim shows equal values too.)
 */
export async function settledTick(page: Page): Promise<number> {
  await page.waitForFunction(
    () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get().paused,
  );
  await expect.poll(async () => (await tickOf(page)) === (await workerTick(page))).toBe(true);
  return tickOf(page);
}

/** Assert that the HUD tick does not move for `ms` (the wait ends early only by failing). */
export async function expectTickStill(page: Page, ms: number): Promise<void> {
  const t = await tickOf(page);
  await expect(
    page.waitForFunction(
      (from) =>
        (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get().tick > from,
      t,
      { timeout: ms },
    ),
  ).rejects.toThrow(/Timeout/);
}

/** Pile amounts (sim fixed point) as the page last received them. */
export const pileAmounts = (page: Page): Promise<number[]> =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.world?.piles.map(
        (p) => p.amount,
      ) ?? [],
  );

/** World cm to screen px with the current camera. */
export const worldToScreen = (
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([wx, wy]) => {
      const r = (
        globalThis as unknown as {
          __formicarium: {
            renderer: {
              camera: { x: number; y: number; zoom: number };
              // the middle of the free area: the camera view is the canvas minus the HUD insets
              viewCentre: { x: number; y: number };
            };
          };
        }
      ).__formicarium.renderer;
      return {
        x: ((wx as number) - r.camera.x) * r.camera.zoom + r.viewCentre.x,
        y: ((wy as number) - r.camera.y) * r.camera.zoom + r.viewCentre.y,
      };
    },
    [x, y],
  );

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

/** The stub that speaks protocol v3 (fixture colony), in both bridge modes. */
export const STUB_V2_MODES = [
  { mode: 'shared', url: '/?scenario=stub:v2' },
  { mode: 'copy', url: '/?scenario=stub:v2&bridge=copy' },
] as const;

/**
 * Per colour of `palette` (0xRRGGBB), how many pixels of the PNG are within `tol` per channel.
 */
export async function countColors(
  page: Page,
  png: Buffer,
  palette: readonly number[],
  tol = 28,
): Promise<number[]> {
  return page.evaluate(
    async ([b64, colors, tolerance]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64 as string}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return (colors as number[]).map(() => -1);
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const out = (colors as number[]).map(() => 0);
      for (let i = 0; i < d.length; i += 4) {
        (colors as number[]).forEach((col, k) => {
          if (
            Math.abs((d[i] ?? 0) - ((col >> 16) & 255)) <= (tolerance as number) &&
            Math.abs((d[i + 1] ?? 0) - ((col >> 8) & 255)) <= (tolerance as number) &&
            Math.abs((d[i + 2] ?? 0) - (col & 255)) <= (tolerance as number)
          )
            out[k] = (out[k] ?? 0) + 1;
        });
      }
      return out;
    },
    [png.toString('base64'), [...palette], tol] as const,
  );
}

/** The middle of the free area (the view centre) in page px: where `lookAt` and `setZoom` aim. */
export const viewCentre = (page: Page): Promise<{ x: number; y: number }> =>
  page.evaluate(
    () =>
      (
        globalThis as unknown as {
          __formicarium: { renderer: { viewCentre: { x: number; y: number } } };
        }
      ).__formicarium.renderer.viewCentre,
  );

/** Clip of a square window of the page centred on the view centre. */
export async function centreClip(
  page: Page,
  half: number,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const c = await viewCentre(page);
  return {
    x: Math.round(c.x) - half,
    y: Math.round(c.y) - half,
    width: 2 * half,
    height: 2 * half,
  };
}

/** Screenshot of a square window of the page centred on the view centre (middle of the free area). */
export async function centerShot(page: Page, half = 40): Promise<Buffer> {
  return page.screenshot({ ...SHOT, clip: await centreClip(page, half) });
}

/** Colours (0xRRGGBB) of the pixels at `points` (px, relative to the screenshot). */
export async function pixelsAt(
  page: Page,
  png: Buffer,
  points: readonly { x: number; y: number }[],
  cssWidth: number,
): Promise<number[]> {
  return page.evaluate(
    async ([b64, pts, width]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64 as string}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return [];
      ctx.drawImage(img, 0, 0);
      const k = img.width / (width as number); // device pixel ratio of the screenshot
      return (pts as { x: number; y: number }[]).map((p) => {
        const d = ctx.getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data;
        return ((d[0] ?? 0) << 16) | ((d[1] ?? 0) << 8) | (d[2] ?? 0);
      });
    },
    [png.toString('base64'), [...points], cssWidth] as const,
  );
}

type RendererHook = {
  lookAt(x: number, y: number): void;
  setZoom(z: number): void;
  setViewLayer(l: number): void;
};
/** Centre the view on a world point (cm) at an exact zoom (px per cm). */
export async function frame(page: Page, x: number, y: number, zoom: number): Promise<void> {
  await page.evaluate(
    ([wx, wy, z]) => {
      const r = (globalThis as unknown as { __formicarium: { renderer: RendererHook } })
        .__formicarium.renderer;
      r.setZoom(z as number);
      r.lookAt(wx as number, wy as number);
    },
    [x, y, zoom],
  );
  // let two animation frames draw the new view before a screenshot (webkit is slower to present)
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/** Which layer the renderer draws (0 surface, 2 first nest). */
export const setViewLayer = (page: Page, layer: number): Promise<void> =>
  page.evaluate((l) => {
    (
      globalThis as unknown as { __formicarium: { renderer: RendererHook } }
    ).__formicarium.renderer.setViewLayer(l);
  }, layer);

// ---------------------------------------------------------------------------- top bar menu

/** Open the "..." menu (a no-op when it is open). */
export async function openMenu(page: Page): Promise<void> {
  if (await page.locator('#app-menu-panel').isVisible()) return;
  await page.locator('#btn-menu').click();
  await expect(page.locator('#app-menu-panel')).toBeVisible();
}

/** Close the menu with Escape (focus returns to the menu button). */
export async function closeMenu(page: Page): Promise<void> {
  if (!(await page.locator('#app-menu-panel').isVisible())) return;
  await page.keyboard.press('Escape');
  await expect(page.locator('#app-menu-panel')).toHaveCount(0);
}

/** Saves dialog from the menu. */
export async function openSaves(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('#menu-saves').click();
  await expect(page.locator('#saves-dialog')).toBeVisible();
  // the dialog moves focus to its title after it renders, and its Escape handler lives on the
  // dialog: an Escape sent before that lands on the page behind it
  await expect(page.locator('#saves-dialog :focus')).toHaveCount(1);
}

/** World dialog from the menu. */
export async function openWorld(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('#menu-world').click();
  await expect(page.locator('#world-dialog')).toBeVisible();
}

/** Switch the language through the menu and close it again. */
export async function setLang(page: Page, lang: 'en' | 'sk'): Promise<void> {
  await openMenu(page);
  await page.locator(`#lang-${lang}`).click();
  await closeMenu(page);
}

/** Fill the World dialog (scenario card, Advanced seed and ants). It stays open. */
export async function fillWorld(
  page: Page,
  w: { scenario?: string; seed?: string; ants?: string },
): Promise<void> {
  if (!(await page.locator('#world-dialog').isVisible())) await openWorld(page);
  if (w.scenario !== undefined)
    await page.locator(`#world-scenario-${w.scenario}`).check({ force: true });
  if (w.seed !== undefined || w.ants !== undefined) {
    const details = page.locator('.world-advanced');
    if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
    if (w.seed !== undefined) await page.locator('#world-seed').fill(w.seed);
    if (w.ants !== undefined) await page.locator('#world-ants').fill(w.ants);
  }
}

/** Open the World dialog, fill it and press Start. */
export async function startWorld(
  page: Page,
  w: { scenario?: string; seed?: string; ants?: string },
): Promise<void> {
  await fillWorld(page, w);
  await page.locator('#btn-new-world').click();
}

/** The free rectangle the page publishes (`--hud-*` insets) in viewport px. */
export const freeRect = (page: Page): Promise<{ x0: number; y0: number; x1: number; y1: number }> =>
  page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    const n = (k: string): number => parseFloat(s.getPropertyValue(`--hud-${k}`)) || 0;
    return {
      x0: n('left'),
      y0: n('top'),
      x1: window.innerWidth - n('right'),
      y1: window.innerHeight - n('bottom'),
    };
  });

/** Open the World dialog and put the cursor in its Seed field (the page's only typing field). */
export async function focusSeedField(page: Page): Promise<void> {
  await fillWorld(page, {});
  const details = page.locator('.world-advanced');
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
  await page.locator('#world-seed').focus();
}

/**
 * Record every toast text the page shows, even across reloads: the page reports them through an
 * exposed function. Returns the array that fills up. Call before `page.goto`.
 */
export async function recordToasts(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction('__toastSeen', (text: string) => seen.push(text));
  await page.addInitScript(() => {
    const report = (): void => {
      const t = document.getElementById('saves-toast-text')?.textContent;
      if (t)
        void (globalThis as unknown as { __toastSeen(t: string): Promise<void> }).__toastSeen(t);
    };
    new MutationObserver(report).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  return seen;
}
