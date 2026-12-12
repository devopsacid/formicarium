import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { STUB_V2_MODES, focusSeedField, pauseSim, watchErrors } from './helpers.ts';

// Policy sliders and the inspect tool (M1-F4) on the v2 stub: sliders send throttled policy
// intents and show target against effective, the inspect card shows the right fields for a
// worker, a larva, the queen and a corpse, piles and zones answer without a worker round-trip,
// the keyboard drives all of it, and the cards keep clear of the other panels.

const V2 = STUB_V2_MODES[0].url;
/** Fixture entity rows of the v2 stub. */
const IDX = {
  queen: 0,
  larva: 5,
  nestCorpse: 27,
  forager: 19,
  sugarCarrier: 21,
  starving: 25,
  middenCorpse: 28,
} as const;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
const rect = (page: Page, selector: string): Promise<Rect | null> =>
  page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, selector);
const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function ready(page: Page): Promise<void> {
  await page.goto(V2);
  await expect(page.locator('#btn-colony-toggle')).toBeVisible({ timeout: 15_000 });
}

/** Skip when the browser cannot draw (no WebGL: there is no canvas to click). */
async function needCanvas(page: Page): Promise<void> {
  const has = (await page.locator('#view canvas').count()) > 0;
  test.skip(!has, 'no WebGL here: there is no canvas to pick from');
}

interface Fm {
  renderer: {
    lookAt(x: number, y: number): void;
    setZoom(z: number): void;
    setViewLayer(l: number): void;
    screenToWorld(x: number, y: number): { x: number; y: number };
    canvas: HTMLCanvasElement;
  };
  client: {
    reader: {
      acquire(): {
        latest: {
          posX: Int32Array;
          posY: Int32Array;
          layer: Uint8Array;
          header: Uint32Array;
        };
      } | null;
      release(): void;
    };
    world: {
      piles: { x: number; y: number; amount: number; capUg: number }[];
      nests: { zones: { kind: number; x0: number; y0: number; x1: number; y1: number }[] }[];
    } | null;
    inspected: { id: number; alive: boolean } | null;
    send(i: unknown): void;
    stopInspect(): void;
    onInspect(l: () => void): () => void;
  };
  inspect: { get(): { answer: { alive: boolean } | null }; set(p: unknown): void };
  stats: { policyAcks: number };
  sent: { key: number; value: number }[];
}
/** The page's debug hooks. Defined in the page by `beforeEach`, so callbacks of `page.evaluate` can use it. */
declare function g(): Fm;
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (globalThis as unknown as { g: () => unknown }).g = () =>
      (globalThis as unknown as { __formicarium: unknown }).__formicarium;
  });
});

/** Record every intent the page sends into `__formicarium.sent`. */
const recordIntents = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const f = g();
    f.sent = [];
    const orig = f.client.send.bind(f.client);
    f.client.send = (i: unknown) => {
      f.sent.push(i as { key: number; value: number });
      orig(i);
    };
  });
const sentIntents = (page: Page): Promise<{ key: number; value: number }[]> =>
  page.evaluate(() => g().sent);

/** Entity row `index`: layer-frame position in cm and its layer. */
const entityAt = (page: Page, index: number): Promise<{ x: number; y: number; layer: number }> =>
  page.evaluate((i) => {
    const f = g().client.reader.acquire();
    if (!f) throw new Error('no frame');
    try {
      const s = f.latest;
      return {
        x: (s.posX[i] as number) / 256,
        y: (s.posY[i] as number) / 256,
        layer: s.layer[i] as number,
      };
    } finally {
      g().client.reader.release();
    }
  }, index);

/** Centre the view on a point (layer frame, cm) and zoom in so that nothing is crowded. */
async function focusOn(page: Page, x: number, y: number, layer = 0, zoom = 10): Promise<void> {
  await page.evaluate(
    ([px, py, l, z]) => {
      const r = g().renderer;
      r.setViewLayer(l as number);
      r.setZoom(z as number);
      r.lookAt(px as number, py as number);
    },
    [x, y, layer, zoom] as const,
  );
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

/** Page px of a point in the layer frame (cm): `screenToWorld` is affine, so invert it by two probes. */
function toPage(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([px, py]) => {
      const r = g().renderer;
      const a = r.screenToWorld(0, 0);
      const b = r.screenToWorld(100, 100);
      const sx = ((px as number) - a.x) * (100 / (b.x - a.x));
      const sy = ((py as number) - a.y) * (100 / (b.y - a.y));
      const box = r.canvas.getBoundingClientRect();
      return { x: box.left + sx, y: box.top + sy };
    },
    [x, y] as const,
  );
}

async function clickPoint(page: Page, x: number, y: number): Promise<void> {
  const p = await toPage(page, x, y);
  await page.mouse.click(p.x, p.y);
}

/** Inspect entity row `index` with the mouse: pause, centre it, select the tool, click it. */
async function inspectEntity(page: Page, index: number): Promise<void> {
  await pauseSim(page);
  const e = await entityAt(page, index);
  await focusOn(page, e.x, e.y, e.layer);
  await page.keyboard.press('i');
  await clickPoint(page, e.x, e.y);
  await expect(page.locator('#inspect-card')).toBeVisible();
  await expect(page.locator('#inspect-card')).toHaveAttribute('data-alive', 'true');
}

const row = (page: Page, id: string) => page.locator(`#inspect-rows #inspect-${id} .inspect-value`);

test.describe('policy sliders', () => {
  test('show target and effective value, and are locked for caste', async ({ page }) => {
    const errors = watchErrors(page);
    await ready(page);
    await page.locator('#btn-colony-toggle').click();
    await expect(page.locator('#colony-policy')).toBeVisible();
    await expect(page.locator('#policy-delay')).toContainText('one game day');
    // fixture: forage target +25 with 12.5 in effect, nurse target -10 with -5 in effect
    await expect(page.locator('#policy-forage-target')).toHaveText('Target +25');
    await expect(page.locator('#policy-forage-eff')).toHaveText('In effect +13');
    await expect(page.locator('#policy-nurse-target')).toHaveText('Target −10');
    await expect(page.locator('#policy-nurse-eff')).toHaveText('In effect −5');
    await expect(page.locator('#policy-dig-target')).toHaveAttribute('data-value', '0');
    await expect(page.locator('#policy-forage-input')).toHaveValue('25');
    for (const id of ['forage', 'nurse', 'dig', 'guard', 'risk']) {
      await expect(page.locator(`#policy-${id}-input`)).toBeEnabled();
    }
    await expect(page.locator('#policy-risk-note')).toContainText('Not used yet');
    const caste = page.locator('#policy-caste-input');
    await expect(caste).toBeDisabled();
    await expect(page.locator('#policy-caste-note')).toContainText('only one worker caste');
    await expect(caste).toHaveAttribute('aria-describedby', /policy-caste-note/);
    expect(errors).toEqual([]);
  });

  test('a key press sends one intent that the worker acknowledges', async ({ page }) => {
    await ready(page);
    await page.locator('#btn-colony-toggle').click();
    await recordIntents(page);
    const slider = page.locator('#policy-forage-input');
    await slider.focus();
    await page.keyboard.press('ArrowRight'); // 25 -> 30 (step 5)
    await expect(slider).toHaveValue('30');
    await expect(page.locator('#policy-forage-value')).toHaveText('+30');
    await expect.poll(() => page.evaluate(() => g().stats.policyAcks)).toBe(1);
    expect(await sentIntents(page)).toEqual([{ kind: 'policy', colony: 0, key: 0, value: 30 }]);
    // the stub does not run the sim, so the target read-out (the sim's own value) stays at 25
    await expect(page.locator('#policy-forage-target')).toHaveText('Target +25');
  });

  test('a drag is rate limited and the release sends the final value', async ({ page }) => {
    await ready(page);
    await page.locator('#btn-colony-toggle').click();
    await recordIntents(page);
    // twenty input events at once, then the change event
    await page.evaluate(() => {
      const el = document.querySelector('#policy-nurse-input') as HTMLInputElement;
      for (let v = 0; v <= 95; v += 5) {
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const sent = await sentIntents(page);
    expect(sent.length).toBeGreaterThanOrEqual(2);
    expect(sent.length).toBeLessThanOrEqual(3);
    expect(sent[0]?.value).toBe(0);
    expect(sent.at(-1)?.value).toBe(95);
    await expect(page.locator('#policy-nurse-value')).toHaveText('+95');
  });

  test('reset sends zero for the sliders that are not at their default', async ({ page }) => {
    await ready(page);
    await page.locator('#btn-colony-toggle').click();
    await recordIntents(page);
    const reset = page.locator('#policy-reset');
    await expect(reset).toBeEnabled();
    await reset.click();
    await expect(reset).toBeDisabled();
    await expect(page.locator('#policy-forage-input')).toHaveValue('0');
    await expect(page.locator('#policy-nurse-input')).toHaveValue('0');
    const sent = await sentIntents(page);
    expect(sent.map((s) => [s.key, s.value]).sort()).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });
});

test.describe('inspect', () => {
  test('a worker: caste, task and state, age, crop and reserve, starving, carried item', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await ready(page);
    await needCanvas(page);
    await inspectEntity(page, IDX.forager);
    await expect(page.locator('#inspect-card-title')).toHaveText('Worker');
    await expect(row(page, 'caste')).toHaveText('Minor worker');
    await expect(row(page, 'task')).toHaveText('Forage');
    await expect(row(page, 'state')).toHaveText('Searching');
    await expect(row(page, 'age')).toHaveText('20.8 of 83.3 days');
    await expect(page.locator('#inspect-crop')).toHaveAttribute('data-value', '8');
    await expect(page.locator('#inspect-reserve')).toHaveAttribute('data-value', '5');
    await expect(row(page, 'carrying')).toHaveText('Nothing');
    await expect(page.locator('#inspect-starving')).toHaveCount(0);

    await inspectEntity(page, IDX.sugarCarrier);
    await expect(row(page, 'state')).toHaveText('Carrying a load home');
    await expect(row(page, 'carrying')).toHaveText('Sugar (0.02 mg)');

    await inspectEntity(page, IDX.starving);
    await expect(page.locator('#inspect-starving')).toHaveText('Starving');
    expect(errors).toEqual([]);
  });

  test('a larva, the queen and corpses (nest layer and surface)', async ({ page }) => {
    await ready(page);
    await needCanvas(page);
    await inspectEntity(page, IDX.larva);
    await expect(page.locator('#inspect-card-title')).toHaveText('Larva');
    await expect(page.locator('#inspect-growth')).toHaveAttribute('data-value', '50');
    await expect(page.locator('#inspect-protein')).toHaveAttribute('data-value', '40');
    await expect(row(page, 'protein')).toHaveText('0.02 mg of 0.05 mg');
    await expect(page.locator('#inspect-task')).toHaveCount(0);

    await inspectEntity(page, IDX.queen);
    await expect(page.locator('#inspect-card-title')).toHaveText('Queen');
    await expect(page.locator('#inspect-reserve')).toHaveAttribute('data-value', '90');
    await expect(page.locator('#inspect-crop')).toHaveAttribute('data-value', '50');
    await expect(page.locator('#inspect-task')).toHaveCount(0);

    await inspectEntity(page, IDX.nestCorpse);
    await expect(page.locator('#inspect-card-title')).toHaveText('Corpse');
    await expect(row(page, 'cause')).toHaveText('Old age');
    await inspectEntity(page, IDX.middenCorpse);
    await expect(row(page, 'cause')).toHaveText('Lost outside');
  });

  test('the card updates at 4 Hz and says so when the entity is gone', async ({ page }) => {
    await ready(page);
    await needCanvas(page);
    await inspectEntity(page, IDX.forager);
    const answers = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let count = 0;
          const off = g().client.onInspect(() => count++);
          setTimeout(() => {
            off();
            resolve(count);
          }, 1300);
        }),
    );
    expect(answers).toBeGreaterThanOrEqual(3);
    expect(answers).toBeLessThanOrEqual(8);
    // a later answer that says "not alive" turns the card into a notice over the last state
    await page.evaluate(() => g().client.stopInspect()); // so that no live answer overwrites it
    await page.waitForTimeout(700); // an answer already on its way arrives (and is dropped) first
    await page.evaluate(() => {
      const s = g().inspect;
      s.set({ answer: { ...(s.get().answer as object), alive: false } });
    });
    await expect(page.locator('#inspect-gone')).toContainText('No longer alive');
    await expect(page.locator('#inspect-card')).toHaveAttribute('data-alive', 'false');
    await expect(row(page, 'task')).toHaveText('Forage'); // the last known state stays readable
  });

  test('a food pile reads from the world table; empty ground shows the ground card and Escape closes the card', async ({
    page,
  }) => {
    await ready(page);
    await needCanvas(page);
    await pauseSim(page);
    const piles = await page.evaluate(() => g().client.world?.piles);
    expect(piles).toHaveLength(2);
    const p0 = piles?.[0] as { x: number; y: number };
    const p1 = piles?.[1] as { x: number; y: number };
    await focusOn(page, p0.x / 256, p0.y / 256, 0, 6);
    await page.keyboard.press('i');
    await clickPoint(page, p0.x / 256 + 1, p0.y / 256 + 1);
    await expect(page.locator('#inspect-card-title')).toHaveText('Food pile');
    await expect(row(page, 'food')).toHaveText('Sugar');
    await expect(row(page, 'stock')).toHaveText('5.20 mg of 8.00 mg');
    await expect(page.locator('#inspect-stock')).toHaveAttribute('data-value', '65');
    await focusOn(page, p1.x / 256, p1.y / 256, 0, 6);
    await clickPoint(page, p1.x / 256, p1.y / 256);
    await expect(row(page, 'food')).toHaveText('Prey');
    await expect(row(page, 'stock')).toHaveText('3.00 mg of 3.00 mg');
    // no worker round trip: nothing is being inspected on the worker side
    expect(await page.evaluate(() => g().client.inspected)).toBeNull();
    // empty ground of a world with terrain shows the ground card (R3D-POLISH); Escape closes it
    await focusOn(page, 5, 190, 0, 6);
    await clickPoint(page, 5, 190);
    await expect(page.locator('#inspect-card')).toHaveAttribute('data-kind', 'ground');
    await page.keyboard.press('Escape');
    await expect(page.locator('#inspect-card')).toHaveCount(0);
    // Escape closes it too, and a second Escape leaves the tool
    await focusOn(page, p0.x / 256, p0.y / 256, 0, 6);
    await clickPoint(page, p0.x / 256, p0.y / 256);
    await expect(page.locator('#inspect-card')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#inspect-card')).toHaveCount(0);
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'false');
  });

  test('a nest zone answers from the nest table', async ({ page }) => {
    await ready(page);
    await needCanvas(page);
    await pauseSim(page);
    // the brood chamber (zone 2): the point inside it farthest from any entity of the layer
    const spot = await page.evaluate(() => {
      const f0 = g();
      const z = f0.client.world?.nests[0]?.zones[2] as {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
      };
      const f = f0.client.reader.acquire();
      if (!f) throw new Error('no frame');
      try {
        const s = f.latest;
        const hwm = s.header[2] as number;
        let best = { x: 0, y: 0, d: -1 };
        for (let x = z.x0 / 256 + 1; x < z.x1 / 256 - 1; x += 1) {
          for (let y = z.y0 / 256 + 1; y < z.y1 / 256 - 1; y += 1) {
            let d = Infinity;
            for (let i = 0; i < hwm; i++) {
              if (s.layer[i] !== 2) continue;
              const dx = (s.posX[i] as number) / 256 - x;
              const dy = (s.posY[i] as number) / 256 - y;
              d = Math.min(d, Math.hypot(dx, dy));
            }
            if (d > best.d) best = { x, y, d };
          }
        }
        return best;
      } finally {
        f0.client.reader.release();
      }
    });
    expect(spot.d).toBeGreaterThan(2);
    await page.locator('#btn-tools-toggle').click(); // the folded panel leaves the left edge free
    await focusOn(page, spot.x, spot.y, 2, 10);
    await page.keyboard.press('i');
    await clickPoint(page, spot.x, spot.y);
    await expect(page.locator('#inspect-card-title')).toHaveText('Nest zone');
    await expect(row(page, 'kind')).toHaveText('Brood chamber');
    await expect(row(page, 'size')).toHaveText('24 × 16 cm');
  });

  test('keyboard only: I, Enter at the view centre, C, Escape; typing in a field is left alone', async ({
    page,
  }) => {
    await ready(page);
    await needCanvas(page);
    await pauseSim(page);
    const e = await entityAt(page, IDX.forager);
    await focusOn(page, e.x, e.y, e.layer);
    await page.locator('#view canvas').focus();
    await page.keyboard.press('i');
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(page.locator('#inspect-card')).toBeVisible();
    await expect(page.locator('#inspect-card-title')).toHaveText('Worker');
    // C opens and closes the colony drawer without losing the card
    await page.keyboard.press('c');
    await expect(page.locator('#btn-colony-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#inspect-card')).toBeVisible();
    await page.keyboard.press('C');
    await expect(page.locator('#btn-colony-toggle')).toHaveAttribute('aria-expanded', 'false');
    // Escape closes the card, a second one leaves the tool
    await page.keyboard.press('Escape');
    await expect(page.locator('#inspect-card')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'false');
    // the shortcuts do not fire while typing in a field
    await focusSeedField(page);
    await page.keyboard.type('ci');
    await expect(page.locator('#btn-colony-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await expect(page.locator('#world-dialog')).toHaveCount(0);
    // Escape inside the card closes it and hands focus back to the view
    await page.locator('#view canvas').focus();
    await page.keyboard.press('i');
    await page.keyboard.press('Enter');
    await expect(page.locator('#inspect-card')).toBeVisible();
    await page.locator('#inspect-close').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('#inspect-card')).toHaveCount(0);
  });

  test('N switches between the surface and the nest, and inspect picks in the nest view', async ({
    page,
  }) => {
    await ready(page);
    await needCanvas(page);
    await pauseSim(page);
    const toggle = page.locator('#btn-view-toggle');
    await expect(toggle).toHaveAttribute('data-layer', '0');
    await page.keyboard.press('n');
    await expect(toggle).toHaveAttribute('data-layer', '2');
    // the queen lives on the nest layer: inspecting from the nest view finds her
    await page.keyboard.press('i');
    const q = await entityAt(page, IDX.queen);
    await clickPoint(page, q.x, q.y);
    await expect(page.locator('#inspect-card-title')).toHaveText('Queen');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('N');
    await expect(toggle).toHaveAttribute('data-layer', '0');
    // not while typing
    await focusSeedField(page);
    await page.keyboard.type('n');
    await expect(toggle).toHaveAttribute('data-layer', '0');
    await page.keyboard.press('Escape');
  });

  test('the toolbar button selects the tool and a drag still pans', async ({ page }) => {
    await ready(page);
    await needCanvas(page);
    await page.locator('#tool-inspect').click();
    await expect(page.locator('#tool-inspect')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tool-pan')).toHaveAttribute('aria-pressed', 'false');
    await page.evaluate(() => g().renderer.setZoom(12));
    const before = await page.evaluate(() => g().renderer.screenToWorld(0, 0));
    const box = (await page.locator('#view canvas').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 30, { steps: 5 });
    await page.mouse.up();
    const after = await page.evaluate(() => g().renderer.screenToWorld(0, 0));
    expect(after.x).not.toBe(before.x);
    await expect(page.locator('#inspect-card')).toHaveCount(0); // a drag is not a click
  });
});

test.describe('inspect by touch', () => {
  test.use({ hasTouch: true });
  test('a tap picks with a finger-sized radius', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'firefox has no touch emulation here');
    await ready(page);
    await needCanvas(page);
    await pauseSim(page);
    const e = await entityAt(page, IDX.forager);
    await focusOn(page, e.x, e.y, e.layer);
    await page.keyboard.press('i');
    const p = await toPage(page, e.x, e.y);
    await page.touchscreen.tap(p.x + 16, p.y + 10); // about 19 px off: inside 24, outside the mouse's 12
    await expect(page.locator('#inspect-card-title')).toHaveText('Worker');
  });
});

for (const viewport of [
  { width: 1024, height: 600 },
  // (phones: the inspect card is a peek above the dock, see mobile.spec.ts)
] as const) {
  test.describe(`layout at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('card, drawer with policy, tools and dock do not overlap', async ({ page }) => {
      await ready(page);
      await needCanvas(page);
      await inspectEntity(page, IDX.forager);
      const phone = viewport.width < 600;
      const viewBar = (await rect(page, '.view-bar')) as Rect;
      const topBar = (await rect(page, '#hud-topbar')) as Rect;
      const card = (await rect(page, '#inspect-card')) as Rect;
      expect(card.left).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(viewport.width);
      expect(card.top).toBeGreaterThanOrEqual(0);
      expect(card.bottom).toBeLessThanOrEqual(viewBar.top);
      expect(card.top).toBeGreaterThanOrEqual(topBar.bottom - 1);
      for (const sel of ['.tool-panel', '#btn-colony-toggle', '.debug-readout']) {
        const r = await rect(page, sel);
        if (r !== null) expect(overlaps(card, r), `card over ${sel}`).toBe(false);
      }
      // with the colony drawer (and its policy section) open as well
      await page.locator('#btn-colony-toggle').click();
      await expect(page.locator('#colony-policy')).toBeVisible();
      await page.locator('#colony-policy').scrollIntoViewIfNeeded();
      const card2 = (await rect(page, '#inspect-card')) as Rect;
      const drawer = (await rect(page, '#colony-drawer')) as Rect;
      expect(overlaps(card2, drawer)).toBe(false);
      expect(drawer.bottom).toBeLessThanOrEqual(viewBar.top);
      expect(card2.bottom).toBeLessThanOrEqual(viewBar.top);
      const pol = (await rect(page, '#colony-policy')) as Rect;
      expect(pol.left).toBeGreaterThanOrEqual(drawer.left);
      expect(pol.right).toBeLessThanOrEqual(drawer.right);
      for (const id of ['forage', 'nurse', 'dig', 'guard', 'risk', 'caste']) {
        const s = (await rect(page, `#policy-${id}-input`)) as Rect;
        expect(s.width).toBeGreaterThanOrEqual(120);
        expect(s.height).toBeGreaterThanOrEqual(32);
        expect(s.left).toBeGreaterThanOrEqual(drawer.left);
        expect(s.right).toBeLessThanOrEqual(drawer.right);
      }
      if (phone) expect(await rect(page, '.tool-panel')).toBeNull();
      const scroll = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(scroll[0]).toBeLessThanOrEqual(scroll[1] as number);
    });

    test('the tool buttons stay inside the tool panel and apart', async ({ page }) => {
      await ready(page);
      if (viewport.width < 600) await page.locator('#btn-tools-toggle').click();
      const panel = (await rect(page, '.tool-panel')) as Rect;
      const btn = (await rect(page, '#tool-inspect')) as Rect;
      expect(btn.left).toBeGreaterThanOrEqual(panel.left);
      expect(btn.right).toBeLessThanOrEqual(panel.right);
      expect(btn.bottom).toBeLessThanOrEqual(panel.bottom);
      expect(btn.height).toBeGreaterThanOrEqual(40);
      const ids = ['#tool-pan', '#tool-brush', '#tool-inspect'];
      const rs = await Promise.all(ids.map((i) => rect(page, i)));
      for (let a = 0; a < rs.length; a++) {
        for (let b = a + 1; b < rs.length; b++) {
          expect(overlaps(rs[a] as Rect, rs[b] as Rect), `${ids[a]} over ${ids[b]}`).toBe(false);
        }
      }
    });
  });
}

// Screenshots for the review, only when asked for: SHOT_DIR=/path pnpm e2e policy-inspect
test('screenshots for review', async ({ page, browserName }) => {
  const dir = process.env['SHOT_DIR'];
  test.skip(dir === undefined || browserName !== 'chromium', 'only on request, in chromium');
  mkdirSync(dir as string, { recursive: true });
  const shot = { animations: 'allow', caret: 'initial' } as const;
  for (const [w, h] of [
    [1024, 600],
    [1280, 720],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await ready(page);
    await needCanvas(page);
    await inspectEntity(page, IDX.forager);
    await page.screenshot({ path: `${dir}/inspect-worker-${w}x${h}.png`, ...shot });
    await page.locator('#btn-colony-toggle').click();
    await page.locator('#colony-policy').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${dir}/policy-open-${w}x${h}.png`, ...shot });
  }
});
