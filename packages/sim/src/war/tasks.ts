/**
 * War task ids in TOY id space (ADR-011 section 3.1, ADR-003 addendum): the M0 tasks are 0-3
 * (`Task`), the war adds 4-8. A living colony's `TaskId` is a separate id space; the two never
 * meet in one run.
 */
export const WarTask = {
  /** Follows the own colony's alarm gradient toward a fight. */
  RESPOND: 4,
  /** Holds an enemy worker (`taskTarget` = its entity id). */
  FIGHT: 5,
  /** Walks to an enemy entrance (`taskTarget` = entrance index + 1). */
  RAID: 6,
  /** Carries an enemy corpse or loot to the own entrance. */
  CARRY: 7,
  /** Kind CORPSE slot kept in the spatial hash until picked up or decayed. */
  CORPSE: 8,
} as const;

/** `taskState` of a RETURN_EMPTY ant that left a fight: it does not engage until it is home. */
export const FLED_STATE = 1;

/** `nestState` values (aggregate word `NEST_STATE`). */
export const NestWar = { OK: 0, UNDER_ATTACK: 1, BREACHED: 2, RAIDED_OUT: 3 } as const;
/** War state header values. */
export const WarPhase = { NONE: 0, RUNNING: 1, ENDED: 2 } as const;
/** Battle end reasons. */
export const WarEnd = { NONE: 0, ELIMINATION: 1, RAIDED_OUT: 2, TIMEOUT: 3 } as const;
/** `winner` word when there is none (draw, or not decided yet) and `playerColony` of an observer. */
export const NO_COLONY = 255;
/** Control per colony (aggregate word `CONTROL`). */
export const WarControlCode = { NONE: 0, PLAYER: 1, AI: 2 } as const;
