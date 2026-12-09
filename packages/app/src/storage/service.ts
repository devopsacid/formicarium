import { MAX_SAVE_FILE_BYTES, type LoadRefusal } from '@formicarium/protocol';
import {
  savesToast,
  slotLabel,
  type SavesHandlers,
  type SavesSay,
  type SavesStore,
  type SlotView,
} from '@formicarium/ui';
import type { AutosaveClock } from './autosave-clock.ts';
import { exportFileName, inspectSave } from './inspect.ts';
import { loadSearch } from './load-param.ts';
import type { SaveManager } from './manager.ts';
import { PENDING_LOAD_ID, QUICK_SLOT } from './slots.ts';
import { StorageError, type SlotMeta } from './types.ts';

/** The part of `SimClient` the service uses. */
export interface SaveClient {
  save(): Promise<{ tick: number; file: ArrayBuffer }>;
  /** False while the backend has no save writer (undefined counts as able). */
  readonly canSave?: boolean;
  /** Latest worker status; null before the first one. Undefined counts as able. */
  readonly status?: { readonly tick: number } | null;
}

/** True until the sim has completed its first tick (founders still queued: the worker cannot save). */
export function tooEarlyToSave(client: SaveClient): boolean {
  return client.status !== undefined && (client.status === null || client.status.tick < 1);
}

export interface SavesServiceDeps {
  manager: SaveManager;
  /** The panel's state. */
  store: SavesStore;
  clock: AutosaveClock;
  getClient(): SaveClient | null;
  /** Unpaused wall time of the run so far, in ms. */
  playTimeMs(): number;
  download(bytes: ArrayBuffer, fileName: string): void;
  /** Open the page with `search` (a load needs a fresh worker). */
  navigate(search: string): void;
  currentSearch(): string;
  /** Persist the autosave switch. */
  rememberAutosave(on: boolean): void;
}

export function refusalKey(reason: LoadRefusal): SavesSay['key'] {
  return `saves.refusal.${reason}`;
}

function viewOf(m: SlotMeta): SlotView {
  return m;
}

/**
 * Orchestration of the saves UI (ADR-007 sections 5 and 8.2): worker save, storage, toasts,
 * autosave, export and import, and the hand-over of a load to the next page load. It is the
 * `SavesHandlers` the panel calls.
 */
export class SavesService implements SavesHandlers {
  /** The last save that could not be stored (quota, storage missing); "Save to a file" offers it. */
  private unstored: ArrayBuffer | null = null;
  private importBytes: ArrayBuffer | null = null;
  private importName = '';
  private inFlight = false;
  private warnedAutosave = false;

  constructor(private readonly d: SavesServiceDeps) {}

  /** Learn whether storage works and fill the list; never throws. */
  async refresh(): Promise<void> {
    try {
      const slots = await this.d.manager.list();
      const last = slots.reduce<number | null>(
        (best, m) =>
          m.kind === 'auto' && (best === null || m.savedAtMs > best) ? m.savedAtMs : best,
        null,
      );
      this.d.store.set({ availability: 'ok', slots: slots.map(viewOf), lastAutosaveMs: last });
    } catch {
      this.d.store.set({ availability: 'unavailable', slots: [] });
    }
  }

  onOpen = (): void => {
    this.d.store.set({ confirm: null, renaming: null });
    void this.refresh();
  };

  private say(tone: 'info' | 'error', say: SavesSay, offerExport = false): void {
    savesToast(this.d.store, tone, say, offerExport ? { offerExport } : {});
  }

  private title(id: string, metas?: readonly SlotMeta[]): string {
    const m = (metas ?? this.d.store.get().slots).find((s) => s.id === id);
    return m !== undefined && m.name !== '' ? m.name : slotLabel(id);
  }

  /** Map a failure to the player's message; the file stays available for a download. */
  private fail(error: unknown, file: ArrayBuffer | null): void {
    if (file !== null) this.unstored = file;
    if (error instanceof StorageError) {
      switch (error.code) {
        case 'quota':
          return this.say('error', { key: 'saves.toast.quota' }, file !== null);
        case 'unavailable':
          this.d.store.set({ availability: 'unavailable' });
          return this.say('error', { key: 'saves.toast.unavailable' }, file !== null);
        case 'too_large':
          return this.say('error', { key: 'saves.toast.tooLarge' }, file !== null);
        case 'refused':
          if (error.reason !== undefined)
            return this.say('error', { key: refusalKey(error.reason) });
          break;
        default:
          return this.say('error', {
            key: 'saves.toast.storageError',
            vars: { detail: error.message },
          });
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    this.say('error', { key: 'saves.toast.failed', vars: { detail } });
  }

  /**
   * Ask the worker for a save and put it in `slotId` (`'auto'`: the next rotating autosave slot).
   * A `silent` failure shows no toast (the caller has its own way to say it).
   */
  private async saveInto(slotId: string, silent: boolean): Promise<boolean> {
    const client = this.d.getClient();
    if (client === null) {
      if (!silent) this.say('error', { key: 'saves.toast.noRun' });
      return false;
    }
    if (client.canSave === false) {
      if (!silent) this.say('info', { key: 'saves.toast.notYet' });
      return false;
    }
    if (tooEarlyToSave(client)) {
      if (!silent) this.say('info', { key: 'saves.toast.tooEarly' });
      return false;
    }
    if (this.inFlight) return false;
    this.inFlight = true;
    this.d.store.set({ busy: true });
    let file: ArrayBuffer | null = null;
    try {
      file = (await client.save()).file;
      const extra = { playTimeMs: this.d.playTimeMs() };
      if (slotId === 'auto') await this.d.manager.autosave(file, extra);
      else await this.d.manager.save(slotId, file, extra);
      this.unstored = null;
      this.d.clock.reset();
      await this.refresh();
      return true;
    } catch (error) {
      if (silent) this.unstored = file;
      else this.fail(error, file);
      return false;
    } finally {
      this.inFlight = false;
      this.d.store.set({ busy: false });
    }
  }

  onSave = (slotId: string): void => {
    void this.saveInto(slotId, false).then((ok) => {
      if (ok) this.say('info', { key: 'saves.toast.saved', vars: { slot: this.title(slotId) } });
    });
  };

  quicksave(): void {
    this.onSave(QUICK_SLOT);
  }

  quickload(): void {
    const has = this.d.store.get().slots.some((s) => s.id === QUICK_SLOT);
    if (!has) {
      // the list may not be loaded yet (the panel was never opened)
      void this.refresh().then(() => {
        if (this.d.store.get().slots.some((s) => s.id === QUICK_SLOT)) this.onLoad(QUICK_SLOT);
        else this.say('info', { key: 'saves.toast.noQuick' });
      });
      return;
    }
    this.onLoad(QUICK_SLOT);
  }

  /**
   * Autosave: the timer (every 5 unpaused minutes) or before "New world" (`reason: 'newWorld'`).
   * Resolves true when the file was kept. A timer autosave that fails says so once per visit.
   */
  async autosave(reason: 'timer' | 'newWorld'): Promise<boolean> {
    if (reason === 'timer' && this.d.store.get().availability === 'unavailable') return false;
    if (this.inFlight || this.d.getClient()?.canSave === false) return false;
    // a failed timer autosave says so once per visit; a failed one before "New world" says
    // nothing (the confirm dialog stays up instead)
    const ok = await this.saveInto('auto', reason === 'newWorld' || this.warnedAutosave);
    if (ok) {
      this.say('info', {
        key: reason === 'newWorld' ? 'saves.toast.autosavedNew' : 'saves.toast.autosaved',
      });
    } else if (reason === 'timer') {
      this.warnedAutosave = true;
      this.d.clock.reset(); // try again in 5 minutes, not every second
    }
    return ok;
  }

  onLoad = (slotId: string): void => {
    void this.loadSlot(slotId);
  };

  private async loadSlot(slotId: string): Promise<void> {
    try {
      const bytes = await this.d.manager.read(slotId);
      const info = inspectSave(new Uint8Array(bytes));
      if (!info.ok) return this.say('error', { key: refusalKey(info.reason) });
      this.say('info', { key: 'saves.toast.loading', vars: { slot: this.title(slotId) } });
      this.d.navigate(loadSearch(this.d.currentSearch(), slotId));
    } catch (error) {
      if (error instanceof StorageError && error.code === 'not_found')
        return this.say('error', { key: 'saves.toast.empty' });
      this.fail(error, null);
    }
  }

  onRename = (slotId: string, name: string): void => {
    void this.d.manager.rename(slotId, name).then(
      () => {
        this.say('info', { key: 'saves.toast.renamed' });
        return this.refresh();
      },
      (error: unknown) => this.fail(error, null),
    );
  };

  onDelete = (slotId: string): void => {
    const title = this.title(slotId);
    void this.d.manager.delete(slotId).then(
      () => {
        this.say('info', { key: 'saves.toast.deleted', vars: { slot: title } });
        return this.refresh();
      },
      (error: unknown) => this.fail(error, null),
    );
  };

  onExport = (slotId: string): void => {
    void this.d.manager.exportFile(slotId).then(
      ({ bytes, fileName }) => {
        this.d.download(bytes, fileName);
        this.say('info', { key: 'saves.toast.exported', vars: { file: fileName } });
      },
      (error: unknown) => this.fail(error, null),
    );
  };

  /** Download the run (or the save that could not be stored) as a `.fmsave` without storing it. */
  onSaveToFile = (): void => {
    void (async () => {
      try {
        let bytes = this.unstored;
        if (bytes === null) {
          const client = this.d.getClient();
          if (client === null) return this.say('error', { key: 'saves.toast.noRun' });
          bytes = (await client.save()).file;
        }
        const info = inspectSave(new Uint8Array(bytes));
        if (!info.ok) return this.say('error', { key: refusalKey(info.reason) });
        const fileName = exportFileName(info.header, info.display.gameDay);
        this.d.download(bytes, fileName);
        this.say('info', { key: 'saves.toast.exported', vars: { file: fileName } });
      } catch (error) {
        this.fail(error, null);
      }
    })();
  };

  onImportFile = (file: File): void => {
    void (async () => {
      if (file.size > MAX_SAVE_FILE_BYTES)
        return this.say('error', { key: refusalKey('too_large') });
      try {
        const bytes = await file.arrayBuffer();
        const info = inspectSave(new Uint8Array(bytes));
        if (!info.ok) {
          this.importBytes = null;
          this.d.store.set({ offer: null });
          return this.say('error', { key: refusalKey(info.reason) });
        }
        this.importBytes = bytes;
        this.importName = file.name;
        this.d.store.set({
          offer: {
            fileName: file.name,
            gameDay: info.display.gameDay,
            scenario: info.header.id,
            seed: info.header.seed,
            workers: info.display.workers,
          },
        });
      } catch (error) {
        this.fail(error, null);
      }
    })();
  };

  onImportLoad = (): void => {
    const bytes = this.importBytes;
    if (bytes === null) return;
    this.d.store.set({ busy: true });
    void this.d.manager.stashForLoad(bytes).then(
      () => this.d.navigate(loadSearch(this.d.currentSearch(), PENDING_LOAD_ID)),
      (error: unknown) => {
        this.d.store.set({ busy: false });
        this.fail(error, null);
      },
    );
  };

  onImportStore = (slotId: string): void => {
    const bytes = this.importBytes;
    if (bytes === null) return;
    this.d.store.set({ busy: true });
    void this.d.manager
      .save(slotId, bytes, { playTimeMs: 0, name: this.importName.replace(/\.fmsave$/i, '') })
      .then(
        async () => {
          this.importBytes = null;
          this.d.store.set({ offer: null });
          this.say('info', { key: 'saves.toast.imported', vars: { slot: slotLabel(slotId) } });
          await this.refresh();
        },
        (error: unknown) => this.fail(error, null),
      )
      .finally(() => this.d.store.set({ busy: false }));
  };

  onImportCancel = (): void => {
    this.importBytes = null;
    this.d.store.set({ offer: null });
  };

  onAutosaveToggle = (on: boolean): void => {
    this.d.store.set({ autosaveOn: on });
    this.d.rememberAutosave(on);
  };
}
