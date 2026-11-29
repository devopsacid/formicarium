import type { Intent, PheromoneType, SlotViews, WorldObjects } from '@formicarium/protocol';

export interface SimInitOptions {
  seed: number;
  scenario: string;
  /** Initial ants; undefined = the scenario's own count. */
  antCount?: number;
  /** Data bundle bytes as sent in `init`. */
  data: ArrayBuffer;
  /** Entity capacity; the snapshot buffers are sized for it. */
  capacity: number;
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
   * Cell words for `inspectCell` (`CELL_INFO_WORDS`): write them into `out` and return true, or
   * false when the nest does not exist. Optional (protocol 5).
   */
  readCellInfo?(nest: number, x: number, y: number, out: Int32Array): boolean;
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
