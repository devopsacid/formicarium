import type { TimeHandlers } from '../hud.tsx';
import type { HudState } from '../hud-store.ts';
import { t } from '../i18n/index.ts';
import { releaseFocus } from '../release-focus.ts';
import { SKIP_KEY, skipBlock, skipBlockText, skipElapsed, skipStopText } from './skip-model.ts';
import './skip.css';

/** The skip-forward icon: a bar after a triangle, drawn with the text colour. */
function SkipIcon() {
  return (
    <svg class="skip-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 2.5v11l8-5.5z" fill="currentColor" />
      <rect x="11.5" y="2.5" width="2" height="11" fill="currentColor" />
    </svg>
  );
}

/**
 * "Skip to the next event" (protocol 8), the last button of the time group. It stays focusable
 * when it cannot start (`aria-disabled`, not `disabled`): the reason is its description and a
 * click shows the reason in the note. While a skip runs it is pressed and a click stops it.
 */
export function SkipButton(props: { state: HudState; handlers: TimeHandlers }) {
  const { state, handlers } = props;
  const block = skipBlock(state);
  const blocked = block !== null && !state.skipping;
  const key = { key: SKIP_KEY };
  return (
    <button
      type="button"
      id="btn-skip"
      class="btn-skip"
      aria-pressed={state.skipping}
      aria-disabled={blocked}
      aria-describedby={blocked ? 'skip-block-desc' : undefined}
      title={
        blocked ? skipBlockText(block) : t(state.skipping ? 'skip.cancelTitle' : 'skip.title', key)
      }
      aria-label={t(state.skipping ? 'skip.cancelTitle' : 'skip.title', key)}
      onClick={(e) => {
        releaseFocus(e, handlers);
        if (state.skipping) handlers.onSkip?.(false);
        else if (block !== null) handlers.onSkipBlocked?.(block);
        else handlers.onSkip?.(true);
      }}
    >
      <SkipIcon />
      <span class="skip-label">{t(state.skipping ? 'skip.running' : 'skip.button')}</span>
      {blocked && (
        <span id="skip-block-desc" class="sr-only">
          {skipBlockText(block)}
        </span>
      )}
    </button>
  );
}

/**
 * What the skip is doing and why it stopped: a polite live region that is always in the page, so
 * its changes are announced. While skipping it shows the game time passed; afterwards the event
 * the skip stopped at, until the page clears it.
 */
export function SkipNote(props: { state: HudState }) {
  const { state } = props;
  const stopped =
    state.skipNotice === null
      ? null
      : skipStopText(state.skipNotice.event, state.skipNotice.detail);
  const text = state.skipping
    ? t('skip.progress', { elapsed: skipElapsed(state.tick - state.skipFromTick) })
    : stopped;
  return (
    <div
      class="skip-note"
      id="skip-note"
      role="status"
      aria-live="polite"
      data-state={state.skipping ? 'running' : stopped === null ? 'idle' : 'stopped'}
      hidden={text === null}
    >
      {text}
    </div>
  );
}

/**
 * A phone in landscape has no room in the time row: the note and the button float together above
 * the dock, at the right.
 */
export function SkipChip(props: { state: HudState; handlers: TimeHandlers }) {
  return (
    <div class="skip-chip">
      <SkipNote state={props.state} />
      <SkipButton state={props.state} handlers={props.handlers} />
    </div>
  );
}
