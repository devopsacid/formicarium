/** Food types at runtime (ADR-005 section 6.4). Indices are fixed forever, like `PheromoneType`. */
import type { FoodsDef } from '@formicarium/data';
import { q8 } from './convert.ts';

export const FOOD_IDS = ['honeydew', 'nectar', 'sugar', 'prey', 'seeds', 'human'] as const;
export type FoodId = (typeof FOOD_IDS)[number];
export const FOOD_COUNT = FOOD_IDS.length;

/** Nutrient ids. A pile carries one nutrient (ADR-008 a.5); the two never convert in M1. */
export const Nutrient = { SUGAR: 0, PREY: 1 } as const;
export type NutrientId = (typeof Nutrient)[keyof typeof Nutrient];

export function foodIndex(id: string): number {
  const i = (FOOD_IDS as readonly string[]).indexOf(id);
  if (i < 0) throw new Error(`unknown food ${id}`);
  return i;
}

export interface RuntimeFoods {
  readonly count: number;
  readonly ids: readonly FoodId[];
  /** Nutrient per food index. */
  readonly nutrient: Uint8Array;
  /** Sucrose equivalent per mass of food, Q8 (0 where the food has none). */
  readonly sugarFractionQ8: Uint16Array;
  /** Protein share of dry prey, Q8 (0 where not prey). */
  readonly preyProteinFractionQ8: Uint16Array;
}

export function loadFoods(foods: FoodsDef): RuntimeFoods {
  const nutrient = new Uint8Array(FOOD_COUNT);
  const sugarFractionQ8 = new Uint16Array(FOOD_COUNT);
  const preyProteinFractionQ8 = new Uint16Array(FOOD_COUNT);
  FOOD_IDS.forEach((id, i) => {
    const f = foods.foods[id];
    nutrient[i] = f.nutrient === 'sugar' ? Nutrient.SUGAR : Nutrient.PREY;
    sugarFractionQ8[i] = f.sugarFraction === undefined ? 0 : q8(f.sugarFraction);
    preyProteinFractionQ8[i] = f.preyProteinFraction === undefined ? 0 : q8(f.preyProteinFraction);
  });
  return { count: FOOD_COUNT, ids: FOOD_IDS, nutrient, sugarFractionQ8, preyProteinFractionQ8 };
}
