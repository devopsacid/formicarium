import { PheromoneType } from '@formicarium/protocol';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NestBuildSummary, BlueprintPanel } from '../blueprint/blueprint-panel.tsx';
import type { BlueprintHandlers } from '../blueprint/blueprint-panel.tsx';
import type { BlueprintStore } from '../blueprint/blueprint-store.ts';
import { NestViewPanel } from '../blueprint/nest-view-panel.tsx';
import {
  OVERLAY_TYPES,
  WAR_OVERLAY_TYPES,
  toggleOverlay,
  type HudState,
  type HudStore,
} from '../hud-store.ts';
import { t, tt, type MessageKey } from '../i18n/index.ts';
import {
  PredatorPicker,
  PredatorReason,
  PredatorToolButton,
  toolStateOf,
} from '../predators/predator-tool.tsx';
import {
  BRUSH_TYPES,
  OVERLAY_VAR,
  overlayDescKey,
  overlayExtraKey,
  overlayLabelKey,
} from '../overlay-meta.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';
import { ViewToggle } from '../view-toggle.tsx';
import { CameraButtons, ViewModeToggle, type View3dHandlers } from '../view3d/view3d-controls.tsx';
import './phone.css';

/** Brush size and strength steppers move by these amounts (the sliders of the desktop panel). */
const SIZE_STEP = 1;
const STRENGTH_STEP = 20;
const clampTo = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * A sheet of the phone layout (ux-mobile 2.3): a sticky header with the title and a visible Close
 * at the target size, and a body that scrolls on its own. `side` places it: `bottom` and `full`
 * end at the top of the dock (portrait), `right` is a side sheet in landscape. Which sheet is
 * open, Escape and the Back gesture are decided one level up (`use-sheets.ts`).
 */
export function Sheet(props: {
  id: string;
  side: 'bottom' | 'right' | 'left' | 'full';
  title: string;
  onClose(): void;
  class?: string;
  children: ComponentChildren;
}) {
  const labelId = `${props.id}-title`;
  return (
    <section
      class={`sheet${props.class ? ` ${props.class}` : ''}`}
      id={props.id}
      data-side={props.side}
      data-open="true"
      role="group"
      aria-labelledby={labelId}
    >
      <header class="sheet-head">
        <h2 id={labelId} class="sheet-title">
          {props.title}
        </h2>
        <button type="button" class="btn-quiet sheet-close" onClick={() => props.onClose()}>
          {t('dialog.close')}
        </button>
      </header>
      <div class="sheet-body">{props.children}</div>
    </section>
  );
}

/** Pan, Brush, Inspect (and Blueprint in the nest view): the same store fields as the desktop panel. */
export function ToolSwitch(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers;
  blueprint: boolean;
}) {
  const { state, store, handlers } = props;
  const brush = state.tool === 'brush';
  const inspect = state.tool === 'inspect';
  const plan = state.tool === 'blueprint';
  const hunt = state.tool === 'predator';
  const canBrush = !state.warObserver;
  const inSoilNest = state.viewLayer !== 0 && state.soilReady;
  const pick = (tool: HudState['tool']) => (e: MouseEvent) => {
    releaseFocus(e, handlers);
    store.set({ tool });
  };
  return (
    <div role="group" aria-label={t('tools.group')} class="tool-switch" id="dock-tools">
      <button
        type="button"
        id="dock-tool-pan"
        aria-pressed={!brush && !inspect && !plan && !hunt}
        onClick={pick('pan')}
      >
        {t('tools.pan')}
      </button>
      {canBrush && (
        <button type="button" id="dock-tool-brush" aria-pressed={brush} onClick={pick('brush')}>
          {t('tools.brush')}
        </button>
      )}
      <button
        type="button"
        id="dock-tool-inspect"
        aria-pressed={inspect}
        title={tt('inspect.tool.hint')}
        onClick={pick('inspect')}
      >
        {t('tools.inspect')}
      </button>
      <PredatorToolButton state={state} store={store} handlers={handlers} id="dock-tool-predator" />
      {inSoilNest && props.blueprint && (
        <button
          type="button"
          id="dock-tool-blueprint"
          aria-pressed={plan}
          onClick={pick('blueprint')}
        >
          {t('tools.blueprint')}
        </button>
      )}
    </div>
  );
}

function Stepper(props: {
  id: string;
  value: number;
  downLabel: string;
  upLabel: string;
  onDown(): void;
  onUp(): void;
  min: number;
  max: number;
}) {
  return (
    <div class="stepper" role="group">
      <button
        type="button"
        id={`${props.id}-down`}
        aria-label={props.downLabel}
        disabled={props.value <= props.min}
        onClick={props.onDown}
      >
        −
      </button>
      <output id={`${props.id}-value`} for={`${props.id}-down ${props.id}-up`}>
        {props.value}
      </output>
      <button
        type="button"
        id={`${props.id}-up`}
        aria-label={props.upLabel}
        disabled={props.value >= props.max}
        onClick={props.onUp}
      >
        +
      </button>
    </div>
  );
}

/**
 * What the active tool needs, one strip above the dock's tool row: the brush's pheromone chips,
 * size and strength (with a one-line "Painting: ..." label, so the mode does not rest on colour),
 * or the blueprint modes. Nothing for Pan and Inspect.
 */
export function ToolStrip(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers;
  blueprint?: { store: BlueprintStore; handlers: BlueprintHandlers };
}) {
  const { state, store, handlers } = props;
  const inSoilNest = state.viewLayer !== 0 && state.soilReady;
  if (state.tool === 'blueprint' && inSoilNest && props.blueprint) {
    return (
      <div class="tool-strip" id="tool-strip" data-tool="blueprint">
        <BlueprintPanel
          state={state}
          store={props.blueprint.store}
          handlers={props.blueprint.handlers}
          compact
        />
      </div>
    );
  }
  if (state.tool === 'predator' && !toolStateOf(state).disabled) {
    return (
      <div class="tool-strip" id="tool-strip" data-tool="predator">
        <PredatorPicker state={state} store={store} handlers={handlers} compact />
      </div>
    );
  }
  if (state.predatorReasonOpen && toolStateOf(state).disabled) {
    return (
      <div class="tool-strip" id="tool-strip" data-tool="predator-reason">
        <PredatorReason state={state} />
      </div>
    );
  }
  if (state.tool !== 'brush' || state.warObserver) return null;
  const types = BRUSH_TYPES.filter((b) => b.type !== PheromoneType.Alarm || state.warActive);
  const current = types.find((b) => b.type === state.brushType) ?? types[0];
  return (
    <div class="tool-strip" id="tool-strip" data-tool="brush">
      <p class="brush-mode" id="brush-mode" role="status">
        {current ? t('brush.mode', { type: t(current.key) }) : ''}
      </p>
      <div role="group" aria-label={t('brush.group')} class="brush-chips">
        {types.map(({ type, key, id }) => (
          <button
            type="button"
            id={`brush-${id}`}
            key={id}
            aria-pressed={state.brushType === type}
            onClick={(e) => {
              releaseFocus(e, handlers);
              const overlays = state.overlays.includes(type)
                ? state.overlays
                : toggleOverlay(state.overlays, type);
              store.set({ brushType: type, overlays });
            }}
          >
            <span class="swatch" style={{ background: OVERLAY_VAR[type] ?? '' }} />
            {t(key)}
          </button>
        ))}
      </div>
      <div class="brush-steppers">
        <Stepper
          id="brush-size"
          value={state.brushRadius}
          min={1}
          max={16}
          downLabel={t('brush.sizeDown')}
          upLabel={t('brush.sizeUp')}
          onDown={() => store.set({ brushRadius: clampTo(state.brushRadius - SIZE_STEP, 1, 16) })}
          onUp={() => store.set({ brushRadius: clampTo(state.brushRadius + SIZE_STEP, 1, 16) })}
        />
        <Stepper
          id="brush-strength"
          value={state.brushStrength}
          min={1}
          max={255}
          downLabel={t('brush.strengthDown')}
          upLabel={t('brush.strengthUp')}
          onDown={() =>
            store.set({ brushStrength: clampTo(state.brushStrength - STRENGTH_STEP, 1, 255) })
          }
          onUp={() =>
            store.set({ brushStrength: clampTo(state.brushStrength + STRENGTH_STEP, 1, 255) })
          }
        />
      </div>
    </div>
  );
}

/** The dock's Layers button: opens the Layers sheet. */
export function LayersButton(props: { state: HudState; store: HudStore; handlers: FocusHandlers }) {
  const { state, store, handlers } = props;
  return (
    <button
      type="button"
      id="btn-layers"
      class="layers-button"
      aria-haspopup="dialog"
      aria-expanded={state.layersOpen}
      aria-controls="layers-sheet"
      onClick={(e) => {
        releaseFocus(e, handlers);
        store.set({ layersOpen: !state.layersOpen });
      }}
    >
      {t('layers.button')}
    </button>
  );
}

/**
 * Zoom without a gesture (WCAG 2.5.1): +, -, Fit, Help and, when a nest exists, the surface and
 * nest switch. A column on the right edge above the dock; it wraps into a second column when the
 * free height is short. In the 3D view the rotate and tilt buttons open from "Angle".
 */
export function ZoomStack(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers &
    View3dHandlers & {
      onZoom?(factor: number): void;
      onResetView(): void;
      onToggleView?(): void;
    };
}) {
  const { state, store, handlers } = props;
  // Rotate and tilt are four buttons: on a phone "Angle" swaps them in for +, - and Fit, so the
  // stack stays short and the buttons after them keep their place (ux-mobile, 2026-12 pass).
  const [angleOpen, setAngleOpen] = useState(false);
  const hasCamera = state.view === '3d' && handlers.onRotate !== undefined;
  const angle = angleOpen && hasCamera;
  return (
    <div
      role="group"
      aria-label={t('zoom.group')}
      class="zoom-stack"
      id="zoom-stack"
      data-angle={angle}
    >
      {angle ? (
        <CameraButtons state={state} handlers={handlers} />
      ) : (
        <>
          <button
            type="button"
            id="btn-zoom-in"
            aria-label={t('zoom.in')}
            title={t('zoom.in')}
            onClick={(e) => {
              releaseFocus(e, handlers);
              handlers.onZoom?.(1.5);
            }}
          >
            +
          </button>
          <button
            type="button"
            id="btn-zoom-out"
            aria-label={t('zoom.out')}
            title={t('zoom.out')}
            onClick={(e) => {
              releaseFocus(e, handlers);
              handlers.onZoom?.(1 / 1.5);
            }}
          >
            −
          </button>
          <button
            type="button"
            id="btn-reset-view"
            title={t('view.reset')}
            aria-label={t('view.reset')}
            onClick={(e) => {
              releaseFocus(e, handlers);
              handlers.onResetView();
            }}
          >
            {t('view.resetShort')}
          </button>
        </>
      )}
      <ViewModeToggle state={state} handlers={handlers} />
      {hasCamera && (
        <button
          type="button"
          id="btn-camera"
          class="zoom-angle"
          aria-pressed={angle}
          aria-label={t('view3d.group')}
          title={t('view3d.group')}
          onClick={(e) => {
            releaseFocus(e, handlers);
            setAngleOpen(!angle);
          }}
        >
          {t('view3d.angleShort')}
        </button>
      )}
      <ViewToggle
        state={state}
        onToggle={(e) => {
          releaseFocus(e, handlers);
          handlers.onToggleView?.();
        }}
      />
      <button
        type="button"
        id="btn-help"
        aria-haspopup="dialog"
        aria-expanded={state.helpOpen}
        aria-label={t('view.help')}
        title={t('view.help')}
        onClick={(e) => {
          if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
          store.set({ helpOpen: true });
        }}
      >
        ?
      </button>
    </div>
  );
}

/**
 * The Layers sheet: every overlay as a 48 px toggle row with its description in plain text (it
 * was only a tooltip), the colony switch of a war first, and in the nest view the climate
 * overlay, the soil key and the nest figures.
 */
export function LayersSheet(props: {
  state: HudState;
  store: HudStore;
  side: 'bottom' | 'right';
  handlers: FocusHandlers;
  /** The war's A/B overlay switch, rendered first in a war. */
  warSwitch?: ComponentChildren;
}) {
  const { state, store, handlers } = props;
  const war = state.warActive;
  const inSoilNest = state.viewLayer !== 0 && state.soilReady;
  const close = (): void => store.set({ layersOpen: false });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
      document.getElementById('btn-layers')?.focus();
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  });
  return (
    <div ref={root}>
      <Sheet
        id="layers-sheet"
        side={props.side}
        title={t('layers.title')}
        onClose={() => {
          close();
          document.getElementById('btn-layers')?.focus();
        }}
        class="layers-sheet"
      >
        {props.warSwitch}
        <ul class="layer-list">
          {(war ? WAR_OVERLAY_TYPES : OVERLAY_TYPES).map((type) => (
            <li key={type}>
              <button
                type="button"
                id={`overlay-${type}`}
                class="layer-row"
                aria-pressed={state.overlays.includes(type)}
                aria-describedby={`overlay-desc-${type}`}
                onClick={(e) => {
                  releaseFocus(e, handlers);
                  store.set({ overlays: toggleOverlay(state.overlays, type) });
                }}
              >
                <span class="swatch" style={{ background: OVERLAY_VAR[type] ?? '' }} />
                <span class="layer-text">
                  <span class="layer-name">{t(overlayLabelKey(type, war) as MessageKey)}</span>
                  <span class="layer-desc" id={`overlay-desc-${type}`}>
                    {t(overlayDescKey(type, war) as MessageKey)}
                    {overlayExtraKey(type, state.predators) !== null && (
                      <>
                        {' '}
                        <span class="layer-extra">
                          {t(overlayExtraKey(type, state.predators) as MessageKey)}
                        </span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {inSoilNest && (
          <>
            <NestViewPanel
              state={state}
              store={store}
              touch
              {...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {})}
            />
            <NestBuildSummary nestBuild={state.nestBuild} />
          </>
        )}
      </Sheet>
    </div>
  );
}
