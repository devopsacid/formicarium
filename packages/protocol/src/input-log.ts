/**
 * FLG1 input log: constants and record types only (ADR-004 section 8). The reader and writer
 * live in `packages/sim`. Binary, little-endian, append-only, records 4-byte aligned.
 */
export const LOG_MAGIC = 0x31474c46; // "FLG1" little-endian
export const LOG_HEADER_BYTES = 32;
/** u32 tick, u32 seq, u8 kind, u8 0, u16 payloadBytes (ADR-004 section 8). */
export const LOG_RECORD_HEADER_BYTES = 12;
export const LOG_CHECKPOINT_INTERVAL_TICKS = 100;

export const LogKind = {
  Brush: 1,
  Speed: 2,
  Pause: 3,
  Focus: 4,
  Checkpoint: 0x70,
  End: 0x7f,
} as const;
export type LogKind = (typeof LogKind)[keyof typeof LogKind];

/** Header field byte offsets (u32 unless noted). */
export const LogHeaderOffset = {
  MAGIC: 0,
  LOG_VERSION: 4, // u16
  PROTOCOL_VERSION: 6, // u16
  SEED: 8,
  DATA_HASH: 12,
  START_TICK: 16,
  START_HASH_A: 20,
  START_HASH_B: 24,
  ENTITY_LAYOUT_VERSION: 28, // u16
  SNAPSHOT_LAYOUT_VERSION: 30, // u16
} as const;

/** Record header byte offsets: u32 tick, u32 seq, u8 kind, u8 zero, u16 payloadBytes. */
export const LogRecordOffset = { TICK: 0, SEQ: 4, KIND: 8, ZERO: 9, PAYLOAD_BYTES: 10 } as const;

/** Fixed payload sizes in bytes. Brush is variable: BRUSH_FIXED + 8 * n. */
export const LogPayloadBytes = {
  BrushFixed: 8, // u8 pheromone, colony, layer, strength, radiusCells, u8 0, u16 n
  Speed: 4,
  Pause: 4,
  Focus: 12, // u8 layer, 3 zero, i16 cx0, cy0, cx1, cy1
  Hash: 8,
} as const;

export interface InputLogHeader {
  logVersion: number;
  protocolVersion: number;
  seed: number;
  dataHash: number;
  startTick: number;
  startHashA: number;
  startHashB: number;
  entityLayoutVersion: number;
  snapshotLayoutVersion: number;
}

export interface CheckpointRecord {
  kind: typeof LogKind.Checkpoint;
  tick: number;
  seq: 0;
  hashA: number;
  hashB: number;
}
export interface EndRecord {
  kind: typeof LogKind.End;
  tick: number;
  seq: 0;
  hashA: number;
  hashB: number;
}
export type IntentLogKind =
  typeof LogKind.Brush | typeof LogKind.Speed | typeof LogKind.Pause | typeof LogKind.Focus;

/** Round up to the 4-byte record alignment. */
export function alignRecord(bytes: number): number {
  return (bytes + 3) & ~3;
}

/** Total bytes of a record with `payloadBytes` payload, including header and zero padding. */
export function recordByteLength(payloadBytes: number): number {
  return LOG_RECORD_HEADER_BYTES + alignRecord(payloadBytes);
}

export function brushPayloadBytes(pointCount: number): number {
  return LogPayloadBytes.BrushFixed + 8 * pointCount;
}

/**
 * Log version 2 header: the 32-byte v1 header (with `LOG_VERSION` = 2) followed by the
 * information a replay needs to rebuild the world from the file alone. The v1 constants and
 * layout are unchanged (`INPUT_LOG_VERSION` stays 1 until the sim writer moves to v2).
 *
 *   32 u32 entity capacity | 36 u16 scenario byte length n | 38 u16 0 |
 *   40 n bytes of ASCII scenario id (e.g. "stub:5000"), zero padded to 4 bytes.
 *
 * Records start at `logHeaderV2Bytes(n)`.
 */
export const INPUT_LOG_VERSION_2 = 2 as const;
export const LOG_HEADER_V2_FIXED_BYTES = 40;
export const LogHeaderV2Offset = { CAPACITY: 32, SCENARIO_BYTES: 36, SCENARIO: 40 } as const;
export const LOG_SCENARIO_MAX_BYTES = 255;

export function logHeaderV2Bytes(scenarioBytes: number): number {
  return LOG_HEADER_V2_FIXED_BYTES + alignRecord(scenarioBytes);
}

export interface InputLogHeaderV2 extends InputLogHeader {
  capacity: number;
  scenario: string;
}

export function encodeLogHeaderV2(h: Omit<InputLogHeaderV2, 'logVersion'>): Uint8Array {
  const n = h.scenario.length;
  if (n > LOG_SCENARIO_MAX_BYTES) throw new Error('scenario id too long');
  const out = new Uint8Array(logHeaderV2Bytes(n));
  const v = new DataView(out.buffer);
  v.setUint32(LogHeaderOffset.MAGIC, LOG_MAGIC, true);
  v.setUint16(LogHeaderOffset.LOG_VERSION, INPUT_LOG_VERSION_2, true);
  v.setUint16(LogHeaderOffset.PROTOCOL_VERSION, h.protocolVersion, true);
  v.setUint32(LogHeaderOffset.SEED, h.seed, true);
  v.setUint32(LogHeaderOffset.DATA_HASH, h.dataHash, true);
  v.setUint32(LogHeaderOffset.START_TICK, h.startTick, true);
  v.setUint32(LogHeaderOffset.START_HASH_A, h.startHashA, true);
  v.setUint32(LogHeaderOffset.START_HASH_B, h.startHashB, true);
  v.setUint16(LogHeaderOffset.ENTITY_LAYOUT_VERSION, h.entityLayoutVersion, true);
  v.setUint16(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION, h.snapshotLayoutVersion, true);
  v.setUint32(LogHeaderV2Offset.CAPACITY, h.capacity, true);
  v.setUint16(LogHeaderV2Offset.SCENARIO_BYTES, n, true);
  for (let i = 0; i < n; i++) {
    const c = h.scenario.charCodeAt(i);
    if (c > 127) throw new Error('scenario id must be ASCII');
    out[LogHeaderV2Offset.SCENARIO + i] = c;
  }
  return out;
}

/** Decode a v2 header; `bytes` is the start of the file. Returns the header and its length. */
export function decodeLogHeaderV2(bytes: Uint8Array): { header: InputLogHeaderV2; length: number } {
  if (bytes.length < LOG_HEADER_V2_FIXED_BYTES) throw new Error('log header too short');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(LogHeaderOffset.MAGIC, true) !== LOG_MAGIC) throw new Error('bad log magic');
  if (v.getUint16(LogHeaderOffset.LOG_VERSION, true) !== INPUT_LOG_VERSION_2) {
    throw new Error('not a version 2 log');
  }
  const n = v.getUint16(LogHeaderV2Offset.SCENARIO_BYTES, true);
  const length = logHeaderV2Bytes(n);
  if (bytes.length < length) throw new Error('log header too short');
  let scenario = '';
  for (let i = 0; i < n; i++) {
    scenario += String.fromCharCode(bytes[LogHeaderV2Offset.SCENARIO + i] as number);
  }
  return {
    length,
    header: {
      logVersion: INPUT_LOG_VERSION_2,
      protocolVersion: v.getUint16(LogHeaderOffset.PROTOCOL_VERSION, true),
      seed: v.getUint32(LogHeaderOffset.SEED, true),
      dataHash: v.getUint32(LogHeaderOffset.DATA_HASH, true),
      startTick: v.getUint32(LogHeaderOffset.START_TICK, true),
      startHashA: v.getUint32(LogHeaderOffset.START_HASH_A, true),
      startHashB: v.getUint32(LogHeaderOffset.START_HASH_B, true),
      entityLayoutVersion: v.getUint16(LogHeaderOffset.ENTITY_LAYOUT_VERSION, true),
      snapshotLayoutVersion: v.getUint16(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION, true),
      capacity: v.getUint32(LogHeaderV2Offset.CAPACITY, true),
      scenario,
    },
  };
}
