import type { KeyValueStore } from '../hud-store.ts';
import { HINTS } from './registry.ts';
import { readStored, writeStored } from './storage.ts';
import type { ChapterId } from '../tutorial/types.ts';
import type {
  HintDef,
  HintFacts,
  HintId,
  HintMemo,
  HintScope,
  HintStored,
  ShownHint,
} from './types.ts';

/** Docs/design/tutorial-and-hints.md section 2.3. */
export const COOLDOWN_PLAY_MS = 90_000;
export const BUDGET_PER_LOAD = 4;
export const QUIET_AFTER_LOAD_MS = 10_000;
export const AUTO_HIDE_MS = 12_000;
export const MAX_AUTO_RETURNS = 2;
export const RETURN_GAP_PLAY_MS = 10 * 60_000;

const isTutorialWorld = (scenario: string): boolean => scenario.startsWith('tutorial-');

export function scopeMatches(scope: HintScope, f: HintFacts): boolean {
  switch (scope) {
    case 'any':
      return true;
    case 'toy':
      return f.warMode === 'none';
    case 'playedWar':
      return f.warMode === 'played';
    case 'watchedWar':
      return f.warMode === 'watched';
    case 'nonTutorial':
      return !isTutorialWorld(f.scenario);
  }
}

export interface HintOutput {
  current: ShownHint | null;
}

export interface HintEngine {
  /** The hint to show now (or null). Call at most 4 times a second. */
  evaluate(f: HintFacts): ShownHint | null;
  current(): ShownHint | null;
  /** "Got it": never again. */
  dismiss(): void;
  /** Escape or the auto-hide: counts as shown. */
  hide(): void;
  setEnabled(on: boolean): void;
  /** "Show all tips again". */
  reset(): void;
  stored(): HintStored;
  subscribe(listener: () => void): () => void;
  /** The bubble's or the page's facts for hand-saved and quickloaded, persisted for good. */
  noteSavedByHand(): void;
  /** Completing a tutorial chapter retires the hints it taught (T1 meadow, T2 duel). */
  retireChapter(chapter: ChapterId): void;
  noteQuickloaded(): void;
}

export interface EngineOptions {
  storage: () => KeyValueStore | null;
  registry?: readonly HintDef[];
}

export function createHintEngine(opts: EngineOptions): HintEngine {
  const registry = opts.registry ?? HINTS;
  let st: HintStored = readStored(opts.storage);
  const playBase = st.playMsTotal;
  const memos = new Map<HintId, HintMemo>();
  const fired = new Set<HintId>();
  const listeners = new Set<() => void>();
  let shown: ShownHint | null = null;
  let loadCount = 0;
  let lastShownPlayMs: number | null = null;
  let lastPlayMs = 0;

  const notify = (): void => {
    for (const l of [...listeners]) l();
  };
  const save = (): void => {
    st = { ...st, playMsTotal: playBase + lastPlayMs };
    writeStored(opts.storage, st);
  };
  const memo = (id: HintId): HintMemo => {
    let m = memos.get(id);
    if (m === undefined) {
      m = {};
      memos.set(id, m);
    }
    return m;
  };
  const retire = (id: HintId): void => {
    if (!st.retired.includes(id)) {
      st = { ...st, retired: [...st.retired, id] };
    }
  };
  const gone = (id: HintId): boolean => st.dismissed.includes(id) || st.retired.includes(id);

  function canReturn(id: HintId): boolean {
    const s = st.shown[id];
    if (s === undefined || s.count === 0) return true;
    return (
      s.count <= MAX_AUTO_RETURNS && playBase + lastPlayMs - s.lastPlayMs >= RETURN_GAP_PLAY_MS
    );
  }

  function show(def: HintDef, f: HintFacts): void {
    if (shown !== null) hideCurrent(false);
    const count = def.count?.(f) ?? null;
    shown = {
      id: def.id,
      priority: def.priority,
      key: def.keyTouch !== undefined && f.touch ? def.keyTouch : def.key,
      anchor: def.anchor(f, memo(def.id)),
      vars: def.vars?.(f) ?? {},
      count,
      shownAtMs: f.nowMs,
      autoHideMs: def.autoHideMs ?? AUTO_HIDE_MS,
    };
    const prev = st.shown[def.id];
    st = {
      ...st,
      shown: {
        ...st.shown,
        [def.id]: { count: (prev?.count ?? 0) + 1, lastPlayMs: playBase + f.playMs },
      },
    };
    if (def.oncePer !== undefined) fired.add(def.id);
    if (def.priority >= 2) {
      loadCount++;
      lastShownPlayMs = f.playMs;
    }
    save();
  }

  function hideCurrent(persistNow = true): void {
    shown = null;
    if (persistNow) save();
  }

  const api: HintEngine = {
    current: () => shown,
    stored: () => st,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },

    evaluate(f) {
      lastPlayMs = f.playMs;
      const before = shown;
      // learned and chapter retirements, always (also while tips are off)
      let changed = false;
      for (const def of registry) {
        if (gone(def.id)) continue;
        if (def.learned?.(f, memo(def.id)) ?? false) {
          retire(def.id);
          changed = true;
          if (shown?.id === def.id) shown = null;
        }
      }
      if (changed) save();
      if (!st.enabled) {
        shown = null;
        if (before !== null) notify();
        return null;
      }
      // the auto-hide
      if (shown !== null && f.nowMs - shown.shownAtMs >= shown.autoHideMs) shown = null;
      // triggers (also during quiet moments: they keep counting)
      const candidates: HintDef[] = [];
      for (const def of registry) {
        if (!def.scope.some((s) => scopeMatches(s, f))) continue;
        const true_ = def.trigger(f, memo(def.id));
        if (!true_ || gone(def.id)) continue;
        if (def.oncePer !== undefined && fired.has(def.id)) continue;
        if (!canReturn(def.id)) continue;
        candidates.push(def);
      }
      candidates.sort(
        (a, b) => a.priority - b.priority || registry.indexOf(a) - registry.indexOf(b),
      );
      const quiet = f.tutorialActive || f.modalOpen || f.visibleMs < QUIET_AFTER_LOAD_MS;
      for (const def of candidates) {
        if (quiet && def.id !== 'warBreached') continue;
        if (shown !== null && !(def.priority <= 1 && shown.priority > def.priority)) continue;
        if (def.priority >= 2) {
          if (loadCount >= BUDGET_PER_LOAD) continue;
          if (lastShownPlayMs !== null && f.playMs - lastShownPlayMs < COOLDOWN_PLAY_MS) continue;
        }
        show(def, f);
        break;
      }
      if (shown !== before) notify();
      return shown;
    },

    dismiss() {
      if (shown === null) return;
      const id = shown.id;
      st = { ...st, dismissed: st.dismissed.includes(id) ? st.dismissed : [...st.dismissed, id] };
      hideCurrent();
      notify();
    },
    hide() {
      if (shown === null) return;
      hideCurrent();
      notify();
    },
    setEnabled(on) {
      st = { ...st, enabled: on };
      if (!on) shown = null;
      save();
      notify();
    },
    reset() {
      st = { ...st, dismissed: [], shown: {}, retired: [] };
      loadCount = 0;
      lastShownPlayMs = null;
      save();
      notify();
    },
    retireChapter(chapter) {
      for (const def of registry) if (def.retiredByChapter === chapter) retire(def.id);
      save();
      notify();
    },
    noteSavedByHand() {
      if (st.everSavedByHand) return;
      st = { ...st, everSavedByHand: true };
      save();
    },
    noteQuickloaded() {
      if (st.everQuickloaded) return;
      st = { ...st, everQuickloaded: true };
      save();
    },
  };
  return api;
}
