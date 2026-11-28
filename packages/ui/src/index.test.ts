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
    expect(shortcutFor('4')).toBeNull();
    expect(shortcutFor('12')).toBeNull();
    expect(shortcutFor('b')).toEqual({ kind: 'tool', tool: 'brush' });
    expect(shortcutFor('V')).toEqual({ kind: 'tool', tool: 'pan' });
    expect(toggleOverlay([0, 4], 1)).toEqual([0, 1, 4]);
    expect(toggleOverlay([0, 1, 4], 1)).toEqual([0, 4]);
  });
});
