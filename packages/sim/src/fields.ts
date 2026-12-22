/**
 * Pheromone fields (ADR-002 sections 3 and 4, ADR-003 section 3, ADR-004 section 7): a sparse
 * pool of 64 x 64 Float32 chunks (2 cm cells) per (colony, type), lazy evaporation, 5-point
 * diffusion across chunk borders from a frozen copy, allocation on first deposit, freeing below
 * a floor sum, a chunk cap with a dropped-deposit counter, dirty tracking for hosts.
 *
 * Every operation on a stored value is one binary32 operation (`Math.fround` around each + - * /).
 * Nothing here allocates inside a tick: all buffers are sized at construction.
 *
 * Host read API (the bridge side lives elsewhere): `forEachDirtyChunk`, `clearDirty`,
 * `drainFreedChunks`, `readChunk`, `chunkLastUpdate`, `forEachChunk`. A chunk's stored values
 * are as of `lastUpdateTick`; multiply by `k^(tick - lastUpdateTick)` for the current value.
 */
import type { BrushIntent } from '@formicarium/protocol';
import { evapFactor } from './detmath/evap.ts';
import { SystemId } from './rng.ts';
import { HashTag, type Sim, type StateSection, type WordSink, type WordSource } from './sim.ts';
import type { RuntimeFieldType, RuntimeTuning } from './tuning.ts';

export const CHUNK_CELLS = 64;
export const CHUNK_AREA = 4096;
/** Field cell edge in pu (2 cm). */
export const CELL_SHIFT = 9;
/** Chunk edge in pu (128 cm). */
export const CHUNK_SHIFT = 15;
const PAD = 66;
const PAD_AREA = PAD * PAD;
const MAX_TYPES = 16;
const NO_CHUNK = -1;
const TWO32 = 4294967296;

/** `((((layer * 256 + colony) * 16 + type) * 4096 + cy) * 4096 + cx)`, exact below 2^44. */
export function chunkKey(
  layer: number,
  colony: number,
  type: number,
  cx: number,
  cy: number,
): number {
  return (((layer * 256 + colony) * 16 + type) * 4096 + cy) * 4096 + cx;
}

export interface DecodedChunkKey {
  layer: number;
  colony: number;
  type: number;
  cx: number;
  cy: number;
}

export function decodeChunkKey(key: number): DecodedChunkKey {
  const cx = key % 4096;
  let rest = Math.floor(key / 4096);
  const cy = rest % 4096;
  rest = Math.floor(rest / 4096);
  const type = rest % 16;
  rest = Math.floor(rest / 16);
  return { layer: Math.floor(rest / 256), colony: rest % 256, type, cx, cy };
}

export interface FieldSetOptions {
  widthPu: number;
  heightPu: number;
  colonyCount: number;
  tuning: RuntimeTuning;
  /** Pool size; defaults to the tuning's `chunkCap` (1,024 = 16 MB). */
  maxChunks?: number;
  /** Capacity of the queued-deposit buffer (agent deposits of one tick). Default 65,536. */
  pendingCapacity?: number;
  /** Extra field types per colony (the war's Alarm, ADR-011); empty for every other scenario. */
  extraTypes?: readonly RuntimeFieldType[];
}

export class FieldSet {
  readonly maxChunks: number;
  readonly colonyCount: number;
  readonly widthPu: number;
  readonly heightPu: number;
  /** Chunks allocated now, over all fields. */
  chunkCount = 0;
  /** Deposits dropped because the pool was full (cumulative, part of the hash). */
  droppedDeposits = 0;
  /** Amount cell read by `queueDepositScratch`. */
  readonly depositAmount = new Float64Array(1);
  readonly #sampleCell = new Float64Array(1);

  readonly #tuning: RuntimeTuning;
  readonly #typeCount: number;
  readonly #typeIndexOfId = new Int8Array(MAX_TYPES).fill(-1);
  readonly #typeOfIndex: RuntimeFieldType[] = [];
  readonly #fieldCount: number;
  readonly #fieldChunks: Int32Array;
  readonly #gw: number;
  readonly #gh: number;
  readonly #cellsW: number;
  readonly #cellsH: number;
  readonly #grid: Int16Array;

  readonly #pool: Float32Array;
  readonly #poolU32: Uint32Array;
  readonly #poolU8: Uint8Array;
  readonly #scratch: Float32Array;
  /** Per padded row, the inclusive nonzero extent `[lo, hi]` in padded x (lo > hi = empty). */
  readonly #rowLo: Int16Array;
  readonly #rowHi: Int16Array;
  /** Per pool row, a superset of the nonzero extent in cell x (0..63); lo > hi = empty. */
  readonly #extLo: Int16Array;
  readonly #extHi: Int16Array;
  readonly #slotUsed: Uint8Array;
  readonly #slotKey: Float64Array;
  readonly #slotField: Int32Array;
  readonly #slotCx: Int32Array;
  readonly #slotCy: Int32Array;
  readonly #slotLast: Uint32Array;
  readonly #slotDirty: Uint8Array;
  #freeHint = 0;
  readonly #sortedKeys: Float64Array;
  readonly #sortedSlots: Int32Array;
  readonly #work: Int32Array;
  readonly #toFree: Int32Array;
  readonly #freed: Float64Array;
  #freedCount = 0;

  readonly #pendSlot: Int32Array;
  readonly #pendCell: Uint16Array;
  readonly #pendAmount: Float32Array;
  #pendCount = 0;

  readonly #zeros = new Float32Array(CHUNK_AREA);
  readonly #f32 = new Float32Array(1);
  readonly #u32tmp = new Uint32Array(this.#f32.buffer);
  #brushStamp = 0;
  #stamps: Uint16Array | null = null;

  constructor(o: FieldSetOptions) {
    this.#tuning = o.tuning;
    this.colonyCount = o.colonyCount;
    this.widthPu = o.widthPu;
    this.heightPu = o.heightPu;
    this.maxChunks = o.maxChunks ?? o.tuning.chunkCap;
    const t = o.tuning.fields;
    const known: readonly RuntimeFieldType[] = [
      t.foodTrail,
      t.home,
      t.noEntry,
      ...(o.extraTypes ?? []),
    ];
    const ids = known.map((k) => k.typeId).sort((a, b) => a - b);
    this.#typeCount = ids.length;
    ids.forEach((id, idx) => {
      this.#typeIndexOfId[id] = idx;
      this.#typeOfIndex.push(known.find((k) => k.typeId === id) as RuntimeFieldType);
    });
    this.#fieldCount = o.colonyCount * this.#typeCount;
    this.#fieldChunks = new Int32Array(this.#fieldCount);
    this.#gw = (o.widthPu + (1 << CHUNK_SHIFT) - 1) >> CHUNK_SHIFT;
    this.#gh = (o.heightPu + (1 << CHUNK_SHIFT) - 1) >> CHUNK_SHIFT;
    this.#cellsW = (o.widthPu + (1 << CELL_SHIFT) - 1) >> CELL_SHIFT;
    this.#cellsH = (o.heightPu + (1 << CELL_SHIFT) - 1) >> CELL_SHIFT;
    if (this.#gw > 4096 || this.#gh > 4096) throw new Error('world too large for chunk keys');
    this.#grid = new Int16Array(this.#fieldCount * this.#gw * this.#gh).fill(NO_CHUNK);

    const n = this.maxChunks;
    if (n < 1 || n > 32_767) throw new Error('maxChunks must be 1..32767');
    this.#pool = new Float32Array(n * CHUNK_AREA);
    this.#poolU32 = new Uint32Array(this.#pool.buffer);
    this.#poolU8 = new Uint8Array(this.#pool.buffer);
    this.#scratch = new Float32Array(n * PAD_AREA);
    this.#rowLo = new Int16Array(n * PAD);
    this.#rowHi = new Int16Array(n * PAD);
    this.#rowLo.fill(100);
    this.#rowHi.fill(-1);
    this.#extLo = new Int16Array(n * CHUNK_CELLS).fill(100);
    this.#extHi = new Int16Array(n * CHUNK_CELLS).fill(-1);
    this.#slotUsed = new Uint8Array(n);
    this.#slotKey = new Float64Array(n);
    this.#slotField = new Int32Array(n);
    this.#slotCx = new Int32Array(n);
    this.#slotCy = new Int32Array(n);
    this.#slotLast = new Uint32Array(n);
    this.#slotDirty = new Uint8Array(n);
    this.#sortedKeys = new Float64Array(n);
    this.#sortedSlots = new Int32Array(n);
    this.#work = new Int32Array(n);
    this.#toFree = new Int32Array(n);
    this.#freed = new Float64Array(n);
    const p = o.pendingCapacity ?? 65_536;
    this.#pendSlot = new Int32Array(p);
    this.#pendCell = new Uint16Array(p);
    this.#pendAmount = new Float32Array(p);
  }

  /** Field index of (colony, type id), or -1 if the type has no field. */
  fieldIndex(colony: number, typeId: number): number {
    const t = typeId >= 0 && typeId < MAX_TYPES ? (this.#typeIndexOfId[typeId] as number) : -1;
    if (t < 0 || colony < 0 || colony >= this.colonyCount) return -1;
    return colony * this.#typeCount + t;
  }

  /** Chunks currently allocated in a field (cheap emptiness test for sensing). */
  fieldChunkCount(field: number): number {
    return this.#fieldChunks[field] as number;
  }

  /**
   * True when the 128 cm chunk under the point is allocated in `field`: a cheaper test than a
   * sample for a point that is almost always far from any deposit (ADR-015 panic gate). A pure
   * function of the field state, so a loaded save answers as the live run does.
   */
  hasChunkAt(field: number, xPu: number, yPu: number): boolean {
    if (xPu < 0 || yPu < 0 || xPu >= this.widthPu || yPu >= this.heightPu) return false;
    return (
      (this.#grid[
        (field * this.#gh + (yPu >> CHUNK_SHIFT)) * this.#gw + (xPu >> CHUNK_SHIFT)
      ] as number) >= 0
    );
  }

  // ---- allocation -------------------------------------------------------------------------

  #lookup(field: number, cx: number, cy: number): number {
    return this.#grid[(field * this.#gh + cy) * this.#gw + cx] as number;
  }

  /** Slot of the chunk, allocating it (zeroed, last update `tick`) if needed; -1 at the cap. */
  #slotFor(field: number, cx: number, cy: number, tick: number): number {
    const gi = (field * this.#gh + cy) * this.#gw + cx;
    const have = this.#grid[gi] as number;
    if (have >= 0) return have;
    if (this.chunkCount >= this.maxChunks) return -1;
    const used = this.#slotUsed;
    let s = this.#freeHint;
    while ((used[s] as number) !== 0) s++;
    this.#freeHint = s + 1;
    used[s] = 1;
    const colony = Math.floor(field / this.#typeCount);
    const typeId = (this.#typeOfIndex[field % this.#typeCount] as RuntimeFieldType).typeId;
    const key = chunkKey(0, colony, typeId, cx, cy);
    this.#slotKey[s] = key;
    this.#slotField[s] = field;
    this.#slotCx[s] = cx;
    this.#slotCy[s] = cy;
    this.#slotLast[s] = tick;
    this.#slotDirty[s] = 1;
    this.#extLo.fill(100, s * CHUNK_CELLS, (s + 1) * CHUNK_CELLS);
    this.#extHi.fill(-1, s * CHUNK_CELLS, (s + 1) * CHUNK_CELLS);
    this.#rowLo.fill(100, s * PAD, (s + 1) * PAD);
    this.#rowHi.fill(-1, s * PAD, (s + 1) * PAD);
    this.#scratch.fill(0, s * PAD_AREA, (s + 1) * PAD_AREA);
    this.#grid[gi] = s;
    this.#fieldChunks[field] = (this.#fieldChunks[field] as number) + 1;
    // insert into the sorted table by binary search
    const keys = this.#sortedKeys;
    const slots = this.#sortedSlots;
    let lo = 0;
    let hi = this.chunkCount;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((keys[mid] as number) < key) lo = mid + 1;
      else hi = mid;
    }
    keys.copyWithin(lo + 1, lo, this.chunkCount);
    slots.copyWithin(lo + 1, lo, this.chunkCount);
    keys[lo] = key;
    slots[lo] = s;
    this.chunkCount++;
    return s;
  }

  /** Free slot `s` (already known to be in use); `sortedIndex` is its place in the sorted table. */
  #freeSlot(s: number, sortedIndex: number): void {
    const field = this.#slotField[s] as number;
    this.#grid[
      (field * this.#gh + (this.#slotCy[s] as number)) * this.#gw + (this.#slotCx[s] as number)
    ] = NO_CHUNK;
    this.#fieldChunks[field] = (this.#fieldChunks[field] as number) - 1;
    if (this.#freedCount < this.maxChunks)
      this.#freed[this.#freedCount++] = this.#slotKey[s] as number;
    this.#pool.fill(0, s * CHUNK_AREA, (s + 1) * CHUNK_AREA);
    this.#slotUsed[s] = 0;
    this.#slotDirty[s] = 0;
    if (s < this.#freeHint) this.#freeHint = s;
    this.#sortedKeys.copyWithin(sortedIndex, sortedIndex + 1, this.chunkCount);
    this.#sortedSlots.copyWithin(sortedIndex, sortedIndex + 1, this.chunkCount);
    this.chunkCount--;
  }

  // ---- evaporation, deposit, sampling ------------------------------------------------------

  /** Apply pending lazy evaporation to a whole chunk and stamp it with `tick`. */
  #flush(s: number, ft: RuntimeFieldType, tick: number): void {
    const dt = tick - (this.#slotLast[s] as number);
    if (dt <= 0) return;
    const f = evapFactor(ft.evap, dt);
    if (f !== 1) {
      const pool = this.#pool;
      const floor = ft.floor;
      for (let y = 0; y < CHUNK_CELLS; y++) {
        const e = s * CHUNK_CELLS + y;
        const eh = this.#extHi[e] as number;
        const row = s * CHUNK_AREA + y * CHUNK_CELLS;
        for (let x = this.#extLo[e] as number; x <= eh; x++) {
          let v = pool[row + x] as number;
          if (v !== 0) {
            v = Math.fround(v * f);
            pool[row + x] = v < floor ? 0 : v;
          }
        }
      }
    }
    this.#slotLast[s] = tick;
  }

  #add(s: number, cell: number, amount: number, ft: RuntimeFieldType): void {
    const idx = s * CHUNK_AREA + cell;
    let v = Math.fround((this.#pool[idx] as number) + amount);
    if (v > ft.max) v = ft.max;
    this.#pool[idx] = v;
    this.#slotDirty[s] = 1;
    const row = s * CHUNK_CELLS + (cell >> 6);
    const x = cell & 63;
    if (x < (this.#extLo[row] as number)) this.#extLo[row] = x;
    if (x > (this.#extHi[row] as number)) this.#extHi[row] = x;
  }

  /** Deposit now: flush evaporation, add, clamp. False if outside the world or dropped at the cap. */
  deposit(
    colony: number,
    typeId: number,
    xPu: number,
    yPu: number,
    amount: number,
    tick: number,
  ): boolean {
    const field = this.fieldIndex(colony, typeId);
    if (field < 0 || xPu < 0 || yPu < 0 || xPu >= this.widthPu || yPu >= this.heightPu)
      return false;
    const s = this.#slotFor(field, xPu >> CHUNK_SHIFT, yPu >> CHUNK_SHIFT, tick);
    if (s < 0) {
      this.droppedDeposits++;
      return false;
    }
    const ft = this.#typeOfIndex[field % this.#typeCount] as RuntimeFieldType;
    this.#flush(s, ft, tick);
    this.#add(
      s,
      ((yPu >> CELL_SHIFT) & 63) * CHUNK_CELLS + ((xPu >> CELL_SHIFT) & 63),
      Math.fround(amount),
      ft,
    );
    return true;
  }

  /**
   * Queue a deposit made during this tick (agent path). The chunk is allocated now (so the cap
   * and allocation order follow slot order); the value is added by `applyPending`.
   */
  queueDeposit(field: number, xPu: number, yPu: number, amount: number, tick: number): void {
    this.depositAmount[0] = amount;
    this.queueDepositScratch(field, xPu, yPu, tick);
  }

  /**
   * `queueDeposit` with the amount read from `depositAmount[0]`: a double argument of a call that
   * V8 does not inline is boxed (one heap number per call), the scratch cell is not.
   */
  queueDepositScratch(field: number, xPu: number, yPu: number, tick: number): void {
    if (xPu < 0 || yPu < 0 || xPu >= this.widthPu || yPu >= this.heightPu) return;
    const n = this.#pendCount;
    if (n >= this.#pendSlot.length) {
      this.droppedDeposits++;
      return;
    }
    const s = this.#slotFor(field, xPu >> CHUNK_SHIFT, yPu >> CHUNK_SHIFT, tick);
    if (s < 0) {
      this.droppedDeposits++;
      return;
    }
    this.#pendSlot[n] = s;
    this.#pendCell[n] = ((yPu >> CELL_SHIFT) & 63) * CHUNK_CELLS + ((xPu >> CELL_SHIFT) & 63);
    this.#pendAmount[n] = Math.fround(this.depositAmount[0] as number);
    this.#pendCount = n + 1;
  }

  /** Add the queued deposits in queue order (each chunk is flushed once per call). */
  applyPending(tick: number): void {
    const n = this.#pendCount;
    for (let k = 0; k < n; k++) {
      const s = this.#pendSlot[k] as number;
      const ft = this.#typeOfIndex[
        (this.#slotField[s] as number) % this.#typeCount
      ] as RuntimeFieldType;
      this.#flush(s, ft, tick);
      this.#add(s, this.#pendCell[k] as number, this.#pendAmount[k] as number, ft);
    }
    this.#pendCount = 0;
  }

  /** Value at a position as of `tick`: stored value times `k^dt`, no write-back (ADR-002). */
  sample(field: number, xPu: number, yPu: number, tick: number): number {
    this.sampleInto(this.#sampleCell, 0, field, xPu, yPu, tick);
    return this.#sampleCell[0] as number;
  }

  /**
   * `sample` into `out[at]`: a fractional return value of a call V8 does not inline is a heap
   * number, a typed-array store is not (the tick path senses every ant, every tick).
   */
  sampleInto(
    out: Float64Array,
    at: number,
    field: number,
    xPu: number,
    yPu: number,
    tick: number,
  ): void {
    out[at] = 0;
    if (xPu < 0 || yPu < 0 || xPu >= this.widthPu || yPu >= this.heightPu) return;
    const s = this.#grid[
      (field * this.#gh + (yPu >> CHUNK_SHIFT)) * this.#gw + (xPu >> CHUNK_SHIFT)
    ] as number;
    if (s < 0) return;
    let v = this.#pool[
      s * CHUNK_AREA + ((yPu >> CELL_SHIFT) & 63) * CHUNK_CELLS + ((xPu >> CELL_SHIFT) & 63)
    ] as number;
    if (v === 0) return;
    const dt = tick - (this.#slotLast[s] as number);
    if (dt > 0) {
      const evap = (this.#typeOfIndex[field % this.#typeCount] as RuntimeFieldType).evap;
      // two multiplies, not a ternary factor: a phi of an array double and a non-inlined call result is
      // tagged, and Maglev (Node 26) then boxes the array double on every sample
      if (dt < 16) v = Math.fround(v * (evap.kSmall[dt] as number));
      else v = Math.fround(v * evapFactor(evap, dt));
    }
    out[at] = v;
  }

  // ---- diffusion ---------------------------------------------------------------------------

  /**
   * Fields phase: every `diffusionPeriodTicks`-th tick apply the queued agent deposits, then
   * evaporate and diffuse all chunks. Agent deposits therefore become visible up to 4 ticks
   * after they are laid (and are flushed once per chunk instead of once per tick).
   */
  step(tick: number): void {
    if (tick % this.#tuning.diffusionPeriodTicks !== 0) return;
    this.applyPending(tick);
    if (this.chunkCount === 0) return;
    this.#allocateBorderNeighbours(tick);
    const n = this.chunkCount;
    const work = this.#work;
    const sorted = this.#sortedSlots;
    for (let k = 0; k < n; k++) work[k] = sorted[k] as number;
    // B: evaporate into the padded frozen copy; record the nonzero extent of every row
    const pool = this.#pool;
    const scratch = this.#scratch;
    const rowLo = this.#rowLo;
    const rowHi = this.#rowHi;
    for (let k = 0; k < n; k++) {
      const s = work[k] as number;
      const ft = this.#typeOfIndex[
        (this.#slotField[s] as number) % this.#typeCount
      ] as RuntimeFieldType;
      const dt = tick - (this.#slotLast[s] as number);
      const f = dt > 0 ? evapFactor(ft.evap, dt) : 1;
      const floor = ft.floor;
      const base = s * PAD_AREA;
      for (let y = 0; y < CHUNK_CELLS; y++) {
        const r = s * PAD + y + 1;
        const rowBase = base + (y + 1) * PAD;
        // clear what the previous pass left in this scratch row (centre cells only)
        let cl = rowLo[r] as number;
        let ch = rowHi[r] as number;
        if (cl < 1) cl = 1;
        if (ch > CHUNK_CELLS) ch = CHUNK_CELLS;
        for (let x = cl; x <= ch; x++) scratch[rowBase + x] = 0;
        let lo = 100;
        let hi = -1;
        const e = s * CHUNK_CELLS + y;
        const el = this.#extLo[e] as number;
        const eh = this.#extHi[e] as number;
        const src = s * CHUNK_AREA + y * CHUNK_CELLS;
        for (let x = el; x <= eh; x++) {
          let v = pool[src + x] as number;
          if (v === 0) continue;
          if (f !== 1) {
            v = Math.fround(v * f);
            if (v < floor) continue;
          }
          scratch[rowBase + x + 1] = v;
          if (lo === 100) lo = x + 1;
          hi = x + 1;
        }
        rowLo[r] = lo;
        rowHi[r] = hi;
      }
    }
    // B2: halo from the neighbours' frozen centres (missing chunk reads as 0)
    for (let k = 0; k < n; k++) {
      const s = work[k] as number;
      const field = this.#slotField[s] as number;
      const cx = this.#slotCx[s] as number;
      const cy = this.#slotCy[s] as number;
      const base = s * PAD_AREA;
      const w = cx > 0 ? this.#lookup(field, cx - 1, cy) : NO_CHUNK;
      const e = cx + 1 < this.#gw ? this.#lookup(field, cx + 1, cy) : NO_CHUNK;
      const nn = cy > 0 ? this.#lookup(field, cx, cy - 1) : NO_CHUNK;
      const ss = cy + 1 < this.#gh ? this.#lookup(field, cx, cy + 1) : NO_CHUNK;
      for (let y = 1; y <= CHUNK_CELLS; y++) {
        const wv = w >= 0 ? (scratch[w * PAD_AREA + y * PAD + CHUNK_CELLS] as number) : 0;
        const ev = e >= 0 ? (scratch[e * PAD_AREA + y * PAD + 1] as number) : 0;
        scratch[base + y * PAD] = wv;
        scratch[base + y * PAD + CHUNK_CELLS + 1] = ev;
        if (wv !== 0) {
          rowLo[s * PAD + y] = 0;
          if ((rowHi[s * PAD + y] as number) < 0) rowHi[s * PAD + y] = 0;
        }
        if (ev !== 0) {
          rowHi[s * PAD + y] = CHUNK_CELLS + 1;
          if ((rowLo[s * PAD + y] as number) > CHUNK_CELLS + 1)
            rowLo[s * PAD + y] = CHUNK_CELLS + 1;
        }
      }
      let nLo = 100;
      let nHi = -1;
      let sLo = 100;
      let sHi = -1;
      for (let x = 1; x <= CHUNK_CELLS; x++) {
        const nv = nn >= 0 ? (scratch[nn * PAD_AREA + CHUNK_CELLS * PAD + x] as number) : 0;
        const sv = ss >= 0 ? (scratch[ss * PAD_AREA + PAD + x] as number) : 0;
        scratch[base + x] = nv;
        scratch[base + (CHUNK_CELLS + 1) * PAD + x] = sv;
        if (nv !== 0) {
          if (nLo === 100) nLo = x;
          nHi = x;
        }
        if (sv !== 0) {
          if (sLo === 100) sLo = x;
          sHi = x;
        }
      }
      rowLo[s * PAD] = nLo;
      rowHi[s * PAD] = nHi;
      rowLo[s * PAD + CHUNK_CELLS + 1] = sLo;
      rowHi[s * PAD + CHUNK_CELLS + 1] = sHi;
    }
    // C: 5-point stencil over the nonzero region (+1 cell), into the pool; floor; chunk sum in
    // ascending cell order. Cells outside the region have an all-zero neighbourhood: exactly 0.
    let freeCount = 0;
    for (let k = 0; k < n; k++) {
      const s = work[k] as number;
      const ft = this.#typeOfIndex[
        (this.#slotField[s] as number) % this.#typeCount
      ] as RuntimeFieldType;
      const D = ft.diffusionD;
      const floor = ft.floor;
      const base = s * PAD_AREA;
      pool.set(this.#zeros, s * CHUNK_AREA);
      let sum = 0;
      for (let y = 0; y < CHUNK_CELLS; y++) {
        const r = s * PAD + y + 1;
        let lo = rowLo[r - 1] as number;
        let hi = rowHi[r - 1] as number;
        const lo1 = rowLo[r] as number;
        const hi1 = rowHi[r] as number;
        const lo2 = rowLo[r + 1] as number;
        const hi2 = rowHi[r + 1] as number;
        if (lo1 < lo) lo = lo1;
        if (lo2 < lo) lo = lo2;
        if (hi1 > hi) hi = hi1;
        if (hi2 > hi) hi = hi2;
        const e = s * CHUNK_CELLS + y;
        this.#extLo[e] = 100;
        this.#extHi[e] = -1;
        if (lo > hi) continue;
        let outLo = 100;
        let outHi = -1;
        let x0 = lo - 1; // padded x of the first cell to compute
        let x1 = hi + 1;
        if (x0 < 1) x0 = 1;
        if (x1 > CHUNK_CELLS) x1 = CHUNK_CELLS;
        let p = base + (y + 1) * PAD + x0;
        let dst = s * CHUNK_AREA + y * CHUNK_CELLS + (x0 - 1);
        for (let x = x0; x <= x1; x++, p++, dst++) {
          const c = scratch[p] as number;
          const lap = Math.fround(
            Math.fround(
              Math.fround((scratch[p - 1] as number) + (scratch[p + 1] as number)) +
                Math.fround((scratch[p - PAD] as number) + (scratch[p + PAD] as number)),
            ) - Math.fround(4 * c),
          );
          const v = Math.fround(c + Math.fround(D * lap));
          if (v >= floor) {
            pool[dst] = v;
            sum = Math.fround(sum + v);
            if (outLo === 100) outLo = x - 1;
            outHi = x - 1;
          }
        }
        this.#extLo[e] = outLo;
        this.#extHi[e] = outHi;
      }
      this.#slotLast[s] = tick;
      this.#slotDirty[s] = 1;
      if (sum < ft.chunkFreeSum) this.#toFree[freeCount++] = s;
    }
    // D: free the chunks whose sum fell below the floor (ascending key order)
    for (let k = 0; k < freeCount; k++) {
      const s = this.#toFree[k] as number;
      const key = this.#slotKey[s] as number;
      const keys = this.#sortedKeys;
      let lo = 0;
      let hi = this.chunkCount;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if ((keys[mid] as number) < key) lo = mid + 1;
        else hi = mid;
      }
      this.#freeSlot(s, lo);
    }
  }

  /** Allocate a neighbour chunk where a border cell would spread at least the floor into it. */
  #allocateBorderNeighbours(tick: number): void {
    const n = this.chunkCount;
    const order = this.#work;
    const sortedSlots = this.#sortedSlots;
    for (let k = 0; k < n; k++) order[k] = sortedSlots[k] as number;
    const pool = this.#pool;
    for (let k = 0; k < n; k++) {
      const s = order[k] as number;
      const field = this.#slotField[s] as number;
      const cx = this.#slotCx[s] as number;
      const cy = this.#slotCy[s] as number;
      const min = (this.#typeOfIndex[field % this.#typeCount] as RuntimeFieldType).borderAllocMin;
      const o = s * CHUNK_AREA;
      let west = false;
      let east = false;
      let north = false;
      let south = false;
      for (let i = 0; i < CHUNK_CELLS; i++) {
        if ((pool[o + i * CHUNK_CELLS] as number) >= min) west = true;
        if ((pool[o + i * CHUNK_CELLS + 63] as number) >= min) east = true;
        if ((pool[o + i] as number) >= min) north = true;
        if ((pool[o + 63 * CHUNK_CELLS + i] as number) >= min) south = true;
      }
      // neighbours in W, E, N, S order; the cap simply stops growth (mass leaks, no count)
      if (west && cx > 0) this.#slotFor(field, cx - 1, cy, tick);
      if (east && cx + 1 < this.#gw) this.#slotFor(field, cx + 1, cy, tick);
      if (north && cy > 0) this.#slotFor(field, cx, cy - 1, tick);
      if (south && cy + 1 < this.#gh) this.#slotFor(field, cx, cy + 1, tick);
    }
  }

  // ---- brush -------------------------------------------------------------------------------

  /**
   * Allocate the brush stamp scratch now (it is otherwise allocated by the first stroke), so that
   * a stroke inside the tick path, such as the war AI's, allocates nothing.
   */
  reserveBrushScratch(): void {
    if (this.#stamps === null) this.#stamps = new Uint16Array(this.maxChunks * CHUNK_AREA);
  }

  /** Apply a brush intent (ADR-004 section 7): DDA over cells, once per covered cell. */
  applyBrush(b: BrushIntent, tick: number): void {
    if (b.layer !== 0) return;
    const field = this.fieldIndex(b.colony, b.pheromone);
    if (field < 0) return;
    const ft = this.#typeOfIndex[field % this.#typeCount] as RuntimeFieldType;
    const amount = Math.fround(Math.fround(b.strength * ft.brushMax) / 255);
    if (this.#stamps === null) this.#stamps = new Uint16Array(this.maxChunks * CHUNK_AREA);
    if (++this.#brushStamp > 0xffff) {
      this.#stamps.fill(0);
      this.#brushStamp = 1;
    }
    const pts = b.points;
    const r = b.radiusCells;
    let px = 0;
    let py = 0;
    for (let k = 0; k + 1 < pts.length; k += 2) {
      const cx = (pts[k] as number) >> CELL_SHIFT;
      const cy = (pts[k + 1] as number) >> CELL_SHIFT;
      if (k === 0) {
        this.#stampDisc(field, ft, cx, cy, r, amount, tick);
      } else {
        // integer DDA (Bresenham) from the previous cell, excluding it
        const dx = cx > px ? cx - px : px - cx;
        const dy = cy > py ? cy - py : py - cy;
        const sx = px < cx ? 1 : -1;
        const sy = py < cy ? 1 : -1;
        let err = dx - dy;
        let x = px;
        let y = py;
        while (x !== cx || y !== cy) {
          const e2 = 2 * err;
          if (e2 > -dy) {
            err -= dy;
            x += sx;
          }
          if (e2 < dx) {
            err += dx;
            y += sy;
          }
          this.#stampDisc(field, ft, x, y, r, amount, tick);
        }
      }
      px = cx;
      py = cy;
    }
  }

  #stampDisc(
    field: number,
    ft: RuntimeFieldType,
    cx: number,
    cy: number,
    r: number,
    amount: number,
    tick: number,
  ): void {
    const stamps = this.#stamps as Uint16Array;
    const stamp = this.#brushStamp;
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= this.#cellsH) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= this.#cellsW || dx * dx + dy * dy > r2) continue;
        const s = this.#slotFor(field, x >> 6, y >> 6, tick);
        if (s < 0) {
          this.droppedDeposits++;
          continue;
        }
        const cell = (y & 63) * CHUNK_CELLS + (x & 63);
        const si = s * CHUNK_AREA + cell;
        if (stamps[si] === stamp) continue;
        stamps[si] = stamp;
        this.#flush(s, ft, tick);
        this.#add(s, cell, amount, ft);
      }
    }
  }

  // ---- host read API -----------------------------------------------------------------------

  /** View of a chunk's stored values (valid until the chunk is freed), or undefined. */
  readChunk(key: number): Float32Array | undefined {
    const s = this.#slotOfKey(key);
    return s < 0 ? undefined : this.#pool.subarray(s * CHUNK_AREA, (s + 1) * CHUNK_AREA);
  }

  chunkLastUpdate(key: number): number {
    const s = this.#slotOfKey(key);
    return s < 0 ? -1 : (this.#slotLast[s] as number);
  }

  #slotOfKey(key: number): number {
    const d = decodeChunkKey(key);
    const field = this.fieldIndex(d.colony, d.type);
    if (d.layer !== 0 || field < 0 || d.cx >= this.#gw || d.cy >= this.#gh) return -1;
    return this.#lookup(field, d.cx, d.cy);
  }

  /**
   * `k^(tick - lastUpdate)` for the chunk's type: multiply the stored values by it to get the
   * values at `tick` (what sensing reads). 1 if the chunk does not exist or is current.
   */
  chunkDecayFactor(key: number, tick: number): number {
    const s = this.#slotOfKey(key);
    if (s < 0) return 1;
    const dt = tick - (this.#slotLast[s] as number);
    if (dt <= 0) return 1;
    const ft = this.#typeOfIndex[
      (this.#slotField[s] as number) % this.#typeCount
    ] as RuntimeFieldType;
    return evapFactor(ft.evap, dt);
  }

  /** Visit the chunks of (colony, type) changed since `clearDirty`, ascending key. */
  forEachDirtyChunk(
    colony: number,
    typeId: number,
    cb: (key: number, data: Float32Array, lastUpdateTick: number) => void,
  ): void {
    this.#each(colony, typeId, true, cb);
  }

  /** Visit every chunk of (colony, type), ascending key. */
  forEachChunk(
    colony: number,
    typeId: number,
    cb: (key: number, data: Float32Array, lastUpdateTick: number) => void,
  ): void {
    this.#each(colony, typeId, false, cb);
  }

  #each(
    colony: number,
    typeId: number,
    dirtyOnly: boolean,
    cb: (key: number, data: Float32Array, lastUpdateTick: number) => void,
  ): void {
    const field = this.fieldIndex(colony, typeId);
    if (field < 0) return;
    for (let k = 0; k < this.chunkCount; k++) {
      const s = this.#sortedSlots[k] as number;
      if (this.#slotField[s] !== field || (dirtyOnly && this.#slotDirty[s] === 0)) continue;
      cb(
        this.#sortedKeys[k] as number,
        this.#pool.subarray(s * CHUNK_AREA, (s + 1) * CHUNK_AREA),
        this.#slotLast[s] as number,
      );
    }
  }

  /** Clear the dirty flags of (colony, type). */
  clearDirty(colony: number, typeId: number): void {
    const field = this.fieldIndex(colony, typeId);
    if (field < 0) return;
    for (let k = 0; k < this.chunkCount; k++) {
      const s = this.#sortedSlots[k] as number;
      if (this.#slotField[s] === field) this.#slotDirty[s] = 0;
    }
  }

  /**
   * Report and forget the keys of chunks freed since the last drain for (colony, type). A key
   * may have been reallocated since: the host checks `readChunk`. Keys of other fields stay.
   */
  drainFreedChunks(colony: number, typeId: number, cb: (key: number) => void): void {
    const field = this.fieldIndex(colony, typeId);
    if (field < 0) return;
    const typeKeyPart = typeId;
    let keep = 0;
    for (let i = 0; i < this.#freedCount; i++) {
      const key = this.#freed[i] as number;
      const d = decodeChunkKey(key);
      if (d.colony === colony && d.type === typeKeyPart) cb(key);
      else this.#freed[keep++] = key;
    }
    this.#freedCount = keep;
  }

  // ---- hash --------------------------------------------------------------------------------

  /**
   * Free every chunk and drop the queued deposits (before a load reads the chunks back). The pool
   * is zeroed, so a slot allocated later starts clean.
   */
  #clear(): void {
    this.#pool.fill(0);
    this.#slotUsed.fill(0);
    this.#slotDirty.fill(0);
    this.#grid.fill(NO_CHUNK);
    this.#fieldChunks.fill(0);
    this.chunkCount = 0;
    this.#freeHint = 0;
    this.#freedCount = 0;
    this.#pendCount = 0;
  }

  /**
   * Hash and save section FIELDS (tag 4): chunk count, dropped deposits, queued deposit count,
   * then per chunk (ascending key) key, tick and the 4,096 stored Float32 cells as bit patterns,
   * then the queued deposits. `read` allocates the chunks in ascending key order, so pool slots
   * may differ from the saved run; no result depends on a slot (ADR-007 section 2.1). The row
   * extents are an optimisation that only has to be a superset, so a loaded chunk gets the full
   * extent.
   */
  hashSection(): StateSection {
    return {
      tag: HashTag.FIELDS,
      version: 1,
      wordCount: () => 3 + this.chunkCount * (3 + CHUNK_AREA) + this.#pendCount * 4,
      write: (h: WordSink) => {
        h.word(this.chunkCount);
        h.word(this.droppedDeposits);
        h.word(this.#pendCount);
        for (let k = 0; k < this.chunkCount; k++) {
          const s = this.#sortedSlots[k] as number;
          const key = this.#sortedKeys[k] as number;
          h.word(key % TWO32);
          h.word(Math.floor(key / TWO32));
          h.word(this.#slotLast[s] as number);
          h.bytes(this.#poolU32, this.#poolU8, s * CHUNK_AREA * 4, CHUNK_AREA * 4);
        }
        // queued deposits (agent deposits of the last ticks, applied at the next diffusion tick)
        for (let k = 0; k < this.#pendCount; k++) {
          const key = this.#slotKey[this.#pendSlot[k] as number] as number;
          h.word(key % TWO32);
          h.word(Math.floor(key / TWO32));
          h.word(this.#pendCell[k] as number);
          this.#f32[0] = this.#pendAmount[k] as number;
          h.word(this.#u32tmp[0] as number);
        }
      },
      read: (src: WordSource) => {
        this.#clear();
        const count = src.word();
        this.droppedDeposits = src.word();
        const pending = src.word();
        if (count > this.maxChunks)
          throw new Error(`save has ${count} field chunks, pool is ${this.maxChunks}`);
        if (pending > this.#pendSlot.length) throw new Error(`save has ${pending} queued deposits`);
        for (let k = 0; k < count; k++) {
          const key = this.#readKey(src);
          const d = decodeChunkKey(key);
          const field = this.fieldIndex(d.colony, d.type);
          if (field < 0 || d.layer !== 0 || d.cx >= this.#gw || d.cy >= this.#gh)
            throw new Error(`save has a field chunk outside this world (key ${key})`);
          const last = src.word();
          const s = this.#slotFor(field, d.cx, d.cy, last);
          if (s < 0) throw new Error('save has more field chunks than the pool');
          this.#slotLast[s] = last;
          src.bytes(this.#poolU8, s * CHUNK_AREA * 4, CHUNK_AREA * 4);
          this.#extLo.fill(0, s * CHUNK_CELLS, (s + 1) * CHUNK_CELLS);
          this.#extHi.fill(CHUNK_CELLS - 1, s * CHUNK_CELLS, (s + 1) * CHUNK_CELLS);
        }
        for (let k = 0; k < pending; k++) {
          const slot = this.#slotOfKey(this.#readKey(src));
          if (slot < 0) throw new Error('save queues a deposit into a chunk that is not saved');
          this.#pendSlot[k] = slot;
          this.#pendCell[k] = src.word();
          this.#u32tmp[0] = src.word();
          this.#pendAmount[k] = this.#f32[0] as number;
        }
        this.#pendCount = pending;
      },
    };
  }

  #readKey(src: WordSource): number {
    const lo = src.word() >>> 0;
    return (src.word() >>> 0) * TWO32 + lo;
  }
}

/** Register the fields phase (which also applies queued deposits), the brush handler and the hash section. */
export function installFields(sim: Sim, fields: FieldSet): void {
  sim.register('fields', {
    id: SystemId.FIELDS,
    run: (ctx) => fields.step(ctx.tick),
  });
  sim.setIntentHandler('brush', (intent) => fields.applyBrush(intent, sim.nextTick));
  sim.registerHashSection(fields.hashSection());
}
