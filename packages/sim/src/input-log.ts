/**
 * FLG1 input log writer and reader (ADR-004 section 8). Constants and record types live in
 * `@formicarium/protocol`. Binary, little-endian, append-only, records 4-byte aligned.
 */
import {
  ENTITY_LAYOUT_VERSION,
  INPUT_LOG_VERSION,
  LOG_HEADER_BYTES,
  LOG_MAGIC,
  LogKind,
  LogPayloadBytes,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  alignRecord,
  brushPayloadBytes,
  isSpeedLevel,
} from '@formicarium/protocol';
import type {
  CheckpointRecord,
  EndRecord,
  InputLogHeader,
  Intent,
  PheromoneType,
} from '@formicarium/protocol';

/**
 * Record header: u32 tick, u32 seq, u8 kind, u8 0, u16 payloadBytes = 12 bytes (ADR-004 section 8).
 * The protocol constant `LOG_RECORD_HEADER_BYTES` (8) omits the kind and length fields, so it is
 * not used here.
 */
const RECORD_HEADER_BYTES = 12;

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
  startTick?: number;
  startHashA?: number;
  startHashB?: number;
}

export class InputLogWriter {
  #bytes = new Uint8Array(4096);
  #view = new DataView(this.#bytes.buffer);
  #len = 0;

  constructor(init: InputLogInit) {
    this.#reserve(LOG_HEADER_BYTES);
    const v = this.#view;
    v.setUint32(0, LOG_MAGIC, true);
    v.setUint16(4, INPUT_LOG_VERSION, true);
    v.setUint16(6, PROTOCOL_VERSION, true);
    v.setUint32(8, init.seed, true);
    v.setUint32(12, init.dataHash, true);
    v.setUint32(16, init.startTick ?? 0, true);
    v.setUint32(20, init.startHashA ?? 0, true);
    v.setUint32(24, init.startHashB ?? 0, true);
    v.setUint16(28, ENTITY_LAYOUT_VERSION, true);
    v.setUint16(30, SNAPSHOT_LAYOUT_VERSION, true);
    this.#len = LOG_HEADER_BYTES;
  }

  get byteLength(): number {
    return this.#len;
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
    const total = RECORD_HEADER_BYTES + alignRecord(payloadBytes);
    this.#reserve(total);
    const at = this.#len;
    this.#bytes.fill(0, at, at + total);
    this.#view.setUint32(at, tick, true);
    this.#view.setUint32(at + 4, seq, true);
    this.#bytes[at + 8] = kind;
    this.#view.setUint16(at + 10, payloadBytes, true);
    this.#len += total;
    return at + RECORD_HEADER_BYTES;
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
}

export interface InputLog {
  header: InputLogHeader;
  records: LogRecord[];
}

export function readInputLog(bytes: Uint8Array): InputLog {
  if (bytes.length < LOG_HEADER_BYTES) throw new InputLogError('truncated header');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== LOG_MAGIC) throw new InputLogError('bad magic (not an FLG1 log)');
  const header: InputLogHeader = {
    logVersion: v.getUint16(4, true),
    protocolVersion: v.getUint16(6, true),
    seed: v.getUint32(8, true),
    dataHash: v.getUint32(12, true),
    startTick: v.getUint32(16, true),
    startHashA: v.getUint32(20, true),
    startHashB: v.getUint32(24, true),
    entityLayoutVersion: v.getUint16(28, true),
    snapshotLayoutVersion: v.getUint16(30, true),
  };
  if (header.logVersion !== INPUT_LOG_VERSION) {
    throw new InputLogError(`unsupported log version ${header.logVersion}`);
  }
  if (header.protocolVersion !== PROTOCOL_VERSION) {
    throw new InputLogError(`unsupported protocol version ${header.protocolVersion}`);
  }
  if (header.entityLayoutVersion !== ENTITY_LAYOUT_VERSION) {
    throw new InputLogError(`entity layout version ${header.entityLayoutVersion} is not supported`);
  }
  const records: LogRecord[] = [];
  let at = LOG_HEADER_BYTES;
  while (at < bytes.length) {
    if (at + RECORD_HEADER_BYTES > bytes.length) throw new InputLogError('truncated record header');
    const tick = v.getUint32(at, true);
    const seq = v.getUint32(at + 4, true);
    const kind = bytes[at + 8] as number;
    const payloadBytes = v.getUint16(at + 10, true);
    const p = at + RECORD_HEADER_BYTES;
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
        records.push({
          kind: LogKind.End,
          tick,
          seq: 0,
          hashA: v.getUint32(p, true),
          hashB: v.getUint32(p + 4, true),
        });
        break;
      default:
        throw new InputLogError(`unknown record kind 0x${kind.toString(16)} at byte ${at}`);
    }
    at = next;
  }
  return { header, records };
}
