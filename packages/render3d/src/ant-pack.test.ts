import { minHeapGrowth } from './test-heap.ts';
import { describe, expect, it } from 'vitest';
import { interpolateAnts, type AntColumns } from '@formicarium/render/interpolate';
import {
  ANT_STRIDE,
  SLICE_ANT_STRIDE,
  antStyle,
  makeSyntheticSnapshot,
  packAnts,
  packSliceAnts,
} from './ant-pack.ts';
import { slicePoint, type SliceFrame } from './picking.ts';

const cols = (n: number): AntColumns => ({
  x: new Float32Array(n),
  y: new Float32Array(n),
  rot: new Float32Array(n),
  carrying: new Uint8Array(n),
  visual: new Uint8Array(n),
  flags: new Uint8Array(n),
  colony: new Uint8Array(n),
});

describe('packAnts', () => {
  it('writes x, y, heading and the style word, 16 bytes per ant', () => {
    expect(ANT_STRIDE * 4).toBe(16);
    const c = cols(3);
    c.x.set([1, 2, 3]);
    c.y.set([4, 5, 6]);
    c.rot.set([0.5, 1, 1.5]);
    c.carrying.set([0, 1, 0]);
    c.colony.set([0, 1, 2]);
    const out = new Float32Array(3 * ANT_STRIDE);
    expect(packAnts(3, c, out)).toBe(3);
    expect(Array.from(out.slice(0, 4))).toEqual([1, 4, 0.5, antStyle(0, 0, 0)]);
    expect(out[ANT_STRIDE + 3]).toBe(antStyle(1, 1, 0));
    expect(out[ANT_STRIDE + 3]).toBe(1 + 16);
  });

  it('never writes past the buffer', () => {
    const c = cols(10);
    const out = new Float32Array(4 * ANT_STRIDE + 2).fill(-7);
    out[out.length - 1] = -7;
    expect(packAnts(10, c, out)).toBe(4);
    expect(out[out.length - 1]).toBe(-7);
    expect(out[out.length - 2]).toBe(-7);
  });

  it('from a real-layout snapshot: only the footprint and the layer are packed', () => {
    const snap = makeSyntheticSnapshot(2000, 600, 5);
    snap.step();
    const c = cols(2000);
    const out = new Float32Array(2000 * ANT_STRIDE);
    const rect = { x0: 0, y0: 0, x1: 100, y1: 100 };
    const all = interpolateAnts(snap.latest, snap.prev, 0.5, c, null, 0);
    const some = interpolateAnts(snap.latest, snap.prev, 0.5, c, rect, 0);
    expect(all).toBe(2000);
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(200);
    expect(packAnts(some, c, out)).toBe(some);
    for (let i = 0; i < some; i++) {
      expect(out[i * ANT_STRIDE]!).toBeLessThanOrEqual(100);
      expect(out[i * ANT_STRIDE + 1]!).toBeLessThanOrEqual(100);
    }
    expect(interpolateAnts(snap.latest, snap.prev, 0.5, c, null, 2)).toBe(0);
  });

  it('allocates nothing per frame (heap counter)', () => {
    const n = 20000;
    const snap = makeSyntheticSnapshot(n, 600, 5);
    snap.step();
    const c = cols(n);
    const out = new Float32Array(n * ANT_STRIDE);
    const grown = minHeapGrowth(() => {
      const k = interpolateAnts(snap.latest, snap.prev, 0.3, c, null, 0);
      packAnts(k, c, out);
    }, 100);
    expect(grown).toBeLessThan(100_000);
  });
});

describe('packSliceAnts', () => {
  const f: SliceFrame = {
    ax: 10,
    ay: 20,
    dirX: 0,
    dirY: 1,
    groundZ: 3,
    sectionW: 40,
    sectionD: 30,
  };
  it('puts section points on the slice through the axis map', () => {
    const c = cols(2);
    c.x.set([5, 12]);
    c.y.set([4, -3]);
    c.rot.set([0, 1]);
    const out = new Float32Array(2 * SLICE_ANT_STRIDE);
    expect(packSliceAnts(2, c, f, out)).toBe(2);
    const p = slicePoint(f, 5, 4);
    expect([out[0], out[1], out[2]]).toEqual([p.x, p.y, p.z]);
    expect(out[SLICE_ANT_STRIDE + 2]).toBe(3 + 3); // above the ground line
    expect(out[SLICE_ANT_STRIDE + 3]).toBe(1);
  });
});
