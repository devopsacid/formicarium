import { Hdr } from '@formicarium/protocol';
import { interpolateAnts } from '@formicarium/render/interpolate';
import { describe, expect, it } from 'vitest';
import { ANT_STRIDE, makeSyntheticSnapshot, packAnts } from './ant-pack.ts';
import { makeHeights, makeOverlay } from './heightmap.ts';

describe('synthetic snapshot and packing', () => {
  it('fills a real-layout slot and keeps ants in the world after steps', () => {
    const s = makeSyntheticSnapshot(500, 600, 1);
    for (let i = 0; i < 20; i++) s.step();
    expect(s.latest.header[Hdr.HWM]).toBe(500);
    const cols = {
      x: new Float32Array(500),
      y: new Float32Array(500),
      rot: new Float32Array(500),
      carrying: new Uint8Array(500),
      visual: new Uint8Array(500),
      flags: new Uint8Array(500),
      colony: new Uint8Array(500),
    };
    const n = interpolateAnts(s.latest, s.prev, 0.5, cols, null, 0);
    expect(n).toBe(500);
    for (let i = 0; i < n; i++) {
      expect(cols.x[i]).toBeGreaterThanOrEqual(0);
      expect(cols.x[i]).toBeLessThanOrEqual(600);
    }
    const out = new Float32Array(500 * ANT_STRIDE);
    expect(packAnts(n, cols, out)).toBe(n);
    expect(out[0]).toBe(cols.x[0]);
    expect(out[3]).toBe((cols.colony[0] as number) + (cols.carrying[0] as number) * 16);
  });
  it('is deterministic', () => {
    const a = makeSyntheticSnapshot(50, 600, 5);
    const b = makeSyntheticSnapshot(50, 600, 5);
    a.step();
    b.step();
    expect(Array.from(a.latest.posX)).toEqual(Array.from(b.latest.posX));
  });
});

describe('heightmap', () => {
  it('is deterministic and within bounds', () => {
    const h = makeHeights(32, 28, 7);
    expect(Array.from(h)).toEqual(Array.from(makeHeights(32, 28, 7)));
    expect(Math.min(...h)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...h)).toBeLessThanOrEqual(28);
    expect(Math.max(...h)).toBeGreaterThan(Math.min(...h));
  });
  it('overlay has some but not all cells set', () => {
    const o = makeOverlay(64, 3);
    const set = o.filter((v) => v > 0).length;
    expect(set).toBeGreaterThan(0);
    expect(set).toBeLessThan(o.length);
  });
});
