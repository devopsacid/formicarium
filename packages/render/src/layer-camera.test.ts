import { describe, expect, it } from 'vitest';
import { createCamera, minZoom, zoomAbout } from './camera.ts';
import { LayerCameras, withWorldSize } from './layer-camera.ts';

describe('LayerCameras', () => {
  it('starts a new layer fitted and centred on its own world', () => {
    const l = new LayerCameras();
    const c = l.enter(2, 1000, 600, 72, 70);
    expect(c.zoom).toBeCloseTo(minZoom(c));
    expect([c.x, c.y]).toEqual([36, 35]);
    expect([c.worldW, c.worldH]).toEqual([72, 70]);
  });

  it('gives a layer its saved camera back, leaving the other layer alone', () => {
    const l = new LayerCameras();
    const surface = zoomAbout(createCamera(300, 200, 1000, 600), 4, 100, 100);
    l.save(0, surface);
    const nest = l.enter(2, 1000, 600, 72, 70);
    l.save(2, zoomAbout(nest, 2, 500, 300));
    expect(l.enter(0, 1000, 600, 300, 200)).toEqual(surface);
    expect(l.enter(2, 1000, 600, 72, 70).zoom).toBeCloseTo(nest.zoom * 2);
  });

  it('re-clamps a restored camera to a resized view', () => {
    const l = new LayerCameras();
    const c = zoomAbout(createCamera(300, 200, 1000, 600), 6, 500, 300);
    l.save(0, c);
    const back = l.enter(0, 400, 300, 300, 200);
    expect([back.viewW, back.viewH]).toEqual([400, 300]);
    expect(back.zoom).toBeGreaterThanOrEqual(minZoom(back));
  });

  it('knows which layers it has seen', () => {
    const l = new LayerCameras();
    expect(l.has(2)).toBe(false);
    l.save(2, createCamera(10, 10, 100, 100));
    expect(l.has(2)).toBe(true);
  });
});

describe('withWorldSize', () => {
  it('keeps a fitted camera fitted and a zoomed one zoomed', () => {
    const fit = createCamera(300, 200, 1000, 600);
    expect(withWorldSize(fit, 400, 200).zoom).toBeCloseTo(2.5);
    const zoomed = zoomAbout(fit, 4, 500, 300);
    expect(withWorldSize(zoomed, 400, 200).zoom).toBeCloseTo(zoomed.zoom);
  });
  it('returns the same camera for the same size', () => {
    const c = createCamera(300, 200, 1000, 600);
    expect(withWorldSize(c, 300, 200)).toBe(c);
  });
});
