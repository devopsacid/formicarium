/**
 * Wire and layout versions (ADR-004 section 1). A mismatch at `ready` is a fatal error.
 * Protocol 2 adds the `world` message (world size, entrances, food piles).
 */
export const PROTOCOL_VERSION = 2 as const;
export const SNAPSHOT_LAYOUT_VERSION = 1 as const;
export const INPUT_LOG_VERSION = 1 as const;
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 1 as const;
