import { describe, expect, it } from 'vitest';
import {
  ANT_LENGTH_CM,
  CLOSE_MIN_ZOOM,
  MAX_ZOOM,
  MID_MIN_ZOOM,
  createCamera,
  fitCamera,
  lodBand,
  minZoom,
  panByPx,
  resizeCamera,
  screenToWorld,
  visibleRectCm,
  worldToScreen,
  zoomAbout,
} from './camera.ts';

const cam = () => createCamera(200, 200, 1000, 600);

describe('camera', () => {
  it('starts with the whole world fitting and centred', () => {
    const c = cam();
    expect(c.zoom).toBeCloseTo(3); // 600 / 200
    expect(c.x).toBe(100);
    expect(c.y).toBe(100);
    expect(minZoom(c)).toBeCloseTo(3);
  });

  it('allows one ant to fill about 20 px at maximum zoom', () => {
    expect(MAX_ZOOM * ANT_LENGTH_CM).toBe(20);
    const c = zoomAbout(cam(), 1e9, 500, 300);
    expect(c.zoom).toBe(MAX_ZOOM);
    const out = zoomAbout(c, 1e-9, 500, 300);
    expect(out.zoom).toBeCloseTo(minZoom(out));
  });

  it('keeps the world point under the cursor fixed while zooming', () => {
    let c = zoomAbout(cam(), 4, 500, 300); // zoom 12, about the centre
    const sx = 700;
    const sy = 200;
    const before = screenToWorld(c, sx, sy);
    c = zoomAbout(c, 2, sx, sy);
    const after = screenToWorld(c, sx, sy);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(c.zoom).toBeCloseTo(24);
  });

  it('pans so that content follows the pointer and clamps to the world', () => {
    let c = zoomAbout(cam(), 4, 500, 300);
    const p0 = worldToScreen(c, 100, 100);
    c = panByPx(c, 50, -30);
    const p1 = worldToScreen(c, 100, 100);
    expect(p1.x - p0.x).toBeCloseTo(50);
    expect(p1.y - p0.y).toBeCloseTo(-30);
    c = panByPx(c, 1e6, 1e6);
    const r = visibleRectCm(c);
    expect(r.x0).toBeCloseTo(0);
    expect(r.y0).toBeCloseTo(0);
    c = panByPx(c, -1e7, -1e7);
    const r2 = visibleRectCm(c);
    expect(r2.x1).toBeCloseTo(200);
    expect(r2.y1).toBeCloseTo(200);
  });

  it('centres the world on an axis where it is smaller than the view', () => {
    const c = panByPx(cam(), 300, 0);
    expect(c.x).toBe(100);
  });

  it('keeps the view valid after a resize', () => {
    let c = zoomAbout(cam(), 4, 100, 100);
    c = resizeCamera(c, 2000, 1200);
    expect(c.zoom).toBeGreaterThanOrEqual(minZoom(c));
    const r = visibleRectCm(c);
    expect(r.x1 - r.x0).toBeLessThanOrEqual(200 + 1e-9);
  });

  it('maps zoom to level of detail bands', () => {
    expect(lodBand(CLOSE_MIN_ZOOM)).toBe('close');
    expect(lodBand(CLOSE_MIN_ZOOM - 0.01)).toBe('mid');
    expect(lodBand(MID_MIN_ZOOM)).toBe('mid');
    expect(lodBand(MID_MIN_ZOOM - 0.01)).toBe('far');
  });

  it('fitCamera returns to the whole world, centred, from any zoomed and panned view', () => {
    const start = createCamera(1000, 800, 1280, 720);
    const moved = panByPx(zoomAbout(start, 12, 100, 100), 300, 200);
    expect(moved.zoom).toBeGreaterThan(start.zoom);
    expect(fitCamera(moved)).toEqual(start);
  });
});
