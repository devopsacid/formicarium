/**
 * BigInt fixed point (96 fractional bits) for init-time curves (ADR-002 section 4: Q10
 * temperature table and similar). Init only: never call from a tick.
 */
export const FIX_BITS = 96n;
export const FIX_ONE = 1n << FIX_BITS;

export function fixFromInt(n: number): bigint {
  return BigInt(n) << FIX_BITS;
}

export function fixMul(a: bigint, b: bigint): bigint {
  return (a * b) >> FIX_BITS;
}

export function fixDiv(a: bigint, b: bigint): bigint {
  return (a << FIX_BITS) / b;
}

function bigSqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let bits = 0;
  for (let t = n; t > 0n; t >>= 1n) bits++; // binary length of n
  let x = 1n << BigInt((bits + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** sqrt of a non-negative fixed-point value. */
export function fixSqrt(a: bigint): bigint {
  return bigSqrt(a << FIX_BITS);
}

/** e^t for fixed-point t: range reduction by t/2^k, Taylor series, k squarings. */
export function fixExp(t: bigint): bigint {
  const negative = t < 0n;
  const abs = negative ? -t : t;
  const r = abs >> 10n;
  let term = FIX_ONE;
  let sum = FIX_ONE;
  for (let n = 1n; term !== 0n; n++) {
    term = fixMul(term, r) / n;
    sum += term;
  }
  for (let s = 0; s < 10; s++) sum = fixMul(sum, sum);
  return negative ? fixDiv(FIX_ONE, sum) : sum;
}

/** Round a fixed-point value to an integer with `q` fractional bits, half up. */
export function fixToQ(v: bigint, q: number): number {
  const shift = FIX_BITS - BigInt(q);
  return Number((v + (1n << (shift - 1n))) >> shift);
}
