import { describe, expect, it } from 'vitest';
import {
  THEME_ATTR,
  THEME_KEY,
  applyThemePref,
  createThemeController,
  readThemePref,
  resolveTheme,
  writeThemePref,
  type ThemeMedia,
  type ThemeStorage,
} from './theme.ts';

function memory(
  initial: Record<string, string> = {},
): ThemeStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}
function root(): {
  attrs: Map<string, string>;
  setAttribute(n: string, v: string): void;
  removeAttribute(n: string): void;
} {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (n, v) => attrs.set(n, v),
    removeAttribute: (n) => attrs.delete(n),
  };
}
function media(matches: boolean): ThemeMedia & { set(v: boolean): void } {
  const ls = new Set<() => void>();
  const m = {
    matches,
    addEventListener: (_t: 'change', l: () => void) => ls.add(l),
    removeEventListener: (_t: 'change', l: () => void) => ls.delete(l),
    set(v: boolean) {
      m.matches = v;
      for (const l of ls) l();
    },
  };
  return m;
}

describe('theme preference', () => {
  it('reads a saved choice and falls back to system for anything else', () => {
    expect(readThemePref(() => memory({ [THEME_KEY]: 'light' }))).toBe('light');
    expect(readThemePref(() => memory({ [THEME_KEY]: 'neon' }))).toBe('system');
    expect(readThemePref(() => null)).toBe('system');
    expect(
      readThemePref(() => {
        throw new Error('blocked');
      }),
    ).toBe('system');
  });
  it('writes the choice and survives a storage that throws', () => {
    const s = memory();
    writeThemePref(() => s, 'dark');
    expect(s.data[THEME_KEY]).toBe('dark');
    const full: ThemeStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => writeThemePref(() => full, 'light')).not.toThrow();
  });
  it('system follows the media query; a manual choice wins over it', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });
  it('marks <html> only for a manual choice, so CSS falls back to the media query', () => {
    const r = root();
    applyThemePref(r, 'light');
    expect(r.attrs.get(THEME_ATTR)).toBe('light');
    applyThemePref(r, 'system');
    expect(r.attrs.has(THEME_ATTR)).toBe(false);
  });
});

describe('theme controller', () => {
  it('applies the saved choice at start', () => {
    const r = root();
    const c = createThemeController({
      storage: () => memory({ [THEME_KEY]: 'dark' }),
      root: r,
      media: media(true),
    });
    expect(c.pref).toBe('dark');
    expect(c.theme).toBe('dark');
    expect(r.attrs.get(THEME_ATTR)).toBe('dark');
  });
  it('a choice is saved, applied and announced', () => {
    const s = memory();
    const r = root();
    const c = createThemeController({ storage: () => s, root: r, media: media(false) });
    const seen: string[] = [];
    c.subscribe((t, p) => seen.push(`${t}/${p}`));
    c.set('light');
    expect(s.data[THEME_KEY]).toBe('light');
    expect(r.attrs.get(THEME_ATTR)).toBe('light');
    expect(c.theme).toBe('light');
    c.set('system');
    expect(r.attrs.has(THEME_ATTR)).toBe(false);
    expect(c.theme).toBe('dark');
    expect(seen).toEqual(['light/light', 'dark/system']);
  });
  it('a choice that keeps the theme still tells the switch (its pressed button moves)', () => {
    const c = createThemeController({ storage: () => memory(), root: root(), media: media(false) });
    const seen: string[] = [];
    c.subscribe((t, p) => seen.push(`${t}/${p}`));
    c.set('dark');
    expect(seen).toEqual(['dark/dark']);
  });
  it('follows a system change only while the choice is system', () => {
    const m = media(false);
    const c = createThemeController({ storage: () => memory(), root: root(), media: m });
    const seen: string[] = [];
    c.subscribe((t) => seen.push(t));
    m.set(true);
    expect(c.theme).toBe('light');
    c.set('dark');
    m.set(false);
    m.set(true);
    expect(c.theme).toBe('dark');
    expect(seen).toEqual(['light', 'dark']);
    c.dispose();
  });
  it('ignores an invalid choice and works without matchMedia', () => {
    const c = createThemeController({ storage: () => null, root: root(), media: null });
    expect(c.theme).toBe('dark');
    c.set('neon' as never);
    expect(c.pref).toBe('system');
  });
});
