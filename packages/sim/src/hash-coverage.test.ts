/**
 * Every part of the state that the sim carries must be in the state hash: perturbing it must
 * change the hash. (A mutation that drops a column or a table field from the hash would
 * otherwise only be caught by the golden replay.) Scratch columns must not be in it.
 */
import { describe, expect, it } from 'vitest';
import { PheromoneType } from '@formicarium/protocol';
import { createScenarioSim, type Colony } from './scenario.ts';
import { hex16 } from './hash.ts';
import { decisionDraw } from './ants.ts';
import { SystemId, rand, systemKey } from './rng.ts';
import { ANT_COLUMNS } from './store.ts';

function colony(): Colony {
  const c = createScenarioSim({ seed: 3, scenario: 'two-sources', antCount: 40 });
  c.sim.run(120); // ants out, trails laid, pending deposits queued
  return c;
}
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

describe('state hash coverage', () => {
  it('has ants, trails and queued deposits to perturb', () => {
    const c = colony();
    expect(c.sim.world.ants.hwm).toBe(40);
    expect(c.fields.chunkCount).toBeGreaterThan(0);
  });

  it('every hashed entity column changes the hash at its first and last byte', () => {
    const c = colony();
    const store = c.sim.world.ants;
    const base = hashOf(c);
    const hashed = store.columns.filter((col) => col.hashed);
    expect(hashed.map((col) => col.name)).toEqual(
      ANT_COLUMNS.filter((col) => !('scratch' in col)).map((col) => col.name),
    );
    for (const col of hashed) {
      const first = col.offset;
      const last = col.offset + store.hwm * col.slotBytes - 1;
      for (const at of [first, last]) {
        const was = store.u8[at] as number;
        store.u8[at] = was ^ 0x5a;
        expect(hashOf(c), `${col.name} byte ${at}`).not.toBe(base);
        store.u8[at] = was;
      }
    }
    expect(hashOf(c)).toBe(base);
  });

  it('a scratch column is not hashed', () => {
    const c = colony();
    const store = c.sim.world.ants;
    const base = hashOf(c);
    const scratch = store.columns.filter((col) => !col.hashed);
    expect(scratch.length).toBeGreaterThan(0);
    for (const col of scratch) store.u8[col.offset] = (store.u8[col.offset] as number) ^ 0xff;
    expect(hashOf(c)).toBe(base);
  });

  it('header words change the hash: speed detail, focus rectangle, next tick', () => {
    const c = colony();
    const base = hashOf(c);
    const w = c.sim.world;
    const flip = <T>(get: () => T, set: (v: T) => void, v: T) => {
      const was = get();
      set(v);
      expect(hashOf(c)).not.toBe(base);
      set(was);
    };
    flip(
      () => w.reducedDetail,
      (v) => void (w.reducedDetail = v),
      true,
    );
    flip(
      () => w.focus.layer,
      (v) => void (w.focus.layer = v),
      3,
    );
    flip(
      () => w.focus.cx0,
      (v) => void (w.focus.cx0 = v),
      5,
    );
    flip(
      () => w.focus.cy0,
      (v) => void (w.focus.cy0 = v),
      5,
    );
    flip(
      () => w.focus.cx1,
      (v) => void (w.focus.cx1 = v),
      5,
    );
    flip(
      () => w.focus.cy1,
      (v) => void (w.focus.cy1 = v),
      5,
    );
    expect(hashOf(c)).toBe(base);
    c.sim.step();
    expect(hashOf(c)).not.toBe(base);
  });

  it('every food pile, entrance, extent and statistic field changes the hash', () => {
    const c = colony();
    const t = c.tables;
    const base = hashOf(c);
    const arrays: [string, { [i: number]: number }][] = [
      ['pileX', t.pileX], ['pileY', t.pileY], ['pileLayer', t.pileLayer],
      ['pileRadiusPu', t.pileRadiusPu], ['pileAmount', t.pileAmount],
      ['pileQualityQ8', t.pileQualityQ8], ['entranceX', t.entranceX],
      ['entranceY', t.entranceY], ['entranceLayer', t.entranceLayer],
      ['entranceColony', t.entranceColony], ['foodDelivered', c.stats.foodDelivered],
    ]; // prettier-ignore
    for (const [name, arr] of arrays) {
      for (const i of name.startsWith('pile') ? [0, t.pileCount - 1] : [0]) {
        const was = arr[i] as number;
        arr[i] = (was + 1) & 0x7f;
        expect(hashOf(c), `${name}[${i}]`).not.toBe(base);
        arr[i] = was;
      }
    }
    const m = t as unknown as {
      widthPu: number;
      heightPu: number;
      pileCount: number;
      entranceCount: number;
    };
    for (const k of ['widthPu', 'heightPu'] as const) {
      const was = m[k];
      m[k] = was + 1;
      expect(hashOf(c), k).not.toBe(base);
      m[k] = was;
    }
    expect(hashOf(c)).toBe(base);
  });

  it('field state changes the hash: cell data, chunk time, drops and queued deposits', () => {
    const c = colony();
    const base = hashOf(c);
    const f = c.fields;
    f.queueDeposit(f.fieldIndex(0, PheromoneType.NoEntry), 100_000, 100_000, 0.5, c.sim.nextTick);
    const queued = hashOf(c);
    expect(queued).not.toBe(base); // a queued deposit is state
    f.deposit(0, PheromoneType.NoEntry, 100_000, 100_000, 2, c.sim.nextTick);
    const deposited = hashOf(c);
    expect(deposited).not.toBe(queued); // chunk data and chunk count
    f.deposit(0, PheromoneType.NoEntry, 100_512, 100_000, 2, c.sim.nextTick);
    expect(hashOf(c)).not.toBe(deposited); // another cell in the same chunk
    const before = hashOf(c);
    f.droppedDeposits++;
    expect(hashOf(c)).not.toBe(before);
  });
});

describe('ant decision draws', () => {
  it('the inlined draw equals rand() with the decision key for draws 0 and 1', () => {
    const key = systemKey(SystemId.DECISION, 0);
    const out = new Uint32Array(2);
    for (const seed of [0, 1, 7, 0xdeadbeef, 0xffffffff]) {
      for (const tick of [0, 1, 99, 100, 3000, 0xffffff]) {
        for (const id of [0, 1, 17, 1023, 3 * 262_144 + 5]) {
          decisionDraw(seed, key, tick, id, out);
          expect(out[0]).toBe(rand(seed, key, tick, id, 0));
          expect(out[1]).toBe(rand(seed, key, tick, id, 1));
        }
      }
    }
  });
});

describe('living scenario hash coverage (ADR-008 section j)', () => {
  const living = (): Colony => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    c.sim.run(5);
    return c;
  };

  it('every hashed entity column of a living colony changes the hash, including 37 and 38', () => {
    const c = living();
    const store = c.sim.world.ants;
    const base = hashOf(c);
    expect(store.hwm).toBeGreaterThan(30);
    for (const col of store.columns.filter((x) => x.hashed)) {
      for (const at of [col.offset, col.offset + store.hwm * col.slotBytes - 1]) {
        const was = store.u8[at] as number;
        store.u8[at] = was ^ 0x5a;
        expect(hashOf(c), `${col.name} byte ${at}`).not.toBe(base);
        store.u8[at] = was;
      }
    }
    expect(hashOf(c)).toBe(base);
  });

  it('every nest, pile (format 2) and event field changes the hash', () => {
    const c = living();
    const n = c.nests;
    const t = c.tables;
    const base = hashOf(c);
    const arrays: [string, { [i: number]: number }][] = [
      ['layer', n.layer], ['colony', n.colony], ['active', n.active],
      ['foundedTick', n.foundedTick], ['state', n.state], ['sectionW', n.sectionW],
      ['sectionD', n.sectionD], ['anchorX', n.anchorX], ['anchorY', n.anchorY], ['axis', n.axis],
      ['groundwaterY', n.groundwaterY], ['entranceList', n.entranceList],
      ['cellsDug', n.cellsDug], ['grainsToMound', n.grainsToMound], ['collapses', n.collapses],
      ['cellsCollapsed', n.cellsCollapsed], ['entranceNest', t.entranceNest],
      ['entranceCellX', t.entranceCellX], ['entranceFlags', t.entranceFlags],
      ['entranceMound', t.entranceMound],
      ['middenX', n.middenX], ['middenY', n.middenY], ['storeSugar', n.storeSugar],
      ['storePrey', n.storePrey], ['pileStock', t.pileStock], ['pileCap', t.pileCap],
      ['pileNutrient', t.pileNutrient], ['pileFood', t.pileFood], ['pileRenewQ8', t.pileRenewQ8],
    ]; // prettier-ignore
    for (const [name, arr] of arrays) {
      const was = arr[0] as number;
      arr[0] = was + 1;
      expect(hashOf(c), name).not.toBe(base);
      arr[0] = was;
    }
    const hi = n.storeSugar[0] as number;
    n.storeSugar[0] = hi + 4_294_967_296; // only the high word of the Amount64 differs
    expect(hashOf(c)).not.toBe(base);
    n.storeSugar[0] = hi;
    c.events!.next = 1;
    expect(hashOf(c)).not.toBe(base);
    c.events!.next = 0;
    expect(hashOf(c)).toBe(base);
  });

  it('both soil planes are hashed from the first headroom byte to the last soil row', () => {
    const c = living();
    const g = c.nests.soil;
    const base = hashOf(c);
    const last = g.hashedBytes(0) - 1;
    for (const plane of [g.soil(0), g.mark(0)])
      for (const at of [0, g.index(5, 0), last]) {
        const was = plane[at] as number;
        plane[at] = was ^ 0x5a;
        expect(hashOf(c), `byte ${at}`).not.toBe(base);
        plane[at] = was;
      }
    expect(hashOf(c)).toBe(base);
    // below the logical section nothing is hashed
    g.soil(0)[g.hashedBytes(0) + 5] = 0xff;
    expect(hashOf(c)).toBe(base);
  });

  it('the layered spatial hash, tag boxes and legacy rectangles are derived: not in the hash', () => {
    const c = living();
    const base0 = hashOf(c);
    const n = c.nests;
    for (const arr of [
      n.entrance,
      n.widthPu,
      n.heightPu,
      n.portalX,
      n.portalY,
      n.zoneCount,
      n.zoneKind,
      n.zoneX0,
    ])
      arr[0] = (arr[0] as number) + 1;
    expect(hashOf(c)).toBe(base0);
    for (const arr of [
      n.entrance,
      n.widthPu,
      n.heightPu,
      n.portalX,
      n.portalY,
      n.zoneCount,
      n.zoneKind,
      n.zoneX0,
    ])
      arr[0] = (arr[0] as number) - 1;
    c.hash.counts[0] = 99;
    c.hash.entries[0] = 7;
    expect(hashOf(c)).toBe(base0);
  });
});
