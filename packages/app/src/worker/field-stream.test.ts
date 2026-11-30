import {
  FIELD_OP_DATA,
  FIELD_OP_REMOVED,
  PheromoneType,
  decodeFieldMessage,
  fieldKey,
  type PheromoneType as PheromoneTypeId,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { FieldStreamer, type FieldSource } from './field-stream.ts';

/** Fake source: a map key -> lastUpdateTick. */
class Fake implements FieldSource {
  nextTick = 100;
  chunks = new Map<number, number>();
  encoded: number[] = [];
  forEachFieldChunk(
    colony: number,
    types: readonly PheromoneTypeId[],
    visit: (key: number, last: number) => void,
  ): void {
    const keys = [...this.chunks.keys()].sort((a, b) => a - b);
    for (const k of keys) {
      const type = Math.floor(k / 4096 / 4096) % 16;
      const col = Math.floor(k / 4096 / 4096 / 16) % 256;
      if (col === colony && (types as readonly number[]).includes(type)) {
        visit(k, this.chunks.get(k) as number);
      }
    }
  }
  encodeFieldChunk(key: number, out: Uint8Array): boolean {
    if (!this.chunks.has(key)) return false;
    this.encoded.push(key);
    out.fill(7);
    return true;
  }
}

const K = (type: number, cx: number, cy = 0): number => fieldKey(0, 0, type, cx, cy);

function keysOf(buf: ArrayBuffer | null): { key: number; op: number }[] {
  return buf === null ? [] : decodeFieldMessage(buf).map((e) => ({ key: e.key, op: e.op }));
}

describe('FieldStreamer', () => {
  it('sends the chunks of another colony at once when the overlay colony changes', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    const A = fieldKey(0, 0, PheromoneType.Alarm, 0, 0);
    const B = fieldKey(0, 1, PheromoneType.Alarm, 2, 0);
    f.chunks.set(A, 90);
    f.chunks.set(B, 90);
    s.setOverlay(0, [PheromoneType.Alarm]);
    expect(keysOf(s.poll(0, f.nextTick, f))).toEqual([{ key: A, op: FIELD_OP_DATA }]);
    s.setOverlay(1, [PheromoneType.Alarm]);
    // inside the 200 ms window, and nothing was written: still sent, because the colony changed
    expect(keysOf(s.poll(50, f.nextTick, f))).toEqual([{ key: B, op: FIELD_OP_DATA }]);
  });

  it('streams nothing until an overlay is requested', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 99);
    expect(s.poll(0, f.nextTick, f)).toBeNull();
    expect(s.poll(5000, f.nextTick, f)).toBeNull();
  });

  it('sends everything of a newly enabled type at once, then only updated chunks every 200 ms', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 90);
    f.chunks.set(K(0, 1), 90);
    f.chunks.set(K(4, 0), 90); // other type: not requested
    s.setOverlay(0, [PheromoneType.FoodTrail]);
    const first = keysOf(s.poll(0, f.nextTick, f));
    expect(first).toEqual([
      { key: K(0, 0), op: FIELD_OP_DATA },
      { key: K(0, 1), op: FIELD_OP_DATA },
    ]);
    expect(s.poll(100, f.nextTick, f)).toBeNull(); // before the 200 ms mark
    expect(s.poll(200, f.nextTick, f)).toBeNull(); // nothing changed
    f.nextTick = 110;
    f.chunks.set(K(0, 1), 105);
    expect(keysOf(s.poll(400, f.nextTick, f))).toEqual([{ key: K(0, 1), op: FIELD_OP_DATA }]);
    // update at tick == nextTick-1 is still new relative to a send at nextTick
    f.nextTick = 111;
    f.chunks.set(K(0, 0), 110);
    expect(keysOf(s.poll(600, f.nextTick, f))).toEqual([{ key: K(0, 0), op: FIELD_OP_DATA }]);
  });

  it('refreshes all chunks every 2 s because evaporation changes unwritten chunks', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 10);
    s.setOverlay(0, [0]);
    s.poll(0, f.nextTick, f);
    let t = 0;
    let refreshed = -1;
    for (let i = 0; i < 20; i++) {
      t += 200;
      if (keysOf(s.poll(t, f.nextTick, f)).length > 0) {
        refreshed = t;
        break;
      }
    }
    expect(refreshed).toBe(2000);
  });

  it('caps a message at 256 chunks and continues next round', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    for (let i = 0; i < 300; i++) f.chunks.set(K(0, i % 64, Math.floor(i / 64)), 50);
    s.setOverlay(0, [0]);
    const a = keysOf(s.poll(0, f.nextTick, f));
    const b = keysOf(s.poll(200, f.nextTick, f));
    expect(a).toHaveLength(256);
    expect(b).toHaveLength(44);
    expect(new Set([...a, ...b].map((e) => e.key)).size).toBe(300);
    expect(keysOf(s.poll(400, f.nextTick, f))).toEqual([]);
  });

  it('reports freed chunks as removed once', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 10);
    s.setOverlay(0, [0]);
    s.poll(0, f.nextTick, f);
    f.chunks.delete(K(0, 0));
    expect(keysOf(s.poll(200, f.nextTick, f))).toEqual([{ key: K(0, 0), op: FIELD_OP_REMOVED }]);
    expect(keysOf(s.poll(400, f.nextTick, f))).toEqual([]);
  });

  it('re-sends a type when it is toggled off and on, and ignores unchanged overlay messages', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 10);
    f.chunks.set(K(4, 0), 10);
    s.setOverlay(0, [0, 4]);
    expect(keysOf(s.poll(0, f.nextTick, f))).toHaveLength(2);
    s.setOverlay(0, [0, 4]); // identical: no reset
    expect(keysOf(s.poll(200, f.nextTick, f))).toHaveLength(0);
    s.setOverlay(0, [0]);
    expect(keysOf(s.poll(400, f.nextTick, f))).toHaveLength(0);
    s.setOverlay(0, [0, 4]);
    expect(keysOf(s.poll(600, f.nextTick, f))).toEqual([{ key: K(4, 0), op: FIELD_OP_DATA }]);
  });

  it('limits the periodic full refresh to the focus rectangle grown by one chunk', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    for (const cx of [0, 3, 8]) f.chunks.set(K(0, cx), 10);
    s.setOverlay(0, [0]);
    s.poll(0, f.nextTick, f); // initial: everything
    s.setFocus({ kind: 'focus', layer: 0, cx0: 3, cy0: 0, cx1: 3, cy1: 0 });
    let got: number[] = [];
    for (let t = 200; t <= 2000; t += 200) {
      got = keysOf(s.poll(t, f.nextTick, f)).map((e) => e.key);
      if (got.length) break;
    }
    expect(got).toEqual([K(0, 3)]);
  });

  it('encodes data entries with the backend bytes', () => {
    const s = new FieldStreamer();
    const f = new Fake();
    f.chunks.set(K(0, 0), 10);
    s.setOverlay(0, [0]);
    const buf = s.poll(0, f.nextTick, f) as ArrayBuffer;
    const e = decodeFieldMessage(buf)[0];
    expect(e?.data?.[0]).toBe(7);
    expect(e?.data?.length).toBe(4096);
  });
});
