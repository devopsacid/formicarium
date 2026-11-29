/**
 * What the main thread must know about the scenarios before the worker starts, without
 * importing `@formicarium/data` (import boundary, ADR-004 section 1): their ids and entity
 * capacities (the snapshot buffers are sized for the capacity). `scenario-table.test.ts`
 * (in the worker folder, which may read the data) fails when this drifts from the data.
 */
export const SCENARIO_TABLE = [
  { id: 'trail-toy', capacity: 4096 },
  { id: 'two-sources', capacity: 1024 },
  { id: 'two-sources-ratio15', capacity: 1024 },
  { id: 'two-sources-ratio3', capacity: 1024 },
  { id: 'two-sources-ratio12', capacity: 1024 },
  { id: 'two-sources-equal', capacity: 1024 },
  { id: 'bench-20k', capacity: 32_768 },
] as const;

/**
 * Living-colony scenarios (`scenarios-living.json`, ADR-008 k). The table knows their capacity
 * so the client is ready, but they are not offered or accepted in the UI until the living sim
 * lands (`LIVING_SCENARIOS_ENABLED`); the scenario-table test keeps the ids and capacities equal
 * to the data package's `LIVING_SCENARIOS`.
 */
export const LIVING_SCENARIO_TABLE = [
  { id: 'm1-colony', capacity: 8192 },
  { id: 'm1-colony-lean', capacity: 8192 },
  { id: 'm1-sugar-cut', capacity: 8192 },
  { id: 'm1-protein-cut', capacity: 8192 },
  { id: 'm1-queen-removed', capacity: 8192 },
  { id: 'bench-20k-living', capacity: 65_536 },
] as const;

/** Flip when the living sim is merged and the colony UI exists (F2 to F4). */
export const LIVING_SCENARIOS_ENABLED = false;

/** Scenario ids a user may start: the toy ones, plus the living ones once enabled. */
export const KNOWN_SCENARIOS: readonly string[] = [
  ...SCENARIO_TABLE.map((s) => s.id),
  ...(LIVING_SCENARIOS_ENABLED ? LIVING_SCENARIO_TABLE.map((s) => s.id) : []),
];

/** Capacity used when the scenario is not in the table (stub scenarios). */
export const FALLBACK_CAPACITY = 32_768;
/** Never more than the bridge's largest buffer. */
export const MAX_CAPACITY = 32_768;

/**
 * Entity capacity for a run: the scenario's own, or room for the requested initial ants plus
 * a quarter for spawning when `?ants=` asks for more than the scenario provides.
 */
export function capacityFor(scenario: string, antCount: number | undefined): number {
  const row =
    SCENARIO_TABLE.find((s) => s.id === scenario) ??
    LIVING_SCENARIO_TABLE.find((s) => s.id === scenario);
  const own = row?.capacity ?? FALLBACK_CAPACITY;
  const wanted = antCount === undefined ? 0 : Math.ceil(antCount * 1.25);
  return Math.min(MAX_CAPACITY, Math.max(own, wanted));
}
