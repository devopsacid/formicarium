import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UI_SCALE,
  UI_SCALES,
  UI_SCALE_KEY,
  parseUiScale,
  rememberUiScale,
  savedUiScale,
} from './ui-scale.ts';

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

describe('ui scale', () => {
  it('offers 80, 100, 125 and 150 percent, 100 by default', () => {
    expect(UI_SCALES).toEqual([80, 100, 125, 150]);
    expect(DEFAULT_UI_SCALE).toBe(100);
  });
  it('parses only the offered values', () => {
    expect(parseUiScale('125')).toBe(125);
    expect(parseUiScale('90')).toBeNull();
    expect(parseUiScale('abc')).toBeNull();
    expect(parseUiScale(null)).toBeNull();
  });
  it('round-trips through storage and falls back to 100', () => {
    const s = memory();
    expect(savedUiScale(() => s)).toBe(100);
    rememberUiScale(() => s, 150);
    expect(s.data[UI_SCALE_KEY]).toBe('150');
    expect(UI_SCALE_KEY).toBe('formicarium.uiScale.v1');
    expect(savedUiScale(() => s)).toBe(150);
  });
  it('survives missing or throwing storage', () => {
    expect(savedUiScale(() => null)).toBe(100);
    const bad = () => {
      throw new Error('denied');
    };
    expect(savedUiScale(bad)).toBe(100);
    expect(() => rememberUiScale(bad, 80)).not.toThrow();
  });
});
