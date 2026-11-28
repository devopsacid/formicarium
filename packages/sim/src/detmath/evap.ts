/**
 * Evaporation constants (ADR-002 section 4). Computed once at init by deterministic float32
 * arithmetic, never per tick. Every multiply is rounded to binary32 with Math.fround.
 */

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

export function float32Bits(x: number): number {
  f32[0] = x;
  return u32[0] as number;
}

export function float32FromBits(bits: number): number {
  u32[0] = bits;
  return f32[0] as number;
}

/** k^n by square-and-multiply in ascending bit order with fround after every multiply. */
export function powF32(k: number, n: number): number {
  let result = 1;
  let base = Math.fround(k);
  let m = n;
  while (m > 0) {
    if (m % 2 === 1) result = Math.fround(result * base);
    m = Math.floor(m / 2);
    if (m > 0) base = Math.fround(base * base);
  }
  return result;
}

const BITS_HALF = 0x3f000000; // 0.5
const BITS_ONE = 0x3f800000; // 1.0

/**
 * Per-tick factor k (float32) for half-life `halfLifeTicks`: binary search over the bit pattern
 * of float32 values in [0.5, 1) for the smallest k with powF32(k, H) >= 0.5, then the one of k
 * and its predecessor whose power is closer to 0.5 (tie: the predecessor).
 */
export function evaporationK(halfLifeTicks: number): number {
  if (!Number.isInteger(halfLifeTicks) || halfLifeTicks < 1) {
    throw new Error(`half-life must be a positive integer number of ticks, got ${halfLifeTicks}`);
  }
  let lo = BITS_HALF;
  let hi = BITS_ONE; // powF32(1, H) = 1 >= 0.5, so hi always satisfies the predicate
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (powF32(float32FromBits(mid), halfLifeTicks) >= 0.5) hi = mid;
    else lo = mid + 1;
  }
  const kBits = lo;
  if (kBits === BITS_HALF) return float32FromBits(kBits);
  const above = powF32(float32FromBits(kBits), halfLifeTicks) - 0.5; // >= 0
  const below = 0.5 - powF32(float32FromBits(kBits - 1), halfLifeTicks); // > 0
  return float32FromBits(above < below ? kBits : kBits - 1);
}

export interface EvaporationTable {
  /** Per-tick factor. */
  readonly k: number;
  /** `k2[i] = k^(2^i)`, i = 0..31. */
  readonly k2: Float32Array;
  /** `kSmall[d] = k^d`, d = 0..15. */
  readonly kSmall: Float32Array;
}

/** Tables for one evaporation class. Half-life 0 means "does not decay" (k = 1). */
export function buildEvaporation(halfLifeTicks: number): EvaporationTable {
  const k = halfLifeTicks === 0 ? 1 : evaporationK(halfLifeTicks);
  const k2 = new Float32Array(32);
  k2[0] = k;
  for (let i = 1; i < 32; i++) k2[i] = Math.fround((k2[i - 1] as number) * (k2[i - 1] as number));
  const kSmall = new Float32Array(16);
  for (let d = 0; d < 16; d++) kSmall[d] = powF32(k, d);
  return { k, k2, kSmall };
}

/** k^dt for a lazy-evaporation step of `dt` ticks (uint32): `kSmall` below 16, else K2 bits. */
export function evapFactor(t: EvaporationTable, dt: number): number {
  if (dt < 16) return t.kSmall[dt] as number;
  let result = 1;
  let m = dt;
  for (let i = 0; m > 0; i++) {
    if (m % 2 === 1) result = Math.fround(result * (t.k2[i] as number));
    m = Math.floor(m / 2);
  }
  return result;
}
