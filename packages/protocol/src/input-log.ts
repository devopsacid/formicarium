/**
 * FLG1 input log: constants and record types only (ADR-004 section 8). The reader and writer
 * live in `packages/sim`. Binary, little-endian, append-only, records 4-byte aligned.
 */
export const LOG_MAGIC = 0x31474c46; // "FLG1" little-endian
export const LOG_HEADER_BYTES = 32;
export const LOG_RECORD_HEADER_BYTES = 8;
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
