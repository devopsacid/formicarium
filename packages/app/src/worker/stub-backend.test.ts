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
