import type { BridgeMode } from './messages.ts';
import type { SlotViews } from './snapshot-layout.ts';

/** Reader and writer interfaces: pure types, shared by renderer, worker and tests. */

/** What the renderer sees: the latest tick and the one before it (null before the second). */
export interface SnapshotFrame {
  /** Publish sequence; changes whenever a new snapshot has arrived. */
  seq: number;
  latest: SlotViews;
  prev: SlotViews | null;
}

/** Reader side, one interface for both modes. Single consumer. */
export interface SnapshotReader {
  readonly mode: BridgeMode;
  readonly capacity: number;
  /**
   * Hold the newest pair and return it, or null when nothing was published yet. The returned
   * object and its views are valid until `release()`; call `release()` exactly once per
   * successful `acquire()`.
   */
  acquire(): SnapshotFrame | null;
  release(): void;
}

/** Writer side, one interface for both modes. Single producer. */
export interface SnapshotWriter {
  readonly mode: BridgeMode;
  readonly capacity: number;
  /** Publishes skipped because no buffer was free (copy mode); always 0 in shared mode. */
  readonly skipped: number;
  /** Free slot to fill with plain stores, or null if the publish must be skipped. */
  begin(): SlotViews | null;
  /** Publish the slot returned by the last `begin()`. */
  commit(): void;
  setPaused(paused: boolean): void;
}
