/**
 * Save container codecs (ADR-007 sections 3, 5.4, 6 and 8.1): the 64-byte header, the body record
 * framing, the limits, the body checksum and `LoadRefusal`. Pure; no sim import, so the main
 * thread can check an imported file's header without the worker. Compression is not done here
 * (`CompressionStream` and `zlib` live in the worker and the tools); this module sees the stored
 * body as bytes.
 *
 * File: header (64 bytes) | id (ASCII, zero padded to 4) | meta (UTF-8 JSON, zero padded to 4)
 * | stored body. Body: records `u16 tag, u16 version, u32 byteLength`, payload, zero pad to 4.
 *
 * Decisions (ADR silent):
 * - Metadata is carried as raw UTF-8 bytes (`meta`); the caller owns JSON and UTF-8 conversion
 *   (`TextEncoder` is a host global the protocol lint forbids).
 * - Reserved header bits must be zero; flags other than bit0 and bit1 are `corrupt`. The u16 at byte
 *   62 is `worldFlags` since protocol 9 (ADR-015 section 6.4): bits other than `WorldFlag`s are
 *   `version`, and the value must equal the embedded log header's (`checkSaveWorldFlags`). Builds
 *   before protocol 9 refuse a non-zero value there as `corrupt`, so they never misread a
 *   predators save.
 * - Body records: state sections have tags 1..0x6F in strictly ascending order; PENDING (0x7E) is
 *   optional (absent means empty) and comes after the sections; LOG (0x7F) is required and last;
 *   pad bytes are zero. Anything else (tags 0 and 0x70..0x7D, wrong order, duplicates, bytes after
 *   LOG, a length running past the body) is `corrupt`. A build that knows its section list passes
 *   it as `sections` to also reject unknown and missing sections.
 * - PENDING and LOG payloads are the FLG1 record encoding (`input-log.ts`); their contents are
 *   read by the sim.
 */
import { SetupKind } from './input-log.ts';
import { isDifficulty, parseSetupId } from './setup.ts';
import { isKnownWorldFlags } from './predators.ts';
import {
  SAVE_FORMAT_VERSION,
  isCompatibleInputLog,
  isCompatibleProtocol,
  isCompatibleSnapshotLayout,
} from './versions.ts';

export const SAVE_MAGIC = 0x31565346; // "FSV1" little-endian
export const SAVE_HEADER_BYTES = 64;
export const SAVE_RECORD_HEADER_BYTES = 8;
export const SAVE_ID_MAX_BYTES = 255;

/** Limits that protect the loader (ADR-007 section 5.4). */
export const MAX_SAVE_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_SAVE_BODY_BYTES = 256 * 1024 * 1024;
export const MAX_EMBEDDED_LOG_BYTES = 4 * 1024 * 1024;
export const MAX_SAVE_META_BYTES = 2048;
/** Client entity capacity cap (ADR-004 addendum 2026-11-29). */
export const SAVE_MAX_CAPACITY = 65_536;

export const SaveFlag = { COMPRESSED: 1, LOG_REBASED: 2 } as const;

export const SaveHeaderOffset = {
  MAGIC: 0,
  FORMAT_VERSION: 4, // u16
  FLAGS: 6, // u16
  PROTOCOL_VERSION: 8, // u16
  ENTITY_LAYOUT_VERSION: 10, // u16
  INPUT_LOG_VERSION: 12, // u16
  SNAPSHOT_LAYOUT_VERSION: 14, // u16
  DATA_HASH: 16,
  SEED: 20,
  TICK: 24,
  CAPACITY: 28,
  ANT_COUNT: 32,
  HASH_A: 36,
  HASH_B: 40,
  BODY_BYTES: 44,
  STORED_BYTES: 48,
  BODY_CHECKSUM: 52,
  SETUP_KIND: 56, // u8
  DIFFICULTY: 57, // u8
  ID_LENGTH: 58, // u16
  META_BYTES: 60, // u16
  /** u16 `WorldFlag` bits (protocol 9; the reserved u16, always 0, before). */
  WORLD_FLAGS: 62,
} as const;

/** Body record tags (ADR-007 section 3.2). State sections are 1..0x6F. */
export const SaveTag = {
  HEADER: 1,
  ENTITIES: 2,
  WORLD: 3,
  FIELDS: 4,
  COLONY: 5,
  NESTS: 6,
  EVENTS: 7,
  DEATH: 9,
  ALLOC: 10,
  SOIL: 11,
  PENDING: 0x7e,
  LOG: 0x7f,
} as const;
export const SAVE_STATE_TAG_MAX = 0x6f;

/** Reason codes of a refused load (ADR-007 section 8.1). */
export const LOAD_REFUSALS = [
  'magic',
  'version',
  'data_hash',
  'checksum',
  'too_large',
  'corrupt',
  'hash_mismatch',
  'capacity',
] as const;
export type LoadRefusal = (typeof LOAD_REFUSALS)[number];
export type SaveErrorCode = 'save_failed' | 'load_refused';

export function isLoadRefusal(v: unknown): v is LoadRefusal {
  return typeof v === 'string' && (LOAD_REFUSALS as readonly string[]).includes(v);
}

export class SaveFormatError extends Error {
  readonly reason: LoadRefusal;
  constructor(reason: LoadRefusal, message: string) {
    super(message);
    this.name = 'SaveFormatError';
    this.reason = reason;
  }
}

export interface SaveHeader {
  saveFormatVersion: number;
  /** `SaveFlag` bits. */
  flags: number;
  protocolVersion: number;
  entityLayoutVersion: number;
  inputLogVersion: number;
  snapshotLayoutVersion: number;
  dataHash: number;
  seed: number;
  /** `sim.nextTick`: ticks executed. */
  tick: number;
  capacity: number;
  antCount: number;
  hashA: number;
  hashB: number;
  /** Uncompressed body size. */
  bodyBytes: number;
  /** Stored body size (equals `bodyBytes` when not compressed). */
  storedBytes: number;
  /** murmur3_32 (seed 0) of the uncompressed body. */
  bodyChecksum: number;
  /** `SetupKind`: 0 named scenario, 1 composed setup. */
  setupKind: number;
  difficulty: number;
  /** Scenario id, or `<biome>/<start>` for a composed setup (ASCII). */
  id: string;
  /** Display-only UTF-8 JSON, at most `MAX_SAVE_META_BYTES`, not hashed. */
  meta: Uint8Array;
  /**
   * Per-run `WorldFlag` bits (protocol 9). Decoded headers always have it; the encoder treats
   * absent as 0.
   */
  worldFlags?: number;
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

/** Bytes of the header with its id and meta (the stored body starts here). */
export function saveHeaderTotalBytes(idLength: number, metaBytes: number): number {
  return SAVE_HEADER_BYTES + align4(idLength) + align4(metaBytes);
}

export function encodeSaveHeader(h: Omit<SaveHeader, 'saveFormatVersion'>): Uint8Array {
  const n = h.id.length;
  if (n > SAVE_ID_MAX_BYTES) throw new Error('save id too long');
  if (h.meta.length > MAX_SAVE_META_BYTES) throw new Error('save meta too long');
  if (h.setupKind === SetupKind.SETUP) {
    const parts = parseSetupId(h.id);
    if (parts === null || !isDifficulty(h.difficulty)) throw new Error('bad setup id in save');
  } else if (h.setupKind !== SetupKind.SCENARIO || h.difficulty !== 0) {
    throw new Error('bad setup kind in save');
  }
  if ((h.flags & ~(SaveFlag.COMPRESSED | SaveFlag.LOG_REBASED)) !== 0)
    throw new Error('unknown save flags');
  const worldFlags = h.worldFlags ?? 0;
  if (!isKnownWorldFlags(worldFlags)) throw new Error('unknown world flags');
  const out = new Uint8Array(saveHeaderTotalBytes(n, h.meta.length));
  const v = new DataView(out.buffer);
  v.setUint32(SaveHeaderOffset.MAGIC, SAVE_MAGIC, true);
  v.setUint16(SaveHeaderOffset.FORMAT_VERSION, SAVE_FORMAT_VERSION, true);
  v.setUint16(SaveHeaderOffset.FLAGS, h.flags, true);
  v.setUint16(SaveHeaderOffset.PROTOCOL_VERSION, h.protocolVersion, true);
  v.setUint16(SaveHeaderOffset.ENTITY_LAYOUT_VERSION, h.entityLayoutVersion, true);
  v.setUint16(SaveHeaderOffset.INPUT_LOG_VERSION, h.inputLogVersion, true);
  v.setUint16(SaveHeaderOffset.SNAPSHOT_LAYOUT_VERSION, h.snapshotLayoutVersion, true);
  v.setUint32(SaveHeaderOffset.DATA_HASH, h.dataHash, true);
  v.setUint32(SaveHeaderOffset.SEED, h.seed, true);
  v.setUint32(SaveHeaderOffset.TICK, h.tick, true);
  v.setUint32(SaveHeaderOffset.CAPACITY, h.capacity, true);
  v.setUint32(SaveHeaderOffset.ANT_COUNT, h.antCount, true);
  v.setUint32(SaveHeaderOffset.HASH_A, h.hashA, true);
  v.setUint32(SaveHeaderOffset.HASH_B, h.hashB, true);
  v.setUint32(SaveHeaderOffset.BODY_BYTES, h.bodyBytes, true);
  v.setUint32(SaveHeaderOffset.STORED_BYTES, h.storedBytes, true);
  v.setUint32(SaveHeaderOffset.BODY_CHECKSUM, h.bodyChecksum, true);
  v.setUint8(SaveHeaderOffset.SETUP_KIND, h.setupKind);
  v.setUint8(SaveHeaderOffset.DIFFICULTY, h.difficulty);
  v.setUint16(SaveHeaderOffset.ID_LENGTH, n, true);
  v.setUint16(SaveHeaderOffset.META_BYTES, h.meta.length, true);
  v.setUint16(SaveHeaderOffset.WORLD_FLAGS, worldFlags, true);
  for (let i = 0; i < n; i++) {
    const c = h.id.charCodeAt(i);
    if (c > 127) throw new Error('save id must be ASCII');
    out[SAVE_HEADER_BYTES + i] = c;
  }
  out.set(h.meta, SAVE_HEADER_BYTES + align4(n));
  return out;
}

/**
 * Decode and structurally check a header. `bytes` is the start of the file (it may be the whole
 * file or just a prefix at least `saveHeaderTotalBytes` long). Returns the header and `length`,
 * the offset of the stored body. Throws `SaveFormatError` with `magic`, `version`, `too_large`
 * or `corrupt`. Build compatibility is `checkSaveHeader`.
 */
export function decodeSaveHeader(bytes: Uint8Array): { header: SaveHeader; length: number } {
  if (bytes.length < 4) throw new SaveFormatError('corrupt', 'save header too short');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(SaveHeaderOffset.MAGIC, true) !== SAVE_MAGIC)
    throw new SaveFormatError('magic', 'not a Formicarium save');
  if (bytes.length < SAVE_HEADER_BYTES)
    throw new SaveFormatError('corrupt', 'save header too short');
  const formatVersion = v.getUint16(SaveHeaderOffset.FORMAT_VERSION, true);
  if (formatVersion !== SAVE_FORMAT_VERSION)
    throw new SaveFormatError('version', `unsupported save format ${formatVersion}`);
  const flags = v.getUint16(SaveHeaderOffset.FLAGS, true);
  if ((flags & ~(SaveFlag.COMPRESSED | SaveFlag.LOG_REBASED)) !== 0)
    throw new SaveFormatError('corrupt', 'unknown save flags');
  const worldFlags = v.getUint16(SaveHeaderOffset.WORLD_FLAGS, true);
  if (!isKnownWorldFlags(worldFlags))
    throw new SaveFormatError('version', `unsupported world flags ${worldFlags}`);
  const idLength = v.getUint16(SaveHeaderOffset.ID_LENGTH, true);
  const metaBytes = v.getUint16(SaveHeaderOffset.META_BYTES, true);
  if (idLength > SAVE_ID_MAX_BYTES) throw new SaveFormatError('corrupt', 'save id too long');
  if (metaBytes > MAX_SAVE_META_BYTES)
    throw new SaveFormatError('too_large', 'save metadata too large');
  const length = saveHeaderTotalBytes(idLength, metaBytes);
  if (bytes.length < length) throw new SaveFormatError('corrupt', 'save header too short');
  let id = '';
  for (let i = 0; i < idLength; i++) {
    const c = bytes[SAVE_HEADER_BYTES + i] as number;
    if (c > 127) throw new SaveFormatError('corrupt', 'save id is not ASCII');
    id += String.fromCharCode(c);
  }
  const setupKind = v.getUint8(SaveHeaderOffset.SETUP_KIND);
  const difficulty = v.getUint8(SaveHeaderOffset.DIFFICULTY);
  if (setupKind === SetupKind.SETUP) {
    if (parseSetupId(id) === null || !isDifficulty(difficulty))
      throw new SaveFormatError('corrupt', 'bad setup id in save header');
  } else if (setupKind !== SetupKind.SCENARIO || difficulty !== 0) {
    throw new SaveFormatError('corrupt', 'bad setup kind in save header');
  }
  const metaAt = SAVE_HEADER_BYTES + align4(idLength);
  const header: SaveHeader = {
    saveFormatVersion: formatVersion,
    flags,
    protocolVersion: v.getUint16(SaveHeaderOffset.PROTOCOL_VERSION, true),
    entityLayoutVersion: v.getUint16(SaveHeaderOffset.ENTITY_LAYOUT_VERSION, true),
    inputLogVersion: v.getUint16(SaveHeaderOffset.INPUT_LOG_VERSION, true),
    snapshotLayoutVersion: v.getUint16(SaveHeaderOffset.SNAPSHOT_LAYOUT_VERSION, true),
    dataHash: v.getUint32(SaveHeaderOffset.DATA_HASH, true),
    seed: v.getUint32(SaveHeaderOffset.SEED, true),
    tick: v.getUint32(SaveHeaderOffset.TICK, true),
    capacity: v.getUint32(SaveHeaderOffset.CAPACITY, true),
    antCount: v.getUint32(SaveHeaderOffset.ANT_COUNT, true),
    hashA: v.getUint32(SaveHeaderOffset.HASH_A, true),
    hashB: v.getUint32(SaveHeaderOffset.HASH_B, true),
    bodyBytes: v.getUint32(SaveHeaderOffset.BODY_BYTES, true),
    storedBytes: v.getUint32(SaveHeaderOffset.STORED_BYTES, true),
    bodyChecksum: v.getUint32(SaveHeaderOffset.BODY_CHECKSUM, true),
    setupKind,
    difficulty,
    id,
    meta: bytes.slice(metaAt, metaAt + metaBytes),
    worldFlags,
  };
  return { header, length };
}

/** What this build expects of a save (ADR-007 section 4, load step 1; section 6 default). */
export interface SaveBuild {
  protocolVersion: number;
  entityLayoutVersion: number;
  inputLogVersion: number;
  snapshotLayoutVersion: number;
  /** Data hash of the run the loader built; omit before the sim exists (step 3 checks it). */
  dataHash?: number;
  /** Capacity the host passed with `init`; it must equal the file's. */
  capacity?: number;
}

/** A save's protocol is accepted when equal to the build's or both are in `COMPATIBLE_PROTOCOLS`. */
function protocolAccepted(saved: number, build: number): boolean {
  return saved === build || (isCompatibleProtocol(saved) && isCompatibleProtocol(build));
}

/** Input log versions: equal to the build's, or both in `COMPATIBLE_INPUT_LOGS` (ADR-015 section 6.5). */
function logAccepted(saved: number, build: number): boolean {
  return saved === build || (isCompatibleInputLog(saved) && isCompatibleInputLog(build));
}

/** Snapshot layouts a file may name: the build's, or both in `COMPATIBLE_SNAPSHOT_LAYOUTS`. */
function layoutAccepted(saved: number, build: number): boolean {
  return (
    saved === build || (isCompatibleSnapshotLayout(saved) && isCompatibleSnapshotLayout(build))
  );
}

/**
 * The save header's world flags must equal the embedded log header's (ADR-015 section 6.4): the
 * loader calls this after reading the LOG record. `corrupt` on a mismatch, else null.
 */
export function checkSaveWorldFlags(headerFlags: number, logFlags: number): LoadRefusal | null {
  return headerFlags === logFlags ? null : 'corrupt';
}

/**
 * Load step 1: the first failing reason, or null. Order: `version` (any of the build versions),
 * `capacity` (above the client cap, or different from `build.capacity`), `too_large` (declared
 * sizes above the limits), `corrupt` (stored size disagrees with `fileBytes`, or an uncompressed
 * body whose stored and body sizes differ), `data_hash` (only when `build.dataHash` is given).
 * `fileBytes` is the total file size.
 */
export function checkSaveHeader(
  h: SaveHeader,
  headerLength: number,
  fileBytes: number,
  build: SaveBuild,
): LoadRefusal | null {
  if (
    !protocolAccepted(h.protocolVersion, build.protocolVersion) ||
    h.entityLayoutVersion !== build.entityLayoutVersion ||
    !logAccepted(h.inputLogVersion, build.inputLogVersion) ||
    !layoutAccepted(h.snapshotLayoutVersion, build.snapshotLayoutVersion)
  )
    return 'version';
  if (h.capacity > SAVE_MAX_CAPACITY || h.capacity < 1) return 'capacity';
  if (build.capacity !== undefined && h.capacity !== build.capacity) return 'capacity';
  if (
    fileBytes > MAX_SAVE_FILE_BYTES ||
    h.storedBytes > MAX_SAVE_FILE_BYTES ||
    h.bodyBytes > MAX_SAVE_BODY_BYTES
  )
    return 'too_large';
  if (fileBytes - headerLength !== h.storedBytes) return 'corrupt';
  if ((h.flags & SaveFlag.COMPRESSED) === 0 && h.storedBytes !== h.bodyBytes) return 'corrupt';
  if (build.dataHash !== undefined && h.dataHash !== build.dataHash) return 'data_hash';
  return null;
}

/** murmur3_32 of `bytes` (little-endian words, 32-bit tail), the body checksum with seed 0. */
export function murmur3Bytes(bytes: Uint8Array, seed = 0): number {
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  let h = seed >>> 0;
  const n = bytes.length;
  const blocks = n - (n & 3);
  for (let i = 0; i < blocks; i += 4) {
    let k =
      (bytes[i] as number) |
      ((bytes[i + 1] as number) << 8) |
      ((bytes[i + 2] as number) << 16) |
      ((bytes[i + 3] as number) << 24);
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  const rest = n & 3;
  if (rest > 0) {
    let k = 0;
    if (rest === 3) k ^= (bytes[blocks + 2] as number) << 16;
    if (rest >= 2) k ^= (bytes[blocks + 1] as number) << 8;
    k ^= bytes[blocks] as number;
    k = Math.imul(k, c1);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, c2);
    h ^= k;
  }
  h ^= n;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Load step 2 (after inflating): body size and checksum against the header. */
export function checkSaveBody(h: SaveHeader, body: Uint8Array): LoadRefusal | null {
  if (body.length !== h.bodyBytes) return 'corrupt';
  if (murmur3Bytes(body, 0) !== h.bodyChecksum) return 'checksum';
  return null;
}

export interface SaveRecordInput {
  tag: number;
  version: number;
  payload: Uint8Array;
}
export interface SaveRecord extends SaveRecordInput {
  /** Offset of the record header in the body. */
  offset: number;
}

function checkTagOrder(tags: readonly number[]): void {
  let last = 0;
  let sawPending = false;
  let sawLog = false;
  for (const t of tags) {
    if (sawLog) throw new SaveFormatError('corrupt', 'bytes after the LOG record');
    if (t >= 1 && t <= SAVE_STATE_TAG_MAX) {
      if (sawPending || t <= last)
        throw new SaveFormatError('corrupt', `section ${t} out of order`);
      last = t;
    } else if (t === SaveTag.PENDING) {
      if (sawPending) throw new SaveFormatError('corrupt', 'duplicate PENDING record');
      sawPending = true;
    } else if (t === SaveTag.LOG) {
      sawLog = true;
    } else {
      throw new SaveFormatError('corrupt', `unknown record tag ${t}`);
    }
  }
  if (!sawLog) throw new SaveFormatError('corrupt', 'missing LOG record');
}

/** Frame records into a body. Throws a `SaveFormatError` if the tag order or LOG rule breaks. */
export function encodeSaveBody(records: readonly SaveRecordInput[]): Uint8Array {
  checkTagOrder(records.map((r) => r.tag));
  let total = 0;
  for (const r of records) total += SAVE_RECORD_HEADER_BYTES + align4(r.payload.length);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  let at = 0;
  for (const r of records) {
    if (r.version < 0 || r.version > 0xffff) throw new Error('section version out of range');
    v.setUint16(at, r.tag, true);
    v.setUint16(at + 2, r.version, true);
    v.setUint32(at + 4, r.payload.length, true);
    out.set(r.payload, at + SAVE_RECORD_HEADER_BYTES);
    at += SAVE_RECORD_HEADER_BYTES + align4(r.payload.length);
  }
  return out;
}

/**
 * Parse and check the framing of an uncompressed body. Payloads are views into `body`. `sections`
 * (optional) is the build's exact list of state tags, ascending: unknown and missing sections are `corrupt`.
 */
export function parseSaveBody(
  body: Uint8Array,
  opts: { sections?: readonly number[] } = {},
): SaveRecord[] {
  const v = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const out: SaveRecord[] = [];
  let at = 0;
  while (at < body.length) {
    if (body.length - at < SAVE_RECORD_HEADER_BYTES)
      throw new SaveFormatError('corrupt', 'truncated record header');
    const tag = v.getUint16(at, true);
    const version = v.getUint16(at + 2, true);
    const len = v.getUint32(at + 4, true);
    const padded = align4(len);
    if (padded > body.length - at - SAVE_RECORD_HEADER_BYTES)
      throw new SaveFormatError('corrupt', 'record runs past the body');
    const start = at + SAVE_RECORD_HEADER_BYTES;
    for (let i = start + len; i < start + padded; i++)
      if (body[i] !== 0) throw new SaveFormatError('corrupt', 'record pad bytes are not zero');
    out.push({ tag, version, payload: body.subarray(start, start + len), offset: at });
    at = start + padded;
  }
  checkTagOrder(out.map((r) => r.tag));
  if (opts.sections !== undefined) {
    const have = out.filter((r) => r.tag <= SAVE_STATE_TAG_MAX).map((r) => r.tag);
    if (have.length !== opts.sections.length || have.some((t, i) => t !== opts.sections?.[i]))
      throw new SaveFormatError('corrupt', 'section list differs from the build');
  }
  return out;
}
