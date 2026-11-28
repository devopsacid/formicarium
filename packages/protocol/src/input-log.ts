/**
 * FLG1 input log: constants, record types and the header codec (ADR-004 section 8). The record
 * reader and writer live in `packages/sim`. Binary, little-endian, append-only, records 4-byte
 * aligned.
 */
import { INPUT_LOG_VERSION } from './versions.ts';

export const LOG_MAGIC = 0x31474c46; // "FLG1" little-endian
/** The fixed prefix shared by all log versions; version 2 appends more (see `logHeaderBytes`). */
export const LOG_HEADER_BYTES = 32;
/** u32 tick, u32 seq, u8 kind, u8 0, u16 payloadBytes (ADR-004 section 8). */
export const LOG_RECORD_HEADER_BYTES = 12;
export const LOG_CHECKPOINT_INTERVAL_TICKS = 100;

export const LogKind = {
  Brush: 1,
  Speed: 2,
  Pause: 3,
  Focus: 4,
  /** ADR-008 section i.5; log version 3. */
  Policy: 5,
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
  Policy: 4, // u8 colony, u8 key, i8 value, u8 0 (see policy.ts)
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
  /** Entity capacity of the run (slots; affects spawn rejection and the hash). */
  capacity: number;
  /** Ants spawned by the scenario at tick 0. */
  antCount: number;
  /** Scenario id (ASCII, at most 255 bytes); "" when the run did not use a scenario. */
  scenario: string;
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
  | typeof LogKind.Brush
  | typeof LogKind.Speed
  | typeof LogKind.Pause
  | typeof LogKind.Focus
  | typeof LogKind.Policy;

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
 * Log header, version 2: the 32-byte prefix above (with `LOG_VERSION` = 2) followed by what a
 * replay needs to rebuild the run from the file alone.
 *
 *   32 u32 entity capacity | 36 u32 initial ant count | 40 u16 scenario byte length n |
 *   42 u16 0 | 44 n bytes of ASCII scenario id (e.g. "trail-toy"), zero padded to 4 bytes.
 *
 * Records start at `logHeaderBytes(n)`. Version 1 logs (32-byte header) are not read any more.
 */
export const LOG_HEADER_FIXED_BYTES = 44;
export const LogHeaderExtOffset = {
  CAPACITY: 32,
  ANT_COUNT: 36,
  SCENARIO_BYTES: 40,
  SCENARIO: 44,
} as const;
export const LOG_SCENARIO_MAX_BYTES = 255;

export function logHeaderBytes(scenarioBytes: number): number {
  return LOG_HEADER_FIXED_BYTES + alignRecord(scenarioBytes);
}

export function encodeLogHeader(h: Omit<InputLogHeader, 'logVersion'>): Uint8Array {
  const n = h.scenario.length;
  if (n > LOG_SCENARIO_MAX_BYTES) throw new Error('scenario id too long');
  const out = new Uint8Array(logHeaderBytes(n));
  const v = new DataView(out.buffer);
  v.setUint32(LogHeaderOffset.MAGIC, LOG_MAGIC, true);
  v.setUint16(LogHeaderOffset.LOG_VERSION, INPUT_LOG_VERSION, true);
  v.setUint16(LogHeaderOffset.PROTOCOL_VERSION, h.protocolVersion, true);
  v.setUint32(LogHeaderOffset.SEED, h.seed, true);
  v.setUint32(LogHeaderOffset.DATA_HASH, h.dataHash, true);
  v.setUint32(LogHeaderOffset.START_TICK, h.startTick, true);
  v.setUint32(LogHeaderOffset.START_HASH_A, h.startHashA, true);
  v.setUint32(LogHeaderOffset.START_HASH_B, h.startHashB, true);
  v.setUint16(LogHeaderOffset.ENTITY_LAYOUT_VERSION, h.entityLayoutVersion, true);
  v.setUint16(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION, h.snapshotLayoutVersion, true);
  v.setUint32(LogHeaderExtOffset.CAPACITY, h.capacity, true);
  v.setUint32(LogHeaderExtOffset.ANT_COUNT, h.antCount, true);
  v.setUint16(LogHeaderExtOffset.SCENARIO_BYTES, n, true);
  for (let i = 0; i < n; i++) {
    const c = h.scenario.charCodeAt(i);
    if (c > 127) throw new Error('scenario id must be ASCII');
    out[LogHeaderExtOffset.SCENARIO + i] = c;
  }
  return out;
}

/** Decode a version 2 header; `bytes` is the start of the file. Returns the header and its length. */
export function decodeLogHeader(bytes: Uint8Array): { header: InputLogHeader; length: number } {
  if (bytes.length < 8) throw new Error('log header too short');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(LogHeaderOffset.MAGIC, true) !== LOG_MAGIC) throw new Error('bad log magic');
  const version = v.getUint16(LogHeaderOffset.LOG_VERSION, true);
  if (version !== INPUT_LOG_VERSION) throw new Error(`unsupported log version ${version}`);
  if (bytes.length < LOG_HEADER_FIXED_BYTES) throw new Error('log header too short');
  const n = v.getUint16(LogHeaderExtOffset.SCENARIO_BYTES, true);
  const length = logHeaderBytes(n);
  if (bytes.length < length) throw new Error('log header too short');
  let scenario = '';
  for (let i = 0; i < n; i++) {
    scenario += String.fromCharCode(bytes[LogHeaderExtOffset.SCENARIO + i] as number);
  }
  return {
    length,
    header: {
      logVersion: version,
      protocolVersion: v.getUint16(LogHeaderOffset.PROTOCOL_VERSION, true),
      seed: v.getUint32(LogHeaderOffset.SEED, true),
      dataHash: v.getUint32(LogHeaderOffset.DATA_HASH, true),
      startTick: v.getUint32(LogHeaderOffset.START_TICK, true),
      startHashA: v.getUint32(LogHeaderOffset.START_HASH_A, true),
      startHashB: v.getUint32(LogHeaderOffset.START_HASH_B, true),
      entityLayoutVersion: v.getUint16(LogHeaderOffset.ENTITY_LAYOUT_VERSION, true),
      snapshotLayoutVersion: v.getUint16(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION, true),
      capacity: v.getUint32(LogHeaderExtOffset.CAPACITY, true),
      antCount: v.getUint32(LogHeaderExtOffset.ANT_COUNT, true),
      scenario,
    },
  };
}
