import {
  EntityFlag,
  Hdr,
  createSlotViews,
  slotByteLength,
  type Intent,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { STUB_WORLD_PU, StubBackend, parseStubScenario } from './stub-backend.ts';

const CAP = 1024;

function make(seed = 1, scenario = 'stub:300'): StubBackend {
  const b = new StubBackend();
  b.init({ seed, scenario, data: new ArrayBuffer(0), capacity: CAP });
  return b;
}

function snapshotBytes(b: StubBackend): Uint8Array {
  const buf = new ArrayBuffer(slotByteLength(CAP));
  const v = createSlotViews(buf, 0, CAP);
  b.writeSnapshot(v);
  return new Uint8Array(buf);
}

describe('StubBackend', () => {
  it('parses the scenario and clamps to capacity', () => {
    expect(parseStubScenario('stub:20000', 32768)).toBe(20000);
    expect(parseStubScenario('stub:20000', 100)).toBe(100);
    expect(parseStubScenario('garden', 32768)).toBe(5000);
  });

  it('is deterministic for a seed and differs between seeds', () => {
    const a = make(7);
    const b = make(7);
    const c = make(8);
    for (let i = 0; i < 50; i++) {
      a.step();
      b.step();
      c.step();
    }
    expect(snapshotBytes(a)).toEqual(snapshotBytes(b));
    expect(snapshotBytes(a)).not.toEqual(snapshotBytes(c));
  });

  it('keeps dots inside the world and writes a coherent header', () => {
    const b = make();
    for (let i = 0; i < 400; i++) b.step();
    const v = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
    b.writeSnapshot(v);
    expect(v.header[Hdr.TICK]).toBe(400);
    expect(v.header[Hdr.HWM]).toBe(300);
    expect(v.header[Hdr.LIVE_COUNT]).toBe(300);
    for (let i = 0; i < 300; i++) {
      expect(v.posX[i]).toBeGreaterThanOrEqual(0);
      expect(v.posX[i]).toBeLessThan(STUB_WORLD_PU);
      expect(v.posY[i]).toBeGreaterThanOrEqual(0);
      expect(v.posY[i]).toBeLessThan(STUB_WORLD_PU);
      expect((v.flags[i] as number) & EntityFlag.ALIVE).toBe(EntityFlag.ALIVE);
    }
    const agg = new Int32Array(256);
    b.writeAggregates(agg);
    expect(agg[0]).toBe(300);
  });

  it('applies intents at their tick and rejects stale ones', () => {
    const b = make();
    b.step();
    b.step();
    const stale: Intent = { kind: 'pause', paused: true, tick: 1, seq: 1 };
    expect(b.applyIntent(stale)).toBe(false);
    expect(b.applyIntent({ kind: 'speed', level: 10, tick: 2, seq: 2 })).toBe(true);
    b.step();
    expect(b.intentsApplied).toBe(1);
    const v = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
    b.writeSnapshot(v);
    expect((v.header[Hdr.FLAGS] as number) & 1).toBe(1); // reduced detail
  });
});

describe('StubBackend world objects and fields', () => {
  const brush = (tick: number, seq: number, pheromone: 0 | 4, cmPoints: number[]): Intent => ({
    kind: 'brush',
    pheromone,
    colony: 0,
    layer: 0,
    strength: 255,
    radiusCells: 2,
    points: Int32Array.from(cmPoints.map((c) => Math.round(c * 256))),
    tick,
    seq,
  });

  it('reports world size, an entrance and shrinking food piles', () => {
    const b = make();
    const w0 = b.readWorldObjects();
    expect(w0.widthPu).toBe(STUB_WORLD_PU);
    expect(w0.heightPu).toBe(STUB_WORLD_PU);
    expect(w0.entrances.length).toBeGreaterThanOrEqual(1);
    expect(w0.piles.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 100; i++) b.step();
    const w1 = b.readWorldObjects();
    expect(w1.piles[0]!.amount).toBeLessThan(w0.piles[0]!.amount);
    const agg = new Int32Array(256);
    b.writeAggregates(agg);
    expect(agg[7]).toBe(w1.piles.length);
    expect(agg[8]).toBe(w1.piles[0]!.amount);
  });

  it('deposits a brush stroke into chunk fields of the brushed type only', () => {
    const b = make();
    expect(b.applyIntent(brush(0, 1, 0, [10, 10, 30, 10]))).toBe(true);
    const keys: number[] = [];
    b.forEachFieldChunk(0, [0], (k) => keys.push(k));
    expect(keys).toEqual([]); // applied in phase 1 of tick 0
    b.step();
    b.forEachFieldChunk(0, [0], (k, last) => {
      keys.push(k);
      expect(last).toBe(0);
    });
    expect(keys).toHaveLength(1);
    const other: number[] = [];
    b.forEachFieldChunk(0, [4], (k) => other.push(k));
    expect(other).toEqual([]);
    const out = new Uint8Array(4096);
    expect(b.encodeFieldChunk(keys[0]!, out)).toBe(true);
    // x = 20 cm is cell 10, y = 10 cm is cell 5 of chunk (0,0)
    expect(out[5 * 64 + 10]).toBeGreaterThan(200);
    expect(out[40 * 64 + 40]).toBe(0);
    expect(b.encodeFieldChunk(12345, out)).toBe(false);
  });

  it('decays the field and frees empty chunks', () => {
    const b = make();
    b.applyIntent(brush(0, 1, 4, [10, 10]));
    b.step();
    const out = new Uint8Array(4096);
    let key = -1;
    b.forEachFieldChunk(0, [4], (k) => (key = k));
    b.encodeFieldChunk(key, out);
    const fresh = out[5 * 64 + 5] as number;
    for (let i = 0; i < 50; i++) b.step();
    b.encodeFieldChunk(key, out);
    expect(out[5 * 64 + 5]).toBeLessThan(fresh);
    for (let i = 0; i < 1500; i++) b.step();
    const left: number[] = [];
    b.forEachFieldChunk(0, [4], (k) => left.push(k));
    expect(left).toEqual([]);
  });

  it('spans chunks when a stroke crosses a chunk border', () => {
    const b = make();
    b.applyIntent(brush(0, 1, 0, [100, 20, 160, 20])); // chunk border at 128 cm
    b.step();
    const keys: number[] = [];
    b.forEachFieldChunk(0, [0], (k) => keys.push(k));
    expect(keys).toHaveLength(2);
    expect([...keys].sort((x, y) => x - y)).toEqual(keys);
  });
});
