/**
 * Uniform 4 cm bucket grid (spec section 13) rebuilt every tick by a stable counting sort over
 * the position columns (ADR-002 section 6): ascending slot index inside a bucket, buckets in
 * row-major order. Derived data; not hashed. No allocation after construction.
 */
import { Flag } from './store.ts';

/** Bucket edge is `1 << BUCKET_SHIFT` pu = 4 cm. */
export const BUCKET_SHIFT = 10;

export interface HashColumns {
  readonly posX: Int32Array;
  readonly posY: Int32Array;
  readonly flags: Uint8Array;
  readonly task: Uint8Array;
}

export class SpatialHash {
  readonly bucketsX: number;
  readonly bucketsY: number;
  /** `bucketStart[b] .. bucketStart[b + 1]` index into `entries`. */
  readonly bucketStart: Int32Array;
  /** Slot indices sorted by bucket. */
  readonly entries: Int32Array;
  /** Number of entries in the last rebuild. */
  size = 0;
  readonly #cursor: Int32Array;
  readonly #bucketOf: Int32Array;

  constructor(widthPu: number, heightPu: number, capacity = 32_768) {
    this.bucketsX = (widthPu + (1 << BUCKET_SHIFT) - 1) >> BUCKET_SHIFT;
    this.bucketsY = (heightPu + (1 << BUCKET_SHIFT) - 1) >> BUCKET_SHIFT;
    const nb = this.bucketsX * this.bucketsY;
    this.bucketStart = new Int32Array(nb + 1);
    this.#cursor = new Int32Array(nb);
    this.entries = new Int32Array(capacity);
    this.#bucketOf = new Int32Array(capacity);
  }

  /**
   * Rebuild from slots `[0, hwm)`. Alive, non-dying slots are included; ants with `task === 0`
   * (idle inside the nest) are left out unless `includeIdle`.
   */
  rebuild(cols: HashColumns, hwm: number, includeIdle = false): void {
    const { posX, posY, flags, task } = cols;
    const start = this.bucketStart;
    const bx = this.bucketsX;
    const maxX = bx - 1;
    const maxY = this.bucketsY - 1;
    const bucketOf = this.#bucketOf;
    start.fill(0);
    let n = 0;
    for (let i = 0; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) {
        bucketOf[i] = -1;
        continue;
      }
      if (!includeIdle && task[i] === 0) {
        bucketOf[i] = -1;
        continue;
      }
      let x = (posX[i] as number) >> BUCKET_SHIFT;
      let y = (posY[i] as number) >> BUCKET_SHIFT;
      x = x < 0 ? 0 : x > maxX ? maxX : x;
      y = y < 0 ? 0 : y > maxY ? maxY : y;
      const b = y * bx + x;
      bucketOf[i] = b;
      start[b + 1] = (start[b + 1] as number) + 1;
      n++;
    }
    const nb = bx * this.bucketsY;
    for (let b = 0; b < nb; b++) start[b + 1] = (start[b + 1] as number) + (start[b] as number);
    const cursor = this.#cursor;
    cursor.set(start.subarray(0, nb));
    const entries = this.entries;
    for (let i = 0; i < hwm; i++) {
      const b = bucketOf[i] as number;
      if (b < 0) continue;
      const at = cursor[b] as number;
      entries[at] = i;
      cursor[b] = at + 1;
    }
    this.size = n;
  }

  /** Entries in the bucket containing the position (0 off the map). */
  countAt(xPu: number, yPu: number): number {
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    if (xPu < 0 || yPu < 0 || x >= this.bucketsX || y >= this.bucketsY) return 0;
    const b = y * this.bucketsX + x;
    return (this.bucketStart[b + 1] as number) - (this.bucketStart[b] as number);
  }

  /** Entries in the 3 x 3 buckets around the position. */
  countNear(xPu: number, yPu: number): number {
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    let n = 0;
    for (let by = y - 1; by <= y + 1; by++) {
      if (by < 0 || by >= this.bucketsY) continue;
      for (let bx = x - 1; bx <= x + 1; bx++) {
        if (bx < 0 || bx >= this.bucketsX) continue;
        const b = by * this.bucketsX + bx;
        n += (this.bucketStart[b + 1] as number) - (this.bucketStart[b] as number);
      }
    }
    return n;
  }

  /**
   * Write the slot indices of the 3 x 3 buckets around the position into `out` (row-major
   * buckets, ascending index inside each), at most `max`; returns how many were written.
   */
  collectNear(xPu: number, yPu: number, out: Int32Array, max: number): number {
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    let n = 0;
    for (let by = y - 1; by <= y + 1; by++) {
      if (by < 0 || by >= this.bucketsY) continue;
      for (let bx = x - 1; bx <= x + 1; bx++) {
        if (bx < 0 || bx >= this.bucketsX) continue;
        const b = by * this.bucketsX + bx;
        for (
          let k = this.bucketStart[b] as number, e = this.bucketStart[b + 1] as number;
          k < e;
          k++
        ) {
          if (n >= max) return n;
          out[n++] = this.entries[k] as number;
        }
      }
    }
    return n;
  }
}
