import { describe, expect, it } from 'vitest';
import { bernoulliQ16, clampInt, floorDiv, isqrt, triangular, truncDiv, uniform } from './fixed.ts';

describe('integer helpers', () => {
  it('truncDiv truncates toward zero, floorDiv toward minus infinity', () => {
    expect(truncDiv(7, 2)).toBe(3);
    expect(truncDiv(-7, 2)).toBe(-3);
    expect(truncDiv(7, -2)).toBe(-3);
    expect(floorDiv(-7, 2)).toBe(-4);
    expect(floorDiv(7, 2)).toBe(3);
    expect(truncDiv(2147483647, 1)).toBe(2147483647);
    expect(truncDiv(-2147483647, 3)).toBe(-715827882);
  });

  it('clampInt', () => {
    expect(clampInt(5, 0, 3)).toBe(3);
    expect(clampInt(-5, 0, 3)).toBe(0);
    expect(clampInt(2, 0, 3)).toBe(2);
  });

  it('isqrt is exact around perfect squares, including near 2^52', () => {
    expect(isqrt(0)).toBe(0);
    expect(isqrt(1)).toBe(1);
    expect(isqrt(2)).toBe(1);
    expect(isqrt(3)).toBe(1);
    expect(isqrt(4)).toBe(2);
    for (const r of [3, 255, 256, 65535, 65536, 1_000_003, 94_906_265, 67_108_863]) {
      expect(isqrt(r * r)).toBe(r);
      expect(isqrt(r * r - 1)).toBe(r - 1);
      expect(isqrt(r * r + 1)).toBe(r);
      expect(isqrt(r * r + 2 * r)).toBe(r);
    }
    const big = 67_108_863; // (2^26-1)^2 < 2^52
    expect(isqrt(big * big)).toBe(big);
    expect(isqrt(big * big - 1)).toBe(big - 1);
  });
});

describe('derived random forms (ADR-002 section 5)', () => {
  it('uniform maps uint32 to [0, n)', () => {
    expect(uniform(0, 10)).toBe(0);
    expect(uniform(0xffffffff, 10)).toBe(9);
    expect(uniform(0x80000000, 10)).toBe(5);
    expect(uniform(0xffffffff, 1)).toBe(0);
    for (let u = 0; u < 4_294_967_296; u += 99_999_989) {
      const v = uniform(u, 1000);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1000);
    }
  });

  it('triangular noise spans -65535..65535 with the formula of the ADR', () => {
    expect(triangular(0)).toBe(-65535);
    expect(triangular(0xffffffff)).toBe(65535);
    expect(triangular(0x0000ffff)).toBe(0xffff - 65535);
    expect(triangular(0x80008000)).toBe(0x8000 + 0x8000 - 65535);
  });

  it('bernoulliQ16 hits when (u >>> 16) < p', () => {
    expect(bernoulliQ16(0xffffffff, 65536)).toBe(true); // p = 1 always hits
    expect(bernoulliQ16(0, 0)).toBe(false); // p = 0 never hits
    expect(bernoulliQ16(0x7fffffff, 32768)).toBe(true);
    expect(bernoulliQ16(0x80000000, 32768)).toBe(false);
  });
});
