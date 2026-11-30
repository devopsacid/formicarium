import { describe, expect, it } from 'vitest';
import { keyboardInset } from './viewport.ts';

describe('keyboardInset', () => {
  it('is what the layout viewport has over the visual viewport', () => {
    expect(keyboardInset(740, 444, 0)).toBe(296);
    expect(keyboardInset(640, 384, 0)).toBe(256);
  });
  it('subtracts a visual viewport that was scrolled down', () => {
    expect(keyboardInset(740, 400, 40)).toBe(300);
  });
  it('is 0 without a keyboard, and for a browser bar that merely moved', () => {
    expect(keyboardInset(740, 740, 0)).toBe(0);
    expect(keyboardInset(740, 700, 0)).toBe(0);
  });
});
