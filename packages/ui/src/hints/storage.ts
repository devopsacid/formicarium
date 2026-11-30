import type { KeyValueStore } from '../hud-store.ts';
import { HINTS } from './registry.ts';
import type { HintId, HintStored } from './types.ts';

export const HINTS_KEY = 'formicarium.hints.v1';

const IDS: readonly string[] = HINTS.map((h) => h.id);
const isHintId = (x: unknown): x is HintId => typeof x === 'string' && IDS.includes(x);

export function emptyStored(): HintStored {
  return {
    enabled: true,
    dismissed: [],
    shown: {},
    retired: [],
    everSavedByHand: false,
    everQuickloaded: false,
    playMsTotal: 0,
  };
}

/** The stored hint state, validated; anything missing or malformed reads as the default. */
export function readStored(storage: () => KeyValueStore | null): HintStored {
  const out = emptyStored();
  try {
    const raw = storage()?.getItem(HINTS_KEY);
    if (raw === null || raw === undefined) return out;
    const v = JSON.parse(raw) as Partial<HintStored> | null;
    if (v === null || typeof v !== 'object') return out;
    if (typeof v.enabled === 'boolean') out.enabled = v.enabled;
    if (Array.isArray(v.dismissed)) out.dismissed = v.dismissed.filter(isHintId);
    if (Array.isArray(v.retired)) out.retired = v.retired.filter(isHintId);
    if (v.shown !== null && typeof v.shown === 'object')
      for (const [k, e] of Object.entries(v.shown))
        if (isHintId(k) && e !== null && typeof e === 'object')
          out.shown[k] = {
            count: Number.isFinite(e.count) ? Math.max(0, Math.trunc(e.count)) : 0,
            lastPlayMs: Number.isFinite(e.lastPlayMs) ? Math.max(0, e.lastPlayMs) : 0,
          };
    out.everSavedByHand = v.everSavedByHand === true;
    out.everQuickloaded = v.everQuickloaded === true;
    if (typeof v.playMsTotal === 'number' && Number.isFinite(v.playMsTotal))
      out.playMsTotal = Math.max(0, v.playMsTotal);
  } catch {
    // unreadable: the defaults, nothing persists this visit
  }
  return out;
}

export function writeStored(storage: () => KeyValueStore | null, s: HintStored): void {
  try {
    storage()?.setItem(HINTS_KEY, JSON.stringify(s));
  } catch {
    // private mode or quota: hints still work for this page load, from memory
  }
}
