import { describe, expect, it } from 'vitest';
import { centreShift, freeSize, normalizeInsets, sameInsets } from './insets.ts';
import { createCamera, fitCamera, minZoom } from './camera.ts';

describe('insets', () => {
  it('normalises to whole non-negative pixels and treats junk as 0', () => {
    expect(normalizeInsets({ left: 10.4, top: -5, right: NaN })).toEqual({
      left: 10,
      right: 0,
      top: 0,
      bottom: 0,
    });
    expect(sameInsets(normalizeInsets({ left: 3 }), normalizeInsets({ left: 3.2 }))).toBe(true);
  });
  it('sizes the free rectangle and never goes below 1 px', () => {
    expect(freeSize(1000, 800, { left: 200, right: 100, top: 50, bottom: 150 })).toEqual({
      w: 700,
      h: 600,
    });
    expect(freeSize(100, 100, { left: 80, right: 80, top: 80, bottom: 80 })).toEqual({
      w: 1,
      h: 1,
    });
  });
  it('fits the whole world in the free rectangle, not the canvas', () => {
    const free = freeSize(1280, 800, { left: 270, right: 0, top: 56, bottom: 120 });
    const cam = fitCamera(createCamera(400, 300, free.w, free.h));
    expect(cam.zoom).toBe(minZoom({ viewW: free.w, viewH: free.h, worldW: 400, worldH: 300 }));
    expect(400 * cam.zoom).toBeLessThanOrEqual(free.w + 1e-9);
    expect(300 * cam.zoom).toBeLessThanOrEqual(free.h + 1e-9);
    // the full-canvas fit would have been larger
    expect(cam.zoom).toBeLessThan(minZoom({ viewW: 1280, viewH: 800, worldW: 400, worldH: 300 }));
  });
  it('moves the centre by half of the change in (left - right) and (top - bottom)', () => {
    const a = { left: 0, right: 0, top: 50, bottom: 100 };
    const b = { left: 0, right: 300, top: 50, bottom: 100 };
    expect(centreShift(a, b)).toEqual({ dx: -150, dy: 0 });
    expect(centreShift(b, a)).toEqual({ dx: 150, dy: 0 });
    expect(centreShift(a, { ...a, top: 80 })).toEqual({ dx: 0, dy: 15 });
  });
});

import { overlapsInsets } from './insets.ts';

describe('overlapsInsets (labels clear of the HUD)', () => {
  const canvas = { w: 360, h: 740 };
  const insets = { left: 0, right: 0, top: 62, bottom: 128 };
  it('a label in the free area is kept', () => {
    expect(overlapsInsets({ x: 100, y: 300, w: 60, h: 14 }, canvas, insets)).toBe(false);
  });
  it('a label under the top bar or the dock is hidden', () => {
    expect(overlapsInsets({ x: 20, y: 40, w: 60, h: 14 }, canvas, insets)).toBe(true);
    expect(overlapsInsets({ x: 20, y: 640, w: 60, h: 14 }, canvas, insets)).toBe(true);
  });
  it('a label off the canvas is not the HUD overlapping it', () => {
    expect(overlapsInsets({ x: 20, y: -80, w: 60, h: 14 }, canvas, insets)).toBe(false);
  });
  it('no insets, nothing hides', () => {
    expect(
      overlapsInsets({ x: 0, y: 0, w: 60, h: 14 }, canvas, {
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      }),
    ).toBe(false);
  });
});
