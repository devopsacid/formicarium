/**
 * Word sink and source of a save (ADR-007 section 2.1): the same word stream the state hasher
 * sees, kept in a growable buffer (`SaveWriter`) and read back from a section payload
 * (`SaveReader`). Outside the tick path, so allocation is allowed.
 */
import type { WordSink, WordSource } from '../sim.ts';

export class SaveWriter implements WordSink {
  #buf = new Uint32Array(1 << 16);
  #len = 0;

  /** Words written since the last `reset`. */
  get length(): number {
    return this.#len;
  }

  reset(): void {
    this.#len = 0;
  }

  #reserve(extra: number): void {
    const need = this.#len + extra;
    if (need <= this.#buf.length) return;
    let size = this.#buf.length;
    while (size < need) size *= 2;
    const next = new Uint32Array(size);
    next.set(this.#buf.subarray(0, this.#len));
    this.#buf = next;
  }

  word(w: number): void {
    if (this.#len === this.#buf.length) this.#reserve(1);
    this.#buf[this.#len++] = w;
  }

  bytes(u32: Uint32Array, u8: Uint8Array, offset: number, length: number): void {
    const first = offset >> 2;
    const full = length >> 2;
    const rem = length & 3;
    this.#reserve(full + (rem === 0 ? 0 : 1));
    this.#buf.set(u32.subarray(first, first + full), this.#len);
    this.#len += full;
    if (rem !== 0) {
      let w = 0;
      for (let k = 0; k < rem; k++) w |= (u8[offset + full * 4 + k] as number) << (8 * k);
      this.#buf[this.#len++] = w;
    }
  }

  /** A copy of the written words as little-endian bytes (a section payload). */
  payload(): Uint8Array {
    const view = this.#buf.subarray(0, this.#len);
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
  }
}

export class SaveReader implements WordSource {
  readonly #words: Uint32Array;
  readonly #bytes: Uint8Array;
  #at = 0;

  /** `payload` is a section payload (a whole number of little-endian words). */
  constructor(payload: Uint8Array) {
    if (payload.length % 4 !== 0) throw new Error('a section payload is a whole number of words');
    // a view when the payload is word aligned in its buffer, else a copy
    const aligned = payload.byteOffset % 4 === 0 ? payload : payload.slice();
    this.#words = new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength >> 2);
    this.#bytes = new Uint8Array(aligned.buffer, aligned.byteOffset, aligned.byteLength);
  }

  get wordsLeft(): number {
    return this.#words.length - this.#at;
  }

  word(): number {
    if (this.#at >= this.#words.length) throw new Error('read past the end of the section');
    return this.#words[this.#at++] as number;
  }

  bytes(u8: Uint8Array, offset: number, length: number): void {
    const need = (length + 3) >> 2;
    if (this.#at + need > this.#words.length) throw new Error('read past the end of the section');
    const from = this.#at * 4;
    u8.set(this.#bytes.subarray(from, from + length), offset);
    this.#at += need;
  }
}
