/**
 * `.fmsave` files for the `fm` tools (ADR-007 section 3): header, id, metadata and the body
 * compressed with Node's `zlib` (deflate-raw). The worker does the same with `CompressionStream`
 * (`app/src/worker/save-host.ts`); compressed bytes are never hashed, only the body checksum and
 * the state hash count, so the two implementations are interchangeable.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import {
  ENTITY_LAYOUT_VERSION,
  INPUT_LOG_VERSION,
  MAX_SAVE_BODY_BYTES,
  MAX_SAVE_FILE_BYTES,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SaveFlag,
  SaveFormatError,
  checkSaveBody,
  checkSaveHeader,
  decodeSaveHeader,
  encodeSaveHeader,
  murmur3Bytes,
  type SaveHeader,
} from '@formicarium/protocol';
import {
  InputLogWriter,
  applyAndLogIntent,
  captureSave,
  type Colony,
  type SaveCapture,
} from '@formicarium/sim';
import type { Intent } from '@formicarium/protocol';
import { loadSaveFile } from './load.ts';
import { buildColony, type ScenarioOptions } from './run.ts';

/** Bytes of a `.fmsave` file from a capture. */
export function packSave(capture: SaveCapture, options: { compress?: boolean } = {}): Uint8Array {
  const compress = options.compress ?? true;
  const stored = compress ? new Uint8Array(deflateRawSync(capture.body)) : capture.body;
  const meta = new TextEncoder().encode(JSON.stringify(capture.meta));
  const header = encodeSaveHeader({
    flags: (compress ? SaveFlag.COMPRESSED : 0) | (capture.rebased ? SaveFlag.LOG_REBASED : 0),
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    dataHash: capture.dataHash,
    seed: capture.seed,
    tick: capture.tick,
    capacity: capture.capacity,
    antCount: capture.antCount,
    hashA: capture.hashA,
    hashB: capture.hashB,
    bodyBytes: capture.body.length,
    storedBytes: stored.length,
    bodyChecksum: murmur3Bytes(capture.body, 0),
    worldFlags: capture.worldFlags,
    setupKind: capture.setupKind,
    difficulty: capture.difficulty,
    id: capture.id,
    meta,
  });
  const file = new Uint8Array(header.length + stored.length);
  file.set(header, 0);
  file.set(stored, header.length);
  return file;
}

/**
 * ADR-007 section 4, steps 1 and 2: header checks, inflate with an abort at `bodyBytes`, size and
 * checksum. Throws a `SaveFormatError` with the reason code.
 */
export function unpackSave(file: Uint8Array): { header: SaveHeader; body: Uint8Array } {
  if (file.length > MAX_SAVE_FILE_BYTES)
    throw new SaveFormatError('too_large', 'save is too large');
  const { header, length } = decodeSaveHeader(file);
  const refusal = checkSaveHeader(header, length, file.length, {
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
  });
  if (refusal !== null) throw new SaveFormatError(refusal, `save refused: ${refusal}`);
  const stored = file.subarray(length);
  let body: Uint8Array;
  if ((header.flags & SaveFlag.COMPRESSED) !== 0) {
    if (header.bodyBytes > MAX_SAVE_BODY_BYTES) throw new SaveFormatError('too_large', 'body');
    try {
      body = new Uint8Array(inflateRawSync(stored, { maxOutputLength: header.bodyBytes }));
    } catch {
      throw new SaveFormatError('corrupt', 'the compressed body cannot be inflated');
    }
  } else body = stored;
  const bad = checkSaveBody(header, body);
  if (bad !== null) throw new SaveFormatError(bad, `save refused: ${bad}`);
  return { header, body };
}

export interface SaveRunOptions extends ScenarioOptions {
  ticks: number;
  script: readonly Intent[];
  /** Compress the body (default true). */
  compress?: boolean;
  /** Rebase the embedded log above this many bytes (default the format's 4 MiB; tests lower it). */
  maxEmbeddedLogBytes?: number;
  /** Also run this many ticks from the saved file and report the hash (a golden sidecar). */
  continueTicks?: number;
}

export interface SaveRunResult {
  file: Uint8Array;
  /** Summary for the sidecar `<file>.json` (informational; the file is the truth). */
  sidecar: Record<string, unknown>;
  /** Lines to print: tick, hash, size. */
  lines: string[];
}

/**
 * `fm save`: run a scenario for `ticks` ticks from tick 0 with the script (intents stamped at or
 * after `ticks` stay pending), recording the input log, and write the state as a save.
 */
export function saveCommand(options: SaveRunOptions): SaveRunResult {
  const colony: Colony = buildColony(options);
  const antCount = options.antCount ?? colony.scenario.antCount;
  const log = new InputLogWriter({
    seed: colony.sim.world.seed,
    dataHash: colony.sim.world.dataHash,
    capacity: colony.sim.world.ants.capacity,
    antCount,
    scenario: colony.scenario.id,
    worldFlags: colony.worldFlags,
  });
  colony.sim.onCheckpoint = (t, a, b) => log.appendCheckpoint(t, a, b);
  const bounds = {
    widthPu: colony.tables.widthPu,
    heightPu: colony.tables.heightPu,
    colonyCount: colony.scenario.colonyCount,
    predators: colony.predators !== null,
  };
  for (const intent of [...options.script].sort((a, b) => a.tick - b.tick || a.seq - b.seq)) {
    const why = applyAndLogIntent(colony.sim, log, intent, bounds);
    if (why !== null) throw new Error(`script intent seq ${intent.seq}: ${why}`);
  }
  colony.sim.run(options.ticks);
  colony.sim.onCheckpoint = null;
  const capture = captureSave(colony, {
    antCount,
    log,
    ...(options.maxEmbeddedLogBytes === undefined
      ? {}
      : { maxEmbeddedLogBytes: options.maxEmbeddedLogBytes }),
  });
  const file = packSave(
    capture,
    options.compress === undefined ? {} : { compress: options.compress },
  );
  const sidecar: Record<string, unknown> = {
    scenario: capture.id,
    seed: capture.seed,
    capacity: capture.capacity,
    antCount: capture.antCount,
    tick: capture.tick,
    hash: `${hex(capture.hashA)}${hex(capture.hashB)}`,
  };
  if (options.continueTicks !== undefined) {
    const loaded = loadSaveFile(file);
    loaded.colony.sim.run(options.continueTicks);
    const l = loaded.colony.sim.hash();
    sidecar['continueTicks'] = options.continueTicks;
    sidecar['finalHash'] = `${hex(l[0] as number)}${hex(l[1] as number)}`;
  }
  return {
    file,
    sidecar,
    lines: [
      `saved ${capture.id} seed ${capture.seed} tick ${capture.tick} hash ${hex(capture.hashA)}${hex(capture.hashB)} ${file.length} bytes${capture.rebased ? ' (log rebased)' : ''}`,
    ],
  };
}

export const hex = (v: number): string => (v >>> 0).toString(16).padStart(8, '0');
