import { describe, expect, it } from 'vitest';
import { FAR_DOTS_MAX, PRESETS, antBand, defaultPreset, tileLevel } from './lod.ts';

describe('quality presets', () => {
  it('follow the ADR table', () => {
    expect(PRESETS.low).toMatchObject({
      pixelRatioCap: 1,
      antMesh: 'none',
      propDensity: 0.25,
      shadow: false,
    });
    expect(PRESETS.medium).toMatchObject({
      pixelRatioCap: 1.5,
      antMesh: 'near',
      propDensity: 0.5,
      shadow: false,
    });
    expect(PRESETS.high).toMatchObject({
      pixelRatioCap: 2,
      antMesh: 'near-mid',
      propDensity: 1,
      shadow: true,
    });
  });
  it('start low on a coarse pointer and medium otherwise', () => {
    expect(defaultPreset(true)).toBe('low');
    expect(defaultPreset(false)).toBe('medium');
  });
  it('raise the tile detail distances with the preset', () => {
    for (let i = 0; i < 3; i++) {
      expect(PRESETS.high.tileLodDist[i]!).toBeGreaterThan(PRESETS.medium.tileLodDist[i]!);
      expect(PRESETS.medium.tileLodDist[i]!).toBeGreaterThan(PRESETS.low.tileLodDist[i]!);
    }
  });
});

describe('antBand', () => {
  it('uses the 2D zoom thresholds: close mesh, mid billboards, far heat for crowds', () => {
    expect(antBand(20, 'medium', 20000)).toBe('mesh');
    expect(antBand(5, 'medium', 20000)).toBe('billboard');
    expect(antBand(5, 'high', 20000)).toBe('mesh');
    expect(antBand(0.5, 'high', 20000)).toBe('density');
    expect(antBand(0.5, 'high', FAR_DOTS_MAX)).toBe('billboard');
  });
  it('the low preset has billboards only', () => {
    for (const z of [20, 5, 1]) expect(antBand(z, 'low', 100)).toBe('billboard');
    expect(antBand(0.5, 'low', 20000)).toBe('density');
  });
});

describe('tileLevel', () => {
  it('drops detail with distance and keeps more near the eye on better presets', () => {
    expect(tileLevel(10, 'medium')).toBe(0);
    expect(tileLevel(300, 'medium')).toBe(1);
    expect(tileLevel(700, 'medium')).toBe(2);
    expect(tileLevel(5000, 'medium')).toBe(3);
    expect(tileLevel(300, 'high')).toBe(0);
    expect(tileLevel(300, 'low')).toBe(1);
    expect(tileLevel(500, 'low')).toBe(2);
  });
});
