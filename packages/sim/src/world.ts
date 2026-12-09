/**
 * World tables (ADR-003 section 3): the flat surface, nest entrances and finite food piles as
 * fixed-size table rows, plus colony statistics. All are part of the state hash.
 *
 * Format 1 is the M0 (toy) table: pile stock in plain units, hashed as one word per field.
 * Format 2 (ADR-008 section a.5, living scenarios) adds the pile nutrient, food type, cap and
 * renewal rate; stocks are ng held as exact integers in a Float64 (Amount64, ADR-002) and hashed
 * as two words, low word first.
 */
import type { StateHasher } from './hash.ts';
import type { HashSection } from './sim.ts';
import { HashTag } from './sim.ts';

export const MAX_FOOD_PILES = 64;

/** Side of the pile reject grid (`WorldTables.pileNear`). */
const PILE_GRID = 64;
export const MAX_ENTRANCES = 16;
export const MAX_COLONIES = 8;

/** Optional pile fields (format 2). */
export interface PileExtra {
  nutrient?: number;
  food?: number;
  /** Stock cap; defaults to the initial stock. */
  cap?: number;
  /** Renewal, ng per tick in Q8; default 0. */
  renewQ8?: number;
}

/** Piles are renewed every this many ticks (ADR-008 section a.5). */
export const PILE_RENEW_PERIOD = 10;

export class WorldTables {
  /** Map extent in pu (x east, y south, origin at the corner). */
  readonly widthPu: number;
  readonly heightPu: number;

  pileCount = 0;
  readonly pileX = new Int32Array(MAX_FOOD_PILES);
  readonly pileY = new Int32Array(MAX_FOOD_PILES);
  readonly pileLayer = new Uint8Array(MAX_FOOD_PILES);
  readonly pileRadiusPu = new Int32Array(MAX_FOOD_PILES);
  /**
   * Remaining stock: food units (format 1) or ng (format 2). An Amount64: an exact non-negative
   * integer in a Float64, changed only by adding or subtracting Int32-range integers.
   */
  readonly pileStock = new Float64Array(MAX_FOOD_PILES);
  /** The M0 name of `pileStock` (the same array). */
  readonly pileAmount: Float64Array = this.pileStock;
  /** `Nutrient` id: 0 sugar, 1 prey. */
  readonly pileNutrient = new Uint8Array(MAX_FOOD_PILES);
  /** Food type index (scenario `foods` order). */
  readonly pileFood = new Uint8Array(MAX_FOOD_PILES);
  /** Stock cap (Amount64); renewal stops there. */
  readonly pileCap = new Float64Array(MAX_FOOD_PILES);
  /** Renewal in ng per tick, Q8. */
  readonly pileRenewQ8 = new Int32Array(MAX_FOOD_PILES);
  /** Quality 0..255; scales the food trail laid by carriers. */
  readonly pileQualityQ8 = new Uint8Array(MAX_FOOD_PILES);

  /**
   * Coarse reject grid for `pileNear`: PILE_GRID x PILE_GRID cells, 1 where some pile disc overlaps
   * the cell. Derived from the pile rows (not hashed or saved); rebuilt by `addPile`.
   */
  readonly #pileCells = new Uint8Array(PILE_GRID * PILE_GRID);
  readonly #cellPu: number;

  entranceCount = 0;
  readonly entranceX = new Int32Array(MAX_ENTRANCES);
  readonly entranceY = new Int32Array(MAX_ENTRANCES);
  readonly entranceLayer = new Uint8Array(MAX_ENTRANCES);
  readonly entranceColony = new Uint8Array(MAX_ENTRANCES);

  /** 1 = M0 table and hash layout, 2 = living (ADR-008). */
  readonly format: 1 | 2;

  constructor(widthPu: number, heightPu: number, format: 1 | 2 = 1) {
    this.widthPu = widthPu;
    this.heightPu = heightPu;
    this.format = format;
    const m = widthPu > heightPu ? widthPu : heightPu;
    this.#cellPu = Math.max(1, Math.ceil(m / PILE_GRID));
  }

  /**
   * False only when no pile disc can contain (x, y): a conservative test (clamped grid cells), so a
   * caller may skip its full pile scan on false without changing any result.
   */
  pileNear(x: number, y: number): boolean {
    const cell = this.#cellPu;
    let cx = Math.floor(x / cell);
    let cy = Math.floor(y / cell);
    cx = cx < 0 ? 0 : cx >= PILE_GRID ? PILE_GRID - 1 : cx;
    cy = cy < 0 ? 0 : cy >= PILE_GRID ? PILE_GRID - 1 : cy;
    return this.#pileCells[cy * PILE_GRID + cx] === 1;
  }

  #markPile(i: number): void {
    const cell = this.#cellPu;
    const x = this.pileX[i] as number;
    const y = this.pileY[i] as number;
    const r = this.pileRadiusPu[i] as number;
    const clamp = (v: number): number => (v < 0 ? 0 : v >= PILE_GRID ? PILE_GRID - 1 : v);
    const x0 = clamp(Math.floor((x - r) / cell));
    const x1 = clamp(Math.floor((x + r) / cell));
    const y0 = clamp(Math.floor((y - r) / cell));
    const y1 = clamp(Math.floor((y + r) / cell));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) this.#pileCells[cy * PILE_GRID + cx] = 1;
  }

  addPile(
    xPu: number,
    yPu: number,
    layer: number,
    radiusPu: number,
    amount: number,
    qualityQ8: number,
    extra: PileExtra = {},
  ): number {
    const i = this.pileCount;
    if (i >= MAX_FOOD_PILES) throw new Error(`at most ${MAX_FOOD_PILES} food piles`);
    this.pileX[i] = xPu;
    this.pileY[i] = yPu;
    this.pileLayer[i] = layer;
    this.pileRadiusPu[i] = radiusPu;
    this.pileStock[i] = amount;
    this.pileQualityQ8[i] = qualityQ8;
    this.pileNutrient[i] = extra.nutrient ?? 0;
    this.pileFood[i] = extra.food ?? 0;
    this.pileCap[i] = extra.cap ?? amount;
    this.pileRenewQ8[i] = extra.renewQ8 ?? 0;
    this.pileCount = i + 1;
    this.#markPile(i);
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
    for (let i = 0; i < this.pileCount; i++) sum += this.pileStock[i] as number;
    return sum;
  }

  /** Remove up to `amount` from pile `i`; returns what was taken. */
  takeFromPile(i: number, amount: number): number {
    const have = this.pileStock[i] as number;
    const taken = amount < have ? amount : have;
    this.pileStock[i] = have - taken;
    return taken;
  }

  /**
   * Renewal step, called every `PILE_RENEW_PERIOD` ticks from the env phase:
   * `stock = min(cap, stock + (renewQ8 * 10 >> 8))`. A pile above its cap is left alone.
   */
  renewPiles(): void {
    for (let i = 0, n = this.pileCount; i < n; i++) {
      const r = this.pileRenewQ8[i] as number;
      if (r === 0) continue;
      const stock = this.pileStock[i] as number;
      const cap = this.pileCap[i] as number;
      if (stock >= cap) continue;
      const next = stock + ((r * PILE_RENEW_PERIOD) >> 8);
      this.pileStock[i] = next < cap ? next : cap;
    }
  }

  /** Scenario event `cutNutrient`: stock and renewal of every pile of that nutrient go to 0. */
  cutNutrient(nutrient: number): void {
    for (let i = 0, n = this.pileCount; i < n; i++) {
      if (this.pileNutrient[i] !== nutrient) continue;
      this.pileStock[i] = 0;
      this.pileRenewQ8[i] = 0;
    }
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

const TWO32 = 4_294_967_296;

/** Write an Amount64 as two words, low first. */
export function amount64Words(h: StateHasher, v: number): void {
  h.word(v % TWO32);
  h.word(Math.floor(v / TWO32));
}

export function worldSection(t: WorldTables): HashSection {
  const pileWords = t.format === 2 ? 12 : 6;
  return {
    tag: HashTag.WORLD,
    wordCount: () => 4 + t.pileCount * pileWords + t.entranceCount * 4,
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
        if (t.format === 2) amount64Words(h, t.pileStock[i] as number);
        else h.word(t.pileStock[i] as number);
        h.word(t.pileQualityQ8[i] as number);
        if (t.format === 2) {
          h.word(t.pileNutrient[i] as number);
          h.word(t.pileFood[i] as number);
          amount64Words(h, t.pileCap[i] as number);
          h.word(t.pileRenewQ8[i] as number);
        }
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
