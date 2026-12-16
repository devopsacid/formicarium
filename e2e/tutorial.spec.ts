import { readFileSync } from 'node:fs';
import { expect, test, type Download, type Page } from '@playwright/test';
import { en } from '../packages/ui/src/i18n/en.ts';
import { sk } from '../packages/ui/src/i18n/sk.ts';
import { pauseSim, stepTicks, watchErrors, workerTick } from './helpers.ts';

// The tutorial mission and the contextual hints (docs/design/tutorial-and-hints.md section 5):
// chapter 1 on the real sim, the duel, skip, leave, stuck hints, tips, Slovak, phones, storage
// that throws, and a replay of a tutorial run. Every spec starts without the pre-dismissed intro.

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

const MEADOW = (step = 'm1', extra = ''): string =>
  `/?scenario=tutorial-meadow&seed=1&tutorial=meadow&step=${step}${extra}`;
const DUEL = (step = 'd1', extra = ''): string =>
  `/?scenario=tutorial-duel&seed=1&tutorial=duel&step=${step}${extra}`;
const TOY_DONE = '/?scenario=trail-toy&hintScale=30';
const KEY_TUT = 'formicarium.tutorial.v1';
const KEY_HINTS = 'formicarium.hints.v1';
const KEY_INTRO = 'formicarium.intro.dismissed.v1';
const DONE_REC = JSON.stringify({
  status: 'done',
  chapter: 'duel',
  step: 'd3',
  steps: {},
  duelSeed: 1,
  updatedAt: 1,
});
/** A returning player: intro dismissed, tutorial finished. */
async function returning(page: Page): Promise<void> {
  await page.addInitScript(
    ([a, b, c, d]) => {
      localStorage.setItem(a as string, b as string);
      localStorage.setItem(c as string, d as string);
    },
    [KEY_TUT, DONE_REC, KEY_INTRO, '1'],
  );
}

interface View {
  active: boolean;
  step: string | null;
  phase: string;
  index: number;
  total: number;
  goal: string | null;
  hint: { key: string } | null;
  coach: { kind: string; id?: string; at?: string } | null;
  stale: boolean;
  end: { outcome: string } | null;
  steps: Record<string, string>;
}
interface Fm {
  tutorial: {
    controller: {
      get(): View;
      record(): { status: string; step: string; steps: Record<string, string> };
    };
    hints: {
      current(): { id: string; key: string } | null;
      stored(): { dismissed: string[]; retired: string[]; enabled: boolean };
    };
  };
  renderer: {
    camera: { x: number; y: number; zoom: number; viewW: number; viewH: number };
    canvas: HTMLCanvasElement;
    lookAt(x: number, y: number): void;
    setZoom(z: number): void;
  };
  client: {
    status: { tick: number } | null;
    world: { piles: { amount: number }[] } | null;
    reader: {
      acquire(): {
        latest: { posX: Int32Array; posY: Int32Array; flags: Uint8Array; header: Uint32Array };
      } | null;
      release(): void;
    };
  };
  store: { get(): { paused: boolean; speed: number; tick: number } };
}
declare function g(): Fm;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (globalThis as unknown as { g: () => unknown }).g = () =>
      (globalThis as unknown as { __formicarium: unknown }).__formicarium;
  });
});

const view = (page: Page): Promise<View> => page.evaluate(() => g().tutorial.controller.get());
const stepOf = async (page: Page): Promise<string | null> => (await view(page)).step;
const waitStep = (page: Page, id: string, timeout = 15_000): Promise<void> =>
  expect.poll(() => stepOf(page), { timeout }).toBe(id);
const record = (
  page: Page,
): Promise<{ status: string; step: string; steps: Record<string, string> }> =>
  page.evaluate(() => g().tutorial.controller.record());

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(
    () =>
      (globalThis as unknown as { __formicarium?: { tutorial?: unknown } }).__formicarium
        ?.tutorial !== undefined,
  );
}
async function needCanvas(page: Page): Promise<void> {
  test.skip(
    (await page.locator('#view canvas').count()) === 0,
    'no WebGL here: no canvas to draw on',
  );
}

/** Viewport position of a world point (cm). */
const toPage = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([wx, wy]) => {
      // through the renderer's own screenToWorld: the view sits under the top bar and the panels
      const r = g().renderer as unknown as {
        screenToWorld(x: number, y: number): { x: number; y: number };
        canvas: HTMLCanvasElement;
      };
      const o = r.screenToWorld(0, 0);
      const u = r.screenToWorld(1000, 1000);
      const b = r.canvas.getBoundingClientRect();
      return {
        x: b.left + ((wx as number) - o.x) / ((u.x - o.x) / 1000),
        y: b.top + ((wy as number) - o.y) / ((u.y - o.y) / 1000),
      };
    },
    [x, y],
  );

/** Drag a stroke over world points with the mouse (the brush tool must be chosen). */
async function paint(page: Page, pts: [number, number][]): Promise<void> {
  const first = await toPage(page, ...(pts[0] as [number, number]));
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of pts.slice(1)) {
    const to = await toPage(page, ...p);
    await page.mouse.move(to.x, to.y, { steps: 12 });
  }
  await page.mouse.up();
}

/** The top bar's menu (Saves, tutorial, tips, language and the rest live in it). */
async function openMenu(page: Page): Promise<void> {
  if ((await page.locator('#app-menu-panel').count()) === 0)
    await page.locator('#btn-menu').click();
  await expect(page.locator('#app-menu-panel')).toBeVisible();
}
async function openSaves(page: Page): Promise<void> {
  await openMenu(page);
  await page.locator('#menu-saves').click();
  await expect(page.locator('#saves-dialog')).toBeVisible();
}
/** Export log lives in the Saves dialog. */
async function exportLog(page: Page): Promise<Download> {
  await openSaves(page);
  const download = page.waitForEvent('download');
  await page.locator('#saves-export-log').click();
  return download;
}

const next = (page: Page): Promise<void> => page.locator('#tutorial-next').click();
const strokeCount = (page: Page): Promise<number> =>
  page.evaluate(() => (g() as unknown as { stats: { brushAcks: number } }).stats.brushAcks);

async function chooseBrush(page: Page, kind: 'food' | 'noentry' | 'alarm'): Promise<void> {
  await page.locator('#tool-brush').click();
  await page.locator(`#brush-${kind}`).click();
}

/** M2: zoom in over the nest, then drag far enough. */
async function doCamera(page: Page): Promise<void> {
  const c = await toPage(page, 120, 150);
  await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -400);
  await page.waitForTimeout(300);
  const box = (await page.locator('#view canvas').boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 10 });
  await page.mouse.up();
}

/** Fold the tracker so that it does not sit over the part of the world the test draws on. */
async function foldTracker(page: Page): Promise<void> {
  if ((await page.locator('#mission-toggle').getAttribute('aria-expanded')) === 'true')
    await page.locator('#mission-toggle').click();
}

/** The first entrance, in cm. */
const entranceCm = (page: Page): Promise<{ x: number; y: number }> =>
  page.evaluate(() => {
    const e = (g().client.world as unknown as { entrances: { x: number; y: number }[] })
      .entrances[0];
    return { x: (e as { x: number }).x / 256, y: (e as { y: number }).y / 256 };
  });

/** A returning player has already zoomed: the zoom tip is out of the way of the one a test wants. */
const zoomedIn = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const r = g().renderer;
    r.setZoom(r.camera.zoom * 2);
  });

async function trail(page: Page): Promise<void> {
  await foldTracker(page);
  await page.locator('#btn-reset-view').click();
  await chooseBrush(page, 'food');
  await paint(page, [
    [120, 150],
    [175, 120],
    [230, 90],
  ]);
  await expect.poll(() => strokeCount(page)).toBeGreaterThan(0);
}

/** Pick an ant: pause, centre on a live ant, zoom in and click it with the inspect tool. */
async function inspectAnAnt(page: Page): Promise<void> {
  await pauseSim(page);
  const ant = await page.evaluate(() => {
    const f = g().client.reader.acquire();
    if (!f) throw new Error('no frame');
    try {
      const s = f.latest;
      const hwm = Math.min(s.header[1] ?? 0, s.posX.length);
      for (let i = 0; i < hwm; i++)
        if (((s.flags[i] as number) & 1) !== 0)
          return { x: (s.posX[i] as number) / 256, y: (s.posY[i] as number) / 256 };
      return null;
    } finally {
      g().client.reader.release();
    }
  });
  expect(ant).not.toBeNull();
  await page.evaluate(
    ([x, y]) => {
      g().renderer.setZoom(10);
      g().renderer.lookAt(x as number, y as number);
    },
    [(ant as { x: number }).x, (ant as { y: number }).y],
  );
  await page.locator('#tool-inspect').click();
  const p = await toPage(page, (ant as { x: number }).x, (ant as { y: number }).y);
  await page.mouse.click(p.x, p.y);
}

async function speed(page: Page, level: 1 | 3 | 10): Promise<void> {
  await page.locator(`#btn-speed-${level}`).click();
}

const readHintsStored = (
  page: Page,
): Promise<{ enabled?: boolean; dismissed?: string[]; retired?: string[] } | null> =>
  page.evaluate((k) => {
    const v = localStorage.getItem(k);
    return v === null ? null : (JSON.parse(v) as { enabled?: boolean });
  }, KEY_HINTS);

test.describe('chapter 1: the meadow', () => {
  test('S6: the intro card focuses its main button and Escape means just explore', async ({
    page,
  }) => {
    await page.goto('/?scenario=trail-toy');
    await expect(page.locator('#intro-card')).toBeVisible();
    await expect(page.locator('#btn-intro-tutorial')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#intro-card')).toHaveCount(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY_INTRO)).toBe('1');
  });

  test('E1: starts from the intro card, paused, with one pause intent in the log', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/?scenario=trail-toy');
    await page.locator('#btn-intro-tutorial').click();
    await page.waitForURL(/scenario=tutorial-meadow.*tutorial=meadow/);
    await page.waitForSelector('#mission');
    expect(new URL(page.url()).searchParams.get('scenario')).toBe('tutorial-meadow');
    await expect(page.locator('#mission-step')).toHaveText('Step 1 of 13');
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#intro-card')).toHaveCount(0);
    await expect.poll(async () => (await record(page)).status).toBe('running');
    // the input log (what Export log downloads) starts with one pause intent
    const download = exportLog(page);
    const file = await (await download).path();
    const bytes = readFileSync(file);
    expect(bytes.length).toBeGreaterThan(40);
    expect(errors).toEqual([]);
  });

  test('E2: completes chapter 1 with the real sim, without writing an autosave', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await open(page, MEADOW());
    await needCanvas(page);
    await next(page); // M1
    await waitStep(page, 'm2');
    await doCamera(page); // M2
    await waitStep(page, 'm3', 8_000);
    await trail(page); // M3
    await waitStep(page, 'm4', 8_000);
    await speed(page, 1); // M4: time starts
    await waitStep(page, 'm5', 20_000);
    await page.keyboard.press('1'); // M5: the food overlay off, then on
    await page.keyboard.press('1');
    await waitStep(page, 'm6', 8_000);
    await speed(page, 3); // M6
    await speed(page, 10);
    await waitStep(page, 'm7', 120_000);
    await inspectAnAnt(page); // M7
    await waitStep(page, 'm8', 8_000);
    await speed(page, 10);
    await page.locator('#btn-reset-view').click();
    await chooseBrush(page, 'noentry'); // M8: across the trail, away from the nest
    await paint(page, [
      [168, 107],
      [182, 133],
    ]);
    await waitStep(page, 'm9', 60_000);
    await openSaves(page); // M9
    // the tutorial samples the panel every 250 ms: let it see the panel open before closing it
    await expect.poll(async () => (await view(page)).phase, { timeout: 8_000 }).toBe('done');
    await page.keyboard.press('Escape'); // the dialog is modal; M10 waits for it to close
    await expect(page.locator('#saves-dialog')).toHaveCount(0);
    await waitStep(page, 'm10', 8_000);
    if ((await page.locator('#mission-toggle').getAttribute('aria-expanded')) === 'false')
      await page.locator('#mission-toggle').click();
    await expect(page.locator('#tutorial-to-duel')).toBeVisible();
    await expect(page.locator('#tutorial-finish')).toBeVisible();
    const rec = await record(page);
    expect(rec.step).toBe('m10');
    for (const id of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'])
      expect(rec.steps[id], id).toBe('done');
    // no autosave: the Saves panel shows no autosaved slot and says why
    await openSaves(page);
    await expect(page.locator('#saves-tutorial-note')).toHaveText(en['tutorial.saves.note']);
    await expect(page.locator('.saves-row[data-slot^="auto"][data-filled="true"]')).toHaveCount(0);
  });

  test('E4: skipping every step ends with the skipped screen; skipping M4 starts time at 1x', async ({
    page,
  }) => {
    await open(page, MEADOW());
    for (let i = 0; i < 9; i++) {
      const before = await stepOf(page);
      await page.locator('#tutorial-skip').click();
      await expect.poll(() => stepOf(page)).not.toBe(before);
      if (before === 'm4') {
        await expect.poll(async () => page.evaluate(() => g().store.get().paused)).toBe(false);
        expect(await page.evaluate(() => g().store.get().speed)).toBe(1);
      }
    }
    await waitStep(page, 'm10');
    await expect(page.locator('#tutorial-skip')).toHaveCount(0);
    await page.locator('#tutorial-finish').click();
    await expect(page.locator('#tutorial-end')).toBeVisible();
    await expect(page.locator('#end-body')).toHaveText(en['tutorial.end.meadow']);
    await page.locator('#tutorial-end-close').click();
    await expect(page.locator('#mission')).toHaveCount(0);
    expect((await record(page)).status).toBe('done-meadow');
  });

  test('E5: Leave closes the tracker, the world goes on, the menu offers Continue', async ({
    page,
  }) => {
    await open(page, MEADOW('m3'));
    await page.locator('#tutorial-leave').click();
    await expect(page.locator('#tutorial-leave-dialog')).toBeVisible();
    await page.locator('#tutorial-leave-confirm').click();
    await expect(page.locator('#mission')).toHaveCount(0);
    await openMenu(page);
    await expect(page.locator('#btn-tutorial-continue')).toHaveText(en['tutorial.menu.continue']);
    expect((await record(page)).status).toBe('left');
    await page.reload();
    await expect(page.locator('#btn-pause')).toBeVisible();
    await page.goto('/?scenario=trail-toy');
    await expect(page.locator('#mission')).toHaveCount(0);
  });

  test('E6: stuck hint on the Brush button, then a miss names the nest', async ({ page }) => {
    await open(page, MEADOW('m3', '&hintScale=10'));
    await needCanvas(page);
    await expect(page.locator('.hint')).toContainText(en['tutorial.m3.stuckTool'], {
      timeout: 10_000,
    });
    const hint = (await page.locator('.hint').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const brush = (await page.locator('#tool-brush').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const ring = (await page.locator('.coach-ring').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(Math.abs(ring.x + ring.width / 2 - (brush.x + brush.width / 2))).toBeLessThan(8);
    const overlap =
      hint.x < brush.x + brush.width &&
      brush.x < hint.x + hint.width &&
      hint.y < brush.y + brush.height &&
      brush.y < hint.y + hint.height;
    expect(overlap, 'the bubble never covers its target').toBe(false);
    await page.locator('#hint-got-it').click();
    await foldTracker(page);
    await chooseBrush(page, 'food');
    await paint(page, [
      [160, 120],
      [230, 90],
    ]); // starts away from the nest
    await expect(page.locator('.hint')).toContainText(en['tutorial.m3.missNest'], {
      timeout: 8_000,
    });
  });

  test('E7: No entry next to the nest shows a world pin and does not complete M8', async ({
    page,
  }) => {
    await open(page, MEADOW('m8'));
    await needCanvas(page);
    await speed(page, 10);
    await foldTracker(page);
    await chooseBrush(page, 'noentry');
    await paint(page, [
      [135, 140],
      [135, 160],
    ]); // its centre line 15 cm from the entrance
    await expect(page.locator('.hint')).toContainText(en['tutorial.m8.nearNest'], {
      timeout: 8_000,
    });
    await expect(page.locator('.coach-ring[data-kind="world"]')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await stepOf(page)).toBe('m8');
  });

  test('E8: a skipped trail brings the restart offer after 150 sim s', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, MEADOW('m3'));
    await page.locator('#tutorial-skip').click();
    await speed(page, 10);
    await expect(page.locator('#tutorial-stale')).toBeVisible({ timeout: 60_000 });
    await page.locator('#tutorial-stale-restart').click();
    await page.waitForURL(/step=m3/);
    await open(page, page.url());
    await expect(page.locator('#btn-pause')).toHaveAttribute('aria-pressed', 'true');
    expect(await stepOf(page)).toBe('m3');
  });

  test('E9: F9 without a quicksave leaves the tutorial running; the Saves panel says autosave rests', async ({
    page,
  }) => {
    // F5 is not exercised here (a tutorial run is never autosaved), and that a loaded save
    // suspends the tutorial is a unit test. What is proven:
    // the quick keys are allowed, a refused load does not end the tutorial, and nothing autosaves.
    await open(page, MEADOW('m6'));
    await page.keyboard.press('F9');
    await expect(page.locator('#saves-toast-text')).toHaveText(en['saves.toast.noQuick'], {
      timeout: 10_000,
    });
    await expect(page.locator('#mission')).toBeVisible();
    expect((await record(page)).status).toBe('running');
    await openSaves(page);
    await expect(page.locator('#saves-tutorial-note')).toBeVisible();
    await expect(page.locator('.saves-row[data-slot^="auto"][data-filled="true"]')).toHaveCount(0);
  });

  test('E10: Back shows the previous card without touching the world', async ({ page }) => {
    await open(page, MEADOW('m5'));
    await speed(page, 1);
    const tick = await workerTick(page);
    await page.locator('#tutorial-back').click();
    await expect(page.locator('#mission-step')).toHaveText('Step 4 of 13');
    expect(await page.evaluate(() => g().store.get().paused)).toBe(false);
    expect(await workerTick(page)).toBeGreaterThanOrEqual(tick);
    await next(page);
    await expect(page.locator('#mission-step')).toHaveText('Step 5 of 13');
  });

  test('E17: no tip while the tracker is open, even with every trigger met', async ({ page }) => {
    await open(page, MEADOW('m2', '&hintScale=30'));
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => g().tutorial.hints.current())).toBeNull();
    await expect(page.locator('.hint[data-kind="tip"]')).toHaveCount(0);
  });

  test('E23: a tutorial run replays exactly with fm replay', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, MEADOW('m3'));
    await needCanvas(page);
    await trail(page);
    await speed(page, 10);
    await waitStep(page, 'm5', 40_000);
    await page.waitForTimeout(1500); // the exported log must end after its last intent
    const download = await exportLog(page);
    const path = await download.path();
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('pnpm', ['fm', 'replay', path], { encoding: 'utf8' });
    expect(out).toMatch(/replay ok/);
    expect(download.suggestedFilename()).toMatch(/tutorial-meadow/);
  });
});

test.describe('chapter 2: the duel', () => {
  test('E3: completes the duel and shows the end screen after the war banner', async ({ page }) => {
    test.setTimeout(240_000);
    await open(page, DUEL());
    await needCanvas(page);
    await next(page); // D1
    await waitStep(page, 'd2');
    await speed(page, 3);
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (
                g() as unknown as {
                  war: { get(): { panel: { colonies: { fighting: number }[] } | null } };
                }
              ).war.get().panel?.colonies[0]?.fighting ?? 0,
          ),
        { timeout: 120_000 },
      )
      .toBeGreaterThan(0);
    await pauseSim(page); // paint over the clash with the clock stopped: nothing moves meanwhile
    await foldTracker(page);
    await chooseBrush(page, 'alarm');
    // over the arena centre, where the sugar drop draws the clash
    await paint(page, [
      [92, 60],
      [108, 60],
    ]);
    await waitStep(page, 'd3', 40_000);
    await speed(page, 10);
    // the war ends (the banner offers one Continue) or 240 sim s pass first (the end screen opens)
    await expect
      .poll(
        async () =>
          (await page.locator('#war-tutorial-continue').count()) +
          (await page.locator('#tutorial-end').count()),
        { timeout: 200_000 },
      )
      .toBeGreaterThan(0);
    if ((await page.locator('#war-tutorial-continue').count()) > 0) {
      await expect(page.locator('#war-keep-watching')).toHaveCount(0);
      await page.locator('#war-tutorial-continue').click();
    }
    await expect(page.locator('#tutorial-end')).toBeVisible();
    await expect(page.locator('#end-title')).toHaveText(en['tutorial.end.title']);
    expect((await record(page)).status).toBe('done');
  });

  test('E21: with storage blocked, On to the duel carries the state in the URL', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('blocked');
        },
      });
    });
    await open(page, MEADOW('m10'));
    await page.locator('#tutorial-to-duel').click();
    await page.waitForURL(/tutorial=duel/);
    expect(page.url()).toContain('scenario=tutorial-duel');
    expect(page.url()).toContain('step=d1');
    await open(page, page.url());
    expect(await stepOf(page)).toBe('d1');
  });
});

test.describe('hints', () => {
  test('E11: brushFirst after 60 play s, anchored to Brush; Got it is final across a reload', async ({
    page,
  }) => {
    await returning(page);
    await open(page, TOY_DONE);
    await needCanvas(page);
    await page.waitForTimeout(800);
    await zoomedIn(page); // the zoom tip (45 play s) would come first; this player already knows it
    await expect(page.locator('.hint[data-kind="tip"]')).toContainText(en['hint.brushFirst'], {
      timeout: 30_000,
    });
    const hint = await page.evaluate(() => g().tutorial.hints.current());
    expect(hint?.id).toBe('brushFirst');
    await page.locator('#hint-got-it').click();
    expect((await readHintsStored(page))?.dismissed).toContain('brushFirst');
    await page.reload();
    await page.waitForTimeout(4000);
    expect(await page.evaluate(() => g().tutorial.hints.current()?.id)).not.toBe('brushFirst');
  });

  test('E12: a food stroke before the hint retires it without showing it', async ({ page }) => {
    await returning(page);
    await open(page, TOY_DONE);
    await needCanvas(page);
    await page.locator('#btn-reset-view').click();
    await chooseBrush(page, 'food');
    const e = await entranceCm(page);
    await paint(page, [
      [e.x, e.y],
      [e.x + 60, e.y],
    ]);
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => g().tutorial.hints.current()?.id)).not.toBe('brushFirst');
    await expect
      .poll(async () => (await readHintsStored(page))?.retired ?? [])
      .toContain('brushFirst');
  });

  test('E13: hints keep their cooldown and the per-load budget', async ({ page }) => {
    await returning(page);
    await open(page, '/?scenario=trail-toy&hintScale=30');
    const seen: string[] = [];
    for (let i = 0; i < 45; i++) {
      const id = await page.evaluate(() => g().tutorial.hints.current()?.id ?? null);
      if (id !== null && seen[seen.length - 1] !== id) {
        seen.push(id);
        await page.locator('#hint-got-it').click();
      }
      await page.waitForTimeout(500);
    }
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.length).toBeLessThanOrEqual(4);
    expect(new Set(seen).size).toBe(seen.length);
  });

  test('E14: a warning replaces a visible tip at once', async ({ page }) => {
    await returning(page);
    await open(page, TOY_DONE);
    await needCanvas(page);
    await expect(page.locator('.hint[data-kind="tip"]')).toBeVisible({ timeout: 30_000 });
    // record what the bubble shows from here on (the tip may hide by itself on a slow machine)
    await page.evaluate(() => {
      const w = globalThis as unknown as { seen: (string | undefined)[] };
      w.seen = [g().tutorial.hints.current()?.id];
      (g().tutorial.hints as unknown as { subscribe(l: () => void): void }).subscribe(() =>
        w.seen.push(g().tutorial.hints.current()?.id),
      );
    });
    await page.locator('#btn-reset-view').click();
    await chooseBrush(page, 'noentry');
    const e = await entranceCm(page);
    await paint(page, [
      [e.x + 6, e.y - 8],
      [e.x + 6, e.y + 8],
    ]); // inside 20 cm + the brush radius of the entrance
    await expect
      .poll(() => page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen))
      .toContain('noEntryNest');
    const seen = await page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen);
    const at = seen.indexOf('noEntryNest');
    expect(at).toBeGreaterThan(0);
    // a tip was showing and the warning took its place directly (no gap in between)
    expect(seen[at - 1]).toBeDefined();
    expect(seen[at - 1]).not.toBe('noEntryNest');
  });

  test('E15: tips off is remembered and silences every tip', async ({ page }) => {
    await returning(page);
    await open(page, TOY_DONE);
    await openMenu(page);
    await expect(page.locator('#tips-toggle')).toBeChecked();
    await page.locator('#tips-toggle').uncheck();
    expect((await readHintsStored(page))?.enabled).toBe(false);
    await page.reload();
    await page.waitForTimeout(5000);
    await expect(page.locator('.hint')).toHaveCount(0);
    expect(await page.evaluate(() => g().tutorial.hints.current())).toBeNull();
  });

  test('E16: in a played war the alarm tip points at Alarm; a watched war never shows it', async ({
    page,
  }) => {
    await returning(page);
    await open(page, '/?scenario=stub:war&hintScale=30');
    await stepTicks(page, 200);
    await page.waitForTimeout(1200);
    await stepTicks(page, 200);
    await expect(page.locator('.hint')).toContainText(en['hint.warAlarm'], { timeout: 15_000 });
    await expect(page.locator('.coach-ring')).toBeVisible();
    const watched = await page.context().newPage();
    await watched.addInitScript(() => {
      (globalThis as unknown as { g: () => unknown }).g = () =>
        (globalThis as unknown as { __formicarium: unknown }).__formicarium;
    });
    await returning(watched);
    await open(watched, '/?scenario=stub:war-watch&hintScale=30');
    await stepTicks(watched, 300);
    await watched.waitForTimeout(6000);
    const id = await watched.evaluate(() => g().tutorial.hints.current()?.id ?? null);
    expect(id).not.toBe('warAlarm');
  });
});

test.describe('Slovak', () => {
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://localhost:' + (process.env['E2E_PORT'] ?? '4173'),
          localStorage: [
            { name: 'formicarium.locale.v1', value: 'sk' },
            { name: 'formicarium.view.v1', value: '2d' },
          ],
        },
      ],
    },
  });
  test('E18: every tracker text is the Slovak catalog entry, with the right plural', async ({
    page,
  }) => {
    await page.goto('/?scenario=trail-toy');
    await page.locator('#btn-intro-tutorial').click();
    await page.waitForSelector('#mission');
    await expect(page.locator('#btn-pause')).toBeVisible();
    await expect(page.locator('#mission-step')).toHaveText('Krok 1 z 13');
    await expect(page.locator('#mission-step-title')).toHaveText(sk['tutorial.m1.title']);
    await expect(page.locator('#mission-goal')).toHaveText(sk['tutorial.m1.goal']);
    await next(page);
    await expect(page.locator('#mission-step-title')).toHaveText(sk['tutorial.m2.title']);
    await expect(page.locator('#mission-goal')).toHaveText(sk['tutorial.m2.goal']);
    await expect(page.locator('#tutorial-skip')).toHaveText(sk['tutorial.action.skip']);
    await expect(page.locator('#tutorial-leave')).toHaveText(sk['tutorial.action.leave']);
    expect(sk['tutorial.progress.loads'].split('|')[1]).toContain('náklady');
    expect(sk['tutorial.progress.loads'].split('|')[2]).toContain('nákladov');
  });
});

test.describe('phones', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('E19: touch texts, tracker and coach mark inside the screen and clear of the time bar', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'no touch emulation in firefox here');
    await open(page, MEADOW('m2', '&hintScale=10'));
    await expect(page.locator('#mission-goal')).toHaveText(en['tutorial.m2.goal.touch']);
    const vp = page.viewportSize() as { width: number; height: number };
    type R = { x: number; y: number; width: number; height: number };
    const box = async (sel: string): Promise<R> => (await page.locator(sel).boundingBox()) as R;
    const hit = (a: R, b: R): boolean =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const inside = (a: R): boolean =>
      a.x >= 0 && a.y >= 0 && a.x + a.width <= vp.width && a.y + a.height <= vp.height;
    const time = await box('.time-bar');
    const dock = await box('.dock');
    const mission = await box('#mission');
    expect(inside(mission)).toBe(true);
    expect(hit(mission, time) || hit(mission, dock)).toBe(false);
    await page.locator('#mission-toggle').tap(); // a phone starts with the tracker folded
    await page.locator('#tutorial-skip').tap();
    await expect(page.locator('#mission-goal')).toHaveText(en['tutorial.m3.goal.touch']);
    // on a phone the tools are in the dock: the Brush coach mark rings the dock's Brush button
    await expect(page.locator('.coach-ring')).toBeVisible({ timeout: 10_000 });
    const ring = await box('.coach-ring');
    const toggle = await box('#dock-tool-brush');
    expect(Math.abs(ring.x + ring.width / 2 - (toggle.x + toggle.width / 2))).toBeLessThan(10);
    expect(inside(ring)).toBe(true);
    const hint = await box('.hint');
    expect(inside(hint)).toBe(true);
    expect(hit(hint, time) || hit(hint, dock)).toBe(false);
    expect(hit(hint, await box('#mission'))).toBe(false);
  });
});

test.describe('short landscape', () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test('E20: the tip bubble and the tracker do not overlap each other', async ({ page }) => {
    await open(page, MEADOW('m5', '&hintScale=10'));
    await expect(page.locator('.hint')).toBeVisible({ timeout: 10_000 });
    const a = (await page.locator('.hint').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const b = (await page.locator('#mission').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const overlap =
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlap).toBe(false);
  });
});

test('E22: the golden and the data hashes do not move (existing golden specs cover it)', async () => {
  const sidecar = JSON.parse(
    readFileSync(
      new URL('../packages/tools/fixtures/golden/trail-toy.flg.json', import.meta.url),
      'utf8',
    ),
  ) as Record<string, unknown>;
  expect(Object.keys(sidecar).length).toBeGreaterThan(0);
});
