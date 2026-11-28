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
 * `ENTITY_LAYOUT_VERSION` stays 1 in F0 on purpose: the sim writes it into the state hash header,
 * so changing it here would change the golden hash. The sim lane that adds columns 37 and 38
 * (ADR-008 S2-A) bumps it to 2 together with the new hash.
 */
export const PROTOCOL_VERSION = 3 as const;
export const SNAPSHOT_LAYOUT_VERSION = 2 as const;
export const INPUT_LOG_VERSION = 3 as const;
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 1 as const;
