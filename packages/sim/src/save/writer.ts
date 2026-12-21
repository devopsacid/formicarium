/**
 * Capture a save (ADR-007 sections 2 and 3.2): every state section as its words, the intents
 * still waiting in the queue (PENDING), and the input log up to the save tick (LOG). The result is
 * the uncompressed body plus what the file header needs; compression, the checksum and the
 * 64-byte header are added by the host (`worker/save-host.ts`, `fm save`). Nothing here changes
 * the sim, so saving never disturbs the run.
 */
import {
  LOG_RECORD_HEADER_BYTES,
  LogKind,
  LogPayloadBytes,
  MAX_EMBEDDED_LOG_BYTES,
  SaveTag,
  SetupKind,
  alignRecord,
  decodeLogHeader,
  encodeSaveBody,
  type SaveRecordInput,
} from '@formicarium/protocol';
import { InputLogWriter, encodeIntentRecords } from '../input-log.ts';
import type { Colony } from '../scenario.ts';
import { Flag, Kind } from '../store.ts';
import { SaveWriter } from './words.ts';

/** Display-only facts for the file header metadata (not hashed, never read by the sim). */
export interface SaveDisplayMeta {
  /** 1-based game day at the save tick. */
  gameDay: number;
  workers: number;
  queenAlive: boolean;
  nests: number;
}

/** What `captureSave` returns: the same shape as the worker's `SaveSnapshot`. */
export interface SaveCapture {
  /** Scenario id, or `<biome>/<start>` for a composed setup. */
  id: string;
  setupKind: number;
  difficulty: number;
  seed: number;
  /** `nextTick`: ticks executed. */
  tick: number;
  capacity: number;
  antCount: number;
  dataHash: number;
  hashA: number;
  hashB: number;
  /** The embedded log restarts at `tick`. */
  rebased: boolean;
  /** `WorldFlag` bits of the run (the save header word at byte 62, ADR-015 section 6.4). */
  worldFlags: number;
  /** Sections ascending, optional PENDING, LOG (`encodeSaveBody`). A copy the caller owns. */
  body: Uint8Array;
  meta: SaveDisplayMeta;
}

export interface CaptureOptions {
  /** The run's initial ant count (as in the log header). */
  antCount: number;
  /** The run's input log so far; null when nothing recorded (the embedded log is then rebased). */
  log: InputLogWriter | null;
  /** Rebase the embedded log above this size (default `MAX_EMBEDDED_LOG_BYTES`). */
  maxEmbeddedLogBytes?: number;
}

const TICKS_PER_DAY = 7200;

/**
 * The log of a run up to `tick`: header, the checkpoints and the intents stamped before `tick`
 * (those from `tick` on are PENDING), and an End record with the state hash. Records keep their
 * order.
 */
function logPrefix(log: Uint8Array, tick: number, hashA: number, hashB: number): Uint8Array {
  const { length } = decodeLogHeader(log);
  const view = new DataView(log.buffer, log.byteOffset, log.byteLength);
  const kept: Uint8Array[] = [log.subarray(0, length)];
  let at = length;
  while (at < log.length) {
    const recTick = view.getUint32(at, true);
    const kind = log[at + 8] as number;
    const next = at + LOG_RECORD_HEADER_BYTES + alignRecord(view.getUint16(at + 10, true));
    if (kind === LogKind.Checkpoint || (kind !== LogKind.End && recTick < tick))
      kept.push(log.subarray(at, next));
    at = next;
  }
  const end = new Uint8Array(LOG_RECORD_HEADER_BYTES + alignRecord(LogPayloadBytes.Hash));
  const ev = new DataView(end.buffer);
  ev.setUint32(0, tick, true);
  end[8] = LogKind.End;
  ev.setUint16(10, LogPayloadBytes.Hash, true);
  ev.setUint32(LOG_RECORD_HEADER_BYTES, hashA, true);
  ev.setUint32(LOG_RECORD_HEADER_BYTES + 4, hashB, true);
  kept.push(end);
  let total = 0;
  for (const k of kept) total += k.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const k of kept) {
    out.set(k, o);
    o += k.length;
  }
  return out;
}

function displayMeta(colony: Colony, tick: number): SaveDisplayMeta {
  const ants = colony.sim.world.ants;
  const { flags, kind } = ants.cols;
  let workers = 0;
  let queen = false;
  for (let i = 0; i < ants.hwm; i++) {
    if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
    if (kind[i] === Kind.WORKER) workers++;
    else if (kind[i] === Kind.QUEEN) queen = true;
  }
  let nests = 0;
  for (let n = 0; n < colony.nests.count; n++) if (colony.nests.active[n] === 1) nests++;
  return { gameDay: Math.floor(tick / TICKS_PER_DAY) + 1, workers, queenAlive: queen, nests };
}

export function captureSave(colony: Colony, options: CaptureOptions): SaveCapture {
  const { sim } = colony;
  const world = sim.world;
  if (!world.ants.quiescent)
    throw new Error('a save is taken at a tick boundary: the spawn queue is not empty');
  const tick = sim.nextTick;
  if (tick === 0) throw new Error('a save needs at least one tick: the founders are not committed');
  const lanes = sim.hash();
  const hashA = lanes[0] as number;
  const hashB = lanes[1] as number;

  const records: SaveRecordInput[] = [];
  const writer = new SaveWriter();
  for (const s of sim.stateSections()) {
    writer.reset();
    s.write(writer, world);
    if (writer.length !== s.wordCount(world))
      throw new Error(
        `section ${s.tag} wrote ${writer.length} words, declared ${s.wordCount(world)}`,
      );
    records.push({ tag: s.tag, version: s.version, payload: writer.payload() });
  }
  const pending = sim.pendingIntents();
  if (pending.length > 0)
    records.push({ tag: SaveTag.PENDING, version: 1, payload: encodeIntentRecords(pending) });

  const max = options.maxEmbeddedLogBytes ?? MAX_EMBEDDED_LOG_BYTES;
  let logBytes: Uint8Array | null = null;
  let rebased = true;
  if (options.log !== null) {
    const prefix = logPrefix(options.log.finish(), tick, hashA, hashB);
    if (prefix.length <= max) {
      logBytes = prefix;
      rebased = decodeLogHeader(prefix).header.startTick !== 0;
    }
  }
  if (logBytes === null) {
    // the log restarts here: header startTick = T and the state hash at T, then the End record
    const w = new InputLogWriter({
      seed: world.seed,
      dataHash: world.dataHash,
      capacity: world.ants.capacity,
      antCount: options.antCount,
      scenario: colony.scenario.id,
      startTick: tick,
      startHashA: hashA,
      startHashB: hashB,
      worldFlags: colony.worldFlags,
    });
    logBytes = w.finishWithEnd(tick, hashA, hashB);
  }
  records.push({ tag: SaveTag.LOG, version: 1, payload: logBytes });

  return {
    id: colony.scenario.id,
    setupKind: SetupKind.SCENARIO,
    difficulty: 0,
    seed: world.seed,
    tick,
    capacity: world.ants.capacity,
    antCount: options.antCount,
    dataHash: world.dataHash,
    hashA,
    hashB,
    rebased,
    worldFlags: colony.worldFlags,
    body: encodeSaveBody(records),
    meta: displayMeta(colony, tick),
  };
}
