import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { StateHasher } from './hash.ts';
import { LayeredSpatialHash } from './spatial-hash.ts';
import { ANT_COLUMNS, ColumnStore, Flag, Kind } from './store.ts';
import { FIRST_NEST_LAYER, MAX_NESTS, NEST_HASH_WORDS, NestTable, nestsSection } from './nest.ts';
import type { NestDef } from './nest.ts';
import { WorldTables } from './world.ts';

const CM = 256;
const BUCKET = 1024;

/** A 40 x 20 cm chamber: queen zone left, brood in the middle, store right, entry at the top. */
function chamber(overrides: Partial<NestDef> = {}): NestDef {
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

describe('NestTable layout', () => {
  it('puts nest n on layer 2 + n, with the portal on the top edge and the midden at an offset', () => {
    const t = new NestTable(world());
    expect(t.add(chamber())).toBe(0);
    expect(t.add(chamber({ colony: 1, entrance: 1 }))).toBe(1);
    expect(t.count).toBe(2);
    expect(FIRST_NEST_LAYER).toBe(2);
    expect([t.layer[0], t.layer[1]]).toEqual([2, 3]);
    expect([t.portalX[0], t.portalY[0]]).toEqual([20 * CM, 0]);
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
    const add = (d: Partial<NestDef>) => () => new NestTable(world()).add(chamber(d));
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

  it('holds at most MAX_NESTS nests', () => {
    const t = new NestTable(world());
    for (let k = 0; k < MAX_NESTS; k++) t.add(chamber());
    expect(() => t.add(chamber())).toThrow(/at most/);
  });
});

describe('zone lookup', () => {
  const t = new NestTable(world());
  t.add(chamber());

  it('answers the zone kind of a point with one grid read (general = 0, outside = -1)', () => {
    expect(t.zoneAt(0, 20 * CM, 2 * CM)).toBe(ZoneKind.ENTRY);
    expect(t.zoneAt(0, 4 * CM, 12 * CM)).toBe(ZoneKind.QUEEN);
    expect(t.zoneAt(0, 16 * CM, 12 * CM)).toBe(ZoneKind.BROOD);
    expect(t.zoneAt(0, 34 * CM, 14 * CM)).toBe(ZoneKind.STORE);
    expect(t.zoneAt(0, 26 * CM, 12 * CM)).toBe(ZoneKind.GENERAL);
    expect(t.zoneAt(0, -1, 0)).toBe(-1);
    expect(t.zoneAt(0, 40 * CM, 0)).toBe(-1);
    expect(t.zoneAt(0, 0, 20 * CM)).toBe(-1);
  });

  it('zone edges are exact at whole centimetres', () => {
    // the QUEEN zone ends at x = 8 cm = 2048 pu
    expect(t.zoneAt(0, 2 * BUCKET - 1, 12 * CM)).toBe(ZoneKind.QUEEN);
    expect(t.zoneAt(0, 2 * BUCKET, 12 * CM)).toBe(ZoneKind.BROOD);
  });

  it('finds the first zone of a kind and its centre; reports a missing kind', () => {
    expect(t.zoneIndexOfKind(0, ZoneKind.STORE)).toBe(3);
    expect(t.zoneIndexOfKind(0, ZoneKind.GUARD)).toBe(-1);
    const out = new Int32Array(2);
    expect(t.zoneCentre(0, ZoneKind.STORE, out)).toBe(true);
    expect([out[0], out[1]]).toEqual([34 * CM, 14 * CM]);
    expect(t.zoneCentre(0, ZoneKind.PUPA, out)).toBe(false);
  });

  it('picks a deterministic point inside a zone from one 32-bit word', () => {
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
    expect(t.pointInZone(0, ZoneKind.GUARD, 5, out)).toBe(false);
  });

  it('picks a deterministic point anywhere in the chamber', () => {
    const out = new Int32Array(2);
    t.pointInChamber(0, 0xffffffff, out);
    expect(out[0]).toBeLessThan(40 * CM);
    expect(out[1]).toBeLessThan(20 * CM);
    t.pointInChamber(0, 0, out);
    expect([out[0], out[1]]).toEqual([0, 0]);
  });

  it('treats PUPA as brood and GUARD as entry when asked for the M1 equivalent', () => {
    const n = new NestTable(world());
    n.add(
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
  const t = new NestTable(world());
  t.add(chamber());
  const radius = 2 * CM;

  it('surface -> nest: lands just below the portal facing down, home vector = portal - position', () => {
    const s = ants();
    t.crossToNest(0, s.cols, 0, radius);
    const c = s.cols;
    expect(c.layer[0]).toBe(2);
    expect([c.posX[0], c.posY[0]]).toEqual([20 * CM, radius]);
    expect(c.heading[0]).toBe(16384);
    expect([c.homeX[0], c.homeY[0]]).toEqual([0, -radius]);
    // the crossing changes where the ant is, not what it is doing or carrying
    expect([c.task[0], c.taskState[0], c.carriedAmount[0], c.colony[0]]).toEqual([2, 4, 77, 0]);
  });

  it('nest -> surface: lands on the entrance with a zero home vector and keeps its heading', () => {
    const s = ants();
    t.crossToNest(0, s.cols, 0, radius);
    s.cols.heading[0] = 777;
    t.crossToSurface(0, s.cols, 0);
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
    const n = new NestTable(world());
    n.add(chamber({ heightPu: CM, zones: [] }));
    const s = ants();
    n.crossToNest(0, s.cols, 0, radius);
    expect(s.cols.posY[0]).toBeLessThan(CM);
    expect(s.cols.homeY[0]).toBe(-(s.cols.posY[0] as number));
  });

  it('range tests: an ant near the entrance on the surface, near the portal in the nest', () => {
    expect(t.nearEntrance(0, 300 * CM + radius, 400 * CM, radius)).toBe(true);
    expect(t.nearEntrance(0, 300 * CM + radius + 1, 400 * CM, radius)).toBe(false);
    expect(t.nearPortal(0, 20 * CM, radius, radius)).toBe(true);
    expect(t.nearPortal(0, 20 * CM, radius + 1, radius)).toBe(false);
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
    expect(hash.countAt(2, 20 * CM, radius)).toBe(1);
    t.crossToSurface(0, s.cols, 0);
    hash.rebuild(s.cols, 1, true);
    expect(hash.countAt(2, 20 * CM, radius)).toBe(0);
    expect(hash.countAt(0, 300 * CM, 400 * CM)).toBe(1);
  });
});

describe('chamber walls', () => {
  const t = new NestTable(world());
  t.add(chamber());
  it('clamps a position into the chamber and reflects the heading as the world edge does', () => {
    const p = new Int32Array(3);
    p[0] = -5;
    p[1] = 10 * CM;
    p[2] = 40_000; // pointing left and down
    t.clampToChamber(0, p);
    expect([p[0], p[1], p[2]]).toEqual([0, 10 * CM, (32_768 - 40_000) & 0xffff]);
    p[0] = 10 * CM;
    p[1] = 20 * CM + 3;
    p[2] = 16_384;
    t.clampToChamber(0, p);
    expect([p[0], p[1], p[2]]).toEqual([10 * CM, 20 * CM - 1, (65_536 - 16_384) & 0xffff]);
    p[0] = 5 * CM;
    p[1] = 5 * CM;
    p[2] = 100;
    t.clampToChamber(0, p);
    expect([p[0], p[1], p[2]]).toEqual([5 * CM, 5 * CM, 100]);
  });
});

describe('NESTS hash section', () => {
  const hashOf = (mutate: (t: NestTable) => void): string => {
    const t = new NestTable(world());
    t.add(chamber());
    t.add(chamber({ colony: 1, entrance: 1 }));
    mutate(t);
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
    const t = new NestTable(world());
    t.add(chamber());
    const sec = nestsSection(t);
    expect(sec.tag).toBe(6);
    expect(sec.wordCount({} as never)).toBe(1 + NEST_HASH_WORDS);
  });

  it('covers geometry, zones, midden and both stores (Amount64, low and high word)', () => {
    const base = hashOf(() => {});
    const changes: [string, (t: NestTable) => void][] = [
      ['colony', (t) => void (t.colony[1] = 3)],
      ['entrance', (t) => void (t.entrance[0] = 1)],
      ['portalX', (t) => void (t.portalX[0] = (t.portalX[0] as number) + 1)],
      ['portalY', (t) => void (t.portalY[1] = 5)],
      ['w', (t) => void (t.widthPu[0] = (t.widthPu[0] as number) + 1)],
      ['h', (t) => void (t.heightPu[1] = (t.heightPu[1] as number) + 1)],
      ['zoneCount', (t) => void (t.zoneCount[0] = 3)],
      ['zoneKind', (t) => void (t.zoneKind[2] = 7)],
      ['zoneX0', (t) => void (t.zoneX0[8 + 1] = 5)],
      ['zoneY0', (t) => void (t.zoneY0[3] = 5)],
      ['zoneX1', (t) => void (t.zoneX1[7] = 5)],
      ['zoneY1', (t) => void (t.zoneY1[8 + 7] = 5)],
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
    const t = new NestTable(world());
    expect(nestsSection(t).wordCount({} as never)).toBe(1);
  });
});
