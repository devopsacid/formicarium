import type { SlotKind, SlotMeta } from './types.ts';

export const AUTOSAVE_SLOTS = 3;
export const MANUAL_SLOTS = 8;
/** Real minutes of unpaused play between autosaves (ADR-007 section 5.3). */
export const AUTOSAVE_INTERVAL_MS = 5 * 60 * 1000;
export const QUICK_SLOT = 'quick';
/** Key in `files` of the file the next page load opens (a load needs a fresh worker). */
export const PENDING_LOAD_ID = 'pending-load';

export const AUTO_IDS: readonly string[] = Array.from(
  { length: AUTOSAVE_SLOTS },
  (_, i) => `auto-${i + 1}`,
);
export const MANUAL_IDS: readonly string[] = Array.from(
  { length: MANUAL_SLOTS },
  (_, i) => `slot-${i + 1}`,
);
/** Display order: autosaves, quicksave, manual slots. */
export const ALL_SLOT_IDS: readonly string[] = [...AUTO_IDS, QUICK_SLOT, ...MANUAL_IDS];

export function slotKind(id: string): SlotKind | null {
  if (AUTO_IDS.includes(id)) return 'auto';
  if (id === QUICK_SLOT) return 'quick';
  if (MANUAL_IDS.includes(id)) return 'manual';
  return null;
}

/** 1-based number inside the kind (`auto-2` is 2, `quick` is 1). */
export function slotNumber(id: string): number {
  const m = /(\d+)$/.exec(id);
  return m === null ? 1 : Number(m[1]);
}

/**
 * The autosave slot to write next: the first empty one, else the oldest (rotation). Ties go to
 * the lower number so the choice is deterministic.
 */
export function pickAutosaveSlot(existing: readonly SlotMeta[]): string {
  const byId = new Map(existing.map((m) => [m.id, m]));
  let best = AUTO_IDS[0] as string;
  let bestAt = Number.POSITIVE_INFINITY;
  for (const id of AUTO_IDS) {
    const m = byId.get(id);
    if (m === undefined) return id;
    if (m.savedAtMs < bestAt) {
      best = id;
      bestAt = m.savedAtMs;
    }
  }
  return best;
}

/** Slots in display order; unknown ids (a future build's) are dropped. */
export function sortSlots(metas: readonly SlotMeta[]): SlotMeta[] {
  return metas
    .filter((m) => ALL_SLOT_IDS.includes(m.id))
    .sort((a, b) => ALL_SLOT_IDS.indexOf(a.id) - ALL_SLOT_IDS.indexOf(b.id));
}

/** Newest autosave time, or null. */
export function lastAutosaveMs(metas: readonly SlotMeta[]): number | null {
  let best: number | null = null;
  for (const m of metas)
    if (m.kind === 'auto' && (best === null || m.savedAtMs > best)) best = m.savedAtMs;
  return best;
}
