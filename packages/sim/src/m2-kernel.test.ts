/**
 * M2-K scenario-level tests (ADR-006 section 15): the M2 scenarios load and step on a carved or
 * empty nest, soil grains are conserved, derived nest data equals a rebuild, and the kernel's
 * state sections write and read back.
 */
import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { ArraySource, sectionWords } from './state-io-test-util.ts';
import { NO_ENTRANCE } from './nest.ts';
import { EntranceFlag } from './world.ts';
import { Flag, Kind, NO_NEST } from './store.ts';
import { Material, materialOf, tagOf } from './soil.ts';
import { HashTag } from './sim.ts';

const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};
const load = (scenario: string, seed = 1, antCount?: number): Colony =>
  createScenarioSim({ seed, scenario, ...(antCount === undefined ? {} : { antCount }) });

describe('m2-rain-collapse: a prebuilt section', () => {
  it('generates the section, carves three shafts and chambers, registers the entrances', () => {
    const c = load('m2-rain-collapse');
    c.sim.step();
    const n = c.nests;
    expect([n.count, n.active[0], n.sectionW[0], n.sectionD[0]]).toEqual([2, 1, 128, 64]);
    expect(n.active[1]).toBe(0); // maxNests is 2: a spare row
    expect(n.soil.isFilled(0)).toBe(true);
    expect(n.openEntrances(0)).toBe(3);
    const w = c.tables;
    expect([...w.entranceCellX.subarray(0, 3)]).toEqual([10, 50, 90]);
    expect([...w.entranceNest.subarray(0, 3)]).toEqual([0, 0, 0]);
    expect(w.entranceFlags[0]).toBe(EntranceFlag.OPEN | EntranceFlag.MAIN);
    expect(n.entranceList[0]).toBe(0);
    expect(n.entranceList[3]).toBe(NO_ENTRANCE);
    // surface points follow the axis from the anchor (236, 300 cm): cell x + 0.5 cm east
    expect([w.entranceX[0], w.entranceY[0]]).toEqual([236 * 256 + 10 * 256 + 128, 300 * 256]);
    // chambers: tunnel cells and rooms are air, tagged as carved; the rest is topsoil
    expect(n.zoneIndexOfKind(0, ZoneKind.BROOD)).toBe(0);
    expect(n.zoneIndexOfKind(0, ZoneKind.QUEEN)).toBe(0);
    expect(n.zoneIndexOfKind(0, ZoneKind.STORE)).toBe(0);
    expect(n.tagCells(0, ZoneKind.BROOD)).toBe(12 * 4);
    expect(materialOf(n.soil.getSoil(0, 70, 40))).toBe(Material.TOPSOIL);
    expect(n.airCells(0)).toBe(4 + 4 + 30 + 12 * 4 + 4 * 4 + 8 * 4); // shafts, then the three rooms
  });

  it('puts the founders in the air of the rooms, on layer 2, with the nest column set', () => {
    const c = load('m2-rain-collapse');
    c.sim.step();
    const a = c.sim.world.ants;
    let n = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
      n++;
      expect(a.cols.layer[i]).toBe(2);
      expect(a.cols.nest[i]).toBe(0);
      expect(
        c.nests.zoneAt(0, a.cols.posX[i] as number, a.cols.posY[i] as number),
      ).toBeGreaterThanOrEqual(0);
    }
    expect(n).toBe(21);
  });

  it('steps for a day, deterministically; no ant ever stands in rock', () => {
    const run = (seed: number): string => {
      const c = load('m2-rain-collapse', seed);
      c.sim.run(1500);
      const a = c.sim.world.ants;
      for (let i = 0; i < a.hwm; i++) {
        if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.layer[i] === 0) continue;
        expect(
          c.nests.soil.passable(a.cols.layer[i]! - 2, a.cols.posX[i]! >> 8, a.cols.posY[i]! >> 8),
          `slot ${i}`,
        ).toBe(true);
      }
      return hashOf(c);
    };
    expect(run(4)).toBe(run(4));
    expect(run(4)).not.toBe(run(5));
  });

  it('conserves soil grains while nothing digs (scaffold of the M2-G invariant)', () => {
    const c = load('m2-rain-collapse');
    const before = (c.sim.step(), c.nests.soil.totalGrains(0));
    // 128 x 64 cells of 8 grains minus what the carve removed, headroom empty
    expect(before).toBeGreaterThan(0);
    c.sim.run(600);
    expect(c.nests.soil.totalGrains(0)).toBe(before);
  });

  it('keeps derived tag data equal to a rebuild at random ticks', () => {
    const c = load('m2-rain-collapse', 2);
    for (const stop of [1, 7, 50, 333, 800]) {
      c.sim.run(stop - c.sim.nextTick);
      const live = c.nests.derivedWords(0);
      c.nests.rebuildDerived(0);
      expect(c.nests.derivedWords(0), `tick ${stop}`).toEqual(live);
    }
  });
});

describe('m2-founding and m2-nest: a founding row', () => {
  for (const id of ['m2-founding', 'm2-nest']) {
    it(`${id} loads with an inactive row and a queen on the surface, and steps`, () => {
      const c = load(id);
      const n = c.nests;
      expect(n.count).toBe(2); // the row of the queen and the spare row
      expect([n.active[0], n.state[0], n.entrance[0]]).toEqual([0, 0, NO_ENTRANCE]);
      expect(n.soil.isFilled(0)).toBe(false);
      c.sim.run(120);
      const a = c.sim.world.ants;
      expect(a.liveCount).toBe(1);
      expect(a.cols.kind[0]).toBe(Kind.QUEEN);
      expect(a.cols.layer[0]).toBe(0);
      expect(a.cols.nest[0]).toBe(0);
      expect([a.cols.posX[0], a.cols.posY[0]]).toEqual([128 * 256, 300 * 256]);
      expect(c.tables.entranceCount).toBe(0);
    });
  }

  it('allocates a plane for every row the scenario may use, without filling it', () => {
    const c = load('m2-founding');
    expect(c.nests.soil.rows).toBe(2);
    expect(c.nests.soil.isFilled(1)).toBe(false);
    expect(c.hash.hasLayer(2)).toBe(true);
    expect(c.hash.hasLayer(3)).toBe(true); // the second row has a bucket grid before it exists
  });
});

describe('bench-20k-nest: 20,000 ants in a prebuilt 512 x 200 section', () => {
  it('loads with four entrances and twelve tagged rooms and steps', () => {
    const c = load('bench-20k-nest', 1);
    c.sim.run(3);
    const n = c.nests;
    expect([n.sectionW[0], n.sectionD[0], n.openEntrances(0)]).toEqual([512, 200, 4]);
    expect(n.tagCells(0, ZoneKind.STORE)).toBeGreaterThan(0);
    expect(c.sim.world.ants.liveCount).toBeGreaterThan(20_000);
  });
});

describe('section grids in the spatial hash (ADR-006 section 6.4)', () => {
  it('has one 4 cm bucket grid per allocated nest row over its whole section', () => {
    const c = load('bench-20k-nest', 1, 200);
    expect([c.hash.bucketsX(2), c.hash.bucketsY(2)]).toEqual([128, 50]);
    expect(c.hash.hasLayer(3)).toBe(false); // maxNests is 1
    const m1 = load('m1-colony', 3);
    // the legacy section is 256 wide and chamber + 32 deep: more buckets than the chamber alone
    expect(m1.hash.bucketsX(2)).toBe(64);
    expect(m1.hash.bucketsY(2)).toBeGreaterThanOrEqual(16);
  });
});

describe('legacy scenarios keep working on the carved section', () => {
  it('m1-colony: ants stay in the chamber and the section hash covers the soil', () => {
    const c = load('m1-colony', 3);
    c.sim.run(400);
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++) {
      if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.layer[i] === 0) continue;
      expect(c.nests.soil.passable(0, a.cols.posX[i]! >> 8, a.cols.posY[i]! >> 8)).toBe(true);
    }
    expect(c.sim.stateSections().map((s) => s.tag)).toContain(HashTag.SOIL);
  });
});

describe('state sections write and read back (ADR-007 section 2.1)', () => {
  it('ENTITIES, WORLD, NESTS and SOIL restore into a fresh load', () => {
    const a = load('m1-colony', 3);
    a.sim.run(300);
    const b = load('m1-colony', 3);
    for (const sec of a.sim.stateSections()) {
      if (
        ![HashTag.ENTITIES, HashTag.WORLD, HashTag.NESTS, HashTag.SOIL].includes(sec.tag as never)
      )
        continue;
      const words = sectionWords(sec, a.sim.world);
      expect(words.length, `tag ${sec.tag}`).toBe(sec.wordCount(a.sim.world));
      const dst = b.sim.stateSections().find((s) => s.tag === sec.tag)!;
      const src = new ArraySource(words);
      dst.read(src, b.sim.world);
      expect(src.at, `tag ${sec.tag}`).toBe(words.length);
      expect(sectionWords(dst, b.sim.world), `tag ${sec.tag}`).toEqual(words);
    }
    // the entity store works on after a load: bookkeeping matches the columns
    const sa = a.sim.world.ants;
    const sb = b.sim.world.ants;
    expect([sb.hwm, sb.liveCount]).toEqual([sa.hwm, sa.liveCount]);
    sb.spawn(Kind.WORKER, 0, 0, 0, 0, 0, 0);
    sb.commit(300);
    expect(sb.cols.nest[sb.hwm - 1]).toBe(NO_NEST);
  });

  it('the header restores the tick and refuses a save for another seed', () => {
    const a = load('m1-colony', 3);
    a.sim.run(25);
    const header = a.sim.stateSections().find((s) => s.tag === HashTag.HEADER)!;
    const words = sectionWords(header, a.sim.world);
    const b = load('m1-colony', 3);
    b.sim
      .stateSections()
      .find((s) => s.tag === HashTag.HEADER)!
      .read(new ArraySource(words), b.sim.world);
    expect(b.sim.nextTick).toBe(25);
    const other = load('m1-colony', 4);
    expect(() =>
      other.sim
        .stateSections()
        .find((s) => s.tag === HashTag.HEADER)!
        .read(new ArraySource(words), other.sim.world),
    ).toThrow(/seed/);
  });

  it('SOIL read rebuilds the derived data through restoreDerived', () => {
    const a = load('m2-rain-collapse');
    a.sim.step();
    const soil = a.nests.soil;
    const sec = a.sim.stateSections().find((s) => s.tag === HashTag.SOIL)!;
    const words = sectionWords(sec, a.sim.world);
    const b = load('m2-rain-collapse', 9); // another seed: another soil
    const sb = b.nests.soil;
    b.sim
      .stateSections()
      .find((s) => s.tag === HashTag.SOIL)!
      .read(new ArraySource(words), b.sim.world);
    sb.restoreDerived();
    expect(sb.soil(0)).toEqual(soil.soil(0));
    expect(b.nests.derivedWords(0)).toEqual(a.nests.derivedWords(0));
    expect(tagOf(sb.getMark(0, 12, 5))).toBe(tagOf(soil.getMark(0, 12, 5)));
  });
});
