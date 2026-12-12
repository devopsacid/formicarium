import type { BiomeId } from '@formicarium/protocol';

/**
 * What the main thread must know about the biomes without importing `@formicarium/data` (import
 * boundary, ADR-004 section 1): the playable scenario of each biome. Ids and order are the
 * protocol's `BIOME_IDS`; `biome-table.test.ts` (in the worker folder, which may read the data)
 * fails when this drifts from the data.
 */
export const BIOME_TABLE = [
  { id: 'garden', scenario: 'env-garden' },
  { id: 'forest_floor', scenario: 'env-forest' },
  { id: 'steppe', scenario: 'env-steppe' },
  { id: 'urban', scenario: 'env-urban' },
] as const satisfies readonly { id: BiomeId; scenario: string }[];

/** Scenarios with a biome besides the four playable ones (tools and the golden). */
const OTHER_BIOME_SCENARIOS: Readonly<Record<string, BiomeId>> = {
  'bench-20k-terrain': 'garden',
  'env-golden': 'garden',
};

/** The biome a scenario plays on, or null for the worlds without terrain. */
export function biomeOfScenario(scenario: string): BiomeId | null {
  return (
    BIOME_TABLE.find((b) => b.scenario === scenario)?.id ?? OTHER_BIOME_SCENARIOS[scenario] ?? null
  );
}
