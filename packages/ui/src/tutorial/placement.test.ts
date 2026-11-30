import { describe, expect, it } from 'vitest';
import { intersects, placeBubble, type Rect } from './placement.ts';

const bounds: Rect = { x: 0, y: 0, w: 1200, h: 800 };
const size = { w: 320, h: 100 };

describe('placeBubble', () => {
  it('puts a bubble for a left-panel control on its right', () => {
    const anchor: Rect = { x: 16, y: 120, w: 80, h: 40 };
    const p = placeBubble({ anchor, size, bounds, avoid: [] });
    expect(p.side).toBe('right');
    expect(p.x).toBeGreaterThan(anchor.x + anchor.w);
  });
  it('puts a bubble for a dock control above it', () => {
    const anchor: Rect = { x: 560, y: 740, w: 60, h: 40 };
    const p = placeBubble({ anchor, size, bounds, avoid: [] });
    expect(p.side).toBe('top');
    expect(p.y + size.h).toBeLessThan(anchor.y);
  });
  it('never covers the anchor, stays inside the bounds and clear of avoided rectangles', () => {
    const anchor: Rect = { x: 1100, y: 20, w: 80, h: 40 };
    const avoid: Rect[] = [{ x: 700, y: 0, w: 380, h: 300 }];
    const p = placeBubble({ anchor, size, bounds, avoid });
    const r = { x: p.x, y: p.y, ...size };
    expect(intersects(r, anchor)).toBe(false);
    for (const a of avoid) expect(intersects(r, a)).toBe(false);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(bounds.w);
  });
  it('falls back to a top strip when nothing fits', () => {
    const anchor: Rect = { x: 500, y: 300, w: 200, h: 200 };
    const avoid: Rect[] = [
      { x: 0, y: 0, w: 1200, h: 280 },
      { x: 0, y: 520, w: 1200, h: 280 },
      { x: 0, y: 0, w: 480, h: 800 },
      { x: 720, y: 0, w: 480, h: 800 },
    ];
    expect(placeBubble({ anchor, size, bounds, avoid }).side).toBe('free');
  });
  it('is a bottom strip above the inset on a phone, and without an anchor', () => {
    const phone: Rect = { x: 0, y: 0, w: 390, h: 844 };
    const p = placeBubble({
      anchor: { x: 10, y: 10, w: 40, h: 40 },
      size: { w: 358, h: 90 },
      bounds: phone,
      avoid: [],
      strip: true,
      bottomInset: 120,
    });
    expect(p.side).toBe('free');
    expect(p.y + 90).toBeLessThanOrEqual(844 - 120);
    expect(placeBubble({ anchor: null, size, bounds, avoid: [] }).side).toBe('free');
  });
});
