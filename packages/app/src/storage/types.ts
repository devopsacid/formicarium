import type { LoadRefusal } from '@formicarium/protocol';

/** `auto`: three rotating autosaves; `quick`: the one quicksave; `manual`: eight named slots. */
export type SlotKind = 'auto' | 'quick' | 'manual';

/** Metadata row of the `slots` store (ADR-007 section 5.1). Listing reads only these rows. */
export interface SlotMeta {
  id: string;
  kind: SlotKind;
  /** The player's name; '' means the default name of the slot (the UI localises it). */
  name: string;
  savedAtMs: number;
  /** Ticks executed at the save. */
  tick: number;
  /** 1-based game day. */
  gameDay: number;
  /** 0 spring ... 3 winter. */
  season: number;
  /** The file header's id: scenario id, or `<biome>/<start>`. */
  scenarioOrSetup: string;
  seed: number;
  workers: number;
  queenAlive: boolean;
  nests: number;
  /** Unpaused wall time of the run, in ms. */
  playTimeMs: number;
  buildId: string;
  saveFormatVersion: number;
  dataHash: number;
  storedBytes: number;
}

/**
 * The storage adapter: IndexedDB in the browser (`idb-store.ts`), a Map in tests
 * (`memory-store.ts`). A `put` writes the metadata row and the file together or not at all.
 */
export interface SaveStore {
  list(): Promise<SlotMeta[]>;
  /** The whole `.fmsave` bytes of a slot, or null. */
  readFile(id: string): Promise<ArrayBuffer | null>;
  /** One transaction over both stores: a slot never shows without its file. */
  put(meta: SlotMeta, file: ArrayBuffer): Promise<void>;
  /** A file without a slot row (the hand-over of a load to the next page load). */
  putFile(key: string, file: ArrayBuffer): Promise<void>;
  /** Metadata only (rename). */
  putMeta(meta: SlotMeta): Promise<void>;
  /** Both rows; deleting what is not there is not an error. */
  remove(id: string): Promise<void>;
}

export type StorageErrorCode =
  /** IndexedDB is missing or refuses to open (private mode, blocked storage). */
  | 'unavailable'
  /** The quota is full; the previous file of the slot stays. */
  | 'quota'
  /** The save is over the size caps (64 MiB stored, 256 MiB uncompressed). */
  | 'too_large'
  | 'not_found'
  | 'bad_slot'
  | 'failed'
  /** The bytes are not a save this build can load; `reason` says why. */
  | 'refused';

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly reason: LoadRefusal | undefined;
  constructor(code: StorageErrorCode, message: string, reason?: LoadRefusal) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    this.reason = reason;
  }
}
