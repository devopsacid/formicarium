/** MurmurHash3_x86_32 building blocks (ADR-002 sections 5 and 7). Pure, allocation-free. */

export function mixK(k0: number): number {
  const k = Math.imul(k0, 0xcc9e2d51);
  return Math.imul((k << 15) | (k >>> 17), 0x1b873593);
}

/** One block step: fold the 32-bit word `k` into the running hash `h` (int32 in, int32 out). */
export function mixH(h0: number, k: number): number {
  const h = h0 ^ mixK(k);
  return (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
}

/** Final avalanche; returns a uint32. */
export function fmix32(h0: number): number {
  let h = h0 ^ (h0 >>> 16);
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** MurmurHash3_x86_32 over `bytes[start, start + length)`. Returns a uint32. */
export function murmur3Bytes(
  bytes: Uint8Array,
  seed: number,
  start = 0,
  length = bytes.length - start,
): number {
  let h = seed | 0;
  const blocks = length >> 2;
  for (let i = 0; i < blocks; i++) {
    const o = start + (i << 2);
    h = mixH(
      h,
      (bytes[o] ?? 0) |
        ((bytes[o + 1] ?? 0) << 8) |
        ((bytes[o + 2] ?? 0) << 16) |
        ((bytes[o + 3] ?? 0) << 24),
    );
  }
  const tail = start + (blocks << 2);
  const rem = length & 3;
  if (rem > 0) {
    let k = 0;
    if (rem === 3) k ^= (bytes[tail + 2] ?? 0) << 16;
    if (rem >= 2) k ^= (bytes[tail + 1] ?? 0) << 8;
    k ^= bytes[tail] ?? 0;
    h ^= mixK(k);
  }
  return fmix32(h ^ length);
}
