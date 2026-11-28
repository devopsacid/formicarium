/**
 * Nest food stores (ADR-008 section a.6): bookkeeping on the Amount64 columns `storeSugar` and
 * `storePrey` of the `NestTable`. A wrapper without state of its own, so every holder of the
 * nest table sees the same numbers. All amounts are integer ng within Int32 range per call.
 *
 * Narrow interface for tasks (S2-B FORAGE unload, S2-C nurses): `deposit(nest, food, ng)` and
 * `withdraw(nest, nutrient, ng)`.
 */
import { addAmount, takeAmount } from './runtime/amount64.ts';
import { Nutrient, type NutrientId, type RuntimeFoods } from './runtime/foods.ts';
import type { NestTable } from './nest.ts';
import { MAX_COLONIES } from './world.ts';

export class NestStores {
  readonly #nests: NestTable;
  readonly #foodNutrient: Uint8Array;
  /**
   * Loads delivered, cumulative, at `nest * 2 + nutrient` (one nest per colony in M1). Counted by
   * `deposit`, the unload of a forager; hashed in the COLONY section (colony.ts).
   */
  readonly loads = new Uint32Array(MAX_COLONIES * 2);

  constructor(nests: NestTable, foods: Pick<RuntimeFoods, 'nutrient'>) {
    this.#nests = nests;
    this.#foodNutrient = foods.nutrient;
  }

  #column(nutrient: number): Float64Array {
    return nutrient === Nutrient.SUGAR ? this.#nests.storeSugar : this.#nests.storePrey;
  }

  /** Nutrient of a food index. */
  nutrientOf(food: number): NutrientId {
    return (
      this.#foodNutrient[food] === Nutrient.SUGAR ? Nutrient.SUGAR : Nutrient.PREY
    ) as NutrientId;
  }

  /** Add `ng` of `food` to the nest store of its nutrient. */
  deposit(nest: number, food: number, ng: number): void {
    const nutrient = this.nutrientOf(food);
    addAmount(this.#column(nutrient), nest, ng);
    this.loads[nest * 2 + nutrient]!++;
  }

  /** Add `ng` of a nutrient directly. */
  depositNutrient(nest: number, nutrient: number, ng: number): void {
    addAmount(this.#column(nutrient), nest, ng);
  }

  /** Remove up to `ng` of a nutrient; returns what was removed (`min(store, ng)`). */
  withdraw(nest: number, nutrient: number, ng: number): number {
    if (!Number.isInteger(ng) || ng < 0) throw new Error(`withdraw of ${ng} ng`);
    return takeAmount(this.#column(nutrient), nest, ng);
  }

  /** Current store of one nest. */
  amount(nest: number, nutrient: number): number {
    return this.#column(nutrient)[nest] as number;
  }

  /** Sum over the nests of one colony (aggregates, stimuli). */
  colonyTotal(colony: number, nutrient: number): number {
    const col = this.#column(nutrient);
    const n = this.#nests;
    let s = 0;
    for (let k = 0; k < n.count; k++) if (n.colony[k] === colony) s += col[k] as number;
    return s;
  }

  /** Sum over all nests. */
  total(nutrient: number): number {
    const col = this.#column(nutrient);
    let s = 0;
    for (let k = 0; k < this.#nests.count; k++) s += col[k] as number;
    return s;
  }
}
