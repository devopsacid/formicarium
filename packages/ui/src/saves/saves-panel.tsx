import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber, getLocale, plural, t, type MessageKey } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import {
  ALL_SLOT_IDS,
  MANUAL_SLOT_IDS,
  QUICKLOAD_KEY,
  QUICKSAVE_KEY,
  TOAST_MS,
  playTimeParts,
  slotKindOf,
  type SavesState,
  type SavesStore,
  type SlotView,
} from './saves-store.ts';

/** What the panel asks of the app (storage, worker, page). All return at once; results arrive as store updates. */
export interface SavesHandlers {
  /** The dialog was opened: refresh the list. */
  onOpen(): void;
  onSave(slotId: string): void;
  onLoad(slotId: string): void;
  onRename(slotId: string, name: string): void;
  onDelete(slotId: string): void;
  onExport(slotId: string): void;
  onImportFile(file: File): void;
  onImportLoad(): void;
  onImportStore(slotId: string): void;
  onImportCancel(): void;
  onAutosaveToggle(on: boolean): void;
  /** Download the run as a file without storing it (storage missing or full). */
  onSaveToFile(): void;
  /** Give keyboard focus back to the view. */
  onReleaseFocus?(): void;
}

export function useSavesState(store: SavesStore): SavesState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

/** Default name of a slot in the active language. */
export function slotLabel(id: string): string {
  const kind = slotKindOf(id);
  const n = Number(/(\d+)$/.exec(id)?.[1] ?? 1);
  if (kind === 'quick') return t('saves.slot.quick');
  return t(kind === 'auto' ? 'saves.slot.auto' : 'saves.slot.manual', { n });
}

function slotTitle(id: string, slot: SlotView | undefined): string {
  return slot !== undefined && slot.name !== '' ? slot.name : slotLabel(id);
}

function timeText(ms: number): string {
  return new Intl.DateTimeFormat(getLocale(), { dateStyle: 'short', timeStyle: 'short' }).format(
    ms,
  );
}

function playText(ms: number): string {
  const { h, m } = playTimeParts(ms);
  return h > 0 ? t('saves.play.hm', { h, m }) : t('saves.play.m', { m });
}

function slotDetail(slot: SlotView): string {
  return t('saves.row.detail', {
    day: slot.gameDay,
    season: t(`clock.season.${slot.season}` as MessageKey),
    workers: plural('saves.workers', slot.workers),
    queen: t(slot.queenAlive ? 'saves.queen.alive' : 'saves.queen.dead'),
    play: playText(slot.playTimeMs),
  });
}

function slotMeta(slot: SlotView): string {
  return t('saves.row.meta', {
    saved: timeText(slot.savedAtMs),
    scenario: slot.scenarioOrSetup,
    seed: slot.seed,
    size: formatNumber(Math.max(1, Math.round(slot.storedBytes / 1024))),
  });
}

function focusables(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled])',
    ),
  ].filter((el) => el.tabIndex >= 0 && !el.hasAttribute('hidden') && el.offsetParent !== null);
}

function SlotRow(props: {
  id: string;
  slot: SlotView | undefined;
  state: SavesState;
  store: SavesStore;
  handlers: SavesHandlers;
}) {
  const { id, slot, state, store, handlers } = props;
  const kind = slotKindOf(id);
  const title = slotTitle(id, slot);
  const busy = state.busy;
  const confirming = state.confirm?.id === id ? state.confirm.action : null;
  const renaming = state.renaming === id;
  const [draft, setDraft] = useState(title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) {
      setDraft(title);
      input.current?.focus();
      input.current?.select();
    }
  }, [renaming]);
  const label = (action: MessageKey): string =>
    t('saves.aria.action', { action: t(action), slot: title });
  const ask = (action: 'delete' | 'overwrite'): void => store.set({ confirm: { id, action } });
  const canSave = state.canSave && kind !== 'auto' && !busy;
  return (
    <li class="saves-row" data-slot={id} data-filled={slot !== undefined}>
      <div class="saves-row-text">
        {renaming ? (
          <form
            class="saves-rename"
            onSubmit={(e) => {
              e.preventDefault();
              store.set({ renaming: null });
              handlers.onRename(id, draft);
            }}
          >
            <label class="sr-only" for={`saves-name-${id}`}>
              {t('saves.rename.label', { slot: slotLabel(id) })}
            </label>
            <input
              id={`saves-name-${id}`}
              ref={input}
              type="text"
              maxLength={60}
              value={draft}
              onInput={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  store.set({ renaming: null });
                }
              }}
            />
            <button type="submit">{t('saves.rename.ok')}</button>
            <button type="button" onClick={() => store.set({ renaming: null })}>
              {t('saves.cancel')}
            </button>
          </form>
        ) : (
          <strong class="saves-name">{title}</strong>
        )}
        {slot === undefined ? (
          <span class="saves-empty">{t('saves.slot.empty')}</span>
        ) : (
          <>
            <span class="saves-detail">{slotDetail(slot)}</span>
            <span class="saves-meta">{slotMeta(slot)}</span>
          </>
        )}
      </div>
      <div class="saves-actions">
        {kind !== 'auto' && (
          <button
            type="button"
            data-action="save"
            disabled={!canSave}
            aria-label={label(
              confirming === 'overwrite' ? 'saves.action.overwrite' : 'saves.action.save',
            )}
            onClick={() => {
              if (slot !== undefined && confirming !== 'overwrite') ask('overwrite');
              else {
                store.set({ confirm: null });
                handlers.onSave(id);
              }
            }}
          >
            {t(confirming === 'overwrite' ? 'saves.action.overwrite' : 'saves.action.save')}
          </button>
        )}
        {slot !== undefined && (
          <>
            <button
              type="button"
              data-action="load"
              disabled={busy}
              aria-label={label('saves.action.load')}
              onClick={() => handlers.onLoad(id)}
            >
              {t('saves.action.load')}
            </button>
            {kind === 'manual' && (
              <button
                type="button"
                data-action="rename"
                disabled={busy}
                aria-label={label('saves.action.rename')}
                onClick={() => store.set({ renaming: id, confirm: null })}
              >
                {t('saves.action.rename')}
              </button>
            )}
            <button
              type="button"
              data-action="export"
              disabled={busy}
              aria-label={label('saves.action.export')}
              onClick={() => handlers.onExport(id)}
            >
              {t('saves.action.export')}
            </button>
            <button
              type="button"
              data-action="delete"
              disabled={busy}
              aria-label={label(
                confirming === 'delete' ? 'saves.action.deleteConfirm' : 'saves.action.delete',
              )}
              onClick={() => {
                if (confirming !== 'delete') ask('delete');
                else {
                  store.set({ confirm: null });
                  handlers.onDelete(id);
                }
              }}
            >
              {t(confirming === 'delete' ? 'saves.action.deleteConfirm' : 'saves.action.delete')}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function ImportOfferView(props: { state: SavesState; handlers: SavesHandlers }) {
  const { state, handlers } = props;
  const offer = state.offer;
  const [target, setTarget] = useState(MANUAL_SLOT_IDS[0] as string);
  if (offer === null) return null;
  return (
    <div class="saves-offer" id="saves-offer" role="group" aria-labelledby="saves-offer-text">
      <p id="saves-offer-text">
        {t('saves.offer.text', {
          file: offer.fileName,
          day: offer.gameDay,
          scenario: offer.scenario,
          seed: offer.seed,
        })}
      </p>
      <div class="row">
        <button
          type="button"
          id="saves-offer-load"
          disabled={state.busy}
          onClick={handlers.onImportLoad}
        >
          {t('saves.offer.load')}
        </button>
        <label class="saves-slot-pick">
          <span class="sr-only">{t('saves.offer.slot')}</span>
          <select
            id="saves-offer-slot"
            value={target}
            onChange={(e) => setTarget(e.currentTarget.value)}
          >
            {MANUAL_SLOT_IDS.map((id) => (
              <option key={id} value={id} selected={id === target}>
                {slotLabel(id)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          id="saves-offer-store"
          disabled={state.busy}
          onClick={() => handlers.onImportStore(target)}
        >
          {t('saves.offer.store')}
        </button>
        <button type="button" id="saves-offer-cancel" onClick={handlers.onImportCancel}>
          {t('saves.cancel')}
        </button>
      </div>
    </div>
  );
}

export function SavesDialog(props: {
  state: SavesState;
  store: SavesStore;
  handlers: SavesHandlers;
}) {
  const { state, store, handlers } = props;
  const [dragging, setDragging] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.open) title.current?.focus();
  }, [state.open]);
  if (!state.open) return null;
  const close = (): void => {
    store.set({ open: false, confirm: null, renaming: null, offer: null });
    document.getElementById('btn-saves')?.focus();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const items = focusables(e.currentTarget as HTMLElement);
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === title.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };
  const byId = new Map(state.slots.map((s) => [s.id, s]));
  const unavailable = state.availability === 'unavailable';
  const lastAuto =
    state.lastAutosaveMs === null
      ? t('saves.autosave.never')
      : t('saves.autosave.last', { time: timeText(state.lastAutosaveMs) });
  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        class="modal saves-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saves-title"
        aria-busy={state.busy}
        id="saves-dialog"
        onKeyDown={onKey}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer?.files?.[0];
          if (file !== undefined) handlers.onImportFile(file);
        }}
        data-dragging={dragging}
      >
        <div class="saves-head">
          <h2 id="saves-title" ref={title} tabIndex={-1}>
            {t('saves.title')}
          </h2>
          <button type="button" id="saves-close" class="btn-quiet" onClick={close}>
            {t('saves.close')}
          </button>
        </div>
        {unavailable && (
          <div class="saves-unavailable" id="saves-unavailable" role="alert">
            <p>{t('saves.unavailable')}</p>
            <button
              type="button"
              id="saves-to-file"
              disabled={!state.canSave || state.busy}
              onClick={handlers.onSaveToFile}
            >
              {t('saves.toFile')}
            </button>
          </div>
        )}
        {!unavailable && (
          <ul class="saves-list" aria-label={t('saves.title')}>
            {ALL_SLOT_IDS.map((id) => (
              <SlotRow
                key={id}
                id={id}
                slot={byId.get(id)}
                state={state}
                store={store}
                handlers={handlers}
              />
            ))}
          </ul>
        )}
        <ImportOfferView state={state} handlers={handlers} />
        <div class="saves-foot">
          <label class="saves-check">
            <input
              type="checkbox"
              id="saves-autosave"
              checked={state.autosaveOn}
              onChange={(e) => handlers.onAutosaveToggle(e.currentTarget.checked)}
            />
            <span>{t('saves.autosave.toggle')}</span>
          </label>
          <p id="saves-autosave-last" class="saves-note">
            {lastAuto}
          </p>
          <div class="row">
            <button type="button" id="saves-import" onClick={() => picker.current?.click()}>
              {t('saves.import')}
            </button>
            <input
              ref={picker}
              id="saves-file"
              type="file"
              accept=".fmsave"
              class="sr-only"
              tabIndex={-1}
              aria-label={t('saves.import')}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file !== undefined) handlers.onImportFile(file);
              }}
            />
          </div>
          <p class="saves-note">{t('saves.import.hint')}</p>
          <p class="saves-note">{t('saves.keys', { save: QUICKSAVE_KEY, load: QUICKLOAD_KEY })}</p>
        </div>
      </div>
    </div>
  );
}

/** Toast area: always in the DOM so a screen reader announces what appears in it. */
export function SavesToastView(props: {
  state: SavesState;
  store: SavesStore;
  handlers: SavesHandlers;
}) {
  const { state, store, handlers } = props;
  const toast = state.toast;
  useEffect(() => {
    if (toast === null || toast.tone === 'error') return undefined;
    const timer = setTimeout(() => {
      if (store.get().toast?.id === toast.id) store.set({ toast: null });
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast?.id]);
  return (
    <div
      class="saves-toast-area"
      role={toast?.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}
    >
      {toast !== null && (
        <div class="saves-toast" id="saves-toast" data-tone={toast.tone}>
          <span id="saves-toast-text">{t(toast.key, toast.vars)}</span>
          {toast.offerExport === true && (
            <button type="button" id="saves-toast-export" onClick={handlers.onSaveToFile}>
              {t('saves.toFile')}
            </button>
          )}
          <button
            type="button"
            class="saves-toast-close btn-quiet"
            aria-label={t('saves.toast.dismiss')}
            onClick={() => store.set({ toast: null })}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function SavesRoot(props: { store: SavesStore; handlers: SavesHandlers }) {
  const state = useSavesState(props.store);
  useLocale();
  const { store, handlers } = props;
  return (
    <>
      <button
        type="button"
        id="btn-saves"
        class="saves-launcher"
        aria-haspopup="dialog"
        onClick={() => {
          store.set({ open: true });
          handlers.onOpen();
        }}
      >
        {t('saves.open')}
      </button>
      <SavesToastView state={state} store={store} handlers={handlers} />
      <SavesDialog state={state} store={store} handlers={handlers} />
    </>
  );
}

/** Mount the saves launcher, toast area and dialog into `root`; returns an unmount function. */
export function mountSaves(
  root: HTMLElement,
  store: SavesStore,
  handlers: SavesHandlers,
): () => void {
  render(<SavesRoot store={store} handlers={handlers} />, root);
  return () => render(null, root);
}
