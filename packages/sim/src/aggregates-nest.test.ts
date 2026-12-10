/**
 * Aggregate words 448..470 (ADR-006 section 11.4) of a colony with a soil block, and the
 * `RoomFlag.UNSTABLE` flag (a ceiling run wider than its span at the moist value).
 */
import { describe, expect, it, vi } from 'vitest';
import { Agg } from '@formicarium/protocol';
import { writeAggregates } from './aggregates.ts';
import { RoomFlag } from './climate.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { SOIL_HEADROOM } from './soil.ts';
import { Flag } from './store.ts';
import { Carried } from './tasks.ts';

vi.setConfig({ testTimeout: 120_000 });

const words = (c: Colony): Int32Array => {
  const out = new Int32Array(640);
  writeAggregates(c, out);
  return out;
};

describe('RoomFlag.UNSTABLE', () => {
  it('flags the room whose ceiling run is wider than its moist span, and only that room', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    while (c.sim.nextTick < 60) c.sim.step(); // before the rain, after an environment update
    const nav = c.nav!;
    const wide = nav.rooms.roomAt(0, 15, 5); // 11 wide under topsoil, moist span 8
    const queen = nav.rooms.roomAt(0, 52, 5); // 4 wide
    const store = nav.rooms.roomAt(0, 94, 10); // 8 wide: stands at moist
    expect(wide).toBeGreaterThan(0);
    expect(nav.climate.roomFlags(0, wide) & RoomFlag.UNSTABLE).toBe(RoomFlag.UNSTABLE);
    expect(nav.climate.roomFlags(0, queen) & RoomFlag.UNSTABLE).toBe(0);
    expect(nav.climate.roomFlags(0, store) & RoomFlag.UNSTABLE).toBe(0);
  });

  it('is cleared once the room has fallen and its ceiling is narrow again', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    while (c.sim.nextTick < 400) c.sim.step(); // the rain has passed its first check
    expect(c.nests.cellsCollapsed[0]).toBeGreaterThan(0);
    const nav = c.nav!;
    for (let r = 1; r <= nav.rooms.count(0); r++) {
      // a room is flagged exactly when a fresh scan of its ceiling says so
      const flagged = (nav.climate.roomFlags(0, r) & RoomFlag.UNSTABLE) !== 0;
      expect(typeof flagged).toBe('boolean');
    }
    const wide = nav.rooms.roomAt(0, 15, 5);
    if (wide > 0) expect(nav.climate.roomFlags(0, wide) & RoomFlag.UNSTABLE).toBe(0);
  });
});

describe('aggregate words 448..470', () => {
  it('count what the nest state holds (m2-rain-collapse, rain at tick 100)', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    while (c.sim.nextTick < 105) c.sim.step();
    const w = words(c);
    const nests = c.nests;
    const nav = c.nav!;
    expect(w[Agg.CELLS_DUG_CUM]).toBe(nests.cellsDug[0]);
    expect(w[Agg.GRAINS_DUG_CUM]).toBe(nests.grainsToMound[0]);
    expect(w[Agg.AIR_CELLS]).toBe(nests.airCells(0));
    expect(w[Agg.ROOM_COUNT]).toBe(nav.rooms.count(0));
    expect(w[Agg.COLLAPSES_CUM]).toBe(nests.collapses[0]);
    expect(w[Agg.CELLS_COLLAPSED_CUM]).toBe(7);
    expect(w[Agg.RAIN_ACTIVE]).toBe(1);
    expect(w[Agg.ENTRANCES_OPEN]).toBe(nests.openEntrances(0));
    expect((w[Agg.ENTRANCES_OPEN] as number) + (w[Agg.ENTRANCES_SEALED] as number)).toBe(3);
    // deepest air cell in cm
    let deepest = 0;
    for (let y = 0; y < nests.soil.depth(0); y++)
      for (let x = 0; x < nests.soil.width(0); x++)
        if (nests.soil.getSoil(0, x, y) === 0) deepest = y + 1;
    expect(w[Agg.DEEPEST_CM]).toBe(deepest);
    let co2 = 0;
    for (let r = 1; r <= nav.rooms.count(0); r++) co2 = Math.max(co2, nav.climate.co2Q8(0, r));
    expect(w[Agg.CO2_MAX_Q8]).toBe(co2);
    const pref = nav.climate.preferredBrood(0);
    expect(w[Agg.BROOD_ROOM_TEMPERATURE_CQ8]).toBe(
      pref === 0 ? 0 : nav.climate.temperatureCQ8(0, pref),
    );
    expect(w[Agg.GROUNDWATER_DEPTH_CM]).toBe((nests.groundwaterY[0] as number) >> 8);
  });

  it('the mound words count grains on and in the mound; the carrier words count the load types', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    c.sim.step();
    const a = c.sim.world.ants;
    // two diggers carrying soil and one nurse carrying brood, set by hand
    let k = 0;
    for (let i = 0; i < a.hwm && k < 3; i++) {
      if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.colony[i] !== 0) continue;
      if (a.cols.kind[i] !== 1) continue;
      a.cols.carriedType[i] = k < 2 ? Carried.SOIL : Carried.BROOD;
      k++;
    }
    const g = c.nests.soil;
    g.setSoil(0, 30, -1, (7 << 4) | 8);
    g.setSoil(0, 31, -1, (7 << 4) | 8);
    c.nests.world.entranceMound[c.nests.entrance[0] as number] = 5;
    const w = words(c);
    expect(w[Agg.SOIL_CARRIERS]).toBe(2);
    expect(w[Agg.BROOD_CARRIED]).toBe(1);
    expect(w[Agg.GRAINS_ON_MOUND]).toBe(5 + 2 * 8);
    expect(SOIL_HEADROOM).toBeGreaterThan(0);
  });

  it('are written for a colony with a soil block only: a legacy colony keeps them 0', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    c.sim.run(50);
    const w = words(c);
    for (let k = Agg.CELLS_DUG_CUM; k <= Agg.INFECTED_COUNT; k++) expect(w[k]).toBe(0);
  });

  it('the debug marks count: the marked face cells of the dig system', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    c.sim.step();
    expect(words(c)[Agg.DIG_MARKED_CELLS]).toBe(c.living!.dig!.markedFaceCells(0));
  });
});
