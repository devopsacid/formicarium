import { t } from '../i18n/index.ts';
import type { HudState } from '../hud-store.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';
import type { ViewMode } from './view3d-settings.ts';
import './view3d.css';

/** What the 3D controls ask of the app. */
export interface View3dHandlers extends FocusHandlers {
  /** The player picked a view; the app loads the 3D chunk on first use and reports back in the store. */
  onView?(view: ViewMode): void;
  /** `dir` -1 turns counter-clockwise, +1 clockwise. */
  onRotate?(dir: -1 | 1): void;
  /** `dir` +1 looks more from above, -1 lower toward the horizon. */
  onTilt?(dir: -1 | 1): void;
}

/**
 * The 2D / 3D switch of the view controls: one button that names the view it shows
 * (`aria-pressed` while 3D is on). While the chunk loads it is busy; where WebGL is missing the
 * app marks it unavailable and a click says why (a toast), so the control is never a dead end.
 * Rendered as a direct child of the controls' container so the phone stack styles it like its
 * neighbours.
 */
export function ViewModeToggle(props: {
  state: Pick<HudState, 'view' | 'view3d'>;
  handlers: View3dHandlers;
}) {
  const { state, handlers } = props;
  if (handlers.onView === undefined) return null;
  const on = state.view === '3d';
  return (
    <button
      type="button"
      id="btn-view-3d"
      class="view3d-toggle"
      aria-pressed={on}
      aria-busy={state.view3d === 'loading'}
      data-view={state.view}
      data-state={state.view3d}
      aria-label={t('view3d.toggle')}
      title={t(on ? 'view3d.toggleOn' : 'view3d.toggleOff')}
      onClick={(e) => {
        releaseFocus(e, handlers);
        handlers.onView?.(on ? '2d' : '3d');
      }}
    >
      {t('view3d.short')}
    </button>
  );
}

const CAMERA_BUTTONS = [
  { id: 'btn-rotate-left', key: 'view3d.rotateLeft', glyph: '↺', act: 'rotate', dir: -1 },
  { id: 'btn-rotate-right', key: 'view3d.rotateRight', glyph: '↻', act: 'rotate', dir: 1 },
  { id: 'btn-tilt-up', key: 'view3d.tiltUp', glyph: '⤒', act: 'tilt', dir: 1 },
  { id: 'btn-tilt-down', key: 'view3d.tiltDown', glyph: '⤓', act: 'tilt', dir: -1 },
] as const;

/**
 * Rotate and tilt as buttons (WCAG 2.5.1: the twist and tilt gestures need a visible
 * alternative; keys Q E R F do the same). Shown only while the 3D view is on. Direct children
 * of the container, like the toggle.
 */
export function CameraButtons(props: { state: Pick<HudState, 'view'>; handlers: View3dHandlers }) {
  const { state, handlers } = props;
  if (state.view !== '3d' || handlers.onRotate === undefined) return null;
  return (
    <>
      {CAMERA_BUTTONS.map((b) => (
        <button
          type="button"
          key={b.id}
          id={b.id}
          class="view3d-camera"
          aria-label={t(b.key)}
          title={t(b.key)}
          onClick={(e) => {
            releaseFocus(e, handlers);
            if (b.act === 'rotate') handlers.onRotate?.(b.dir);
            else handlers.onTilt?.(b.dir);
          }}
        >
          <span aria-hidden="true">{b.glyph}</span>
        </button>
      ))}
    </>
  );
}
