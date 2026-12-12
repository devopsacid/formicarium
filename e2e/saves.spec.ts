import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import {
  hud,
  openMenu,
  openSaves,
  pauseSim,
  startWorld,
  stepTicks,
  watchErrors,
  workerTick,
} from './helpers.ts';

// Saves UI and storage (ADR-007 section 7, "UI" row), against the stub backend's fake save:
// slots in IndexedDB, load through a fresh worker, export and import, refusals, autosave,
// storage that is missing, and both languages. The last block saves and loads the real sim.

const URL_STUB = '/?scenario=stub:300&seed=4';
const LOCALE_KEY = 'formicarium.locale.v1';

type Fm = {
  client: { loaded: { tick: number; rebased: boolean } | null };
  store: { get(): { paused: boolean; scenario: string; seed: number } };
};

async function start(page: Page, url = URL_STUB): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(
    () => (globalThis as unknown as { __formicarium?: unknown }).__formicarium !== undefined,
  );
  await expect.poll(() => workerTick(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(0);
}

const row = (page: Page, id: string) => page.locator(`.saves-row[data-slot="${id}"]`);

/** Run `ticks` while paused, then save into `slot` with the panel and wait for the toast. */
async function saveAt(page: Page, ticks: number, slot = 'slot-1'): Promise<number> {
  await stepTicks(page, ticks);
  const tick = await workerTick(page);
  await openSaves(page);
  // an empty named slot is not listed: "Save to a new slot" fills the first free one
  if ((await row(page, slot).count()) === 0) {
    await expect(page.locator('#saves-new-slot')).toHaveAttribute('data-slot', slot);
    await page.locator('#saves-new-slot').click();
  } else await row(page, slot).locator('[data-action="save"]').click();
  await expect(row(page, slot)).toHaveAttribute('data-filled', 'true');
  await expect(page.locator('#saves-toast')).toHaveAttribute('data-tone', 'info');
  return tick;
}

async function loadedTick(page: Page): Promise<number> {
  await page.waitForFunction(
    () =>
      (globalThis as unknown as { __formicarium?: Fm }).__formicarium?.client.loaded !== null &&
      (globalThis as unknown as { __formicarium?: Fm }).__formicarium?.client.loaded !== undefined,
  );
  return page.evaluate(
    () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.loaded?.tick ?? -1,
  );
}

async function download(page: Page, click: () => Promise<void>, info: TestInfo): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = info.outputPath(d.suggestedFilename());
  await d.saveAs(path);
  return path;
}

test.describe('saves', () => {
  test('save to a slot, reload the page, load: tick, scenario and seed come back, paused', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await start(page);
    const tick = await saveAt(page, 60);
    expect(tick).toBeGreaterThanOrEqual(60);
    await expect(row(page, 'slot-1')).toContainText('stub:300');
    await page.reload();
    await start(page);
    expect(await workerTick(page)).toBeLessThan(tick); // a fresh run
    await openSaves(page);
    await expect(row(page, 'slot-1')).toHaveAttribute('data-filled', 'true'); // survived the reload
    await row(page, 'slot-1').locator('[data-action="load"]').click();
    await page.waitForURL(/load=slot-1/);
    expect(await loadedTick(page)).toBe(tick);
    // the status message that carries "paused" arrives a moment after `loaded`
    await expect
      .poll(() =>
        page.evaluate(() => {
          const f = (globalThis as unknown as { __formicarium: Fm }).__formicarium;
          const { scenario, seed, paused } = f.store.get();
          return { scenario, seed, paused };
        }),
      )
      .toEqual({ scenario: 'stub:300', seed: 4, paused: true });
    await expect(page.locator('#saves-toast-text')).toContainText('Loaded');
    // paused: the tick does not move
    await page.waitForTimeout(600);
    expect(await workerTick(page)).toBe(tick);
    expect(errors).toEqual([]);
  });

  test('quicksave and quickload keys; F5 does not reload the page', async ({ page }) => {
    await start(page);
    await page.evaluate(() => Object.assign(globalThis, { __marker: 1 }));
    await stepTicks(page, 30);
    const tick = await workerTick(page);
    await page.keyboard.press('F5');
    await expect(page.locator('#saves-toast-text')).toContainText('Quicksave');
    expect(await page.evaluate(() => (globalThis as { __marker?: number }).__marker)).toBe(1);
    await stepTicks(page, 20);
    await page.keyboard.press('F9');
    await page.waitForURL(/load=quick/);
    expect(await loadedTick(page)).toBe(tick);
  });

  test('quickload without a quicksave says so', async ({ page }) => {
    await start(page);
    await page.keyboard.press('F9');
    await expect(page.locator('#saves-toast-text')).toContainText('no quicksave');
  });

  test('rename, overwrite needs a second click, delete needs a second click', async ({ page }) => {
    await start(page);
    await saveAt(page, 10, 'slot-1');
    const r = row(page, 'slot-1');
    await r.locator('[data-action="rename"]').click();
    await page.locator('#saves-name-slot-1').fill('Spring colony');
    await page.keyboard.press('Enter');
    await expect(r.locator('.saves-name')).toHaveText('Spring colony');
    await r.locator('[data-action="save"]').click();
    await expect(r.locator('[data-action="save"]')).toHaveText('Overwrite?');
    await r.locator('[data-action="save"]').click();
    await expect(r.locator('[data-action="save"]')).toHaveText('Save here');
    await expect(r.locator('.saves-name')).toHaveText('Spring colony'); // the name stays
    await r.locator('[data-action="delete"]').click();
    await expect(r).toHaveAttribute('data-filled', 'true');
    await expect(r.locator('[data-action="delete"]')).toHaveText('Delete for good?');
    await r.locator('[data-action="delete"]').click();
    await expect(r).toHaveCount(0); // an empty slot is not listed
    await expect(page.locator('#saves-new-slot')).toHaveAttribute('data-slot', 'slot-1');
  });

  test('typing right after Rename is not reset by the editor opening', async ({ page }) => {
    await start(page);
    await saveAt(page, 10, 'slot-1');
    // click and type in one task: nothing can run in between, as with a fast typist
    await page.evaluate(() => {
      const row = document.querySelector('.saves-row[data-slot="slot-1"]');
      row?.querySelector<HTMLButtonElement>('[data-action="rename"]')?.click();
    });
    await page.keyboard.type('Quick name');
    await expect(page.locator('#saves-name-slot-1')).toBeFocused();
    await page.waitForTimeout(300); // a few frames: the editor must not reset the field later
    await expect(page.locator('#saves-name-slot-1')).toHaveValue('Quick name');
    await page.keyboard.press('Enter');
    await expect(row(page, 'slot-1').locator('.saves-name')).toHaveText('Quick name');
  });

  test('export a save, import the same file, load it now', async ({ page }, info) => {
    const errors = watchErrors(page);
    await start(page);
    const tick = await saveAt(page, 45);
    const path = await download(
      page,
      () => row(page, 'slot-1').locator('[data-action="export"]').click(),
      info,
    );
    expect(path).toMatch(/formicarium-stub-300-seed4-day1\.fmsave$/);
    // a new page, as after a reinstall: import, keep it in slot 5, and load it from there
    await page.goto(URL_STUB + '&x=1');
    await openSaves(page);
    await page.locator('#saves-file').setInputFiles(path);
    await expect(page.locator('#saves-offer')).toContainText('day 1');
    await page.locator('#saves-offer-slot').selectOption('slot-5');
    await page.locator('#saves-offer-store').click();
    await expect(row(page, 'slot-5')).toHaveAttribute('data-filled', 'true');
    // an exported-then-imported file is byte-for-byte the stored one
    const second = await download(
      page,
      () => row(page, 'slot-5').locator('[data-action="export"]').click(),
      info,
    );
    expect(readFileSync(second).equals(readFileSync(path))).toBe(true);
    // load straight from the picker: no slot involved
    await page.locator('#saves-file').setInputFiles(path);
    await page.locator('#saves-offer-load').click();
    await page.waitForURL(/load=pending-load/);
    expect(await loadedTick(page)).toBe(tick);
    await expect(page).not.toHaveURL(/load=/); // the one-shot hand-over leaves the URL clean
    expect(errors).toEqual([]);
  });

  test('refuses a corrupt, truncated and other-version file with the right message', async ({
    page,
  }, info) => {
    await start(page);
    await saveAt(page, 10);
    const path = await download(
      page,
      () => row(page, 'slot-1').locator('[data-action="export"]').click(),
      info,
    );
    const good = readFileSync(path);
    const pick = async (name: string, bytes: Buffer): Promise<void> => {
      await page
        .locator('#saves-file')
        .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: bytes });
    };
    const toast = page.locator('#saves-toast-text');

    await pick('notasave.fmsave', Buffer.from('hello, this is not a save file at all'.repeat(4)));
    await expect(toast).toContainText('not a Formicarium save');
    await expect(page.locator('#saves-offer')).toHaveCount(0);

    await pick('cut.fmsave', good.subarray(0, good.length - 7));
    await expect(toast).toContainText('damaged or incomplete');

    const other = Buffer.from(good);
    other.writeUInt16LE(99, 8); // protocol version of another build
    await pick('other.fmsave', other);
    await expect(toast).toContainText('older version');
    await expect(page.locator('#saves-offer')).toHaveCount(0);

    // header fine, body damaged: the worker refuses it, the page says why and starts a new world
    const damaged = Buffer.from(good);
    const flipAt = damaged.length - Math.max(4, Math.floor((damaged.length - 70) / 2));
    damaged[flipAt] = (damaged[flipAt] as number) ^ 0xff;
    damaged[flipAt - 1] = (damaged[flipAt - 1] as number) ^ 0xff;
    await pick('damaged.fmsave', damaged);
    await page.locator('#saves-offer-load').click();
    await page.waitForURL(/load=pending-load/);
    await expect(page.locator('#saves-toast-text')).toContainText('damaged', { timeout: 15_000 });
    await expect(page.locator('#saves-toast')).toHaveAttribute('data-tone', 'error');
    await expect(page).not.toHaveURL(/load=/);
    await page.waitForFunction(
      () => (globalThis as unknown as { __formicarium?: unknown }).__formicarium !== undefined,
    );
    expect(
      await page.evaluate(
        () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.loaded,
      ),
    ).toBeNull();
  });

  test('autosave fires before a new world replaces the run, without the confirm dialog', async ({
    page,
  }) => {
    await start(page);
    await stepTicks(page, 700); // a run older than a minute normally asks first
    await startWorld(page, { seed: '9' });
    await expect(page.locator('#confirm-new-world')).toBeHidden();
    await page.waitForURL(/seed=9/);
    await start(page, page.url());
    await openSaves(page);
    await expect(row(page, 'auto-1')).toHaveAttribute('data-filled', 'true');
    await expect(row(page, 'auto-1')).toContainText('Day 1');
    await expect(page.locator('#saves-autosave-last')).toContainText('Last autosave');
  });

  test('autosave every N unpaused seconds, and never while paused', async ({ page }) => {
    await start(page, URL_STUB + '&autosaveMs=4000');
    await pauseSim(page);
    await page.waitForTimeout(4500);
    await openSaves(page);
    await expect(row(page, 'auto-1')).toHaveCount(0); // an empty autosave is not listed
    await expect(page.locator('#saves-autosave-last')).toContainText('No autosave yet');
    await page.keyboard.press('Escape');
    await page.evaluate(() =>
      (
        globalThis as unknown as { __formicarium: { client: { setPaused(p: boolean): void } } }
      ).__formicarium.client.setPaused(false),
    );
    await expect(page.locator('#saves-toast-text')).toContainText('Autosaved', { timeout: 12_000 });
    await openSaves(page);
    await expect(row(page, 'auto-1')).toHaveAttribute('data-filled', 'true');
  });

  test('after saving to a new slot focus stays in the dialog and Escape closes it', async ({
    page,
  }) => {
    await start(page);
    await pauseSim(page);
    await openSaves(page);
    await page.locator('#saves-new-slot').click();
    await expect(page.locator('#saves-toast')).toHaveAttribute('data-tone', 'info');
    await expect(page.locator('#saves-dialog :focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#saves-dialog')).toHaveCount(0);
  });

  test('autosave switch is remembered', async ({ page }) => {
    await start(page);
    await openSaves(page);
    await expect(page.locator('#saves-autosave')).toBeChecked();
    await page.locator('#saves-autosave').uncheck();
    await page.reload();
    await start(page);
    await openSaves(page);
    await expect(page.locator('#saves-autosave')).not.toBeChecked();
  });

  test('storage missing (private mode): a clear message, download still works', async ({
    page,
  }, info) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
    });
    await start(page);
    await openSaves(page);
    await expect(page.locator('#saves-unavailable')).toBeVisible();
    await expect(page.locator('#saves-unavailable')).toContainText('Storage is not available');
    const path = await download(page, () => page.locator('#saves-to-file').click(), info);
    expect(readFileSync(path).subarray(0, 4).toString('latin1')).toBe('FSV1');
    await page.keyboard.press('Escape');
    await page.keyboard.press('F5');
    await expect(page.locator('#saves-toast-text')).toContainText('Storage is not available');
    await expect(page.locator('#saves-toast-export')).toBeVisible();
  });

  test('dialog is keyboard operable: focus in, Tab stays inside, Escape returns focus', async ({
    page,
  }) => {
    await start(page);
    await page.locator('#btn-menu').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#menu-saves')).toBeFocused(); // opened by key: focus is inside
    await page.keyboard.press('Enter');
    await expect(page.locator('#app-menu-panel')).toHaveCount(0);
    await expect(page.locator('#saves-dialog')).toBeVisible();
    await expect(page.locator('#saves-title')).toBeFocused();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('#saves-dialog'))).toBe(
        true,
      );
    }
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#saves-dialog'))).toBe(
      true,
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#saves-dialog')).toBeHidden();
    await expect(page.locator('#btn-menu')).toBeFocused();
  });
});

test.describe('saves in Slovak', () => {
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${process.env['E2E_PORT'] ?? 4173}`,
          localStorage: [
            { name: 'formicarium.intro.dismissed.v1', value: '1' },
            { name: LOCALE_KEY, value: 'sk' },
            { name: 'formicarium.view.v1', value: '2d' },
          ],
        },
      ],
    },
  });

  test('panel, toasts and refusals speak Slovak', async ({ page }) => {
    await start(page);
    await openMenu(page);
    await expect(page.locator('#menu-saves')).toHaveText('Uloženia');
    await page.keyboard.press('Escape');
    await stepTicks(page, 20);
    await openSaves(page);
    await expect(page.locator('#saves-title')).toHaveText('Uložené hry');
    await expect(page.locator('#saves-h-auto')).toHaveText('Automatické uloženia');
    await page.locator('#saves-new-slot').click();
    await expect(page.locator('#saves-toast-text')).toHaveText('Uložené do: Pozícia 1.');
    await expect(row(page, 'slot-1')).toContainText('Deň 1');
    await expect(row(page, 'slot-1')).toContainText('300 robotníc');
    await page.locator('#saves-file').setInputFiles({
      name: 'x.fmsave',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(300),
    });
    await expect(page.locator('#saves-toast-text')).toContainText('nie je uložená hra Formicarium');
  });
});

// The real sim saves (lane M2-S): the worker's backend writes and reads the sim's state sections.
test.describe('real scenario with the sim save writer', () => {
  const REAL = '/?scenario=m1-colony&seed=4';

  test('F5 on a fresh world (tick 0) shows an info toast, not an error', async ({ page }) => {
    const errors = watchErrors(page);
    await start(page, REAL);
    // the real worker passes tick 0 within milliseconds: hold the client's status at tick 0
    await page.evaluate(() =>
      Object.defineProperty(
        (globalThis as unknown as { __formicarium: { client: object } }).__formicarium.client,
        'status',
        { get: () => ({ type: 'status', tick: 0 }), configurable: true },
      ),
    );
    await page.keyboard.press('F5');
    await expect(page.locator('#saves-toast')).toHaveAttribute('data-tone', 'info');
    await expect(page.locator('#saves-toast-text')).toContainText('still starting');
    await expect(page.locator('#hud-error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('F5 and the autosave timer save, and the panel offers every slot', async ({ page }) => {
    const errors = watchErrors(page);
    await start(page, `${REAL}&autosaveMs=1500`);
    await stepTicks(page, 20); // a save needs at least one tick
    await page.keyboard.press('F5');
    await expect(page.locator('#saves-toast')).toHaveAttribute('data-tone', 'info');
    await expect(page.locator('#saves-toast-text')).toContainText('Quicksave');
    await page.keyboard.press('Escape');
    // the autosave timer counts unpaused play
    await page.evaluate(() =>
      (
        globalThis as unknown as { __formicarium: { client: { setPaused(p: boolean): void } } }
      ).__formicarium.client.setPaused(false),
    );
    await page.waitForTimeout(3500);
    await openSaves(page);
    await expect(page.locator('#saves-not-yet')).toHaveCount(0);
    await expect(page.locator('#saves-new-slot')).toBeEnabled();
    await expect(row(page, 'quick')).toHaveAttribute('data-filled', 'true');
    await expect(row(page, 'auto-1')).toHaveAttribute('data-filled', 'true');
    await expect(page.locator('#problem')).toHaveCount(0);
    await expect(page.locator('#hud-error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a loaded save continues to the checkpoint hash of the uninterrupted run', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await start(page, REAL);
    // the uninterrupted run: 100 ticks, save, 220 more
    await stepTicks(page, 100);
    const tick = await saveAt(page, 0, 'slot-1');
    await stepTicks(page, 220);
    await expect
      .poll(() => hud(page, 'checkpoint'), { timeout: 10_000 })
      .toMatch(/^299:[0-9a-f]{16}$/);
    const want = await hud(page, 'checkpoint');
    // a fresh page loads the slot and runs the same 220 ticks
    await page.reload();
    await start(page, REAL);
    await openSaves(page);
    await row(page, 'slot-1').locator('[data-action="load"]').click();
    await page.waitForURL(/load=slot-1/);
    expect(await loadedTick(page)).toBe(tick);
    await expect
      .poll(() =>
        page.evaluate(
          () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.store.get().paused,
        ),
      )
      .toBe(true);
    await stepTicks(page, 220);
    await expect.poll(() => hud(page, 'checkpoint'), { timeout: 10_000 }).toBe(want);
    await expect(page.locator('#problem')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
