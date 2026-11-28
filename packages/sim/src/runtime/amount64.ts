/**
 * Amount64 (ADR-005 section 6.2): a `Float64Array` element that always holds an exact
 * non-negative integer below 2^53. Only exact additions and subtractions of Int32-range integers
 * are allowed on it, so the value never rounds. Hashed as two uint32 words, low word first.
 */
export const AMOUNT64_MAX = 9_007_199_254_740_991;
const INT32_LIMIT = 2_147_483_647;
const TWO32 = 4_294_967_296;

/** `a[i] += delta` for an integer `delta` within Int32 range; the result stays in [0, 2^53). */
export function addAmount(a: Float64Array, i: number, delta: number): void {
  if (!Number.isInteger(delta)) throw new Error(`Amount64 delta ${delta} is not an integer`);
  if (delta > INT32_LIMIT || delta < -INT32_LIMIT)
    throw new Error(`Amount64 delta ${delta} is outside Int32 range`);
  const next = (a[i] as number) + delta;
  if (next < 0) throw new Error(`Amount64 would go below zero (${next})`);
  if (next > AMOUNT64_MAX) throw new Error('Amount64 would exceed 2^53');
  a[i] = next;
}

/** Remove and return `min(a[i], max)` (`max` an Int32-range integer). */
export function takeAmount(a: Float64Array, i: number, max: number): number {
  const have = a[i] as number;
  const n = have < max ? have : max;
  a[i] = have - n;
  return n;
}

/** Low uint32 word of an Amount64 value. */
export function amountLo(x: number): number {
  return x - Math.floor(x / TWO32) * TWO32;
}

/** High word (value / 2^32, below 2^21). */
export function amountHi(x: number): number {
  return Math.floor(x / TWO32);
}

/** `[low, high]` words in hash order (allocates; for tests and tools, not the tick). */
export function amountWords(x: number): [number, number] {
  return [amountLo(x), amountHi(x)];
}
