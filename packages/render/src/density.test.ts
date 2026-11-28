import { describe, expect, it } from 'vitest';
import { DensityGrid } from './density.ts';

describe('DensityGrid', () => {
  it('sizes the grid to at most 256 cells on the long side', () => {
    const g = new DensityGrid(3000, 1500, 256);
    expect(g.cols).toBe(256);
    expect(g.rows).toBe(128);
    expect(g.cellCm).toBeCloseTo(3000 / 256);
  });
  it('counts ants per cell and ignores those outside the world', () => {
    const g = new DensityGrid(100, 100, 10);
    g.clear();
    const xy = Float32Array.of(5, 5, 6, 6, 95, 95, -1, 5, 100, 5, 5, 100);
    g.accumulate(xy, 6);
    expect(g.counts[0]).toBe(2);
    expect(g.counts[9 * 10 + 9]).toBe(1);
    expect(g.counts.reduce((a, b) => a + b, 0)).toBe(3);
    g.clear();
    expect(g.counts.reduce((a, b) => a + b, 0)).toBe(0);
  });
  it('writes premultiplied RGBA that grows with the count and saturates', () => {
    const g = new DensityGrid(100, 100, 10);
    g.clear();
    g.accumulate(Float32Array.of(5, 5, 15, 5, 15, 5, 15, 5, 15, 5, 15, 5, 15, 5, 15, 5, 15, 5), 9);
    g.toRgba(0xffffff, 4);
    const a0 = g.rgba[3] as number;
    const a1 = g.rgba[7] as number;
    expect(a0).toBeGreaterThan(0);
    expect(a1).toBeGreaterThan(a0);
    expect(a1).toBe(g.rgba[4]); // white: premultiplied rgb equals alpha
    expect(g.rgba[3 + 8]).toBe(0); // empty cell fully transparent
    expect(a1).toBeLessThanOrEqual(255);
  });
});
