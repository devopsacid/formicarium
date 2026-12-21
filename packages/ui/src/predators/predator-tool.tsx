import type { ComponentChildren } from 'preact';
import { t, tt, type MessageKey } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';
import { PLACE_KINDS, kindDef, predatorToolState } from './model.ts';

/** What the tool needs from the page state. */
export function toolStateOf(state: HudState) {
  return predatorToolState({
    predators: state.predators,
    viewLayer: state.viewLayer,
    tick: state.predatorTick,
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
 * The kind picker of the Predator tool: one pressed button per kind, the "Letting loose" status
 * line and the hint. The bird says why it is unavailable at night (`aria-disabled`, the reason
 * in its title and in the hint), and a pressed night bird keeps the previous kind.
 */
export function PredatorPicker(props: {
  state: HudState;
  store: HudStore;
  handlers: FocusHandlers;
  /** Larger touch targets and the status line the phone strip has. */
  compact?: boolean;
}) {
  const { state, store, handlers } = props;
  const tool = toolStateOf(state);
  const picked = kindDef(state.predatorKind) ?? PLACE_KINDS[0];
  const pickedReason = picked === undefined ? undefined : tool.kindDisabled[picked.kind];
  return (
    <div class="predator-picker" id="predator-picker" data-compact={props.compact === true}>
      <p class="predator-mode" id="predator-mode" role="status">
        {picked === undefined ? '' : t('predator.tool.mode', { kind: t(picked.name) })}
      </p>
      <div role="group" aria-label={t('predator.tool.group')} class="predator-kinds">
        {PLACE_KINDS.map((k) => {
          const why: MessageKey | undefined = tool.kindDisabled[k.kind];
          return (
            <button
              type="button"
              key={k.id}
              id={`predator-kind-${k.id}`}
              aria-pressed={state.predatorKind === k.kind}
              aria-disabled={why === undefined ? undefined : 'true'}
              title={why === undefined ? undefined : t(why)}
              onClick={(e) => {
                releaseFocus(e, handlers);
                if (why === undefined) store.set({ predatorKind: k.kind });
              }}
            >
              {t(k.name)}
            </button>
          );
        })}
      </div>
      <p class="predator-hint" id="predator-hint">
        {pickedReason === undefined ? tt('predator.tool.hint') : t(pickedReason)}
      </p>
    </div>
  );
}
