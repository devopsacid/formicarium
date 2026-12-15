import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { openSaves, pauseSim, SHOT, watchErrors } from './helpers.ts';

// ADR-012 section 8 "Visual" and section 10 (E-ENV): each of the four environments at a fixed
// seed and a paused tick, in both themes, in 2D and 3D, then the same worlds in the heavy storm of
// their biome with the colony's workers, loaded from a save the tools write.
//
// The shots are not pixel baselines (software GL differs from host to host and from CI): they are
// attached to the report and, with FM_SHOT_DIR set, written there. What is gated, in Chromium only,
// is measured from the pixels: the view is not blank, the four environments differ in colour, and
// the light theme is brighter than the dark one. WebKit and Firefox run the same steps and report
// the numbers as annotations (software GL in WebKit, no WebGL in Firefox).

const repoRoot = new URL('..', import.meta.url).pathname;
const tsx = join(repoRoot, 'node_modules/.bin/tsx');
const cli = join(repoRoot, 'packages/tools/src/cli.ts');
const shotDir = process.env['FM_SHOT_DIR'];

const WORLDS = [
  { scenario: 'env-garden', biome: 'garden', index: 0, colonyAtStorm: true },
  // the forest-floor founding starved out before the day-13 storm until its near-nest piles
  // (docs/design/environments.md section 12); seed 3 now has 43 workers at the storm
  { scenario: 'env-forest', biome: 'forest_floor', index: 1, colonyAtStorm: true },
  { scenario: 'env-steppe', biome: 'steppe', index: 2, colonyAtStorm: true },
  { scenario: 'env-urban', biome: 'urban', index: 3, colonyAtStorm: true },
] as const;
const SEED = 3;
const TICKS_PER_DAY = 7200;

interface Host {
  mode: '2d' | '3d';
  info: { terrain: { tw: number; biomeIndex: number; wetCells: number } | null };
}
const host = <T>(page: Page, f: (h: Host) => T): Promise<T | undefined> =>
  page
    .evaluate(`(${f.toString()})(globalThis.__formicarium.view)`)
    .catch(() => undefined) as Promise<T | undefined>;

async function save(
  testInfo: TestInfo,
  name: string,
  img: Buffer,
  note: Record<string, unknown>,
): Promise<void> {
  await testInfo.attach(name, { body: img, contentType: 'image/png' });
  if (shotDir !== undefined) {
    mkdirSync(shotDir, { recursive: true });
    writeFileSync(join(shotDir, `${testInfo.project.name}-${name}.png`), img);
  }
  testInfo.annotations.push({ type: 'env-shot', description: `${name} ${JSON.stringify(note)}` });
  console.log(`env-shot ${testInfo.project.name} ${name} ${JSON.stringify(note)}`);
}

type Pixels = {
  r: number;
  g: number;
  b: number;
  luma: number;
  spread: number;
};
/** Mean colour, mean luma and the luma standard deviation of a PNG, decoded in the page. */
async function pixels(page: Page, png: Buffer): Promise<Pixels> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let y = 0;
    let yy = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i] ?? 0;
      const G = d[i + 1] ?? 0;
      const B = d[i + 2] ?? 0;
      const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      r += R;
      g += G;
      b += B;
      y += l;
      yy += l * l;
    }
    const m = y / n;
    return {
      r: r / n,
      g: g / n,
      b: b / n,
      luma: m,
      spread: Math.sqrt(Math.max(0, yy / n - m * m)),
    };
  }, png.toString('base64'));
}

const dist = (a: Pixels, b: Pixels): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

/** The part of the view that no panel covers. */
async function viewShot(page: Page): Promise<Buffer> {
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  return page.screenshot({
    ...SHOT,
    clip: { x: 300, y: 70, width: vp.width - 600, height: vp.height - 240 },
  });
}

async function frames(page: Page, n = 3): Promise<void> {
  await page.evaluate(
    (k) =>
      new Promise<void>((done) => {
        let left = k;
        const tick = (): void => (--left <= 0 ? done() : void requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
}

/** Switch to 3D; false when the browser has no WebGL2 (the page then stays in 2D with a toast). */
async function to3d(page: Page): Promise<boolean> {
  const gl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  if (!gl) return false;
  await page.locator('#btn-view-3d').click();
  await expect.poll(() => host(page, (h) => h.mode), { timeout: 90_000 }).toBe('3d');
  // this test compares the biomes' mean colour, so it looks straight down as before the tilted
  // start view (2026-12-15): a tilt adds horizon and sky to every shot and dilutes the gap
  await page.evaluate(() => {
    const v = (
      globalThis as unknown as {
        __formicarium: {
          view: {
            renderer2d: { camera: unknown };
            renderer3d: { adoptCamera(cam: unknown, yaw: number, pitch: number): void };
          };
        };
      }
    ).__formicarium.view;
    v.renderer3d.adoptCamera(v.renderer2d.camera, 0, (89 * Math.PI) / 180);
  });
  await frames(page, 6);
  return true;
}

/** The whole 600 cm world in the view (px per cm), so the ponds, puddles and the colony are in the shot. */
async function frameWorld(page: Page): Promise<void> {
  await page.evaluate(() => {
    const v = (
      globalThis as unknown as {
        __formicarium: { view: { lookAt(x: number, y: number): void; setZoom(z: number): void } };
      }
    ).__formicarium.view;
    v.lookAt(300, 300);
    v.setZoom(0.75);
  });
  await frames(page, 3);
}

async function openWorld(page: Page, scenario: string): Promise<void> {
  // 3D is the default view and the choice is remembered over a reload: pin 2D so every world
  // starts flat and the toolbar button is what switches to 3D (removing the key would start in 3D
  // and the click would toggle back to 2D)
  await page.addInitScript(() => {
    localStorage.setItem('formicarium.view.v1', '2d');
    localStorage.removeItem('formicarium.view.fallback.v1');
  });
  await page.goto(`/?scenario=${scenario}&seed=${SEED}`);
  await expect(page.locator('#btn-view-3d')).toBeVisible();
  await expect
    .poll(() => host(page, (h) => h.info.terrain?.tw), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await pauseSim(page);
  await frameWorld(page);
}

for (const scheme of ['dark', 'light'] as const) {
  test.describe(`four environments, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    test.setTimeout(240_000);

    for (const view of ['2d', '3d'] as const) {
      test(`each looks like its biome in ${view.toUpperCase()}`, async ({
        page,
        browserName,
      }, testInfo) => {
        const errors = watchErrors(page);
        const measured: Pixels[] = [];
        for (const w of WORLDS) {
          await openWorld(page, w.scenario);
          expect(await host(page, (h) => h.info.terrain?.biomeIndex)).toBe(w.index);
          if (view === '3d' && !(await to3d(page))) {
            testInfo.annotations.push({
              type: 'no-webgl',
              description: `${browserName}: the 3D toggle refused, 2D only`,
            });
            test.skip(true, 'no WebGL2 in this browser');
          }
          const img = await viewShot(page);
          const px = await pixels(page, img);
          measured.push(px);
          await save(testInfo, `${w.biome}-${scheme}-${view}`, img, px);
          if (browserName === 'chromium') {
            expect(px.spread, `${w.biome} ${view} is not a flat fill`).toBeGreaterThan(3);
            expect(px.luma, `${w.biome} ${view} is drawn`).toBeGreaterThan(5);
          }
        }
        // the four biomes read differently: every pair differs in mean colour
        const gaps: string[] = [];
        for (let i = 0; i < measured.length; i++)
          for (let j = i + 1; j < measured.length; j++) {
            const d = dist(measured[i] as Pixels, measured[j] as Pixels);
            gaps.push(`${WORLDS[i]?.biome}/${WORLDS[j]?.biome} ${d.toFixed(1)}`);
            if (browserName === 'chromium')
              expect.soft(d, `${WORLDS[i]?.biome} against ${WORLDS[j]?.biome}`).toBeGreaterThan(6);
          }
        const gapLine = `${browserName} ${view} ${scheme}: ${gaps.join(', ')}`;
        testInfo.annotations.push({ type: 'biome-colour-gaps', description: gapLine });
        console.log(`biome-colour-gaps ${gapLine}`);
        const mean = measured.reduce((a, p) => a + p.luma, 0) / measured.length;
        testInfo.annotations.push({
          type: 'mean-luma',
          description: `${browserName} ${view} ${scheme}: ${mean.toFixed(1)}`,
        });
        if (browserName === 'chromium') {
          // dark theme under 110, light theme over 110 on the mean of the four
          if (scheme === 'dark') expect(mean).toBeLessThan(110);
          else expect(mean).toBeGreaterThan(110);
        }
        expect(errors).toEqual([]);
      });
    }
  });
}

// Heavy storm of each biome (its largest rain event), a save written by the tools in the middle of
// it with the colony's first workers out of the nest, loaded in the browser.
test.describe('rain: puddles and the colony, from a save', () => {
  test.setTimeout(300_000);
  let dir = '';
  const files = new Map<string, { file: string; tick: number }>();
  // the storm of each biome, plus the forest floor's workers before its colony dies out
  const CASES = [
    ...WORLDS.map((w) => ({ w, tag: 'rain' as const })),
    { w: WORLDS[1], tag: 'workers' as const },
  ];

  test.beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'fm-env-visual-'));
    for (const { w, tag } of CASES) {
      const biome = JSON.parse(
        readFileSync(join(repoRoot, `packages/data/src/biomes/${w.biome}.json`), 'utf8'),
      ) as {
        rain: {
          defaultEvents: {
            atGameDays: number;
            durationGameDays: number;
            intensityFraction: number;
          }[];
        };
      };
      const heavy = biome.rain.defaultEvents.reduce((a, b) =>
        b.intensityFraction * b.durationGameDays > a.intensityFraction * a.durationGameDays ? b : a,
      );
      const tick =
        tag === 'workers'
          ? 20_000
          : Math.round((heavy.atGameDays + heavy.durationGameDays * 0.6) * TICKS_PER_DAY);
      const file = join(dir, `${w.biome}-${tag}.fmsave`);
      const r = spawnSync(
        tsx,
        [
          cli,
          'save',
          '--scenario',
          w.scenario,
          '--seed',
          String(SEED),
          '--ticks',
          String(tick),
          '--out',
          file,
        ],
        { cwd: repoRoot, encoding: 'utf8' },
      );
      expect(r.status, r.stderr).toBe(0);
      files.set(`${w.scenario}:${tag}`, { file, tick });
    }
  });
  test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

  for (const scheme of ['dark', 'light'] as const) {
    test.describe(`${scheme} theme`, () => {
      test.use({ colorScheme: scheme });
      for (const { w, tag } of CASES) {
        test(`${w.biome} ${tag}: puddles stand, workers are out, in 2D and 3D`, async ({
          page,
          browserName,
        }, testInfo) => {
          const errors = watchErrors(page);
          // the dry count at tick 0, for comparison
          await openWorld(page, w.scenario);
          const dry = (await host(page, (h) => h.info.terrain?.wetCells)) ?? 0;
          const saved = files.get(`${w.scenario}:${tag}`) as { file: string; tick: number };
          await page.goto('/');
          await openSaves(page);
          await page.locator('#saves-file').setInputFiles(saved.file);
          await expect(page.locator('#saves-offer')).toBeVisible();
          await page.locator('#saves-offer-load').click();
          await page.waitForURL(/load=pending-load/);
          await expect
            .poll(() => host(page, (h) => h.info.terrain?.biomeIndex), { timeout: 60_000 })
            .toBe(w.index);
          await pauseSim(page);
          if (tag === 'rain')
            await expect
              .poll(() => host(page, (h) => h.info.terrain?.wetCells), { timeout: 30_000 })
              .toBeGreaterThan(dry);
          const wet = (await host(page, (h) => h.info.terrain?.wetCells)) ?? 0;
          const antsNow = async (): Promise<number> =>
            Number(await page.locator('#hud-entities').getAttribute('data-value'));
          // the HUD reads the worker's status a few times a second: wait for the colony to show
          if (tag === 'workers' || w.colonyAtStorm)
            await expect.poll(antsNow, { timeout: 20_000 }).toBeGreaterThan(3);
          else await frames(page, 6);
          const ants = await antsNow();
          const rainLine = `${browserName} ${w.biome} ${tag} ${scheme}: wet cells ${dry} at tick 0, ${wet} at tick ${saved.tick}; ${ants} ants`;
          testInfo.annotations.push({ type: 'rain-state', description: rainLine });
          console.log(`rain-state ${rainLine}`);
          // puddles stand and the colony is out: gated everywhere (it is the worker's state)
          if (tag === 'rain') expect(wet).toBeGreaterThan(dry * 2);
          // a colony that has died out opens its end-of-colony dialog over the view: shoot it, then close it
          if ((await page.locator('.modal-backdrop').count()) > 0) {
            await save(
              testInfo,
              `${w.biome}-${scheme}-${tag}-dialog`,
              await page.screenshot({ ...SHOT }),
              {
                ants,
              },
            );
            await page.keyboard.press('Escape');
            await expect(page.locator('.modal-backdrop')).toHaveCount(0);
          }
          await frameWorld(page);
          const flat = await viewShot(page);
          await save(testInfo, `${w.biome}-${scheme}-${tag}-2d`, flat, { wet, ants });
          if (await to3d(page)) {
            const solid = await viewShot(page);
            await save(testInfo, `${w.biome}-${scheme}-${tag}-3d`, solid, { wet, ants });
            if (browserName === 'chromium') {
              const a = await pixels(page, flat);
              const b = await pixels(page, solid);
              expect(a.spread).toBeGreaterThan(3);
              expect(b.spread).toBeGreaterThan(3);
            }
          }
          expect(errors).toEqual([]);
        });
      }
    });
  }
});

// Phone and tablet emulation (the exit gate asks for both themes at each size): the garden in 2D
// and 3D with the storm save, full viewport, so the panels and the view bar are in the shot.
const DEVICES = [
  { name: 'phone', w: 390, h: 844 },
  { name: 'tablet', w: 820, h: 1180 },
] as const;

test.describe('phone and tablet emulation', () => {
  test.setTimeout(240_000);
  for (const d of DEVICES)
    for (const scheme of ['dark', 'light'] as const)
      test(`${d.name}, ${scheme}: the garden in 2D and 3D`, async ({
        browser,
        browserName,
      }, testInfo) => {
        const ctx = await browser.newContext({
          viewport: { width: d.w, height: d.h },
          hasTouch: browserName !== 'firefox',
          isMobile: browserName !== 'firefox',
          deviceScaleFactor: 1,
          colorScheme: scheme,
        });
        await ctx.addInitScript(() => {
          localStorage.setItem('formicarium.intro.dismissed.v1', '1');
          localStorage.setItem('formicarium.hints.v1', JSON.stringify({ enabled: false }));
          localStorage.setItem('formicarium.view.v1', '2d');
          if (localStorage.getItem('formicarium.quality.v1') === null)
            localStorage.setItem('formicarium.quality.v1', 'low');
        });
        const page = await ctx.newPage();
        const errors = watchErrors(page);
        await openWorld(page, 'env-garden');
        const flat = await page.screenshot({ ...SHOT });
        await save(testInfo, `device-${d.name}-${scheme}-2d`, flat, {});
        const px = await pixels(page, flat);
        if (browserName === 'chromium') expect(px.spread).toBeGreaterThan(3);
        if (await to3d(page)) {
          const solid = await page.screenshot({ ...SHOT });
          await save(testInfo, `device-${d.name}-${scheme}-3d`, solid, {});
          if (browserName === 'chromium')
            expect((await pixels(page, solid)).spread).toBeGreaterThan(3);
          // the canvas fills the viewport width on the phone and the tablet
          const w = await page.evaluate(
            () =>
              document.querySelector('canvas[data-renderer="3d"]')?.getBoundingClientRect().width,
          );
          expect(w).toBeGreaterThan(d.w * 0.9);
        }
        expect(errors).toEqual([]);
        await ctx.close();
      });
});
