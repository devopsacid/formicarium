import { describe, expect, it } from 'vitest';
import {
  AGGREGATE_BYTES,
  CONTROL_BYTES,
  ENTITY_COLUMNS_OFFSET,
  NO_SLOT,
  PAIR_EMPTY,
  SLOT_COUNT,
  createSlotViews,
  lowestFreeSlot,
  nextPairSeq,
  packPair,
  pairLatest,
  pairMask,
  pairPrev,
  pairSeq,
  slotByteLength,
  slotByteOffset,
  slotColumnOffsets,
  snapshotByteLength,
} from './snapshot-layout.ts';

describe('snapshot layout (version 4)', () => {
  it('matches the ADR numbers', () => {
    expect(ENTITY_COLUMNS_OFFSET).toBe(2112);
    expect(AGGREGATE_BYTES).toBe(2048);
    expect(slotByteLength(32768)).toBe(2112 + 18 * 32768);
    expect(slotByteLength(32768) / (1024 * 1024)).toBeCloseTo(0.56, 2);
    expect(snapshotByteLength(32768)).toBe(64 + 5 * slotByteLength(32768));
  });

  it('keeps slot sizes multiples of 64 for any capacity', () => {
    for (const c of [0, 1, 3, 4, 5, 63, 100, 5000, 32768]) {
      expect(slotByteLength(c) % 64).toBe(0);
      expect(slotByteLength(c)).toBeGreaterThanOrEqual(2112 + 18 * c);
      expect(slotByteLength(c)).toBeLessThan(2112 + 18 * c + 64);
    }
  });

  it('places columns contiguously, aligned and inside the slot', () => {
    for (const c of [1, 3, 7, 1000, 32768]) {
      const o = slotColumnOffsets(c);
      expect(o.posX % 4).toBe(0);
      expect(o.posY).toBe(o.posX + 4 * c);
      expect(o.heading).toBe(o.posY + 4 * c);
      expect(o.heading % 2).toBe(0);
      expect(o.gen).toBe(o.heading + 2 * c);
      expect(o.layer).toBe(o.gen + 2 * c);
      expect(o.flags).toBe(o.layer + c);
      expect(o.colony).toBe(o.flags + c);
      expect(o.visual).toBe(o.colony + c);
      expect(o.size).toBe(o.visual + c);
      expect(o.carried).toBe(o.size + c);
      expect(o.carried + c).toBe(2112 + 18 * c);
    }
  });

  it('creates non-overlapping views in every slot of a buffer', () => {
    const c = 37;
    const buf = new ArrayBuffer(snapshotByteLength(c));
    const bytes = slotByteLength(c);
    const slots = Array.from({ length: SLOT_COUNT }, (_, s) =>
      createSlotViews(buf, slotByteOffset(bytes, s), c),
    );
    slots.forEach((v, s) => {
      v.header[0] = s + 1;
      v.aggregates[255] = -(s + 1);
      v.posX.fill(s + 10);
      v.posY.fill(s + 20);
      v.heading.fill(s + 30);
      v.gen.fill(s + 40);
      v.layer.fill(s + 50);
      v.flags.fill(s + 60);
      v.colony.fill(s + 70);
      v.visual.fill(s + 80);
      v.size.fill(s + 90);
    });
    slots.forEach((v, s) => {
      expect(v.header[0]).toBe(s + 1);
      expect(v.aggregates[255]).toBe(-(s + 1));
      expect(new Set(v.posX)).toEqual(new Set([s + 10]));
      expect(new Set(v.posY)).toEqual(new Set([s + 20]));
      expect(new Set(v.heading)).toEqual(new Set([s + 30]));
      expect(new Set(v.gen)).toEqual(new Set([s + 40]));
      expect(new Set(v.layer)).toEqual(new Set([s + 50]));
      expect(new Set(v.flags)).toEqual(new Set([s + 60]));
      expect(new Set(v.colony)).toEqual(new Set([s + 70]));
      expect(new Set(v.visual)).toEqual(new Set([s + 80]));
      expect(new Set(v.size)).toEqual(new Set([s + 90]));
    });
    expect(CONTROL_BYTES).toBe(64);
  });
});

describe('PAIR word', () => {
  it('packs and unpacks all fields including the sign bit', () => {
    for (const seq of [0, 1, 255, 0x7fffff, 0x800000, 0xffffff]) {
      for (const latest of [0, 4]) {
        for (const prev of [0, 3, NO_SLOT]) {
          const p = packPair(seq, latest, prev) | 0; // as stored in an Int32Array
          expect(pairSeq(p)).toBe(seq);
          expect(pairLatest(p)).toBe(latest);
          expect(pairPrev(p)).toBe(prev);
        }
      }
    }
  });

  it('wraps the sequence at 24 bits', () => {
    expect(nextPairSeq(packPair(0xffffff, 1, 2) | 0)).toBe(0);
    expect(nextPairSeq(packPair(41, 1, 2))).toBe(42);
  });

  it('starts empty', () => {
    expect(pairLatest(PAIR_EMPTY)).toBe(NO_SLOT);
    expect(pairPrev(PAIR_EMPTY)).toBe(NO_SLOT);
    expect(pairSeq(PAIR_EMPTY)).toBe(0);
    expect(pairMask(packPair(1, 2, NO_SLOT))).toBe(0b100);
    expect(pairMask(packPair(1, 2, 0))).toBe(0b101);
  });

  it('always finds a free slot: latest, previous and a held pair leave one of five', () => {
    for (let latest = 0; latest < SLOT_COUNT; latest++) {
      for (let prev = 0; prev < SLOT_COUNT; prev++) {
        if (prev === latest) continue;
        for (let h0 = 0; h0 < SLOT_COUNT; h0++) {
          for (let h1 = 0; h1 < SLOT_COUNT; h1++) {
            if (h0 === h1) continue;
            const busy = pairMask(packPair(1, latest, prev)) | (1 << h0) | (1 << h1);
            const s = lowestFreeSlot(busy);
            expect(s).toBeGreaterThanOrEqual(0);
            expect(busy & (1 << s)).toBe(0);
          }
        }
      }
    }
    expect(lowestFreeSlot(0b11111)).toBe(-1);
    expect(lowestFreeSlot(0b10111)).toBe(3);
  });
});
