import type { MessageKey } from '../i18n/index.ts';

/** `auto`: three rotating autosaves; `quick`: one quicksave; `manual`: eight named slots. */
export type SlotKind = 'auto' | 'quick' | 'manual';

/** A stored slot as the panel shows it (the app's `SlotMeta`, minus what the panel never reads). */
export interface SlotView {
  id: string;
  kind: SlotKind;
  /** '' = the default name of the slot (localised here). */
  name: string;
  savedAtMs: number;
  tick: number;
  gameDay: number;
  /** 0 spring ... 3 winter. */
  season: number;
  scenarioOrSetup: string;
  seed: number;
  workers: number;
  queenAlive: boolean;
  playTimeMs: number;
  storedBytes: number;
}

/** Slot ids in display order (ADR-007 section 5.1). */
export const AUTO_SLOT_IDS: readonly string[] = ['auto-1', 'auto-2', 'auto-3'];
export const QUICK_SLOT_ID = 'quick';
export const MANUAL_SLOT_IDS: readonly string[] = Array.from(
  { length: 8 },
  (_, i) => `slot-${i + 1}`,
);
export const ALL_SLOT_IDS: readonly string[] = [
  ...AUTO_SLOT_IDS,
  QUICK_SLOT_ID,
  ...MANUAL_SLOT_IDS,
];

export function slotKindOf(id: string): SlotKind {
  if (AUTO_SLOT_IDS.includes(id)) return 'auto';
  return id === QUICK_SLOT_ID ? 'quick' : 'manual';
}

/** A message with its placeholders, so a language switch redraws it. */
export interface Say {
  key: MessageKey;
  vars?: Record<string, string | number>;
}

export interface SavesToast extends Say {
  /** Increases with every toast, so the view can time each one out. */
  id: number;
  tone: 'info' | 'error';
  /** Offer a download of the save that could not be stored (quota, storage missing). */
  offerExport?: boolean;
}

/** A file picked for import, checked on the main thread and waiting for the player's choice. */
export interface ImportOffer {
  fileName: string;
  gameDay: number;
  scenario: string;
  seed: number;
  workers: number;
}

export type Availability = 'checking' | 'ok' | 'unavailable';

export interface SavesState {
  open: boolean;
  availability: Availability;
  slots: SlotView[];
  /** A save or load is in flight: buttons are disabled and the status says so. */
  busy: boolean;
  autosaveOn: boolean;
  lastAutosaveMs: number | null;
  toast: SavesToast | null;
  offer: ImportOffer | null;
  /** A destructive click waiting for its second click. */
  confirm: { id: string; action: 'delete' | 'overwrite' } | null;
  /** Slot whose name is being edited. */
  renaming: string | null;
  /** The run can be saved (a client is up and the world is not a replay). */
  canSave: boolean;
  /** The backend has no save writer yet: save buttons stay off and the panel says so. */
  saveUnsupported: boolean;
  /** Tutorial mode: autosave rests (the panel says so). */
  tutorialNote: boolean;
}

export const initialSavesState: SavesState = {
  open: false,
  availability: 'checking',
  slots: [],
  busy: false,
  autosaveOn: true,
  lastAutosaveMs: null,
  toast: null,
  offer: null,
  confirm: null,
  renaming: null,
  canSave: false,
  saveUnsupported: false,
  tutorialNote: false,
};

export interface SavesStore {
  get(): SavesState;
  set(patch: Partial<SavesState>): void;
  subscribe(listener: (state: SavesState) => void): () => void;
}

export function createSavesStore(initial: SavesState = initialSavesState): SavesStore {
  let state = initial;
  const listeners = new Set<(s: SavesState) => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const l of [...listeners]) l(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let toastCounter = 0;

/** Show a message in the toast area (replaces the previous one). */
export function toast(
  store: SavesStore,
  tone: SavesToast['tone'],
  say: Say,
  extra: { offerExport?: boolean } = {},
): void {
  store.set({ toast: { id: ++toastCounter, tone, ...say, ...extra } });
}

/** How long a toast stays: errors until dismissed or replaced, the rest a few seconds. */
export const TOAST_MS = 4000;

/** Quicksave and quickload keys (ADR-007 section 8.2). F5 and F9: see README "Saves". */
export const QUICKSAVE_KEY = 'F5';
export const QUICKLOAD_KEY = 'F9';

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
}

/** Which quick action a key press asks for; null for anything else (with a modifier, or held). */
export function savesKeyFor(e: KeyLike): 'quicksave' | 'quickload' | null {
  if (e.ctrlKey === true || e.metaKey === true || e.altKey === true || e.shiftKey === true)
    return null;
  if (e.repeat === true) return null;
  if (e.key === QUICKSAVE_KEY) return 'quicksave';
  if (e.key === QUICKLOAD_KEY) return 'quickload';
  return null;
}

/** Real play time as "1 h 5 min" or "12 min" (minutes at least 1 once anything was played). */
export function playTimeParts(ms: number): { h: number; m: number } {
  const total = Math.max(0, Math.floor(ms / 60_000));
  return { h: Math.floor(total / 60), m: total % 60 };
}

/** The slots as the dialog groups them: empty autosaves and named slots are not listed. */
export interface SlotGroups {
  /** Filled autosaves, in slot order. */
  autos: SlotView[];
  /** The quicksave (it is always listed, a save target of F5; undefined while empty). */
  quick: SlotView | undefined;
  /** Filled named slots, in slot order. */
  manual: SlotView[];
  /** The first free named slot: "Save to a new slot" uses it. Null when all are in use. */
  firstFree: string | null;
}

export function groupSlots(slots: readonly SlotView[]): SlotGroups {
  const byId = new Map(slots.map((s) => [s.id, s]));
  const pick = (ids: readonly string[]): SlotView[] =>
    ids.flatMap((id) => {
      const s = byId.get(id);
      return s === undefined ? [] : [s];
    });
  return {
    autos: pick(AUTO_SLOT_IDS),
    quick: byId.get(QUICK_SLOT_ID),
    manual: pick(MANUAL_SLOT_IDS),
    firstFree: MANUAL_SLOT_IDS.find((id) => !byId.has(id)) ?? null,
  };
}
