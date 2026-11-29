import { describe, expect, it } from 'vitest';
import {
  MAX_ENTRANCES,
  MAX_FOOD_PILES,
  decodeWorldObjects,
  encodeWorldObjects,
  worldObjectsEqual,
  type WorldObjects,
} from './world-objects.ts';
import {
  FIELD_CHUNK_PU,
  PU_PER_CM,
  decodeFieldKey,
  fieldKey,
  focusRectForViewCm,
} from './fields.ts';
import { PheromoneType } from './intents.ts';

const sample: WorldObjects = {
  widthPu: 768_000,
  heightPu: 512_000,
  entrances: [{ x: 1000, y: 2000, layer: 0, colony: 1 }],
  piles: [
    { x: 5, y: -6, layer: 0, radiusPu: 1280, amount: 90_000 },
    { x: 7, y: 8, layer: 0, radiusPu: 640, amount: 0 },
  ],
};

describe('world objects message', () => {
  it('round-trips size, entrances and piles', () => {
    const buf = encodeWorldObjects(sample);
    expect(decodeWorldObjects(buf)).toEqual({
      ...sample,
      entrances: [{ x: 1000, y: 2000, layer: 0, colony: 1, nest: 255, flags: 1, moundCells: 0 }],
      piles: sample.piles.map((p) => ({
        ...p,
        nutrient: 0,
        storeKind: 0,
        food: 0,
        capUg: p.amount,
      })),
      nests: [],
    });
  });
  it('clamps to the table maxima', () => {
    const many: WorldObjects = {
      ...sample,
      entrances: Array.from({ length: 100 }, (_, i) => ({ x: i, y: i, layer: 0, colony: 0 })),
      piles: Array.from({ length: 100 }, (_, i) => ({
        x: i,
        y: i,
        layer: 0,
        radiusPu: 1,
        amount: i,
      })),
    };
    const out = decodeWorldObjects(encodeWorldObjects(many));
    expect(out.entrances).toHaveLength(MAX_ENTRANCES);
    expect(out.piles).toHaveLength(MAX_FOOD_PILES);
  });
  it('compares by value', () => {
    expect(worldObjectsEqual(sample, decodeWorldObjects(encodeWorldObjects(sample)))).toBe(true);
    const changed = { ...sample, piles: [{ ...sample.piles[0]!, amount: 1 }, sample.piles[1]!] };
    expect(worldObjectsEqual(sample, changed)).toBe(false);
  });
  it('rejects a buffer with a wrong header', () => {
    expect(() => decodeWorldObjects(new ArrayBuffer(8))).toThrow();
  });
});

describe('field keys', () => {
  it('encodes and decodes per ADR-003 section 3', () => {
    const key = fieldKey(1, 2, PheromoneType.NoEntry, 5, 9);
    expect(key).toBe((((1 * 256 + 2) * 16 + 4) * 4096 + 9) * 4096 + 5);
    expect(decodeFieldKey(key)).toEqual({
      layer: 1,
      colony: 2,
      type: PheromoneType.NoEntry,
      cx: 5,
      cy: 9,
    });
    const big = fieldKey(255, 255, 15, 4095, 4095);
    expect(big).toBeLessThan(2 ** 44);
    expect(decodeFieldKey(big)).toEqual({ layer: 255, colony: 255, type: 15, cx: 4095, cy: 4095 });
  });
  it('maps a view rectangle in cm to an inclusive chunk rectangle', () => {
    expect(FIELD_CHUNK_PU).toBe(128 * PU_PER_CM);
    expect(focusRectForViewCm(0, 0, 100, 100, 3000, 3000)).toEqual({
      cx0: 0,
      cy0: 0,
      cx1: 0,
      cy1: 0,
    });
    expect(focusRectForViewCm(120, 10, 260, 400, 3000, 3000)).toEqual({
      cx0: 0,
      cy0: 0,
      cx1: 2,
      cy1: 3,
    });
    // clamped to the world
    expect(focusRectForViewCm(-50, -50, 99999, 99999, 300, 300)).toEqual({
      cx0: 0,
      cy0: 0,
      cx1: 2,
      cy1: 2,
    });
  });
});
