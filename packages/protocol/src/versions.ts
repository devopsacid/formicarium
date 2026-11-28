/**
 * Wire and layout versions (ADR-004 section 1; ADR-008 section i.1). A mismatch at `ready` is a
 * fatal error.
 *
 * Protocol 2 added the `world` message (world size, entrances, food piles). Protocol 3 (M1) adds
 * the `policy` intent, the `inspect` messages and world objects format 2. Snapshot layout 2
 * changes the meaning of aggregate words 27..199, adds visual codes and entity flag bit 3. Input
 * log 2 added capacity, ant count and scenario id to the header; log 3 adds record kind 5
 * `policy` (the header is unchanged).
 *
 * Entity layout 2 (S2-A, ADR-008 section i.4) appends columns `deathCause` and `deathTick`, the
 * scratch column `contactTick` and `Kind.CORPSE`. The sim writes the layout version into the state
 * hash header, so the bump changes the toy golden hash (header word and two zero columns only).
 */
export const PROTOCOL_VERSION = 3 as const;
export const SNAPSHOT_LAYOUT_VERSION = 2 as const;
export const INPUT_LOG_VERSION = 3 as const;
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 2 as const;
