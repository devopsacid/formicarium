import { describe, expect, it } from 'vitest';
import {
  QUALITIES,
  FALLBACK_KEY,
  clearFallback,
  rememberFallback,
  savedFallback,
  chosenView,
  QUALITY_KEY,
  VIEW_KEY,
  defaultQuality,
  parseQuality,
  parseView,
  rememberQuality,
  rememberView,
  savedQuality,
  savedView,
  stepPitchDeg,
} from './view3d-settings.ts';

const memory = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
    data,
  };
};
const bad = () => {
  throw new Error('denied');
};

describe('3D view settings', () => {
  it('has the three presets of ADR-012 section 4.9', () => {
    expect(QUALITIES).toEqual(['low', 'medium', 'high']);
  });
  it('is 3D by default and remembers the choice', () => {
    const s = memory();
    expect(savedView(() => s)).toBe('3d');
    expect(chosenView(() => s)).toBeNull();
    rememberView(() => s, '2d');
    expect(s.data[VIEW_KEY]).toBe('2d');
    expect(savedView(() => s)).toBe('2d');
    expect(chosenView(() => s)).toBe('2d');
    rememberView(() => s, '3d');
    expect(s.data[VIEW_KEY]).toBe('3d');
    expect(VIEW_KEY).toBe('formicarium.view.v1');
    expect(savedView(() => s)).toBe('3d');
    expect(parseView('4d')).toBeNull();
  });
  it('defaults the quality to low on a coarse pointer and medium otherwise, and keeps a raised one', () => {
    expect(defaultQuality(true)).toBe('low');
    expect(defaultQuality(false)).toBe('medium');
    const s = memory();
    expect(savedQuality(() => s)).toBeNull();
    rememberQuality(() => s, 'high');
    expect(s.data[QUALITY_KEY]).toBe('high');
    expect(savedQuality(() => s)).toBe('high');
    expect(parseQuality('ultra')).toBeNull();
  });
  it('survives missing or throwing storage', () => {
    expect(savedView(() => null)).toBe('3d');
    expect(savedView(bad)).toBe('3d');
    expect(chosenView(bad)).toBeNull();
    expect(savedQuality(bad)).toBeNull();
    expect(() => rememberView(bad, '3d')).not.toThrow();
    expect(() => rememberQuality(bad, 'low')).not.toThrow();
  });
  it('keeps a device note for a slow or lost-context fallback apart from the choice', () => {
    const s = memory({ [VIEW_KEY]: '3d' });
    expect(savedFallback(() => s)).toBeNull();
    rememberFallback(() => s, 'slow');
    expect(s.data[FALLBACK_KEY]).toBe('slow');
    expect(savedFallback(() => s)).toBe('slow');
    expect(savedView(() => s)).toBe('3d'); // the player's pick is untouched
    clearFallback(() => s);
    expect(savedFallback(() => s)).toBeNull();
    expect(savedFallback(bad)).toBeNull();
    expect(() => rememberFallback(bad, 'slow')).not.toThrow();
  });
  it('steps the pitch within 15 and 89 degrees', () => {
    expect(stepPitchDeg(60, 1)).toBe(68);
    expect(stepPitchDeg(88, 1)).toBe(89);
    expect(stepPitchDeg(18, -1)).toBe(15);
    expect(stepPitchDeg(15, -1)).toBe(15);
  });
});
