import { describe, expect, it } from 'vitest';
import {
  AMOUNT64_MAX,
  addAmount,
  amountHi,
  amountLo,
  amountWords,
  takeAmount,
} from './amount64.ts';

describe('Amount64 (Float64 element holding an exact integer below 2^53)', () => {
  it('adds and takes exact Int32-range integers', () => {
    const a = new Float64Array(2);
    addAmount(a, 0, 2_000_000_000);
    addAmount(a, 0, 2_000_000_000);
    addAmount(a, 0, 2_000_000_000);
    expect(a[0]).toBe(6_000_000_000);
    expect(takeAmount(a, 0, 2_000_000_000)).toBe(2_000_000_000);
    expect(a[0]).toBe(4_000_000_000);
  });
  it('take is capped by the stock', () => {
    const a = Float64Array.of(300);
    expect(takeAmount(a, 0, 1000)).toBe(300);
    expect(a[0]).toBe(0);
    expect(takeAmount(a, 0, 5)).toBe(0);
  });
  it('rejects a non-integer, an over-range delta and a result below zero or above 2^53', () => {
    const a = Float64Array.of(10);
    expect(() => addAmount(a, 0, 1.5)).toThrow(/integer/);
    expect(() => addAmount(a, 0, 2_147_483_648)).toThrow(/Int32/);
    expect(() => addAmount(a, 0, -11)).toThrow(/below zero/);
    a[0] = AMOUNT64_MAX;
    expect(() => addAmount(a, 0, 1)).toThrow(/2\^53/);
  });
  it('hashes as two uint32 words, low word first', () => {
    const x = 4_294_967_296 * 5 + 7;
    expect(amountLo(x)).toBe(7);
    expect(amountHi(x)).toBe(5);
    expect(amountWords(x)).toEqual([7, 5]);
    expect(amountLo(AMOUNT64_MAX)).toBe(0xffffffff);
    expect(amountHi(AMOUNT64_MAX)).toBe(0x1fffff);
    expect(amountLo(0)).toBe(0);
  });
});
