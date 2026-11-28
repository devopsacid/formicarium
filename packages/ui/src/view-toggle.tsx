import { t } from './i18n/index.ts';
import type { HudState } from './hud-store.ts';

/** The part of a keyboard event the toggle decision reads. */
export interface KeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
}

/**
 * Tab switches between the surface and the nest, but only when the caller says the canvas has
 * focus and a nest exists, and never with Shift (Shift+Tab keeps moving focus backwards, so the
 * keyboard is never trapped) or with other modifiers.
 */
export function isViewToggleKey(e: KeyLike, nestAvailable: boolean): boolean {
  return (
    nestAvailable &&
    e.key === 'Tab' &&
    !e.shiftKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    e.repeat !== true
  );
}

/** Label key of the toggle: it names the view the button leads to. */
export function viewToggleLabel(viewLayer: number): 'view.nest' | 'view.surface' {
  return viewLayer === 0 ? 'view.nest' : 'view.surface';
}

/**
 * Surface / nest switch of the view bar. It is absent for scenarios without a nest (the toys).
 * The `Tab` hint is only shown to keyboard users (the kbd rule hides it on coarse pointers).
 */
export function ViewToggle(props: {
  state: Pick<HudState, 'nestLayer' | 'viewLayer'>;
  onToggle(e: MouseEvent): void;
}) {
  const { nestLayer, viewLayer } = props.state;
  if (nestLayer === null) return null;
  const inNest = viewLayer !== 0;
  return (
    <button
      type="button"
      id="btn-view-toggle"
      data-layer={viewLayer}
      aria-label={t(inNest ? 'view.toSurface' : 'view.toNest')}
      title={t('view.toggleHint', {
        label: t(inNest ? 'view.toSurface' : 'view.toNest'),
      })}
      onClick={props.onToggle}
    >
      {t(viewToggleLabel(viewLayer))}
      <kbd>N</kbd>
    </button>
  );
}
