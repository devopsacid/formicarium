import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { formatNumber, t } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { focusableIn, type FocusHandlers } from '../release-focus.ts';
import { LanguageSwitch } from './language-switch.tsx';
import { UI_SCALES } from './ui-scale.ts';
import './menu.css';

/** What the menu asks of the app. */
export interface MenuHandlers extends FocusHandlers {
  /** Open the saves dialog (the app refreshes the list). */
  onOpenSaves?(): void;
  /** The UI scale changed (the app sets `--ui-scale` and remembers it). */
  onUiScale?(percent: number): void;
}

/**
 * The top bar's "..." menu: a disclosure button and a panel of plain buttons (no `role="menu"`,
 * so each control keeps its own semantics). Escape closes it and returns focus to the button;
 * Up, Down, Home and End move between the controls; a click or focus outside closes it.
 * Items: Saves, World, Language, Theme (a slot), Interface size, Help, Developer panel.
 */
export function AppMenu(props: {
  state: HudState;
  store: HudStore;
  handlers: MenuHandlers;
  /** The theme switch (UX-S1's component) shown as a row of the menu. */
  themeToggle?: () => ComponentChildren;
}) {
  const { state, store, handlers } = props;
  const open = state.menuOpen;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const viaKeyboard = useRef(false);

  const close = (refocus: boolean): void => {
    store.set({ menuOpen: false });
    if (refocus) button.current?.focus();
  };
  // an action that opens a dialog: the menu closes first, the dialog takes focus
  const act = (patch: Partial<HudState>, extra?: () => void): void => {
    store.set({ menuOpen: false, ...patch });
    extra?.();
  };

  useEffect(() => {
    if (!open) return undefined;
    if (viaKeyboard.current) {
      const panel = root.current?.querySelector<HTMLElement>('.app-menu-panel');
      if (panel) focusableIn(panel)[0]?.focus();
    }
    const onDown = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) store.set({ menuOpen: false });
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, store]);

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    const panel = root.current?.querySelector<HTMLElement>('.app-menu-panel');
    if (!panel || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = focusableIn(panel);
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === 'ArrowDown') next = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') next = at <= 0 ? items.length - 1 : at - 1;
    else next = e.key === 'Home' ? 0 : items.length - 1;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <div
      class="app-menu"
      ref={root}
      onKeyDown={open ? onKey : undefined}
      onFocusOut={(e) => {
        const to = e.relatedTarget as Node | null;
        if (open && to !== null && !root.current?.contains(to)) store.set({ menuOpen: false });
      }}
    >
      <button
        type="button"
        id="btn-menu"
        ref={button}
        class="app-menu-button"
        aria-expanded={open}
        aria-controls="app-menu-panel"
        aria-label={t('menu.title')}
        title={t('menu.title')}
        onClick={(e) => {
          viaKeyboard.current = e.detail === 0;
          store.set({ menuOpen: !open });
        }}
      >
        <span aria-hidden="true">⋯</span>
        <span class="app-menu-label">{t('menu.label')}</span>
      </button>
      {open && (
        <div class="app-menu-panel" id="app-menu-panel" role="group" aria-label={t('menu.title')}>
          <button
            type="button"
            id="menu-saves"
            class="menu-item"
            aria-haspopup="dialog"
            onClick={() => act({}, () => handlers.onOpenSaves?.())}
          >
            {t('saves.open')}
          </button>
          <button
            type="button"
            id="menu-world"
            class="menu-item"
            aria-haspopup="dialog"
            onClick={() => act({ worldOpen: true })}
          >
            {t('world.menu')}
          </button>
          <div class="menu-row">
            <LanguageSwitch keepFocus />
          </div>
          {props.themeToggle && <div class="menu-row menu-theme">{props.themeToggle()}</div>}
          <div class="menu-row" role="group" aria-labelledby="menu-scale-label">
            <span id="menu-scale-label" class="menu-row-label">
              {t('menu.scale')}
            </span>
            <div class="menu-scales">
              {UI_SCALES.map((percent) => (
                <button
                  type="button"
                  key={percent}
                  id={`menu-scale-${percent}`}
                  aria-pressed={state.uiScale === percent}
                  onClick={() => {
                    store.set({ uiScale: percent });
                    handlers.onUiScale?.(percent);
                  }}
                >
                  {t('num.percent', { n: formatNumber(percent) })}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            id="menu-help"
            class="menu-item"
            aria-haspopup="dialog"
            onClick={() => act({ helpOpen: true })}
          >
            {t('menu.help')}
          </button>
          <button
            type="button"
            id="menu-developer"
            class="menu-item"
            aria-pressed={state.developerPanel}
            onClick={() =>
              store.set({
                developerPanel: !state.developerPanel,
                ...(state.developerPanel ? {} : { debugOpen: true }),
              })
            }
          >
            {t('menu.developer')}
          </button>
        </div>
      )}
    </div>
  );
}
