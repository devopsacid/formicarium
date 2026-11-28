/**
 * Snapshot writer and reader (ADR-004 sections 4 and 5), shared-memory and copy mode behind
 * one interface. Uses Atomics, so the sim must NOT import this module; the worker and the
 * main thread import it as `@formicarium/protocol/bridge`.
 */
import type { BridgeMode } from './messages.ts';
import {
  CONTROL_WORDS,
  Ctl,
  NO_SLOT,
  PAIR_EMPTY,
  SLOT_COUNT,
  SNAPSHOT_MAGIC,
  WRITER_PAUSED,
  WRITER_RUNNING,
  createControlView,
  createSlotViews,
  lowestFreeSlot,
  nextPairSeq,
  packPair,
  pairLatest,
  pairMask,
  pairPrev,
  pairSeq,
  slotByteLength,
  slotByteOffset,
  snapshotByteLength,
  type SlotViews,
} from './snapshot-layout.ts';
import { SNAPSHOT_LAYOUT_VERSION } from './versions.ts';

export const COPY_POOL_SIZE = 4;
const MAX_ACQUIRE_RETRIES = 100_000;

// ---------------------------------------------------------------- interfaces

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

// ---------------------------------------------------------------- shared mode

export function createSharedSnapshotBuffer(capacity: number): SharedArrayBuffer {
  return new SharedArrayBuffer(snapshotByteLength(capacity));
}

/** Writes the control block. Called once by the writer. */
export function initSharedControl(sab: SharedArrayBuffer | ArrayBuffer, capacity: number): void {
  const ctl = createControlView(sab);
  for (let i = 0; i < CONTROL_WORDS; i++) Atomics.store(ctl, i, 0);
  Atomics.store(ctl, Ctl.LAYOUT_VERSION, SNAPSHOT_LAYOUT_VERSION);
  Atomics.store(ctl, Ctl.SLOT_COUNT, SLOT_COUNT);
  Atomics.store(ctl, Ctl.SLOT_BYTES, slotByteLength(capacity));
  Atomics.store(ctl, Ctl.CAPACITY, capacity);
  Atomics.store(ctl, Ctl.PAIR, PAIR_EMPTY);
  Atomics.store(ctl, Ctl.HELD, 0);
  Atomics.store(ctl, Ctl.WRITER_STATE, WRITER_RUNNING);
  Atomics.store(ctl, Ctl.MAGIC, SNAPSHOT_MAGIC); // last: marks the block as initialised
}

function slotViewsFor(buffer: SharedArrayBuffer | ArrayBuffer, capacity: number): SlotViews[] {
  const bytes = slotByteLength(capacity);
  return Array.from({ length: SLOT_COUNT }, (_, s) =>
    createSlotViews(buffer, slotByteOffset(bytes, s), capacity),
  );
}

export class SharedSnapshotWriter implements SnapshotWriter {
  readonly mode = 'shared' as const;
  readonly skipped = 0;
  private readonly ctl: Int32Array;
  private readonly slots: SlotViews[];
  private pending = -1;

  constructor(
    sab: SharedArrayBuffer | ArrayBuffer,
    readonly capacity: number,
  ) {
    if (sab.byteLength < snapshotByteLength(capacity)) throw new Error('snapshot buffer too small');
    initSharedControl(sab, capacity);
    this.ctl = createControlView(sab);
    this.slots = slotViewsFor(sab, capacity);
  }

  begin(): SlotViews {
    const ctl = this.ctl;
    const p = Atomics.load(ctl, Ctl.PAIR);
    const busy = Atomics.load(ctl, Ctl.HELD) | pairMask(p);
    const s = lowestFreeSlot(busy);
    if (s < 0) throw new Error('no free snapshot slot (protocol invariant broken)');
    this.pending = s;
    return this.slots[s] as SlotViews;
  }

  commit(): void {
    const s = this.pending;
    if (s < 0) throw new Error('commit without begin');
    this.pending = -1;
    const ctl = this.ctl;
    // Only this thread stores PAIR, so the value read in begin() is still current.
    const p = Atomics.load(ctl, Ctl.PAIR);
    Atomics.store(ctl, Ctl.PAIR, packPair(nextPairSeq(p), s, pairLatest(p)) | 0);
  }

  setPaused(paused: boolean): void {
    Atomics.store(this.ctl, Ctl.WRITER_STATE, paused ? WRITER_PAUSED : WRITER_RUNNING);
  }
}

export class SharedSnapshotReader implements SnapshotReader {
  readonly mode = 'shared' as const;
  readonly capacity: number;
  private readonly ctl: Int32Array;
  private readonly slots: SlotViews[];
  private readonly frame: SnapshotFrame;
  private heldBits = 0;

  constructor(sab: SharedArrayBuffer | ArrayBuffer) {
    const ctl = createControlView(sab);
    if (Atomics.load(ctl, Ctl.MAGIC) !== SNAPSHOT_MAGIC)
      throw new Error('snapshot not initialised');
    if (Atomics.load(ctl, Ctl.LAYOUT_VERSION) !== SNAPSHOT_LAYOUT_VERSION) {
      throw new Error('snapshot layout version mismatch');
    }
    if (Atomics.load(ctl, Ctl.SLOT_COUNT) !== SLOT_COUNT) throw new Error('slot count mismatch');
    this.capacity = Atomics.load(ctl, Ctl.CAPACITY);
    if (Atomics.load(ctl, Ctl.SLOT_BYTES) !== slotByteLength(this.capacity)) {
      throw new Error('slot size mismatch');
    }
    this.ctl = ctl;
    this.slots = slotViewsFor(sab, this.capacity);
    const first = this.slots[0] as SlotViews;
    this.frame = { seq: 0, latest: first, prev: null };
  }

  acquire(): SnapshotFrame | null {
    if (this.heldBits !== 0) throw new Error('acquire while holding; release first');
    const ctl = this.ctl;
    for (let attempt = 0; attempt < MAX_ACQUIRE_RETRIES; attempt++) {
      const p = Atomics.load(ctl, Ctl.PAIR);
      if (pairLatest(p) === NO_SLOT) return null;
      const bits = pairMask(p);
      Atomics.or(ctl, Ctl.HELD, bits);
      if (Atomics.load(ctl, Ctl.PAIR) === p) {
        this.heldBits = bits;
        const prev = pairPrev(p);
        this.frame.seq = pairSeq(p);
        this.frame.latest = this.slots[pairLatest(p)] as SlotViews;
        this.frame.prev = prev === NO_SLOT ? null : (this.slots[prev] as SlotViews);
        return this.frame;
      }
      Atomics.and(ctl, Ctl.HELD, ~bits); // writer moved on; retry
    }
    return null;
  }

  release(): void {
    if (this.heldBits === 0) return;
    Atomics.and(this.ctl, Ctl.HELD, ~this.heldBits);
    this.heldBits = 0;
  }

  /** True while the writer is paused (informational). */
  get writerPaused(): boolean {
    return Atomics.load(this.ctl, Ctl.WRITER_STATE) === WRITER_PAUSED;
  }
}

// ---------------------------------------------------------------- copy mode

interface PoolEntry {
  buffer: ArrayBuffer;
  views: SlotViews;
}

export type CopySend = (tick: number, buffer: ArrayBuffer) => void;

/** Copy mode writer: a pool of 4 buffers of SLOT_BYTES, each transferred in a `snapshot` message. */
export class CopySnapshotWriter implements SnapshotWriter {
  readonly mode = 'copy' as const;
  private skippedCount = 0;
  private readonly pool: PoolEntry[] = [];
  private pending: PoolEntry | null = null;
  private readonly slotBytes: number;

  /** `send` must transfer `buffer` to the main thread (postMessage with a transfer list). */
  constructor(
    readonly capacity: number,
    private readonly send: CopySend,
  ) {
    this.slotBytes = slotByteLength(capacity);
    for (let i = 0; i < COPY_POOL_SIZE; i++)
      this.pool.push(this.makeEntry(new ArrayBuffer(this.slotBytes)));
  }

  get skipped(): number {
    return this.skippedCount;
  }

  /** Free buffers in the pool (for tests and diagnostics). */
  get available(): number {
    return this.pool.length;
  }

  private makeEntry(buffer: ArrayBuffer): PoolEntry {
    return { buffer, views: createSlotViews(buffer, 0, this.capacity) };
  }

  begin(): SlotViews | null {
    if (this.pending === null) {
      const entry = this.pool.pop();
      if (entry === undefined) {
        this.skippedCount++;
        return null;
      }
      this.pending = entry;
    }
    return this.pending.views;
  }

  commit(): void {
    const entry = this.pending;
    if (entry === null) throw new Error('commit without begin');
    this.pending = null;
    this.send(entry.views.header[0] as number, entry.buffer);
  }

  /** A buffer came back with `returnBuffer`. Wrong-sized buffers are dropped. */
  returnBuffer(buffer: ArrayBuffer): void {
    if (buffer.byteLength !== this.slotBytes || this.pool.length >= COPY_POOL_SIZE) return;
    this.pool.push(this.makeEntry(buffer));
  }

  setPaused(): void {
    // Informational in shared mode only; the `status` message carries it in copy mode.
  }
}

/**
 * Copy mode reader: keeps the newest two buffers and hands older ones back through
 * `giveBack` (the main thread posts `returnBuffer`). Call `push` for every `snapshot` message.
 */
export class CopySnapshotReader implements SnapshotReader {
  readonly mode = 'copy' as const;
  private newest: PoolEntry | null = null;
  private older: PoolEntry | null = null;
  private seq = 0;
  private readonly frame: SnapshotFrame;
  private holding = false;

  constructor(
    readonly capacity: number,
    private readonly giveBack: (buffer: ArrayBuffer) => void,
  ) {
    const empty = createSlotViews(new ArrayBuffer(slotByteLength(capacity)), 0, capacity);
    this.frame = { seq: 0, latest: empty, prev: null };
  }

  push(buffer: ArrayBuffer): void {
    if (this.holding) throw new Error('push while holding');
    if (buffer.byteLength !== slotByteLength(this.capacity)) return;
    if (this.older) this.giveBack(this.older.buffer);
    this.older = this.newest;
    this.newest = { buffer, views: createSlotViews(buffer, 0, this.capacity) };
    this.seq = (this.seq + 1) & 0xffffff;
  }

  acquire(): SnapshotFrame | null {
    if (this.newest === null) return null;
    this.holding = true;
    this.frame.seq = this.seq;
    this.frame.latest = this.newest.views;
    this.frame.prev = this.older ? this.older.views : null;
    return this.frame;
  }

  release(): void {
    this.holding = false;
  }
}
