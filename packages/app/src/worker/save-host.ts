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
  type SaveBuild,
  type SaveHeader,
} from '@formicarium/protocol';
import type { LoadedSave, SaveSnapshot } from './backend.ts';

/**
 * Worker-side save plumbing (ADR-007 sections 3.3, 4 and 5.5): turns a backend's `SaveSnapshot`
 * into `.fmsave` bytes (deflate-raw through `CompressionStream` when the host has it, else stored
 * uncompressed with flag bit0 clear) and checks and inflates a file for the backend's `loadState`.
 * Pure of worker globals, so it runs under Node tests. The tick loop is paused only for
 * `SimBackend.saveState()`; everything here is asynchronous and lets ticks run between chunks.
 */

/** What this build expects of a save (ADR-007 section 6, the pre-public default). */
export function currentSaveBuild(extra: Partial<SaveBuild> = {}): SaveBuild {
  return {
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    ...extra,
  };
}

export function hasCompression(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new SaveFormatError('corrupt', 'body is larger than its header says');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function throughStream(
  bytes: Uint8Array,
  transform: CompressionStream | DecompressionStream,
): ReadableStream<Uint8Array> {
  const blob = new Blob([bytes as BlobPart]);
  return blob.stream().pipeThrough(transform) as ReadableStream<Uint8Array>;
}

/** deflate-raw of `bytes`; the output is never hashed, so any deflate implementation will do. */
export async function deflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  return collect(
    throughStream(bytes, new CompressionStream('deflate-raw')),
    MAX_SAVE_FILE_BYTES * 2,
  );
}

/** Inflate with an abort at `limit` bytes (the header's `bodyBytes`); bad data is `corrupt`. */
export async function inflateBytes(stored: Uint8Array, limit: number): Promise<Uint8Array> {
  try {
    return await collect(throughStream(stored, new DecompressionStream('deflate-raw')), limit);
  } catch (error) {
    if (error instanceof SaveFormatError) throw error;
    throw new SaveFormatError('corrupt', 'the compressed body cannot be inflated');
  }
}

/** Display metadata JSON (UTF-8) of the header: facts for lists, never read by the sim. */
export function encodeSaveMeta(snap: SaveSnapshot): Uint8Array {
  const json = JSON.stringify({
    gameDay: snap.meta.gameDay,
    workers: snap.meta.workers,
    queenAlive: snap.meta.queenAlive,
    nests: snap.meta.nests,
  });
  return new TextEncoder().encode(json);
}

/** Build the `.fmsave` bytes from a backend snapshot. */
export async function packSave(
  snap: SaveSnapshot,
  options: { compress?: boolean } = {},
): Promise<Uint8Array> {
  const compress = (options.compress ?? true) && hasCompression();
  const stored = compress ? await deflateBytes(snap.body) : snap.body;
  const header = encodeSaveHeader({
    flags: (compress ? SaveFlag.COMPRESSED : 0) | (snap.rebased ? SaveFlag.LOG_REBASED : 0),
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    dataHash: snap.dataHash,
    seed: snap.seed,
    tick: snap.tick,
    capacity: snap.capacity,
    antCount: snap.antCount,
    hashA: snap.hashA,
    hashB: snap.hashB,
    bodyBytes: snap.body.length,
    storedBytes: stored.length,
    bodyChecksum: murmur3Bytes(snap.body, 0),
    setupKind: snap.setupKind,
    difficulty: snap.difficulty,
    worldFlags: snap.worldFlags ?? 0,
    id: snap.id,
    meta: encodeSaveMeta(snap),
  });
  const file = new Uint8Array(header.length + stored.length);
  file.set(header, 0);
  file.set(stored, header.length);
  return file;
}

/** Scenario id in a file's header, or null when the header is unreadable (stub selection). */
export function saveScenarioId(file: ArrayBuffer): string | null {
  try {
    return decodeSaveHeader(new Uint8Array(file)).header.id;
  } catch {
    return null;
  }
}

/**
 * ADR-007 section 4, steps 1 and 2: header checks (magic, versions, capacity, sizes), inflate
 * with an abort at `bodyBytes`, size and checksum. Throws `SaveFormatError` with the reason code.
 * `capacity` is the one passed with `init`; it must equal the file's.
 */
export async function unpackSave(
  file: Uint8Array,
  build: SaveBuild = currentSaveBuild(),
): Promise<LoadedSave & { header: SaveHeader }> {
  if (file.length > MAX_SAVE_FILE_BYTES)
    throw new SaveFormatError('too_large', 'save is too large');
  const { header, length } = decodeSaveHeader(file);
  const refusal = checkSaveHeader(header, length, file.length, build);
  if (refusal !== null) throw new SaveFormatError(refusal, `save refused: ${refusal}`);
  const stored = file.subarray(length);
  let body: Uint8Array;
  if ((header.flags & SaveFlag.COMPRESSED) !== 0) {
    if (!hasCompression())
      throw new SaveFormatError('version', 'this browser cannot inflate saves');
    if (header.bodyBytes > MAX_SAVE_BODY_BYTES) throw new SaveFormatError('too_large', 'body');
    body = await inflateBytes(stored, header.bodyBytes);
  } else {
    body = stored;
  }
  const bad = checkSaveBody(header, body);
  if (bad !== null) throw new SaveFormatError(bad, `save refused: ${bad}`);
  return { header, body };
}
