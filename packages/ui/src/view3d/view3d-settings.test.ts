import { describe, expect, it } from 'vitest';
import {
  QUALITIES,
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
  it('is 2D by default and remembers the choice', () => {
    const s = memory();
    expect(savedView(() => s)).toBe('2d');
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
    expect(savedView(() => null)).toBe('2d');
    expect(savedView(bad)).toBe('2d');
    expect(savedQuality(bad)).toBeNull();
    expect(() => rememberView(bad, '3d')).not.toThrow();
    expect(() => rememberQuality(bad, 'low')).not.toThrow();
  });
  it('steps the pitch within 15 and 89 degrees', () => {
    expect(stepPitchDeg(60, 1)).toBe(68);
    expect(stepPitchDeg(88, 1)).toBe(89);
    expect(stepPitchDeg(18, -1)).toBe(15);
    expect(stepPitchDeg(15, -1)).toBe(15);
  });
});
