import { describe, expect, it } from 'vitest';
import {
  FIELD_CHUNK_BYTES,
  FIELD_OP_DATA,
  FIELD_OP_REMOVED,
  fieldKey,
  type FieldChunkEntry,
} from '@formicarium/protocol';
import { OverlayStore } from './overlay.ts';

const data = (v: number): Uint8Array => new Uint8Array(FIELD_CHUNK_BYTES).fill(v);
const entry = (
  type: number,
  cx: number,
  cy: number,
  v: number | null,
  layer = 0,
): FieldChunkEntry => {
  const key = fieldKey(layer, 0, type, cx, cy);
  return v === null ? { key, op: FIELD_OP_REMOVED } : { key, op: FIELD_OP_DATA, data: data(v) };
};

describe('OverlayStore', () => {
  const colors = (t: number): number => (t === 0 ? 0xff0000 : 0x0000ff);

  it('tints a chunk with the 2D mapping and hands it to the sink once', () => {
    const o = new OverlayStore(colors);
    o.apply([entry(0, 2, 1, 255)]);
    expect(o.dirtyCount).toBe(1);
    const got: [number, number, Uint8Array][] = [];
    expect(o.flush(8, (cx, cy, rgba) => got.push([cx, cy, rgba]))).toBe(1);
    expect(got[0]![0]).toBe(2);
    expect(got[0]![1]).toBe(1);
    const px = got[0]![2];
    expect(px[0]).toBeGreaterThan(100); // red, premultiplied
    expect(px[2]).toBe(0);
    expect(px[3]).toBeGreaterThan(100);
    expect(o.flush(8, () => {})).toBe(0);
  });

  it('composites two types over each other and drops a removed type', () => {
    const o = new OverlayStore(colors);
    o.apply([entry(0, 0, 0, 255), entry(1, 0, 0, 255)]);
    let px = new Uint8Array(4);
    o.flush(8, (_x, _y, rgba) => (px = rgba.slice(0, 4)));
    expect(px[0]).toBeGreaterThan(0);
    expect(px[2]).toBeGreaterThan(0);
    o.apply([entry(1, 0, 0, null)]);
    o.flush(8, (_x, _y, rgba) => (px = rgba.slice(0, 4)));
    expect(px[2]).toBe(0);
    expect(px[0]).toBeGreaterThan(0);
  });

  it('ignores other layers and hidden types, limits work per flush', () => {
    const o = new OverlayStore(colors);
    o.setVisibleTypes([0]);
    o.apply([entry(0, 0, 0, 9, 2), entry(1, 0, 0, 9), entry(0, 1, 0, 9), entry(0, 2, 0, 9)]);
    expect(o.dirtyCount).toBe(2);
    expect(o.flush(1, () => {})).toBe(1);
    expect(o.dirtyCount).toBe(1);
  });

  it('a theme switch re-tints the held chunks', () => {
    const o = new OverlayStore(colors);
    o.apply([entry(0, 0, 0, 255)]);
    o.flush(8, () => {});
    o.retint(() => 0x00ff00);
    let px = new Uint8Array(4);
    expect(o.flush(8, (_x, _y, rgba) => (px = rgba.slice(0, 4)))).toBe(1);
    expect(px[0]).toBe(0);
    expect(px[1]).toBeGreaterThan(100);
  });
});
