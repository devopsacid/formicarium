import { t } from './i18n/index.ts';
import type { HudState } from './hud-store.ts';

/** Label key of the toggle: it names the view the button leads to. */
export function viewToggleLabel(viewLayer: number): 'view.nest' | 'view.surface' {
  return viewLayer === 0 ? 'view.nest' : 'view.surface';
}

/**
 * Surface / nest switch of the view bar. It is absent for scenarios without a nest (the toys).
 * The `N` key hint is only shown to keyboard users (the kbd rule hides it on coarse pointers). Tab is never a view key: it always moves focus (WCAG 2.1.2).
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
