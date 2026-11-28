/** Field chunk message payload (ADR-004 section 5). Pure encode/decode; no sim state. */
export const FIELD_CHUNK_CELLS = 64;
export const FIELD_CHUNK_BYTES = FIELD_CHUNK_CELLS * FIELD_CHUNK_CELLS; // one byte per cell
export const FIELD_OP_DATA = 0;
export const FIELD_OP_REMOVED = 1;
export const FIELD_ENTRY_HEADER_BYTES = 12;
export const FIELD_MAX_CHUNKS_PER_MESSAGE = 256;
export const FIELD_UPDATE_INTERVAL_MS = 200;
export const FIELD_FULL_INTERVAL_MS = 2000;

export interface FieldChunkEntry {
  /** Exact integer < 2^44 (ADR-003 section 3). */
  key: number;
  op: typeof FIELD_OP_DATA | typeof FIELD_OP_REMOVED;
  /** FIELD_CHUNK_BYTES bytes when op is data, absent when removed. */
  data?: Uint8Array;
}

const TWO32 = 4294967296;

export function fieldMessageByteLength(entries: readonly FieldChunkEntry[]): number {
  let n = 4;
  for (const e of entries) {
    n += FIELD_ENTRY_HEADER_BYTES + (e.op === FIELD_OP_DATA ? FIELD_CHUNK_BYTES : 0);
  }
  return n;
}

export function encodeFieldMessage(entries: readonly FieldChunkEntry[]): ArrayBuffer {
  const buffer = new ArrayBuffer(fieldMessageByteLength(entries));
  const view = new DataView(buffer);
  view.setUint32(0, entries.length, true);
  let at = 4;
  for (const e of entries) {
    view.setUint32(at, e.key % TWO32, true);
    view.setUint32(at + 4, Math.floor(e.key / TWO32), true);
    view.setUint32(at + 8, e.op, true);
    at += FIELD_ENTRY_HEADER_BYTES;
    if (e.op === FIELD_OP_DATA) {
      if (!e.data || e.data.length !== FIELD_CHUNK_BYTES) throw new Error('bad field chunk data');
      new Uint8Array(buffer, at, FIELD_CHUNK_BYTES).set(e.data);
      at += FIELD_CHUNK_BYTES;
    }
  }
  return buffer;
}

/** Decoded `data` entries are views into `buffer`. */
export function decodeFieldMessage(buffer: ArrayBuffer): FieldChunkEntry[] {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const out: FieldChunkEntry[] = [];
  let at = 4;
  for (let i = 0; i < count; i++) {
    const key = view.getUint32(at + 4, true) * TWO32 + view.getUint32(at, true);
    const op = view.getUint32(at + 8, true);
    at += FIELD_ENTRY_HEADER_BYTES;
    if (op === FIELD_OP_DATA) {
      out.push({ key, op, data: new Uint8Array(buffer, at, FIELD_CHUNK_BYTES) });
      at += FIELD_CHUNK_BYTES;
    } else if (op === FIELD_OP_REMOVED) {
      out.push({ key, op });
    } else {
      throw new Error(`unknown field op ${op}`);
    }
  }
  return out;
}

/** Position units (ADR-001/002): 1 cm = 256 pu; a field cell is 2 cm; a chunk is 64 cells. */
export const PU_PER_CM = 256;
export const FIELD_CELL_CM = 2;
export const FIELD_CELL_PU = FIELD_CELL_CM * PU_PER_CM; // 512
export const FIELD_CHUNK_CM = FIELD_CHUNK_CELLS * FIELD_CELL_CM; // 128
export const FIELD_CHUNK_PU = FIELD_CHUNK_CM * PU_PER_CM; // 32,768 (cx = x >> 15)

/**
 * Chunk byte layout inside a data entry: row-major, `byte[row * 64 + col]`, x grows with `col`,
 * y grows with `row`; cell (0, 0) is the chunk's low-x, low-y corner.
 */

export interface FieldKeyParts {
  layer: number;
  colony: number;
  type: number;
  cx: number;
  cy: number;
}

/** Chunk key, exact integer < 2^44 (ADR-003 section 3). */
export function fieldKey(
  layer: number,
  colony: number,
  type: number,
  cx: number,
  cy: number,
): number {
  return (((layer * 256 + colony) * 16 + type) * 4096 + cy) * 4096 + cx;
}

export function decodeFieldKey(key: number): FieldKeyParts {
  const cx = key % 4096;
  const r1 = Math.floor(key / 4096);
  const cy = r1 % 4096;
  const r2 = Math.floor(r1 / 4096);
  const type = r2 % 16;
  const r3 = Math.floor(r2 / 16);
  const colony = r3 % 256;
  const layer = Math.floor(r3 / 256);
  return { layer, colony, type, cx, cy };
}

export interface ChunkRect {
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
}

/**
 * Inclusive chunk rectangle that covers a view rectangle given in cm, clamped to a world of
 * `worldWidthCm` by `worldHeightCm` (focus intent quantisation, ADR-004 section 7).
 */
export function focusRectForViewCm(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  worldWidthCm: number,
  worldHeightCm: number,
): ChunkRect {
  const maxCx = Math.max(0, Math.ceil(worldWidthCm / FIELD_CHUNK_CM) - 1);
  const maxCy = Math.max(0, Math.ceil(worldHeightCm / FIELD_CHUNK_CM) - 1);
  const q = (v: number, max: number): number =>
    Math.min(max, Math.max(0, Math.floor(v / FIELD_CHUNK_CM)));
  return { cx0: q(x0, maxCx), cy0: q(y0, maxCy), cx1: q(x1, maxCx), cy1: q(y1, maxCy) };
}
