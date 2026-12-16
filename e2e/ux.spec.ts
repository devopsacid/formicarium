import { expect, test, type Page } from '@playwright/test';
import {
  countPixels,
  fillWorld,
  info,
  pauseSim,
  recordToasts,
  setZoom,
  startWorld,
  stats,
  stepTicks,
  tickOf,
  viewShot,
  watchErrors,
} from './helpers.ts';

// Player-facing behaviour: first-run guidance, brush feedback while paused, view controls,
// layout at awkward sizes, keyboard order, and friendly failure states.

const INTRO_KEY = 'formicarium.intro.dismissed.v1';

async function ready(page: Page, url = '/?scenario=trail-toy'): Promise<void> {
  await page.goto(url);
  await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
}

test.describe('first-run guidance', () => {
  // 3D is the default view; these specs are written for the flat view
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${process.env['E2E_PORT'] ?? 4173}`,
          localStorage: [{ name: 'formicarium.view.v1', value: '2d' }],
        },
      ],
    },
  });

  test('shows the intro card once, dismissal is remembered', async ({ page }) => {
    await ready(page);
    const card = page.locator('#intro-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('find food and lay trails');
    await expect(card).toContainText('10×');
    await expect(card).toContainText('B');
    await page.locator('#btn-intro-dismiss').click();
    await expect(card).toBeHidden();
    expect(await page.evaluate((k) => localStorage.getItem(k), INTRO_KEY)).toBe('1');
    await page.reload();
    await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await expect(page.locator('#intro-card')).toBeHidden();
    // the ? button opens the help dialog: the same welcome text plus every shortcut
    await page.locator('#btn-help').click();
    await expect(page.locator('#help-dialog')).toBeVisible();
    await expect(page.locator('#help-dialog')).toContainText('find food and lay trails');
    await expect(page.locator('#help-keys')).toContainText('Pause or resume');
    // Escape is read by the dialog only once focus is inside it: wait for that state, not a delay
    await expect(page.locator('#help-title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#help-dialog')).toHaveCount(0);
  });

  test('still works and does not crash when localStorage is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    const errors = watchErrors(page);
    await ready(page);
    await expect(page.locator('#intro-card')).toBeVisible();
    await page.locator('#btn-intro-dismiss').click();
    await expect(page.locator('#intro-card')).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('legend, scale bar and reset view', () => {
  test('the legend toggles are the overlay switches, each with a meaning', async ({ page }) => {
    await ready(page);
    for (const [id, word] of [
      ['overlay-0', 'Food'],
      ['overlay-1', 'Home'],
      ['overlay-4', 'No entry'],
    ] as const) {
      const b = page.locator(`#${id}`);
      await expect(b).toContainText(word);
      await expect(b).toHaveAttribute('aria-pressed', 'true');
      await expect(b).toHaveAttribute('title', /.+/);
    }
    await page.locator('#overlay-1').click();
    await expect(page.locator('#overlay-1')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('2');
    await expect(page.locator('#overlay-1')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the scale bar follows the zoom and 0, Home and the button reset the view', async ({
    page,
  }) => {
    await ready(page);
    const label = page.locator('#scale-bar .scale-text');
    const fit = await info(page);
    await expect(label).toHaveText(/\d+ (cm|m)/);
    const fitCm = await label.getAttribute('data-cm');
    await setZoom(page, 12);
    await expect.poll(async () => label.getAttribute('data-cm')).not.toBe(fitCm);
    const lineWidth = async (): Promise<number> =>
      (await page.locator('#scale-bar .scale-line').boundingBox())?.width ?? 0;
    expect(await lineWidth()).toBeGreaterThan(20);
    expect(await lineWidth()).toBeLessThanOrEqual(121);
    for (const how of ['0', 'Home', 'button'] as const) {
      await setZoom(page, 12);
      await expect.poll(async () => (await info(page)).zoom).toBeGreaterThan(fit.zoom * 2);
      if (how === 'button') await page.locator('#btn-reset-view').click();
      else await page.keyboard.press(how);
      await expect
        .poll(async () => (await info(page)).zoom, { message: how })
        .toBeCloseTo(fit.zoom, 3);
      expect((await info(page)).centerX).toBeCloseTo(fit.centerX, 3);
    }
  });
});

test.describe('brush feedback', () => {
  test('a stroke painted while paused is visible at once', async ({ page }) => {
    const errors = watchErrors(page);
    await ready(page);
    await pauseSim(page);
    const before = await countPixels(page, await viewShot(page), 'yellow');
    await page.keyboard.press('b');
    const vp = page.viewportSize() ?? { width: 1280, height: 720 };
    const y = Math.round(vp.height / 2);
    await page.mouse.move(vp.width / 2 - 150, y);
    await page.mouse.down();
    await page.mouse.move(vp.width / 2 + 150, y, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
    await expect.poll(async () => (await info(page)).previews).toBeGreaterThan(0);
    // the sim is paused: nothing but the client-side preview can have drawn this
    await expect
      .poll(async () => countPixels(page, await viewShot(page), 'yellow'), { timeout: 10_000 })
      .toBeGreaterThan(before + 1500);
    expect(errors).toEqual([]);
  });

  test('once the sim runs the real field takes over and the preview fades out', async ({
    page,
  }) => {
    await ready(page);
    await page.keyboard.press('b');
    const vp = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.move(vp.width / 2 - 100, vp.height / 2);
    await page.mouse.down();
    await page.mouse.move(vp.width / 2 + 100, vp.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await info(page)).previews).toBeGreaterThan(0);
    await expect.poll(async () => (await info(page)).previews, { timeout: 20_000 }).toBe(0);
    await expect.poll(async () => (await info(page)).overlayChunks).toBeGreaterThan(0);
  });
});

test.describe('layout', () => {
  const box = async (page: Page, sel: string) => {
    const b = await page.locator(sel).boundingBox();
    if (!b) throw new Error(`no box for ${sel}`);
    return b;
  };

  test('phone width: the Tools panel gives way to the dock, the top strip and the clock stay on screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await ready(page);
    // the tools live in the dock on a phone (UX-M), not in a panel; the developer panel is opt-in
    await expect(page.locator('.tool-panel')).toHaveCount(0);
    await expect(page.locator('#dock-tool-brush')).toBeVisible();
    await expect(page.locator('.debug-readout')).toBeHidden();
    const bar = await box(page, '#hud-topbar');
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(360);
    const menu = await box(page, '#btn-menu');
    expect(menu.x + menu.width).toBeLessThanOrEqual(360);
    const dock = await box(page, '.dock');
    const clip = await page.locator('.clock').evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
      right: el.getBoundingClientRect().right,
      bar: el.closest('.time-bar')?.getBoundingClientRect().right ?? 0,
    }));
    expect(clip.scroll).toBeLessThanOrEqual(clip.client);
    expect(clip.right).toBeLessThanOrEqual(clip.bar + 0.5); // Firefox lays out fractions ~1e-5 px past the bar
    expect(clip.right).toBeLessThanOrEqual(360);
    const time = await box(page, '.time-bar');
    expect(time.x).toBeGreaterThanOrEqual(0);
    expect(time.x + time.width).toBeLessThanOrEqual(360);
    expect(time.y).toBeGreaterThanOrEqual(dock.y);
  });

  // (the short landscape band has its own layout: the brush strip of the dock, see mobile.spec.ts)
  for (const vp of [{ w: 1024, h: 600, name: '1024x600' }]) {
    test(`${vp.name} with the brush selected: every control is reachable above the time bar`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await ready(page);
      if ((await page.locator('#tool-panel-body').isHidden()) === true) {
        await page.locator('#btn-tools-toggle').click();
      }
      await page.locator('#tool-brush').click();
      const dock = await box(page, '.dock');
      const panel = await box(page, '.tool-panel');
      expect(panel.y + panel.height).toBeLessThanOrEqual(dock.y + 1);
      const ids = await page
        .locator(
          '.tool-panel button:visible, .tool-panel input:visible, .tool-panel select:visible',
        )
        .evaluateAll((els) => els.map((e) => e.id));
      expect(ids.length).toBeGreaterThan(5); // the three tools, the brush types and both sliders
      for (const id of ids) {
        const loc = page.locator(`#${id}`);
        await loc.scrollIntoViewIfNeeded();
        const b = await loc.boundingBox();
        const p = await box(page, '.tool-panel');
        const d = await box(page, '.dock');
        expect(b, id).not.toBeNull();
        expect((b?.y ?? 0) + (b?.height ?? 0), `${id} above the dock`).toBeLessThanOrEqual(d.y + 1);
        expect(b?.y ?? 0, `${id} inside the panel`).toBeGreaterThanOrEqual(p.y - 1);
        // and it really receives the pointer (nothing sits on top of it)
        const topmost = await loc.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return hit === el || el.contains(hit) || hit?.closest('label')?.contains(el) === true;
        });
        expect(topmost, `${id} is not covered`).toBe(true);
      }
    });
  }

  test('the time bar keeps its size and the speed buttons stay put as the clock changes', async ({
    page,
  }) => {
    await ready(page);
    const snapshot = async () => ({
      bar: await box(page, '.time-bar'),
      ten: await box(page, '#btn-speed-10'),
      clock: await box(page, '.clock'),
      text: await page.locator('.clock').innerText(),
    });
    const a = await snapshot();
    await stepTicks(page, 1500); // about 4 game hours
    await expect.poll(async () => (await snapshot()).text).not.toBe(a.text);
    const b = await snapshot();
    expect(b.bar.width).toBeCloseTo(a.bar.width, 1);
    expect(b.ten.x).toBeCloseTo(a.ten.x, 1);
    expect(b.clock.width).toBeCloseTo(a.clock.width, 1);
    // the raw tick number is a debug value, not part of the clock
    await expect(page.locator('.clock')).not.toContainText(/\d,\d{3}|tick/i);
  });

  test('form controls use the dark theme (World dialog fields included)', async ({ page }) => {
    await ready(page);
    await fillWorld(page, { seed: '3', ants: '50' });
    const lum = (rgb: string): number => {
      const m = rgb.match(/\d+(\.\d+)?/g)?.map(Number) ?? [255, 255, 255];
      return 0.2126 * (m[0] ?? 0) + 0.7152 * (m[1] ?? 0) + 0.0722 * (m[2] ?? 0);
    };
    for (const sel of ['#world-seed', '#world-ants']) {
      const s = await page.locator(sel).evaluate((el) => {
        const c = getComputedStyle(el);
        return { bg: c.backgroundColor, fg: c.color, scheme: c.colorScheme };
      });
      expect(lum(s.bg), `${sel} background ${s.bg}`).toBeLessThan(90);
      expect(lum(s.fg), `${sel} text ${s.fg}`).toBeGreaterThan(160);
      expect(s.scheme).toContain('dark');
    }
  });
});

test.describe('keyboard', () => {
  test('Tab follows the screen: canvas, top bar, Tools, then the dock; the canvas has a name and help', async ({
    page,
  }) => {
    await ready(page);
    const canvas = page.locator('#view canvas');
    await expect(canvas).toHaveAttribute('tabindex', '0');
    await expect(canvas).toHaveAttribute('aria-label', /.+/);
    const help = await canvas.getAttribute('aria-describedby');
    await expect(page.locator(`#${help}`)).toContainText(/pan|zoom/i);
    const order: string[] = [];
    for (let i = 0; i < 30 && !order.includes('btn-reset-view'); i++) {
      await page.keyboard.press('Tab');
      order.push(
        await page.evaluate(() => {
          const a = document.activeElement;
          return a?.tagName === 'CANVAS' ? 'canvas' : (a?.id ?? a?.tagName ?? '');
        }),
      );
    }
    expect(order[0]).toBe('canvas');
    const at = (id: string): number => order.indexOf(id);
    expect(at('btn-pause')).toBeGreaterThan(0);
    expect(at('btn-speed-10')).toBeGreaterThan(at('btn-pause'));
    expect(at('btn-menu')).toBeGreaterThan(at('btn-speed-10'));
    expect(at('btn-tools-toggle')).toBeGreaterThan(at('btn-menu'));
    expect(at('overlay-0')).toBeGreaterThan(at('btn-tools-toggle'));
    expect(at('btn-reset-view')).toBeGreaterThan(at('overlay-0'));
    // the developer panel is hidden, so it is not in the order
    expect(order).not.toContain('btn-debug-toggle');
  });

  test('after a mouse click on a speed button focus is on the canvas, not BODY, and Space pauses', async ({
    page,
  }) => {
    await ready(page);
    await page.locator('#btn-speed-3').click();
    await expect(page.locator('#btn-speed-3')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('CANVAS');
    await page.keyboard.press(' ');
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('failure states', () => {
  test('when the renderer cannot start the page says so over the canvas and keeps running', async ({
    page,
  }) => {
    // Pixi falls back to its canvas renderer when only WebGL is missing, so refuse every
    // context type: the renderer then genuinely fails to initialise.
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = function () {
        return null;
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.goto('/?scenario=trail-toy');
    const problem = page.locator('#problem');
    await expect(problem).toBeVisible();
    await expect(problem).toHaveAttribute('data-kind', 'noWebgl');
    await expect(problem).toContainText('WebGL');
    await expect(page.locator('#view canvas')).toHaveCount(0);
    // only the drawing is lost: the HUD, tools and clock still work and the sim keeps running
    await expect(page.locator('.time-bar')).toBeVisible();
    await expect(page.locator('.tool-panel')).toBeVisible();
    await expect(page.locator('#hud-bridge')).toHaveAttribute('data-value', /shared|copy/);
    await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
    await page.locator('#btn-pause').click();
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
  });

  test('an unknown scenario shows a friendly error with a way back to the default', async ({
    page,
  }) => {
    await page.goto('/?scenario=nope');
    const problem = page.locator('#problem');
    await expect(problem).toHaveAttribute('data-kind', 'unknownScenario');
    await expect(problem).toContainText('nope');
    await expect(problem).not.toContainText('below'); // nothing is "below": the card has the actions
    await expect(page.locator('#hud-error')).toHaveCount(0);
    // a second action opens the World dialog, the list of worlds to start instead
    await page.locator('#problem-choose').click();
    await expect(page.locator('#world-dialog')).toBeVisible();
    await expect(page.locator('#world-dialog input[name="world-scenario"]').first()).toBeVisible();
    await expect(page.locator('#world-title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#world-dialog')).toHaveCount(0);
    await page.locator('#problem-default').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#problem')).toHaveCount(0);
    await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
  });

  test('?ants=0 falls back to the scenario default', async ({ page }) => {
    await ready(page);
    const normal = await page.locator('#hud-entities').getAttribute('data-value');
    await ready(page, '/?scenario=trail-toy&ants=0');
    await expect(page.locator('#hud-entities')).toHaveAttribute('data-value', normal ?? '');
    await expect(page.locator('#problem')).toHaveCount(0);
  });

  test('a worker error shows in a visible banner that can be dismissed', async ({ page }) => {
    await ready(page);
    await page.evaluate(() => {
      const c = (
        globalThis as unknown as {
          __formicarium: { client: { onMessage(m: unknown): void } };
        }
      ).__formicarium.client;
      c.onMessage({ type: 'error', code: 'tick', message: 'boom' });
    });
    const problem = page.locator('#problem');
    await expect(problem).toHaveAttribute('data-kind', 'worker');
    await expect(problem).toContainText('boom');
    await expect(page.locator('#problem-reload')).toBeVisible();
    await expect(page.locator('#problem-export')).toBeVisible(); // the text offers the log
    await page.locator('#problem-dismiss').click();
    await expect(problem).toHaveCount(0);
  });

  test('a replay path that climbs out of the site, or a missing log, shows a failure', async ({
    page,
  }) => {
    await page.goto('/?replay=/a/../secret.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', 'failed');
    await expect(page.locator('#replay-error')).toContainText(/path/i);
    await page.goto('/?replay=/does-not-exist.flg');
    await expect(page.locator('#replay-status')).toHaveAttribute('data-value', 'failed');
    await expect(page.locator('#replay-error')).toBeVisible();
  });
});

test.describe('new world confirmation', () => {
  test('a run older than a minute asks first and offers the log; a young one does not', async ({
    page,
  }) => {
    // The real sim saves now, so "New world" autosaves first and asks nothing (saves.spec.ts). The
    // question stays for a run that could not be saved: here the browser has no storage.
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
    });
    const toasts = await recordToasts(page);
    await ready(page);
    await startWorld(page, { seed: '5' });
    await expect(page).toHaveURL(/seed=5/); // young run: no question
    // the player was told before the page reloaded
    expect(toasts).toContain('Starting a new world…');
    await expect.poll(() => tickOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
    await stepTicks(page, 700); // 70 s of world time
    await startWorld(page, { seed: '6' });
    const dialog = page.locator('#confirm-new-world');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('minute');
    await expect(page).toHaveURL(/seed=5/);
    await expect(page.locator('#confirm-keep')).toBeFocused();
    // Escape keeps the world
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/seed=5/);
    // export first, then go
    await startWorld(page, { seed: '6' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#confirm-export').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.flg$/);
    await expect(dialog).toBeVisible();
    await page.locator('#confirm-go').click();
    await expect(page).toHaveURL(/seed=6/);
  });
});
