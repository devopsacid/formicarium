/** Ant task and state ids (`task` and `taskState` columns, ADR-003 section 2). */
export const Task = {
  /** Inside the nest at the entrance; waits for a leave decision. Zero after spawn. */
  IDLE: 0,
  /** Out of the nest looking for food (state SEARCH or FOLLOW). */
  EXPLORE: 1,
  /** Carrying food home (RETURN). */
  RETURN_FOOD: 2,
  /** Going home without food (search timed out or the pile was empty). */
  RETURN_EMPTY: 3,
} as const;

/** `taskState` while `task === Task.EXPLORE`. */
export const ExploreState = {
  /** Correlated random walk; lays the home marker. */
  SEARCH: 0,
  /** Out-bound on a food trail. */
  FOLLOW: 1,
} as const;

/** `carriedType` values. */
export const Carried = { NONE: 0, FOOD: 1 } as const;

/** `taskTarget` for a pile or entrance table row: `TARGET_TABLE + index`. */
export const TARGET_TABLE = 0x80000000;
