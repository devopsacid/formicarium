import { expect, test, type Page } from '@playwright/test';
import { STUB_V2_MODES, info, openMenu, setLang, watchErrors } from './helpers.ts';

// Slovak language version: the switcher, live re-rendering (HUD, canvas labels, <html lang>,
// <title>), persistence, browser-language detection and layout of the longer Slovak strings.

const V2 = STUB_V2_MODES[0].url;
const LOCALE_KEY = 'formicarium.locale.v1';

async function readyV2(page: Page): Promise<void> {
  await page.goto(V2);
  // on a phone the drawer is folded away until the status chip opens it: wait for it to exist
  await expect(page.locator('#colony-drawer')).toBeAttached({ timeout: 15_000 });
}

async function switchTo(page: Page, id: 'en' | 'sk'): Promise<void> {
  await setLang(page, id);
  await openMenu(page);
  await expect(page.locator(`#lang-${id}`)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
}

test.describe('Slovak version', () => {
  test('the switch changes the time bar, tools, intro card, title and html lang, and persists', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/?scenario=trail-toy');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#btn-pause')).toHaveText('Pause');
    await openMenu(page);
    await expect(page.locator('#lang-en')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    await switchTo(page, 'sk');
    await expect(page.locator('html')).toHaveAttribute('lang', 'sk');
    await expect(page).toHaveTitle(/mravčia kolónia/);
    await expect(page.locator('#btn-pause')).toHaveText('Pauza');
    await expect(page.locator('#tool-brush')).toContainText('Štetec');
    await expect(page.locator('#tool-pan')).toContainText('Posun');
    await expect(page.locator('#clock-day')).toContainText('Deň 1');
    await expect(page.locator('#overlay-0')).toContainText('Potrava');
    await expect(page.locator('#scale-bar')).toHaveAttribute('aria-label', /^Mierka: /);
    await expect(page.locator('#btn-reset-view')).toContainText('Celok');
    // the canvas help text for screen readers follows too
    await expect(page.locator('#canvas-help')).toContainText('Ťahaním posúvaš');

    await page.locator('#btn-help').click();
    await expect(page.locator('#help-dialog')).toContainText('Klávesové skratky');
    await expect(page.locator('#help-dialog')).toContainText('Stlač B a nakresli stopu');
    await page.keyboard.press('Escape');

    expect(await page.evaluate((k) => localStorage.getItem(k), LOCALE_KEY)).toBe('sk');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'sk');
    await expect(page.locator('#btn-pause')).toHaveText('Pauza');
    await openMenu(page);
    await expect(page.locator('#lang-sk')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    await switchTo(page, 'en');
    await expect(page.locator('#btn-pause')).toHaveText('Pause');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(page.locator('#btn-pause')).toHaveText('Pause');
    expect(errors).toEqual([]);
  });

  test('the language buttons work from the keyboard', async ({ page }) => {
    await page.goto('/?scenario=trail-toy');
    await openMenu(page);
    await page.locator('#lang-sk').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#btn-pause')).toHaveText('Pauza');
    await page.locator('#lang-en').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#btn-pause')).toHaveText('Pause');
  });

  test('the colony panel and the nest view labels switch live (stub:v2)', async ({ page }) => {
    const errors = watchErrors(page);
    await readyV2(page);
    await expect(page.locator('#colony-tab-meta')).toContainText('workers');
    await switchTo(page, 'sk');
    await expect(page.locator('#colony-tab-meta')).toContainText(/robotníc|robotnic/);
    await page.locator('#btn-colony-toggle').click();
    await expect(page.locator('#colony-queen-status')).toHaveText('Znáša vajíčka');
    await expect(page.locator('#colony-queen h3')).toHaveText('Kráľovná');
    await expect(page.locator('#colony-food h3')).toHaveText('Zásoby potravy');
    // decimal comma and a no-break space before the unit
    await expect(page.locator('#colony-sugar-mass')).toHaveText(/^2,40\s+mg$/);
    await expect(page.locator('#colony-brood h3')).toHaveText('Plod');
    await expect(page.locator('#colony-tasks')).toContainText('Zberačky');
    await expect(page.locator('#policy-title')).toHaveText('Riadenie kolónie');
    await expect(page.locator('#tool-inspect')).toContainText('Skúmať');

    // nest view: the canvas labels are Slovak, and flip back live
    await page.locator('#btn-colony-toggle').click();
    await page.locator('#btn-view-toggle').click();
    await expect(page.locator('#btn-view-toggle')).toHaveText(/Povrch/);
    const labels = async (): Promise<string[]> =>
      ((await info(page)) as unknown as { nestLabels: string[] }).nestLabels;
    await expect.poll(labels).toContain('Povrch');
    await expect.poll(labels).toContain('Plod');
    await switchTo(page, 'en');
    await expect.poll(labels).toContain('Surface');
    await expect.poll(labels).toContain('Brood');
    expect(errors).toEqual([]);
  });
});

test.describe('language detection', () => {
  test.describe('Slovak browser', () => {
    test.use({ locale: 'sk-SK' });
    test('starts in Slovak', async ({ page }) => {
      await page.goto('/?scenario=trail-toy');
      await expect(page.locator('html')).toHaveAttribute('lang', 'sk');
      await expect(page.locator('#btn-pause')).toHaveText('Pauza');
    });
  });
  test.describe('Czech browser', () => {
    test.use({ locale: 'cs-CZ' });
    test('falls back to English', async ({ page }) => {
      await page.goto('/?scenario=trail-toy');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('#btn-pause')).toHaveText('Pause');
    });
  });
  test.describe('saved choice beats the browser language', () => {
    test.use({ locale: 'sk-SK' });
    test('English saved, Slovak browser', async ({ page }) => {
      await page.addInitScript((k) => localStorage.setItem(k, 'en'), LOCALE_KEY);
      await page.goto('/?scenario=trail-toy');
      await expect(page.locator('#btn-pause')).toHaveText('Pause');
    });
  });
});

test.describe('Slovak layout', () => {
  const sizes = [
    { name: '1024x600', width: 1024, height: 600 },
    { name: '1366x768', width: 1366, height: 768 },
    { name: '390x844', width: 390, height: 844 },
  ];
  for (const vp of sizes) {
    test(`${vp.name}: no clipped text, nothing off screen, short buttons`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await readyV2(page);
      await switchTo(page, 'sk');
      await page.locator('#btn-help').click();
      await expect(page.locator('#help-dialog')).toBeVisible();
      const report = async (): Promise<string[]> =>
        page.evaluate(() => {
          const bad: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>(
            '#hud button, #hud .clock, #hud .scale, #hud legend, #hud .colony-toggle-meta',
          )) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const id = el.id || el.className || el.tagName;
            if (el.scrollWidth > el.clientWidth + 1) bad.push(`${id} clipped`);
            if (r.left < -1 || r.right > innerWidth + 1) bad.push(`${id} off screen`);
            // a button label that wraps to a second line is a layout fault
            if (el.tagName === 'BUTTON' && r.height > 56) bad.push(`${id} tall ${r.height}`);
          }
          return bad;
        });
      expect(await report()).toEqual([]);
      await expect(page.locator('#help-title')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('#help-dialog')).toHaveCount(0);
      await openMenu(page);
      expect(await report()).toEqual([]);
      await page.keyboard.press('Escape');
      // the same with the colony panel open (on phones it replaces the other panels)
      if (vp.width >= 600) {
        await page.locator('#btn-colony-toggle').click();
        await expect(page.locator('#colony-body')).toBeVisible();
        expect(await report()).toEqual([]);
        const body = await page.locator('#colony-body').evaluate((el) => ({
          sw: el.scrollWidth,
          cw: el.clientWidth,
        }));
        expect(body.sw).toBeLessThanOrEqual(body.cw + 1);
      }
    });
  }
});
