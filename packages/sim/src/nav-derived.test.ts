/**
 * Derived navigation data equals a rebuild from the planes (ADR-006 section 12, risk 4): rooms,
 * fields and climate of a running scenario, after plane edits at random ticks, match a fresh
 * navigation system committed over the same planes.
 */
import { describe, expect, it } from 'vitest';
import { loadDefaultRuntime } from './runtime/index.ts';
import { createScenarioSim } from './scenario.ts';
import { NestNavigation, FIELD_COUNT } from './flowfield.ts';
import { Mark, markByte, soilByte, Material } from './soil.ts';
import { stream } from './nav-test-util.ts';
import { RoomFlag } from './climate.ts';

function expectEqualToRebuild(c: ReturnType<typeof createScenarioSim>, label: string): void {
  const nav = c.nav as NestNavigation;
  const fresh = new NestNavigation(c.nests, loadDefaultRuntime('m2-rain-collapse').tuning.nest, {
    surfaceTempCQ8: 25 * 256,
  });
  for (let row = 0; row < c.nests.soil.rows; row++) {
    fresh.commit(row);
    expect([...nav.rooms.ids(row)], `${label}: rooms of row ${row}`).toEqual([
      ...fresh.rooms.ids(row),
    ]);
    for (let f = 0; f < FIELD_COUNT; f++)
      expect([...nav.fields.data(row, f)], `${label}: field ${f} of row ${row}`).toEqual([
        ...fresh.fields.data(row, f),
      ]);
    for (let r = 1; r <= nav.rooms.count(row); r++) {
      expect(nav.climate.temperatureCQ8(row, r)).toBe(fresh.climate.temperatureCQ8(row, r));
      expect(nav.climate.humidityQ8(row, r)).toBe(fresh.climate.humidityQ8(row, r));
      expect(nav.climate.co2Q8(row, r)).toBe(fresh.climate.co2Q8(row, r));
      expect(nav.climate.roomFlags(row, r) & ~RoomFlag.UNSTABLE).toBe(
        fresh.climate.roomFlags(row, r) & ~RoomFlag.UNSTABLE,
      );
    }
  }
}

describe('derived navigation data equals a rebuild', () => {
  it('on m2-rain-collapse, after plane edits at random ticks', () => {
    const c = createScenarioSim({ seed: 5, scenario: 'm2-rain-collapse' });
    const next = stream(2024);
    const g = c.nests.soil;
    c.sim.step();
    expectEqualToRebuild(c, 'start');
    for (let round = 0; round < 8; round++) {
      for (let t = 0, n = 1 + (next() % 15); t < n; t++) c.sim.step();
      for (let k = 0; k < 6; k++) {
        const cx = next() % 128;
        const cy = next() % 64;
        const r = next() % 4;
        if (r === 0) g.setSoil(0, cx, cy, 0);
        else if (r === 1) g.setSoil(0, cx, cy, soilByte(Material.LOOSE, 8));
        else if (r === 2) g.setMark(0, cx, cy, markByte(next() % 12, g.getMark(0, cx, cy) & 15));
        else g.setMark(0, cx, cy, g.getMark(0, cx, cy) ^ Mark.DIG);
      }
      c.sim.step(); // the phase commits run inside the tick
      expectEqualToRebuild(c, `round ${round}`);
    }
  });

  it('and the second nest row of m2-rain-collapse stays empty', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'm2-rain-collapse' });
    c.sim.step();
    const nav = c.nav as NestNavigation;
    expect(nav.rooms.count(1)).toBe(0);
    expect(nav.fields.data(1, 0).every((v) => v === 65_535)).toBe(true);
  });
});

describe('the topology commit allocates no buffers', () => {
  it('100 commits with relaxations and recomputes leave the buffer and heap totals alone', () => {
    const c = createScenarioSim({ seed: 2, scenario: 'bench-20k-nest', antCount: 100 });
    c.sim.step();
    const g = c.nests.soil;
    const next = stream(7);
    // warm up: the first commits compile the code
    for (let k = 0; k < 20; k++) {
      g.setSoil(0, 4, 100 + (k % 3), k % 2 === 0 ? soilByte(Material.LOOSE, 8) : 0);
      g.commitTopology();
    }
    const before = process.memoryUsage();
    for (let k = 0; k < 100; k++) {
      const cx = 4 + 96 * (next() % 4);
      g.setSoil(0, cx, 100, k % 2 === 0 ? soilByte(Material.LOOSE, 8) : 0); // close, open, ...
      g.commitTopology();
    }
    const after = process.memoryUsage();
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(1024);
    expect(after.heapUsed - before.heapUsed).toBeLessThan(2_000_000);
  });
});
