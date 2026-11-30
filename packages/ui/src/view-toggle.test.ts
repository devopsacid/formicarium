import { describe, expect, it } from 'vitest';
import { shortcutFor } from './hud-store.ts';
import { viewToggleLabel } from './view-toggle.tsx';

describe('view switch key', () => {
  it('is N (either case); Tab is not bound, so focus always moves normally', () => {
    expect(shortcutFor('n')).toEqual({ kind: 'nest' });
    expect(shortcutFor('N')).toEqual({ kind: 'nest' });
    expect(shortcutFor('Tab')).toBeNull();
  });
});

describe('viewToggleLabel', () => {
  it('names the view the button leads to', () => {
    expect(viewToggleLabel(0)).toBe('view.nest');
    expect(viewToggleLabel(2)).toBe('view.surface');
  });
});
