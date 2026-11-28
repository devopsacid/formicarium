import { describe, expect, it } from 'vitest';
import { scaleBar, scaleLabel } from './scale-bar.ts';

describe('scaleBar', () => {
  it('picks the longest round length that fits', () => {
    expect(scaleBar(0.7)).toEqual({ px: 70, cm: 100 });
    expect(scaleBar(10)).toEqual({ px: 100, cm: 10 });
    expect(scaleBar(40)).toEqual({ px: 80, cm: 2 });
    expect(scaleBar(0.1)).toEqual({ px: 100, cm: 1000 });
  });
  it('never exceeds the maximum width', () => {
    for (const z of [0.05, 0.3, 0.72, 1.5, 7, 12, 40]) {
      const b = scaleBar(z, 120);
      expect(b === null || b.px <= 120).toBe(true);
    }
  });
  it('is null when nothing fits or the zoom is unusable', () => {
    expect(scaleBar(500)).toBeNull();
    expect(scaleBar(0)).toBeNull();
    expect(scaleBar(Number.NaN)).toBeNull();
  });
  it('labels in cm below a metre and in m from there', () => {
    expect(scaleLabel(50)).toEqual({ key: 'scale.cm', n: 50 });
    expect(scaleLabel(100)).toEqual({ key: 'scale.m', n: 1 });
    expect(scaleLabel(2000)).toEqual({ key: 'scale.m', n: 20 });
  });
});
