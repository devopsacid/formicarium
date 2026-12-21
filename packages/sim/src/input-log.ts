/**
 * FLG1 input log writer and reader (ADR-004 section 8). Constants and record types live in
 * `@formicarium/protocol`. Binary, little-endian, append-only, records 4-byte aligned.
 */
import {
  INPUT_LOG_VERSION,
  LOG_CHECKPOINT_INTERVAL_TICKS,
  LOG_RECORD_HEADER_BYTES,
  LogKind,
  LogHeaderOffset,
  LogPayloadBytes,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  alignRecord,
  brushPayloadBytes,
  decodeLogHeader,
  encodeLogHeader,
  isCompatibleProtocol,
  isCompatibleSnapshotLayout,
  isSpeedLevel,
  readBlueprintPayload,
  PLACE_PREDATOR_PAYLOAD_BYTES,
  readNestSitePayload,
  readPlacePredatorPayload,
  writePlacePredatorPayload,
  readPolicyPayload,
  writeBlueprintPayload,
  writeNestSitePayload,
  writePolicyPayload,
} from '@formicarium/protocol';
import { SIM_ENTITY_LAYOUT_VERSION } from './layout-version.ts';
import { MAX_CAPACITY } from './store.ts';
import { GENERIC_BOUNDS, MAX_END_TICK, validateIntent } from './validate-intent.ts';
import type {
  CheckpointRecord,
  EndRecord,
  GameSetup,
  InputLogHeader,
  Intent,
  PheromoneType,
} from '@formicarium/protocol';

export class InputLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputLogError';
  }
}

export type LogRecord = Intent | CheckpointRecord | EndRecord;

export interface InputLogInit {
  seed: number;
  dataHash: number;
  /** Entity capacity of the run. */
  capacity: number;
  /** Initial ant count of the scenario (0 without a scenario). */
  antCount: number;
  /** Scenario id, "" without a scenario (or with a composed `setup`). */
  scenario: string;
  /** Composed setup (log version 4); then `scenario` is ignored. */
  setup?: GameSetup | null;
  startTick?: number;
  startHashA?: number;
  startHashB?: number;
  /** Per-run world flags (`WorldFlag`, log version 6; ADR-015 section 6.4). Default 0. */
  worldFlags?: number;
}

export class InputLogWriter {
  #bytes = new Uint8Array(4096);
  #view = new DataView(this.#bytes.buffer);
  #len = 0;

  constructor(init: InputLogInit) {
    const head = encodeLogHeader({
      protocolVersion: PROTOCOL_VERSION,
      seed: init.seed,
      dataHash: init.dataHash,
      startTick: init.startTick ?? 0,
      startHashA: init.startHashA ?? 0,
      startHashB: init.startHashB ?? 0,
      entityLayoutVersion: SIM_ENTITY_LAYOUT_VERSION,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
      capacity: init.capacity,
      antCount: init.antCount,
      scenario: init.scenario,
      setup: init.setup ?? null,
      worldFlags: init.worldFlags ?? 0,
    });
    this.#reserve(head.length);
    this.#bytes.set(head);
    this.#len = head.length;
  }

  get byteLength(): number {
    return this.#len;
  }

  /**
   * A writer that continues a saved log (ADR-007 section 2.4): `bytes` is a whole FLG1 log closed
   * by its End record; the End record is dropped and the next record follows the last one.
   * Throws `InputLogError` when the log is not valid.
   */
  static resume(bytes: Uint8Array): InputLogWriter {
    const { header } = readInputLog(bytes);
    const w = new InputLogWriter({
      seed: header.seed,
      dataHash: header.dataHash,
      capacity: header.capacity,
      antCount: header.antCount,
      scenario: header.scenario,
      setup: header.setup ?? null,
      startTick: header.startTick,
      startHashA: header.startHashA,
      startHashB: header.startHashB,
      worldFlags: header.worldFlags ?? 0,
    });
    const endBytes = LOG_RECORD_HEADER_BYTES + alignRecord(LogPayloadBytes.Hash);
    const keep = bytes.length - endBytes;
    w.#reserve(keep);
    w.#bytes.set(bytes.subarray(0, keep));
    w.#len = keep;
    // the resumed log is written by this build: stamp its versions (ADR-007 addendum 2026-12-13;
    // a log 5 becomes a log 6 with world flags 0, ADR-015 section 6.5). The header is otherwise
    // byte-identical, and the records are copied unchanged.
    w.#view.setUint16(LogHeaderOffset.LOG_VERSION, INPUT_LOG_VERSION, true);
    w.#view.setUint16(LogHeaderOffset.PROTOCOL_VERSION, PROTOCOL_VERSION, true);
    w.#view.setUint16(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION, SNAPSHOT_LAYOUT_VERSION, true);
    return w;
  }

  #reserve(extra: number): void {
    const need = this.#len + extra;
    if (need <= this.#bytes.length) return;
    let size = this.#bytes.length;
    while (size < need) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.#bytes.subarray(0, this.#len));
    this.#bytes = next;
    this.#view = new DataView(next.buffer);
  }

  /** Start a record; returns its byte offset. Padding bytes are already zero. */
  #begin(tick: number, seq: number, kind: number, payloadBytes: number): number {
    const total = LOG_RECORD_HEADER_BYTES + alignRecord(payloadBytes);
    this.#reserve(total);
    const at = this.#len;
    this.#bytes.fill(0, at, at + total);
    this.#view.setUint32(at, tick, true);
    this.#view.setUint32(at + 4, seq, true);
    this.#bytes[at + 8] = kind;
    this.#view.setUint16(at + 10, payloadBytes, true);
    this.#len += total;
    return at + LOG_RECORD_HEADER_BYTES;
  }

  appendIntent(intent: Intent): void {
    const v = (): DataView => this.#view;
    switch (intent.kind) {
      case 'brush': {
        const pts = intent.points;
        if (pts.length % 2 !== 0 || pts.length < 2 || pts.length > 512) {
          throw new InputLogError('brush needs 1..256 points (x, y pairs)');
        }
        const n = pts.length / 2;
        const p = this.#begin(intent.tick, intent.seq, LogKind.Brush, brushPayloadBytes(n));
        const b = this.#bytes;
        b[p] = intent.pheromone;
        b[p + 1] = intent.colony;
        b[p + 2] = intent.layer;
        b[p + 3] = intent.strength;
        b[p + 4] = intent.radiusCells;
        v().setUint16(p + 6, n, true);
        for (let i = 0; i < pts.length; i++) v().setInt32(p + 8 + 4 * i, pts[i] as number, true);
        break;
      }
      case 'speed': {
        const p = this.#begin(intent.tick, intent.seq, LogKind.Speed, LogPayloadBytes.Speed);
        this.#bytes[p] = intent.level;
        break;
      }
      case 'pause': {
        const p = this.#begin(intent.tick, intent.seq, LogKind.Pause, LogPayloadBytes.Pause);
        this.#bytes[p] = intent.paused ? 1 : 0;
        break;
      }
      case 'policy': {
        const p = this.#begin(intent.tick, intent.seq, LogKind.Policy, LogPayloadBytes.Policy);
        writePolicyPayload(v(), p, intent);
        break;
      }
      case 'blueprint': {
        const p = this.#begin(
          intent.tick,
          intent.seq,
          LogKind.Blueprint,
          LogPayloadBytes.Blueprint,
        );
        writeBlueprintPayload(v(), p, intent);
        break;
      }
      case 'nestSite': {
        const p = this.#begin(intent.tick, intent.seq, LogKind.NestSite, LogPayloadBytes.NestSite);
        writeNestSitePayload(v(), p, intent);
        break;
      }
      case 'placePredator': {
        const p = this.#begin(
          intent.tick,
          intent.seq,
          LogKind.PlacePredator,
          PLACE_PREDATOR_PAYLOAD_BYTES,
        );
        writePlacePredatorPayload(v(), p, intent);
        break;
      }
      case 'focus': {
        const p = this.#begin(intent.tick, intent.seq, LogKind.Focus, LogPayloadBytes.Focus);
        this.#bytes[p] = intent.layer;
        v().setInt16(p + 4, intent.cx0, true);
        v().setInt16(p + 6, intent.cy0, true);
        v().setInt16(p + 8, intent.cx1, true);
        v().setInt16(p + 10, intent.cy1, true);
        break;
      }
    }
  }

  /** State hash after executing tick `tick`; written every 100 ticks. */
  appendCheckpoint(tick: number, hashA: number, hashB: number): void {
    this.#hashRecord(tick, LogKind.Checkpoint, hashA, hashB);
  }

  /** Hash of the final state; `tick` is the number of ticks executed (the next tick to run). */
  appendEnd(tick: number, hashA: number, hashB: number): void {
    this.#hashRecord(tick, LogKind.End, hashA, hashB);
  }

  #hashRecord(tick: number, kind: number, a: number, b: number): void {
    const p = this.#begin(tick, 0, kind, LogPayloadBytes.Hash);
    this.#view.setUint32(p, a, true);
    this.#view.setUint32(p + 4, b, true);
  }

  /** A copy of the log so far. */
  finish(): Uint8Array {
    return this.#bytes.slice(0, this.#len);
  }

  /**
   * A copy of the log so far closed by an end record (`tick` ticks executed, final hash); the
   * writer itself stays open, so a live run can export its log and keep recording.
   */
  finishWithEnd(tick: number, hashA: number, hashB: number): Uint8Array {
    const len = this.#len;
    this.appendEnd(tick, hashA, hashB);
    const out = this.finish();
    this.#len = len; // the next record overwrites the end record (#begin zero-fills first)
    return out;
  }
}

export interface InputLog {
  header: InputLogHeader;
  records: LogRecord[];
}

/** Parse the records from byte `start` to the end of `bytes`; `end` is the End record, if any. */
function readRecords(
  bytes: Uint8Array,
  start: number,
): { records: LogRecord[]; end: EndRecord | null } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records: LogRecord[] = [];
  let at = start;
  let end: EndRecord | null = null;
  while (at < bytes.length) {
    if (end !== null) throw new InputLogError(`data after the end record at byte ${at}`);
    if (at + LOG_RECORD_HEADER_BYTES > bytes.length)
      throw new InputLogError('truncated record header');
    const tick = v.getUint32(at, true);
    const seq = v.getUint32(at + 4, true);
    const kind = bytes[at + 8] as number;
    const payloadBytes = v.getUint16(at + 10, true);
    const p = at + LOG_RECORD_HEADER_BYTES;
    const next = p + alignRecord(payloadBytes);
    if (next > bytes.length) throw new InputLogError(`truncated record at byte ${at}`);
    const expectSize = (n: number): void => {
      if (payloadBytes !== n)
        throw new InputLogError(`bad payload size ${payloadBytes} for kind ${kind} at byte ${at}`);
    };
    switch (kind) {
      case LogKind.Brush: {
        if (payloadBytes < LogPayloadBytes.BrushFixed)
          throw new InputLogError(`bad brush size at byte ${at}`);
        const n = v.getUint16(p + 6, true);
        expectSize(brushPayloadBytes(n));
        const points = new Int32Array(2 * n);
        for (let i = 0; i < points.length; i++) points[i] = v.getInt32(p + 8 + 4 * i, true);
        records.push({
          kind: 'brush',
          pheromone: bytes[p] as PheromoneType,
          colony: bytes[p + 1] as number,
          layer: bytes[p + 2] as number,
          strength: bytes[p + 3] as number,
          radiusCells: bytes[p + 4] as number,
          points,
          tick,
          seq,
        });
        break;
      }
      case LogKind.Speed: {
        expectSize(LogPayloadBytes.Speed);
        const level = bytes[p];
        if (!isSpeedLevel(level)) throw new InputLogError(`bad speed level ${String(level)}`);
        records.push({ kind: 'speed', level, tick, seq });
        break;
      }
      case LogKind.Pause:
        expectSize(LogPayloadBytes.Pause);
        records.push({ kind: 'pause', paused: bytes[p] !== 0, tick, seq });
        break;
      case LogKind.Focus:
        expectSize(LogPayloadBytes.Focus);
        records.push({
          kind: 'focus',
          layer: bytes[p] as number,
          cx0: v.getInt16(p + 4, true),
          cy0: v.getInt16(p + 6, true),
          cx1: v.getInt16(p + 8, true),
          cy1: v.getInt16(p + 10, true),
          tick,
          seq,
        });
        break;
      case LogKind.Policy:
        expectSize(LogPayloadBytes.Policy);
        try {
          records.push({ kind: 'policy', ...readPolicyPayload(v, p), tick, seq });
        } catch (error) {
          throw new InputLogError(
            `${error instanceof Error ? error.message : String(error)} at byte ${at}`,
          );
        }
        break;
      case LogKind.Blueprint:
        expectSize(LogPayloadBytes.Blueprint);
        try {
          records.push({ kind: 'blueprint', ...readBlueprintPayload(v, p), tick, seq });
        } catch (error) {
          throw new InputLogError(
            `${error instanceof Error ? error.message : String(error)} at byte ${at}`,
          );
        }
        break;
      case LogKind.NestSite:
        expectSize(LogPayloadBytes.NestSite);
        try {
          records.push({ kind: 'nestSite', ...readNestSitePayload(v, p), tick, seq });
        } catch (error) {
          throw new InputLogError(
            `${error instanceof Error ? error.message : String(error)} at byte ${at}`,
          );
        }
        break;
      case LogKind.PlacePredator:
        expectSize(PLACE_PREDATOR_PAYLOAD_BYTES);
        try {
          records.push({ kind: 'placePredator', ...readPlacePredatorPayload(v, p), tick, seq });
        } catch (error) {
          throw new InputLogError(
            `${error instanceof Error ? error.message : String(error)} at byte ${at}`,
          );
        }
        break;
      case LogKind.Checkpoint:
        expectSize(LogPayloadBytes.Hash);
        records.push({
          kind: LogKind.Checkpoint,
          tick,
          seq: 0,
          hashA: v.getUint32(p, true),
          hashB: v.getUint32(p + 4, true),
        });
        break;
      case LogKind.End:
        expectSize(LogPayloadBytes.Hash);
        if (tick > MAX_END_TICK)
          throw new InputLogError(`end tick ${tick} is over the limit ${MAX_END_TICK}`);
        records.push({
          kind: LogKind.End,
          tick,
          seq: 0,
          hashA: v.getUint32(p, true),
          hashB: v.getUint32(p + 4, true),
        });
        break;
      default:
        throw new InputLogError(`unknown record kind 0x${(kind >>> 0).toString(16)} at byte ${at}`);
    }
    const last = records[records.length - 1] as LogRecord;
    if (last.kind === LogKind.End) end = last;
    else if (last.kind !== LogKind.Checkpoint) {
      const why = validateIntent(last, GENERIC_BOUNDS);
      if (why !== null) throw new InputLogError(`${why} at byte ${at}`);
    }
    at = next;
  }
  return { records, end };
}

export function readInputLog(bytes: Uint8Array): InputLog {
  let header: InputLogHeader;
  let headerBytes: number;
  try {
    ({ header, length: headerBytes } = decodeLogHeader(bytes));
  } catch (error) {
    throw new InputLogError(error instanceof Error ? error.message : String(error));
  }
  if (!isCompatibleProtocol(header.protocolVersion)) {
    throw new InputLogError(`unsupported protocol version ${header.protocolVersion}`);
  }
  if (!isCompatibleSnapshotLayout(header.snapshotLayoutVersion)) {
    throw new InputLogError(
      `snapshot layout version ${header.snapshotLayoutVersion} is not supported`,
    );
  }
  if (header.entityLayoutVersion !== SIM_ENTITY_LAYOUT_VERSION) {
    throw new InputLogError(`entity layout version ${header.entityLayoutVersion} is not supported`);
  }
  if (!Number.isInteger(header.capacity) || header.capacity < 1 || header.capacity > MAX_CAPACITY)
    throw new InputLogError(`capacity ${header.capacity} is outside 1..${MAX_CAPACITY}`);
  if (header.antCount > header.capacity)
    throw new InputLogError(`ant count ${header.antCount} exceeds capacity ${header.capacity}`);
  const { records, end } = readRecords(bytes, headerBytes);
  if (end === null) throw new InputLogError('the log has no end record (truncated?)');
  checkEnd(header, records, end);
  return { header, records };
}

/** Encode intents as bare FLG1 records (no header): the PENDING payload of a save (ADR-007). */
export function encodeIntentRecords(intents: readonly Intent[]): Uint8Array {
  const w = new InputLogWriter({ seed: 0, dataHash: 0, capacity: 1, antCount: 0, scenario: '' });
  const head = w.byteLength;
  for (const i of intents) w.appendIntent(i);
  return w.finish().slice(head);
}

/** Decode bare FLG1 records that are all intents (`encodeIntentRecords`). */
export function decodeIntentRecords(bytes: Uint8Array): Intent[] {
  const { records, end } = readRecords(bytes, 0);
  if (end !== null || records.some((r) => r.kind === LogKind.Checkpoint))
    throw new InputLogError('pending records must be intents only');
  return records as Intent[];
}

/** Checkpoints must be exactly the multiples of 100 ticks the run passed, in order. */
function checkEnd(header: InputLogHeader, records: LogRecord[], end: EndRecord): void {
  const first = Math.floor(header.startTick / LOG_CHECKPOINT_INTERVAL_TICKS);
  const expected = Math.floor(end.tick / LOG_CHECKPOINT_INTERVAL_TICKS) - first;
  if (end.tick < header.startTick) throw new InputLogError('end tick is before the start tick');
  let k = 0;
  for (const r of records) {
    if (r.kind === LogKind.Checkpoint) {
      const want = (first + k + 1) * LOG_CHECKPOINT_INTERVAL_TICKS - 1;
      if (r.tick !== want || k >= expected)
        throw new InputLogError(
          `checkpoint at tick ${r.tick} is not expected (end tick ${end.tick}, next ${want})`,
        );
      k++;
    } else if (r.kind !== LogKind.End && r.tick > end.tick) {
      // An intent stamped AT the end tick was queued for the next, never-run tick (export while paused).
      throw new InputLogError(`intent stamped ${r.tick} is after the end tick ${end.tick}`);
    }
  }
  if (k !== expected)
    throw new InputLogError(`${k} checkpoints but the end tick ${end.tick} needs ${expected}`);
}
