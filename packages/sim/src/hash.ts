import { fmix32, mixH } from './murmur.ts';

export const HASH_SEED_A = 0x464f524d;
export const HASH_SEED_B = 0x9747b28c;
export const HASH_INTERVAL_TICKS = 100;

/**
 * Two MurmurHash3_x86_32 lanes over one stream of little-endian uint32 words (ADR-002 section 7),
 * finalised with the stream byte length. Reusable: `reset()` starts a new stream with no
 * allocation. The sim asserts a little-endian platform at startup, so reading bytes through
 * `Uint32Array` views equals the specified byte stream.
 */
export class StateHasher {
  #a = HASH_SEED_A | 0;
  #b = HASH_SEED_B | 0;
  #words = 0;
  readonly #out = new Uint32Array(2);

  get wordCount(): number {
    return this.#words;
  }

  reset(): void {
    this.#a = HASH_SEED_A | 0;
    this.#b = HASH_SEED_B | 0;
    this.#words = 0;
  }

  word(w: number): void {
    this.#a = mixH(this.#a, w);
    this.#b = mixH(this.#b, w);
    this.#words++;
  }

  /**
   * Hash `length` bytes starting at byte `offset` (a multiple of 4) of the buffer behind `u32`
   * and `u8`, zero-padded to a whole number of words.
   */
  bytes(u32: Uint32Array, u8: Uint8Array, offset: number, length: number): void {
    const full = length >> 2;
    this.#mixWords(u32, offset >> 2, full);
    const rem = length & 3;
    let words = full;
    if (rem > 0) {
      this.#mixTail(u8, offset + (full << 2), rem);
      words++;
    }
    this.#words += words;
  }

  // The loop and the zero-padded tail are separate methods on purpose: a long loop is compiled
  // by on-stack replacement from the loop to the end of its function, and a rarely taken tail
  // with no type feedback yet makes that code deoptimise on every later call.
  #mixWords(u32: Uint32Array, first: number, full: number): void {
    let a = this.#a;
    let b = this.#b;
    for (let i = 0; i < full; i++) {
      const w = u32[first + i] as number;
      a = mixH(a, w);
      b = mixH(b, w);
    }
    this.#a = a;
    this.#b = b;
  }

  #mixTail(u8: Uint8Array, t: number, rem: number): void {
    let w = u8[t] as number;
    if (rem >= 2) w |= (u8[t + 1] as number) << 8;
    if (rem === 3) w |= (u8[t + 2] as number) << 16;
    this.#a = mixH(this.#a, w);
    this.#b = mixH(this.#b, w);
  }

  /** Finalised lanes `[A, B]` (uint32). The returned array is reused by the next call. */
  lanes(): Uint32Array {
    const len = this.#words << 2;
    this.#out[0] = fmix32(this.#a ^ len);
    this.#out[1] = fmix32(this.#b ^ len);
    return this.#out;
  }
}

const hex8 = (v: number): string => (v >>> 0).toString(16).padStart(8, '0');
/** 16 hex digits: lane A then lane B. Formatting only, never used in state. */
export function hex16(a: number, b: number): string {
  return hex8(a) + hex8(b);
}
