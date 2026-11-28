import { describe, expect, it } from 'vitest';
import {
  buildEvaporation,
  evapFactor,
  evaporationK,
  float32Bits,
  float32FromBits,
  powF32,
} from './evap.ts';

describe('float32 helpers', () => {
  it('round-trip bit patterns', () => {
    expect(float32Bits(1)).toBe(0x3f800000);
    expect(float32Bits(0.5)).toBe(0x3f000000);
    expect(float32FromBits(0x3f7fed13)).toBe(Math.fround(float32FromBits(0x3f7fed13)));
    expect(float32Bits(float32FromBits(0x3f7fed13))).toBe(0x3f7fed13);
  });
});

describe('powF32', () => {
  it('is exact for exact powers of two', () => {
    expect(powF32(0.5, 0)).toBe(1);
    expect(powF32(0.5, 1)).toBe(0.5);
    expect(powF32(0.5, 10)).toBe(1 / 1024);
    expect(powF32(0.5, 126)).toBe(float32FromBits(0x00800000));
  });
  it('rounds to float32 after every multiply', () => {
    const k = float32FromBits(0x3f7fed13);
    expect(powF32(k, 3)).toBe(Math.fround(Math.fround(k * k) * k));
    expect(powF32(k, 2)).toBe(Math.fround(k * k));
  });
});

describe('evaporationK (ADR-002 section 4)', () => {
  it('H = 2400 gives bits 0x3f7fed13', () => {
    expect(float32Bits(evaporationK(2400))).toBe(0x3f7fed13);
  });
  it('H = 1 gives exactly 0.5 and H = 2 stays close to 1/sqrt(2)', () => {
    expect(evaporationK(1)).toBe(0.5);
    const k2 = evaporationK(2);
    expect(Math.abs(k2 - 0.70710677)).toBeLessThan(1e-6);
  });
  it('k^H is within one float32 step of 0.5 for several half-lives', () => {
    for (const h of [5, 50, 200, 1200, 2400, 3000, 12_000, 100_000]) {
      const k = evaporationK(h);
      const v = powF32(k, h);
      expect(Math.abs(v - 0.5)).toBeLessThan(h * 4e-8 + 1e-6);
      expect(k).toBeGreaterThanOrEqual(0.5);
      expect(k).toBeLessThan(1);
    }
  });
  it('is monotone in the half-life', () => {
    let prev = 0;
    for (const h of [1, 2, 3, 10, 100, 1000, 10_000]) {
      const k = evaporationK(h);
      expect(k).toBeGreaterThan(prev);
      prev = k;
    }
  });
  it('rejects non-positive and non-integer half-lives', () => {
    expect(() => evaporationK(0)).toThrow();
    expect(() => evaporationK(-5)).toThrow();
    expect(() => evaporationK(2.5)).toThrow();
  });
});

describe('buildEvaporation', () => {
  const t = buildEvaporation(2400);
  it('builds K2[i] = k^(2^i) and K_SMALL[d] = k^d', () => {
    expect(t.k).toBe(float32FromBits(0x3f7fed13));
    expect(t.k2).toHaveLength(32);
    expect(t.kSmall).toHaveLength(16);
    expect(t.k2[0]).toBe(t.k);
    expect(t.k2[1]).toBe(Math.fround(t.k * t.k));
    expect(t.k2[5]).toBe(powF32(t.k, 32));
    expect(t.k2[31]).toBe(powF32(t.k, 2_147_483_648));
    expect(t.kSmall[0]).toBe(1);
    expect(t.kSmall[1]).toBe(t.k);
    expect(t.kSmall[15]).toBe(powF32(t.k, 15));
  });
  it('evapFactor equals powF32 for every dt, small and large', () => {
    for (const dt of [0, 1, 2, 15, 16, 17, 100, 2400, 4799, 123_456, 4_294_967_295]) {
      expect(evapFactor(t, dt)).toBe(powF32(t.k, dt));
    }
  });
  it('a no-decay field has factor 1', () => {
    const none = buildEvaporation(0);
    expect(none.k).toBe(1);
    expect(evapFactor(none, 12_345)).toBe(1);
  });
});
