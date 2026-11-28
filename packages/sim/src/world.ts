/**
 * World tables (ADR-003 section 3): the flat surface, nest entrances and finite food piles as
 * fixed-size table rows, plus colony statistics. All are part of the state hash.
 */
import type { StateHasher } from './hash.ts';
import type { HashSection } from './sim.ts';
import { HashTag } from './sim.ts';

export const MAX_FOOD_PILES = 64;
export const MAX_ENTRANCES = 16;
export const MAX_COLONIES = 8;

export class WorldTables {
  /** Map extent in pu (x east, y south, origin at the corner). */
  readonly widthPu: number;
  readonly heightPu: number;

  pileCount = 0;
  readonly pileX = new Int32Array(MAX_FOOD_PILES);
  readonly pileY = new Int32Array(MAX_FOOD_PILES);
  readonly pileLayer = new Uint8Array(MAX_FOOD_PILES);
  readonly pileRadiusPu = new Int32Array(MAX_FOOD_PILES);
  /** Remaining food units. */
  readonly pileAmount = new Int32Array(MAX_FOOD_PILES);
  /** Quality 0..255; scales the food trail laid by carriers. */
  readonly pileQualityQ8 = new Uint8Array(MAX_FOOD_PILES);

  entranceCount = 0;
  readonly entranceX = new Int32Array(MAX_ENTRANCES);
  readonly entranceY = new Int32Array(MAX_ENTRANCES);
  readonly entranceLayer = new Uint8Array(MAX_ENTRANCES);
  readonly entranceColony = new Uint8Array(MAX_ENTRANCES);

  constructor(widthPu: number, heightPu: number) {
    this.widthPu = widthPu;
    this.heightPu = heightPu;
  }

  addPile(
    xPu: number,
    yPu: number,
    layer: number,
    radiusPu: number,
    amount: number,
    qualityQ8: number,
  ): number {
    const i = this.pileCount;
    if (i >= MAX_FOOD_PILES) throw new Error(`at most ${MAX_FOOD_PILES} food piles`);
    this.pileX[i] = xPu;
    this.pileY[i] = yPu;
    this.pileLayer[i] = layer;
    this.pileRadiusPu[i] = radiusPu;
    this.pileAmount[i] = amount;
    this.pileQualityQ8[i] = qualityQ8;
    this.pileCount = i + 1;
    return i;
  }

  addEntrance(xPu: number, yPu: number, layer: number, colony: number): number {
    const i = this.entranceCount;
    if (i >= MAX_ENTRANCES) throw new Error(`at most ${MAX_ENTRANCES} entrances`);
    this.entranceX[i] = xPu;
    this.entranceY[i] = yPu;
    this.entranceLayer[i] = layer;
    this.entranceColony[i] = colony;
    this.entranceCount = i + 1;
    return i;
  }

  foodRemaining(): number {
    let sum = 0;
    for (let i = 0; i < this.pileCount; i++) sum += this.pileAmount[i] as number;
    return sum;
  }

  /** Remove up to `amount` units from pile `i`; returns what was taken. */
  takeFromPile(i: number, amount: number): number {
    const have = this.pileAmount[i] as number;
    const taken = amount < have ? amount : have;
    this.pileAmount[i] = have - taken;
    return taken;
  }
}

/** Per-colony statistics that are part of the state (hash section COLONY). */
export class ColonyStats {
  readonly colonyCount: number;
  /** Food units delivered to the entrance, cumulative. */
  readonly foodDelivered: Int32Array;
  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    this.foodDelivered = new Int32Array(colonyCount);
  }
  totalDelivered(): number {
    let s = 0;
    for (let c = 0; c < this.colonyCount; c++) s += this.foodDelivered[c] as number;
    return s;
  }
}

export function worldSection(t: WorldTables): HashSection {
  return {
    tag: HashTag.WORLD,
    wordCount: () => 4 + t.pileCount * 6 + t.entranceCount * 4,
    write(h: StateHasher) {
      h.word(t.widthPu);
      h.word(t.heightPu);
      h.word(t.pileCount);
      h.word(t.entranceCount);
      for (let i = 0; i < t.pileCount; i++) {
        h.word(t.pileX[i] as number);
        h.word(t.pileY[i] as number);
        h.word(t.pileLayer[i] as number);
        h.word(t.pileRadiusPu[i] as number);
        h.word(t.pileAmount[i] as number);
        h.word(t.pileQualityQ8[i] as number);
      }
      for (let i = 0; i < t.entranceCount; i++) {
        h.word(t.entranceX[i] as number);
        h.word(t.entranceY[i] as number);
        h.word(t.entranceLayer[i] as number);
        h.word(t.entranceColony[i] as number);
      }
    },
  };
}

export function colonySection(s: ColonyStats): HashSection {
  return {
    tag: HashTag.COLONY,
    wordCount: () => 1 + s.colonyCount,
    write(h: StateHasher) {
      h.word(s.colonyCount);
      for (let c = 0; c < s.colonyCount; c++) h.word(s.foodDelivered[c] as number);
    },
  };
}
