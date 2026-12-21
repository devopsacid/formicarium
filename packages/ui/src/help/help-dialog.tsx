import { WORK_KEY } from '../blueprint/work-legend-logic.ts';
import { startsWithQueen } from '../world/world-choices.ts';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { SKIP_KEY } from '../time/skip-model.ts';
import { QUICKLOAD_KEY, QUICKSAVE_KEY } from '../saves/saves-store.ts';
import { t, tt, type MessageKey } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { trapTab, type FocusHandlers } from '../release-focus.ts';
import '../world/world.css';

export interface HelpHandlers extends FocusHandlers {
  /** Start the tutorial (the button is only shown when the app has one). */
  onStartTutorial?(): void;
}

/** A key label: a message key for a named key, or the literal key cap. */
type Cap = { key: MessageKey } | { text: string };

const SHORTCUTS: readonly { caps: readonly Cap[]; what: MessageKey }[] = [
  { caps: [{ key: 'help.cap.space' }], what: 'help.key.pause' },
  { caps: [{ key: 'help.cap.arrows' }, { text: 'WASD' }, { text: '+ −' }], what: 'help.key.move' },
  { caps: [{ text: '0' }, { key: 'help.cap.home' }], what: 'help.key.fit' },
  { caps: [{ text: 'Q' }, { text: 'E' }], what: 'help.key.rotate' },
  { caps: [{ text: 'R' }, { text: 'F' }], what: 'help.key.tilt' },
  { caps: [{ text: '1–4' }], what: 'help.key.overlays' },
  { caps: [{ text: 'V' }], what: 'help.key.pan' },
  { caps: [{ text: 'B' }], what: 'help.key.brush' },
  { caps: [{ text: 'I' }], what: 'help.key.inspect' },
  { caps: [{ text: 'P' }], what: 'help.key.blueprint' },
  { caps: [{ text: 'C' }], what: 'help.key.colony' },
  { caps: [{ text: 'N' }], what: 'help.key.nest' },
  { caps: [{ text: '[' }, { text: ']' }], what: 'help.key.rooms' },
  { caps: [{ text: WORK_KEY }], what: 'help.key.workMarks' },
  { caps: [{ text: SKIP_KEY }], what: 'help.key.skip' },
  { caps: [{ text: QUICKSAVE_KEY }, { text: QUICKLOAD_KEY }], what: 'help.key.quick' },
  { caps: [{ key: 'help.cap.esc' }], what: 'help.key.escape' },
  { caps: [{ key: 'help.cap.tab' }], what: 'help.key.tab' },
];

/** Help and keyboard shortcuts: what the game is, how to play, every key. */
export function HelpDialog(props: { state: HudState; store: HudStore; handlers: HelpHandlers }) {
  const { state, store, handlers } = props;
  const open = state.helpOpen;
  const title = useRef<HTMLHeadingElement>(null);
  // Layout effect: focus is inside the dialog before the first paint, so an Escape pressed the
  // moment the dialog is visible reaches its key handler (a passive effect ran after the paint).
  useLayoutEffect(() => {
    if (open) title.current?.focus();
  }, [open]);
  if (!open) return null;
  const queen = startsWithQueen(state.scenario);
  const close = (): void => {
    store.set({ helpOpen: false });
    const opener = document.getElementById('btn-menu');
    if (opener) opener.focus();
    else handlers.onReleaseFocus?.();
  };
  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        class="modal help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        id="help-dialog"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          } else trapTab(e, e.currentTarget as HTMLElement, title.current);
        }}
      >
        <div class="world-head">
          <h2 id="help-title" ref={title} tabIndex={-1}>
            {t('help.title')}
          </h2>
          <button type="button" id="help-close" class="btn-quiet" onClick={close}>
            {t('dialog.close')}
          </button>
        </div>
        <p>{t('intro.what')}</p>
        <ul>
          <li>{queen ? tt('intro.step1.founding') : t('intro.step1')}</li>
          <li>{tt('intro.step2')}</li>
          <li>{tt(queen ? 'intro.step3.founding' : 'intro.step3')}</li>
        </ul>
        {handlers.onStartTutorial && (
          <p>
            <button
              type="button"
              id="help-tutorial"
              class="btn-primary"
              onClick={() => {
                store.set({ helpOpen: false });
                handlers.onStartTutorial?.();
              }}
            >
              {t('intro.tutorial')}
            </button>
          </p>
        )}
        <h3>{t('help.shortcuts')}</h3>
        <dl class="help-keys" id="help-keys">
          {SHORTCUTS.map(({ caps, what }) => (
            <div key={what}>
              <dt>
                {caps.map((cap, i) => (
                  <kbd key={i}>{'key' in cap ? t(cap.key) : cap.text}</kbd>
                ))}
              </dt>
              <dd>{t(what)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
