import { StorageError, type SaveStore, type SlotMeta } from './types.ts';

export interface MemoryStoreOptions {
  /** Total bytes the store accepts; a `put` over it fails with `quota` and changes nothing. */
  quotaBytes?: number;
  /** Every call fails with `unavailable` (private mode). */
  unavailable?: boolean;
}

/** In-memory `SaveStore` for unit tests, with the failure modes of IndexedDB. */
export class MemoryStore implements SaveStore {
  readonly slots = new Map<string, SlotMeta>();
  readonly files = new Map<string, ArrayBuffer>();
  unavailable: boolean;
  quotaBytes: number;
  /** Number of transactions that wrote (a save is one). */
  transactions = 0;

  constructor(options: MemoryStoreOptions = {}) {
    this.unavailable = options.unavailable ?? false;
    this.quotaBytes = options.quotaBytes ?? Number.POSITIVE_INFINITY;
  }

  private check(): void {
    if (this.unavailable) throw new StorageError('unavailable', 'storage is not available');
  }

  private used(except?: string): number {
    let n = 0;
    for (const [k, f] of this.files) if (k !== except) n += f.byteLength;
    return n;
  }

  list(): Promise<SlotMeta[]> {
    try {
      this.check();
      return Promise.resolve([...this.slots.values()].map((m) => ({ ...m })));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  readFile(id: string): Promise<ArrayBuffer | null> {
    try {
      this.check();
      const f = this.files.get(id);
      return Promise.resolve(f === undefined ? null : f.slice(0));
    } catch (e) {
      return Promise.reject(e);
    }
  }

  put(meta: SlotMeta, file: ArrayBuffer): Promise<void> {
    try {
      this.check();
      if (this.used(meta.id) + file.byteLength > this.quotaBytes)
        throw new StorageError('quota', 'quota exceeded');
      this.transactions++;
      this.slots.set(meta.id, { ...meta });
      this.files.set(meta.id, file.slice(0));
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  putFile(key: string, file: ArrayBuffer): Promise<void> {
    try {
      this.check();
      if (this.used(key) + file.byteLength > this.quotaBytes)
        throw new StorageError('quota', 'quota exceeded');
      this.files.set(key, file.slice(0));
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  putMeta(meta: SlotMeta): Promise<void> {
    try {
      this.check();
      this.slots.set(meta.id, { ...meta });
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }

  remove(id: string): Promise<void> {
    try {
      this.check();
      this.slots.delete(id);
      this.files.delete(id);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }
}
