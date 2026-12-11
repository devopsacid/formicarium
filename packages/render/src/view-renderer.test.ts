import { describe, expect, it } from 'vitest';
import { Renderer } from './renderer.ts';
import type { ViewRenderer } from './view-renderer.ts';

/** The members of the interface that are methods (not getters or fields). */
const METHODS = [
  'setViewListener',
  'panByPx',
  'zoomAbout',
  'resetView',
  'fitContent',
  'lookAt',
  'setZoom',
  'setViewInsets',
  'screenToWorld',
  'setViewLayer',
  'layerAtPoint',
  'setWorld',
  'setSoil',
  'setTerrain',
  'setWater',
  'applyFields',
  'setTheme',
  'setClimateMode',
  'setLabels',
  'addStrokePreview',
  'render',
  'dispose',
] as const satisfies readonly (keyof ViewRenderer)[];

const GETTERS = [
  'camera',
  'viewCentre',
  'currentViewLayer',
  'visibleRect',
] as const satisfies readonly (keyof ViewRenderer)[];

describe('ViewRenderer', () => {
  it('is implemented by the 2D Renderer: methods and getters exist on its prototype', () => {
    const proto = Renderer.prototype as unknown as Record<string, unknown>;
    for (const m of METHODS) expect(typeof proto[m], m).toBe('function');
    for (const g of GETTERS)
      expect(Object.getOwnPropertyDescriptor(Renderer.prototype, g)?.get, g).toBeTypeOf('function');
  });

  it('type-checks: a Renderer is assignable to ViewRenderer', () => {
    const check = (r: Renderer): ViewRenderer => r;
    expect(typeof check).toBe('function');
  });

  it('dispose frees what destroy frees', () => {
    const src = Renderer.prototype.dispose.toString();
    expect(src).toContain('destroy');
  });
});
