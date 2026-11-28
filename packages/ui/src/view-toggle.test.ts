import { describe, expect, it } from 'vitest';
import { isViewToggleKey, viewToggleLabel, type KeyLike } from './view-toggle.tsx';

const tab: KeyLike = { key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

describe('isViewToggleKey', () => {
  it('toggles on a plain Tab when a nest exists', () => {
    expect(isViewToggleKey(tab, true)).toBe(true);
  });
  it('leaves Tab alone without a nest, so toy scenarios keep normal focus traversal', () => {
    expect(isViewToggleKey(tab, false)).toBe(false);
  });
  it('never takes Shift+Tab (focus must be able to leave the canvas) or modified Tab', () => {
    expect(isViewToggleKey({ ...tab, shiftKey: true }, true)).toBe(false);
    expect(isViewToggleKey({ ...tab, ctrlKey: true }, true)).toBe(false);
    expect(isViewToggleKey({ ...tab, metaKey: true }, true)).toBe(false);
    expect(isViewToggleKey({ ...tab, altKey: true }, true)).toBe(false);
  });
  it('ignores key repeat and other keys', () => {
    expect(isViewToggleKey({ ...tab, repeat: true }, true)).toBe(false);
    expect(isViewToggleKey({ ...tab, key: 'Enter' }, true)).toBe(false);
  });
});

describe('viewToggleLabel', () => {
  it('names the view the button leads to', () => {
    expect(viewToggleLabel(0)).toBe('view.nest');
    expect(viewToggleLabel(2)).toBe('view.surface');
  });
});
