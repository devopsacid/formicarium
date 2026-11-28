/**
 * The narrow interface between the FORAGE task and the nest stores (ADR-008 section a.6).
 * `NestStores` (`stores.ts`, S1-B) implements it; the forager calls `deposit` when it stands
 * in the STORE zone with a load, and `withdraw` of sugar to fill its crop before it leaves.
 */
export interface StoreApi {
  /**
   * Add `ng` of food type `food` (index in `FOOD_IDS`) to the store of nest `nest`. The store
   * is chosen by the nutrient of the food. Amount64: `ng` is an exact integer.
   */
  deposit(nest: number, food: number, ng: number): void;
  /** Remove up to `ng` of a nutrient (0 sugar, 1 prey); returns what was removed. */
  withdraw(nest: number, nutrient: number, ng: number): number;
}
