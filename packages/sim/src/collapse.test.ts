/** Collapse (ADR-006 section 9.1): the span rule, debris, BURIED, the rain test. */
import { describe, expect, it } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { CollapseSystem } from './collapse.ts';
import { SoilMoisture, RainState } from './water.ts';
import { Moisture } from './climate.ts';
import { NestTable } from './nest.ts';
import { createSim } from './sim.ts';
import { loadDefaultRuntime } from './runtime/index.ts';
import { createScenarioSim } from './scenario.ts';
import { Material, SoilGrid, GRAINS_PER_CELL, soilByte } from './soil.ts';
import { WorldTables } from './world.ts';
import { Flag, Kind } from './store.ts';

const rt = loadDefaultRuntime('m2-rain-collapse');

/** A one-nest grid from text: `#` topsoil, `c` clay, `s` sand, `r` root, `.` air. */
function build(lines: string[], moisture: number = Moisture.MOIST) {
  const w = lines[0]!.length;
  const d = lines.length;
  const soil = new SoilGrid(1, w, d);
  soil.beginSection(0, w, d);
  soil.fillMaterial(0, Material.TOPSOIL);
  const mat: Record<string, number> = { c: Material.CLAY, s: Material.SAND, r: Material.ROOT };
  lines.forEach((line, cy) => {
    for (let cx = 0; cx < w; cx++) {
      const ch = line[cx] as string;
      if (ch === '.') soil.setSoil(0, cx, cy, 0);
      else if (mat[ch] !== undefined) soil.setSoil(0, cx, cy, soilByte(mat[ch], GRAINS_PER_CELL));
    }
  });
  const tables = new WorldTables(100 * 256, 100 * 256, 2);
  const nests = new NestTable(tables, soil);
  nests.add({
    colony: 0, active: true, sectionW: w, sectionD: d, anchorXPu: 0, anchorYPu: 0,
    axisBam: 0, middenXPu: 0, middenYPu: 0,
  }); // prettier-ignore
  const sim = createSim({ seed: 1, capacity: 16 });
  const rain = new RainState();
  const sm = new SoilMoisture({
    nests,
    rain,
    wetDepthCells: rt.tuning.nest.collapse.rainWetDepthCells,
    baseClass: moisture,
  });
  const buried: number[] = [];
  const collapse = new CollapseSystem({
    nests,
    materials: rt.materials,
    moisture: sm,
    ceilingSpanQ8: 256,
    vibrationSpanQ8: rt.tuning.nest.collapse.vibrationSpanQ8,
    ants: sim.world.ants,
    bury: (i) => buried.push(i),
  });
  return { soil, nests, collapse, rain, buried, ants: sim.world.ants };
}

const ROOM = ['################', '##............##', '##............##', '################'];
const air = (g: SoilGrid, y: number): number[] => {
  const out: number[] = [];
  for (let x = 0; x < g.width(0); x++) if (g.getSoil(0, x, y) === 0) out.push(x);
  return out;
};

describe('the span rule', () => {
  it('moist topsoil: a 12 wide ceiling loses its middle four cells', () => {
    const t = build(ROOM);
    const n = t.collapse.trigger(0, 1);
    expect(n).toBe(4);
    expect(air(t.soil, 0)).toEqual([6, 7, 8, 9]);
  });

  it('dry topsoil (span 5) loses eight, wet (span 4) loses eight', () => {
    expect(build(ROOM, Moisture.DRY).collapse.trigger(0, 1)).toBe(8);
    const w = build(ROOM);
    w.rain.active = 1;
    w.soil.setMark(0, 0, 0, 0);
    expect(w.collapse.trigger(0, 1)).toBe(8); // rain wets the top rows
  });

  it('a chamber no wider than the span stands', () => {
    const t = build(['########', '#......#', '#......#', '########']);
    expect(t.collapse.trigger(0, 1)).toBe(0);
  });

  it('a root anchors the ceiling and splits the run', () => {
    const t = build([
      '######r#########',
      '##............##',
      '##............##',
      '################',
    ]);
    // runs of 4 and 7 cells either side of the root: both inside the moist span of 8
    expect(t.collapse.trigger(0, 1)).toBe(0);
  });

  it('clay holds a 12 wide room (span 12), sand does not', () => {
    const clay = build(ROOM.map((l) => l.replace(/#/g, 'c')));
    expect(clay.collapse.trigger(0, 1)).toBe(0);
    const sand = build(ROOM.map((l) => l.replace(/#/g, 's')));
    expect(sand.collapse.trigger(0, 1)).toBeGreaterThan(0);
  });

  it('a vibration uses the vibration span ratio of the data', () => {
    const t = build(ROOM);
    expect(rt.tuning.nest.collapse.vibrationSpanQ8).toBeGreaterThan(0);
    expect(t.collapse.trigger(0, 1, true)).toBe(4); // ratio 1.0 in the shipped data
  });
});

describe('debris and burial', () => {
  it('each fallen cell lands as LOOSE in the lowest air cell of its column; grains are conserved', () => {
    const t = build(ROOM);
    const before = t.soil.totalGrains(0);
    t.collapse.trigger(0, 1);
    expect(t.soil.totalGrains(0)).toBe(before);
    for (const x of [6, 7, 8, 9]) {
      expect(t.soil.getSoil(0, x, 2)).toBe(soilByte(Material.LOOSE, 8));
      expect(t.soil.getSoil(0, x, 1)).toBe(0);
    }
    expect(t.nests.cellsCollapsed[0]).toBe(4);
    expect(t.nests.collapses[0]).toBe(1);
  });

  it('an ant and a brood item in a filled cell are buried, one beside it is not', () => {
    const t = build(ROOM);
    const a = t.ants;
    const at = (cx: number): [number, number] => [cx * 256 + 128, 2 * 256 + 128];
    for (const [kind, cx] of [
      [Kind.WORKER, 7],
      [Kind.BROOD, 8],
      [Kind.WORKER, 3],
      [Kind.CORPSE, 9],
    ] as const)
      a.spawn(kind, at(cx)[0], at(cx)[1], 2, 0, 0, 0);
    a.commit(0);
    t.collapse.trigger(0, 1);
    expect(t.buried).toEqual([0, 1]); // the worker and the brood item
    expect((a.cols.flags[3] as number) & Flag.DYING).not.toBe(0); // the corpse is removed
    expect((a.cols.flags[2] as number) & Flag.DYING).toBe(0);
    void DeathCause;
  });
});

describe('the rain test of ADR-006 section 9.1 (m2-rain-collapse)', () => {
  it('after the rain starts the wide chamber has fallen cells and the narrow one none', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    const g = c.nests.soil;
    c.sim.step();
    const grains = g.totalGrains(0);
    const ceiling = (x0: number, x1: number): number => {
      let n = 0;
      for (let x = x0; x <= x1; x++) if (g.getSoil(0, x, 3) === 0) n++;
      return n;
    };
    expect(ceiling(11, 21)).toBe(0);
    while (c.sim.nextTick < 99) c.sim.step();
    expect(ceiling(11, 21)).toBe(0);
    for (let t = 0; t < 6; t++) c.sim.step();
    expect(c.living?.rain?.active).toBe(1);
    expect(ceiling(11, 21)).toBe(7); // wet topsoil span 4 in a run of 11
    expect(ceiling(51, 53)).toBe(0); // the 4 wide queen chamber stands
    expect(ceiling(91, 97)).toBe(0); // the store room, 8 wide and 30 cm deep, stands
    expect(g.totalGrains(0)).toBe(grains);
    expect(c.nests.cellsCollapsed[0]).toBe(7);
  });

  it('a worker in the way of the debris is buried', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    c.sim.step();
    while (c.sim.nextTick < 100) c.sim.step();
    const a = c.sim.world.ants;
    let w = -1;
    for (let i = 0; i < a.hwm && w < 0; i++)
      if (a.cols.kind[i] === Kind.WORKER && ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0) w = i;
    a.cols.layer[w] = c.nests.layer[0] as number;
    a.cols.posX[w] = 15 * 256 + 128;
    a.cols.posY[w] = 7 * 256 + 128;
    a.cols.speed[w] = 0;
    c.sim.step();
    // the buried worker is counted and its body is gone (not left inside the rock)
    expect((a.cols.flags[w] as number) & Flag.ALIVE).toBe(0);
    expect(c.death?.counters.adultCum[DeathCause.BURIED]).toBe(1);
  });
});

describe('the colony re-opens collapse debris (numbers file 15.3 R2)', () => {
  // a 12 wide room (row 1) with a one-cell shaft in column 7 down to row 3
  const SHAFT = [
    '################',
    '##............##',
    '#######.########',
    '#######.########',
    '################',
  ];
  const DIG = 1;
  const AUTO = 8;

  it('marks the landing cell DIG | AUTO and keeps the tag the air cell had', () => {
    const t = build(SHAFT);
    const tag = 3;
    t.soil.setMark(0, 7, 3, tag << 4); // the shaft floor carries a room tag
    const n = t.collapse.trigger(0, 1);
    expect(n).toBe(4); // cells 6..9 of row 0
    // column 7 lands in the shaft (row 3), the other three on the room floor (row 1)
    expect(t.soil.getSoil(0, 7, 3) >> 4).toBe(Material.LOOSE);
    expect(t.soil.getMark(0, 7, 3)).toBe((tag << 4) | DIG | AUTO);
    for (const x of [6, 8, 9]) {
      expect(t.soil.getSoil(0, x, 1) >> 4).toBe(Material.LOOSE);
      expect(t.soil.getMark(0, x, 1)).toBe(DIG | AUTO);
    }
    // the cells that fell are plain air with no mark
    for (const x of [6, 7, 8, 9]) expect(t.soil.getMark(0, x, 0)).toBe(0);
  });

  it('marks even when the nest has player marks, and skips cells at or below the groundwater line', () => {
    const t = build(SHAFT);
    t.soil.setMark(0, 2, 2, DIG); // a player mark elsewhere
    t.nests.groundwaterY[0] = 3 * 256; // water from row 2 down: (cy + 1) * 256 >= gw is row 2 and below
    t.collapse.trigger(0, 1);
    expect(t.soil.getMark(0, 7, 3)).toBe(0); // below the line: left alone
    expect(t.soil.getMark(0, 6, 1)).toBe(DIG | AUTO); // row 1 is above it
  });
});
