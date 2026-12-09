/** Digging (ADR-006 sections 7.1 to 7.5): blueprint, the DIG task, the mound, fills and seals. */
import { describe, expect, it } from 'vitest';
import { BlueprintOp, ZoneKind } from '@formicarium/protocol';
import { Lane } from './allocation.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { DigState } from './dig.ts';
import { Mark, SOIL_HEADROOM, grainsOf } from './soil.ts';
import { Flag, Kind } from './store.ts';
import { topUp } from './colony-test-util.ts';
import { EntranceFlag } from './world.ts';

const BASE = loadDefaultRuntime('m2-rain-collapse');
const SOIL = 6;

/** m2-rain-collapse with its rain taken out (scenario events are data). */
function dry(): Runtime {
  return { ...BASE, scenario: { ...BASE.scenario, events: [] } };
}

function colony(seed = 7, rt: Runtime = dry()): Colony {
  const c = createScenarioSim({ seed, scenario: 'm2-rain-collapse', runtime: rt });
  topUp(c, true, true); // the nest has food: nobody starves during a long dig
  return c;
}

let seq = 1;
function blueprint(
  c: Colony,
  op: number,
  tag: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  nest = 0,
): void {
  c.sim.applyIntent({
    kind: 'blueprint',
    nest,
    op: op as 0,
    tag,
    x0,
    y0,
    x1,
    y1,
    tick: c.sim.nextTick,
    seq: seq++,
  });
}

/** Grains in the planes + carried + the entrances' accumulators of nest row 0. */
function grains(c: Colony): number {
  const a = c.sim.world.ants;
  let n = c.nests.soil.totalGrains(0);
  for (let i = 0; i < a.hwm; i++)
    if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.carriedType[i] === SOIL) n++;
  for (let e = 0; e < c.nests.world.entranceCount; e++)
    n += c.nests.world.entranceMound[e] as number;
  return n;
}

/** Put every worker in the 4 x 4 chamber B (x 50..53, y 4..7): the dig face is in its part of the nest. */
function gatherInB(c: Colony): void {
  const a = c.sim.world.ants;
  let k = 0;
  for (let i = 0; i < a.hwm; i++) {
    if (a.cols.kind[i] !== Kind.WORKER || ((a.cols.flags[i] as number) & Flag.ALIVE) === 0)
      continue;
    a.cols.layer[i] = c.nests.layer[0] as number;
    a.cols.posX[i] = (50 + (k % 4)) * 256 + 128;
    a.cols.posY[i] = (4 + ((k >> 2) % 4)) * 256 + 128;
    k++;
  }
}

const air = (c: Colony, x0: number, y0: number, x1: number, y1: number): number => {
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) if (c.nests.soil.getSoil(0, x, y) === 0) n++;
  return n;
};

const moundGrains = (c: Colony): number => {
  let n = 0;
  const g = c.nests.soil;
  for (let y = -SOIL_HEADROOM; y < 0; y++)
    for (let x = 0; x < g.width(0); x++) n += grainsOf(g.getSoil(0, x, y));
  return n;
};

describe('the blueprint intent', () => {
  it('MARK_DIG marks the diggable cells with the tag; UNMARK clears them; TAG paints air', () => {
    const c = colony();
    c.sim.step();
    const g = c.nests.soil;
    blueprint(c, BlueprintOp.MARK_DIG, ZoneKind.BROOD, 54, 4, 62, 8);
    c.sim.step();
    for (let y = 4; y < 8; y++)
      for (let x = 54; x < 62; x++) {
        expect(g.getMark(0, x, y) & Mark.DIG).toBe(Mark.DIG);
        expect(g.getMark(0, x, y) >> 4).toBe(ZoneKind.BROOD);
      }
    expect(g.getMark(0, 62, 4) & Mark.DIG).toBe(0);
    expect(c.living?.dig?.markedFaceCells(0)).toBe(4); // the column next to the queen chamber
    blueprint(c, BlueprintOp.UNMARK, 0, 54, 4, 62, 8);
    c.sim.step();
    expect(g.getMark(0, 55, 5)).toBe(0);
    expect(c.living?.dig?.markedFaceCells(0)).toBe(0);
    blueprint(c, BlueprintOp.TAG, ZoneKind.STORE, 50, 4, 54, 8);
    c.sim.step();
    expect(g.getMark(0, 51, 5) >> 4).toBe(ZoneKind.STORE);
    expect(g.getMark(0, 49, 5)).toBe(0); // rock is not tagged
  });

  it('TAG_ROOM paints the whole room of the cell, a tunnel cell only itself', () => {
    const c = colony();
    c.sim.step();
    const g = c.nests.soil;
    blueprint(c, BlueprintOp.TAG_ROOM, ZoneKind.GRANARY, 12, 5, 13, 6); // the 12 x 4 chamber
    blueprint(c, BlueprintOp.TAG_ROOM, ZoneKind.GRANARY, 10, 1, 11, 2); // a shaft cell
    c.sim.step();
    expect(g.getMark(0, 20, 7) >> 4).toBe(ZoneKind.GRANARY);
    expect(g.getMark(0, 10, 4) >> 4).toBe(ZoneKind.GRANARY); // the shaft joins the chamber's room? no: tag of the cell
    expect(g.getMark(0, 10, 1) >> 4).toBe(ZoneKind.GRANARY);
    expect(g.getMark(0, 10, 2) >> 4).toBe(0);
  });

  it('SEAL marks an entrance cell and the cell below for filling; elsewhere it does nothing', () => {
    const c = colony();
    c.sim.step();
    const g = c.nests.soil;
    blueprint(c, BlueprintOp.SEAL, 0, 10, 0, 11, 1);
    blueprint(c, BlueprintOp.SEAL, 0, 11, 0, 12, 1); // not an entrance
    c.sim.step();
    expect(g.getMark(0, 10, 0) & Mark.FILL).toBe(Mark.FILL);
    expect(g.getMark(0, 10, 1) & Mark.FILL).toBe(Mark.FILL);
    expect(g.getMark(0, 11, 0) & Mark.FILL).toBe(0);
  });

  it('is ignored for an inactive nest row, outside the section or for another colony', () => {
    const c = colony();
    c.sim.step();
    const g = c.nests.soil;
    blueprint(c, BlueprintOp.MARK_DIG, 1, 30, 10, 36, 14, 1); // row 1 is inactive
    blueprint(c, BlueprintOp.MARK_DIG, 1, 120, 10, 130, 14); // past the 128 wide section
    c.nests.colony[0] = 3;
    blueprint(c, BlueprintOp.MARK_DIG, 1, 30, 10, 36, 14);
    c.sim.step();
    expect(g.getMark(0, 31, 11)).toBe(0);
    expect(g.getMark(0, 124, 11)).toBe(0);
  });
});

describe('digging a marked chamber', () => {
  it('opens every marked cell, tags them, and the grains form a mound; grains are conserved', () => {
    const c = colony();
    c.sim.step();
    gatherInB(c);
    const before = grains(c);
    blueprint(c, BlueprintOp.MARK_DIG, ZoneKind.BROOD, 54, 4, 62, 8);
    let t = 0;
    for (; t < 40_000 && air(c, 54, 4, 62, 8) < 32; t++) {
      c.sim.step();
      if (t % 250 === 0) expect(grains(c)).toBe(before);
    }
    expect(air(c, 54, 4, 62, 8)).toBe(32);
    for (let y = 4; y < 8; y++)
      for (let x = 54; x < 62; x++) expect(c.nests.soil.getMark(0, x, y)).toBe(ZoneKind.BROOD << 4);
    // let the carriers finish their trips
    for (let k = 0; k < 3000; k++) c.sim.step();
    expect(grains(c)).toBe(before);
    expect(c.nests.cellsDug[0]).toBe(32);
    // 32 cells = 256 grains: the mound holds them in cells of 8 and the entrances' accumulators
    const world = c.nests.world;
    let acc = 0;
    for (let e = 0; e < world.entranceCount; e++) acc += world.entranceMound[e] as number;
    let carried = 0;
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++) if (a.cols.carriedType[i] === SOIL) carried++;
    expect(moundGrains(c) + acc + carried).toBe(256);
    expect(c.nests.grainsToMound[0]).toBeLessThanOrEqual(moundGrains(c) + acc); // released grains are not dumps
    expect(c.nests.grainsToMound[0]).toBeGreaterThan(240);
    expect(moundGrains(c)).toBeGreaterThan(200); // most of it is cells already
    // the mound is a pile beside the entrance, the crater (entrance column and neighbours) stays open
    const near = (x: number): number => {
      for (let y = -SOIL_HEADROOM; y < 0; y++) if (c.nests.soil.getSoil(0, x, y) !== 0) return 1;
      return 0;
    };
    const cell = (world.entranceCellX[1] as number) | 0;
    expect([near(cell - 1), near(cell), near(cell + 1)]).toEqual([0, 0, 0]);
  }, 60_000);

  it('the DIG stimulus follows the marked faces, per ADR-006 section 7.1', () => {
    const c = colony();
    c.sim.step();
    const alloc = c.allocation!;
    for (let k = 0; k < 40; k++) c.sim.step();
    expect(alloc.stimulus(0, Lane.DIG)).toBe(0);
    blueprint(c, BlueprintOp.MARK_DIG, ZoneKind.BROOD, 54, 4, 62, 8);
    c.sim.step();
    // four faces, nobody engaged yet: 255 * min(1, 4 / ((0 + 1) * 2))
    while ((c.sim.nextTick - 1) % 10 !== 9) c.sim.step();
    c.sim.step();
    expect(alloc.stimulus(0, Lane.DIG)).toBeGreaterThan(0);
    let diggers = 0;
    for (let k = 0; k < 600; k++) c.sim.step();
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++) if (a.cols.task[i] === 5) diggers++;
    expect(diggers).toBeGreaterThan(0);
    blueprint(c, BlueprintOp.UNMARK, 0, 54, 4, 62, 8);
    for (let k = 0; k < 60; k++) c.sim.step();
    expect(alloc.stimulus(0, Lane.DIG)).toBe(0);
  });

  it('diggers go back to rest when nothing is marked', () => {
    const c = colony();
    c.sim.step();
    blueprint(c, BlueprintOp.MARK_DIG, ZoneKind.BROOD, 54, 4, 62, 8);
    for (let k = 0; k < 1500; k++) c.sim.step();
    blueprint(c, BlueprintOp.UNMARK, 0, 54, 4, 62, 8);
    for (let k = 0; k < 3000; k++) c.sim.step();
    const a = c.sim.world.ants;
    let digging = 0;
    for (let i = 0; i < a.hwm; i++)
      if (
        a.cols.kind[i] === Kind.WORKER &&
        a.cols.task[i] === 5 &&
        a.cols.taskState[i] === DigState.TO_FACE
      )
        digging++;
    expect(digging).toBe(0);
  }, 30_000);
});

describe('sealing and reopening an entrance', () => {
  it('filling the entrance cell and the cell below seals it; digging the cell out opens it again', () => {
    const c = colony();
    c.sim.step();
    const world = c.nests.world;
    const g = c.nests.soil;
    // give the entrance at column 10 enough grains: the seal fills two cells
    const e = c.nests.entranceList[0] as number;
    expect(world.entranceCellX[e]).toBe(10);
    world.entranceMound[e] = 40;
    const before = grains(c);
    blueprint(c, BlueprintOp.SEAL, 0, 10, 0, 11, 1);
    let t = 0;
    for (; t < 20_000 && (g.getSoil(0, 10, 0) === 0 || g.getSoil(0, 10, 1) === 0); t++)
      c.sim.step();
    expect(g.getSoil(0, 10, 0)).not.toBe(0);
    expect(g.getSoil(0, 10, 1)).not.toBe(0);
    expect(grains(c)).toBe(before);
    expect((world.entranceFlags[e] as number) & EntranceFlag.SEALED).toBe(EntranceFlag.SEALED);
    expect((world.entranceFlags[e] as number) & EntranceFlag.OPEN).toBe(0);
    expect(g.getMark(0, 10, 0) & Mark.FILL).toBe(0);
    expect(c.nests.openEntrances(0)).toBe(2);
    // open it again: mark the two cells for digging
    blueprint(c, BlueprintOp.MARK_DIG, 0, 10, 0, 11, 2);
    for (t = 0; t < 30_000 && g.getSoil(0, 10, 0) !== 0; t++) c.sim.step();
    expect(g.getSoil(0, 10, 0)).toBe(0);
    expect((world.entranceFlags[e] as number) & EntranceFlag.OPEN).toBe(EntranceFlag.OPEN);
    expect(c.nests.openEntrances(0)).toBe(3);
  }, 120_000);
});
