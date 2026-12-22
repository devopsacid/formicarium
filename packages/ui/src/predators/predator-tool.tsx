import type { ComponentChildren } from 'preact';
import { t, tt } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';
import { predatorToolState } from './model.ts';
import { predatorUi } from './module.ts';

/** What the tool needs from the page state. */
export function toolStateOf(state: HudState) {
  return predatorToolState({
    predators: state.predators,
    viewLayer: state.viewLayer,
    tick: state.tick,
    nightFraction: state.predatorNightFraction,
  });
}

/**
 * The Predator tool button of the Tools panel and the phone dock. When the tool cannot be used
 * (the switch is off, or the nest view is shown) it stays in the tab order with `aria-disabled`
 * and a pressed attempt shows the reason, so the player is told why instead of meeting a dead
 * control. Nothing is rendered in a world without the switch.
 */
export function PredatorToolButton(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers;
  id: string;
  children?: ComponentChildren;
}) {
  const { state, store, handlers } = props;
  const tool = toolStateOf(state);
  // start fetching the predator chunk as soon as the tool is offered, so the picker is ready
  predatorUi.use(tool.visible);
  if (!tool.visible) return null;
  const reasonText = tool.reason === null ? undefined : t(tool.reason);
  return (
    <button
      type="button"
      id={props.id}
      class="tool-predator"
      aria-pressed={state.tool === 'predator'}
      aria-disabled={tool.disabled ? 'true' : undefined}
      aria-describedby={tool.disabled ? 'predator-reason' : undefined}
      title={reasonText ?? tt('predator.tool.hint')}
      onClick={(e) => {
        releaseFocus(e, handlers);
        if (tool.disabled) store.set({ predatorReasonOpen: !state.predatorReasonOpen });
        else store.set({ tool: 'predator', predatorReasonOpen: false });
      }}
    >
      {t('tools.predator')}
      {props.children}
    </button>
  );
}

/** The reason line under the tool row: shown after a press of the disabled tool. */
export function PredatorReason(props: { state: HudState }) {
  const tool = toolStateOf(props.state);
  const open = tool.visible && tool.disabled && props.state.predatorReasonOpen;
  return (
    <p
      class="predator-reason"
      id="predator-reason"
      role="status"
      hidden={!open}
      // the text stays in the page, so the button's aria-describedby can always read it
    >
      {tool.reason === null ? '' : t(tool.reason)}
    </p>
  );
}

/**
 * The kind picker of the Predator tool, from the lazy chunk. The chunk is already on its way when
 * the tool button showed; until it arrives an empty frame with the same id keeps the place.
 */
export function PredatorPicker(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers;
  compact?: boolean;
}) {
  const mod = predatorUi.use(true);
  if (mod === null)
    return (
      <div
        class="predator-picker"
        id="predator-picker"
        data-compact={props.compact === true}
        aria-busy="true"
      />
    );
  return <mod.PredatorPicker {...props} />;
}
