import { describe, expect, it } from 'vitest';
import { BAR_STRIDE, blueprintColor, rectBars } from './slice-marks.ts';

describe('slice marks', () => {
  it('outlines a rectangle with four bars on its edges', () => {
    const out = new Float32Array(2 * 4 * BAR_STRIDE);
    rectBars(Float32Array.of(2, 3, 10, 7, 0.5), out, 4 * BAR_STRIDE);
    const bar = (k: number) => Array.from(out.subarray((4 + k) * BAR_STRIDE, (5 + k) * BAR_STRIDE));
    expect(bar(0)).toEqual([6, 3, 8.5, 0.5]);
    expect(bar(1)).toEqual([6, 7, 8.5, 0.5]);
    expect(bar(2)).toEqual([2, 5, 0.5, 3.5]);
    expect(bar(3)).toEqual([10, 5, 0.5, 3.5]);
    // the first slot is untouched
    expect(out[0]).toBe(0);
  });

  it('colours the preview like the 2D renderer', () => {
    expect(blueprintColor('dig')).toBe(0xf0e442);
    expect(blueprintColor('unmark')).toBe(0xcc79a7);
    expect(blueprintColor('seal')).toBe(0xe69f00);
    expect(blueprintColor('room')).toBe(0x56b4e9);
    expect(blueprintColor('tag')).toBe(0x56b4e9);
  });
});
