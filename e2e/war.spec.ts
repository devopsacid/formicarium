import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  SHOT,
  countChanged,
  countColors,
  frame,
  info,
  openWorld,
  pauseSim,
  setLang,
  stepTicks,
  viewShot,
  watchErrors,
} from './helpers.ts';

// The war slice (ADR-011, lane WAR-C2) on the scripted stub war (`stub:war`, `stub:war-watch`,
// `stub:war-draw`): tinted colonies, the panel, the end banner for a win, a raid and a draw,
// observer mode, the A/B overlay switch, EN and SK, and the layouts at three viewports. The stub
// ends its war at tick 600 and puts the fight at x = 150 cm in a 300 x 200 cm world.

const WIN = '/?scenario=stub:war';
const WATCH = '/?scenario=stub:war-watch';
const DRAW = '/?scenario=stub:war-draw';
const END = 600;
/** Colony tints of `colony-palette.ts`. */
const TINT_A = 0xc27a00; // palette P2, dark theme (render/src/tokens.ts)
const TINT_B = 0x2a7fc0;

interface WarInfo {
  colonies: number;
  drawnByColony: number[];
  fighting: number;
  injured: number;
  nests: number;
  overlayColony: number;
  chunkColonies: number[];
}
const warInfo = (page: Page): Promise<WarInfo> =>
  page.evaluate(
    () =>
      (globalThis as unknown as { __formicarium: { renderer: { info: { war: WarInfo } } } })
        .__formicarium.renderer.info.war,
  );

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

async function ready(page: Page, url: string): Promise<void> {
  await page.goto(url);
  // folded away on a phone until the status chip opens it, so wait for it to exist, not to show
  await expect(page.locator('#war-panel')).toBeAttached({ timeout: 15_000 });
}
const value = (page: Page, id: string): Promise<number> =>
  page
    .locator(`#${id}`)
    .getAttribute('data-value')
    .then((v) => Number(v));
/** Run the paused sim to `tick` and let the HUD (4 Hz) catch up. */
async function runTo(page: Page, tick: number): Promise<void> {
  await stepTicks(page, tick);
  await page.waitForFunction(
    (t) =>
      (
        globalThis as unknown as { __formicarium: { store: { get(): { tick: number } } } }
      ).__formicarium.store.get().tick >= t,
    tick,
  );
}

test.describe('war on the stub', () => {
  test('both colonies are tinted, with fighting and injured ants and a marker per nest', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    const errors = watchErrors(page);
    await ready(page, WIN);
    await runTo(page, 320);
    await frame(page, 150, 100, 18);
    const w = await warInfo(page);
    expect(w.colonies).toBe(2);
    expect(w.drawnByColony[0]).toBeGreaterThan(0);
    expect(w.drawnByColony[1]).toBeGreaterThan(0);
    expect(w.fighting).toBeGreaterThan(0);
    expect(w.injured).toBeGreaterThan(0);
    expect(w.nests).toBe(2);
    // the tints really reach the canvas: both colony halos show as pixels
    const shot = await page.screenshot({ ...SHOT });
    const [a, b] = await countColors(page, shot, [TINT_A, TINT_B], 24);
    expect(a).toBeGreaterThan(20);
    expect(b).toBeGreaterThan(20);
    expect(errors).toEqual([]);
  });

  test('the panel shows both colonies and follows the war', async ({ page }) => {
    const errors = watchErrors(page);
    await ready(page, WIN);
    await expect(page.locator('#war-colony-0')).toContainText('Colony A');
    await expect(page.locator('#war-colony-1')).toContainText('Colony B');
    await expect(page.locator('#war-colony-0')).toContainText('You');
    await expect(page.locator('#war-colony-1')).toContainText('Computer');
    await pauseSim(page);
    await runTo(page, 100);
    expect(await value(page, 'war-alive-0')).toBe(30);
    expect(await value(page, 'war-alive-1')).toBe(30);
    expect(await value(page, 'war-dead-0')).toBe(0);
    await runTo(page, 450);
    const aliveA = await value(page, 'war-alive-0');
    const aliveB = await value(page, 'war-alive-1');
    expect(aliveA).toBeLessThan(30);
    expect(aliveB).toBeLessThan(aliveA);
    expect(await value(page, 'war-dead-0')).toBe(30 - aliveA);
    expect(await value(page, 'war-kills-0')).toBe(30 - aliveB); // what A killed is what B lost
    expect(await value(page, 'war-fighting-0')).toBeGreaterThan(0);
    expect(await value(page, 'war-food-0')).toBeGreaterThan(40);
    await runTo(page, 540);
    expect(await value(page, 'war-pressure-1')).toBeGreaterThan(0);
    await expect(page.locator('#war-nest-1')).not.toHaveText('Nest safe');
    await expect(page.locator('#war-pressure-1 [role="meter"]')).toHaveAttribute(
      'aria-label',
      /Raid pressure, Colony B/,
    );
    expect(errors).toEqual([]);
  });

  test('the folded panel is one line with the alive counts, and opens and closes by keyboard', async ({
    page,
  }) => {
    await ready(page, WIN);
    const toggle = page.locator('#btn-war-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#war-tab-meta')).toHaveText('30 : 30');
    await expect(page.locator('#war-body')).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(page.locator('#war-body')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
  });

  test('a win ends with a banner for the winner, then Keep watching hides it', async ({ page }) => {
    const errors = watchErrors(page);
    await ready(page, WIN);
    await expect(page.locator('#war-banner')).toHaveCount(0);
    await runTo(page, END);
    const banner = page.locator('#war-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute('data-outcome', 'win');
    await expect(banner).toHaveAttribute('data-winner', '0');
    await expect(page.locator('#war-banner-title')).toHaveText('Colony A wins');
    await expect(page.locator('#war-banner-reason')).toHaveText('Every enemy ant is dead.');
    await expect(page.locator('#war-banner-duration')).toHaveText('The war lasted 1 min');
    await expect(page.locator('#war-new-battle')).toBeFocused();
    expect(await value(page, 'war-alive-1')).toBe(0);
    await page.locator('#war-keep-watching').click();
    await expect(banner).toHaveCount(0);
    // the sim runs on and the banner stays away
    await runTo(page, END + 30);
    await expect(banner).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('New battle starts the same scenario with the next seed', async ({ page }) => {
    await ready(page, `${WIN}&seed=5`);
    await runTo(page, END);
    await page.locator('#war-new-battle').click();
    await page.waitForURL(/seed=6/);
    expect(new URL(page.url()).searchParams.get('scenario')).toBe('stub:war');
    await expect(page.locator('#war-panel')).toBeVisible();
    await expect(page.locator('#war-banner')).toHaveCount(0);
  });

  test('a raided-out nest ends the watched war: the banner names the raid', async ({ page }) => {
    await ready(page, WATCH);
    await runTo(page, END);
    await expect(page.locator('#war-banner-title')).toHaveText('Colony B wins');
    await expect(page.locator('#war-banner-reason')).toHaveText("Colony A's nest was raided out.");
    await expect(page.locator('#war-nest-0')).toHaveText('Nest raided out');
  });

  test('a timeout draw says so and names no winner', async ({ page }) => {
    await ready(page, DRAW);
    await runTo(page, END);
    const banner = page.locator('#war-banner');
    await expect(banner).toHaveAttribute('data-outcome', 'draw');
    await expect(page.locator('#war-banner-title')).toHaveText('Draw');
    await expect(page.locator('#war-banner-reason')).toHaveText(
      'Time is up: the ants still alive decide.',
    );
    expect(await value(page, 'war-alive-0')).toBe(await value(page, 'war-alive-1'));
  });

  test('observer mode says so and has no brush; the key B does nothing', async ({ page }) => {
    await ready(page, WATCH);
    await expect(page.locator('#war-observer')).toHaveText(
      'Watching: the computer runs both colonies',
    );
    await expect(page.locator('#war-colony-0')).toContainText('Computer');
    await expect(page.locator('#tool-brush')).toHaveCount(0);
    await page.locator('#view canvas').focus();
    await page.keyboard.press('b');
    await expect(page.locator('#tool-pan')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.brush')).toBeHidden();
  });

  test('in a played war the brush offers the alarm, and a stroke is acknowledged', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === 'firefox',
      'no WebGL in firefox here: no canvas to paint on',
    );
    await ready(page, WIN);
    await expect(page.locator('#war-observer')).toHaveCount(0);
    await page.locator('#tool-brush').click();
    await expect(page.locator('#brush-alarm')).toBeVisible();
    await expect(page.locator('#brush-alarm')).toHaveAttribute('aria-pressed', 'true');
    const box = await page.locator('#view canvas').boundingBox();
    expect(box).not.toBeNull();
    const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2 - 80;
    await page.mouse.move(cx - 60, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        (globalThis as unknown as { __formicarium: { stats: { brushAcks: number } } }).__formicarium
          .stats.brushAcks >= 1,
    );
  });

  test('a brush for the other colony is refused and the player is told', async ({ page }) => {
    const errors = watchErrors(page);
    await ready(page, WIN);
    await page.evaluate(() => {
      const fm = (
        globalThis as unknown as {
          __formicarium: { client: { send(i: unknown): void } };
        }
      ).__formicarium;
      fm.client.send({
        kind: 'brush',
        pheromone: 2,
        colony: 1,
        layer: 0,
        strength: 100,
        radiusCells: 3,
        points: Int32Array.of(256 * 100, 256 * 100),
      });
    });
    await expect(page.locator('#war-notice')).toHaveText('You can only paint for your own colony.');
    expect(
      await page.evaluate(
        () =>
          (globalThis as unknown as { __formicarium: { stats: { brushAcks: number } } })
            .__formicarium.stats.brushAcks,
      ),
    ).toBe(0);
    // refusals are not errors of the page
    expect(errors.filter((e) => !/bad_intent/.test(e))).toEqual([]);
  });

  test('the A/B switch shows the alarm and territory fields of one colony at a time', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    await ready(page, WIN);
    await runTo(page, 260);
    await expect(page.locator('#overlay-1')).toContainText('Territory');
    await expect(page.locator('#overlay-2')).toContainText('Alarm');
    await expect(page.locator('#war-overlay-colony-0')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await warInfo(page)).chunkColonies).toEqual([0]);
    await frame(page, 150, 100, 4);
    const shotA = await viewShot(page);
    await page.locator('#war-overlay-colony-1').click();
    await expect(page.locator('#war-overlay-colony-1')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await warInfo(page)).chunkColonies).toEqual([1]);
    expect((await warInfo(page)).overlayColony).toBe(1);
    await frame(page, 150, 100, 4);
    const shotB = await viewShot(page);
    expect(await countChanged(page, shotA, shotB)).toBeGreaterThan(300);
    // the alarm overlay can be hidden with its own button and key 4
    await page.locator('#view canvas').focus();
    await page.keyboard.press('4');
    await expect(page.locator('#overlay-2')).toHaveAttribute('aria-pressed', 'false');
  });

  test('Slovak: the panel, the banner and the overlay names follow the language', async ({
    page,
  }) => {
    await ready(page, WIN);
    await setLang(page, 'sk');
    await expect(page.locator('#war-colony-0')).toContainText('Kolónia A');
    await expect(page.locator('#war-colony-0')).toContainText('Ty');
    await expect(page.locator('#war-colony-1')).toContainText('Počítač');
    await expect(page.locator('#war-table')).toContainText('Nažive');
    await expect(page.locator('#war-table')).toContainText('Zabití nepriatelia');
    await expect(page.locator('#overlay-1')).toContainText('Územie');
    await expect(page.locator('#overlay-2')).toContainText('Poplach');
    await runTo(page, END);
    await expect(page.locator('#war-banner-title')).toHaveText('Kolónia A vyhráva');
    await expect(page.locator('#war-banner-reason')).toHaveText(
      'Všetky nepriateľské mravce sú mŕtve.',
    );
    await expect(page.locator('#war-banner-duration')).toHaveText('Vojna trvala 1 min');
    await expect(page.locator('#war-new-battle')).toHaveText('Nová bitka');
    await expect(page.locator('html')).toHaveAttribute('lang', 'sk');
  });

  test('the World dialog offers the war scenarios only when the real sim has them', async ({
    page,
  }) => {
    await page.goto('/?scenario=stub:war');
    await openWorld(page);
    const ids = await page
      .locator('#world-dialog input[name="world-scenario"]')
      .evaluateAll((o) => o.map((e) => (e as HTMLInputElement).value));
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(ids.some((id) => id.startsWith('war-'))).toBe(ids.length > 3);
  });
});

test.describe('war far view on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('a phone fits the whole world at far zoom: both colonies are tinted', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'software GL has no WebGL in firefox here');
    await ready(page, WIN);
    // a portrait phone starts framed on the nests and the food: fit the whole world for the far view
    await page.evaluate(() => {
      (
        globalThis as unknown as { __formicarium: { renderer: { resetView(): void } } }
      ).__formicarium.renderer.resetView();
    });
    await runTo(page, 100);
    expect((await info(page)).lod).toBe('far');
    const w = await warInfo(page);
    expect(w.drawnByColony[0]).toBeGreaterThan(0);
    expect(w.drawnByColony[1]).toBeGreaterThan(0);
  });
});

test.describe('real war-duel in the browser', () => {
  test('runs to contact: both colonies tinted, the panel counts fighters, observer mode', async ({
    page,
    browserName,
  }) => {
    const errors = watchErrors(page);
    await ready(page, '/?scenario=war-duel');
    await expect(page.locator('#war-observer')).toBeVisible();
    await expect(page.locator('#tool-brush')).toHaveCount(0);
    // the census is taken every 10 ticks, so the first aggregate may still read 0
    await expect.poll(() => value(page, 'war-alive-0')).toBe(20);
    await expect.poll(() => value(page, 'war-alive-1')).toBe(20);
    await pauseSim(page);
    // contact: someone fights, is hurt or has died (a fight is brief, so one sample could miss it)
    let contact = 0;
    for (let t = 200; t <= 3000 && contact === 0; t += 100) {
      await runTo(page, t);
      for (const c of [0, 1])
        for (const id of ['fighting', 'injured', 'dead'])
          contact += await value(page, `war-${id}-${c}`);
    }
    expect(contact).toBeGreaterThan(0);
    if (browserName !== 'firefox') {
      await frame(page, 100, 60, 10);
      const w = await warInfo(page);
      expect(w.colonies).toBe(2);
      expect(w.drawnByColony[0]).toBeGreaterThan(0);
      expect(w.drawnByColony[1]).toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
  });

  test('the World dialog lists the war scenarios with their description, and the duel has no twin', async ({
    page,
  }) => {
    await page.goto('/?scenario=trail-toy');
    await openWorld(page);
    const ids = await page
      .locator('#world-dialog input[name="world-scenario"]')
      .evaluateAll((o) => o.map((e) => (e as HTMLInputElement).value));
    for (const id of [
      'war-symmetric',
      'war-symmetric-watch',
      'war-outnumbered',
      'war-outnumbered-watch',
      'war-pavement',
      'war-pavement-watch',
      'war-duel',
    ])
      expect(ids).toContain(id);
    expect(ids).not.toContain('war-arena-2to1');
    expect(ids).not.toContain('war-bench-10k');
    await expect(page.locator('.world-card[data-scenario="war-duel"]')).toContainText(
      'Twenty ants on each side, close together. Over in two minutes.',
    );
    await expect(page.locator('.world-card[data-scenario="war-duel"] .world-tag')).toHaveText(
      'Watch',
    );
  });

  test('a played war starts for colony A: the brush is there and the war is not an observer', async ({
    page,
  }) => {
    await ready(page, '/?scenario=war-symmetric');
    await expect(page.locator('#war-observer')).toHaveCount(0);
    await expect(page.locator('#tool-brush')).toBeVisible();
    await expect(page.locator('#war-colony-0')).toContainText('You');
  });
});

const VIEWPORTS = [
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '1024x600', width: 1024, height: 600, phone: false },
  { name: '390x844', width: 390, height: 844, phone: true },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`war layout at ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('the panel and the banner stay inside the screen and clear of the dock', async ({
      page,
    }) => {
      await ready(page, WIN);
      if (vp.phone)
        await expect(page.locator('#btn-war-toggle')).toHaveAttribute('aria-expanded', 'false');
      else await expect(page.locator('#btn-war-toggle')).toHaveAttribute('aria-expanded', 'true');
      const inside = (r: Rect): void => {
        expect(r.left).toBeGreaterThanOrEqual(-0.5);
        expect(r.top).toBeGreaterThanOrEqual(-0.5);
        expect(r.right).toBeLessThanOrEqual(vp.width + 0.5);
        expect(r.bottom).toBeLessThanOrEqual(vp.height + 0.5);
      };
      const dock = (await rect(page, '.dock')) as Rect;
      if (!vp.phone) {
        const panel = (await rect(page, '#war-panel')) as Rect;
        inside(panel);
        expect(overlaps(panel, dock)).toBe(false);
        // beside the tools, not over them
        const tools = (await rect(page, '.tool-panel')) as Rect;
        expect(overlaps(panel, tools)).toBe(false);
        // every row fits: nothing in the table is cut off by the panel's own scroll
        const table = (await rect(page, '#war-table')) as Rect;
        expect(table.right).toBeLessThanOrEqual(panel.right + 0.5);
        const body = await page.locator('#war-body').evaluate((e) => ({
          scroll: e.scrollHeight,
          client: e.clientHeight,
        }));
        if (vp.height >= 700) expect(body.scroll).toBeLessThanOrEqual(body.client + 1);
      } else {
        // open from the status chip: a drill-in that fills the area above the dock
        await page.locator('#hud-status').click();
        await expect(page.locator('#war-body')).toBeVisible();
        const open = (await rect(page, '#war-panel')) as Rect;
        inside(open);
        expect(open.width).toBeGreaterThan(vp.width - 24);
        expect(open.bottom).toBeLessThanOrEqual(dock.top + 0.5);
        const table = (await rect(page, '#war-table')) as Rect;
        expect(table.right).toBeLessThanOrEqual(open.right + 0.5);
        await page.locator('#btn-war-toggle').click();
      }
      await runTo(page, END);
      const banner = (await rect(page, '#war-banner')) as Rect;
      inside(banner);
      const bar = (await rect(page, '.time-bar')) as Rect;
      expect(overlaps(banner, bar)).toBe(false);
      const dock2 = (await rect(page, '.dock')) as Rect;
      expect(dock2.top).toBeGreaterThan(vp.height * 0.3); // the dock never swallows the view
      for (const id of ['#war-new-battle', '#war-keep-watching']) {
        const b = (await rect(page, id)) as Rect;
        inside(b);
        expect(b.height).toBeGreaterThanOrEqual(vp.phone ? 40 : 32);
      }
    });
  });
}

// Screenshots for review (EN and SK, desktop and phone): only on request, in chromium.
test('screenshots for review', async ({ browser, browserName }) => {
  const dir = process.env['FM_WAR_SHOTS'];
  test.skip(dir === undefined || browserName !== 'chromium', 'only on request, in chromium');
  mkdirSync(dir as string, { recursive: true });
  const sets = [
    { name: 'desktop', width: 1366, height: 768 },
    { name: 'phone', width: 390, height: 844 },
  ] as const;
  for (const lang of ['en', 'sk'] as const) {
    for (const s of sets) {
      const ctx = await browser.newContext({
        viewport: { width: s.width, height: s.height },
        locale: lang === 'sk' ? 'sk-SK' : 'en-US',
        storageState: {
          cookies: [],
          origins: [
            {
              origin: new URL(process.env['E2E_BASE'] ?? 'http://localhost:4173').origin,
              localStorage: [
                { name: 'formicarium.intro.dismissed.v1', value: '1' },
                { name: 'formicarium.view.v1', value: '2d' },
                { name: 'formicarium.locale.v1', value: lang },
              ],
            },
          ],
        },
      });
      const page = await ctx.newPage();
      await page.goto(`${process.env['E2E_BASE'] ?? 'http://localhost:4173'}${WIN}`);
      await expect(page.locator('#war-panel')).toBeVisible({ timeout: 15_000 });
      await runTo(page, 300);
      await frame(page, 150, 100, s.name === 'phone' ? 6 : 9);
      await page.screenshot({ ...SHOT, path: `${dir}/war-fight-${s.name}-${lang}.png` });
      if (s.name === 'phone') {
        await page.locator('#btn-war-toggle').click();
        await page.screenshot({ ...SHOT, path: `${dir}/war-panel-${s.name}-${lang}.png` });
        await page.locator('#btn-war-toggle').click();
      }
      await runTo(page, END);
      await frame(page, 150, 100, s.name === 'phone' ? 5 : 8);
      await page.screenshot({ ...SHOT, path: `${dir}/war-banner-${s.name}-${lang}.png` });
      await ctx.close();
    }
  }
});
