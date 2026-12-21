/**
 * FLG1 input log: constants, record types and the header codec (ADR-004 section 8). The record
 * reader and writer live in `packages/sim`. Binary, little-endian, append-only, records 4-byte
 * aligned.
 */
import {
  isDifficulty,
  isSetupId,
  parseSetupId,
  setupId,
  type Difficulty,
  type GameSetup,
} from './setup.ts';
import { isKnownWorldFlags } from './predators.ts';
import { INPUT_LOG_VERSION, isCompatibleInputLog } from './versions.ts';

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
  /** ADR-009 section 6.3; log version 4. */
  NestSite: 6,
  /** ADR-006 section 7.5; log version 5. */
  Blueprint: 7,
  /** ADR-015 section 5; log version 6. */
  PlacePredator: 8,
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
  NestSite: 12, // u8 colony, u8 0, u16 0, i32 x, i32 y (see nest-site.ts)
  Blueprint: 12, // u8 nest, op, tag, u8 0, i16 x0, y0, x1, y1 (see blueprint.ts)
  PlacePredator: 12, // u8 animal, u8 0, u16 0, i32 x, i32 y (see predators.ts)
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
  /**
   * Composed setup (log version 4, setupKind 1); null or absent for a named scenario. A decoded
   * header always has it (null for named scenarios) and then `scenario` is "". The encoder
   * takes either; with a setup it ignores `scenario`.
   */
  setup?: GameSetup | null;
  /**
   * Per-run world flags (log version 6, header byte 41; `WorldFlag`). A decoded header always has
   * it (0 for a log 5); the encoder treats absent as 0.
   */
  worldFlags?: number;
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
  | typeof LogKind.Policy
  | typeof LogKind.NestSite
  | typeof LogKind.Blueprint
  | typeof LogKind.PlacePredator;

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
 *   32 u32 entity capacity | 36 u32 initial ant count | 40 u16 id byte length n |
 *   42 u8 setupKind | 43 u8 difficulty | 44 n bytes of ASCII id, zero padded to 4 bytes.
 *
 * Log version 4 (ADR-009 section 6.3) reinterprets bytes 42..43 (a zero u16 before):
 * setupKind 0 = named scenario, the id is the scenario id (e.g. "trail-toy") and difficulty is
 * 0; setupKind 1 = composed setup, the id is `<biome>/<start>` and byte 43 is the difficulty.
 *
 * Log version 6 (ADR-015 section 6.4) makes byte 40 a u8 id length (ids are at most 255 bytes, so
 * the high byte of version 5's u16 was always 0) and byte 41 a u8 `worldFlags`. Records and every
 * other offset are unchanged, so a log 5 reads as a log 6 with flags 0 (`COMPATIBLE_INPUT_LOGS`).
 *
 * Records start at `logHeaderBytes(n)`. Logs of versions 1..3 are not read any more.
 */
export const LOG_HEADER_FIXED_BYTES = 44;
export const LogHeaderExtOffset = {
  CAPACITY: 32,
  ANT_COUNT: 36,
  /** u8 since log version 6 (u16 before; the high byte was always 0). */
  SCENARIO_BYTES: 40,
  /** u8 `WorldFlag` bits (log version 6); the high byte of the id length in a log 5. */
  WORLD_FLAGS: 41,
  /** u8: 0 named scenario, 1 composed setup (log version 4). */
  SETUP_KIND: 42,
  /** u8: difficulty 0..2 for setupKind 1, else 0 (log version 4). */
  DIFFICULTY: 43,
  SCENARIO: 44,
} as const;
export const LOG_SCENARIO_MAX_BYTES = 255;
export const SetupKind = { SCENARIO: 0, SETUP: 1 } as const;

export function logHeaderBytes(scenarioBytes: number): number {
  return LOG_HEADER_FIXED_BYTES + alignRecord(scenarioBytes);
}

export function encodeLogHeader(h: Omit<InputLogHeader, 'logVersion'>): Uint8Array {
  const setup = h.setup ?? null;
  if (
    setup !== null &&
    (!isSetupId(setup.biome) || !isSetupId(setup.start) || !isDifficulty(setup.difficulty))
  )
    throw new Error('bad game setup');
  const id = setup !== null ? setupId(setup) : h.scenario;
  const n = id.length;
  if (n > LOG_SCENARIO_MAX_BYTES) throw new Error('scenario id too long');
  const worldFlags = h.worldFlags ?? 0;
  if (!isKnownWorldFlags(worldFlags)) throw new Error(`unsupported world flags ${worldFlags}`);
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
  v.setUint8(LogHeaderExtOffset.SCENARIO_BYTES, n);
  v.setUint8(LogHeaderExtOffset.WORLD_FLAGS, worldFlags);
  v.setUint8(LogHeaderExtOffset.SETUP_KIND, setup !== null ? SetupKind.SETUP : SetupKind.SCENARIO);
  v.setUint8(LogHeaderExtOffset.DIFFICULTY, setup !== null ? setup.difficulty : 0);
  for (let i = 0; i < n; i++) {
    const c = id.charCodeAt(i);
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
  if (!isCompatibleInputLog(version)) throw new Error(`unsupported log version ${version}`);
  if (bytes.length < LOG_HEADER_FIXED_BYTES) throw new Error('log header too short');
  // log 5: u16 id length at 40 (ids are at most 255 bytes, so byte 41 is 0 for a valid one)
  const n =
    version === 5
      ? v.getUint16(LogHeaderExtOffset.SCENARIO_BYTES, true)
      : v.getUint8(LogHeaderExtOffset.SCENARIO_BYTES);
  const worldFlags = version === 5 ? 0 : v.getUint8(LogHeaderExtOffset.WORLD_FLAGS);
  if (n > LOG_SCENARIO_MAX_BYTES) throw new Error('scenario id too long');
  if (!isKnownWorldFlags(worldFlags)) throw new Error(`unsupported world flags ${worldFlags}`);
  const length = logHeaderBytes(n);
  if (bytes.length < length) throw new Error('log header too short');
  let id = '';
  for (let i = 0; i < n; i++) {
    id += String.fromCharCode(bytes[LogHeaderExtOffset.SCENARIO + i] as number);
  }
  const kind = v.getUint8(LogHeaderExtOffset.SETUP_KIND);
  const difficulty = v.getUint8(LogHeaderExtOffset.DIFFICULTY);
  let scenario = id;
  let setup: GameSetup | null = null;
  if (kind === SetupKind.SETUP) {
    const parts = parseSetupId(id);
    if (parts === null) throw new Error('bad setup id in log header');
    if (!isDifficulty(difficulty)) throw new Error('bad difficulty in log header');
    setup = { biome: parts.biome, start: parts.start, difficulty: difficulty as Difficulty };
    scenario = '';
  } else if (kind !== SetupKind.SCENARIO || difficulty !== 0) {
    throw new Error('bad setup kind in log header');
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
      setup,
      worldFlags,
    },
  };
}
