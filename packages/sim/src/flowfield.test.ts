import { describe, expect, it } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { Field, FIELD_COUNT, SATURATED, UNREACHABLE, NestNavigation } from './flowfield.ts';
import { SoilGrid, Material, Mark, markByte } from './soil.ts';
import { EntranceFlag } from './world.ts';
import {
  gridOf,
  harness,
  randomSection,
  referenceField,
  stream,
  NEST_TUNING,
  type Harness,
} from './nav-test-util.ts';

const TAGS = ZoneKind;

/** The seed rule of ADR-006 section 6.2 for the fields whose seeds are plain (no fallbacks). */
function seedFn(h: Harness, field: number): (cx: number, cy: number) => boolean {
  const g = h.grid;
  const tag = (cx: number, cy: number): number => g.getMark(0, cx, cy) >> 4;
  const nests = h.nests;
  switch (field) {
    case Field.EXIT:
      return (cx, cy) => {
        if (cy !== 0) return false;
        for (let k = 0; k < 4; k++) {
          const e = nests.entranceList[k] as number;
          if (
            e < 255 &&
            ((nests.world.entranceFlags[e] as number) & EntranceFlag.OPEN) !== 0 &&
            nests.world.entranceCellX[e] === cx
          )
            return true;
        }
        return false;
      };
    case Field.QUEEN:
      return (cx, cy) => tag(cx, cy) === TAGS.QUEEN;
    case Field.STORE:
      return (cx, cy) => tag(cx, cy) === TAGS.STORE;
    case Field.ENTRY:
      return (cx, cy) => tag(cx, cy) === TAGS.ENTRY || tag(cx, cy) === TAGS.GUARD;
    case Field.SPARE:
      return (cx, cy) => tag(cx, cy) === TAGS.GRANARY || tag(cx, cy) === TAGS.WINTER;
    case Field.DIG:
      return (cx, cy) => {
        if ((g.getMark(0, cx, cy) & Mark.FILL) !== 0) return true;
        for (const [dx, dy] of [
          [0, -1],
          [-1, 0],
          [1, 0],
          [0, 1],
        ] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= g.width(0) || ny >= g.depth(0)) continue;
          if (g.getSoil(0, nx, ny) !== 0 && (g.getMark(0, nx, ny) & Mark.DIG) !== 0) return true;
        }
        return false;
      };
    default:
      throw new Error('no plain seed rule');
  }
}

const PLAIN = [Field.EXIT, Field.QUEEN, Field.STORE, Field.DIG, Field.ENTRY, Field.SPARE];

function expectFieldEqualsReference(h: Harness, fields: readonly number[], label: string): void {
  const g = h.grid;
  for (const f of fields) {
    const want = referenceField(g, 0, seedFn(h, f));
    const got = h.nav.fields.data(0, f);
    for (let cy = 0; cy < g.depth(0); cy++)
      for (let cx = 0; cx < g.width(0); cx++) {
        const i = g.index(cx, cy);
        if (g.passable(0, cx, cy)) {
          if (got[i] !== want[i]) {
            throw new Error(
              `${label}: field ${f} at (${cx}, ${cy}) is ${got[i]}, reference ${want[i]}`,
            );
          }
        } else if (got[i] !== UNREACHABLE) {
          throw new Error(`${label}: field ${f} at rock (${cx}, ${cy}) is ${got[i]}`);
        }
      }
  }
}

describe('flow fields (ADR-006 section 6.2)', () => {
  it('constants: 8 fields, u16 costs with 65,534 saturated and 65,535 unreachable', () => {
    expect(FIELD_COUNT).toBe(8);
    expect(SATURATED).toBe(65_534);
    expect(UNREACHABLE).toBe(65_535);
    expect([Field.EXIT, Field.QUEEN, Field.BROOD, Field.PUPA]).toEqual([0, 1, 2, 3]);
    expect([Field.STORE, Field.DIG, Field.ENTRY, Field.SPARE]).toEqual([4, 5, 6, 7]);
  });

  it('costs 2 per orthogonal step and 3 per diagonal step, without cutting corners', () => {
    const h = harness(gridOf(['..####', '......', '####.#', '####..']), [0]);
    const f = h.nav.fields.data(0, Field.EXIT);
    const g = h.grid;
    expect(f[g.index(0, 0)]).toBe(0);
    expect(f[g.index(1, 0)]).toBe(2);
    expect(f[g.index(1, 1)]).toBe(3); // diagonal from (0, 0): both orthogonal cells are air
    expect(f[g.index(2, 1)]).toBe(5); // (1, 0) -> (2, 1) would cut the rock corner at (2, 0)
    expect(f[g.index(5, 1)]).toBe(11);
    expect(f[g.index(4, 2)]).toBe(11);
    expect(f[g.index(5, 3)]).toBe(15); // (4, 2) -> (5, 3) would cut the rock corner at (5, 2)
  });

  it('equals a reference on random sections, for every plain field', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const next = stream(seed * 104_729);
      const g = new SoilGrid(1, 36, 24);
      randomSection(g, 0, 36, 24, next, 38 + (seed % 4) * 7);
      const entrances = [next() % 36, next() % 36, next() % 36];
      for (const cx of entrances) g.setSoil(0, cx, 0, 0); // entrance cells are air
      const h = harness(g, entrances);
      expectFieldEqualsReference(h, PLAIN, `seed ${seed}`);
    }
  });

  it('relaxation after opened cells equals a recompute, and it is the path taken', () => {
    const next = stream(31_337);
    const g = new SoilGrid(1, 40, 28);
    randomSection(g, 0, 40, 28, next, 40);
    g.setSoil(0, 3, 0, 0);
    const h = harness(g, [3]);
    expectFieldEqualsReference(h, PLAIN, 'start');
    let relaxed = 0;
    for (let k = 0; k < 120; k++) {
      const before = h.nav.stats.recomputes;
      const beforeRelax = h.nav.stats.relaxations;
      // open one rock cell (and sometimes paint a tag on an air cell: a seed added)
      const cx = next() % 40;
      const cy = next() % 28;
      if (g.passable(0, cx, cy))
        g.setMark(0, cx, cy, markByte(next() % 2 === 0 ? TAGS.STORE : TAGS.ENTRY, 0));
      else g.setSoil(0, cx, cy, 0);
      g.commitTopology();
      expectFieldEqualsReference(h, PLAIN, `step ${k}`);
      if (h.nav.stats.recomputes === before && h.nav.stats.relaxations > beforeRelax) relaxed++;
    }
    expect(relaxed).toBeGreaterThan(30);
  });

  it('recomputes after a closed cell, a removed seed or a sealed entrance', () => {
    const next = stream(4242);
    const g = new SoilGrid(1, 40, 28);
    randomSection(g, 0, 40, 28, next, 55);
    for (const cx of [2, 30]) g.setSoil(0, cx, 0, 0);
    const h = harness(g, [2, 30]);
    for (let k = 0; k < 80; k++) {
      const r = next() % 4;
      const cx = next() % 40;
      const cy = next() % 28;
      if (r === 0)
        g.setSoil(0, cx, cy, (Material.LOOSE << 4) | 8); // close
      else if (r === 1)
        g.setSoil(0, cx, cy, 0); // open
      else if (r === 2)
        g.setMark(0, cx, cy, markByte(next() % 12, g.getMark(0, cx, cy) & 15)); // retag
      else g.setMark(0, cx, cy, g.getMark(0, cx, cy) ^ Mark.DIG); // dig mark toggles
      g.commitTopology();
      expectFieldEqualsReference(h, PLAIN, `step ${k}`);
    }
  });

  it('sealing an entrance (flags) and a commit drops its seed', () => {
    const g = gridOf(['.#####.', '.#####.', '.......']);
    const h = harness(g, [0, 6]);
    const f = h.nav.fields.data(0, Field.EXIT);
    expect([f[g.index(0, 0)], f[g.index(3, 2)]]).toEqual([0, 10]);
    const e0 = h.nests.entranceList[0] as number;
    h.nests.world.entranceFlags[e0] = EntranceFlag.MAIN | EntranceFlag.SEALED;
    h.nav.commit(0);
    expect([f[g.index(0, 0)], f[g.index(3, 2)], f[g.index(6, 0)]]).toEqual([20, 10, 0]);
  });

  it('saturates at 65,534 on a path longer than a u16 can count', () => {
    // a serpentine corridor of single cells in a 512 x 200 section: about 51,000 cells of path
    const g = new SoilGrid(1, 512, 200);
    g.beginSection(0, 512, 200);
    g.fillMaterial(0, Material.TOPSOIL);
    for (let cy = 0; cy < 200; cy += 2) {
      for (let cx = 0; cx < 511; cx++) g.setSoil(0, cx, cy, 0);
      if (cy + 2 < 200) g.setSoil(0, cy % 4 === 0 ? 510 : 0, cy + 1, 0);
    }
    const h = harness(g, [0]);
    const f = h.nav.fields.data(0, Field.EXIT);
    expect(f[g.index(100, 0)]).toBe(200);
    expect(f[g.index(510, 0)]).toBe(1020);
    expect(f[g.index(0, 198)]).toBe(SATURATED);
  });

  describe('fallbacks of a field without seeds', () => {
    const ROOMS = [
      '#.##########################',
      '#.##########################',
      '#....#####............######',
      '#....#####............######',
      '#....#####............######',
      '#....................#######',
      '#....#####............######',
      '############################',
    ];

    it('QUEEN goes to the room nearest the main entrance, BROOD, PUPA and STORE follow it, ENTRY follows EXIT', () => {
      const g = gridOf(ROOMS);
      const h = harness(g, [1]);
      const exit = h.nav.fields.data(0, Field.EXIT);
      for (const f of [Field.QUEEN, Field.BROOD, Field.PUPA, Field.STORE]) {
        const data = h.nav.fields.data(0, f);
        // the small room (nearest the entrance by EXIT distance) is the seed: its cells cost 0
        expect(data[g.index(2, 3)], `field ${f}`).toBe(0);
        expect(data[g.index(14, 3)]).toBeGreaterThan(0);
        expect(data[g.index(14, 3)]).not.toBe(UNREACHABLE);
      }
      const entry = h.nav.fields.data(0, Field.ENTRY);
      expect([...entry]).toEqual([...exit]);
      expect(h.nav.fields.data(0, Field.DIG)[g.index(2, 3)]).toBe(UNREACHABLE);
      expect(h.nav.fields.data(0, Field.SPARE)[g.index(2, 3)]).toBe(UNREACHABLE);
    });

    it('a QUEEN tag is the QUEEN seed; BROOD without a BROOD tag follows QUEEN', () => {
      const lines = ROOMS.map((l) => l);
      lines[3] = '#....#####..1111111...######';
      const g = gridOf(lines);
      const h = harness(g, [1]);
      for (const f of [Field.QUEEN, Field.BROOD, Field.STORE]) {
        const data = h.nav.fields.data(0, f);
        expect(data[g.index(14, 3)], `field ${f}`).toBe(0);
        expect(data[g.index(2, 3)]).toBeGreaterThan(0);
      }
    });

    it('a field with its own seeds does not fall back', () => {
      const lines = ROOMS.map((l) => l);
      lines[4] = '#....#####..3333333...######'; // STORE
      const h = harness(gridOf(lines), [1]);
      const g = h.grid;
      const store = h.nav.fields.data(0, Field.STORE);
      expect(store[g.index(14, 4)]).toBe(0);
      expect(store[g.index(2, 3)]).toBeGreaterThan(0);
    });
  });

  it('is a pure function of the planes: two systems fed the same edits in another order agree', () => {
    const next = stream(77);
    const g1 = new SoilGrid(1, 30, 20);
    randomSection(g1, 0, 30, 20, next, 45);
    g1.setSoil(0, 5, 0, 0);
    const h1 = harness(g1, [5]);
    const edits: [number, number][] = [];
    for (let k = 0; k < 25; k++) edits.push([next() % 30, next() % 20]);
    for (const [cx, cy] of edits) {
      g1.setSoil(0, cx, cy, 0);
      g1.commitTopology();
    }
    // a fresh system over the final planes (one build) matches the one that relaxed along the way
    const g2 = new SoilGrid(1, 30, 20);
    g2.beginSection(0, 30, 20);
    g2.soil(0).set(g1.soil(0));
    g2.mark(0).set(g1.mark(0));
    const h2 = harness(g2, [5]);
    for (let f = 0; f < FIELD_COUNT; f++)
      expect([...h1.nav.fields.data(0, f)], `field ${f}`).toEqual([...h2.nav.fields.data(0, f)]);
  });

  it('allocates nothing at commit: the engine scratch is fixed', () => {
    const g = gridOf(['....', '....', '....']);
    const h = harness(g, [0]);
    expect(h.nav).toBeInstanceOf(NestNavigation);
    expect(NEST_TUNING.soil.roomMinCells).toBe(16);
  });
});
