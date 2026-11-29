import {
  ENTITY_LAYOUT_VERSION,
  INPUT_LOG_VERSION,
  MAX_SAVE_FILE_BYTES,
  PROTOCOL_VERSION,
  SAVE_FORMAT_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SaveFormatError,
  TICKS_PER_DAY,
  checkSaveHeader,
  decodeSaveHeader,
  type LoadRefusal,
  type SaveBuild,
  type SaveHeader,
} from '@formicarium/protocol';

/** Build id shown in the save list: the versions a save must match to load (ADR-007 section 6). */
export const BUILD_ID = `p${PROTOCOL_VERSION}.l${ENTITY_LAYOUT_VERSION}.s${SAVE_FORMAT_VERSION}`;

export function mainThreadBuild(): SaveBuild {
  return {
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
  };
}

/** Display facts of the header's metadata JSON (all optional on the wire). */
export interface SaveDisplay {
  gameDay: number;
  workers: number;
  queenAlive: boolean;
  nests: number;
}

export type SaveInspection =
  | { ok: true; header: SaveHeader; headerLength: number; display: SaveDisplay }
  | { ok: false; reason: LoadRefusal };

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
}

/** Parse the display JSON defensively: it is not hashed and may be anything in an imported file. */
export function parseDisplayMeta(meta: Uint8Array, tick: number): SaveDisplay {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(meta));
  } catch {
    raw = null;
  }
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    gameDay: Math.max(1, num(o['gameDay'], Math.floor(tick / TICKS_PER_DAY) + 1)),
    workers: num(o['workers'], 0),
    queenAlive: o['queenAlive'] === true,
    nests: num(o['nests'], 0),
  };
}

/**
 * Check a save's header on the main thread, before anything is sent to the worker (ADR-007
 * section 5.2): magic, versions, capacity, sizes. Does not inflate, so a corrupt body is found
 * only by the worker's load. Never throws.
 */
export function inspectSave(bytes: Uint8Array): SaveInspection {
  if (bytes.length > MAX_SAVE_FILE_BYTES) return { ok: false, reason: 'too_large' };
  try {
    const { header, length } = decodeSaveHeader(bytes);
    const refusal = checkSaveHeader(header, length, bytes.length, mainThreadBuild());
    if (refusal !== null) return { ok: false, reason: refusal };
    return {
      ok: true,
      header,
      headerLength: length,
      display: parseDisplayMeta(header.meta, header.tick),
    };
  } catch (error) {
    if (error instanceof SaveFormatError) return { ok: false, reason: error.reason };
    return { ok: false, reason: 'corrupt' };
  }
}

/** `formicarium-<id>-seed<seed>-day<d>.fmsave`, with `/` of a setup id replaced by `_`. */
export function exportFileName(header: Pick<SaveHeader, 'id' | 'seed'>, gameDay: number): string {
  const id = header.id.replace(/[^A-Za-z0-9._:-]/g, '_').replace(/:/g, '-');
  return `formicarium-${id}-seed${header.seed}-day${gameDay}.fmsave`;
}
