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
 * Protocol 5 (ADR-006 section 11, ADR-007 section 8, lane M2-P2) adds the `soil` and
 * `soilSubscribe` messages, the `blueprint` intent, `inspectCell` and `cellInfo`, the `save`,
 * `saved`, `loaded` messages and `init.load`, and world objects format 4 (entrances of 7 words,
 * up to 64). Snapshot layout 4: the entity columns gain the u8 `carried` (`ENTITY_BYTES` 18),
 * aggregate words 448..470, the brood CARRIED visual bit and queen details 2 and 3. Input log 5:
 * record kind 7 `blueprint`. The save container is versioned separately (`SAVE_FORMAT_VERSION`
 * in `save-format.ts`). The entity layout stays 3.
 *
 * Snapshot layout 5 (ADR-011 section 5, lane WAR-C1): aggregates grow to 768 words
 * (`AGGREGATE_BYTES` 3,072, `ENTITY_COLUMNS_OFFSET` 3,136) with the colony table (words 512..639)
 * and the war header (640..655), and `EntityFlag` gains FIGHTING (16) and INJURED (32). The other
 * versions stay: no message, input-log record or entity column changes.
 *
 * Protocol 6 (ADR-012 section 5, lane P3) adds the `terrain` message (`terrain.ts`: height and
 * feature-kind chunks plus the object list, sent after `world` and after `loaded`), the `water`
 * message (environment-grid depths, at most 2 Hz while they change) and the optional
 * `ready.terrain` flag. The snapshot layout (5), the input log (5), the entity layout (3), the
 * save container (1) and world objects format 4 do not change.
 *
 * Protocol 7 (ADR-014, lane O1) adds the `occupancy` message (per-room counts of the subscribed
 * nest, `occupancy.ts`) and `taskOfVisual`. Nothing else changes, so files of protocol 6 stay
 * readable (`COMPATIBLE_PROTOCOLS`).
 *
 * Protocol 8 (lane skip-event, ADR-004 addendum 2026-12-21) adds the `skip` message, the `skipEnd`
 * message and the optional `status.skipping` (`skip.ts`). A skip is not an input: no intent, no log
 * record, no state change. Everything else stays, so files of protocol 6 and 7 stay readable.
 *
 * Protocol 9 (ADR-015, lane PRED-P) adds the per-run world flags (`predators.ts`: `init.predators`,
 * `ready.predators`, FLG1 header byte 41, save header @62), the `placePredator` intent (FLG1 record
 * kind 8), snapshot layout 6 (the 64-row animal block, aggregate words 656..673) and `SkipEvent`
 * 20 and 21. Input log 6 and snapshot layout 6 are read together with 5 (`COMPATIBLE_INPUT_LOGS`,
 * `COMPATIBLE_SNAPSHOT_LAYOUTS`): older files are a byte subset and load with predators off.
 *
 * Entity layout 2 (S2-A, ADR-008 section i.4) appends columns `deathCause` and `deathTick`, the
 * scratch column `contactTick` and `Kind.CORPSE`. The sim writes the layout version into the state
 * hash header, so the bump changes the toy golden hash (header word and two zero columns only).
 */
export const PROTOCOL_VERSION = 9 as const;
/**
 * Wire protocols whose saves and input logs this build reads (ADR-007 addendum 2026-12-13). Protocol
 * 7 adds only the `occupancy` message; the save body, snapshot layout 5, entity layout 3 and input
 * log 5 are the same as protocol 6, so a protocol 6 file is valid. The `ready` handshake between
 * client and worker stays strict equality with `PROTOCOL_VERSION`. Add a protocol here only when
 * its files are byte-compatible in everything but the header word.
 */
export const COMPATIBLE_PROTOCOLS: readonly number[] = [6, 7, 8, 9];
export function isCompatibleProtocol(protocol: number): boolean {
  return COMPATIBLE_PROTOCOLS.includes(protocol);
}
export const SNAPSHOT_LAYOUT_VERSION = 6 as const;
export const INPUT_LOG_VERSION = 6 as const;
/**
 * Input log versions this build reads (ADR-015 section 6.5). Log 6 only adds header byte 41 (world
 * flags; v5 had a zero high byte of the id length there) and record kind 8, so a log 5 reads as
 * a log 6 with flags 0. Used by `decodeLogHeader`, `InputLogWriter.resume` and `checkSaveHeader`.
 */
export const COMPATIBLE_INPUT_LOGS: readonly number[] = [5, 6];
export function isCompatibleInputLog(version: number): boolean {
  return COMPATIBLE_INPUT_LOGS.includes(version);
}
/**
 * Snapshot layouts a saved FILE may name (a file holds no snapshot bytes). The `ready` handshake
 * and the shared and copy readers stay strict: they accept only `SNAPSHOT_LAYOUT_VERSION`.
 */
export const COMPATIBLE_SNAPSHOT_LAYOUTS: readonly number[] = [5, 6];
export function isCompatibleSnapshotLayout(version: number): boolean {
  return COMPATIBLE_SNAPSHOT_LAYOUTS.includes(version);
}
/** Entity column layout (ADR-003 section 2); owned by the sim, mirrored here for `ready`. */
export const ENTITY_LAYOUT_VERSION = 3 as const;
/** Save container (header and body framing, ADR-007 section 3 and 6); sections version themselves. */
export const SAVE_FORMAT_VERSION = 1 as const;
