import { t, tt, type MessageKey } from '../i18n/index.ts';
import type { HudStore, HudState } from '../hud-store.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';
import { PLACE_KINDS, kindDef } from './model.ts';
import { toolStateOf } from './predator-tool.tsx';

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
