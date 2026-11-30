import { describe, expect, it } from 'vitest';
import { safeInsets, safeRectOf, type SafeInputs } from './safe-rect.ts';

const base: SafeInputs = {
  width: 360,
  height: 740,
  topH: 54,
  dockH: 120,
  kbInset: 0,
  sat: 0,
  sab: 0,
  sal: 0,
  sar: 0,
  sheetLeft: 0,
  sheetRight: 0,
};

describe('safe rectangle (ux-mobile 3.1)', () => {
  it('portrait: below the strip, above the dock, 8 px margins', () => {
    expect(safeInsets(base)).toEqual({ top: 62, bottom: 128, left: 8, right: 8 });
    expect(safeRectOf(base)).toEqual({ x: 8, y: 62, w: 344, h: 550 });
  });
  it('the keyboard shrinks it from the bottom', () => {
    const r = safeRectOf({ ...base, kbInset: 296 });
    expect(r.y + r.h).toBe(740 - 296 - 8);
  });
  it('safe areas push it in; an open side sheet takes its width', () => {
    const r = safeRectOf({
      ...base,
      width: 568,
      height: 320,
      topH: 0,
      dockH: 64,
      sat: 10,
      sal: 44,
      sar: 44,
      sheetRight: 380,
    });
    expect(r.x).toBe(52);
    expect(r.x + r.w).toBe(568 - 380 - 8);
    expect(r.y).toBe(18);
  });
  it('stays inside the viewport and never has a negative size', () => {
    const r = safeRectOf({ ...base, height: 100 });
    expect(r.h).toBe(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
  });
});
