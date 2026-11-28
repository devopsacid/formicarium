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
 * Protocol 4 (ADR-009 section 8.1, lane MS-P0) adds `init.setup` (`GameSetup`), the `nestSite`
 * intent, `PolicyKey.EXPANSION`, world objects format 3 and the `nest` and `sizeTenthMm` inspect
 * words. Snapshot layout 3: aggregates grow to 512 words (`AGGREGATE_BYTES` 2,048), the entity
 * columns gain the u8 `size` (`ENTITY_BYTES` 17) and visual details 13..15 exist. Input log 4:
 * header setup kind and difficulty (bytes 42..43), record kind 6 `nestSite`. Entity layout 3 is
 * the column layout the multi-nest sim lanes build (`nest` column, `size` in 0.1 mm); until the
 * sim lane S-A lands, the sim still implements layout 2 and pins that itself (see
 * `packages/sim/src/layout-version.ts`).
 *
 * Entity layout 2 (S2-A, ADR-008 section i.4) appends columns `deathCause` and `deathTick`, the
 * scratch column `contactTick` and `Kind.CORPSE`. The sim writes the layout version into the state
 * hash header, so the bump changes the toy golden hash (header word and two zero columns only).
 */
export const PROTOCOL_VERSION = 4 as const;
export const SNAPSHOT_LAYOUT_VERSION = 3 as const;
export const INPUT_LOG_VERSION = 4 as const;
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 3 as const;
