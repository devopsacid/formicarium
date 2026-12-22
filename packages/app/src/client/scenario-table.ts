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
  { id: 'tutorial-meadow', capacity: 1024 },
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

/**
 * M2 nest scenarios (`scenarios-nest.json`, ADR-006 section 15): the founding runs, where the queen
 * lands, the player picks the nest site and the colony digs in, plus the tools-only rain-collapse
 * and bench ones. `app` ones are accepted in `?scenario=` and offered in the menu. The
 * scenario-table test keeps ids and capacities equal to the data package's `NEST_SCENARIOS`.
 */
export const NEST_SCENARIO_TABLE = [
  { id: 'm2-founding', capacity: 8192, app: true },
  { id: 'm2-nest', capacity: 8192, app: true },
  { id: 'm2-rain-collapse', capacity: 256, app: false },
  { id: 'bench-20k-nest', capacity: 65_536, app: false },
] as const;

/** The nest scenarios are served by the real sim (soil, rooms, blueprints, saves): accepted and offered. */
export const NEST_SCENARIOS_ENABLED = true;

/**
 * War scenarios (`scenarios-war.json`, ADR-011 section 2.2). `app` ones are offered in the menu;
 * the arena and bench ones are for the tools. `observer` scenarios (the `-watch` ids and the
 * duel) have no player colony, so the UI hides the brush. The scenario-table test keeps ids,
 * capacities, colony counts and control equal to the data package's `WAR_SCENARIOS`.
 */
export const WAR_SCENARIO_TABLE = [
  { id: 'war-symmetric', capacity: 1024, colonyCount: 2, observer: false, app: true },
  { id: 'war-symmetric-watch', capacity: 1024, colonyCount: 2, observer: true, app: true },
  { id: 'war-outnumbered', capacity: 1024, colonyCount: 2, observer: false, app: true },
  { id: 'war-outnumbered-watch', capacity: 1024, colonyCount: 2, observer: true, app: true },
  { id: 'war-pavement', capacity: 1024, colonyCount: 2, observer: false, app: true },
  { id: 'war-pavement-watch', capacity: 1024, colonyCount: 2, observer: true, app: true },
  { id: 'war-duel', capacity: 128, colonyCount: 2, observer: true, app: true },
  { id: 'war-arena-2to1', capacity: 512, colonyCount: 2, observer: true, app: false },
  { id: 'war-bench-10k', capacity: 16_384, colonyCount: 2, observer: true, app: false },
  { id: 'tutorial-duel', capacity: 128, colonyCount: 2, observer: false, app: false },
] as const;

/**
 * The war sim is merged and wired (ADR-011): the app war scenarios count as known
 * (`?scenario=`) and the menu offers them. The `stub:war*` scenarios do not depend on it.
 */
export const WAR_SCENARIOS_ENABLED = true;

/**
 * The living sim and the colony UI are merged and the ADR-008 k exit gate passes (balance log
 * Pass 6, 2026-12-02): `?scenario=m1-colony` (and the other living ids) is accepted. The menu
 * offers `m1-colony` only; the lean, cut, removed and bench ones are for the tools.
 */
export const LIVING_SCENARIOS_ENABLED = true;

/**
 * ENV scenarios (`scenarios-env.json`, ADR-012 section 3.3): L. niger on a biome's terrain. `app`
 * ones are accepted in `?scenario=` and offered in the World dialog; the bench and golden ones are
 * for the tools. The scenario-table test keeps ids, capacities and biomes equal to the data
 * package's `ENV_SCENARIOS`.
 */
export const ENV_SCENARIO_TABLE = [
  { id: 'env-garden', capacity: 8192, biome: 'garden', app: true },
  { id: 'env-forest', capacity: 8192, biome: 'forest_floor', app: true },
  { id: 'env-steppe', capacity: 8192, biome: 'steppe', app: true },
  { id: 'env-urban', capacity: 8192, biome: 'urban', app: true },
  { id: 'bench-20k-terrain', capacity: 65_536, biome: 'garden', app: false },
  { id: 'env-golden', capacity: 2048, biome: 'garden', app: false },
] as const;

/**
 * The predator switch of a scenario (ADR-015 addendum E, `predatorsSwitch` in the scenario data,
 * `x-nohash`; absent means hidden): `on` and `off` show the switch in Choose a world with that
 * default, `hidden` has no switch and the flag is off. The scenario-table test keeps this equal
 * to the data once PRED-S adds the field. `stub:predators` is the app worker's predator stub.
 */
export type PredatorsSwitch = 'on' | 'off' | 'hidden';
const SWITCH_ON: readonly string[] = ['env-garden', 'env-forest', 'env-steppe', 'env-urban'];
export const PREDATORS_STUB_SCENARIO = 'stub:predators';
export const PREDATORS_STUB_PAUSED_SCENARIO = 'stub:predators-paused';
export function predatorsSwitchOf(scenario: string): PredatorsSwitch {
  return SWITCH_ON.includes(scenario) ||
    scenario === PREDATORS_STUB_SCENARIO ||
    scenario === PREDATORS_STUB_PAUSED_SCENARIO
    ? 'on'
    : 'hidden';
}

/**
 * The real sim has predators (the wiring step of ADR-015 section 9, after PRED-S merges). While
 * false, a production build shows no switch and no tool and starts every run with the flag off;
 * dev and e2e builds (`STUBS_ENABLED`) keep both so the stub backend can be driven.
 */
export const PREDATORS_REAL_ENABLED = false;

/** The terrain sim is merged (S-TER) and the views draw it: the four environments are offered. */
export const ENV_SCENARIOS_ENABLED = true;

/**
 * The tutorial's two worlds (docs/design/tutorial-and-hints.md section 1.6). `?scenario=` accepts
 * them, but the World menu does not list them.
 */
export const TUTORIAL_SCENARIOS: readonly string[] = ['tutorial-meadow', 'tutorial-duel'];

/** Scenario ids a user may start: the toy ones, plus the living ones once enabled. */
export const KNOWN_SCENARIOS: readonly string[] = [
  ...SCENARIO_TABLE.map((s) => s.id),
  ...(LIVING_SCENARIOS_ENABLED ? LIVING_SCENARIO_TABLE.map((s) => s.id) : []),
  ...(WAR_SCENARIOS_ENABLED ? WAR_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id) : []),
  ...(NEST_SCENARIOS_ENABLED ? NEST_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id) : []),
  ...(ENV_SCENARIOS_ENABLED ? ENV_SCENARIO_TABLE.filter((s) => s.app).map((s) => s.id) : []),
  ...TUTORIAL_SCENARIOS,
];

/** Capacity used when the scenario is not in the table (stub scenarios). */
export const FALLBACK_CAPACITY = 32_768;
/** Never more than the bridge's largest buffer. */
export const MAX_CAPACITY = 65_536;

/**
 * Entity capacity for a run: the scenario's own, or room for the requested initial ants plus
 * a quarter for spawning when `?ants=` asks for more than the scenario provides.
 */
export function capacityFor(scenario: string, antCount: number | undefined): number {
  const row =
    SCENARIO_TABLE.find((s) => s.id === scenario) ??
    LIVING_SCENARIO_TABLE.find((s) => s.id === scenario) ??
    WAR_SCENARIO_TABLE.find((s) => s.id === scenario) ??
    NEST_SCENARIO_TABLE.find((s) => s.id === scenario) ??
    ENV_SCENARIO_TABLE.find((s) => s.id === scenario);
  const own = row?.capacity ?? FALLBACK_CAPACITY;
  const wanted = antCount === undefined ? 0 : Math.ceil(antCount * 1.25);
  return Math.min(MAX_CAPACITY, Math.max(own, wanted));
}
