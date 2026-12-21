/**
 * Layered uniform 4 cm bucket grid (spec section 13, ADR-008 section b.3), rebuilt every tick by
 * a stable counting sort over the position columns (ADR-002 section 6): ascending slot index
 * inside a bucket, buckets in row-major order. One grid per active layer (the surface covers the
 * world, each nest covers its chamber) in one concatenated bucket index space; the surface is
 * always first, so its bucket numbers equal the single-grid hash of M0. Derived data; not hashed.
 * No allocation after construction.
 */
import { Flag } from './store.ts';

/** Bucket edge is `1 << BUCKET_SHIFT` pu = 4 cm. */
export const BUCKET_SHIFT = 10;
/** Number of layer ids (the `layer` column is a Uint8). */
export const MAX_LAYERS = 256;

export interface HashColumns {
  readonly posX: Int32Array;
  readonly posY: Int32Array;
  readonly flags: Uint8Array;
  readonly task: Uint8Array;
  readonly layer: Uint8Array;
}

/** A grid to cover: layer id and extent in pu. */
export interface HashLayerDef {
  readonly layer: number;
  readonly widthPu: number;
  readonly heightPu: number;
}

export class LayeredSpatialHash {
  /** Number of layer grids (the surface plus nest chambers). */
  readonly layerCount: number;
  /** Total buckets over all layers. */
  readonly bucketTotal: number;
  /** `bucketStart[b] .. bucketStart[b + 1]` index into `entries` (valid after `order()`). */
  readonly bucketStart: Int32Array;
  /** Slot indices sorted by bucket (valid after `order()`). */
  readonly entries: Int32Array;
  /** Number of entries in the last rebuild. */
  size = 0;
  /** Counts `rebuild` calls: a cache built from the buckets is stale when this moved. */
  epoch = 0;
  /** Entries per bucket, valid right after `rebuild`. */
  readonly counts: Int32Array;
  /** Output of `query3x3`: up to 9 `[rangeStart, rangeEnd)` runs of `entries`. */
  readonly rangeStart = new Int32Array(9);
  readonly rangeEnd = new Int32Array(9);

  /** Grid slot of each layer id, -1 when the layer has no grid. */
  readonly #slotOfLayer = new Int8Array(MAX_LAYERS).fill(-1);
  readonly #bucketBase: Int32Array;
  readonly #bucketsX: Int32Array;
  readonly #bucketsY: Int32Array;
  readonly #cursor: Int32Array;
  readonly #bucketOf: Int32Array;
  #prevHwm = 0;
  #sorted = true;
  #hwm = 0;

  /** `layers[0]` must be the surface (layer 0); each layer id once. At most 127 layers. */
  constructor(layers: readonly HashLayerDef[], capacity = 32_768) {
    if (layers.length === 0 || (layers[0] as HashLayerDef).layer !== 0)
      throw new Error('the first hash layer must be the surface (layer 0)');
    if (layers.length > 127) throw new Error('at most 127 hash layers');
    const n = layers.length;
    this.layerCount = n;
    this.#bucketBase = new Int32Array(n + 1);
    this.#bucketsX = new Int32Array(n);
    this.#bucketsY = new Int32Array(n);
    let total = 0;
    for (let s = 0; s < n; s++) {
      const def = layers[s] as HashLayerDef;
      if (!Number.isInteger(def.layer) || def.layer < 0 || def.layer >= MAX_LAYERS)
        throw new Error(`bad hash layer ${def.layer}`);
      if (this.#slotOfLayer[def.layer] !== -1) throw new Error(`layer ${def.layer} listed twice`);
      this.#slotOfLayer[def.layer] = s;
      const bx = (def.widthPu + (1 << BUCKET_SHIFT) - 1) >> BUCKET_SHIFT;
      const by = (def.heightPu + (1 << BUCKET_SHIFT) - 1) >> BUCKET_SHIFT;
      this.#bucketsX[s] = bx;
      this.#bucketsY[s] = by;
      this.#bucketBase[s] = total;
      total += bx * by;
    }
    this.#bucketBase[n] = total;
    this.bucketTotal = total;
    this.counts = new Int32Array(total);
    this.bucketStart = new Int32Array(total + 1);
    this.#cursor = new Int32Array(total);
    this.entries = new Int32Array(capacity);
    this.#bucketOf = new Int32Array(capacity).fill(-1);
  }

  /** Grid slot of a layer id, -1 for none (or an id outside 0..255). */
  #slot(layer: number): number {
    return layer >>> 8 !== 0 ? -1 : (this.#slotOfLayer[layer] as number);
  }

  hasLayer(layer: number): boolean {
    return this.#slot(layer) >= 0;
  }

  /** Buckets across of a layer's grid (0 when it has none). */
  bucketsX(layer: number): number {
    const s = this.#slot(layer);
    return s < 0 ? 0 : (this.#bucketsX[s] as number);
  }

  /** Buckets down of a layer's grid (0 when it has none). */
  bucketsY(layer: number): number {
    const s = this.#slot(layer);
    return s < 0 ? 0 : (this.#bucketsY[s] as number);
  }

  /**
   * First half of the counting sort: bucket every alive, non-dying slot of `[0, hwm)` into its
   * own layer's grid and count per bucket. Toy mode (`living` false, the M0 rule) takes only
   * ants with `task !== 0` (idle ants sit inside the nest at the entrance); living mode takes
   * every alive, non-dying entity on a layer that has a grid. Costs O(ants): only the buckets
   * used last time are cleared. The prefix sum and scatter run lazily in `order()`.
   */
  rebuild(cols: HashColumns, hwm: number, living = false): void {
    const { posX, posY, flags, task, layer } = cols;
    const counts = this.counts;
    const bucketOf = this.#bucketOf;
    const slotOfLayer = this.#slotOfLayer;
    const base = this.#bucketBase;
    const bxs = this.#bucketsX;
    const bys = this.#bucketsY;
    for (let i = 0, m = this.#prevHwm; i < m; i++) {
      const b = bucketOf[i] as number;
      if (b >= 0) counts[b] = 0;
    }
    let n = 0;
    for (let i = 0; i < hwm; i++) {
      if (
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
        (!living && task[i] === 0)
      ) {
        bucketOf[i] = -1;
        continue;
      }
      const s = slotOfLayer[layer[i] as number] as number;
      if (s < 0) {
        bucketOf[i] = -1;
        continue;
      }
      const bx = bxs[s] as number;
      const by = bys[s] as number;
      let x = (posX[i] as number) >> BUCKET_SHIFT;
      let y = (posY[i] as number) >> BUCKET_SHIFT;
      x = x < 0 ? 0 : x >= bx ? bx - 1 : x;
      y = y < 0 ? 0 : y >= by ? by - 1 : y;
      const b = (base[s] as number) + y * bx + x;
      bucketOf[i] = b;
      counts[b] = (counts[b] as number) + 1;
      n++;
    }
    this.#prevHwm = hwm;
    this.#hwm = hwm;
    this.size = n;
    this.epoch++;
    this.#sorted = false;
  }

  /** Second half of the counting sort (stable): `bucketStart` and `entries`. Idempotent. */
  order(): void {
    if (this.#sorted) return;
    const total = this.#prefixSums();
    this.bucketStart[this.bucketTotal] = total;
    this.#scatter();
    this.#sorted = true;
  }

  // Two methods, one loop each: a hot loop is compiled by on-stack replacement through to the
  // end of its function, and the second loop, never run when the first was compiled, had no type
  // feedback, so every later call deoptimised.
  #prefixSums(): number {
    const start = this.bucketStart;
    const counts = this.counts;
    const nb = this.bucketTotal;
    const cursor = this.#cursor;
    let run = 0;
    for (let b = 0; b < nb; b++) {
      start[b] = run;
      cursor[b] = run; // a loop, not `cursor.set(start.subarray(...))`: a view per tick allocates
      run += counts[b] as number;
    }
    return run;
  }

  #scatter(): void {
    const cursor = this.#cursor;
    const entries = this.entries;
    const bucketOf = this.#bucketOf;
    for (let i = 0, hwm = this.#hwm; i < hwm; i++) {
      const b = bucketOf[i] as number;
      if (b < 0) continue;
      const at = cursor[b] as number;
      entries[at] = i;
      cursor[b] = at + 1;
    }
  }

  /** Entries in the bucket containing the position (0 off the layer's grid or without one). */
  countAt(layer: number, xPu: number, yPu: number): number {
    const s = this.#slot(layer);
    if (s < 0) return 0;
    const bx = this.#bucketsX[s] as number;
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    if (xPu < 0 || yPu < 0 || x >= bx || y >= (this.#bucketsY[s] as number)) return 0;
    return this.counts[(this.#bucketBase[s] as number) + y * bx + x] as number;
  }

  /**
   * Bucket number of a position on a layer, or -1 off the layer's grid or without one (no
   * clamping, unlike `rebuild`). After `order()`, its entries are
   * `entries[bucketStart[b] .. bucketStart[b + 1])`, ascending by slot.
   */
  bucketAt(layer: number, xPu: number, yPu: number): number {
    const s = this.#slot(layer);
    if (s < 0) return -1;
    const bx = this.#bucketsX[s] as number;
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    if (xPu < 0 || yPu < 0 || x >= bx || y >= (this.#bucketsY[s] as number)) return -1;
    return (this.#bucketBase[s] as number) + y * bx + x;
  }

  /** Entries in the 3 x 3 buckets around the position, on one layer. */
  countNear(layer: number, xPu: number, yPu: number): number {
    const s = this.#slot(layer);
    if (s < 0) return 0;
    const bx = this.#bucketsX[s] as number;
    const by = this.#bucketsY[s] as number;
    const base = this.#bucketBase[s] as number;
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    let n = 0;
    for (let j = y - 1; j <= y + 1; j++) {
      if (j < 0 || j >= by) continue;
      for (let i = x - 1; i <= x + 1; i++) {
        if (i < 0 || i >= bx) continue;
        n += this.counts[base + j * bx + i] as number;
      }
    }
    return n;
  }

  /**
   * The 3 x 3 buckets around the position on one layer: writes their `[start, end)` runs of
   * `entries` into `rangeStart` and `rangeEnd` (row-major buckets, ascending slot inside each;
   * empty buckets are skipped) and returns how many runs there are (at most 9). A scan over
   * the runs should stop after `queryScanMax` entries (tuning). No allocation.
   */
  query3x3(layer: number, xPu: number, yPu: number): number {
    const s = this.#slot(layer);
    if (s < 0) return 0;
    this.order();
    const bx = this.#bucketsX[s] as number;
    const by = this.#bucketsY[s] as number;
    const base = this.#bucketBase[s] as number;
    const x = xPu >> BUCKET_SHIFT;
    const y = yPu >> BUCKET_SHIFT;
    const start = this.bucketStart;
    let n = 0;
    for (let j = y - 1; j <= y + 1; j++) {
      if (j < 0 || j >= by) continue;
      for (let i = x - 1; i <= x + 1; i++) {
        if (i < 0 || i >= bx) continue;
        const b = base + j * bx + i;
        const from = start[b] as number;
        const to = start[b + 1] as number;
        if (to === from) continue;
        this.rangeStart[n] = from;
        this.rangeEnd[n] = to;
        n++;
      }
    }
    return n;
  }

  /**
   * Write the slot indices of the 3 x 3 buckets around the position into `out` (row-major
   * buckets, ascending index inside each), at most `max`; returns how many were written.
   */
  collectNear(layer: number, xPu: number, yPu: number, out: Int32Array, max: number): number {
    const runs = this.query3x3(layer, xPu, yPu);
    let n = 0;
    for (let r = 0; r < runs; r++) {
      for (let k = this.rangeStart[r] as number, e = this.rangeEnd[r] as number; k < e; k++) {
        if (n >= max) return n;
        out[n++] = this.entries[k] as number;
      }
    }
    return n;
  }

  /**
   * Write the slot indices of the buckets that overlap the box `[x0, x1] x [y0, y1]` (pu) on one
   * layer into `out`, at most `max`; returns how many. Row-major buckets, ascending slot inside
   * each (ADR-015 section 2.6). Slots outside the box but inside an overlapped bucket are
   * included: the caller tests distances. No allocation.
   */
  collectInBox(
    layer: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    out: Int32Array,
    max: number,
  ): number {
    const s = this.#slot(layer);
    if (s < 0) return 0;
    this.order();
    const bx = this.#bucketsX[s] as number;
    const by = this.#bucketsY[s] as number;
    const base = this.#bucketBase[s] as number;
    const start = this.bucketStart;
    const entries = this.entries;
    const bx0 = Math.max(0, x0 >> BUCKET_SHIFT);
    const bx1 = Math.min(bx - 1, x1 >> BUCKET_SHIFT);
    const by0 = Math.max(0, y0 >> BUCKET_SHIFT);
    const by1 = Math.min(by - 1, y1 >> BUCKET_SHIFT);
    let n = 0;
    for (let j = by0; j <= by1; j++) {
      for (let i = bx0; i <= bx1; i++) {
        const b = base + j * bx + i;
        for (let k = start[b] as number, e = start[b + 1] as number; k < e; k++) {
          if (n >= max) return n;
          out[n++] = entries[k] as number;
        }
      }
    }
    return n;
  }
}
