/**
 * Which sheet is open (ux-mobile 2.3): the Menu, the Layers sheet and the Colony and War
 * drill-ins are exclusive. Pure helpers, so the rule is unit-tested without a DOM.
 */
export type SheetId = 'menu' | 'layers' | 'colony' | 'war';

export type OpenSet = Readonly<Record<SheetId, boolean>>;

export const SHEET_IDS: readonly SheetId[] = ['menu', 'layers', 'colony', 'war'];

export const NONE_OPEN: OpenSet = { menu: false, layers: false, colony: false, war: false };

export const openIds = (open: OpenSet): SheetId[] => SHEET_IDS.filter((id) => open[id]);

/**
 * The sheet that stays open when the open set changed from `prev` to `next`: the one that was
 * just opened wins (the last in `SHEET_IDS` order if several opened at once), otherwise the one
 * that was already open. Null when nothing is open.
 */
export function winner(prev: OpenSet, next: OpenSet): SheetId | null {
  const now = openIds(next);
  if (now.length === 0) return null;
  const fresh = now.filter((id) => !prev[id]);
  return (fresh.length > 0 ? fresh[fresh.length - 1] : now[now.length - 1]) ?? null;
}

/** The sheets that must close so that only `keep` stays open. */
export function toClose(next: OpenSet, keep: SheetId | null): SheetId[] {
  return openIds(next).filter((id) => id !== keep);
}

/** Id of the button that opens each sheet, to give focus back when it closes. */
export const OPENER_ID: Readonly<Record<SheetId, string>> = {
  menu: 'btn-menu',
  layers: 'btn-layers',
  colony: 'hud-status',
  war: 'hud-status',
};
