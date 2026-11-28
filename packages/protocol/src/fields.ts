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
