import { render } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { plural, t, type MessageKey } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import type { HintEngine } from '../hints/engine.ts';
import type { ShownHint } from '../hints/types.ts';
import type { TutorialController, TutorialView } from './controller.ts';
import { placeBubble, type Placement, type Rect } from './placement.ts';
import { STEP_IDS } from './steps.ts';
import type { Anchor } from './types.ts';
import './tutorial.css';

/** Where an anchor is on screen now (viewport px), or null when it cannot be found. */
export interface ResolvedAnchor {
  rect: Rect;
  /** A world point outside the view: `rect` is clamped to the screen edge. */
  offscreen: boolean;
}

export interface AnchorResolver {
  resolve(anchor: Anchor): ResolvedAnchor | null;
  /** Centre the camera on a world anchor (the off-screen pin). */
  goTo(anchor: Anchor): void;
  /** The screen rectangle the bubble may use (HUD insets and safe area taken off). */
  bounds(): Rect;
  /** Rectangles the bubble must stay clear of (tracker aside; the dock, panels). */
  avoid(): Rect[];
  /** Phone placement: a strip above the dock, no arrows. */
  phone(): boolean;
  /** Pixels at the bottom of the screen the strip must clear (dock, tab bar, safe area). */
  bottomInset(): number;
}

export function useController(c: TutorialController): TutorialView {
  const [view, setView] = useState(c.get());
  useEffect(() => {
    setView(c.get());
    return c.subscribe(setView);
  }, [c]);
  return view;
}

function useEngine(e: HintEngine): ShownHint | null {
  const [, force] = useState(0);
  useEffect(() => e.subscribe(() => force((n) => n + 1)), [e]);
  return e.current();
}

const chapterKey = (c: TutorialView['chapter']): MessageKey =>
  c === 'duel' ? 'tutorial.chapter.duel' : 'tutorial.chapter.meadow';

/** Escape hides the visible hint; it never takes focus, so there is no focus to give back. */
function useEscape(active: boolean, onEscape: () => void): void {
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="alertdialog"], #saves-dialog')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onEscape();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [active, onEscape]);
}

function setSpot(el: HTMLElement, r: Rect): void {
  el.style.setProperty('--spot-x', `${Math.round(r.x)}px`);
  el.style.setProperty('--spot-y', `${Math.round(r.y)}px`);
  el.style.setProperty('--spot-w', `${Math.round(r.w)}px`);
  el.style.setProperty('--spot-h', `${Math.round(r.h)}px`);
}

/** The coach mark: a ring (never a backdrop) around the control or world spot being taught. */
export function CoachRing(props: { anchor: Anchor | null; resolver: AnchorResolver }) {
  const { anchor, resolver } = props;
  const ring = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState<ResolvedAnchor | null>(null);
  useEffect(() => {
    if (anchor === null || anchor.kind === 'free') return;
    const place = (): void => {
      const el = ring.current;
      const r = resolver.resolve(anchor);
      if (el === null) return;
      if (r === null) {
        el.hidden = true;
        setOff(null);
        return;
      }
      el.hidden = false;
      setSpot(el, r.rect); // guide.css inflates the ring by 4 px
      el.dataset.offscreen = r.offscreen ? 'true' : 'false';
      setOff((prev) => (r.offscreen || prev !== null ? (r.offscreen ? r : null) : prev));
    };
    place();
    const timer = setInterval(place, 250);
    window.addEventListener('resize', place);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', place);
    };
  }, [anchor, resolver]);
  if (anchor === null || anchor.kind === 'free') return null;
  return (
    <>
      <div class="coach-ring" ref={ring} aria-hidden="true" data-kind={anchor.kind} hidden />
      {off !== null && anchor.kind === 'world' && (
        <button
          type="button"
          class="coach-pin"
          aria-label={t('hint.pin.offscreen', { label: t('hint.label') })}
          ref={(el) => {
            if (el !== null) setSpot(el, off.rect);
          }}
          onClick={() => resolver.goTo(anchor)}
        >
          <span aria-hidden="true">›</span>
        </button>
      )}
    </>
  );
}

interface BubbleProps {
  text: string;
  anchor: Anchor | null;
  resolver: AnchorResolver;
  /** "n / N" step tag of a tutorial hint. */
  tag?: string;
  kind: 'tutorial' | 'tip';
  actions: { id: string; label: string; primary?: boolean; onClick(): void }[];
  onClose(): void;
}

/** The hint bubble (docs/design/ux-direction.md 5.1), placed against its anchor and the HUD. */
export function HintBubble(props: BubbleProps) {
  const { text, anchor, resolver } = props;
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    const compute = (): void => {
      const size = { w: el.offsetWidth, h: el.offsetHeight };
      const r = anchor === null || anchor.kind === 'free' ? null : resolver.resolve(anchor);
      const next = placeBubble({
        anchor: r === null || r.offscreen ? null : r.rect,
        size,
        bounds: resolver.bounds(),
        avoid: resolver.avoid(),
        strip: resolver.phone(),
        bottomInset: resolver.bottomInset(),
      });
      el.style.setProperty('--hint-x', `${Math.round(next.x)}px`);
      el.style.setProperty('--hint-y', `${Math.round(next.y)}px`);
      el.dataset.side = next.side;
      el.dataset.state = 'shown';
      if (anchor !== null && anchor.kind === 'control' && r !== null && !r.offscreen) {
        const a = r.rect;
        el.style.setProperty('--arrow-x', `${Math.round(a.x + a.w / 2 - next.x)}px`);
        el.style.setProperty('--arrow-y', `${Math.round(a.y + a.h / 2 - next.y)}px`);
      }
      setPlace((p) =>
        p !== null && p.x === next.x && p.y === next.y && p.side === next.side ? p : next,
      );
    };
    compute();
    const timer = setInterval(compute, 250);
    window.addEventListener('resize', compute);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(compute);
    ro?.observe(el);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', compute);
      ro?.disconnect();
    };
  }, [anchor, resolver, text]);
  return (
    <div
      class="hint"
      ref={box}
      role="status"
      data-kind={props.kind}
      data-state={place === null ? 'entering' : 'shown'}
      data-side={place?.side ?? 'free'}
    >
      {props.tag !== undefined && <span class="hint-step">{props.tag}</span>}
      <p class="hint-text">{text}</p>
      <div class="hint-actions">
        {props.actions.map((a) => (
          <button
            type="button"
            key={a.id}
            id={a.id}
            class={a.primary === true ? 'btn-primary' : 'btn-quiet'}
            onClick={a.onClick}
          >
            {a.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        class="hint-close"
        id="hint-close"
        aria-label={t('hint.close')}
        onClick={props.onClose}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

function Dots(props: { view: TutorialView }) {
  const { view } = props;
  return (
    <ol class="mission-dots" aria-hidden="true">
      {STEP_IDS.map((id) => {
        const st = view.steps[id];
        const state =
          id === view.step ? 'current' : st === 'done' || st === 'skipped' ? 'done' : 'todo';
        return <li key={id} data-state={state} data-step={id} />;
      })}
    </ol>
  );
}

/** The mission tracker: the persistent goal, always one step at a time. */
export function MissionTracker(props: { c: TutorialController; resolver: AnchorResolver }) {
  useLocale();
  const view = useController(props.c);
  const { c } = props;
  if (!view.active || view.end !== null || view.step === null) return null;
  const state = view.collapsed
    ? 'collapsed'
    : view.atFinal
      ? 'complete'
      : view.phase === 'done'
        ? 'step-complete'
        : 'active';
  const stepText = t('tutorial.tracker.step', { n: view.index, total: view.total });
  const title = view.title === null ? '' : t(view.title);
  return (
    <section class="mission" id="mission" data-state={state} aria-labelledby="mission-title">
      <header class="mission-head">
        <h2 id="mission-title" class="mission-title">
          {t('tutorial.tracker.label')}: {t(chapterKey(view.chapter))}
        </h2>
        <button
          type="button"
          class="btn-quiet mission-toggle"
          id="mission-toggle"
          aria-expanded={!view.collapsed}
          aria-controls="mission-body"
          aria-label={t(view.collapsed ? 'tutorial.tracker.expand' : 'tutorial.tracker.collapse')}
          onClick={() => c.toggleCollapsed()}
        >
          <span aria-hidden="true">{view.collapsed ? '+' : '−'}</span>
        </button>
        <Dots view={view} />
        <p class="mission-count" id="mission-step">
          {stepText}
        </p>
      </header>
      <div id="mission-body" class="mission-body" hidden={view.collapsed}>
        <h3 class="mission-subtitle" id="mission-step-title">
          {title}
        </h3>
        <p class="mission-step" id="mission-goal">
          {view.goal === null ? '' : t(view.goal)}
        </p>
        {view.progress !== null && (
          <p class="mission-progress" id="mission-progress">
            {plural(view.progress.key, view.progress.n)}
          </p>
        )}
        {view.stale && <StaleCard c={c} />}
        <div class="mission-actions">
          {view.atFinal && (
            <>
              <button
                type="button"
                class="btn-primary"
                id="tutorial-to-duel"
                onClick={() => c.toDuel()}
              >
                {t('tutorial.m10.toDuel')}
              </button>
              <button
                type="button"
                class="btn-quiet"
                id="tutorial-finish"
                onClick={() => c.finishMeadow()}
              >
                {t('tutorial.m10.finish')}
              </button>
            </>
          )}
          {view.canNext && (
            <button type="button" class="btn-primary" id="tutorial-next" onClick={() => c.next()}>
              {t('tutorial.action.next')}
            </button>
          )}
          {view.canBack && (
            <button type="button" class="btn-quiet" id="tutorial-back" onClick={() => c.back()}>
              {t('tutorial.action.back')}
            </button>
          )}
          {view.showMe !== null && (
            <button
              type="button"
              class="btn-quiet"
              id="tutorial-show-me"
              onClick={() => c.showMe()}
            >
              {t('tutorial.action.showMe')}
            </button>
          )}
          {view.canSkip && (
            <button type="button" class="btn-quiet" id="tutorial-skip" onClick={() => c.skip()}>
              {t('tutorial.action.skip')}
            </button>
          )}
        </div>
        <footer class="mission-foot">
          <button type="button" class="btn-quiet" id="tutorial-leave" onClick={() => c.askLeave()}>
            {t('tutorial.action.leave')}
          </button>
        </footer>
      </div>
    </section>
  );
}

function StaleCard(props: { c: TutorialController }) {
  return (
    <div class="mission-stale" id="tutorial-stale" role="group" aria-labelledby="stale-title">
      <h4 id="stale-title">{t('tutorial.stale.title')}</h4>
      <p>{t('tutorial.stale.body')}</p>
      <div class="mission-actions">
        <button
          type="button"
          class="btn-primary"
          id="tutorial-stale-restart"
          onClick={() => props.c.staleRestart()}
        >
          {t('tutorial.stale.restart')}
        </button>
        <button
          type="button"
          class="btn-quiet"
          id="tutorial-stale-carry"
          onClick={() => props.c.staleCarryOn()}
        >
          {t('tutorial.stale.carryOn')}
        </button>
      </div>
    </div>
  );
}

/** A small modal with Tab trapped inside; Escape runs `onEscape`. */
function Dialog(props: {
  id: string;
  titleId: string;
  bodyId?: string;
  initial: string;
  onEscape(): void;
  children: preact.ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(`#${props.initial}`)?.focus();
  }, [props.initial]);
  return (
    <div class="modal-backdrop">
      <div
        class="modal tutorial-modal"
        role="alertdialog"
        aria-modal="true"
        id={props.id}
        aria-labelledby={props.titleId}
        {...(props.bodyId === undefined ? {} : { 'aria-describedby': props.bodyId })}
        ref={box}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            props.onEscape();
          } else if (e.key === 'Tab') {
            const buttons = [
              ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button'),
            ];
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        {props.children}
      </div>
    </div>
  );
}

export function LeaveDialog(props: { c: TutorialController; onClosed?: () => void }) {
  useLocale();
  const view = useController(props.c);
  if (!view.leaving) return null;
  const { c } = props;
  return (
    <Dialog
      id="tutorial-leave-dialog"
      titleId="leave-title"
      bodyId="leave-body"
      initial="tutorial-leave-cancel"
      onEscape={() => c.cancelLeave()}
    >
      <h2 id="leave-title">{t('tutorial.leave.title')}</h2>
      <p id="leave-body">{t('tutorial.leave.body')}</p>
      <div class="row">
        <button type="button" id="tutorial-leave-cancel" onClick={() => c.cancelLeave()}>
          {t('tutorial.leave.cancel')}
        </button>
        <button
          type="button"
          id="tutorial-leave-confirm"
          onClick={() => {
            c.confirmLeave();
            props.onClosed?.();
          }}
        >
          {t('tutorial.leave.confirm')}
        </button>
      </div>
    </Dialog>
  );
}

const BODY: Record<string, MessageKey> = {
  win: 'tutorial.end.win',
  loss: 'tutorial.end.loss',
  draw: 'tutorial.end.draw',
  timeout: 'tutorial.end.timeout',
  meadow: 'tutorial.end.meadow',
  skipped: 'tutorial.end.skipped',
};

export function EndScreen(props: { c: TutorialController; onClosed?: () => void }) {
  useLocale();
  const view = useController(props.c);
  const end = view.end;
  if (end === null) return null;
  const { c } = props;
  const close = (): void => {
    c.closeEnd();
    props.onClosed?.();
  };
  const buttons: { id: string; label: MessageKey; onClick(): void }[] = [];
  const war = {
    id: 'tutorial-end-war',
    label: 'tutorial.end.war' as const,
    onClick: () => c.goWorld('war-symmetric'),
  };
  const toy = {
    id: 'tutorial-end-toy',
    label: 'tutorial.end.trailToy' as const,
    onClick: () => c.goWorld('trail-toy'),
  };
  const retry = {
    id: 'tutorial-end-retry',
    label: 'tutorial.end.retryDuel' as const,
    onClick: () => c.retryDuel(),
  };
  if (end.outcome === 'win' || end.outcome === 'skipped') buttons.push(war, toy);
  else if (end.outcome === 'loss' || end.outcome === 'draw') buttons.push(retry, war);
  else if (end.outcome === 'timeout')
    buttons.push(
      { id: 'tutorial-end-watch', label: 'tutorial.end.keepWatching', onClick: close },
      war,
    );
  else buttons.push({ id: 'tutorial-end-later', label: 'tutorial.end.later', onClick: close }, toy);
  buttons.push({ id: 'tutorial-end-close', label: 'tutorial.end.close', onClick: close });
  const learned: MessageKey[] = ['tutorial.end.learned.trail', 'tutorial.end.learned.noEntry'];
  if (end.learnedDuel) learned.push('tutorial.end.learned.alarm');
  return (
    <Dialog
      id="tutorial-end"
      titleId="end-title"
      bodyId="end-body"
      initial={buttons[0]?.id ?? 'tutorial-end-close'}
      onEscape={close}
    >
      <h2 id="end-title" data-outcome={end.outcome}>
        {t(end.outcome === 'meadow' ? 'tutorial.end.titleMeadow' : 'tutorial.end.title')}
      </h2>
      <p id="end-body">{t(BODY[end.outcome] as MessageKey)}</p>
      <h3>{t('tutorial.end.learnedTitle')}</h3>
      <ul id="end-learned">
        {learned.map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ul>
      <p class="end-note">{t('tutorial.end.hintsNote')}</p>
      <div class="row">
        {buttons.map((b) => (
          <button type="button" key={b.id} id={b.id} onClick={b.onClick}>
            {t(b.label)}
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export interface TutorialLayerProps {
  tutorial: TutorialController;
  hints: HintEngine;
  resolver: AnchorResolver;
  onClosed?: () => void;
}

/**
 * Everything the tutorial and the tips draw: the live region, the mission tracker, the hint
 * bubble, the coach ring and the two dialogs. None of it takes focus on its own.
 */
export function TutorialLayer(props: TutorialLayerProps) {
  useLocale();
  const { tutorial, hints, resolver } = props;
  const view = useController(tutorial);
  const tip = useEngine(hints);
  const [announce, setAnnounce] = useState('');
  // one polite message per step change
  useEffect(() => {
    if (!view.active || view.step === null || view.phase === 'done' || view.end !== null) return;
    setAnnounce(
      t('tutorial.tracker.stepAria', {
        n: view.index,
        total: view.total,
        title: view.title === null ? '' : t(view.title),
      }),
    );
  }, [view.step, view.active, view.phase, view.end, view.index, view.total, view.title]);
  useEscape(tip !== null || view.hint !== null, () => {
    if (view.hint !== null) tutorial.dismissHint();
    else hints.hide();
  });
  const tutorialHint = view.active && view.end === null ? view.hint : null;
  const shownTip = tutorialHint === null ? tip : null;
  const coachAnchor =
    tutorialHint !== null ? view.coach : shownTip !== null ? shownTip.anchor : view.coach;
  return (
    <>
      <div class="hint-region" id="hint-region" aria-live="polite" aria-atomic="false">
        <p class="sr-only" id="tutorial-live">
          {announce}
        </p>
        {tutorialHint !== null && (
          <HintBubble
            kind="tutorial"
            resolver={resolver}
            anchor={tutorialHint.anchor}
            tag={`${view.index} / ${view.total}`}
            text={t(tutorialHint.key)}
            actions={[
              ...(tutorialHint.showMe
                ? [
                    {
                      id: 'hint-show-me',
                      label: t('tutorial.action.showMe'),
                      onClick: () => tutorial.showMe(),
                    },
                  ]
                : []),
              {
                id: 'hint-got-it',
                label: t('hint.dismiss'),
                primary: true,
                onClick: () => tutorial.dismissHint(),
              },
              {
                id: 'hint-leave',
                label: t('tutorial.action.leave'),
                onClick: () => tutorial.askLeave(),
              },
            ]}
            onClose={() => tutorial.dismissHint()}
          />
        )}
        {shownTip !== null && (
          <HintBubble
            kind="tip"
            resolver={resolver}
            anchor={shownTip.anchor}
            text={
              shownTip.count === null
                ? t(shownTip.key, shownTip.vars)
                : plural(shownTip.key, shownTip.count, shownTip.vars)
            }
            actions={[
              {
                id: 'hint-got-it',
                label: t('hint.dismiss'),
                primary: true,
                onClick: () => hints.dismiss(),
              },
              {
                id: 'hint-turn-off',
                label: t('hint.turnOff'),
                onClick: () => hints.setEnabled(false),
              },
            ]}
            onClose={() => hints.hide()}
          />
        )}
      </div>
      <CoachRing
        anchor={view.active && view.end === null ? coachAnchor : (shownTip?.anchor ?? null)}
        resolver={resolver}
      />
      <LeaveDialog c={tutorial} {...(props.onClosed ? { onClosed: props.onClosed } : {})} />
      <EndScreen c={tutorial} {...(props.onClosed ? { onClosed: props.onClosed } : {})} />
    </>
  );
}

/** The mission tracker as a HUD slot (`HudExtras.mission`): it docks in `#mission-slot`. */
export function missionSlot(
  c: TutorialController,
  resolver: AnchorResolver,
): () => preact.ComponentChildren {
  return () => <MissionTracker c={c} resolver={resolver} />;
}

/** Mount the tutorial layer into its own root (the page creates it once the client is up). */
export function mountTutorial(root: HTMLElement, props: TutorialLayerProps): () => void {
  render(<TutorialLayer {...props} />, root);
  return () => render(null, root);
}
