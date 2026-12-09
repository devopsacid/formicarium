import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { StateHasher } from './hash.ts';
import { LayeredSpatialHash } from './spatial-hash.ts';
import { ANT_COLUMNS, ColumnStore, Flag, Kind } from './store.ts';
import {
  FIRST_NEST_LAYER,
  MAX_NESTS,
  NEST_HASH_WORDS,
  NO_ENTRANCE,
  NestTable,
  addLegacyNest,
  legacySection,
  nestsSection,
} from './nest.ts';
import type { LegacyNestDef } from './nest.ts';
import { Material, SoilGrid, markByte, soilByte, tagOf } from './soil.ts';
import { EntranceFlag, WorldTables } from './world.ts';

const CM = 256;
const BUCKET = 1024;

/** A 40 x 20 cm chamber: queen zone left, brood in the middle, store right, entry at the top. */
function chamber(overrides: Partial<LegacyNestDef> = {}): LegacyNestDef {
  return {
    colony: 0,
    entrance: 0,
    widthPu: 40 * CM,
    heightPu: 20 * CM,
    portalXPu: 20 * CM,
    middenOffsetXPu: 40 * CM,
    middenOffsetYPu: -10 * CM,
    zones: [
      { kind: ZoneKind.ENTRY, x0: 16 * CM, y0: 0, x1: 24 * CM, y1: 4 * CM },
      { kind: ZoneKind.QUEEN, x0: 0, y0: 8 * CM, x1: 8 * CM, y1: 16 * CM },
      { kind: ZoneKind.BROOD, x0: 8 * CM, y0: 8 * CM, x1: 24 * CM, y1: 16 * CM },
      { kind: ZoneKind.STORE, x0: 28 * CM, y0: 8 * CM, x1: 40 * CM, y1: 20 * CM },
    ],
    ...overrides,
  };
}

function world(): WorldTables {
  const w = new WorldTables(1000 * CM, 1000 * CM, 2);
  w.addEntrance(300 * CM, 400 * CM, 0, 0);
  w.addEntrance(700 * CM, 400 * CM, 0, 1);
  return w;
}

const table = (rows = 2): NestTable => new NestTable(world(), new SoilGrid(rows, 256, 64));

describe('NestTable layout', () => {
  it('puts nest n on layer 2 + n, with the portal at the entrance cell and the midden at an offset', () => {
    const t = table();
    expect(addLegacyNest(t, chamber())).toBe(0);
    expect(addLegacyNest(t, chamber({ colony: 1, entrance: 1 }))).toBe(1);
    expect(t.count).toBe(2);
    expect(FIRST_NEST_LAYER).toBe(2);
    expect([t.layer[0], t.layer[1]]).toEqual([2, 3]);
    expect([t.portalX[0], t.portalY[0]]).toEqual([20 * CM + CM / 2, 0]);
    expect([t.middenX[0], t.middenY[0]]).toEqual([340 * CM, 390 * CM]);
    expect([t.middenX[1], t.middenY[1]]).toEqual([740 * CM, 390 * CM]);
    expect(t.nestOfLayer(2)).toBe(0);
    expect(t.nestOfLayer(3)).toBe(1);
    expect(t.nestOfLayer(0)).toBe(-1);
    expect(t.nestOfLayer(1)).toBe(-1);
    expect(t.nestOfLayer(4)).toBe(-1);
    expect(t.nestOfColony(1)).toBe(1);
    expect(t.nestOfColony(5)).toBe(-1);
  });

  it('rejects bad geometry', () => {
    const add = (d: Partial<LegacyNestDef>) => () => addLegacyNest(table(), chamber(d));
    expect(add({ widthPu: 0 })).toThrow(/chamber/);
    expect(add({ portalXPu: 40 * CM })).toThrow(/portal/);
    expect(add({ entrance: 2 })).toThrow(/entrance/);
    expect(
      add({ zones: [{ kind: ZoneKind.QUEEN, x0: 0, y0: 0, x1: 41 * CM, y1: 4 * CM }] }),
    ).toThrow(/inside/);
    expect(add({ zones: [{ kind: ZoneKind.QUEEN, x0: 4, y0: 0, x1: 4, y1: 4 * CM }] })).toThrow(
      /empty/,
    );
    expect(add({ zones: [{ kind: ZoneKind.MIDDEN, x0: 0, y0: 0, x1: 4, y1: 4 }] })).toThrow(/kind/);
    expect(
      add({
        zones: [
          { kind: ZoneKind.QUEEN, x0: 0, y0: 0, x1: 10 * CM, y1: 10 * CM },
          { kind: ZoneKind.BROOD, x0: 9 * CM, y0: 9 * CM, x1: 12 * CM, y1: 12 * CM },
        ],
      }),
    ).toThrow(/overlap/);
    const nine = Array.from({ length: 9 }, (_, k) => ({
      kind: ZoneKind.QUEEN,
      x0: k * 4 * CM,
      y0: 0,
      x1: (k * 4 + 3) * CM,
      y1: 4 * CM,
    }));
    expect(add({ widthPu: 60 * CM, portalXPu: 0, zones: nine })).toThrow(/8 zones/);
  });

  it('holds at most MAX_NESTS nests, each with a soil row', () => {
    const t = new NestTable(world(), new SoilGrid(MAX_NESTS, 64, 64));
    const def = {
      colony: 0,
      active: false,
      sectionW: 64,
      sectionD: 64,
      anchorXPu: 0,
      anchorYPu: 0,
      axisBam: 0,
      middenXPu: 0,
      middenYPu: 0,
    };
    for (let k = 0; k < MAX_NESTS; k++) t.add(def);
    expect(() => t.add(def)).toThrow(/at most/);
    const few = new NestTable(world(), new SoilGrid(1, 64, 64));
    few.add(def);
    expect(() => few.add(def)).toThrow(/soil allocation/);
  });

  it('declares an inactive founding row that a later lane activates', () => {
    const t = new NestTable(world(), new SoilGrid(2, 64, 64));
    const n = t.add({
      colony: 0,
      active: false,
      sectionW: 64,
      sectionD: 64,
      anchorXPu: 5,
      anchorYPu: 6,
      axisBam: 100,
      middenXPu: 0,
      middenYPu: 0,
    });
    expect([t.active[n], t.state[n], t.entrance[n]]).toEqual([0, 0, NO_ENTRANCE]);
    expect([t.anchorX[n], t.anchorY[n], t.axis[n]]).toEqual([5, 6, 100]);
  });
});

describe('legacy carve (ADR-006 section 4.3)', () => {
  it('sizes the section max(256, chamber + 64) wide and max(chamber + 32, 64) deep', () => {
    expect(legacySection(40 * CM, 20 * CM)).toEqual({ w: 256, d: 64 });
    expect(legacySection(300 * CM, 100 * CM)).toEqual({ w: 364, d: 132 });
  });

  it('carves the chamber at the section corner into topsoil and registers the portal cell', () => {
    const t = table();
    addLegacyNest(t, chamber());
    const g = t.soil;
    expect([t.sectionW[0], t.sectionD[0]]).toEqual([256, 64]);
    expect(g.passable(0, 0, 0)).toBe(true);
    expect(g.passable(0, 39, 19)).toBe(true);
    expect(g.passable(0, 40, 0)).toBe(false);
    expect(g.passable(0, 0, 20)).toBe(false);
    expect(g.getSoil(0, 40, 0)).toBe(soilByte(Material.TOPSOIL, 8));
    expect(t.airCells(0)).toBe(40 * 20);
    expect(t.openEntrances(0)).toBe(1);
    const e = t.entrance[0] as number;
    expect(e).toBe(0);
    expect(t.world.entranceNest[e]).toBe(0);
    expect(t.world.entranceCellX[e]).toBe(20);
    expect(t.world.entranceFlags[e]).toBe(EntranceFlag.OPEN | EntranceFlag.MAIN);
    expect(t.state[0]).toBe(3); // open
    // the legacy rectangle stays for the world objects
    expect([t.widthPu[0], t.heightPu[0], t.zoneCount[0]]).toEqual([40 * CM, 20 * CM, 4]);
  });
});

describe('zone lookup over tags', () => {
  const t = table();
  addLegacyNest(t, chamber());

  it('answers the zone kind of a point with one plane read (general = 0, solid or outside = -1)', () => {
    expect(t.zoneAt(0, 20 * CM, 2 * CM)).toBe(ZoneKind.ENTRY);
    expect(t.zoneAt(0, 4 * CM, 12 * CM)).toBe(ZoneKind.QUEEN);
    expect(t.zoneAt(0, 16 * CM, 12 * CM)).toBe(ZoneKind.BROOD);
    expect(t.zoneAt(0, 34 * CM, 14 * CM)).toBe(ZoneKind.STORE);
    expect(t.zoneAt(0, 26 * CM, 12 * CM)).toBe(ZoneKind.GENERAL);
    expect(t.zoneAt(0, -1, 0)).toBe(-1);
    expect(t.zoneAt(0, 40 * CM, 0)).toBe(-1);
    expect(t.zoneAt(0, 0, 20 * CM)).toBe(-1);
    expect(t.zoneAt(0, 300 * CM, 0)).toBe(-1); // beyond the section
  });

  it('zone edges are exact at whole centimetres', () => {
    // the QUEEN zone ends at x = 8 cm = 2048 pu
    expect(t.zoneAt(0, 2 * BUCKET - 1, 12 * CM)).toBe(ZoneKind.QUEEN);
    expect(t.zoneAt(0, 2 * BUCKET, 12 * CM)).toBe(ZoneKind.BROOD);
  });

  it('finds whether a kind exists and its centre; reports a missing kind', () => {
    expect(t.zoneIndexOfKind(0, ZoneKind.STORE)).toBe(0);
    expect(t.zoneIndexOfKind(0, ZoneKind.GUARD)).toBe(-1);
    const out = new Int32Array(2);
    expect(t.zoneCentre(0, ZoneKind.STORE, out)).toBe(true);
    expect([out[0], out[1]]).toEqual([34 * CM, 14 * CM]);
    expect(t.zoneCentre(0, ZoneKind.PUPA, out)).toBe(false);
    const box = new Int32Array(4);
    expect(t.tagBox(0, ZoneKind.BROOD, box)).toBe(true);
    expect([...box]).toEqual([8, 8, 23, 15]);
    expect(t.tagCells(0, ZoneKind.BROOD)).toBe(16 * 8);
  });

  it('picks a deterministic point inside a zone from one 32-bit word (M1 formula)', () => {
    const out = new Int32Array(2);
    for (const word of [0, 1, 0xffffffff, 0x80008000, 0x12345678]) {
      expect(t.pointInZone(0, ZoneKind.BROOD, word, out)).toBe(true);
      expect(out[0]).toBeGreaterThanOrEqual(8 * CM);
      expect(out[0]).toBeLessThan(24 * CM);
      expect(out[1]).toBeGreaterThanOrEqual(8 * CM);
      expect(out[1]).toBeLessThan(16 * CM);
    }
    t.pointInZone(0, ZoneKind.BROOD, 0, out);
    expect([out[0], out[1]]).toEqual([8 * CM, 8 * CM]);
    t.pointInZone(0, ZoneKind.BROOD, 0x80008000, out);
    expect([out[0], out[1]]).toEqual([
      8 * CM + Math.floor((32_768 * 16 * CM) / 65_536),
      8 * CM + Math.floor((32_768 * 8 * CM) / 65_536),
    ]);
    expect(t.pointInZone(0, ZoneKind.GUARD, 5, out)).toBe(false);
  });

  it('picks a deterministic point anywhere in the chamber air', () => {
    const out = new Int32Array(2);
    t.pointInChamber(0, 0xffffffff, out);
    expect(out[0]).toBeLessThan(40 * CM);
    expect(out[1]).toBeLessThan(20 * CM);
    t.pointInChamber(0, 0, out);
    expect([out[0], out[1]]).toEqual([0, 0]);
    t.pointInChamber(0, 0x80008000, out);
    expect([out[0], out[1]]).toEqual([20 * CM, 10 * CM]);
  });

  it('treats PUPA as brood and GUARD as entry when asked for the M1 equivalent', () => {
    const n = table();
    addLegacyNest(
      n,
      chamber({
        zones: [
          { kind: ZoneKind.PUPA, x0: 0, y0: 0, x1: 8 * CM, y1: 4 * CM },
          { kind: ZoneKind.GUARD, x0: 16 * CM, y0: 0, x1: 24 * CM, y1: 4 * CM },
        ],
      }),
    );
    expect(n.zoneAt(0, CM, CM)).toBe(ZoneKind.PUPA);
    expect(n.zoneKindM1(ZoneKind.PUPA)).toBe(ZoneKind.BROOD);
    expect(n.zoneKindM1(ZoneKind.GUARD)).toBe(ZoneKind.ENTRY);
    expect(n.zoneKindM1(ZoneKind.STORE)).toBe(ZoneKind.STORE);
  });

  it('a tag region that is not a rectangle: a missed draw picks a tagged cell from the same word, the centre snaps to one', () => {
    const n = table();
    addLegacyNest(n, chamber({ zones: [] }));
    // an L of GUARD cells: rows 0..1 of columns 0..9 and columns 0..1 of rows 0..9
    n.soil.paintTag(0, 0, 0, 10, 2, ZoneKind.GUARD);
    n.soil.paintTag(0, 0, 0, 2, 10, ZoneKind.GUARD);
    n.soil.commitTopology();
    const out = new Int32Array(2);
    // the box is 10 x 10 cells; the draw (0.9, 0.9) lands at cell (9, 9), which is not tagged
    const seen = new Set<string>();
    for (let k = 0; k < 40; k++) {
      expect(n.pointInZoneHalves(0, ZoneKind.GUARD, 59_000 + k * 7, 59_000 - k * 11, out)).toBe(
        true,
      );
      expect(n.zoneAt(0, out[0] as number, out[1] as number)).toBe(ZoneKind.GUARD);
      seen.add(`${out[0]},${out[1]}`);
    }
    expect(seen.size).toBeGreaterThan(10); // spread over the region, not one cell
    expect(n.zoneCentre(0, ZoneKind.GUARD, out)).toBe(true);
    expect(n.zoneAt(0, out[0] as number, out[1] as number)).toBe(ZoneKind.GUARD);
    // the same word always gives the same cell
    const a = new Int32Array(2);
    n.pointInZoneHalves(0, ZoneKind.GUARD, 59_000, 59_000, a);
    n.pointInZoneHalves(0, ZoneKind.GUARD, 59_000, 59_000, out);
    expect([...a]).toEqual([...out]);
  });

  it('pointInChamber lands in air when the drawn cell is rock', () => {
    const n = table();
    addLegacyNest(n, chamber({ zones: [] }));
    n.soil.setSoil(0, 20, 10, soilByte(Material.STONE, 8)); // the draw (0.5, 0.5) hits this cell
    n.soil.commitTopology();
    const out = new Int32Array(2);
    n.pointInChamberHalves(0, 32_768, 32_768, out);
    expect(n.zoneAt(0, out[0] as number, out[1] as number)).toBeGreaterThanOrEqual(0);
    // a rock hit gives an air cell spread over the nest, not one fallback cell
    const seen = new Set<string>();
    for (let k = 0; k < 30; k++) {
      n.pointInChamberHalves(0, 32_768, 32_768 + k, out); // all draw the stone cell's neighbourhood
      seen.add(`${out[0]},${out[1]}`);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

function ants(): ColumnStore<typeof ANT_COLUMNS> {
  const s = new ColumnStore(ANT_COLUMNS, 16);
  s.spawn(Kind.WORKER, 300 * CM + 30, 400 * CM + 40, 0, 1234, 100, 0);
  s.commit(0);
  s.cols.task[0] = 2;
  s.cols.taskState[0] = 4;
  s.cols.carriedAmount[0] = 77;
  s.cols.homeX[0] = 999; // stale: resets at every crossing
  s.cols.homeY[0] = -999;
  return s;
}

describe('portal crossings (deterministic teleports)', () => {
  const t = table();
  addLegacyNest(t, chamber());
  const radius = 2 * CM;
  const px = 20 * CM + CM / 2;

  it('surface -> nest: lands just below the portal facing down, home vector = portal - position', () => {
    const s = ants();
    expect(t.crossToNest(0, s.cols, 0, radius)).toBe(true);
    const c = s.cols;
    expect(c.layer[0]).toBe(2);
    expect([c.posX[0], c.posY[0]]).toEqual([px, radius]);
    expect(c.heading[0]).toBe(16384);
    expect([c.homeX[0], c.homeY[0]]).toEqual([0, -radius]);
    // the crossing changes where the ant is, not what it is doing or carrying
    expect([c.task[0], c.taskState[0], c.carriedAmount[0], c.colony[0]]).toEqual([2, 4, 77, 0]);
  });

  it('nest -> surface: lands on the entrance with a zero home vector and keeps its heading', () => {
    const s = ants();
    t.crossToNest(0, s.cols, 0, radius);
    s.cols.heading[0] = 777;
    expect(t.crossToSurface(0, s.cols, 0)).toBe(true);
    const c = s.cols;
    expect(c.layer[0]).toBe(0);
    expect([c.posX[0], c.posY[0]]).toEqual([300 * CM, 400 * CM]);
    expect([c.homeX[0], c.homeY[0]]).toEqual([0, 0]);
    expect(c.heading[0]).toBe(777);
  });

  it('both ways, twice, give the same result (no hidden state)', () => {
    const a = ants();
    const b = ants();
    for (let k = 0; k < 2; k++) {
      t.crossToNest(0, a.cols, 0, radius);
      t.crossToSurface(0, a.cols, 0);
    }
    t.crossToNest(0, b.cols, 0, radius);
    t.crossToSurface(0, b.cols, 0);
    for (const name of ['layer', 'posX', 'posY', 'homeX', 'homeY'] as const)
      expect(a.cols[name][0], name).toBe(b.cols[name][0]);
  });

  it('a short chamber keeps the landing point inside it', () => {
    const n = table();
    addLegacyNest(n, chamber({ heightPu: CM, zones: [] }));
    const s = ants();
    n.crossToNest(0, s.cols, 0, radius);
    expect(s.cols.posY[0]).toBeLessThan(CM);
    expect(s.cols.homeY[0]).toBe(-(s.cols.posY[0] as number));
    expect(n.soil.passable(0, 20, (s.cols.posY[0] as number) >> 8)).toBe(true);
  });

  it('range tests: an ant near the entrance on the surface, near the portal in the nest', () => {
    expect(t.nearEntrance(0, 300 * CM + radius, 400 * CM, radius)).toBe(true);
    expect(t.nearEntrance(0, 300 * CM + radius + 1, 400 * CM, radius)).toBe(false);
    expect(t.nearPortal(0, px, radius, radius)).toBe(true);
    expect(t.nearPortal(0, px, radius + 1, radius)).toBe(false);
  });

  it('the layered spatial hash sees the ant on the right layer after each crossing', () => {
    const s = ants();
    s.cols.flags[0] = Flag.ALIVE;
    const hash = new LayeredSpatialHash(t.hashLayers(1000 * CM, 1000 * CM), 16);
    hash.rebuild(s.cols, 1, true);
    expect(hash.countAt(0, 300 * CM, 400 * CM)).toBe(1);
    t.crossToNest(0, s.cols, 0, radius);
    hash.rebuild(s.cols, 1, true);
    expect(hash.countAt(0, 300 * CM, 400 * CM)).toBe(0);
    expect(hash.countAt(2, px, radius)).toBe(1);
    t.crossToSurface(0, s.cols, 0);
    hash.rebuild(s.cols, 1, true);
    expect(hash.countAt(2, px, radius)).toBe(0);
    expect(hash.countAt(0, 300 * CM, 400 * CM)).toBe(1);
  });
});

describe('crossings per entrance (ADR-006 section 5)', () => {
  /** A prebuilt nest with three shafts to a chamber, entrances at cells 10, 50, 90. */
  function threeShafts(): NestTable {
    const w = new WorldTables(1000 * CM, 1000 * CM, 2);
    const t = new NestTable(w, new SoilGrid(1, 128, 64));
    t.add({
      colony: 0,
      active: true,
      sectionW: 128,
      sectionD: 64,
      anchorXPu: 200 * CM,
      anchorYPu: 300 * CM,
      axisBam: 0,
      middenXPu: 0,
      middenYPu: 0,
    });
    t.soil.beginSection(0, 128, 64);
    t.soil.fillMaterial(0, Material.TOPSOIL);
    for (const x of [10, 50, 90]) t.soil.carve(0, x, 0, 1, 10, 0);
    t.soil.carve(0, 5, 10, 90, 6, 0);
    t.registerEntrance(0, 10, EntranceFlag.OPEN | EntranceFlag.MAIN);
    t.registerEntrance(0, 50, EntranceFlag.OPEN);
    t.registerEntrance(0, 90, EntranceFlag.OPEN);
    t.rebuildDerived(0);
    return t;
  }

  it('maps entrance cells to surface points along the section axis', () => {
    const t = threeShafts();
    const w = t.world;
    expect([w.entranceX[0], w.entranceY[0]]).toEqual([200 * CM + 10 * CM + CM / 2, 300 * CM]);
    expect([w.entranceX[2], w.entranceY[2]]).toEqual([200 * CM + 90 * CM + CM / 2, 300 * CM]);
    // a quarter turn: the section runs south
    t.axis[0] = 16_384;
    const p = new Int32Array(2);
    t.surfacePoint(0, 10 * CM, p);
    expect(p[0]).toBe(200 * CM);
    expect(p[1]).toBe(300 * CM + 10 * CM);
  });

  it('a returning ant enters by the open entrance nearest to it', () => {
    const t = threeShafts();
    const s = ants();
    s.cols.posX[0] = 200 * CM + 88 * CM;
    s.cols.posY[0] = 300 * CM + 4;
    t.crossToNest(0, s.cols, 0, 2 * CM);
    expect(s.cols.posX[0]).toBe(90 * CM + CM / 2);
    // ... and leaves by the one nearest to where it stands in the nest
    s.cols.posX[0] = 52 * CM;
    s.cols.posY[0] = 3 * CM;
    t.crossToSurface(0, s.cols, 0);
    expect(s.cols.posX[0]).toBe(200 * CM + 50 * CM + CM / 2);
    expect(s.cols.layer[0]).toBe(0);
  });

  it('a sealed entrance does not link the layers; with none open the crossing is refused', () => {
    const t = threeShafts();
    t.world.entranceFlags[2] = EntranceFlag.SEALED;
    const s = ants();
    s.cols.posX[0] = 200 * CM + 88 * CM;
    s.cols.posY[0] = 300 * CM;
    t.crossToNest(0, s.cols, 0, 2 * CM);
    expect(s.cols.posX[0]).toBe(50 * CM + CM / 2); // the next open one
    expect(t.openEntrances(0)).toBe(2);
    t.world.entranceFlags[0] = 0;
    t.world.entranceFlags[1] = 0;
    s.cols.layer[0] = 0;
    s.cols.posX[0] = 5;
    expect(t.crossToNest(0, s.cols, 0, 2 * CM)).toBe(false);
    expect(s.cols.posX[0]).toBe(5);
    expect(t.nearEntrance(0, 200 * CM + 10 * CM, 300 * CM, 100)).toBe(false);
    expect(t.nearPortal(0, 10 * CM + 128, 0, 100)).toBe(false);
  });

  it('a nest has at most 4 entrances', () => {
    const t = threeShafts();
    t.registerEntrance(0, 20, EntranceFlag.OPEN);
    expect(() => t.registerEntrance(0, 30, EntranceFlag.OPEN)).toThrow(/at most 4/);
  });
});

describe('swept cell movement (ADR-006 section 6.1)', () => {
  const t = table();
  addLegacyNest(t, chamber());
  const sweep = (x0: number, y0: number, x1: number, y1: number, h: number) => {
    const p = new Int32Array([x0, y0, x1, y1, h]);
    t.sweep(0, p);
    return [p[2], p[3], p[4]];
  };

  it('stops at the chamber wall and reflects the heading as the M1 clamp did', () => {
    expect(sweep(100, 10 * CM, -5, 10 * CM, 40_000)).toEqual([
      0,
      10 * CM,
      (32_768 - 40_000) & 0xffff,
    ]);
    expect(sweep(10 * CM, 20 * CM - 2, 10 * CM, 20 * CM + 3, 16_384)).toEqual([
      10 * CM,
      20 * CM - 1,
      (65_536 - 16_384) & 0xffff,
    ]);
    expect(sweep(40 * CM - 3, 5 * CM, 40 * CM + 9, 5 * CM, 100)).toEqual([
      40 * CM - 1,
      5 * CM,
      (32_768 - 100) & 0xffff,
    ]);
    // the ground line: the headroom above is not walkable
    expect(sweep(10 * CM, 2, 10 * CM, -7, 49_152)[1]).toBe(0);
  });

  it('leaves a free step alone', () => {
    expect(sweep(5 * CM, 5 * CM, 5 * CM + 30, 5 * CM - 20, 123)).toEqual([
      5 * CM + 30,
      5 * CM - 20,
      123,
    ]);
    expect(sweep(5 * CM, 5 * CM, 7 * CM + 30, 6 * CM + 20, 123)).toEqual([
      7 * CM + 30,
      6 * CM + 20,
      123,
    ]);
  });

  it('slides along a wall: the blocked axis stops, the other goes on', () => {
    const [x, y, h] = sweep(40 * CM - 20, 5 * CM, 40 * CM + 100, 5 * CM + 60, 8_000);
    expect(x).toBe(40 * CM - 1);
    expect(y).toBe(5 * CM + 60);
    expect(h).toBe((32_768 - 8_000) & 0xffff);
  });

  it('reflects both axes at a corner', () => {
    const [x, y, h] = sweep(40 * CM - 10, 20 * CM - 10, 40 * CM + 20, 20 * CM + 20, 5_000);
    expect([x, y]).toEqual([40 * CM - 1, 20 * CM - 1]);
    expect(h).toBe((65_536 - ((32_768 - 5_000) & 0xffff)) & 0xffff);
  });

  it('a step of several cells cannot pass a thin wall', () => {
    const g = new SoilGrid(1, 64, 64);
    const n = new NestTable(world(), g);
    n.add({
      colony: 0, active: true, sectionW: 64, sectionD: 64,
      anchorXPu: 0, anchorYPu: 0, axisBam: 0, middenXPu: 0, middenYPu: 0,
    }); // prettier-ignore
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    g.carve(0, 2, 2, 10, 10, 0);
    g.carve(0, 13, 2, 10, 10, 0); // a 1-cell wall at column 12
    const p = new Int32Array([10 * CM, 5 * CM, 14 * CM, 5 * CM, 0]);
    n.sweep(0, p);
    expect(p[2]).toBe(12 * CM - 1);
    expect(p[4]).toBe(32_768);
  });

  it('an ant buried in a solid cell may move out of it', () => {
    expect(sweep(45 * CM, 5 * CM, 38 * CM, 5 * CM, 7)).toEqual([38 * CM, 5 * CM, 7]);
  });

  it('never ends in a solid cell, and equals the target when the segment is clear (random sections)', () => {
    let seed = 12345;
    const rnd = (n: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % n;
    };
    const g = new SoilGrid(1, 64, 64);
    const n = new NestTable(world(), g);
    n.add({
      colony: 0, active: true, sectionW: 64, sectionD: 64,
      anchorXPu: 0, anchorYPu: 0, axisBam: 0, middenXPu: 0, middenYPu: 0,
    }); // prettier-ignore
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    for (let k = 0; k < 30; k++) g.carve(0, rnd(50), rnd(50), 2 + rnd(12), 2 + rnd(12), 0);
    const air: number[] = [];
    for (let cy = 0; cy < 64; cy++)
      for (let cx = 0; cx < 64; cx++) if (g.passable(0, cx, cy)) air.push(cx, cy);
    expect(air.length).toBeGreaterThan(200);
    let clear = 0;
    for (let k = 0; k < 6000; k++) {
      const a = rnd(air.length / 2) * 2;
      const x0 = (air[a] as number) * CM + rnd(CM);
      const y0 = (air[a + 1] as number) * CM + rnd(CM);
      const r = 3 * CM;
      const x1 = x0 + rnd(2 * r + 1) - r;
      const y1 = y0 + rnd(2 * r + 1) - r;
      const p = new Int32Array([x0, y0, x1, y1, 1000]);
      n.sweep(0, p);
      expect(g.passable(0, (p[2] as number) >> 8, (p[3] as number) >> 8), `${k}`).toBe(true);
      // oracle: sample the segment every 1/256; if every sample is in air nothing may block it
      let blocked = false;
      for (let u = 0; u <= 256 && !blocked; u++) {
        const sx = x0 + Math.trunc(((x1 - x0) * u) / 256);
        const sy = y0 + Math.trunc(((y1 - y0) * u) / 256);
        if (!g.passable(0, sx >> 8, sy >> 8)) blocked = true;
      }
      if (!blocked) {
        // the exact rule walks an L through the corner cell; compare only when that cell is air
        const cornerAir = g.passable(0, x1 >> 8, y0 >> 8) || g.passable(0, x0 >> 8, y1 >> 8);
        if (cornerAir) {
          clear++;
          expect([p[2], p[3], p[4]], `${k}`).toEqual([x1, y1, 1000]);
        }
      }
    }
    expect(clear).toBeGreaterThan(500);
  });
});

describe('derived tag boxes equal a rebuild from the planes', () => {
  it('after random edits and commits (derived-equals-rebuild scaffold, ADR-006 section 12)', () => {
    let seed = 99;
    const rnd = (n: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % n;
    };
    const t = table(1);
    addLegacyNest(t, chamber());
    const g = t.soil;
    const brute = (): number[] => {
      const tags = Array.from({ length: 16 }, () => ({ n: 0, x0: 0, y0: 0, x1: 0, y1: 0 }));
      let air = 0;
      let ax0 = 1 << 30;
      let ay0 = 1 << 30;
      let ax1 = -1;
      let ay1 = -1;
      for (let cy = 0; cy < g.depth(0); cy++)
        for (let cx = 0; cx < g.width(0); cx++) {
          if (g.getSoil(0, cx, cy) !== 0) continue;
          air++;
          ax0 = Math.min(ax0, cx);
          ay0 = Math.min(ay0, cy);
          ax1 = Math.max(ax1, cx);
          ay1 = Math.max(ay1, cy);
          const tg = tags[tagOf(g.getMark(0, cx, cy))]!;
          if (tg.n === 0) Object.assign(tg, { x0: cx, y0: cy, x1: cx, y1: cy });
          else
            Object.assign(tg, {
              x0: Math.min(tg.x0, cx),
              y0: Math.min(tg.y0, cy),
              x1: Math.max(tg.x1, cx),
              y1: Math.max(tg.y1, cy),
            });
          tg.n++;
        }
      // the air cells in scan order, then grouped by tag (scan order inside a tag)
      const airCells: number[] = [];
      const byTag: number[][] = Array.from({ length: 16 }, () => []);
      for (let cy = 0; cy < g.depth(0); cy++)
        for (let cx = 0; cx < g.width(0); cx++) {
          if (g.getSoil(0, cx, cy) !== 0) continue;
          airCells.push((cy << 16) | cx);
          byTag[tagOf(g.getMark(0, cx, cy))]!.push((cy << 16) | cx);
        }
      const centres = tags.map((tg, t) => {
        if (tg.n === 0) return [0, 0];
        const px = ((tg.x0 + tg.x1 + 1) * 256) >> 1;
        const py = ((tg.y0 + tg.y1 + 1) * 256) >> 1;
        if (g.getSoil(0, px >> 8, py >> 8) === 0 && tagOf(g.getMark(0, px >> 8, py >> 8)) === t)
          return [px, py];
        let best = -1;
        let bx = 0;
        let by = 0;
        for (const cell of byTag[t]!) {
          const cx = (cell & 0xffff) * 256 + 128;
          const cy = (cell >> 16) * 256 + 128;
          const d = (cx - px) * (cx - px) + (cy - py) * (cy - py);
          if (best < 0 || d < best) {
            best = d;
            bx = cx;
            by = cy;
          }
        }
        return [bx, by];
      });
      return [
        air,
        ax0,
        ay0,
        ax1,
        ay1,
        ...tags.flatMap((x, t) => [x.n, x.x0, x.y0, x.x1, x.y1, ...(centres[t] as number[])]),
        ...airCells,
        ...byTag.flat(),
      ];
    };
    for (let round = 0; round < 60; round++) {
      for (let k = 0; k < 1 + rnd(20); k++) {
        const cx = rnd(90);
        const cy = rnd(40);
        if (rnd(2) === 0) g.setSoil(0, cx, cy, rnd(3) === 0 ? soilByte(Material.CLAY, 8) : 0);
        else g.setMark(0, cx, cy, markByte(rnd(12), 0));
      }
      expect(g.topologyPending).toBe(true);
      g.commitTopology();
      expect(g.topologyPending).toBe(false);
      expect(t.derivedWords(0)).toEqual(brute());
    }
  });
});

describe('NESTS hash and save section', () => {
  const build = (mutate: (t: NestTable) => void = () => {}): NestTable => {
    const t = table();
    addLegacyNest(t, chamber());
    addLegacyNest(t, chamber({ colony: 1, entrance: 1 }));
    mutate(t);
    return t;
  };
  const hashOf = (mutate: (t: NestTable) => void): string => {
    const t = build(mutate);
    const sec = nestsSection(t);
    const h = new StateHasher();
    h.word(sec.tag);
    h.word(sec.wordCount({} as never));
    sec.write(h, {} as never);
    expect(h.wordCount).toBe(2 + sec.wordCount({} as never));
    const l = h.lanes();
    return `${l[0]}:${l[1]}`;
  };

  it('has tag 6 and a fixed word count per nest', () => {
    const t = table();
    addLegacyNest(t, chamber());
    const sec = nestsSection(t);
    expect(sec.tag).toBe(6);
    expect(sec.wordCount({} as never)).toBe(1 + NEST_HASH_WORDS);
  });

  it('covers every per-row scalar, the entrance list, midden and both stores (Amount64 low and high word)', () => {
    const base = hashOf(() => {});
    const changes: [string, (t: NestTable) => void][] = [
      ['colony', (t) => void (t.colony[1] = 3)],
      ['active', (t) => void (t.active[1] = 0)],
      ['foundedTick', (t) => void (t.foundedTick[0] = 7)],
      ['state', (t) => void (t.state[1] = 2)],
      ['sectionW', (t) => void (t.sectionW[0] = (t.sectionW[0] as number) + 1)],
      ['sectionD', (t) => void (t.sectionD[1] = (t.sectionD[1] as number) + 1)],
      ['anchorX', (t) => void (t.anchorX[0] = 1)],
      ['anchorY', (t) => void (t.anchorY[1] = 1)],
      ['axis', (t) => void (t.axis[0] = 1)],
      ['groundwaterY', (t) => void (t.groundwaterY[1] = -5)],
      ['entranceList 0', (t) => void (t.entranceList[0] = 9)],
      ['entranceList 4', (t) => void (t.entranceList[4 + 1] = 9)],
      ['cellsDug', (t) => void (t.cellsDug[0] = 1)],
      ['grainsToMound', (t) => void (t.grainsToMound[1] = 1)],
      ['collapses', (t) => void (t.collapses[0] = 1)],
      ['cellsCollapsed', (t) => void (t.cellsCollapsed[1] = 1)],
      ['middenX', (t) => void (t.middenX[0] = 1)],
      ['middenY', (t) => void (t.middenY[1] = 1)],
      ['sugar low', (t) => void (t.storeSugar[0] = 1)],
      ['sugar high', (t) => void (t.storeSugar[1] = 4_294_967_296)],
      ['prey low', (t) => void (t.storePrey[1] = 1)],
      ['prey high', (t) => void (t.storePrey[0] = 8_589_934_592)],
    ];
    for (const [name, f] of changes) expect(hashOf(f), name).not.toBe(base);
  });

  it('is empty-safe: no nests hashes only the count', () => {
    expect(nestsSection(table()).wordCount({} as never)).toBe(1);
  });

  it('write then read restores every hashed row', () => {
    const src = build((t) => {
      t.storeSugar[0] = 8_589_934_592 + 3;
      t.foundedTick[1] = 99;
      t.cellsDug[0] = 12;
      t.groundwaterY[1] = -300;
      t.state[0] = 2;
    });
    const words: number[] = [];
    const sec = nestsSection(src);
    sec.write({ word: (v) => void words.push(v >>> 0), bytes: () => {} }, {} as never);
    const dst = table();
    let at = 0;
    nestsSection(dst).read({ word: () => words[at++] as number, bytes: () => {} }, {} as never);
    expect(at).toBe(words.length);
    const again: number[] = [];
    nestsSection(dst).write(
      { word: (v) => void again.push(v >>> 0), bytes: () => {} },
      {} as never,
    );
    expect(again).toEqual(words);
    expect(dst.count).toBe(2);
    expect(dst.storeSugar[0]).toBe(8_589_934_592 + 3);
    expect(dst.entrance[1]).toBe(1); // the derived main entrance is rebuilt from the list
  });
});
