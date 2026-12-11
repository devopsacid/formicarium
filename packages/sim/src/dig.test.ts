/** Digging (ADR-006 sections 7.1 to 7.5): blueprint, the DIG task, the mound, fills and seals. */
import { describe, expect, it } from 'vitest';
import { BlueprintOp, ZoneKind } from '@formicarium/protocol';
import { Lane } from './allocation.ts';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { DigState } from './dig.ts';
import { Mark, Material, SOIL_HEADROOM, grainsOf } from './soil.ts';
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

/** The colony's own digging (ADR-006 section 7.3). */
function crowded(carveFilter?: (tag: number) => boolean): Runtime {
  const n = BASE.scenario.nestM2!;
  const dig = { ...BASE.tuning.nest.dig, expandAboveQ16: 1 };
  return {
    ...dry(),
    tuning: { ...BASE.tuning, nest: { ...BASE.tuning.nest, dig } },
    scenario: {
      ...dry().scenario,
      nestM2: {
        ...n,
        carve: carveFilter === undefined ? n.carve : n.carve.filter((r) => carveFilter(r.tag)),
      },
    },
  };
}

describe('the colony marks cells by rule when crowded', () => {
  it('marks the boundary of its most crowded tagged room, with that room tag, at most four a window', () => {
    const c = colony(11, crowded());
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    const marked = (): number[] => {
      const out: number[] = [];
      for (let y = 1; y < 64; y++)
        for (let x = 0; x < 128; x++)
          if (g.getSoil(0, x, y) !== 0 && (g.getMark(0, x, y) & Mark.DIG) !== 0)
            out.push(y * 128 + x);
      return out;
    };
    for (let k = 0; k < 9; k++) c.sim.step(); // up to the first window close
    c.sim.step();
    const first = marked();
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(4);
    for (const at of first) {
      const x = at % 128;
      const y = (at - x) / 128;
      expect(g.getMark(0, x, y) & 8).toBe(8); // the colony's own mark
      expect(g.getMark(0, x, y) >> 4).toBe(ZoneKind.QUEEN); // chamber B is the crowded one
      expect(x >= 49 && x <= 54 && y >= 3 && y <= 8).toBe(true);
    }
    expect(first.some((at) => ((at / 128) | 0) >= 8)).toBe(true); // deeper first
  });

  it('digs them: the room grows, grains are conserved, nobody is buried by it', () => {
    const c = colony(11, crowded());
    c.sim.step();
    gatherInB(c);
    const before = grains(c);
    const open0 = c.nests.airCells(0);
    for (let k = 0; k < 20_000; k++) c.sim.step();
    expect(c.nests.airCells(0)).toBeGreaterThan(open0 + 8);
    expect(grains(c)).toBe(before);
    expect(c.nests.cellsDug[0]).toBeGreaterThan(8);
    // the colony kept every ceiling inside the moist span: a collapse check finds only the 12 wide
    // chamber A that the scenario was built with (3 cells)
    const fallen = c.living?.collapse?.trigger(0, c.sim.nextTick);
    expect(fallen).toBe(3);
    expect(c.death?.counters.adultCum[13]).toBe(0);
  }, 60_000);

  it('adds no marks while the player has marks, or when the nest is not crowded', () => {
    const c = colony(11, crowded());
    c.sim.step();
    blueprint(c, BlueprintOp.MARK_DIG, ZoneKind.STORE, 70, 20, 74, 24); // far from any air: a player mark
    for (let k = 0; k < 400; k++) c.sim.step();
    const g = c.nests.soil;
    let auto = 0;
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 128; x++) if ((g.getMark(0, x, y) & 8) !== 0) auto++;
    expect(auto).toBe(0);
    const calm = colony(11); // shipped ratio 0.1: 21 entities over 96 tagged cells
    for (let k = 0; k < 400; k++) calm.sim.step();
    expect(calm.nests.cellsDug[0]).toBe(0);
  });

  it('creates a missing BROOD and STORE room as a block below the queen room', () => {
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE),
    );
    c.sim.step();
    gatherInB(c);
    expect(c.nests.tagCells(0, ZoneKind.BROOD)).toBe(0);
    // loaded diggers now pay the walk (numbers file 16.1) and this colony has no foragers: without a
    // top-up the diggers starve and the block stops at 10 of 16 cells; the reserves are refilled every 500 ticks
    const cap = c.runtime?.species[0]?.worker.reserveCapNg as number;
    for (let k = 0; k < 60_000 && c.nests.tagCells(0, ZoneKind.STORE) < 16; k++) {
      if (k % 500 === 0) {
        const a = c.sim.world.ants;
        for (let i = 0; i < a.hwm; i++)
          if (a.cols.kind[i] === Kind.WORKER && ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0)
            a.cols.reserve[i] = cap;
      }
      c.sim.step();
    }
    // a 6 x 4 block, or 4 x 4 where its ceiling would be rain-wet (numbers file 14.1)
    expect(c.nests.tagCells(0, ZoneKind.BROOD)).toBeGreaterThanOrEqual(14);
    // loaded diggers pay the walk (numbers file 16.1), so the count is a band, not a pinned 16
    expect(c.nests.tagCells(0, ZoneKind.STORE)).toBeGreaterThanOrEqual(14);
  }, 120_000);
});

describe('the colony marks another room when the most crowded one is boxed in (S8)', () => {
  it('a crowded room whose every boundary cell is refused falls through to a room under the cap', () => {
    const c = colony(11, crowded());
    c.sim.step();
    const g = c.nests.soil;
    // a deep room D, far below the others, then a water table above it: every boundary cell of D is refused
    g.carve(0, 90, 30, 6, 6, ZoneKind.BROOD);
    g.commitTopology();
    c.nests.groundwaterY[0] = 28 * 256;
    const a = c.sim.world.ants;
    let k = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (a.cols.kind[i] !== Kind.WORKER || ((a.cols.flags[i] as number) & Flag.ALIVE) === 0)
        continue;
      a.cols.layer[i] = c.nests.layer[0] as number;
      a.cols.posX[i] = (91 + (k % 4)) * 256 + 128;
      a.cols.posY[i] = (31 + ((k >> 2) % 4)) * 256 + 128;
      k++;
    }
    for (let t = 0; t < 12; t++) c.sim.step();
    let marksD = 0;
    let marksOther = 0;
    for (let y = 1; y < 64; y++)
      for (let x = 0; x < 128; x++)
        if (g.getSoil(0, x, y) !== 0 && (g.getMark(0, x, y) & Mark.DIG) !== 0) {
          if (y >= 28) marksD++;
          else marksOther++;
        }
    expect(marksD).toBe(0);
    expect(marksOther).toBeGreaterThan(0);
  });
});

describe('a widening face does not hold the colony back (S9b)', () => {
  it('a capped crowded room, a boxed-in room and a third room with one widening face: the third gets marks', () => {
    const rt0 = crowded();
    const dig = { ...rt0.tuning.nest.dig, autoRoomMaxCells: 60 };
    const rt = { ...rt0, tuning: { ...rt0.tuning, nest: { ...rt0.tuning.nest, dig } } };
    const c = colony(11, rt);
    c.sim.step();
    const g = c.nests.soil;
    g.carve(0, 90, 30, 8, 8, ZoneKind.BROOD); // D: at the cap, the most crowded, deep
    g.carve(0, 30, 34, 4, 4, ZoneKind.STORE); // X: under the cap, deep: boxed in by the water table
    g.commitTopology();
    c.nests.groundwaterY[0] = 28 * 256;
    const a = c.sim.world.ants;
    let k = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (a.cols.kind[i] !== Kind.WORKER || ((a.cols.flags[i] as number) & Flag.ALIVE) === 0)
        continue;
      a.cols.layer[i] = c.nests.layer[0] as number;
      const inD = k % 3 !== 0;
      a.cols.posX[i] = ((inD ? 91 : 31) + (k % 3)) * 256 + 128;
      a.cols.posY[i] = ((inD ? 31 : 35) + ((k >> 2) % 3)) * 256 + 128;
      k++;
    }
    // one widening face on chamber B (the third room): a mark next to its air
    let wx = 52;
    while (g.getSoil(0, wx, 5) === 0) wx++;
    g.setMark(0, wx, 5, (ZoneKind.QUEEN << 4) | Mark.DIG | 8);
    g.commitTopology();
    const d = c.living!.dig!;
    expect(d.markedFaceCells(0)).toBe(1);
    expect(d.pendingBlockCells(0)).toBe(0);
    for (let t = 0; t < 12; t++) c.sim.step();
    let shallow = 0;
    for (let y = 1; y < 28; y++)
      for (let x = 0; x < 128; x++)
        if (g.getSoil(0, x, y) !== 0 && (g.getMark(0, x, y) & Mark.DIG) !== 0) shallow++;
    expect(shallow).toBeGreaterThan(1);
  });
});

describe('the pending-block count (S9a)', () => {
  it('counts auto-marked solid cells with no air neighbour; widening marks add nothing', () => {
    const c = colony(11, crowded());
    c.sim.step();
    const g = c.nests.soil;
    const auto = (x: number, y: number): void =>
      g.setMark(0, x, y, (ZoneKind.QUEEN << 4) | Mark.DIG | 8);
    const dig = c.living!.dig!;
    const base = dig.pendingBlockCells(0);
    const faces0 = dig.markedFaceCells(0);
    // a tunnel of three cells down from chamber B and a 2 x 2 block far from any air
    let y0 = 4;
    while (g.getSoil(0, 52, y0) === 0) y0++;
    for (let k = 0; k < 3; k++) auto(52, y0 + k);
    for (const [x, y] of [
      [20, 40],
      [21, 40],
      [20, 41],
      [21, 41],
    ] as const)
      auto(x, y);
    g.commitTopology();
    expect(dig.pendingBlockCells(0)).toBe(base + 2 + 4);
    expect(dig.markedFaceCells(0)).toBe(faces0 + 1);
    // the first tunnel cell is dug: the next one becomes the face
    g.carve(0, 52, y0, 1, 1, ZoneKind.QUEEN);
    g.commitTopology();
    expect(dig.pendingBlockCells(0)).toBe(base + 1 + 4);
    // a widening mark beside the air adds a face, no pending cell
    let wx = 52;
    while (g.getSoil(0, wx, 5) === 0) wx++;
    auto(wx, 5);
    g.commitTopology();
    expect(dig.pendingBlockCells(0)).toBe(base + 1 + 4);
  });
});

describe('the marked-face count is derived from the planes', () => {
  it('equals a brute-force count after random plane edits at random ticks', () => {
    const c = colony(5);
    c.sim.step();
    const g = c.nests.soil;
    let s = 99;
    const next = (): number => {
      s ^= s << 13;
      s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s;
    };
    const brute = (): number => {
      let n = 0;
      for (let y = 0; y < 64; y++)
        for (let x = 0; x < 128; x++) {
          const b = g.getSoil(0, x, y);
          const m = g.getMark(0, x, y);
          if (b === 0) {
            if (m & Mark.FILL) n++;
          } else if (m & Mark.DIG && (b & 15) !== 0 && b >> 4 <= 4) {
            const air = (cx: number, cy: number): boolean =>
              cx >= 0 && cy >= 0 && cx < 128 && cy < 64 && g.getSoil(0, cx, cy) === 0;
            if ((y > 0 && air(x, y - 1)) || air(x - 1, y) || air(x + 1, y) || air(x, y + 1)) n++;
          }
        }
      return n;
    };
    for (let round = 0; round < 12; round++) {
      for (let k = 0; k < 8; k++) {
        const x = next() % 128;
        const y = 1 + (next() % 62);
        const r = next() % 3;
        if (r === 0) g.setMark(0, x, y, g.getMark(0, x, y) | Mark.DIG);
        else if (r === 1) g.setMark(0, x, y, g.getMark(0, x, y) | Mark.FILL);
        else g.setSoil(0, x, y, 0);
      }
      for (let t = next() % 5; t >= 0; t--) c.sim.step();
      // the drawn marks may be consumed by diggers in between: compare at a tick boundary
      expect(c.living?.dig?.markedFaceCells(0)).toBe(brute());
    }
  });
});

/**
 * Colony marking plans with the rain-wet span (numbers file 14.1, ADR-006 addendum 2026-12-10):
 * a ceiling run is checked against the span its cells would have in a rain of intensity 1.
 */
describe('colony marking uses the rain-wet span', () => {
  interface Run {
    /** Air row of the run, its first x and its length. */
    y: number;
    x: number;
    len: number;
  }
  /** Ceiling runs of nest row 0: maximal runs of air cells with a diggable solid directly above. */
  function runs(c: Colony): Run[] {
    const g = c.nests.soil;
    const w = g.width(0);
    const out: Run[] = [];
    for (let y = 1; y < g.depth(0); y++) {
      let x = 0;
      const holds = (cx: number): boolean => {
        if (g.getSoil(0, cx, y) !== 0) return false;
        const b = g.getSoil(0, cx, y - 1);
        return (b & 15) !== 0 && BASE.materials.anchor[b >> 4] === 0 && b >> 4 !== 0;
      };
      while (x < w) {
        if (!holds(x)) {
          x++;
          continue;
        }
        const x0 = x;
        while (x < w && holds(x)) x++;
        out.push({ y, x: x0, len: x - x0 });
      }
    }
    return out;
  }
  const startsInA = (r: Run): boolean => r.x >= 10 && r.x + r.len <= 22 && r.y >= 4 && r.y <= 7;
  /** Put every worker in the 8 x 4 store room C (x 90..97, y 30..33). */
  function gatherInC(c: Colony): void {
    const a = c.sim.world.ants;
    let k = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (a.cols.kind[i] !== Kind.WORKER || ((a.cols.flags[i] as number) & Flag.ALIVE) === 0)
        continue;
      a.cols.layer[i] = c.nests.layer[0] as number;
      a.cols.posX[i] = (90 + (k % 8)) * 256 + 128;
      a.cols.posY[i] = (30 + ((k >> 3) % 4)) * 256 + 128;
      k++;
    }
  }

  it('builds no run above 4 cells with its ceiling inside the wet layer, and a crowded room at depth 30 grows to at most 8 wide', () => {
    const c = colony(11, crowded());
    c.sim.step();
    gatherInB(c);
    for (let k = 0; k < 2_000; k++) c.sim.step();
    const wetLayer = runs(c).filter((r) => r.y - 1 < 10 && !startsInA(r));
    expect(c.nests.cellsDug[0]).toBeGreaterThan(0);
    for (const r of wetLayer) expect(r.len).toBeLessThanOrEqual(4);

    const d = colony(11, crowded());
    d.sim.step();
    gatherInC(d);
    const before = d.nests.airCells(0);
    for (let k = 0; k < 6_000; k++) d.sim.step();
    expect(d.nests.airCells(0)).toBeGreaterThan(before + 4); // the room did grow
    for (const r of runs(d).filter((x) => x.y - 1 >= 10)) expect(r.len).toBeLessThanOrEqual(8);
  }, 120_000);

  it('a dug-out section then one rain loses no cell from the rooms the colony made', () => {
    // no 12 wide chamber A (it is the scenario's own collapse test): the colony adds its own rooms
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD),
    );
    c.sim.step();
    gatherInB(c);
    for (let k = 0; k < 12_000; k++) c.sim.step();
    expect(c.nests.cellsDug[0]).toBeGreaterThan(8);
    const rain = c.living!.rain!;
    rain.active = 1;
    rain.startTick = c.sim.nextTick;
    rain.endTick = c.sim.nextTick + 1_440;
    rain.intensityQ8 = 256;
    expect(c.living!.collapse!.triggerAll(c.sim.nextTick)).toBe(0);
    expect(c.death?.counters.adultCum[13]).toBe(0);
  }, 120_000);

  it('a missing-kind block whose ceiling would be rain-wet narrows to the span: 4 x 4 in topsoil', () => {
    // a one-cell tunnel puts the block at row 9, its ceiling at row 8 inside the wet layer
    const rt0 = crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE);
    const dig = { ...rt0.tuning.nest.dig, autoTunnelCells: 1 };
    const rt = { ...rt0, tuning: { ...rt0.tuning, nest: { ...rt0.tuning.nest, dig } } };
    const c = colony(11, rt);
    c.sim.step();
    gatherInB(c);
    for (let k = 0; k < 40 && c.nests.tagCells(0, ZoneKind.BROOD) === 0; k++) c.sim.step();
    const g = c.nests.soil;
    let marked = 0;
    let minX = 999;
    let maxX = -1;
    for (let y = 1; y < 64; y++)
      for (let x = 0; x < 128; x++)
        if ((g.getMark(0, x, y) & Mark.DIG) !== 0 && g.getMark(0, x, y) >> 4 === ZoneKind.BROOD) {
          marked++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
    expect(marked).toBe(16);
    expect(maxX - minX + 1).toBe(4);
  });
});

describe('the block tunnel passes the planned span (numbers file 15.3 R1)', () => {
  it('a sand pocket in the ceiling of the side tunnel: the STORE block tunnel is shortened to the planned span', () => {
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE),
    );
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    // the queen room B is x 50..53, y 4..7: sand in the ceiling row (5) of its right-hand tunnel (row 6)
    for (let x = 54; x < 62; x++) g.setSoil(0, x, 5, (Material.SAND << 4) | 15);
    const storeMarks = (): number => {
      let n = 0;
      for (let y = 1; y < 40; y++)
        for (let x = 0; x < 128; x++)
          if (g.getSoil(0, x, y) !== 0 && g.getMark(0, x, y) === ((ZoneKind.STORE << 4) | 9)) n++;
      return n;
    };
    for (let k = 0; k < 60_000 && storeMarks() === 0; k++) c.sim.step();
    expect(storeMarks()).toBeGreaterThan(0);
    // the colony's tunnel cells on row 6 right of room B: general tag, marked by the colony
    let tunnel = 0;
    for (let x = 54; x < 70; x++) {
      const m = g.getMark(0, x, 6);
      if ((m & 8) !== 0 && m >> 4 === 0) tunnel++;
    }
    expect(tunnel).toBeGreaterThan(0);
    expect(tunnel).toBeLessThanOrEqual(5);
    // sand is the planned span 3 in the wet layer: the tunnel is one cell short of it (S10d), so
    // that the first block cell, which opens the tunnel's run by one, passes `overspan` (S10c)
    expect(tunnel).toBe(2);
  }, 60_000);
});

describe('the first block cell counts in the side tunnel run (numbers file 20.3, S10c)', () => {
  // row 6 right of room B: cells 54 (to open) and 55.. open; sand ceiling (planned span 3) on row 5;
  // the first block cell `blockX` and the cell above it are marked for digging as well
  function row(blockX: number): boolean {
    const c = colony(11, crowded());
    c.sim.step();
    const g = c.nests.soil;
    for (let x = 54; x < 62; x++) g.setSoil(0, x, 5, (Material.SAND << 4) | 15);
    for (let x = 54; x < 62; x++) g.setSoil(0, x, 6, (Material.LOOSE << 4) | 15);
    for (let x = 55; x < blockX; x++) g.setSoil(0, x, 6, 0);
    g.setMark(0, blockX, 6, Mark.DIG);
    g.setMark(0, blockX, 5, Mark.DIG);
    return c.living!.dig!.overspanAt(0, 54, 6, true);
  }
  it('a tunnel of 3 cells (54..56) plus the first block cell is a run of 4 over the span 3', () => {
    expect(row(57)).toBe(true);
  });
  it('a tunnel of 2 cells (54, 55) plus the first block cell is a run of 3 and passes', () => {
    expect(row(56)).toBe(false);
  });
});

describe('the colony digs collapse debris out again (numbers file 15.3 R2)', () => {
  it('a collapse marks the debris, and the DIG task turns it back into air', () => {
    const c = colony(11);
    c.sim.step();
    const g = c.nests.soil;
    const loose = (): number => {
      let n = 0;
      for (let y = 0; y < g.depth(0); y++)
        for (let x = 0; x < g.width(0); x++) if (g.getSoil(0, x, y) >> 4 === Material.LOOSE) n++;
      return n;
    };
    expect(loose()).toBe(0);
    const fallen = c.living!.collapse!.trigger(0, c.sim.nextTick);
    expect(fallen).toBe(3); // the 12 wide chamber A
    expect(loose()).toBe(3);
    let auto = 0;
    for (let y = 0; y < g.depth(0); y++)
      for (let x = 0; x < g.width(0); x++)
        if (g.getSoil(0, x, y) >> 4 === Material.LOOSE) {
          expect(g.getMark(0, x, y) & (Mark.DIG | 8)).toBe(Mark.DIG | 8);
          auto++;
        }
    expect(auto).toBe(3);
    for (let k = 0; k < 20_000 && loose() > 0; k++) c.sim.step();
    expect(loose()).toBe(0);
  }, 60_000);
});

describe('a missing-kind block is only marked where the colony can dig to it (M2-DIG, seed 11 of m2-nest)', () => {
  const blockMarks = (c: Colony, tag: number, x0: number, x1: number): number => {
    const g = c.nests.soil;
    let n = 0;
    for (let y = 1; y < 64; y++)
      for (let x = x0; x < x1; x++)
        if ((g.getMark(0, x, y) & Mark.DIG) !== 0 && g.getMark(0, x, y) >> 4 === tag) n++;
    return n;
  };

  it('a ROOT line across the right-hand tunnel and one in the way below: the block goes left, never behind the root', () => {
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE),
    );
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    // room B is x 50..53, y 4..7: a root line along its right wall, a root cell in the block below
    for (let y = 1; y < 60; y++) g.setSoil(0, 54, y, (Material.ROOT << 4) | 15);
    g.setSoil(0, 51, 14, (Material.ROOT << 4) | 15);
    for (let k = 0; k < 40 && c.nests.tagCells(0, ZoneKind.BROOD) === 0; k++) c.sim.step();
    for (let k = 0; k < 40; k++) c.sim.step();
    expect(blockMarks(c, ZoneKind.BROOD, 55, 128)).toBe(0);
    expect(blockMarks(c, ZoneKind.BROOD, 0, 50)).toBeGreaterThan(0);
  }, 60_000);

  it('roots on every side: the colony marks no block and falls back to widening its room', () => {
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE),
    );
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    for (let y = 1; y < 60; y++) {
      g.setSoil(0, 54, y, (Material.ROOT << 4) | 15);
      g.setSoil(0, 46, y, (Material.ROOT << 4) | 15);
    }
    for (let x = 36; x < 66; x++) g.setSoil(0, x, 14, (Material.ROOT << 4) | 15);
    for (let k = 0; k < 400; k++) c.sim.step();
    expect(blockMarks(c, ZoneKind.BROOD, 0, 128)).toBe(0);
    expect(c.nests.cellsDug[0]).toBeGreaterThan(0); // it widens the QUEEN room instead of standing still
  }, 60_000);
});

describe('a missing-kind block beside the nearest room to the queen (numbers file 17.6 S5)', () => {
  it('with no block fitting beside the QUEEN room, the nearer room by path (higher id) is tried before the farther one', () => {
    const c = colony(
      11,
      crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE),
    );
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    // roots around the QUEEN room (x 50..53, y 4..7): no block fits beside it
    for (let y = 1; y <= 16; y++)
      for (let x = 36; x <= 68; x++)
        if (g.getSoil(0, x, y) !== 0) g.setSoil(0, x, y, (Material.ROOT << 4) | 15);
    const room = (x: number, y: number, tag: number): void => {
      for (let yy = y; yy < y + 4; yy++)
        for (let xx = x; xx < x + 8; xx++) {
          g.setSoil(0, xx, yy, 0);
          g.setMark(0, xx, yy, tag << 4);
        }
    };
    const tunnel = (x0: number, y0: number, x1: number, y1: number): void => {
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          g.setSoil(0, x, y, 0);
          g.setMark(0, x, y, 0);
        }
    };
    room(10, 12, ZoneKind.STORE); // room 2 by scan order, far: a 45-cell tunnel along y 6
    tunnel(11, 6, 49, 6);
    tunnel(11, 6, 11, 11);
    room(50, 20, ZoneKind.STORE); // room 3, straight below the QUEEN room
    tunnel(51, 8, 51, 19);
    g.commitTopology();
    const rooms = c.nav!.rooms;
    const far = rooms.roomAt(0, 12, 13);
    const near = rooms.roomAt(0, 52, 21);
    expect(far).toBeLessThan(near);
    for (let k = 0; k < 60; k++) c.sim.step();
    let nearMarks = 0;
    let farMarks = 0;
    for (let y = 8; y < 60; y++)
      for (let x = 0; x < 100; x++) {
        const m = g.getMark(0, x, y);
        if (g.getSoil(0, x, y) === 0 || (m & Mark.DIG) === 0 || m >> 4 !== ZoneKind.BROOD) continue;
        if (x < 36) farMarks++;
        else if (y >= 18) nearMarks++;
      }
    expect(nearMarks).toBeGreaterThan(0);
    expect(farMarks).toBe(0);
  }, 60_000);
});

describe('a room that reached its size cap starts a separate room (M2-DIG, F14)', () => {
  it('a QUEEN room over the cap gets a block of its own kind a tunnel away, not a wider wall', () => {
    const rt0 = crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE);
    const dig = { ...rt0.tuning.nest.dig, autoRoomMaxCells: 48 };
    const rt = { ...rt0, tuning: { ...rt0.tuning, nest: { ...rt0.tuning.nest, dig } } };
    const c = colony(11, rt);
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    // an 8 x 8 QUEEN room (64 cells > the cap of 48) at x 46..53, y 1..8
    for (let y = 1; y <= 8; y++)
      for (let x = 46; x <= 53; x++) {
        g.setSoil(0, x, y, 0);
        g.setMark(0, x, y, ZoneKind.QUEEN << 4);
      }
    // BROOD and STORE exist, so no kind is missing: only the cap can ask for another room
    for (let x = 60; x < 64; x++)
      for (let y = 20; y < 24; y++) {
        g.setSoil(0, x, y, 0);
        g.setMark(0, x, y, ZoneKind.BROOD << 4);
        g.setSoil(0, x + 6, y, 0);
        g.setMark(0, x + 6, y, ZoneKind.STORE << 4);
      }
    for (let k = 0; k < 60; k++) c.sim.step();
    let near = 0;
    let far = 0;
    for (let y = 0; y < 40; y++)
      for (let x = 30; x < 80; x++) {
        const m = g.getMark(0, x, y);
        if (g.getSoil(0, x, y) === 0 || (m & Mark.DIG) === 0 || m >> 4 !== ZoneKind.QUEEN) continue;
        const dx = x < 46 ? 46 - x : x > 53 ? x - 53 : 0;
        const dy = y < 1 ? 1 - y : y > 8 ? y - 8 : 0;
        if (Math.max(dx, dy) <= 1) near++;
        else if (Math.max(dx, dy) >= 6) far++;
      }
    expect(near).toBe(0);
    expect(far).toBeGreaterThan(0);
  }, 60_000);

  it('widens a room under the cap while the block of the capped room is being dug (numbers file 17.6 S3)', () => {
    const rt0 = crowded((tag) => tag !== ZoneKind.BROOD && tag !== ZoneKind.STORE);
    const dig = { ...rt0.tuning.nest.dig, autoRoomMaxCells: 48 };
    const rt = { ...rt0, tuning: { ...rt0.tuning, nest: { ...rt0.tuning.nest, dig } } };
    const c = colony(11, rt);
    c.sim.step();
    gatherInB(c);
    const g = c.nests.soil;
    for (let y = 1; y <= 8; y++)
      for (let x = 46; x <= 53; x++) {
        g.setSoil(0, x, y, 0);
        g.setMark(0, x, y, ZoneKind.QUEEN << 4);
      }
    for (let x = 60; x < 64; x++)
      for (let y = 20; y < 24; y++) {
        g.setSoil(0, x, y, 0);
        g.setMark(0, x, y, ZoneKind.BROOD << 4);
        g.setSoil(0, x + 6, y, 0);
        g.setMark(0, x + 6, y, ZoneKind.STORE << 4);
      }
    for (let k = 0; k < 40; k++) c.sim.step();
    let block = 0;
    let beside = 0;
    for (let y = 0; y < 40; y++)
      for (let x = 30; x < 80; x++) {
        const m = g.getMark(0, x, y);
        if (g.getSoil(0, x, y) === 0 || (m & Mark.DIG) === 0) continue;
        if (m >> 4 === ZoneKind.QUEEN) block++;
        else if (y >= 18 && (m >> 4 === ZoneKind.BROOD || m >> 4 === ZoneKind.STORE)) beside++;
      }
    expect(block).toBeGreaterThan(0); // the capped room's block is marked and being dug
    expect(beside).toBeGreaterThan(0); // and the rooms under the cap are widened meanwhile
  }, 60_000);

  it('a room under the cap is still widened', () => {
    const c = colony(11, crowded());
    c.sim.step();
    gatherInB(c);
    for (let k = 0; k < 60; k++) c.sim.step();
    const g = c.nests.soil;
    let near = 0;
    for (let y = 0; y < 14; y++)
      for (let x = 44; x < 60; x++) {
        const m = g.getMark(0, x, y);
        if (g.getSoil(0, x, y) !== 0 && (m & Mark.DIG) !== 0 && m >> 4 === ZoneKind.QUEEN) near++;
      }
    expect(near).toBeGreaterThan(0);
  }, 60_000);
});
