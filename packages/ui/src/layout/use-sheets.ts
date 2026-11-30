import { useEffect, useRef } from 'preact/hooks';
import type { HudState, HudStore } from '../hud-store.ts';
import {
  NONE_OPEN,
  OPENER_ID,
  openIds,
  toClose,
  winner,
  type OpenSet,
  type SheetId,
} from './sheets.ts';

interface OpenStore {
  get(): { open: boolean };
  set(patch: { open: boolean }): void;
}

/**
 * Phone layout: one sheet or drill-in at a time, and the Back gesture closes it.
 *
 * - When a second sheet opens, the one opened last stays and the others close.
 * - While any sheet is open one history entry is pushed; a `popstate` (Back) closes the open
 *   sheet and gives focus back to its opener. Closing with the button pops the entry again.
 */
export function useSheets(
  state: Pick<HudState, 'menuOpen' | 'layersOpen'>,
  store: HudStore,
  stores: { colony?: OpenStore | undefined; war?: OpenStore | undefined },
  phone: boolean,
  colonyOpen: boolean,
  warOpen: boolean,
): void {
  const open: OpenSet = {
    menu: state.menuOpen,
    layers: state.layersOpen,
    colony: phone && colonyOpen,
    war: phone && warOpen,
  };
  const prev = useRef<OpenSet>(NONE_OPEN);
  const pushed = useRef(false);
  const ignorePop = useRef(false);
  const lastOpen = useRef<SheetId | null>(null);

  const closeAll = (): void => {
    store.set({ menuOpen: false, layersOpen: false });
    stores.colony?.set({ open: false });
    stores.war?.set({ open: false });
  };

  // exclusivity
  useEffect(() => {
    if (!phone) {
      prev.current = open;
      return;
    }
    const keep = winner(prev.current, open);
    const extra = toClose(open, keep);
    prev.current = { ...open };
    if (keep !== null) lastOpen.current = keep;
    if (extra.length === 0) return;
    const next = { ...open };
    for (const id of extra) {
      next[id] = false;
      if (id === 'menu') store.set({ menuOpen: false });
      else if (id === 'layers') store.set({ layersOpen: false });
      else if (id === 'colony') stores.colony?.set({ open: false });
      else stores.war?.set({ open: false });
    }
    prev.current = next;
  });

  const any = phone && openIds(open).length > 0;

  // history: one entry for "a sheet is open"
  useEffect(() => {
    if (any && !pushed.current) {
      history.pushState({ fmSheet: true }, '');
      pushed.current = true;
    } else if (!any && pushed.current) {
      pushed.current = false;
      if ((history.state as { fmSheet?: boolean } | null)?.fmSheet) {
        ignorePop.current = true;
        history.back();
      }
    }
  }, [any]);

  // Escape closes the open sheet wherever focus is (a tap leaves it on the canvas)
  useEffect(() => {
    if (!any) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      e.preventDefault();
      e.stopPropagation();
      const opener = lastOpen.current === null ? null : OPENER_ID[lastOpen.current];
      closeAll();
      if (opener !== null) requestAnimationFrame(() => document.getElementById(opener)?.focus());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  useEffect(() => {
    const onPop = (): void => {
      if (ignorePop.current) {
        ignorePop.current = false;
        return;
      }
      if (!pushed.current) return;
      pushed.current = false;
      const opener = lastOpen.current === null ? null : OPENER_ID[lastOpen.current];
      closeAll();
      if (opener !== null) requestAnimationFrame(() => document.getElementById(opener)?.focus());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
}
