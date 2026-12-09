/**
 * Word sink and source over a plain array, for tests of `StateSection.write` / `read` round trips
 * (the save writer of ADR-007 is M2-S's; this one mirrors the hasher's word framing).
 */
import type { StateSection, WordSink, WordSource, World } from './sim.ts';

export class ArraySink implements WordSink {
  readonly words: number[] = [];
  word(w: number): void {
    this.words.push(w >>> 0);
  }
  bytes(u32: Uint32Array, u8: Uint8Array, offset: number, length: number): void {
    const first = offset >> 2;
    const full = length >> 2;
    for (let i = 0; i < full; i++) this.words.push(u32[first + i] as number);
    const rem = length & 3;
    if (rem !== 0) {
      let w = 0;
      for (let k = 0; k < rem; k++) w |= (u8[offset + full * 4 + k] as number) << (8 * k);
      this.words.push(w >>> 0);
    }
  }
}

export class ArraySource implements WordSource {
  at = 0;
  constructor(readonly words: readonly number[]) {}
  word(): number {
    if (this.at >= this.words.length) throw new Error('read past the end of the section');
    return this.words[this.at++] as number;
  }
  bytes(u8: Uint8Array, offset: number, length: number): void {
    const full = length >> 2;
    for (let i = 0; i < full; i++) {
      const w = this.word();
      u8[offset + i * 4] = w & 0xff;
      u8[offset + i * 4 + 1] = (w >>> 8) & 0xff;
      u8[offset + i * 4 + 2] = (w >>> 16) & 0xff;
      u8[offset + i * 4 + 3] = w >>> 24;
    }
    const rem = length & 3;
    if (rem !== 0) {
      const w = this.word();
      for (let k = 0; k < rem; k++) u8[offset + full * 4 + k] = (w >>> (8 * k)) & 0xff;
    }
  }
}

/** The words a section writes. */
export function sectionWords(s: StateSection, w: World): number[] {
  const sink = new ArraySink();
  s.write(sink, w);
  return sink.words;
}
