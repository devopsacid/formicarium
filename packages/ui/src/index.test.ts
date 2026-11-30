import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME, createHudStore, setCatalog, t } from './index.ts';
import { en } from './i18n/en.ts';

describe('@formicarium/ui', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@formicarium/ui');
  });

  it('looks up messages and falls back to English for missing keys', () => {
    expect(t('time.pause')).toBe('Pause');
    setCatalog({ 'time.pause': 'Pauza' });
    expect(t('time.pause')).toBe('Pauza');
    expect(t('time.speed3')).toBe(en['time.speed3']);
    setCatalog({});
    expect(t('time.pause')).toBe('Pause');
  });

  it('notifies store subscribers with merged state', () => {
    const store = createHudStore();
    const seen: number[] = [];
    const off = store.subscribe((s) => seen.push(s.tick));
    store.set({ tick: 5 });
    store.set({ fps: 60 });
    off();
    store.set({ tick: 9 });
    expect(seen).toEqual([5, 5]);
    expect(store.get()).toMatchObject({ tick: 9, fps: 60, speed: 1 });
  });
});

describe('shortcuts and overlays', () => {
  it('maps 1-3 to overlay types and B/V to tools', async () => {
    const { shortcutFor, toggleOverlay } = await import('./hud-store.ts');
    expect(shortcutFor('1')).toEqual({ kind: 'overlay', type: 0 });
    expect(shortcutFor('2')).toEqual({ kind: 'overlay', type: 1 });
    expect(shortcutFor('3')).toEqual({ kind: 'overlay', type: 4 });
    expect(shortcutFor('4')).toEqual({ kind: 'overlay', type: 2 }); // the alarm overlay of a war
    expect(shortcutFor('5')).toBeNull();
    expect(shortcutFor('12')).toBeNull();
    expect(shortcutFor('b')).toEqual({ kind: 'tool', tool: 'brush' });
    expect(shortcutFor('V')).toEqual({ kind: 'tool', tool: 'pan' });
    expect(shortcutFor('i')).toEqual({ kind: 'tool', tool: 'inspect' });
    expect(shortcutFor('I')).toEqual({ kind: 'tool', tool: 'inspect' });
    expect(shortcutFor('c')).toEqual({ kind: 'colony' });
    expect(shortcutFor('C')).toEqual({ kind: 'colony' });
    expect(shortcutFor('n')).toEqual({ kind: 'nest' });
    expect(shortcutFor('N')).toEqual({ kind: 'nest' });
    expect(shortcutFor('0')).toEqual({ kind: 'view' });
    expect(shortcutFor('Home')).toEqual({ kind: 'view' });
    expect(toggleOverlay([0, 4], 1)).toEqual([0, 1, 4]);
    expect(toggleOverlay([0, 1, 4], 1)).toEqual([0, 4]);
  });
});

describe('new world form', () => {
  it('parses seed and ant count and rejects out-of-range values', async () => {
    const { parseNewWorld, formatHash } = await import('./index.ts');
    expect(parseNewWorld('trail-toy', '7', '')).toEqual({ scenario: 'trail-toy', seed: 7 });
    expect(parseNewWorld('two-sources', '', '20000')).toEqual({
      scenario: 'two-sources',
      seed: 1,
      antCount: 20000,
    });
    expect(parseNewWorld('trail-toy', '7', '20001')).toBeNull();
    expect(parseNewWorld('trail-toy', '7', '0')).toBeNull();
    expect(parseNewWorld('trail-toy', '-1', '')).toBeNull();
    expect(parseNewWorld('trail-toy', '4294967296', '')).toBeNull();
    expect(parseNewWorld('trail-toy', '1.5', '')).toBeNull();
    expect(formatHash(-1, 0x2a)).toBe('ffffffff0000002a');
  });
});

describe('i18n variables', () => {
  it('fills {name} placeholders and leaves unknown ones alone', () => {
    expect(t('scale.m', { n: 2 })).toBe('2 m');
    expect(t('scale.cm', { x: 1 })).toBe('{n} cm');
    expect(t('problem.unknownScenario.title', { name: 'nope' })).toBe(
      'There is no world called "nope"',
    );
  });
});

describe('new-world confirmation and the intro card memory', () => {
  it('asks only once the run is a minute of world time old', async () => {
    const { needsNewWorldConfirm } = await import('./index.ts');
    expect(needsNewWorldConfirm(599)).toBe(false);
    expect(needsNewWorldConfirm(600)).toBe(true);
  });

  it('remembers the dismissal and survives storage that is missing or throws', async () => {
    const { introDismissed, rememberIntroDismissed } = await import('./index.ts');
    const data = new Map<string, string>();
    const ok = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(introDismissed(() => ok)).toBe(false);
    rememberIntroDismissed(() => ok);
    expect(introDismissed(() => ok)).toBe(true);
    const broken = (): never => {
      throw new Error('SecurityError');
    };
    expect(introDismissed(broken)).toBe(false);
    expect(() => rememberIntroDismissed(broken)).not.toThrow();
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => rememberIntroDismissed(() => full)).not.toThrow();
    expect(introDismissed(() => null)).toBe(false);
  });
});
