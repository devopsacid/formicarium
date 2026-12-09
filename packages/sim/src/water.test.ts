/** Groundwater, perched water and drowning (ADR-006 section 9.2, M2-G). */
import { describe, expect, it } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Mark } from './soil.ts';
import { Flag, Kind } from './store.ts';

const BASE = loadDefaultRuntime('m2-rain-collapse');

interface Mods {
  groundwaterDepth?: number;
  clay?: boolean;
  drownQ32?: number;
  broodDrownQ32?: number;
  rain?: boolean;
}

function variant(m: Mods): Runtime {
  const n = BASE.scenario.nestM2!;
  const soil = {
    ...n.soil,
    groundwaterDepth: m.groundwaterDepth ?? n.soil.groundwaterDepth,
    bands: m.clay
      ? n.soil.bands.map((b) => ({ ...b, cumQ16: [0, 65_536, 65_536, 65_536] as [number, number, number, number] }))
      : n.soil.bands,
  };
  const water = {
    ...BASE.tuning.nest.water,
    drownPerVisitQ32: m.drownQ32 ?? BASE.tuning.nest.water.drownPerVisitQ32,
    broodDrownPerVisitQ32: m.broodDrownQ32 ?? BASE.tuning.nest.water.broodDrownPerVisitQ32,
  };
  return {
    ...BASE,
    tuning: { ...BASE.tuning, nest: { ...BASE.tuning.nest, water } },
    scenario: {
      ...BASE.scenario,
      nestM2: { ...n, soil },
      events: m.rain === false ? [] : BASE.scenario.events,
    },
  };
}

const colony = (m: Mods): Colony =>
  createScenarioSim({ seed: 4, scenario: 'm2-rain-collapse', runtime: variant(m) });

function put(c: Colony, kind: number, cx: number, cy: number): number {
  const a = c.sim.world.ants;
  for (let i = 0; i < a.hwm; i++) {
    if (a.cols.kind[i] !== kind || ((a.cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
    if (a.cols.layer[i] !== 0 && a.cols.posY[i]! > 0 && a.cols.posX[i] === -1) continue;
    a.cols.layer[i] = c.nests.layer[0] as number;
    a.cols.posX[i] = cx * 256 + 128;
    a.cols.posY[i] = cy * 256 + 128;
    a.cols.speed[i] = 0;
    return i;
  }
  throw new Error('no entity of that kind');
}

describe('groundwater', () => {
  it('rises toward base minus the rain rise while it rains and falls back after', () => {
    const c = colony({ groundwaterDepth: 60 });
    const base = 60 * 256;
    expect(c.nests.groundwaterY[0]).toBe(base);
    const target = base - 40 * 256; // 40 cm at intensity 1
    let min = base;
    for (let t = 0; t < 1500; t++) {
      c.sim.step();
      min = Math.min(min, c.nests.groundwaterY[0] as number);
    }
    expect(min).toBeLessThan(base - 256);
    expect(min).toBeGreaterThanOrEqual(target);
    for (let t = 0; t < 40_000 && c.nests.groundwaterY[0]! < base; t++) c.sim.step();
    expect(c.nests.groundwaterY[0]).toBe(base); // back at the base, never above it
  });

  it('stays at the base without rain', () => {
    const c = colony({ groundwaterDepth: 60, rain: false });
    for (let t = 0; t < 600; t++) c.sim.step();
    expect(c.nests.groundwaterY[0]).toBe(60 * 256);
  });
});

describe('perched water on a clay floor', () => {
  it('fills the lowest rows of a clay-floored room the entrance reaches, per game hour', () => {
    const c = colony({ clay: true });
    const g = c.nests.soil;
    const wet = (cy: number): boolean => (g.getMark(0, 93, cy) & Mark.WET) !== 0;
    while (c.sim.nextTick < 99) c.sim.step();
    expect(wet(33)).toBe(false);
    while (c.sim.nextTick < 100 + 700) c.sim.step(); // 2 rows at 1 row per 300 ticks of rain
    expect(wet(33)).toBe(true);
    expect(wet(32)).toBe(true);
    expect(wet(31)).toBe(false);
    expect(wet(30)).toBe(false);
    expect(c.living?.water?.pondLevelRows(c.sim.nextTick)).toBe(2);
  });

  it('is not formed on a topsoil floor', () => {
    const c = colony({});
    while (c.sim.nextTick < 1000) c.sim.step();
    for (let cy = 30; cy < 34; cy++) expect(c.nests.soil.getMark(0, 93, cy) & Mark.WET).toBe(0);
  });

  it('the pond level is a pure function of the rain state: up while it rains, down after', () => {
    const c = colony({ clay: true });
    const w = c.living?.water;
    const rain = c.living?.rain;
    if (w === null || w === undefined || rain === null || rain === undefined) throw new Error('no water');
    rain.active = 1;
    rain.startTick = 1000;
    rain.endTick = 2440;
    expect(w.pondLevelRows(1000)).toBe(0);
    expect(w.pondLevelRows(1300)).toBe(1);
    expect(w.pondLevelRows(2000)).toBe(3);
    rain.active = 0;
    expect(w.pondLevelRows(2440)).toBe(4);
    expect(w.pondLevelRows(2440 + 1700)).toBe(4); // clay drains 4 cm per game day: 1 row in 1,800 ticks
    expect(w.pondLevelRows(2440 + 1900)).toBe(3);
    expect(w.pondLevelRows(2440 + 40_000)).toBe(0);
  });
});

describe('drowning', () => {
  it('an adult below the groundwater level drowns (cause DROWNING)', () => {
    const c = colony({ groundwaterDepth: 25, drownQ32: 4_294_967_295, rain: false });
    c.sim.step();
    const dry = put(c, Kind.WORKER, 15, 6); // chamber A, above 25 cm
    const wet = put(c, Kind.WORKER, 92, 31); // store room C, below 25 cm
    for (let t = 0; t < 30; t++) c.sim.step();
    expect(c.sim.world.ants.cols.deathCause[wet]).toBe(DeathCause.DROWNING);
    expect((c.sim.world.ants.cols.flags[wet] as number) & Flag.ALIVE).toBe(0);
    void dry;
  });

  it('brood drowns at its own hazard, in a WET cell as well', () => {
    const c = colony({ broodDrownQ32: 4_294_967_295, rain: false });
    c.sim.step();
    const a = c.sim.world.ants;
    c.nests.soil.setMark(0, 15, 6, c.nests.soil.getMark(0, 15, 6) | Mark.WET);
    let b = -1;
    for (let i = 0; i < a.hwm && b < 0; i++) if (a.cols.kind[i] === Kind.BROOD) b = i;
    if (b < 0) {
      // the scenario has no brood: spawn one in the wet cell
      a.spawn(Kind.BROOD, 15 * 256 + 128, 6 * 256 + 128, c.nests.layer[0] as number, 0, 0, 0);
      a.commit(c.sim.nextTick);
      b = a.hwm - 1;
    } else {
      a.cols.layer[b] = c.nests.layer[0] as number;
      a.cols.posX[b] = 15 * 256 + 128;
      a.cols.posY[b] = 6 * 256 + 128;
    }
    for (let t = 0; t < 30; t++) c.sim.step();
    expect((a.cols.flags[b] as number) & Flag.ALIVE).toBe(0);
  });

  it('nobody drowns in dry soil', () => {
    const c = colony({ drownQ32: 4_294_967_295, rain: false });
    for (let t = 0; t < 100; t++) c.sim.step();
    expect(c.death?.counters.adultCum[DeathCause.DROWNING]).toBe(0);
  });
});
