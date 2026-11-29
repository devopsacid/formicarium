import {
  MAX_SAVE_BODY_BYTES,
  MAX_SAVE_FILE_BYTES,
  SAVE_FORMAT_VERSION,
} from '@formicarium/protocol';
import { BUILD_ID, exportFileName, inspectSave } from './inspect.ts';
import { PENDING_LOAD_ID, lastAutosaveMs, pickAutosaveSlot, slotKind, sortSlots } from './slots.ts';
import { StorageError, type SaveStore, type SlotMeta } from './types.ts';
import { worldSeason } from './season.ts';

export interface SaveManagerOptions {
  now?: () => number;
  /** `navigator.storage.persist()`; asked once, on the first manual save. */
  persist?: () => Promise<boolean>;
}

export interface SaveExtra {
  /** Player's name; omitted keeps the slot's current name (else the default). */
  name?: string;
  playTimeMs: number;
}

const MAX_NAME_CHARS = 60;

/** Slot names are display text: trimmed, one line, at most 60 characters. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS);
}

/**
 * Slots, rotation, caps and errors over a `SaveStore` (ADR-007 section 5). Pure of the DOM: the
 * browser passes an `IdbStore`, tests a `MemoryStore`.
 */
export class SaveManager {
  private readonly now: () => number;
  private persistAsked = false;

  constructor(
    private readonly store: SaveStore,
    private readonly options: SaveManagerOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  /** The slots that exist, in display order. Throws `unavailable` when storage is missing. */
  async list(): Promise<SlotMeta[]> {
    return sortSlots(await this.store.list());
  }

  /** True when the database opens (false in private mode or with storage blocked). */
  async isAvailable(): Promise<boolean> {
    try {
      await this.store.list();
      return true;
    } catch {
      return false;
    }
  }

  async lastAutosave(): Promise<number | null> {
    return lastAutosaveMs(await this.list());
  }

  /**
   * Store `file` (the bytes the worker produced) in `slotId`. The header is checked first and the
   * size caps apply (64 MiB stored, 256 MiB uncompressed); nothing is written when a check fails.
   */
  async save(slotId: string, file: ArrayBuffer, extra: SaveExtra): Promise<SlotMeta> {
    const kind = slotKind(slotId);
    if (kind === null) throw new StorageError('bad_slot', `unknown slot ${slotId}`);
    if (file.byteLength > MAX_SAVE_FILE_BYTES)
      throw new StorageError('too_large', 'the save is over the size cap', 'too_large');
    const info = inspectSave(new Uint8Array(file));
    if (!info.ok) throw new StorageError('refused', `save refused: ${info.reason}`, info.reason);
    if (info.header.bodyBytes > MAX_SAVE_BODY_BYTES)
      throw new StorageError('too_large', 'the save is over the size cap', 'too_large');
    let name = extra.name;
    if (name === undefined) {
      const existing = (await this.store.list()).find((m) => m.id === slotId);
      name = existing?.name ?? '';
    }
    const meta: SlotMeta = {
      id: slotId,
      kind,
      name: cleanName(name),
      savedAtMs: this.now(),
      tick: info.header.tick,
      gameDay: info.display.gameDay,
      season: worldSeason(info.header.tick),
      scenarioOrSetup: info.header.id,
      seed: info.header.seed,
      workers: info.display.workers,
      queenAlive: info.display.queenAlive,
      nests: info.display.nests,
      playTimeMs: Math.max(0, Math.floor(extra.playTimeMs)),
      buildId: BUILD_ID,
      saveFormatVersion: SAVE_FORMAT_VERSION,
      dataHash: info.header.dataHash,
      storedBytes: file.byteLength,
    };
    if (kind === 'manual') this.askPersistOnce();
    await this.store.put(meta, file);
    return meta;
  }

  /** Autosave into the next rotating slot. */
  async autosave(file: ArrayBuffer, extra: SaveExtra): Promise<SlotMeta> {
    const id = pickAutosaveSlot(await this.store.list());
    return this.save(id, file, { ...extra, name: '' });
  }

  async read(id: string): Promise<ArrayBuffer> {
    const f = await this.store.readFile(id);
    if (f === null) throw new StorageError('not_found', `no save in ${id}`);
    return f;
  }

  async rename(id: string, name: string): Promise<SlotMeta> {
    const meta = (await this.store.list()).find((m) => m.id === id);
    if (meta === undefined) throw new StorageError('not_found', `no save in ${id}`);
    const next = { ...meta, name: cleanName(name) };
    await this.store.putMeta(next);
    return next;
  }

  async delete(id: string): Promise<void> {
    await this.store.remove(id);
  }

  /** The stored bytes unchanged, and the download name. */
  async exportFile(id: string): Promise<{ bytes: ArrayBuffer; fileName: string }> {
    const bytes = await this.read(id);
    const info = inspectSave(new Uint8Array(bytes));
    if (!info.ok) throw new StorageError('refused', `save refused: ${info.reason}`, info.reason);
    return { bytes, fileName: exportFileName(info.header, info.display.gameDay) };
  }

  /** Hand a file to the next page load (a load needs a fresh worker). */
  async stashForLoad(file: ArrayBuffer): Promise<void> {
    await this.store.putFile(PENDING_LOAD_ID, file);
  }

  async dropStash(): Promise<void> {
    await this.store.remove(PENDING_LOAD_ID);
  }

  /**
   * Firefox may show a permission prompt for `persist()` and not answer until the player does, so
   * the save never waits for it.
   */
  private askPersistOnce(): void {
    if (this.persistAsked || this.options.persist === undefined) return;
    this.persistAsked = true;
    try {
      this.options.persist().catch(() => undefined);
    } catch {
      // asking is a courtesy; a refusal changes nothing
    }
  }
}
