import { expect, test } from '@playwright/test';
import {
  FIXTURE_TICK_A,
  fixtureColonyPanel,
  fixtureInspectLarva,
} from '../packages/protocol/src/index.ts';
import {
  STUB_V2_MODES,
  centerShot,
  centreClip,
  countColors,
  frame,
  info,
  pauseSim,
  pixelsAt,
  setViewLayer,
  tickOf,
  watchErrors,
} from './helpers.ts';

// Client against protocol v3 (ADR-008 section i) on the v2 stub: visual codes, nutrient piles,
// nests and the colony panel data, with no living sim behind it.

const WORKER_HALO = 0xfff0c0;
const EGG = 0xf5f5ee;
const LARVA = 0xf2d27a;
const PUPA = 0xc89a5a;
const CORPSE = 0xa8a8a8;
const QUEEN_BODY = 0x6b2d8c;
const SUGAR = 0x56b4e9;
const PREY = 0xd55e00;

/** Two 0xRRGGBB colours within `tol` per channel (the overlay and the stock shading tint a pile a little). */
const near = (a: number, b: number, tol = 40): boolean =>
  [16, 8, 0].every((sh) => Math.abs(((a >> sh) & 255) - ((b >> sh) & 255)) <= tol);

interface Fm {
  client: {
    colonyPanel: { living: boolean; piles: { nutrient: number }[]; nests: unknown[] } | null;
    inspect(id: number): Promise<{ alive: boolean; info: Record<string, number> }>;
  };
}

for (const { mode, url } of STUB_V2_MODES) {
  test.describe(`protocol v3 on the v2 stub: ${mode}`, () => {
    test.beforeEach(async ({ page }) => {
      // WebKit sometimes never reaches `load` here (CI run 48476532728 waited out the 90 s test
      // timeout in goto): the test needs the app's state, not the load event, so wait for that.
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => tickOf(page), { timeout: 30_000 }).toBeGreaterThan(FIXTURE_TICK_A);
      await expect.poll(async () => (await info(page)).piles).toBe(2);
    });

    test('colony panel data arrives typed, with the fixture numbers', async ({ page }) => {
      const errors = watchErrors(page);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.colonyPanel !==
              null,
          ),
        )
        .toBe(true);
      const data = await page.evaluate(
        () => (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.colonyPanel,
      );
      const f = fixtureColonyPanel();
      const d = data as unknown as {
        living: boolean;
        panel: Record<string, unknown> & { queen: Record<string, number> };
        piles: { nutrient: number; stockUg: number; capUg: number }[];
        nests: unknown[];
      };
      expect(d.living).toBe(true);
      expect(d.panel['workers']).toBe(f.workers);
      expect(d.panel['brood']).toBe(f.brood);
      expect(d.panel['storeSugarUg']).toBe(f.storeSugarUg);
      expect(d.panel['storePreyUg']).toBe(f.storePreyUg);
      expect(d.panel['targetSugarUg']).toBe(f.targetSugarUg);
      expect(d.panel['taskCount']).toEqual(f.taskCount);
      expect(d.panel['policyTarget']).toEqual(f.policyTarget);
      expect(d.panel.queen['layRatePerGameDay']).toBe(f.queen?.layRatePerGameDay);
      expect(d.piles.map((p) => [p.nutrient, p.stockUg, p.capUg])).toEqual([
        [0, 5200, 8000],
        [1, 3000, 3000],
      ]);
      expect(d.nests).toHaveLength(1);
      expect(errors).toEqual([]);
    });

    test('inspect answers with the entity vector, and not alive for a stale id', async ({
      page,
    }) => {
      const larva = fixtureInspectLarva();
      const r = await page.evaluate(
        async () =>
          (await (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.inspect(
            2 ** 18,
          )) as unknown,
      );
      // row 0 is the queen: the stub answers with the store Kind of her (2)
      expect(r).toMatchObject({ alive: true, info: { kind: 2, crop: 30_000 } });
      const b = await page.evaluate(
        async () =>
          (await (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.inspect(
            2 ** 18 + 5,
          )) as unknown,
      );
      expect(b).toMatchObject({ alive: true, info: { broodStage: larva.broodStage } });
      const stale = await page.evaluate(
        async () =>
          (await (globalThis as unknown as { __formicarium: Fm }).__formicarium.client.inspect(
            2 * 2 ** 18,
          )) as unknown,
      );
      expect(stale).toMatchObject({ alive: false });
    });

    test('draws only the viewed layer: the surface by default, the nest on request', async ({
      page,
    }) => {
      await pauseSim(page);
      expect((await info(page)).viewLayer).toBe(0);
      // worker, queen, egg, larva, pupa, corpse
      await expect.poll(async () => (await info(page)).drawnByClass).toEqual([8, 0, 0, 0, 0, 1]);
      await setViewLayer(page, 2);
      await expect.poll(async () => (await info(page)).drawnByClass).toEqual([9, 1, 4, 3, 2, 1]);
      await setViewLayer(page, 0);
      await expect.poll(async () => (await info(page)).drawnByClass).toEqual([8, 0, 0, 0, 0, 1]);
    });

    test('close zoom draws crumbs by nutrient and rings for starving and hungry', async ({
      page,
    }) => {
      await pauseSim(page);
      await page.setViewportSize({ width: 1600, height: 900 });
      await frame(page, 135, 98, 12);
      await expect.poll(async () => (await info(page)).lod).toBe('close');
      await expect.poll(async () => (await info(page)).drawnCrumbs).toEqual([2, 1]); // sugar, prey
      await expect.poll(async () => (await info(page)).drawnMarkers).toEqual([1, 0, 0]);
      await setViewLayer(page, 2);
      await frame(page, 35, 25, 12);
      // two hungry larvae, one of them stalled; nobody starves in the nest
      await expect.poll(async () => (await info(page)).drawnMarkers).toEqual([0, 1, 1]);
      expect((await info(page)).drawnByClass).toEqual([9, 1, 4, 3, 2, 1]);
    });

    test('larva, egg, pupa, corpse, queen and worker differ by sampled colour', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name === 'firefox', 'software GL has no WebGL in firefox here');
      await pauseSim(page);
      await setViewLayer(page, 2);
      const palette = [WORKER_HALO, EGG, LARVA, PUPA, CORPSE, QUEEN_BODY];
      // fixture nest positions in cm (packages/protocol/src/snapshot-v2-fixture.ts)
      const spots: { name: string; x: number; y: number; own: number }[] = [
        { name: 'egg', x: 20, y: 30, own: 1 },
        { name: 'larva', x: 20, y: 36, own: 2 },
        { name: 'pupa', x: 20, y: 42, own: 3 },
        { name: 'corpse', x: 50, y: 44, own: 4 },
        { name: 'queen', x: 40, y: 20, own: 5 },
        { name: 'worker', x: 30, y: 10, own: 0 },
      ];
      for (const s of spots) {
        await frame(page, s.x, s.y, 40);
        await expect.poll(async () => (await info(page)).zoom).toBeCloseTo(40, 0);
        const counts = await countColors(page, await centerShot(page, 24), palette, 24);
        const own = counts[s.own] as number;
        expect(own, `${s.name} shows its own colour`).toBeGreaterThanOrEqual(6);
        counts.forEach((n, k) => {
          if (k !== s.own)
            expect(n, `${s.name}: colour ${k} stays below its own`).toBeLessThan(own);
        });
      }
    });

    test('sugar and prey piles differ by colour and shape, and stock sits inside capacity', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name === 'firefox', 'software GL has no WebGL in firefox here');
      await pauseSim(page);
      const i = await info(page);
      expect(i.pileNutrients).toEqual([0, 1]);
      expect(i.pileFill[0]).toBeCloseTo(5200 / 8000, 2);
      expect(i.pileFill[1]).toBe(1);
      // sugar pile (200, 60) r 12 cm: stock disc r = 12 * sqrt(0.65); prey (220, 150) r 8 cm
      await frame(page, 200, 60, 8);
      const sugar = await countColors(page, await centerShot(page, 60), [SUGAR, PREY], 24);
      expect(sugar[0]).toBeGreaterThan(200);
      expect(sugar[1]).toBe(0);
      await frame(page, 220, 150, 8);
      const prey = await countColors(page, await centerShot(page, 60), [SUGAR, PREY], 24);
      expect(prey[1]).toBeGreaterThan(200);
      expect(prey[0]).toBe(0);
      // shape: a point at 0.65 r diagonally is inside a disc but outside a diamond
      const shot = await page.screenshot({
        animations: 'allow',
        caret: 'initial',
        clip: await centreClip(page, 100),
      });
      const off = 0.65 * 8 * 8; // 0.65 of the prey radius (8 cm) in px at zoom 8
      const [diag, centre] = await pixelsAt(
        page,
        shot,
        [
          { x: 100 + off, y: 100 + off },
          { x: 100, y: 100 },
        ],
        200,
      );
      // (the stub streams terrain, which the 2D view now draws under the piles: the ground is no
      // longer one flat colour, so the piles are told from it by their own colours)
      expect(near(centre ?? 0, PREY)).toBe(true);
      expect(near(diag ?? 0, PREY)).toBe(false); // outside the diamond, inside where a disc would be
      await frame(page, 200, 60, 8);
      const shot2 = await page.screenshot({
        animations: 'allow',
        caret: 'initial',
        clip: await centreClip(page, 100),
      });
      const offS = 0.65 * 12 * Math.sqrt(0.65) * 8;
      const [diagS] = await pixelsAt(page, shot2, [{ x: 100 + offS, y: 100 + offS }], 200);
      expect(near(diagS ?? 0, SUGAR)).toBe(true); // inside the sugar disc
    });
  });
}
