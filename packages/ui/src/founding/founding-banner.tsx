import { DeathCause } from '@formicarium/protocol';
import { useEffect, useRef } from 'preact/hooks';
import { worldClock } from '../clock.ts';
import { plural, t, tt, type MessageKey } from '../i18n/index.ts';
import type { HudState, HudStore } from '../hud-store.ts';
import { bannerOf, runEndOf } from './founding-state.ts';
import { GuideNote } from './guide-note.tsx';
import './founding.css';

const KNOWN_CAUSES: ReadonlySet<number> = new Set(Object.values(DeathCause));

export interface FoundingHandlers {
  /** Another world with the same scenario (the page reloads with a new seed). */
  onNewWorld(): void;
  onExportLog(): void;
  onReleaseFocus?(): void;
}

/**
 * The phase banner of the founding story, above the view bar: where the queen is (LANDED to
 * OPEN), what to do while she is waiting for a site, and the field-guide entry of the phase.
 */
export function FoundingBanner(props: {
  state: HudState;
  store: HudStore;
  handlers: FoundingHandlers;
}) {
  const { state, store } = props;
  const banner = bannerOf(state.founding, state.foundingInput);
  if (banner === null) return null;
  const phase = banner.phase;
  const hint =
    banner.canPick && banner.siteChosen
      ? t('founding.siteSent')
      : tt(`founding.hint.${phase}` as MessageKey);
  return (
    <section
      class="founding-banner mission"
      data-state="active"
      id="founding-banner"
      aria-label={t('founding.title')}
      data-phase={phase}
    >
      <div class="founding-head mission-head">
        <h2 id="founding-state" class="mission-title" data-value={phase}>
          {t(`founding.state.${phase}` as MessageKey)}
        </h2>
        {phase === 4 && state.foundingInput.panel !== null && (
          <span class="founding-count" id="founding-nanitics">
            {plural('founding.nanitics', banner.nanitics)}
          </span>
        )}
        {phase === 5 && (
          <button
            type="button"
            id="founding-dismiss"
            onClick={() => {
              store.set({ founding: { ...state.founding, openDismissed: true } });
              props.handlers.onReleaseFocus?.();
            }}
          >
            {t('founding.dismiss')}
          </button>
        )}
      </div>
      <p id="founding-hint" role="status">
        {hint}
      </p>
      {banner.guide !== null && <GuideNote id={banner.guide} />}
    </section>
  );
}

/**
 * Run-end screen: shown when the colony has no queen, workers or brood left. The sim keeps
 * ticking, so "Keep watching" closes it; a new world is one click away.
 */
export function RunEndDialog(props: {
  state: HudState;
  store: HudStore;
  handlers: FoundingHandlers;
}) {
  const { state, store } = props;
  const end = runEndOf(state.founding, state.foundingInput);
  const first = useRef<HTMLButtonElement>(null);
  const open = end !== null;
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open]);
  if (end === null) return null;
  const cause = KNOWN_CAUSES.has(end.cause) ? end.cause : DeathCause.NONE;
  const days = Math.max(0, worldClock(state.tick).day - 1);
  const close = (): void => {
    store.set({ founding: { ...state.founding, endedDismissed: true } });
    props.handlers.onReleaseFocus?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const buttons = [
        ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
      ];
      const firstB = buttons[0];
      const last = buttons[buttons.length - 1];
      if (e.shiftKey && document.activeElement === firstB) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        firstB?.focus();
      }
    }
  };
  return (
    <div class="modal-backdrop">
      <div
        class="modal run-end"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="runend-title"
        aria-describedby="runend-body"
        id="run-end"
        data-cause={cause}
        data-founding={end.founding}
        onKeyDown={onKey}
      >
        <h2 id="runend-title">{t('runend.title')}</h2>
        <p id="runend-body">{t(end.founding ? 'runend.body.founding' : 'runend.body')}</p>
        <p id="runend-cause" data-value={cause}>
          {t('runend.cause', { cause: t(`colony.cause.${cause}` as MessageKey) })}
        </p>
        <p id="runend-days" data-value={days}>
          {t('runend.tick', { days })}
        </p>
        <GuideNote id="foundingQueen" />
        <div class="row">
          <button
            type="button"
            id="runend-new"
            class="btn-primary"
            ref={first}
            onClick={() => props.handlers.onNewWorld()}
          >
            {t('runend.new')}
          </button>
          <button type="button" id="runend-export" onClick={() => props.handlers.onExportLog()}>
            {t('log.export')}
          </button>
          <button type="button" id="runend-keep" class="btn-quiet" onClick={close}>
            {t('runend.keep')}
          </button>
        </div>
      </div>
    </div>
  );
}
