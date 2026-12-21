import { useLayoutEffect, useRef } from 'preact/hooks';
import { formatNumber, t } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { focusableIn, type FocusHandlers } from '../release-focus.ts';
import { LanguageSwitch } from './language-switch.tsx';
import { ThemeSwitch } from '../theme/theme-switch.tsx';
import { UI_SCALES } from './ui-scale.ts';
import type { QualityId, ViewMode } from '../view3d/view3d-settings.ts';
import { QUALITIES, VIEW_MODES } from '../view3d/view3d-settings.ts';
import { useBand } from '../layout/band.ts';
import { Sheet } from '../layout/phone.tsx';
import './menu.css';

/** What the menu asks of the app. */
export interface MenuHandlers extends FocusHandlers {
  /** Open the saves dialog (the app refreshes the list). */
  onOpenSaves?(): void;
  /** The UI scale changed (the app sets `--ui-scale` and remembers it). */
  onUiScale?(percent: number): void;
  /** Tutorial entries (docs/design/tutorial-and-hints.md 3.5) and the tips switch. */
  onStartTutorial?(): void;
  onContinueTutorial?(): void;
  onRestartTutorial?(): void;
  onTips?(on: boolean): void;
  onTipsReset?(): void;
  /** The 3D quality preset changed (the app applies it to the 3D view and remembers it). */
  onQuality?(quality: QualityId): void;
  /** The player picked the 3D or 2D view in the settings (the app switches and remembers it). */
  onView?(view: ViewMode): void;
}

/**
 * The top bar's "..." menu: a disclosure button and a panel of plain buttons (no `role="menu"`,
 * so each control keeps its own semantics). Escape closes it and returns focus to the button;
 * Up, Down, Home and End move between the controls; a click or focus outside closes it.
 * Items: Saves, World, Language, Theme (a slot), Interface size, Help, Developer panel.
 */
export function AppMenu(props: { state: HudState; store: HudStore; handlers: MenuHandlers }) {
  const { state, store, handlers } = props;
  const open = state.menuOpen;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const viaKeyboard = useRef(false);
  const band = useBand();

  const close = (refocus: boolean): void => {
    store.set({ menuOpen: false });
    if (refocus) button.current?.focus();
  };
  // an action that opens a dialog: the menu closes first, the dialog takes focus
  const act = (patch: Partial<HudState>, extra?: () => void): void => {
    store.set({ menuOpen: false, ...patch });
    extra?.();
  };

  // A layout effect: the outside-click listener must be attached when the panel first shows. A
  // passive effect runs after paint, so on a loaded machine a click right after the panel appeared
  // (WebKit CI) came before the listener and left the menu open.
  useLayoutEffect(() => {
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

  const menuItems = (
    <>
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
      <hr class="menu-sep" />
      <div class="menu-row">
        <LanguageSwitch keepFocus />
      </div>
      <div class="menu-row menu-theme">
        <ThemeSwitch />
      </div>
      <div class="menu-row">
        <div class="seg" role="group" aria-labelledby="menu-scale-label">
          <span id="menu-scale-label" class="seg-label">
            {t('menu.scale')}
          </span>
          <span class="seg-buttons">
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
          </span>
        </div>
      </div>
      {handlers.onView && state.view3d !== 'unavailable' && (
        <div class="menu-row" id="view-setting">
          <div class="seg" role="group" aria-labelledby="menu-view-label">
            <span id="menu-view-label" class="seg-label">
              {t('view3d.setting')}
            </span>
            <span class="seg-buttons">
              {VIEW_MODES.map((v) => (
                <button
                  type="button"
                  key={v}
                  id={`menu-view-${v}`}
                  aria-pressed={state.view === v}
                  disabled={state.view3d === 'loading'}
                  onClick={() => handlers.onView?.(v)}
                >
                  {t(`view3d.setting.${v}`)}
                </button>
              ))}
            </span>
          </div>
        </div>
      )}
      {handlers.onQuality && state.view3d !== 'unavailable' && (
        <div class="menu-row" id="quality-setting">
          <div class="seg" role="group" aria-labelledby="menu-quality-label">
            <span id="menu-quality-label" class="seg-label">
              {t('view3d.quality')}
            </span>
            <span class="seg-buttons">
              {QUALITIES.map((q) => (
                <button
                  type="button"
                  key={q}
                  id={`menu-quality-${q}`}
                  aria-pressed={state.quality === q}
                  onClick={() => {
                    store.set({ quality: q });
                    handlers.onQuality?.(q);
                  }}
                >
                  {t(`view3d.quality.${q}`)}
                </button>
              ))}
            </span>
          </div>
        </div>
      )}
      {handlers.onStartTutorial && (
        <div class="menu-row" id="tutorial-menu">
          {state.tutorialStatus === 'never' || state.tutorialStatus === 'done' ? (
            <button
              type="button"
              id="btn-tutorial-start"
              class="menu-item"
              onClick={() => act({}, () => handlers.onStartTutorial?.())}
            >
              {t('tutorial.menu.start')}
            </button>
          ) : (
            <>
              <button
                type="button"
                id="btn-tutorial-continue"
                class="menu-item"
                onClick={() =>
                  act({}, () => (handlers.onContinueTutorial ?? handlers.onStartTutorial)?.())
                }
              >
                {t('tutorial.menu.continue')}
              </button>
              <button
                type="button"
                id="btn-tutorial-restart"
                class="menu-item"
                onClick={() =>
                  act({}, () => (handlers.onRestartTutorial ?? handlers.onStartTutorial)?.())
                }
              >
                {t('tutorial.menu.restart')}
              </button>
            </>
          )}
        </div>
      )}
      {handlers.onTips && (
        <div class="menu-row" id="tips-setting">
          <label>
            <input
              type="checkbox"
              id="tips-toggle"
              checked={state.tipsOn}
              onChange={(e) => handlers.onTips?.(e.currentTarget.checked)}
            />{' '}
            {t('hint.settings.toggle')}
          </label>
          <button
            type="button"
            id="tips-reset"
            class="menu-item"
            onClick={() => handlers.onTipsReset?.()}
          >
            {t('hint.settings.reset')}
          </button>
        </div>
      )}
      <hr class="menu-sep" />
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
    </>
  );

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
      {open && band === 'D' && (
        <div class="app-menu-panel" id="app-menu-panel" role="group" aria-label={t('menu.title')}>
          {menuItems}
        </div>
      )}
      {open && band !== 'D' && (
        <Sheet
          id="app-menu-panel"
          side={band === 'L' ? 'right' : 'bottom'}
          title={t('menu.label')}
          onClose={() => close(true)}
          class="app-menu-sheet"
        >
          <div class="app-menu-items">{menuItems}</div>
        </Sheet>
      )}
    </div>
  );
}
