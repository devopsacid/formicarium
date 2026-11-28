/**
 * Wire and layout versions (ADR-004 section 1). A mismatch at `ready` is a fatal error.
 * The `world` message (world size, entrances, food piles) was added without a bump: the sim
 * lane pins protocol 1 in its log tests. Bump to 2 together with those tests.
 */
export const PROTOCOL_VERSION = 1 as const;
export const SNAPSHOT_LAYOUT_VERSION = 1 as const;
export const INPUT_LOG_VERSION = 1 as const;
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 1 as const;
