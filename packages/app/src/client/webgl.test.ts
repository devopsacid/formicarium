import { describe, expect, it } from 'vitest';
import { hasWebGL } from './webgl.ts';

describe('hasWebGL', () => {
  it('is true when webgl2 or webgl gives a context', () => {
    expect(hasWebGL(() => ({ getContext: (id) => (id === 'webgl2' ? {} : null) }))).toBe(true);
    expect(hasWebGL(() => ({ getContext: (id) => (id === 'webgl' ? {} : null) }))).toBe(true);
  });
  it('is false when no context can be made or creating the canvas throws', () => {
    expect(hasWebGL(() => ({ getContext: () => null }))).toBe(false);
    expect(
      hasWebGL(() => {
        throw new Error('no canvas');
      }),
    ).toBe(false);
    expect(
      hasWebGL(() => ({
        getContext: () => {
          throw new Error('blocked');
        },
      })),
    ).toBe(false);
  });
});
