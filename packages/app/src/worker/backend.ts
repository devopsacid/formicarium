import type {
  Intent,
  PheromoneType,
  SaveHeader,
  SlotViews,
  WorldObjects,
} from '@formicarium/protocol';
import type { TerrainSource } from './terrain-stream.ts';

export interface SimInitOptions {
  seed: number;
  scenario: string;
  /** Initial ants; undefined = the scenario's own count. */
  antCount?: number;
  /**
   * The run's predators flag (`init.predators`, ADR-015 section 6.4). Undefined = off. A backend
   * without predators ignores it and reports `predators` false.
   */
  predators?: boolean;
  /** Data bundle bytes as sent in `init`. */
  data: ArrayBuffer;
  /** Entity capacity; the snapshot buffers are sized for it. */
  capacity: number;
}

/** Display-only facts of a save (header metadata JSON, ADR-007 section 3.1); not hashed. */
export interface SaveDisplayMeta {
  /** 1-based game day at the save tick. */
  gameDay: number;
  workers: number;
  queenAlive: boolean;
  nests: number;
}

/**
 * What `SimBackend.saveState` returns (ADR-007 sections 2 to 4): the sim's state at a tick
 * boundary, already framed as an uncompressed body. The worker's save host adds compression,
 * the checksum and the 64-byte header (`worker/save-host.ts`); the sim never compresses.
 */
export interface SaveSnapshot {
  /** Scenario id, or `<biome>/<start>` for a composed setup (ASCII, at most 255 bytes). */
  id: string;
  /** `SetupKind`: 0 named scenario, 1 composed setup. */
  setupKind: number;
  /** `WorldFlag` bits of the run (the save header word at byte 62); absent means 0. */
  worldFlags?: number;
  /** Difficulty of a composed setup; 0 for a scenario. */
  difficulty: number;
  seed: number;
  /** `nextTick`: ticks executed. */
  tick: number;
  capacity: number;
  antCount: number;
  /** ADR-005 section 8 data hash of the run. */
  dataHash: number;
  /** State hash at `tick` (ADR-002 section 7). */
  hashA: number;
  hashB: number;
  /** The embedded log restarts at `tick` (header flag bit1). */
  rebased: boolean;
  /** `encodeSaveBody(records)`: sections ascending, optional PENDING, LOG. A copy the host owns. */
  body: Uint8Array;
  meta: SaveDisplayMeta;
}

/** A verified file handed to `SimBackend.loadState`: header decoded, body inflated and checksummed. */
export interface LoadedSave {
  header: SaveHeader;
  /** The uncompressed body; `parseSaveBody` frames it. */
  body: Uint8Array;
}

/** What `SimBackend.loadState` reports: the state hash it recomputed after loading. */
export interface LoadResult {
  hashA: number;
  hashB: number;
  /** The embedded log was rebased (header flag bit1). */
  rebased: boolean;
}

/**
 * The only surface the worker bridge needs from a simulation. The stub in `stub-backend.ts`
 * and the real kernel in `packages/sim` both implement it; the bridge never imports `sim`.
 */
export interface SimBackend {
  /** Entity capacity (equals `SimInitOptions.capacity` after `init`). */
  readonly capacity: number;
  /** The next tick to run; equals the number of ticks completed so far. */
  readonly nextTick: number;
  /**
   * Whether the run has predators after `init` or `load` (the `ready.predators` word). Optional:
   * a backend without the field has none.
   */
  readonly predators?: boolean;
  /** The run starts paused (a loaded run always does; a test stub may ask for it). */
  readonly startsPaused?: boolean;
  init(options: SimInitOptions): void;
  /**
   * Queue a stamped intent. It is applied in phase 1 of tick `intent.tick`, in `seq` order.
   * Returns false if it was rejected (for example `intent.tick < nextTick`).
   */
  applyIntent(intent: Intent): boolean;
  /** Run exactly one tick (tick `nextTick`), then advance `nextTick`. */
  step(): void;
  /**
   * Write the entity columns (positions, heading, gen, layer, flags, colony, visual) and the
   * header words the sim owns: 0 tick (= `nextTick`), 1 hwm, 2 live count, 3 bit0 reduced
   * detail, 5 `tick % TICKS_PER_DAY`. The bridge adds header words 3 bit1 and 4 afterwards.
   */
  writeSnapshot(slot: SlotViews): void;
  /** Write aggregate words 0 to 199 (ADR-004 section 6) into `out`, which has 256 words. */
  writeAggregates(out: Int32Array): void;
  /**
   * World size, nest entrances and food piles as they are now (`world` message).
   * Called at most at the status rate (4 Hz) and once after init; may allocate.
   */
  readWorldObjects(): WorldObjects;
  /**
   * Field chunk streaming hooks (ADR-004 section 5). The host owns cadence, the per-key
   * "last sent" map and the 256-chunk cap; the backend only answers two questions. Chunk keys
   * follow ADR-003 section 3 (see `fieldKey` in protocol).
   *
   * Enumerate the active chunks of `colony` whose pheromone type is in `types`, in ascending
   * key order, with the tick each chunk was last written (deposit or evaporation flush).
   */
  forEachFieldChunk(
    colony: number,
    types: readonly PheromoneType[],
    visit: (key: number, lastUpdateTick: number) => void,
  ): void;
  /**
   * Write the display bytes of chunk `key` into `out` (4,096 bytes, row-major, x fastest):
   * `min(255, round(255 * sqrt(min(v, vmax) / vmax)))` with `v` the stored value decayed to
   * `nextTick`. Returns false if the chunk does not exist (any more).
   */
  encodeFieldChunk(key: number, out: Uint8Array): boolean;
  /**
   * Read-only description of one entity for the inspect panel (ADR-008 i.5): write the
   * `INSPECT_WORDS` words of entity id `id` into `out` and return true, or return false when the
   * id is not a live entity (stale generation, freed slot). Optional: backends without it answer
   * every inspect request as "not alive". Called at most at the status rate.
   */
  readInspect?(id: number, out: Int32Array): boolean;
  /**
   * Soil chunks and rooms of nest row `nest` as an encoded `soil` message (`encodeSoil`): every
   * chunk when `full`, else only the chunks changed since the last call (null when nothing
   * changed). Null also for a nest that has no soil. Optional (protocol 5): backends without it
   * never stream soil. Called on `soilSubscribe` and at the status rate; may allocate.
   */
  readSoil?(nest: number, full: boolean): ArrayBuffer | null;
  /**
   * Per-room occupancy of nest row `nest` as an encoded `occupancy` message (`encodeOccupancy`,
   * protocol 7, ADR-014). Null for a nest without a section and, unless `force`, when nothing
   * changed since the last message. Read-only; computed outside the tick. Optional.
   */
  readOccupancy?(nest: number, force: boolean): ArrayBuffer | null;
  /**
   * Read-only terrain of the run (ADR-012 section 5), the same object every call, or null when
   * the run has no biome. Optional (protocol 6): backends without it send no `terrain`/`water`.
   * The host streams it (`terrain-stream.ts`) and never writes to it.
   */
  readTerrain?(): TerrainSource | null;
  /**
   * Cell words for `inspectCell` (`CELL_INFO_WORDS`): write them into `out` and return true, or
   * false when the nest does not exist. Optional (protocol 5).
   */
  readCellInfo?(nest: number, x: number, y: number, out: Int32Array): boolean;
  /**
   * Save hook (ADR-007; implemented by the sim lane M2-S, by the stub as a fake). Called by the
   * worker between two ticks, so the sim is paused for exactly this synchronous copy; the result
   * must not alias live state. May allocate. Optional: a backend without it answers `save` with
   * `save_failed`.
   */
  saveState?(): SaveSnapshot;
  /**
   * Load hook: called once, right after `init` built an empty run for the file's scenario and
   * capacity. Restore every section, `restoreDerived()`, validate, and return the recomputed hash
   * (the host refuses the load with `hash_mismatch` when it differs from the header's). Throw a
   * `SaveFormatError` from `@formicarium/protocol` with the right `LoadRefusal` (`data_hash`,
   * `corrupt`, ...) to refuse; any other throw is reported as `corrupt`. Leaves the host untouched
   * on refusal (the worker is discarded). Optional: without it a load is refused as `version`.
   */
  loadState?(file: LoadedSave): LoadResult;
  /** Serialise the input log (FLG1) recorded so far; may be empty for a stub. */
  exportLog(): ArrayBuffer;
  /**
   * Smoothed time per tick phase in microseconds (`PHASE_COUNT` entries), or null if the backend
   * does not measure it. The host copies it into aggregate words 205 to 216.
   */
  phaseMicros?(): Float64Array | null;
}

/** Creates the backend for a scenario id (`stub:N` selects the stub). */
export type SimBackendFactory = (scenario: string) => SimBackend;
