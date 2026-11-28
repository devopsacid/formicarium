import type { Intent, SlotViews } from '@formicarium/protocol';

export interface SimInitOptions {
  seed: number;
  scenario: string;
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
  /** Serialise the input log (FLG1) recorded so far; may be empty for a stub. */
  exportLog(): ArrayBuffer;
}

export type SimBackendFactory = () => SimBackend;
