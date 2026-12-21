import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SHOT, setLang, watchErrors } from './helpers.ts';
import {
  SIZES,
  boxOf,
  chooseInspect,
  device,
  host,
  openNest,
  settled,
  type Box,
} from './room-card-helpers.ts';

// The room card (docs/design/nest-detail-view.md 3.3): Enter on a room chip and a click in a room
// with the Inspect tool open it, in 2D and 3D, both themes, at 1280x800, 390x844 and 568x320. It
// is a dialog that sits in the HUD without covering the bars, the dock or itself clipped, it
// updates from the worker's occupancy and it follows the language live. Chromium and WebKit
// (Firefox has no WebGL on this host). ROOM_CARD_SHOTS=<dir> also writes a screenshot per case.

const SHOTS = process.env['ROOM_CARD_SHOTS'];

/** The card is inside the viewport, off the top bar and the dock, and its close button is hit-testable. */
async function expectCardPlaced(
  page: import('@playwright/test').Page,
  size: { w: number; h: number },
): Promise<Box> {
  const card = (await boxOf(page, '#room-card')) as Box;
  expect(card).not.toBeNull();
  expect(card.x).toBeGreaterThanOrEqual(-1);
  expect(card.y).toBeGreaterThanOrEqual(-1);
  expect(card.x + card.w).toBeLessThanOrEqual(size.w + 1);
  expect(card.y + card.h).toBeLessThanOrEqual(size.h + 1);
  // no other HUD control sits under the card (the bars, the tool and speed rows, the zoom stack)
  const covered = await page.evaluate(() => {
    const card = document.getElementById('room-card');
    if (card === null) return ['no card'];
    const c = card.getBoundingClientRect();
    const out: string[] = [];
    for (const b of document.querySelectorAll<HTMLElement>('#hud button, #hud [role="timer"]')) {
      if (card.contains(b) || b.offsetParent === null) continue;
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.x < c.right && c.x < r.right && r.y < c.bottom && c.y < r.bottom)
        out.push(b.id || b.textContent?.trim() || b.className);
    }
    return out;
  });
  expect(covered, 'HUD controls under the card').toEqual([]);
  // focus not obscured: the close button is the element at its own centre
  const hit = await page.evaluate(() => {
    const b = document.getElementById('inspect-close');
    if (b === null) return false;
    const r = b.getBoundingClientRect();
    const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return at !== null && b.contains(at);
  });
  expect(hit, 'the close button is covered').toBe(true);
  return card;
}

test.use({ actionTimeout: 20_000 });

test.describe('room card', () => {
  test.setTimeout(240_000);
  test('the brood section is there after the soil toggled (the host took longer than 10 s of sim time)', async ({
    browser,
    browserName,
  }) => {
    // Cause of the intermittent "#room-brood not found" under host load: the stub sent occupancy
    // rows for the first soil state only. After 100 ticks the soil shows the widened brood chamber
    // (another CELLS word), the page then trusts no row, and the card has no brood section.
    // 250 ticks run before the nest view opens reproduce it every time.
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', '2d');
    await openNest(page, '2d', 250);
    await settled(page);
    const brood = await page
      .locator('.room-chip')
      .evaluateAll((els) =>
        (els as HTMLElement[])
          .filter((e) => Number(e.dataset['tag']) === 2)
          .map((e) => Number(e.dataset['room'])),
      );
    expect(brood.length).toBeGreaterThan(0);
    await page.locator(`.room-chip[data-room="${brood[0]}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#room-card')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#room-brood')).toBeVisible();
    await expect(page.locator('.room-tile[data-stage="eggs"]')).toHaveAttribute('data-value', '4');
    await ctx.close();
  });

  for (const view of ['2d', '3d'] as const) {
    for (const scheme of ['dark', 'light'] as const) {
      for (const size of SIZES) {
        test(`${view} ${scheme} ${size.name}: Enter on a chip opens the card and centres the room`, async ({
          browser,
          browserName,
        }) => {
          test.skip(browserName === 'firefox', 'no WebGL on this host');
          const { ctx, page } = await device(browser, browserName, size, scheme, view);
          const errors = watchErrors(page);
          await openNest(page, view);
          await settled(page);
          // a chip that is on screen (on a landscape phone the story card hides some): the brood
          // room's when it shows, else the first one
          const shown = await page
            .locator('.room-chip')
            .evaluateAll((els) =>
              (els as HTMLElement[])
                .filter((e) => !e.hidden && e.style.visibility !== 'hidden')
                .map((e) => ({ id: Number(e.dataset['room']), tag: Number(e.dataset['tag']) })),
            );
          const pick = shown.find((c) => c.tag === 2) ?? shown[0];
          expect(pick, 'no chip on screen').toBeDefined();
          const room = pick as { id: number; tag: number };
          // the chip is a button: focus it and press Enter (the page's keyboard route)
          const chip = page.locator(`.room-chip[data-room="${room.id}"]`);
          await chip.focus();
          await page.keyboard.press('Enter');
          const card = page.locator('#room-card');
          await expect(card).toBeVisible({ timeout: 30_000 }); // the chunk is fetched on first use
          await expect(card).toHaveAttribute('role', 'dialog');
          await expect(card).toHaveAttribute('data-room', String(room.id));
          await expect(card).toHaveAttribute('data-tag', String(room.tag));
          await expect(page.locator('#room-card-title')).toHaveText(
            { 1: 'Queen chamber', 2: 'Brood chamber', 3: 'Food store' }[room.tag] as string,
          );
          // it holds the keyboard focus, and Escape closes it
          await expect
            .poll(() => page.evaluate(() => document.activeElement?.id))
            .toBe('room-card');
          await expectCardPlaced(page, size);
          // the sections of the card: ants by task, brood by stage, the climate line
          await expect(page.locator('#room-ants')).toBeVisible();
          if (room.tag === 2) {
            await expect(page.locator('#room-brood')).toBeVisible();
            await expect(page.locator('.room-tile[data-stage="eggs"]')).toHaveAttribute(
              'data-value',
              '4',
            );
            await expect(page.locator('.room-tile[data-stage="larvae"]')).toHaveAttribute(
              'data-value',
              '3',
            );
          }
          await expect(page.locator('#room-climate')).toContainText('CO₂');
          // the room is in view: its box centre is on the canvas (the camera eases in 3D)
          await expect
            .poll(
              async () => {
                const r = (await host(page, (h) => h.roomRects())).find((x) => x.id === room.id);
                const cx = (r?.x ?? -1) + (r?.w ?? 0) / 2;
                const cy = (r?.y ?? -1) + (r?.h ?? 0) / 2;
                return cx > 0 && cx < size.w && cy > 0 && cy < size.h;
              },
              { timeout: 30_000 },
            )
            .toBe(true);
          if (SHOTS !== undefined) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              ...SHOT,
              path: `${SHOTS}/card-enter-${view}-${size.name}-${scheme}-${browserName}.png`,
            });
          }
          await page.keyboard.press('Escape');
          await expect(card).toHaveCount(0);
          expect(errors).toEqual([]);
          await ctx.close();
        });

        test(`${view} ${scheme} ${size.name}: a click in a room with Inspect opens the card, cell rows in a disclosure`, async ({
          browser,
          browserName,
        }) => {
          test.skip(browserName === 'firefox', 'no WebGL on this host');
          const { ctx, page } = await device(browser, browserName, size, scheme, view);
          const errors = watchErrors(page);
          await openNest(page, view);
          let rooms = await settled(page);
          const big = [...rooms].sort((p, q) => q.w * q.h - p.w * p.h)[0] as (typeof rooms)[number];
          if (big.w < 70) {
            // the nest is 20 to 30 px wide on a small phone: zoom in on the largest room first
            // (a finger covers ants and rooms alike there, so the mouse picks from here on)
            const at = { x: big.x + big.w / 2, y: big.y + big.h / 2 };
            if (view === '2d') {
              await page.evaluate(({ x, y }) => {
                const v = (
                  globalThis as unknown as {
                    __formicarium: {
                      view: {
                        screenToWorld(x: number, y: number): { x: number; y: number };
                        lookAt(x: number, y: number): void;
                        setZoom(z: number): void;
                        camera: { zoom: number };
                      };
                    };
                  }
                ).__formicarium.view;
                const w = v.screenToWorld(x, y);
                v.lookAt(w.x, w.y);
                v.setZoom(v.camera.zoom * 2);
              }, at);
            } else {
              // the 3D camera is zoomed with the wheel about the pointer
              await page.mouse.move(at.x, at.y);
              for (let i = 0; i < 4; i++) {
                // (mobile WebKit has no wheel: the room stays as small as it is)
                await page.mouse.wheel(0, -300).catch(() => undefined);
                await page.waitForTimeout(150);
              }
            }
            rooms = await settled(page);
            const now = [...rooms].sort((p, q) => q.w * q.h - p.w * p.h)[0];
            // a 3D room that is still under 30 px wide has ants and their marks over all of it:
            // a pointer pick lands on an ant there (the Enter route above covers this size)
            test.skip(view === '3d' && (now?.w ?? 0) < 30, 'the 3D room is too small to hit');
          }
          const insets = await host(page, (h) => h.viewInsets);
          await chooseInspect(page);
          // Click into the largest room first. An ant under the pointer wins the pick (its own
          // card) and a HUD control may cover a spot, so try a few spots of each room.
          const spots = [0.5, 0.25, 0.75, 0.1, 0.9].flatMap((fx) =>
            [0.5, 0.25, 0.75].map((fy) => [fx, fy] as const),
          );
          let clicked: number | null = null;
          search: for (const room of [...rooms].sort((a, b) => b.w * b.h - a.w * a.h)) {
            for (const [fx, fy] of spots) {
              const x = room.x + room.w * fx;
              const y = room.y + room.h * fy;
              const onCanvas = await page.evaluate(
                ([px, py]) =>
                  document.elementFromPoint(px as number, py as number)?.tagName === 'CANVAS',
                [x, y],
              );
              if (!onCanvas || x < insets.left || x > size.w - insets.right) continue;
              // a finger on a phone, the mouse elsewhere
              if (size.phone && size.h > 400 && view === '2d') await page.touchscreen.tap(x, y);
              else await page.mouse.click(x, y);
              // The pick resolves on a later frame's snapshot (worker round trip), which a loaded
              // host delays by seconds: wait for whichever card the click opens, then look.
              await page
                .locator('#room-card, #inspect-card')
                .first()
                .waitFor({ state: 'visible', timeout: 4_000 })
                .catch(() => undefined);
              // the pick may show an ant's card first and settle on the room a frame later
              await page.waitForTimeout(500);
              if (await page.locator('#room-card').isVisible()) {
                clicked = room.id;
                break search;
              }
              if (await page.locator('#inspect-card').isVisible())
                await page.keyboard.press('Escape');
            }
          }
          expect(clicked, 'no spot of any room opened the card').not.toBeNull();
          const card = page.locator('#room-card');
          await expect(card).toBeVisible({ timeout: 30_000 });
          await expect(card).toHaveAttribute('data-room', String(clicked));
          await expectCardPlaced(page, size);
          // the soil-cell rows moved into a closed disclosure
          const details = page.locator('#room-cell-details');
          await expect(details).toBeVisible();
          expect(await details.evaluate((e) => (e as HTMLDetailsElement).open)).toBe(false);
          await details.locator('summary').click();
          await expect(page.locator('#inspect-material')).toBeVisible();
          if (SHOTS !== undefined) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              ...SHOT,
              path: `${SHOTS}/card-click-${view}-${size.name}-${scheme}-${browserName}.png`,
            });
          }
          expect(errors).toEqual([]);
          await ctx.close();
        });
      }
    }
  }

  test('the chips show the ants of each room and the card follows the language live', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', '2d');
    await openNest(page, '2d');
    const rooms = await settled(page);
    const brood = rooms.find((r) => r.tag === 2);
    // the stub sends 1 + (id % 4) workers into each room: the chip has a count and a counted name
    const chip = page.locator(`.room-chip[data-room="${brood?.id}"]`);
    const n = 1 + ((brood?.id ?? 0) % 4);
    await expect(chip).toHaveAttribute(
      'aria-label',
      n === 1 ? 'Brood: 1 worker' : `Brood: ${n} workers`,
    );
    await expect(chip.locator('.chip-count')).toHaveText(String(n));
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#room-card')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#room-ants-title')).toHaveText('Ants here');
    await setLang(page, 'sk');
    await expect(page.locator('#room-card-title')).toHaveText('Komora plodu');
    await expect(page.locator('#room-ants-title')).toHaveText('Mravce tu');
    await expect(page.locator('#room-brood-title')).toHaveText('Plod tu');
    await expect(chip).toHaveAttribute('aria-label', /^Plod: \d+ robotn/);
    await setLang(page, 'en');
    await expect(page.locator('#room-ants-title')).toHaveText('Ants here');
    await ctx.close();
  });

  test('the queen room says whether the queen is in it', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox', 'no WebGL on this host');
    const { ctx, page } = await device(browser, browserName, SIZES[0], 'dark', '2d');
    await openNest(page, '2d');
    const rooms = await settled(page);
    const queen = rooms.find((r) => r.tag === 1);
    await page.locator(`.room-chip[data-room="${queen?.id}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#room-queen')).toHaveText('The queen is here.', { timeout: 30_000 });
    await ctx.close();
  });
});
