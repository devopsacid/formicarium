import { describe, expect, it } from 'vitest';
import { TUNING, type Tuning } from '@formicarium/data';
import { PheromoneType, type BrushIntent, type Intent } from '@formicarium/protocol';
import { FieldSet, chunkKey, decodeChunkKey, installFields } from './fields.ts';
import { loadTuning } from './tuning.ts';
import { createSim } from './sim.ts';
import { hex16 } from './hash.ts';
import { recordRun, replayLog } from './replay.ts';

const CM = 256; // pu per cm
const CELL = 512; // pu per 2 cm field cell
const CHUNK = 32_768; // pu per chunk
const FOOD = PheromoneType.FoodTrail;

function tuningWith(patch: (t: Tuning) => void): Tuning {
  const t = JSON.parse(JSON.stringify(TUNING)) as Tuning;
  patch(t);
  return t;
}
/** Evaporation off, floor tiny, no chunk freeing: isolates diffusion. */
const NO_DECAY = tuningWith((t) => {
  for (const f of Object.values(t.fields.types)) {
    f.halfLifeS = 0;
    f.floorUnits = 1e-9;
    f.chunkFreeSumUnits = 0;
  }
});
/** Diffusion off: isolates evaporation. */
const NO_DIFFUSION = tuningWith((t) => {
  for (const f of Object.values(t.fields.types)) f.diffusionD = 0;
});

function make(tuning: Tuning = TUNING, chunks = 8, maxChunks = 256) {
  return new FieldSet({
    widthPu: chunks * CHUNK,
    heightPu: chunks * CHUNK,
    colonyCount: 2,
    tuning: loadTuning(tuning),
    maxChunks,
  });
}
function run(fs: FieldSet, from: number, to: number) {
  for (let t = from; t < to; t++) fs.step(t);
}
function totalMass(fs: FieldSet, colony = 0, type = FOOD): number {
  let sum = 0;
  fs.forEachDirtyChunk(colony, type, (_k, data) => {
    for (let i = 0; i < data.length; i++) sum += data[i] as number;
  });
  return sum;
}

describe('chunk keys', () => {
  it('follow the ADR-003 formula and sort by (layer, colony, type, cy, cx)', () => {
    expect(chunkKey(0, 0, 0, 0, 0)).toBe(0);
    expect(chunkKey(0, 0, 0, 3, 2)).toBe(2 * 4096 + 3);
    expect(chunkKey(0, 1, 4, 5, 6)).toBe(((1 * 16 + 4) * 4096 + 6) * 4096 + 5);
    expect(chunkKey(1, 2, 3, 4095, 4095)).toBeLessThan(17_592_186_044_416);
    expect(chunkKey(0, 0, 1, 0, 0)).toBeGreaterThan(chunkKey(0, 0, 0, 4095, 4095));
    expect(decodeChunkKey(chunkKey(1, 7, 4, 123, 456))).toEqual({
      layer: 1,
      colony: 7,
      type: 4,
      cx: 123,
      cy: 456,
    });
  });
});

describe('deposit and allocation', () => {
  it('allocates a chunk on first deposit, per (colony, type)', () => {
    const fs = make();
    expect(fs.chunkCount).toBe(0);
    expect(fs.deposit(0, FOOD, 10 * CM, 10 * CM, 5, 0)).toBe(true);
    expect(fs.chunkCount).toBe(1);
    fs.deposit(0, FOOD, 20 * CM, 30 * CM, 1, 0); // same chunk
    expect(fs.chunkCount).toBe(1);
    fs.deposit(0, PheromoneType.Home, 10 * CM, 10 * CM, 1, 0);
    fs.deposit(1, FOOD, 10 * CM, 10 * CM, 1, 0);
    expect(fs.chunkCount).toBe(3);
    expect(fs.sample(fs.fieldIndex(0, FOOD), 10 * CM, 10 * CM, 0)).toBe(5);
    expect(fs.sample(fs.fieldIndex(1, FOOD), 10 * CM, 10 * CM, 0)).toBe(1);
  });

  it('clamps to the field maximum and ignores positions outside the world', () => {
    const fs = make();
    fs.deposit(0, FOOD, 5 * CM, 5 * CM, 80, 0);
    fs.deposit(0, FOOD, 5 * CM, 5 * CM, 80, 0);
    expect(fs.sample(fs.fieldIndex(0, FOOD), 5 * CM, 5 * CM, 0)).toBe(
      TUNING.fields.types.foodTrail.maxUnits,
    );
    expect(fs.deposit(0, FOOD, -1, 5, 1, 0)).toBe(false);
    expect(fs.deposit(0, FOOD, 8 * CHUNK, 5, 1, 0)).toBe(false);
    expect(fs.droppedDeposits).toBe(0);
    expect(fs.chunkCount).toBe(1);
  });

  it('drops deposits beyond the chunk cap and counts them', () => {
    const fs = make(TUNING, 8, 2);
    expect(fs.deposit(0, FOOD, 0, 0, 1, 0)).toBe(true);
    expect(fs.deposit(0, FOOD, CHUNK, 0, 1, 0)).toBe(true);
    expect(fs.deposit(0, FOOD, 2 * CHUNK, 0, 1, 0)).toBe(false);
    expect(fs.deposit(0, FOOD, 2 * CHUNK, 5, 1, 0)).toBe(false);
    expect(fs.chunkCount).toBe(2);
    expect(fs.droppedDeposits).toBe(2);
  });

  it('queued deposits apply in queue order at applyPending and equal immediate ones', () => {
    const a = make();
    const b = make();
    const f = a.fieldIndex(0, FOOD);
    a.queueDeposit(f, 100, 100, 1.5, 0);
    a.queueDeposit(f, 100, 100, 2.5, 0);
    a.queueDeposit(f, 9 * CM, 100, 1, 0);
    expect(a.sample(f, 100, 100, 0)).toBe(0); // nothing visible before applyPending
    a.applyPending(0);
    b.deposit(0, FOOD, 100, 100, 1.5, 0);
    b.deposit(0, FOOD, 100, 100, 2.5, 0);
    b.deposit(0, FOOD, 9 * CM, 100, 1, 0);
    expect(a.sample(f, 100, 100, 0)).toBe(4);
    expect(hex16(...hashOf(a))).toBe(hex16(...hashOf(b)));
  });
});

function hashOf(fs: FieldSet): [number, number] {
  const sim = createSim({ seed: 1, capacity: 8 });
  sim.registerHashSection(fs.hashSection());
  const l = sim.hash();
  return [l[0] as number, l[1] as number];
}

describe('lazy evaporation', () => {
  it.each([
    ['food trail', FOOD, 2400],
    ['home marker', PheromoneType.Home, 12_000],
    ['no-entry', PheromoneType.NoEntry, 1800],
  ])('%s halves in its half-life within 1 %%', (_n, type, ticks) => {
    const fs = make(NO_DIFFUSION);
    fs.deposit(0, type, 3 * CHUNK + 700, 2 * CHUNK + 900, 100, 0);
    const f = fs.fieldIndex(0, type);
    const v = fs.sample(f, 3 * CHUNK + 700, 2 * CHUNK + 900, ticks);
    expect(Math.abs(v - 50) / 50).toBeLessThan(0.01);
    // and the same through repeated lazy flushes (diffusion passes with D = 0)
    run(fs, 0, ticks + 1);
    const w = fs.sample(f, 3 * CHUNK + 700, 2 * CHUNK + 900, ticks);
    expect(Math.abs(w - 50) / 50).toBeLessThan(0.01);
  });

  it('sampling never writes back: stored values and update ticks stay as deposited', () => {
    const fs = make();
    fs.deposit(0, FOOD, 700, 900, 10, 0);
    const key = chunkKey(0, 0, FOOD, 0, 0);
    const before = Float32Array.from(fs.readChunk(key) as Float32Array);
    const f = fs.fieldIndex(0, FOOD);
    const near = fs.sample(f, 700, 900, 3); // K_SMALL path
    const far = fs.sample(f, 700, 900, 500); // K2 path
    expect(near).toBeLessThan(10);
    expect(near).toBeGreaterThan(9.99);
    expect(far).toBeLessThan(near);
    expect(fs.readChunk(key)).toEqual(before);
    expect(fs.chunkLastUpdate(key)).toBe(0);
  });

  it('a deposit flushes evaporation first', () => {
    const fs = make(NO_DIFFUSION);
    fs.deposit(0, FOOD, 700, 900, 60, 0);
    fs.deposit(0, FOOD, 700, 900, 60, 2400);
    const v = fs.sample(fs.fieldIndex(0, FOOD), 700, 900, 2400);
    expect(Math.abs(v - 90) / 90).toBeLessThan(0.01);
    expect(fs.chunkLastUpdate(chunkKey(0, 0, FOOD, 0, 0))).toBe(2400);
  });
});

describe('diffusion', () => {
  /** One diffusion pass of `cells` against the reference stencil, bit for bit. */
  function expectOnePassMatchesReference(cells: [number, number, number][]) {
    const fs = make(NO_DECAY, 3);
    const SIZE = 192;
    const ref = new Float32Array(SIZE * SIZE);
    for (const [x, y, v] of cells) {
      fs.deposit(0, FOOD, x * CELL, y * CELL, v, 0);
      ref[y * SIZE + x] = Math.fround((ref[y * SIZE + x] as number) + v);
    }
    run(fs, 0, 1); // tick 0 is a diffusion tick
    const D = Math.fround(TUNING.fields.types.foodTrail.diffusionD);
    const at = (x: number, y: number) =>
      x < 0 || y < 0 || x >= SIZE || y >= SIZE ? 0 : (ref[y * SIZE + x] as number);
    const out = new Float32Array(SIZE * SIZE);
    const fr = Math.fround;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const c = at(x, y);
        const lap = fr(
          fr(fr(at(x - 1, y) + at(x + 1, y)) + fr(at(x, y - 1) + at(x, y + 1))) - fr(4 * c),
        );
        const v = fr(c + fr(D * lap));
        out[y * SIZE + x] = v < 1e-9 ? 0 : v;
      }
    const f = fs.fieldIndex(0, FOOD);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        expect(fs.sample(f, x * CELL, y * CELL, 0)).toBe(out[y * SIZE + x]);
      }
  }

  it('matches the ADR-002 stencil exactly for one pass (reference implementation)', () => {
    expectOnePassMatchesReference([
      [70, 70, 8],
      [71, 70, 3],
      [70, 71, 1.25],
      [100, 90, 40],
      [64, 64, 2],
    ]);
  });

  it('matches the stencil bit for bit with non-dyadic values, so a reassociated sum fails', () => {
    // 0.1, 0.37, 7.3 ... are not exactly representable: (a + b) + (c + d) rounds differently
    // from ((a + b) + c) + d, and a sum minus 4c rounds differently from a - 4c + ...
    const cells: [number, number, number][] = [];
    let seed = 12345;
    for (let y = 66; y < 76; y++)
      for (let x = 66; x < 76; x++) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; // fixed LCG: reproducible
        cells.push([x, y, Math.fround(0.01 + (seed >>> 8) / 1_000_003)]);
      }
    expectOnePassMatchesReference(cells);
  });

  it('only runs on every fifth tick', () => {
    const fs = make(NO_DECAY, 3);
    fs.deposit(0, FOOD, 70 * CELL, 70 * CELL, 8, 1);
    const f = fs.fieldIndex(0, FOOD);
    run(fs, 1, 5);
    expect(fs.sample(f, 71 * CELL, 70 * CELL, 4)).toBe(0);
    fs.step(5);
    expect(fs.sample(f, 71 * CELL, 70 * CELL, 5)).toBeGreaterThan(0);
  });

  it('allocates the neighbour chunk when mass reaches a border and conserves mass over 1,000 passes', () => {
    const fs = make(NO_DECAY, 8);
    // last cell column of chunk (3,3): the east neighbour must come into existence
    fs.deposit(0, FOOD, (3 * 64 + 63) * CELL, (3 * 64 + 31) * CELL, 1000, 0);
    expect(fs.chunkCount).toBe(1);
    const before = totalMass(fs);
    run(fs, 0, 1);
    expect(fs.chunkCount).toBeGreaterThanOrEqual(2);
    expect(fs.readChunk(chunkKey(0, 0, FOOD, 4, 3))).toBeDefined();
    run(fs, 1, 5000); // 1,000 diffusion passes (every fifth tick)
    const after = totalMass(fs);
    expect(Math.abs(after - before) / before).toBeLessThan(1e-4);
    expect(fs.droppedDeposits).toBe(0);
  });

  it('is deterministic and independent of deposit order across chunks', () => {
    const build = (order: number[]) => {
      const fs = make(NO_DECAY, 4);
      const pts = [
        [10, 10],
        [3 * CHUNK, 20],
        [CHUNK + 5, 2 * CHUNK + 9],
      ] as const;
      for (const i of order) fs.deposit(0, FOOD, pts[i]![0] * 1, pts[i]![1], 10 + i, 0);
      run(fs, 0, 200);
      return hex16(...hashOf(fs));
    };
    expect(build([0, 1, 2])).toBe(build([2, 1, 0]));
  });
});

describe('freeing chunks', () => {
  it('frees a chunk once its sum falls below the floor and reports it', () => {
    const fast = tuningWith((t) => {
      t.fields.types.foodTrail.halfLifeS = 10;
    });
    const fs = make(fast, 8);
    fs.deposit(0, FOOD, 700, 900, 0.5, 0);
    expect(fs.chunkCount).toBe(1);
    const key = chunkKey(0, 0, FOOD, 0, 0);
    let t = 0;
    for (; t < 3000 && fs.chunkCount > 0; t++) fs.step(t);
    expect(fs.chunkCount).toBe(0);
    expect(t).toBeLessThan(2500);
    expect(fs.readChunk(key)).toBeUndefined();
    const freed: number[] = [];
    fs.drainFreedChunks(0, FOOD, (k) => freed.push(k));
    expect(freed).toEqual([key]);
    fs.drainFreedChunks(0, FOOD, (k) => freed.push(k));
    expect(freed).toHaveLength(1);
  });

  it('reuses the lowest free pool slot after a free', () => {
    const fast = tuningWith((t) => {
      t.fields.types.foodTrail.halfLifeS = 5;
    });
    const fs = make(fast, 8, 4);
    fs.deposit(0, FOOD, 700, 900, 0.1, 0);
    for (let t = 0; t < 400; t++) fs.step(t);
    expect(fs.chunkCount).toBe(0);
    for (let c = 0; c < 4; c++) expect(fs.deposit(0, FOOD, c * CHUNK, 0, 1, 400)).toBe(true);
    expect(fs.droppedDeposits).toBe(0);
  });
});

describe('dirty tracking and chunk reads', () => {
  it('lists dirty chunks in key order, passes data and clears on request', () => {
    const fs = make();
    fs.deposit(0, FOOD, 2 * CHUNK, 2 * CHUNK, 1, 0);
    fs.deposit(0, FOOD, 0, 0, 1, 0);
    fs.deposit(0, PheromoneType.Home, 0, 0, 1, 0);
    const seen: number[] = [];
    fs.forEachDirtyChunk(0, FOOD, (key, data, last) => {
      seen.push(key);
      expect(data).toBeInstanceOf(Float32Array);
      expect(data.length).toBe(4096);
      expect(last).toBe(0);
    });
    expect(seen).toEqual([chunkKey(0, 0, FOOD, 0, 0), chunkKey(0, 0, FOOD, 2, 2)]);
    fs.clearDirty(0, FOOD);
    let n = 0;
    fs.forEachDirtyChunk(0, FOOD, () => n++);
    expect(n).toBe(0);
    let home = 0;
    fs.forEachDirtyChunk(0, PheromoneType.Home, () => home++);
    expect(home).toBe(1); // other types keep their own flags
    fs.step(5); // diffusion changes the chunks again
    fs.forEachDirtyChunk(0, FOOD, () => n++);
    expect(n).toBeGreaterThan(0);
  });
});

describe('chunk decay factor for hosts', () => {
  it('returns k^(tick - lastUpdate) of the chunk type, 1 for a current or unknown chunk', () => {
    const fs = make(NO_DIFFUSION);
    fs.deposit(0, FOOD, 700, 900, 10, 100);
    const key = chunkKey(0, 0, FOOD, 0, 0);
    expect(fs.chunkDecayFactor(key, 100)).toBe(1);
    const f = fs.chunkDecayFactor(key, 2500); // 2,400 ticks = one half-life
    expect(Math.abs(f - 0.5)).toBeLessThan(0.005);
    expect(fs.sample(fs.fieldIndex(0, FOOD), 700, 900, 2500)).toBe(Math.fround(10 * f));
    expect(fs.chunkDecayFactor(chunkKey(0, 0, FOOD, 5, 5), 2500)).toBe(1);
  });
});

describe('hash section', () => {
  it('is read-only and covers chunk data in key order', () => {
    const fs = make();
    fs.deposit(0, FOOD, 700, 900, 10, 0);
    const key = chunkKey(0, 0, FOOD, 0, 0);
    const a = hex16(...hashOf(fs));
    expect(hex16(...hashOf(fs))).toBe(a);
    expect(fs.chunkLastUpdate(key)).toBe(0);
    fs.deposit(0, FOOD, 700, 900, 1, 0);
    expect(hex16(...hashOf(fs))).not.toBe(a);
  });
});

describe('brush', () => {
  const brush = (
    points: number[],
    strength: number,
    radius: number,
    type: PheromoneType = FOOD,
  ): BrushIntent => ({
    kind: 'brush',
    pheromone: type,
    colony: 0,
    layer: 0,
    strength,
    radiusCells: radius,
    points: Int32Array.from(points),
  });
  function brushSim(chunks = 4) {
    const sim = createSim({ seed: 1, capacity: 8 });
    const fs = new FieldSet({
      widthPu: chunks * CHUNK,
      heightPu: chunks * CHUNK,
      colonyCount: 1,
      tuning: loadTuning(TUNING),
    });
    installFields(sim, fs);
    return { sim, fs };
  }
  const at = (tick: number, seq: number, b: BrushIntent): Intent => ({ ...b, tick, seq });

  it('deposits strength/255 of the maximum once per covered cell, along a DDA polyline', () => {
    const { sim, fs } = brushSim();
    // cells (10,10) -> (13,10), radius 1 cell
    sim.applyIntent(
      at(0, 1, brush([10 * CELL + 5, 10 * CELL + 5, 13 * CELL + 5, 10 * CELL + 5], 255, 1)),
    );
    sim.step();
    const f = fs.fieldIndex(0, FOOD);
    const expected = Math.fround(
      Math.fround(255 * Math.fround(TUNING.fields.types.foodTrail.brushMaxDepositUnits)) / 255,
    );
    let covered = 0;
    for (let y = 8; y <= 12; y++)
      for (let x = 8; x <= 15; x++) {
        const v = fs.sample(f, x * CELL, y * CELL, 0);
        if (v > expected * 0.5) {
          covered++;
          expect(v).toBeLessThanOrEqual(expected * 1.001); // never a double deposit
        }
      }
    expect(covered).toBe(14);
    // overlapping stroke cells are not double-deposited: the centre cell is still at one deposit level
    expect(fs.sample(f, 11 * CELL, 10 * CELL, 0)).toBeLessThanOrEqual(expected * 1.001);
  });

  it('scales with strength and handles a single point, radius 16 and the world edge', () => {
    const { sim, fs } = brushSim();
    sim.applyIntent(at(0, 1, brush([5, 5], 128, 16)));
    sim.step();
    const f = fs.fieldIndex(0, FOOD);
    const half = fs.sample(f, 0, 0, 0);
    expect(half).toBeGreaterThan(4);
    expect(half).toBeLessThan(6);
    expect(fs.chunkCount).toBeGreaterThan(0);
    expect(fs.droppedDeposits).toBe(0);
  });

  it('ignores types that have no field and bad colonies', () => {
    const { sim, fs } = brushSim();
    sim.applyIntent(at(0, 1, brush([5, 5], 255, 1, PheromoneType.Alarm)));
    sim.applyIntent(at(0, 2, { ...brush([5, 5], 255, 1), colony: 3 }));
    sim.step();
    expect(fs.chunkCount).toBe(0);
  });

  it('a brush stroke replays to the identical hash from the FLG1 log', () => {
    const make = () => {
      const { sim } = brushSim();
      return sim;
    };
    const script: Intent[] = [
      at(3, 1, brush([100, 100, 50_000, 40_000, 90_000, 20_000], 200, 4)),
      at(40, 2, brush([60_000, 60_000], 255, 8, PheromoneType.NoEntry)),
    ];
    const log = recordRun(make(), { ticks: 230, intents: script });
    const result = replayLog(log, () => make());
    expect(result.ok).toBe(true);
    expect(result.checkpointsChecked).toBe(3); // two checkpoints and the end record
    const a = make();
    for (const i of script) a.applyIntent(i);
    a.run(230);
    const b = make();
    for (const i of script) b.applyIntent(i);
    b.run(230);
    expect(hex16(a.hash()[0]!, a.hash()[1]!)).toBe(hex16(b.hash()[0]!, b.hash()[1]!));
  });
});
