import { PU_PER_CM, type WorldObjects } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createCamera, minZoom } from './camera.ts';
import { contentBounds, frameRect, isPortraitView } from './portrait-fit.ts';

const world = (): WorldObjects => ({
  widthPu: 400 * PU_PER_CM,
  heightPu: 400 * PU_PER_CM,
  entrances: [{ x: 100 * PU_PER_CM, y: 200 * PU_PER_CM, layer: 0, colony: 0 }],
  piles: [
    { x: 300 * PU_PER_CM, y: 220 * PU_PER_CM, radiusPu: 10 * PU_PER_CM, amount: 1 },
  ] as WorldObjects['piles'],
});

describe('contentBounds', () => {
  it('spans the nest entrance and the food piles of the surface', () => {
    const b = contentBounds(world());
    expect(b).not.toBeNull();
    expect(b!.x0).toBeCloseTo(100);
    expect(b!.x1).toBeCloseTo(310);
    expect(b!.y0).toBeCloseTo(200);
    expect(b!.y1).toBeCloseTo(230);
  });
  it('is null without anything to frame', () => {
    expect(contentBounds({ widthPu: 1, heightPu: 1, entrances: [], piles: [] })).toBeNull();
  });
});

describe('isPortraitView', () => {
  it('is true for a tall free area only', () => {
    expect(isPortraitView(360, 500)).toBe(true);
    expect(isPortraitView(500, 360)).toBe(false);
    expect(isPortraitView(400, 420)).toBe(false);
  });
});

describe('frameRect', () => {
  it('zooms in on the rectangle, centred, never below the whole-world fit', () => {
    const cam = createCamera(400, 400, 360, 500);
    const framed = frameRect(cam, { x0: 100, y0: 200, x1: 310, y1: 230 }, 24);
    expect(framed.zoom).toBeGreaterThan(minZoom(cam));
    expect(framed.x).toBeCloseTo(205, 0);
    expect(framed.y).toBeCloseTo(215, 0);
    // the rectangle plus its padding fits the view
    expect(210 * framed.zoom + 48).toBeLessThanOrEqual(360 + 0.5);
  });

  it('leaves room at the top for something that covers it', () => {
    const cam = createCamera(2000, 2000, 360, 500);
    const rect = { x0: 900, y0: 1000, x1: 1110, y1: 1030 };
    const plain = frameRect(cam, rect, 24);
    const framed = frameRect(cam, rect, 24, 120);
    // the rectangle's top edge is on screen below the covered band
    const topEdge = (rect.y0 - framed.y) * framed.zoom + cam.viewH / 2;
    expect(topEdge).toBeGreaterThanOrEqual(120);
    expect(framed.y).toBeLessThan(plain.y);
  });
});
