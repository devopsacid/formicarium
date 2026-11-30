import {
  FIELD_CHUNK_BYTES,
  FIELD_FULL_INTERVAL_MS,
  FIELD_MAX_CHUNKS_PER_MESSAGE,
  FIELD_OP_DATA,
  FIELD_OP_REMOVED,
  FIELD_UPDATE_INTERVAL_MS,
  decodeFieldKey,
  encodeFieldMessage,
  type FieldChunkEntry,
  type FocusIntent,
  type PheromoneType,
} from '@formicarium/protocol';
import type { SimBackend } from './backend.ts';

/** The part of `SimBackend` the streamer needs. */
export type FieldSource = Pick<SimBackend, 'forEachFieldChunk' | 'encodeFieldChunk'>;

const FOCUS_MARGIN_CHUNKS = 1;

/**
 * Host side of field streaming (ADR-004 section 5). Lives in the worker, outside `sim`: owns
 * the requested types, the per-key "last sent" map and the cadence. Chunks written since they
 * were last sent go out every 200 ms (at most 256 per message, the rest next round), all chunks
 * in the focus area every 2 s (evaporation changes chunks nobody writes), freed chunks as
 * `removed`. A type that was just enabled is sent in full at the next poll.
 */
export class FieldStreamer {
  private colony = 0;
  private types: PheromoneType[] = [];
  /** key -> backend tick at which the chunk was sent. */
  private readonly sent = new Map<number, number>();
  private focus: FocusIntent | null = null;
  private nextPollAt = 0;
  private nextFullAt = 0;
  /** Skip the cadence gate once: a type was just enabled and has no chunks on screen. */
  private forceAll = false;
  /** Keys already sent in the running full cycle (a cycle can span several capped rounds). */
  private readonly cycleDone = new Set<number>();
  private cycleActive = false;

  constructor(
    private readonly updateMs: number = FIELD_UPDATE_INTERVAL_MS,
    private readonly fullMs: number = FIELD_FULL_INTERVAL_MS,
    private readonly maxChunks: number = FIELD_MAX_CHUNKS_PER_MESSAGE,
  ) {}

  /** The last `overlay` message. Unchanged requests are ignored. */
  setOverlay(colony: number, types: readonly PheromoneType[]): void {
    const next = [...new Set(types)].sort((a, b) => a - b);
    const same =
      colony === this.colony &&
      next.length === this.types.length &&
      next.every((t, i) => t === this.types[i]);
    if (same) return;
    const added = next.some((t) => !this.types.includes(t));
    if (colony !== this.colony) {
      // another colony's fields (the war overlay switch): everything is new to the page, now
      this.sent.clear();
      this.forceAll = true;
    }
    // Forget chunks of types that are no longer streamed: if they come back they are re-sent.
    for (const key of [...this.sent.keys()]) {
      if (!next.includes(decodeFieldKey(key).type as PheromoneType)) this.sent.delete(key);
    }
    this.colony = colony;
    this.types = next;
    if (added) this.forceAll = true;
  }

  /** The focus rectangle of the last accepted `focus` intent. */
  setFocus(focus: FocusIntent): void {
    this.focus = focus;
  }

  /**
   * Build the next `fields` message if one is due. `nowMs` is wall time, `tick` the backend's
   * `nextTick`. Returns null when there is nothing to send.
   */
  poll(nowMs: number, tick: number, source: FieldSource): ArrayBuffer | null {
    if (this.types.length === 0) {
      this.sent.clear();
      return null;
    }
    if (!this.forceAll && nowMs < this.nextPollAt) return null;
    this.nextPollAt = nowMs + this.updateMs;
    const fullDue = this.cycleActive || nowMs >= this.nextFullAt;
    if (fullDue && !this.cycleActive) {
      this.cycleActive = true;
      this.cycleDone.clear();
    }
    this.forceAll = false;

    const present = new Set<number>();
    const toSend: number[] = [];
    let deferred = false;
    source.forEachFieldChunk(this.colony, this.types, (key, last) => {
      present.add(key);
      const sentAt = this.sent.get(key);
      const updated = sentAt === undefined || last >= sentAt;
      const inCycle = this.cycleActive && !this.cycleDone.has(key) && this.inFocus(key);
      if (updated || inCycle) {
        if (toSend.length < this.maxChunks) toSend.push(key);
        else deferred = true;
      }
    });

    const entries: FieldChunkEntry[] = [];
    for (const key of toSend) {
      const data = new Uint8Array(FIELD_CHUNK_BYTES);
      if (!source.encodeFieldChunk(key, data)) continue;
      entries.push({ key, op: FIELD_OP_DATA, data });
      this.sent.set(key, tick);
      if (this.cycleActive) this.cycleDone.add(key);
    }
    for (const key of [...this.sent.keys()]) {
      if (!present.has(key)) {
        this.sent.delete(key);
        entries.push({ key, op: FIELD_OP_REMOVED });
      }
    }
    if (this.cycleActive && !deferred) {
      this.cycleActive = false;
      this.cycleDone.clear();
      this.nextFullAt = nowMs + this.fullMs;
    }
    return entries.length === 0 ? null : encodeFieldMessage(entries);
  }

  private inFocus(key: number): boolean {
    const f = this.focus;
    if (f === null) return true;
    const k = decodeFieldKey(key);
    return (
      k.layer === f.layer &&
      k.cx >= f.cx0 - FOCUS_MARGIN_CHUNKS &&
      k.cx <= f.cx1 + FOCUS_MARGIN_CHUNKS &&
      k.cy >= f.cy0 - FOCUS_MARGIN_CHUNKS &&
      k.cy <= f.cy1 + FOCUS_MARGIN_CHUNKS
    );
  }
}
