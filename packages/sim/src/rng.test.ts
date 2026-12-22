import { describe, expect, it } from 'vitest';
import { SystemId, rand, systemKey } from './rng.ts';
import { murmur3Bytes } from './murmur.ts';
import { StateHasher, HASH_SEED_A, HASH_SEED_B, hex16 } from './hash.ts';

describe('murmur3 bytes', () => {
  const enc = {
    encode: (text: string): Uint8Array => Uint8Array.from(text, (ch) => ch.charCodeAt(0)),
  };
  it('matches published MurmurHash3_x86_32 vectors', () => {
    expect(murmur3Bytes(new Uint8Array(0), 0)).toBe(0);
    expect(murmur3Bytes(new Uint8Array(0), 1)).toBe(0x514e28b7);
    expect(murmur3Bytes(enc.encode('test'), 0)).toBe(0xba6bd213);
    expect(murmur3Bytes(enc.encode('Hello, world!'), 0)).toBe(0xc0363e43);
    expect(
      murmur3Bytes(enc.encode('The quick brown fox jumps over the lazy dog'), 0x9747b28c),
    ).toBe(0x2fa826cd);
  });
  it('honours start and length', () => {
    const bytes = enc.encode('xxHello, world!yy');
    expect(murmur3Bytes(bytes, 0, 2, 13)).toBe(0xc0363e43);
  });
});

describe('rand (ADR-002 section 5)', () => {
  it('matches the test vectors', () => {
    expect(rand(1, 2, 3, 4, 5)).toBe(0x9049dd11);
    expect(rand(0, 0, 0, 0, 0)).toBe(0x388db640);
  });
  it('returns uint32 for all inputs, including large ticks and ids', () => {
    for (const tick of [0, 1, 0x7fffffff, 0x80000000, 0xffffffff]) {
      const v = rand(0xffffffff, systemKey(SystemId.MOVEMENT, 0), tick, 0xffffffff, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
      expect(Number.isInteger(v)).toBe(true);
    }
  });
  it('depends on every key component', () => {
    const base = rand(1, 2, 3, 4, 5);
    expect(rand(2, 2, 3, 4, 5)).not.toBe(base);
    expect(rand(1, 3, 3, 4, 5)).not.toBe(base);
    expect(rand(1, 2, 4, 4, 5)).not.toBe(base);
    expect(rand(1, 2, 3, 5, 5)).not.toBe(base);
    expect(rand(1, 2, 3, 4, 6)).not.toBe(base);
  });
  it('is roughly uniform: 16 buckets over 16,000 draws', () => {
    const buckets = new Uint32Array(16);
    for (let e = 0; e < 16_000; e++) {
      const b = rand(7, 6, 100, e, 0) >>> 28;
      buckets[b] = (buckets[b] ?? 0) + 1;
    }
    for (const c of buckets) {
      expect(c).toBeGreaterThan(850);
      expect(c).toBeLessThan(1150);
    }
  });
  it('system ids are fixed forever', () => {
    expect(SystemId).toEqual({
      INTENTS: 1,
      ENV: 2,
      FIELDS: 3,
      SENSING: 4,
      DECISION: 5,
      MOVEMENT: 6,
      INTERACT: 7,
      PHYSIO: 8,
      COLONY: 9,
      POPULATION: 10,
      WORLDGEN: 11,
      SPAWN: 12,
      TASKS: 13,
      TROPH: 14,
      QUEEN: 15,
      BROOD: 16,
      DEATH: 17,
      DIG: 22,
      SOIL: 23,
      FOUND: 24,
      DISEASE: 25,
      COMBAT: 26,
      WAR_AI: 27,
      WAR: 28,
      WAR_SPAWN: 29,
      PREDATOR: 30,
      PREDATOR_SPAWN: 31,
      BIRD: 32,
    });
    expect(systemKey(6, 0)).toBe(6);
    expect(systemKey(6, 1)).toBe(6 + 65536);
  });
});

describe('StateHasher', () => {
  function words(n: number): Uint32Array {
    const w = new Uint32Array(n);
    for (let i = 0; i < n; i++) w[i] = (Math.imul(i + 1, 0x9e3779b1) ^ (i << 7)) >>> 0;
    return w;
  }

  it('equals murmur3 over the little-endian bytes of the stream, per lane', () => {
    const w = words(37);
    const h = new StateHasher();
    for (const x of w) h.word(x);
    const bytes = new Uint8Array(w.buffer);
    expect(h.lanes()[0]).toBe(murmur3Bytes(bytes, HASH_SEED_A));
    expect(h.lanes()[1]).toBe(murmur3Bytes(bytes, HASH_SEED_B));
  });

  it('hashes byte ranges as zero-padded words', () => {
    const buf = new ArrayBuffer(64);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < 64; i++) u8[i] = (i * 37 + 11) & 0xff;
    const u32 = new Uint32Array(buf);
    for (const len of [0, 1, 2, 3, 4, 5, 7, 8, 9, 30]) {
      const a = new StateHasher();
      a.bytes(u32, u8, 8, len); // byte offset 8
      const padded = new Uint8Array(Math.ceil(len / 4) * 4);
      padded.set(u8.subarray(8, 8 + len));
      const b = new StateHasher();
      for (let i = 0; i < padded.length; i += 4) {
        b.word(
          (padded[i]! | (padded[i + 1]! << 8) | (padded[i + 2]! << 16) | (padded[i + 3]! << 24)) >>>
            0,
        );
      }
      expect(a.lanes()[0]).toBe(b.lanes()[0]);
      expect(a.lanes()[1]).toBe(b.lanes()[1]);
      expect(a.wordCount).toBe(Math.ceil(len / 4));
    }
  });

  it('lanes() is repeatable and non-destructive', () => {
    const h = new StateHasher();
    h.word(1);
    const a = h.lanes()[0];
    h.word(2);
    const b = h.lanes()[0];
    expect(h.lanes()[0]).toBe(b);
    expect(a).not.toBe(b);
  });

  it('reset restarts the stream and hex16 prints lane A then lane B', () => {
    const h = new StateHasher();
    h.word(5);
    h.reset();
    const empty = new StateHasher();
    expect(h.lanes()[0]).toBe(empty.lanes()[0]);
    expect(hex16(0x0000abcd, 0xdeadbeef)).toBe('0000abcddeadbeef');
    expect(hex16(0xffffffff, 0)).toBe('ffffffff00000000');
  });
});
