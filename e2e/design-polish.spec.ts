import { expect, test, type Page } from '@playwright/test';
import { closeMenu, openMenu, openSaves, openWorld, tickOf, watchErrors } from './helpers.ts';

// Desktop polish 2026-12 (docs/design/ux-polish-2026-12.md): measured geometry for each layout
// fix, AA contrast of the new colour uses in both themes, focus inside the menu, reduced motion.

const THEME_KEY = 'formicarium.theme.v1';
const LOCALE_KEY = 'formicarium.locale.v1';
const TRAIL = '/?scenario=stub:300&seed=4';
const FOUNDING = '/?scenario=stub:v4-founding';
const COLONY = '/?scenario=stub:v4';
const SIZES = [
  { w: 1024, h: 768 },
  { w: 1280, h: 720 },
  { w: 1280, h: 800 },
  { w: 1440, h: 900 },
] as const;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function open(
  page: Page,
  url: string,
  opts: { theme?: 'dark' | 'light'; locale?: 'en' | 'sk' } = {},
): Promise<void> {
  await page.addInitScript(
    ([themeKey, theme, localeKey, locale]) => {
      try {
        if (theme) localStorage.setItem(themeKey as string, theme);
        if (locale) localStorage.setItem(localeKey as string, locale);
      } catch {
        // storage blocked: defaults
      }
    },
    [THEME_KEY, opts.theme ?? '', LOCALE_KEY, opts.locale ?? ''],
  );
  await page.goto(url);
  await expect.poll(() => tickOf(page), { timeout: 45_000 }).toBeGreaterThan(1);
}

const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
    selector,
  );
const box = async (page: Page, selector: string): Promise<Box> => {
  const all = await boxes(page, selector);
  expect(all.length, selector).toBeGreaterThan(0);
  return all[0] as Box;
};

/** The left edge of an element's text (its first line box), not of its padded box. */
const textLeft = (page: Page, selector: string): Promise<number> =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el === null) throw new Error(`no ${sel}`);
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects()[0]?.left ?? -1;
  }, selector);

/**
 * WCAG contrast of `fg`'s colour property against the first opaque background at or above `bg`.
 * Colours are read through a canvas, so `color-mix()` and other colour spaces resolve to sRGB.
 */
const contrast = (page: Page, fg: string, prop: string, bg: string): Promise<number> =>
  page.evaluate(
    ([fgSel, cssProp, bgSel]) => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (ctx === null) throw new Error('no 2d context');
      const rgba = (css: string): number[] => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      const lum = (c: number[]): number => {
        const f = (v: number): number => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(c[0] ?? 0) + 0.7152 * f(c[1] ?? 0) + 0.0722 * f(c[2] ?? 0);
      };
      const fgEl = document.querySelector(fgSel as string);
      let bgEl: Element | null = document.querySelector(bgSel as string);
      if (fgEl === null || bgEl === null) throw new Error(`missing ${fgSel} or ${bgSel}`);
      let back = [0, 0, 0, 0];
      while (bgEl !== null) {
        back = rgba(getComputedStyle(bgEl).backgroundColor);
        if ((back[3] ?? 0) === 255) break;
        bgEl = bgEl.parentElement;
      }
      const front = rgba(getComputedStyle(fgEl).getPropertyValue(cssProp as string));
      const a = (front[3] ?? 255) / 255;
      const flat = front.slice(0, 3).map((v, i) => v * a + (back[i] ?? 0) * (1 - a));
      const [hi, lo] = [lum(flat), lum(back)].sort((x, y) => y - x) as [number, number];
      return (hi + 0.05) / (lo + 0.05);
    },
    [fg, prop, bg],
  );

const style = (page: Page, selector: string, prop: string): Promise<string> =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

const noHorizontalScroll = async (page: Page): Promise<void> => {
  const { sw, cw } = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  expect(sw).toBeLessThanOrEqual(cw);
};

test.describe('desktop polish: top bar', () => {
  for (const vp of SIZES)
    test(`${vp.w}x${vp.h}: the three islands share one centre line and the chip is as tall as the menu button`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await open(page, COLONY);
      const status = await box(page, '#hud-status');
      const time = await box(page, '.hud-topbar .time-bar');
      const menu = await box(page, '#btn-menu');
      const mid = (b: Box): number => b.y + b.h / 2;
      expect(Math.abs(mid(status) - mid(time))).toBeLessThanOrEqual(1);
      expect(Math.abs(mid(menu) - mid(time))).toBeLessThanOrEqual(1);
      expect(Math.abs(status.h - menu.h)).toBeLessThanOrEqual(1);
      // the time bar stays centred on the screen
      expect(Math.abs(time.x + time.w / 2 - vp.w / 2)).toBeLessThanOrEqual(2);
      // the read-out is set apart by a rule and never wraps under the buttons
      const clock = await box(page, '.hud-topbar .clock');
      const lastSpeed = (await boxes(page, '.hud-topbar .time-controls button')).at(-1) as Box;
      expect(clock.x).toBeGreaterThanOrEqual(lastSpeed.x + lastSpeed.w);
      expect(Math.abs(mid(clock) - mid(time))).toBeLessThanOrEqual(1);
      expect(await style(page, '.hud-topbar .clock', 'border-left-width')).toBe('1px');
      await noHorizontalScroll(page);
    });
});

test.describe('desktop polish: the skip note', () => {
  for (const vp of SIZES)
    for (const locale of ['en', 'sk'] as const)
      test(`${locale} ${vp.w}x${vp.h}: it hangs under the time bar and moves nothing`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.w, height: vp.h });
        await open(page, COLONY, { locale });
        const before = {
          time: await box(page, '.hud-topbar .time-bar'),
          tools: await box(page, '.tool-panel'),
          colony: await box(page, '#colony-drawer'),
        };
        await page.locator('#btn-skip').click();
        await expect(page.locator('#skip-note')).toBeVisible({ timeout: 30_000 });
        // wait for the note that stays (the stop reason), then measure
        await expect(page.locator('#skip-note')).toHaveAttribute('data-state', 'stopped', {
          timeout: 30_000,
        });
        const note = await box(page, '#skip-note');
        const time = await box(page, '.hud-topbar .time-bar');
        const tools = await box(page, '.tool-panel');
        const colony = await box(page, '#colony-drawer');
        // nothing moved or grew: the bar, the Tools panel and the right column are where they were
        for (const [a, b] of [
          [before.time, time],
          [before.tools, tools],
          [before.colony, colony],
        ] as const) {
          expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(a.h - b.h)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(a.w - b.w)).toBeLessThanOrEqual(0.5);
        }
        // under the bar, centred on it, between the side columns
        expect(note.y).toBeGreaterThanOrEqual(time.y + time.h);
        expect(note.y - (time.y + time.h)).toBeLessThanOrEqual(8);
        expect(Math.abs(note.x + note.w / 2 - (time.x + time.w / 2))).toBeLessThanOrEqual(1);
        expect(note.x).toBeGreaterThanOrEqual(tools.x + tools.w + 8);
        expect(note.x + note.w).toBeLessThanOrEqual(colony.x - 8);
        expect(await contrast(page, '#skip-note', 'color', '#skip-note')).toBeGreaterThanOrEqual(
          4.5,
        );
        await noHorizontalScroll(page);
      });
});

test.describe('desktop polish: the menu', () => {
  for (const locale of ['en', 'sk'] as const)
    for (const vp of [SIZES[0], SIZES[2]])
      test(`${locale} ${vp.w}x${vp.h}: commands share one left edge, settings controls one right edge, all inside the panel`, async ({
        page,
      }) => {
        const errors = watchErrors(page);
        await page.setViewportSize({ width: vp.w, height: vp.h });
        await open(page, TRAIL, { locale });
        await openMenu(page);
        const panel = await box(page, '#app-menu-panel');
        expect(panel.x).toBeGreaterThanOrEqual(0);
        expect(panel.x + panel.w).toBeLessThanOrEqual(vp.w);
        expect(panel.y + panel.h).toBeLessThanOrEqual(vp.h);
        // every command row spans the panel, so their labels start on one line
        const commands = await boxes(page, '#app-menu-panel > .menu-item');
        expect(commands.length).toBeGreaterThanOrEqual(4);
        for (const c of commands) {
          expect(Math.abs(c.x - (commands[0] as Box).x)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(c.w - (commands[0] as Box).w)).toBeLessThanOrEqual(0.5);
        }
        // the labels of the settings start on the same line as the command labels
        const saves = await textLeft(page, '#menu-saves');
        for (const label of ['#language-label', '#theme-label', '#menu-scale-label'])
          expect(Math.abs((await textLeft(page, label)) - saves), label).toBeLessThanOrEqual(1);
        // every control group ends on one right edge, inside its row, in both languages (a long
        // SK label pushes its control to the next line, still right-aligned)
        const groups = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '#app-menu-panel .seg-buttons, #app-menu-panel .language button:last-of-type',
            ),
          ].map((el) => {
            const r = el.getBoundingClientRect();
            const row = (el.closest('.menu-row') as HTMLElement).getBoundingClientRect();
            return { left: r.left, right: r.right, rowLeft: row.left, rowRight: row.right };
          }),
        );
        expect(groups.length).toBeGreaterThanOrEqual(3);
        for (const g of groups) {
          expect(g.left).toBeGreaterThanOrEqual(g.rowLeft - 0.5);
          expect(g.right).toBeLessThanOrEqual(g.rowRight + 0.5);
          expect(Math.abs(g.right - (groups[0] as (typeof groups)[number]).right)).toBeLessThan(1);
        }
        // two rules split the three groups
        expect((await boxes(page, '#app-menu-panel > .menu-sep')).length).toBe(2);
        await noHorizontalScroll(page);
        await closeMenu(page);
        expect(errors).toEqual([]);
      });

  test('keyboard: every item shows a focus ring and is never clipped by the panel', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, TRAIL);
    await page.locator('#btn-menu').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#app-menu-panel')).toBeVisible();
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const panel = document.getElementById('app-menu-panel');
        if (el === null || panel === null || !panel.contains(el)) return null;
        const r = el.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          id: el.id,
          inside: r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom,
          outline: `${cs.outlineStyle} ${cs.outlineWidth}`,
        };
      });
      if (f === null) break;
      expect(f.inside, f.id).toBe(true);
      expect(f.outline, f.id).toBe('solid 2px');
      seen.add(f.id);
      await page.keyboard.press('ArrowDown');
    }
    for (const id of ['menu-saves', 'menu-world', 'menu-help']) expect(seen.has(id), id).toBe(true);
  });

  for (const theme of ['dark', 'light'] as const)
    test(`${theme}: a hovered command keeps AA text and the settings labels read on the panel`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, TRAIL, { theme });
      await openMenu(page);
      await page.locator('#menu-world').hover();
      await expect
        .poll(() => contrast(page, '#menu-world', 'color', '#menu-world'))
        .toBeGreaterThanOrEqual(4.5);
      expect(await style(page, '#menu-world', 'background-color')).not.toBe('rgba(0, 0, 0, 0)');
      for (const label of ['#language-label', '#theme-label', '#menu-scale-label'])
        expect(
          await contrast(page, label, 'color', '#app-menu-panel'),
          label,
        ).toBeGreaterThanOrEqual(4.5);
      // the segment edge is a control boundary: 3:1 on the panel
      expect(
        await contrast(page, '#theme-system', 'border-top-color', '#app-menu-panel'),
      ).toBeGreaterThanOrEqual(3);
    });
});

test.describe('desktop polish: cards and panels', () => {
  for (const locale of ['en', 'sk'] as const)
    test(`${locale}: the founding card's title starts on the left edge of its text`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, FOUNDING, { locale });
      await expect(page.locator('#founding-banner')).toBeVisible();
      const title = await textLeft(page, '#founding-state');
      const hint = await textLeft(page, '#founding-hint');
      expect(Math.abs(title - hint)).toBeLessThanOrEqual(1);
      const card = await box(page, '#founding-banner');
      expect(title - card.x).toBeGreaterThanOrEqual(12);
      expect(title - card.x).toBeLessThanOrEqual(20);
    });

  for (const vp of SIZES)
    test(`${vp.w}x${vp.h}: while founding, the Colony chip and the activity card form one column`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await open(page, FOUNDING);
      await expect(page.locator('#founding-banner')).toBeVisible();
      const chip = await box(page, '#colony-drawer');
      const card = await box(page, '#founding-banner');
      // one left edge, one right edge, the card one gap under the chip
      expect(Math.abs(chip.x - card.x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(chip.x + chip.w - (card.x + card.w))).toBeLessThanOrEqual(0.5);
      expect(card.y - (chip.y + chip.h)).toBeGreaterThanOrEqual(7.5);
      expect(card.y - (chip.y + chip.h)).toBeLessThanOrEqual(8.5);
      expect(Math.abs(vp.w - (card.x + card.w) - 8)).toBeLessThanOrEqual(0.5);
      // the count ends at the chip's right edge, the title starts at its left
      const meta = await box(page, '#colony-tab-meta');
      expect(chip.x + chip.w - (meta.x + meta.w)).toBeLessThanOrEqual(24);
      await noHorizontalScroll(page);
    });

  test('disclosures show one marker that turns when they open', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, FOUNDING);
    const marker = (sel: string): Promise<{ w: string; clip: string; list: string }> =>
      page.locator(sel).evaluate((el) => {
        const before = getComputedStyle(el, '::before');
        return { w: before.width, clip: before.clipPath, list: getComputedStyle(el).listStyleType };
      });
    const note = '#founding-banner summary';
    await expect(page.locator(note)).toBeVisible();
    const closed = await marker(note);
    expect(closed.w).toBe('8px');
    expect(closed.clip).toContain('polygon');
    expect(closed.list).toBe('none');
    await page.locator(note).click();
    const opened = await marker(note);
    expect(opened.clip).toContain('polygon');
    expect(opened.clip).not.toBe(closed.clip);
    // the marker sits left of the tag, on the card's text edge
    expect(
      Math.abs((await box(page, note)).x - (await textLeft(page, '#founding-hint'))),
    ).toBeLessThanOrEqual(1);
    await openWorld(page);
    const advanced = await marker('.world-advanced summary');
    expect(advanced.w).toBe('8px');
    expect(advanced.clip).toBe(closed.clip);
  });

  for (const vp of SIZES)
    test(`${vp.w}x${vp.h}: the tutorial tracker sits right of the Tools panel, never under it`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto('/?scenario=tutorial-meadow&seed=1&tutorial=meadow&step=m1');
      await expect(page.locator('#mission')).toBeVisible({ timeout: 45_000 });
      const tools = await box(page, '.tool-panel');
      const mission = await box(page, '#mission');
      expect(mission.x).toBeGreaterThanOrEqual(tools.x + tools.w + 8);
      expect(mission.x + mission.w).toBeLessThanOrEqual(vp.w - 8);
      await noHorizontalScroll(page);
    });

  for (const vp of [SIZES[2], SIZES[3]])
    test(`sk ${vp.w}x${vp.h}: Pan, Brush and Inspect share one row of the Tools panel`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await open(page, COLONY, { locale: 'sk' });
      const pan = await box(page, '#tool-pan');
      const brush = await box(page, '#tool-brush');
      const inspect = await box(page, '#tool-inspect');
      expect(Math.abs(brush.y - pan.y)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(inspect.y - pan.y)).toBeLessThanOrEqual(0.5);
      const panel = await box(page, '.tool-panel');
      expect(inspect.x + inspect.w).toBeLessThanOrEqual(panel.x + panel.w);
    });

  test('every island over the world has the same lift; the section labels are one style', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, COLONY);
    await page.locator('#btn-colony-toggle').click();
    await expect(page.locator('#colony-body')).toBeVisible();
    const lift = await style(page, '.tool-panel', 'box-shadow');
    expect(lift).not.toBe('none');
    for (const sel of ['.view-bar', '.hud-topbar .time-bar', '#hud-status', '#colony-drawer'])
      expect(await style(page, sel, 'box-shadow'), sel).toBe(lift);
    // radius: one value for every island
    const radius = await style(page, '.tool-panel', 'border-top-left-radius');
    for (const sel of ['.view-bar', '.hud-topbar .time-bar', '#hud-status', '#colony-drawer'])
      expect(await style(page, sel, 'border-top-left-radius'), sel).toBe(radius);
    // section labels: the colony panel's style is the reference
    const label = async (sel: string): Promise<string> =>
      [
        await style(page, sel, 'font-size'),
        await style(page, sel, 'font-weight'),
        await style(page, sel, 'text-transform'),
        await style(page, sel, 'font-family'),
        await style(page, sel, 'color'),
      ].join('|');
    const reference = await label('.colony-section h3');
    await openSaves(page);
    expect(await label('.saves-group h3')).toBe(reference);
    await page.keyboard.press('Escape');
    await openMenu(page);
    await page.locator('#menu-help').click();
    await expect(page.locator('#help-dialog')).toBeVisible();
    expect(await label('#help-dialog h3')).toBe(reference);
  });

  for (const locale of ['en', 'sk'] as const)
    test(`${locale}: the help table has one key column and one description column`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1024, height: 768 });
      await open(page, TRAIL, { locale });
      await openMenu(page);
      await page.locator('#menu-help').click();
      await expect(page.locator('#help-dialog')).toBeVisible();
      const keys = await boxes(page, '#help-keys dt');
      const whats = await boxes(page, '#help-keys dd');
      expect(keys.length).toBeGreaterThan(10);
      expect(whats.length).toBe(keys.length);
      for (const k of keys) expect(Math.abs(k.x - (keys[0] as Box).x)).toBeLessThanOrEqual(0.5);
      for (const w of whats) expect(Math.abs(w.x - (whats[0] as Box).x)).toBeLessThanOrEqual(0.5);
      // no key cell runs into its description
      keys.forEach((k, i) => expect(k.x + k.w).toBeLessThanOrEqual((whats[i] as Box).x + 0.5));
      const dialog = await box(page, '#help-dialog');
      for (const w of whats) expect(w.x + w.w).toBeLessThanOrEqual(dialog.x + dialog.w);
      await noHorizontalScroll(page);
    });

  for (const theme of ['dark', 'light'] as const)
    test(`${theme}: world cards: tags and the chosen card meet AA; the choice is an edge, not a fill alone`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      // a real scenario: the stub worlds have no card, so nothing would be chosen
      await open(page, '/?scenario=trail-toy', { theme });
      await openWorld(page);
      const chosen = ".world-card[data-selected='true']";
      await expect(page.locator(chosen)).toHaveCount(1);
      expect(await contrast(page, '.world-tag', 'color', '.world-tag')).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(page, `${chosen} .world-tag`, 'color', chosen)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        await contrast(page, `${chosen} .world-card-desc`, 'color', chosen),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await contrast(page, chosen, 'border-top-color', '.world-dialog'),
      ).toBeGreaterThanOrEqual(3);
      expect(await style(page, chosen, 'box-shadow')).toContain('inset');
      // the day caption of the clock is muted but still AA
      await page.keyboard.press('Escape');
      expect(await contrast(page, '#clock-day', 'color', '.time-bar')).toBeGreaterThanOrEqual(4.5);
    });
});

test.describe('desktop polish: motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('reduced motion: buttons and cards do not animate', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, TRAIL);
    expect(await style(page, '#tool-pan', 'transition-duration')).toMatch(/^0s(, 0s)*$/);
    await openWorld(page);
    expect(await style(page, '.world-card', 'transition-duration')).toMatch(/^0s(, 0s)*$/);
  });
});
