import { StorageError, type SaveStore, type SlotMeta } from './types.ts';

export const DB_NAME = 'formicarium-saves';
export const DB_VERSION = 1;
const SLOTS = 'slots';
const FILES = 'files';

/** Map an IndexedDB failure to a `StorageError` (quota is a DOMException by name). */
export function classifyIdbError(error: unknown): StorageError {
  if (error instanceof StorageError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  const message = error instanceof Error ? error.message : String(error);
  if (name === 'QuotaExceededError' || /quota/i.test(message))
    return new StorageError('quota', message);
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'UnknownError')
    return new StorageError('unavailable', message);
  return new StorageError('failed', message);
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

/**
 * IndexedDB `SaveStore`: database `formicarium-saves`, stores `slots` (keyPath `id`, metadata) and
 * `files` (out-of-line key, the `.fmsave` bytes). `put` writes both in one `readwrite`
 * transaction, so a failed or over-quota save leaves the previous slot as it was.
 */
export class IdbStore implements SaveStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = globalThis.indexedDB) {}

  private open(): Promise<IDBDatabase> {
    if (this.db !== null) return this.db;
    const factory = this.factory;
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      if (factory === undefined) {
        reject(new StorageError('unavailable', 'indexedDB is not available'));
        return;
      }
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(new StorageError('unavailable', error instanceof Error ? error.message : 'open'));
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SLOTS)) db.createObjectStore(SLOTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          this.db = null;
        };
        resolve(db);
      };
      req.onerror = () =>
        reject(new StorageError('unavailable', req.error?.message ?? 'cannot open the database'));
      req.onblocked = () => reject(new StorageError('unavailable', 'database is blocked'));
    });
    this.db = p;
    p.catch(() => {
      if (this.db === p) this.db = null; // allow a retry
    });
    return p;
  }

  async list(): Promise<SlotMeta[]> {
    try {
      const db = await this.open();
      const tx = db.transaction(SLOTS, 'readonly');
      return await request(tx.objectStore(SLOTS).getAll() as IDBRequest<SlotMeta[]>);
    } catch (error) {
      throw classifyIdbError(error);
    }
  }

  async readFile(id: string): Promise<ArrayBuffer | null> {
    try {
      const db = await this.open();
      const tx = db.transaction(FILES, 'readonly');
      const f = (await request(tx.objectStore(FILES).get(id))) as ArrayBuffer | undefined;
      return f ?? null;
    } catch (error) {
      throw classifyIdbError(error);
    }
  }

  async put(meta: SlotMeta, file: ArrayBuffer): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction([SLOTS, FILES], 'readwrite');
      const finished = done(tx);
      tx.objectStore(FILES).put(file, meta.id);
      tx.objectStore(SLOTS).put(meta);
      await finished;
    } catch (error) {
      throw classifyIdbError(error);
    }
  }

  async putFile(key: string, file: ArrayBuffer): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(FILES, 'readwrite');
      const finished = done(tx);
      tx.objectStore(FILES).put(file, key);
      await finished;
    } catch (error) {
      throw classifyIdbError(error);
    }
  }

  async putMeta(meta: SlotMeta): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction(SLOTS, 'readwrite');
      const finished = done(tx);
      tx.objectStore(SLOTS).put(meta);
      await finished;
    } catch (error) {
      throw classifyIdbError(error);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const db = await this.open();
      const tx = db.transaction([SLOTS, FILES], 'readwrite');
      const finished = done(tx);
      tx.objectStore(SLOTS).delete(id);
      tx.objectStore(FILES).delete(id);
      await finished;
    } catch (error) {
      throw classifyIdbError(error);
    }
  }
}
