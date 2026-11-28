import {
  EntityFlag,
  Hdr,
  ZoneKind,
  createSlotViews,
  slotByteLength,
  type FoodPile,
  type Nest,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  ENTITY_INDEX_BITS,
  entityFlagsOf,
  entityIdAt,
  pickEntity,
  pickPile,
  pickZone,
} from './hit-test.ts';

const C = 16;
const PU = 256;
function slot(): SlotViews {
  return createSlotViews(new ArrayBuffer(slotByteLength(C)), 0, C);
}
function put(s: SlotViews, i: number, xCm: number, yCm: number, layer = 0, flags = 1, gen = 1) {
  s.posX[i] = Math.round(xCm * PU);
  s.posY[i] = Math.round(yCm * PU);
  s.layer[i] = layer;
  s.gen[i] = gen;
  s.flags[i] = flags;
  s.header[Hdr.HWM] = Math.max(s.header[Hdr.HWM] as number, i + 1);
}

describe('pickEntity', () => {
  it('picks the nearest alive entity of the layer within the radius', () => {
    const s = slot();
    put(s, 0, 10, 10);
    put(s, 1, 10.3, 10);
    put(s, 2, 10.1, 10.1, 2); // other layer
    put(s, 3, 10.05, 10, 0, 0); // dead
    expect(pickEntity(s, 0, 10.25, 10, 0.5)?.index).toBe(1);
    expect(pickEntity(s, 2, 10.2, 10.1, 0.5)?.index).toBe(2);
  });
  it('returns null outside the radius or on an empty view', () => {
    const s = slot();
    expect(pickEntity(s, 0, 1, 1, 5)).toBeNull();
    put(s, 0, 10, 10);
    expect(pickEntity(s, 0, 11, 10, 0.5)).toBeNull();
    expect(pickEntity(s, 0, 10.4, 10, 0.5)?.index).toBe(0);
  });
  it('breaks ties by the lower index and reports the distance', () => {
    const s = slot();
    put(s, 4, 5, 5);
    put(s, 2, 5, 5);
    const hit = pickEntity(s, 0, 5, 5, 1);
    expect(hit?.index).toBe(2);
    expect(hit?.distCm).toBe(0);
  });
  it('builds the entity id from generation and index', () => {
    const s = slot();
    put(s, 3, 5, 5, 0, 1, 7);
    const hit = pickEntity(s, 0, 5, 5, 1);
    expect(hit?.id).toBe(7 * 2 ** ENTITY_INDEX_BITS + 3);
    expect(entityIdAt(s, 3)).toBe(7 * 2 ** ENTITY_INDEX_BITS + 3);
  });
  it('ignores indices past the high-water mark', () => {
    const s = slot();
    put(s, 0, 5, 5);
    s.header[Hdr.HWM] = 0;
    expect(pickEntity(s, 0, 5, 5, 1)).toBeNull();
  });
});

describe('entityFlagsOf', () => {
  it('returns the flags of a live entity and null for a stale or dead id', () => {
    const s = slot();
    put(s, 1, 5, 5, 0, EntityFlag.ALIVE | EntityFlag.STARVING, 3);
    const id = 3 * 2 ** ENTITY_INDEX_BITS + 1;
    expect(entityFlagsOf(s, id)).toBe(EntityFlag.ALIVE | EntityFlag.STARVING);
    expect(entityFlagsOf(s, 4 * 2 ** ENTITY_INDEX_BITS + 1)).toBeNull(); // other generation
    expect(entityFlagsOf(s, 3 * 2 ** ENTITY_INDEX_BITS + 9)).toBeNull(); // past hwm
    s.flags[1] = 0;
    expect(entityFlagsOf(s, id)).toBeNull();
    expect(entityFlagsOf(s, 0)).toBeNull();
  });
});

const pile = (x: number, y: number, radiusCm: number, layer = 0): FoodPile => ({
  x: x * PU,
  y: y * PU,
  layer,
  radiusPu: radiusCm * PU,
  amount: 100,
});

describe('pickPile', () => {
  it('hits inside the pile disc and within the minimum radius of a small pile', () => {
    const piles = [pile(50, 50, 3), pile(80, 50, 0.1)];
    expect(pickPile(piles, 0, 51, 51, 0.2)).toBe(0);
    expect(pickPile(piles, 0, 80.5, 50, 0.6)).toBe(1); // tiny pile, forgiving radius
    expect(pickPile(piles, 0, 60, 50, 0.6)).toBeNull();
  });
  it('only looks at piles of the viewed layer, nearest first', () => {
    const piles = [pile(50, 50, 4), pile(52, 50, 4)];
    expect(pickPile(piles, 0, 51.5, 50, 0.1)).toBe(1);
    expect(pickPile(piles, 2, 51.5, 50, 0.1)).toBeNull();
  });
});

const nest: Nest = {
  layer: 2,
  colony: 0,
  entrance: 0,
  widthPu: 60 * PU,
  heightPu: 40 * PU,
  portalX: 0,
  portalY: 0,
  middenX: 0,
  middenY: 0,
  zones: [
    { kind: ZoneKind.QUEEN, x0: 30 * PU, y0: 0, x1: 50 * PU, y1: 20 * PU },
    { kind: ZoneKind.BROOD, x0: 10 * PU, y0: 10 * PU, x1: 40 * PU, y1: 30 * PU },
  ],
};

describe('pickZone', () => {
  it('finds the zone under a nest-frame point on the nest layer, the later zone winning overlaps', () => {
    expect(pickZone([nest], 2, 45, 5)).toEqual({ nest: 0, zone: 0, kind: ZoneKind.QUEEN });
    expect(pickZone([nest], 2, 20, 20)).toEqual({ nest: 0, zone: 1, kind: ZoneKind.BROOD });
    expect(pickZone([nest], 2, 35, 15)).toEqual({ nest: 0, zone: 1, kind: ZoneKind.BROOD });
  });
  it('is null on the surface, on another layer and outside every zone', () => {
    expect(pickZone([nest], 0, 45, 5)).toBeNull();
    expect(pickZone([nest], 3, 45, 5)).toBeNull();
    expect(pickZone([nest], 2, 2, 38)).toBeNull();
  });
});
