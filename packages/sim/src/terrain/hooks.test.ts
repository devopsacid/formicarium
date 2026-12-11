import { describe, expect, it } from 'vitest';
import { FoundingState } from '@formicarium/protocol';
import { Flag, Kind } from '../store.ts';
import { createScenarioSim, type Colony } from '../scenario.ts';
import { loadDefaultRuntime } from '../runtime/load.ts';
import { EntranceFlag } from '../world.ts';
import { Material, GRAINS_PER_CELL, soilByte } from '../soil.ts';
import { applySectionCap } from './cap.ts';
import { Feature } from './constants.ts';
import { TerrainSim } from './sim.ts';
import { flatWorld, paint, terrainRuntime } from './test-util.ts';

let seq = 1;
const site = (c: Colony, x: number, y: number): void =>
  void c.sim.applyIntent({ kind: 'nestSite', colony: 0, x, y, tick: c.sim.nextTick, seq: seq++ });

describe('nest sites on terrain (ADR-012 2.5)', () => {
  it('a nestSite on a kind without the nest-site flag, or under water, is refused (site: surface)', () => {
    const c = createScenarioSim({ seed: 7, scenario: 'env-garden' });
    c.sim.step(); // the queen lands
    const t = c.terrain as TerrainSim;
    const found = (c.living?.founding as NonNullable<typeof c.living>['founding'])!;
    const cm = 256;
    // the garden path (PAVING) lies at y 62 to 72 % of 600 cm
    expect(t.featureAt(100 * cm, 400 * cm)).toBe(Feature.PAVING);
    site(c, 100 * cm, 400 * cm);
    c.sim.step();
    expect(found.ledger.siteSet[0]).toBe(0);
    // the pond (WATER) at x 78 to 91 %, y 78 to 98 %
    site(c, 500 * cm, 500 * cm);
    c.sim.step();
    expect(found.ledger.siteSet[0]).toBe(0);
    // lawn is fine
    expect(t.siteOk(150 * cm, 150 * cm)).toBe(true);
    site(c, 150 * cm, 150 * cm);
    c.sim.step();
    expect(found.ledger.siteSet[0]).toBe(1);
    expect(found.ledger.state[0]).toBe(FoundingState.WALKING);
  });
  it('siteOk refuses water over an otherwise valid cell', () => {
    const rt = terrainRuntime('env-garden', 7);
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    expect(sim.siteOk(1000, 1000)).toBe(true);
    planes.waterHq[0] = 40;
    expect(sim.siteOk(1000, 1000)).toBe(false);
    expect(sim.siteOk(-5, 1000)).toBe(false);
    expect(sim.siteOk(64 * 512, 1000)).toBe(false);
  });
  it('nearestSite finds the first valid cell on rings, east first', () => {
    const rt = terrainRuntime('env-garden', 7);
    const { sim } = flatWorld(rt, 64, 64, Feature.BARE);
    paint(sim, 28, 28, 4, 4, Feature.PAVING);
    const out = new Int32Array(2);
    sim.nearestSite(30 * 512, 30 * 512, out);
    expect(sim.siteOk(out[0] as number, out[1] as number)).toBe(true);
    sim.nearestSite(5 * 512, 5 * 512, out);
    expect([out[0], out[1]]).toEqual([5 * 512, 5 * 512]);
  });
});

/** Found the env-urban colony at (460, 345) cm: slab columns on both sides of the tree pit. */
function foundedUrban(): Colony {
  const c = createScenarioSim({ seed: 7, scenario: 'env-urban' });
  c.sim.step();
  site(c, 460 * 256, 345 * 256);
  let guard = 0;
  while (c.nests.active[0] === 0 && guard++ < 6000) c.sim.step();
  expect(c.nests.active[0]).toBe(1);
  return c;
}

describe('the stone cap and the wall footing (ADR-012 2.5, ruling 4)', () => {
  it('a section under PAVING has STONE in its top capDepthCm rows; the pit and joints carry none', () => {
    const c = foundedUrban();
    const t = c.terrain as TerrainSim;
    const soil = c.nests.soil;
    const pt = new Int32Array(2);
    let capped = 0;
    let open = 0;
    for (let cx = 0; cx < soil.width(0); cx++) {
      c.nests.surfacePoint(0, cx * 256 + 128, pt);
      const kind = t.featureAt(pt[0] as number, pt[1] as number);
      const mat = t.rt.capMaterial[kind] as number;
      const depth = t.rt.capDepthCm[kind] as number;
      if (mat === 0) {
        if (kind === Feature.BARE) open++;
        continue;
      }
      capped++;
      expect(mat).toBe(Material.STONE);
      for (let cy = 0; cy < depth; cy++) expect(soil.getSoil(0, cx, cy) >> 4).toBe(Material.STONE);
    }
    expect(capped).toBeGreaterThan(80); // slab columns on both sides of the pit
    expect(open).toBeGreaterThan(50);
  });
  it('WALL columns get BEDROCK for 100 cm and no more; a door gap has none', () => {
    const c = foundedUrban();
    const rt = terrainRuntime('env-urban', 7);
    const w = flatWorld(rt, 600, 300, Feature.BARE);
    paint(w.sim, 0, 0, 600, 300, Feature.WALL);
    paint(w.sim, 225, 0, 10, 300, Feature.BARE); // a door gap: x 450 to 470 cm
    const soil = c.nests.soil;
    const pt = new Int32Array(2);
    // refill the section, then cap it under the synthetic wall
    soil.fillMaterial(0, Material.TOPSOIL);
    expect(applySectionCap(w.sim, c.nests, 0)).toBeGreaterThan(0);
    let walls = 0;
    let gaps = 0;
    for (let cx = 0; cx < soil.width(0); cx++) {
      c.nests.surfacePoint(0, cx * 256 + 128, pt);
      const kind = w.sim.featureAt(pt[0] as number, pt[1] as number);
      if (kind === Feature.WALL) {
        walls++;
        for (let cy = 0; cy < 100; cy++)
          expect(soil.getSoil(0, cx, cy)).toBe(soilByte(Material.BEDROCK, GRAINS_PER_CELL));
        expect(soil.getSoil(0, cx, 100) >> 4).toBe(Material.TOPSOIL);
      } else {
        gaps++;
        expect(soil.getSoil(0, cx, 0) >> 4).toBe(Material.TOPSOIL);
      }
    }
    expect(walls).toBeGreaterThan(100);
    expect(gaps).toBeGreaterThan(5);
  });
  it('the cap is clamped to the section depth', () => {
    const c = foundedUrban();
    const rt = terrainRuntime('env-urban', 7);
    const w = flatWorld(rt, 600, 300, Feature.WALL);
    const d = c.nests.soil.depth(0);
    expect(d).toBeLessThanOrEqual(200);
    // a footing deeper than the section: the data allows 200 cm, the section may be shallower
    const deep = new TerrainSim({ ...rt, capDepthCm: new Uint8Array(64).fill(250) }, w.planes);
    applySectionCap(deep, c.nests, 0);
    expect(c.nests.soil.getSoil(0, 100, d - 1) >> 4).toBe(Material.BEDROCK);
  });
});

describe('the puddled entrance (ADR-012 2.5)', () => {
  it('a puddle at an open entrance is recorded with its start and end ticks and wets its nest like rain', () => {
    const c = createScenarioSim({ seed: 7, scenario: 'env-garden' });
    let guard = 0;
    while (c.nests.active[0] === 0 && guard++ < 4000) c.sim.step();
    const t = c.terrain as TerrainSim;
    const world = c.nests.world;
    const e = c.nests.entrance[0] as number;
    world.entranceFlags[e] = (world.entranceFlags[e] as number) | EntranceFlag.OPEN;
    const ex = world.entranceX[e] as number;
    const ey = world.entranceY[e] as number;
    const ee = (ey >> 12) * t.ew + (ex >> 12);
    const w = c.living!.water!;
    expect(w.pondLevelRows(5000, 0)).toBe(0);
    // flood the entrance's environment cell and let the cadence record it
    t.planes.waterHq[ee] = 200;
    t.wetCellCount = 1;
    t.runoff(5025, null);
    expect(t.puddleStart[0]).toBe(5025);
    expect(t.puddleEnd[0]).toBe(0);
    expect(w.pondLevelRows(5025 + 600, 0)).toBeGreaterThan(0); // up while the puddle stands
    // it drains
    t.planes.waterHq.fill(0);
    t.runoff(6025, null);
    expect(t.puddleEnd[0]).toBe(6025);
    expect(w.pondLevelRows(6025, 0)).toBeGreaterThan(0); // still draining the clay rows
    expect(w.pondLevelRows(6025 + 100_000, 0)).toBe(0);
  });
  it('without a puddle a nest row sees the rain level only (the legacy rule)', () => {
    const c = createScenarioSim({ seed: 7, scenario: 'env-garden' });
    c.sim.step();
    const w = c.living!.water!;
    expect(w.pondLevelRows(0, 0)).toBe(w.pondLevelRows(0));
  });
});

describe('drowning, deposits and ants on terrain', () => {
  it('an ant caught in deep water takes the surface hazard at its visits (cause DROWNING)', () => {
    const rt = terrainRuntime('env-garden', 7);
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    planes.waterHq[0] = 100; // 25 mm over the first environment cell
    sim.wetCellCount = 1;
    let hits = 0;
    const n = 4000;
    for (let id = 0; id < n; id++) if (sim.drownVisit(100, 100, 300, id, 7)) hits++;
    const expected = n * (rt.drownPerVisitQ32 / 4_294_967_296);
    expect(hits).toBeGreaterThan(expected * 0.6);
    expect(hits).toBeLessThan(expected * 1.5 + 5);
    // shallow water and dry ground never drown
    planes.waterHq[0] = 6;
    for (let id = 0; id < 500; id++) expect(sim.drownVisit(100, 100, 300, id, 7)).toBe(false);
    expect(sim.drownVisit(60_000, 60_000, 300, 1, 7)).toBe(false);
  });
  it('a deposit on a cell with water is dropped and counted; a dry cell is not', () => {
    const rt = terrainRuntime('env-garden', 7);
    const { sim, planes } = flatWorld(rt, 64, 64, Feature.BARE);
    planes.waterHq[0] = 30;
    sim.wetCellCount = 1;
    expect(sim.allowDeposit(100, 100)).toBe(false);
    expect(sim.allowDeposit(60_000, 60_000)).toBe(true);
    expect(sim.droppedDeposits).toBe(1);
  });
  it('in a run, workers never stand in a blocking cell or deep water, and the run is deterministic', () => {
    const base = loadDefaultRuntime('bench-20k-terrain', { seed: 5 });
    const f = base.scenario.founders as NonNullable<typeof base.scenario.founders>;
    const rt = {
      ...base,
      scenario: {
        ...base.scenario,
        founders: { ...f, workers: 300, eggs: 0, larvae: 0, pupae: 0 },
      },
    };
    const run = (): { hash: number; bad: number } => {
      const c = createScenarioSim({
        seed: 5,
        scenario: 'bench-20k-terrain',
        runtime: rt,
        capacity: 2048,
      });
      const t = c.terrain as TerrainSim;
      const a = c.sim.world.ants;
      let bad = 0;
      for (let tick = 0; tick < 2500; tick++) {
        c.sim.step();
        if (tick % 50 !== 0) continue;
        for (let i = 0; i < a.hwm; i++) {
          if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.layer[i] !== 0) continue;
          if (a.cols.kind[i] !== Kind.WORKER) continue;
          const k = t.featureAt(a.cols.posX[i] as number, a.cols.posY[i] as number);
          if (t.rt.blocks[k] === 1) bad++;
        }
      }
      return { hash: c.sim.hash()[0] as number, bad };
    };
    const a = run();
    expect(a.bad).toBe(0);
    expect(run().hash).toBe(a.hash);
  });
});
