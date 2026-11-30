import { PHASE_NAMES, PheromoneType, type SpeedLevel } from '@formicarium/protocol';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatClock, worldClock } from './clock.ts';
import { formatNumber, plural, t, type MessageKey } from './i18n/index.ts';
import { useLocale } from './i18n/use-locale.ts';
import { scaleBar, scaleLabel } from './scale-bar.ts';
import { ColonyDrawer } from './panel/colony-panel.tsx';
import type { ColonyStore } from './panel/colony-store.ts';
import { AppMenu, type MenuHandlers } from './menu/app-menu.tsx';
import { HelpDialog } from './help/help-dialog.tsx';
import { WorldDialog } from './world/world-dialog.tsx';
import { releaseFocus, type FocusHandlers } from './release-focus.ts';
import type { PolicyHandlers } from './policy/policy-panel.tsx';
import { InspectCard, type InspectHandlers } from './inspect/inspect-card.tsx';
import {
  BlueprintBar,
  BlueprintPanel,
  type BlueprintHandlers,
} from './blueprint/blueprint-panel.tsx';
import type { BlueprintStore } from './blueprint/blueprint-store.ts';
import { NestViewPanel } from './blueprint/nest-view-panel.tsx';
import { FoundingBanner, RunEndDialog } from './founding/founding-banner.tsx';
import type { InspectStore } from './inspect/inspect-store.ts';
import {
  FATAL_PROBLEMS,
  OVERLAY_TYPES,
  WAR_OVERLAY_TYPES,
  toggleOverlay,
  type BrushType,
  type HudState,
  type HudStore,
  type NewWorldChoice,
} from './hud-store.ts';
import { aliveSummary } from './war/war-format.ts';
import { ViewToggle } from './view-toggle.tsx';
import { WarBanner, WarDrawer, WarNotice, WarOverlayColony } from './war/war-panel.tsx';
import type { WarStore } from './war/war-store.ts';

export interface TimeHandlers extends FocusHandlers {
  onPause(paused: boolean): void;
  onSpeed(level: SpeedLevel): void;
}

export interface HudHandlers extends TimeHandlers, MenuHandlers {
  /** Download the input log of the run (FLG1). */
  onExportLog(): void;
  /** Start another world (the page reloads with the choice in its URL). */
  onNewWorld(choice: NewWorldChoice): void;
  /** Fit the whole world in the view. */
  onResetView(): void;
  /** Switch between the surface and the nest view (the button is shown when a nest exists). */
  onToggleView?(): void;
  /** The intro card was dismissed (the page remembers it). */
  onDismissIntro(): void;
  /** Tutorial entries of the menu: continue and start again (the intro card and the Help dialog use `onStartTutorial`). */
  onContinueTutorial?(): void;
  onRestartTutorial?(): void;
  /** Tips switch and "show all tips again" of the Tools panel. */
  onTips?(on: boolean): void;
  onTipsReset?(): void;
  /** Tutorial mode: the war banner's one Continue button (opens the end screen). */
  onTutorialContinue?(): void;
  onReload(): void;
  /**
   * Start the tutorial (the welcome card and the help dialog offer it only when this is set).
   * The tutorial lane wires it.
   */
  onStartTutorial?(): void;
}

const SPEED_KEYS: readonly { level: SpeedLevel; key: MessageKey }[] = [
  { level: 1, key: 'time.speed1' },
  { level: 3, key: 'time.speed3' },
  { level: 10, key: 'time.speed10' },
];

const OVERLAY_LABEL: Record<number, MessageKey> = {
  [PheromoneType.FoodTrail]: 'overlay.food',
  [PheromoneType.Home]: 'overlay.home',
  [PheromoneType.NoEntry]: 'overlay.noEntry',
  [PheromoneType.Alarm]: 'overlay.alarm',
};
const OVERLAY_DESC: Record<number, MessageKey> = {
  [PheromoneType.FoodTrail]: 'overlay.food.desc',
  [PheromoneType.Home]: 'overlay.home.desc',
  [PheromoneType.NoEntry]: 'overlay.noEntry.desc',
  [PheromoneType.Alarm]: 'overlay.alarm.desc',
};
const OVERLAY_VAR: Record<number, string> = {
  [PheromoneType.FoodTrail]: 'var(--ph-food)',
  [PheromoneType.Home]: 'var(--ph-home)',
  [PheromoneType.NoEntry]: 'var(--ph-noentry)',
  [PheromoneType.Alarm]: 'var(--ph-alarm)',
};
/** In a war the Home field is drawn as the territory of the colony being viewed. */
const WAR_OVERLAY_LABEL: Record<number, MessageKey> = {
  [PheromoneType.Home]: 'overlay.territory',
};
const WAR_OVERLAY_DESC: Record<number, MessageKey> = {
  [PheromoneType.Home]: 'overlay.territory.desc',
};
const BRUSH_TYPES: readonly { type: BrushType; key: MessageKey; id: string }[] = [
  { type: PheromoneType.FoodTrail, key: 'brush.food', id: 'food' },
  { type: PheromoneType.NoEntry, key: 'brush.noEntry', id: 'noentry' },
  { type: PheromoneType.Alarm, key: 'brush.alarm', id: 'alarm' },
];

export function useHudState(store: HudStore): HudState {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    // Effects run after the first paint: catch up with anything set before the subscription.
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

export function TimeControls(props: { state: HudState; handlers: TimeHandlers }) {
  const { state, handlers } = props;
  const clock = worldClock(state.tick);
  const season = t(`clock.season.${clock.season}` as MessageKey);
  return (
    <div class="time-bar">
      <div role="group" aria-label={t('time.group')} class="time-controls">
        <button
          type="button"
          id="btn-pause"
          aria-pressed={state.paused}
          onClick={(e) => {
            releaseFocus(e, handlers);
            handlers.onPause(!state.paused);
          }}
        >
          {t('time.pause')}
        </button>
        {SPEED_KEYS.map(({ level, key }) => (
          <button
            type="button"
            id={`btn-speed-${level}`}
            key={level}
            aria-pressed={!state.paused && state.speed === level}
            onClick={(e) => {
              releaseFocus(e, handlers);
              handlers.onSpeed(level);
              if (state.paused) handlers.onPause(false);
            }}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <div
        class="clock"
        role="timer"
        aria-label={t('clock.label', { day: clock.day, time: formatClock(clock), season })}
        title={t('clock.hint', { season })}
      >
        <span id="clock-day" data-value={clock.day}>
          {t('clock.dayN', { day: clock.day })}
        </span>
        <span id="clock-time">{formatClock(clock)}</span>
      </div>
    </div>
  );
}

/** The overlay toggles double as the legend of the three pheromone colours. */
export function ViewBar(props: { state: HudState; store: HudStore; handlers: HudHandlers }) {
  const { state, store, handlers } = props;
  const bar = scaleBar(state.zoom);
  const label = bar === null ? null : scaleLabel(bar.cm);
  const scaleText = label === null ? '' : t(label.key, { n: formatNumber(label.n) });
  const war = state.warActive;
  const label_ = (type: number): MessageKey =>
    (war ? WAR_OVERLAY_LABEL[type] : undefined) ?? (OVERLAY_LABEL[type] as MessageKey);
  const desc_ = (type: number): MessageKey =>
    (war ? WAR_OVERLAY_DESC[type] : undefined) ?? (OVERLAY_DESC[type] as MessageKey);
  return (
    <div class="view-bar">
      <div role="group" aria-label={t('overlay.legend')} class="legend">
        {(war ? WAR_OVERLAY_TYPES : OVERLAY_TYPES).map((type, i) => (
          <button
            type="button"
            id={`overlay-${type}`}
            key={type}
            aria-pressed={state.overlays.includes(type)}
            aria-describedby={`overlay-desc-${type}`}
            title={t(desc_(type))}
            onClick={(e) => {
              releaseFocus(e, handlers);
              store.set({ overlays: toggleOverlay(state.overlays, type) });
            }}
          >
            <span class="swatch" style={{ background: OVERLAY_VAR[type] ?? '' }} />
            {t(label_(type))}
            <kbd>{i + 1}</kbd>
            <span id={`overlay-desc-${type}`} class="sr-only">
              {t(desc_(type))}
            </span>
          </button>
        ))}
      </div>
      <ViewToggle
        state={state}
        onToggle={(e) => {
          releaseFocus(e, handlers);
          handlers.onToggleView?.();
        }}
      />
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
        <kbd>0</kbd>
      </button>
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
      {bar !== null && (
        <div
          class="scale"
          id="scale-bar"
          role="img"
          aria-label={t('scale.aria', { value: scaleText })}
        >
          <span class="scale-line" style={{ width: `${bar.px}px` }} />
          <span class="scale-text" data-cm={bar.cm}>
            {scaleText}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * First-run welcome card and the tutorial entry: "Play the tutorial" (when the app has one) or
 * "Just explore". Without a tutorial it keeps the single "Got it".
 */
export function IntroCard(props: { handlers: HudHandlers }) {
  const { handlers } = props;
  const tutorial = handlers.onStartTutorial;
  const dismiss = (): void => {
    handlers.onDismissIntro();
    handlers.onReleaseFocus?.();
  };
  return (
    <section class="intro" id="intro-card" aria-labelledby="intro-title">
      <h2 id="intro-title">{t('intro.title')}</h2>
      <p>{t('intro.what')}</p>
      <ul>
        <li>{t('intro.step1')}</li>
        <li>{t('intro.step2')}</li>
        <li>{t('intro.step3')}</li>
      </ul>
      <div class="row">
        {tutorial && (
          <button
            type="button"
            id="btn-intro-tutorial"
            class="btn-primary"
            onClick={() => {
              handlers.onDismissIntro();
              tutorial();
            }}
          >
            {t('intro.tutorial')}
          </button>
        )}
        <button
          type="button"
          id="btn-intro-dismiss"
          class={tutorial ? 'btn-quiet' : 'btn-primary'}
          onClick={dismiss}
        >
          {t(tutorial ? 'intro.explore' : 'intro.dismiss')}
        </button>
      </div>
    </section>
  );
}

export function ProblemPanel(props: { state: HudState; store: HudStore; handlers: HudHandlers }) {
  const { state, store, handlers } = props;
  const p = state.problem;
  if (p === null) return null;
  const fatal = FATAL_PROBLEMS.includes(p.kind);
  const vars = { name: p.detail, detail: p.detail };
  return (
    <section class="problem" id="problem" role="alert" data-kind={p.kind}>
      <h2>{t(`problem.${p.kind}.title` as MessageKey, vars)}</h2>
      <p>{t(`problem.${p.kind}.body` as MessageKey, vars)}</p>
      <div class="row">
        {p.kind === 'unknownScenario' && (
          <>
            <a class="button btn-primary" id="problem-default" href="./">
              {t('problem.unknownScenario.action')}
            </a>
            <button
              type="button"
              id="problem-choose"
              onClick={() => store.set({ worldOpen: true })}
            >
              {t('problem.unknownScenario.choose')}
            </button>
          </>
        )}
        {(p.kind === 'worker' || p.kind === 'render') && (
          <button
            type="button"
            id="problem-reload"
            class="btn-primary"
            onClick={() => handlers.onReload()}
          >
            {t('problem.reload')}
          </button>
        )}
        {p.kind === 'worker' && (
          <button type="button" id="problem-export" onClick={() => handlers.onExportLog()}>
            {t('problem.worker.export')}
          </button>
        )}
        {!fatal && p.kind !== 'noWebgl' && (
          <button
            type="button"
            id="problem-dismiss"
            onClick={() => {
              store.set({ problem: null });
              handlers.onReleaseFocus?.();
            }}
          >
            {t('problem.dismiss')}
          </button>
        )}
      </div>
    </section>
  );
}

/** "Start a new world?" with an Export first option; Escape or Keep closes it. */
export function ConfirmNewWorld(props: {
  state: HudState;
  store: HudStore;
  handlers: HudHandlers;
}) {
  const { state, store, handlers } = props;
  const choice = state.confirmNew;
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (choice !== null) keep.current?.focus();
  }, [choice]);
  if (choice === null) return null;
  const close = (): void => {
    store.set({ confirmNew: null });
    handlers.onReleaseFocus?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      // keep focus inside the dialog
      const buttons = [
        ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
      ];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };
  return (
    <div class="modal-backdrop">
      <div
        class="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        id="confirm-new-world"
        onKeyDown={onKey}
      >
        <h2 id="confirm-title">{t('confirm.title')}</h2>
        <p id="confirm-body">{t('confirm.body', { minutes: Math.floor(state.tick / 600) })}</p>
        <div class="row">
          <button type="button" id="confirm-keep" ref={keep} onClick={close}>
            {t('confirm.cancel')}
          </button>
          <button type="button" id="confirm-export" onClick={() => handlers.onExportLog()}>
            {t('log.export')}
          </button>
          <button
            type="button"
            id="confirm-go"
            onClick={() => {
              store.set({ confirmNew: null });
              handlers.onNewWorld(choice);
            }}
          >
            {t('confirm.go')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToolPanel(props: {
  state: HudState;
  store: HudStore;
  handlers: HudHandlers;
  blueprint?: { store: BlueprintStore; handlers: BlueprintHandlers };
}) {
  const { state, store, handlers } = props;
  const brush = state.tool === 'brush';
  const inspect = state.tool === 'inspect';
  const plan = state.tool === 'blueprint';
  const canBrush = !state.warObserver;
  const inSoilNest = state.viewLayer !== 0 && state.soilReady;
  return (
    <aside class="tool-panel" aria-label={t('tools.panel')} data-open={state.toolsOpen}>
      <button
        type="button"
        id="btn-tools-toggle"
        class="panel-toggle"
        aria-expanded={state.toolsOpen}
        aria-controls="tool-panel-body"
        onClick={(e) => {
          releaseFocus(e, handlers);
          store.set({ toolsOpen: !state.toolsOpen });
        }}
      >
        <span aria-hidden="true">{state.toolsOpen ? '−' : '+'}</span>
        <span class="sr-or-text">{t('tools.panel')}</span>
      </button>
      <div id="tool-panel-body" hidden={!state.toolsOpen}>
        <div role="group" aria-label={t('tools.group')} class="row tool-row">
          <button
            type="button"
            id="tool-pan"
            aria-pressed={!brush && !inspect && !plan}
            onClick={(e) => {
              releaseFocus(e, handlers);
              store.set({ tool: 'pan' });
            }}
          >
            {t('tools.pan')}
            <kbd>V</kbd>
          </button>
          {canBrush && (
            <button
              type="button"
              id="tool-brush"
              aria-pressed={brush}
              onClick={(e) => {
                releaseFocus(e, handlers);
                store.set({ tool: 'brush' });
              }}
            >
              {t('tools.brush')}
              <kbd>B</kbd>
            </button>
          )}
          <button
            type="button"
            id="tool-inspect"
            aria-pressed={inspect}
            title={t('inspect.tool.hint')}
            onClick={(e) => {
              releaseFocus(e, handlers);
              store.set({ tool: 'inspect' });
            }}
          >
            {t('tools.inspect')}
            <kbd>I</kbd>
          </button>
          {inSoilNest && props.blueprint && (
            <button
              type="button"
              id="tool-blueprint"
              aria-pressed={plan}
              onClick={(e) => {
                releaseFocus(e, handlers);
                // a phone folds the panel: it would cover the soil the player is about to draw on
                store.set({
                  tool: 'blueprint',
                  ...(globalThis.matchMedia?.('(max-width: 599px)').matches
                    ? { toolsOpen: false }
                    : {}),
                });
              }}
            >
              {t('tools.blueprint')}
              <kbd>P</kbd>
            </button>
          )}
        </div>
        {inSoilNest && plan && props.blueprint && (
          <BlueprintPanel
            state={state}
            store={props.blueprint.store}
            handlers={props.blueprint.handlers}
          />
        )}
        {inSoilNest && (
          <NestViewPanel
            state={state}
            store={store}
            {...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {})}
          />
        )}
        <fieldset class="brush" hidden={!brush || !canBrush}>
          <legend>{t('brush.group')}</legend>
          <div class="row">
            {BRUSH_TYPES.filter((b) => b.type !== PheromoneType.Alarm || state.warActive).map(
              ({ type, key, id }) => (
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
              ),
            )}
          </div>
          <label class="slider">
            <span>{t('brush.size')}</span>
            <input
              id="brush-size"
              type="range"
              min={1}
              max={16}
              step={1}
              value={state.brushRadius}
              onInput={(e) => store.set({ brushRadius: Number(e.currentTarget.value) })}
            />
            <output for="brush-size">{state.brushRadius}</output>
          </label>
          <label class="slider">
            <span>{t('brush.strength')}</span>
            <input
              id="brush-strength"
              type="range"
              min={1}
              max={255}
              step={1}
              value={state.brushStrength}
              onInput={(e) => store.set({ brushStrength: Number(e.currentTarget.value) })}
            />
            <output for="brush-strength">{state.brushStrength}</output>
          </label>
        </fieldset>
      </div>
    </aside>
  );
}

export function DebugReadout(props: { state: HudState; store?: HudStore }) {
  const s = props.state;
  const bridge =
    s.bridge === 'shared'
      ? t('hud.bridge.shared')
      : s.bridge === 'copy'
        ? t('hud.bridge.copy')
        : t('hud.bridge.none');
  const rows: [string, MessageKey, string][] = [
    ['bridge', 'hud.bridge', bridge],
    ['tick', 'hud.tick', String(s.tick)],
    ['tick-ms', 'hud.tickMs', s.tickMs.toFixed(2)],
    ['entities', 'hud.entities', String(s.entities)],
    ['fps', 'hud.fps', String(Math.round(s.fps))],
    ['lag', 'hud.lag', String(s.lagTicks)],
    ['skipped', 'hud.skipped', String(s.skipped)],
    ['carrying', 'hud.carrying', String(s.carrying)],
    ['delivered', 'hud.delivered', String(s.delivered)],
    ['remaining', 'hud.remaining', String(s.remaining)],
    ['chunks', 'hud.chunks', String(s.chunks)],
  ];
  const checkpoint = s.checkpointTick < 0 ? '' : `${s.checkpointTick}:${s.checkpointHash}`;
  const store = props.store;
  return (
    <section
      aria-label={t('hud.title')}
      class="debug-readout"
      id="debug-readout"
      data-open={s.debugOpen}
      hidden={!s.developerPanel}
    >
      <button
        type="button"
        id="btn-debug-toggle"
        class="panel-toggle"
        aria-expanded={s.debugOpen}
        aria-controls="debug-body"
        onClick={(e) => {
          releaseFocus(e);
          store?.set({ debugOpen: !s.debugOpen });
        }}
      >
        <span aria-hidden="true">{s.debugOpen ? '−' : '+'}</span>
        {t('hud.toggle')}
      </button>
      <dl id="debug-body" hidden={!s.debugOpen}>
        {rows.map(([id, key, value]) => (
          <div key={id}>
            <dt>{t(key)}</dt>
            <dd id={`hud-${id}`} data-value={value}>
              {value}
            </dd>
          </div>
        ))}
        <div>
          <dt>{t('hud.checkpoint')}</dt>
          <dd id="hud-checkpoint" data-value={checkpoint} data-hash={s.checkpointHash}>
            {s.checkpointTick < 0
              ? t('hud.checkpoint.none')
              : `${s.checkpointTick} ${s.checkpointHash}`}
          </dd>
        </div>
      </dl>
      <dl id="debug-phases" aria-label={t('hud.phases')} hidden={!s.debugOpen}>
        <div class="heading">
          <dt>{t('hud.phases')}</dt>
          <dd />
        </div>
        {PHASE_NAMES.map((name, i) => (
          <div key={name}>
            <dt>{t(`hud.phase.${name}` as MessageKey)}</dt>
            <dd id={`hud-phase-${name}`} data-value={String(s.phaseUs[i] ?? 0)}>
              {String(s.phaseUs[i] ?? 0)}
            </dd>
          </div>
        ))}
      </dl>
      {s.error !== null && (
        <p role="alert" id="hud-error">
          {t('app.error', { detail: s.error })}
        </p>
      )}
    </section>
  );
}

export function ReplayPanel(props: { state: HudState }) {
  const r = props.state.replay;
  const rows: [string, MessageKey, string][] =
    r === null
      ? []
      : [
          [
            'scenario',
            'replay.scenario',
            t('replay.scenarioValue', { scenario: r.scenario, seed: String(r.seed) }),
          ],
          ['checkpoints', 'replay.checkpoints', String(r.checkpointsChecked)],
          ['ticks', 'replay.ticks', String(r.endTick)],
          ['hash', 'replay.hash', r.finalHash],
          ['elapsed', 'replay.elapsed', String(Math.round(r.elapsedMs))],
          ...(r.divergedAtTick === undefined
            ? []
            : ([['diverged', 'replay.diverged', String(r.divergedAtTick)]] as [
                string,
                MessageKey,
                string,
              ][])),
        ];
  return (
    <section class="replay-panel" aria-label={t('replay.title')} aria-live="polite">
      <h1>{t('replay.title')}</h1>
      <p id="replay-status" data-value={r === null ? 'running' : r.ok ? 'ok' : 'failed'}>
        {r === null ? t('replay.running') : r.ok ? t('replay.ok') : t('replay.failed')}
      </p>
      {r?.error !== undefined && <p id="replay-error">{r.error}</p>}
      <dl>
        {rows.map(([id, key, value]) => (
          <div key={id}>
            <dt>{t(key)}</dt>
            <dd id={`replay-${id}`} data-value={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export interface HudExtras {
  colony?: ColonyStore;
  /** Policy sliders in the colony drawer. */
  policy?: PolicyHandlers;
  inspect?: { store: InspectStore; handlers: InspectHandlers };
  /** Blueprint tool of the nest view (protocol 5). */
  blueprint?: { store: BlueprintStore; handlers: BlueprintHandlers };
  /** War slice (ADR-011): the panel, the end banner and the A/B overlay switch. */
  war?: { store: WarStore; onOverlayColony(colony: number): void };
  /**
   * The mission tracker slot (docked at the top of the free area, next to the left panel). The
   * tutorial lane renders its tracker here; the founding banner shares the slot.
   */
  mission?: () => ComponentChildren;
}

/** A store's state as a hook (the war and colony panels subscribe the same way). */
function useStoreState<T>(store: { get(): T; subscribe(l: (s: T) => void): () => void }): T {
  const [state, setState] = useState(store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

/** War score or colony size in the top bar (the panels' own toggles show it when they are folded). */
function WarStatus(props: { store: WarStore }) {
  const { panel } = useStoreState(props.store);
  if (panel === null) return null;
  return (
    <span class="hud-status" id="hud-status" data-kind="war" title={t('war.hud.title')}>
      {t('war.hud.title')}: {aliveSummary(panel)}
    </span>
  );
}
function ColonyStatus(props: { store: ColonyStore }) {
  const { panel } = useStoreState(props.store);
  if (panel === null) return null;
  return (
    <span class="hud-status" id="hud-status" data-kind="colony" title={t('colony.title')}>
      {plural('colony.tabWorkers', panel.workers)}
    </span>
  );
}

/**
 * The top bar: in normal flow above the panels (nothing floats over them), DOM order = visual
 * order. Status on the left, the time controls, then the "..." menu on the right.
 */
export function TopBar(props: {
  state: HudState;
  store: HudStore;
  handlers: HudHandlers;
  fatal: boolean;
  war?: WarStore;
  colony?: ColonyStore;
}) {
  const { state, store, handlers, fatal } = props;
  return (
    <header class="hud-topbar" id="hud-topbar" aria-label={t('topbar.label')}>
      <div class="hud-topbar-status">
        {!fatal && props.war && state.warActive ? (
          <WarStatus store={props.war} />
        ) : (
          !fatal && props.colony && <ColonyStatus store={props.colony} />
        )}
      </div>
      {!fatal && <TimeControls state={state} handlers={handlers} />}
      <AppMenu state={state} store={store} handlers={handlers} />
    </header>
  );
}

export function Hud(props: { store: HudStore; handlers: HudHandlers } & HudExtras) {
  const state = useHudState(props.store);
  useLocale();
  const { store, handlers } = props;
  if (state.mode === 'replay') return <ReplayPanel state={state} />;
  const foundingHandlers = {
    // the same scenario with the next seed: a founding run that ended starts again from the landing
    onNewWorld: () =>
      handlers.onNewWorld({ scenario: state.scenario, seed: (state.seed + 1) >>> 0 }),
    onExportLog: () => handlers.onExportLog(),
    ...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {}),
  };
  const fatal = state.problem !== null && FATAL_PROBLEMS.includes(state.problem.kind);
  // DOM order is the tab order and the reading order: top bar, left panel, right column,
  // messages, then the bottom dock.
  return (
    <div class="hud-layout">
      <TopBar
        state={state}
        store={store}
        handlers={handlers}
        fatal={fatal}
        {...(props.war ? { war: props.war.store } : {})}
        {...(props.colony ? { colony: props.colony } : {})}
      />
      <div class="hud-top">
        <ToolPanel
          state={state}
          store={store}
          handlers={handlers}
          {...(props.blueprint ? { blueprint: props.blueprint } : {})}
        />
        {!fatal && (
          <div class="mission-slot" id="mission-slot">
            {props.mission?.()}
            <FoundingBanner state={state} store={store} handlers={foundingHandlers} />
          </div>
        )}
        <div class="hud-right">
          {props.inspect && !fatal && (
            <InspectCard store={props.inspect.store} handlers={props.inspect.handlers} />
          )}
          {props.war && !fatal && (
            <WarDrawer
              store={props.war.store}
              {...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {})}
            />
          )}
          {props.colony && !fatal && (
            <ColonyDrawer
              store={props.colony}
              {...(props.policy ? { policy: props.policy } : {})}
              {...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {})}
            />
          )}
          <DebugReadout state={state} store={store} />
        </div>
        <ProblemPanel state={state} store={store} handlers={handlers} />
        {state.introOpen && !fatal && <IntroCard handlers={handlers} />}
      </div>
      {!fatal && (
        <div class="dock">
          {props.war && (
            <>
              <WarNotice store={props.war.store} />
              <WarBanner
                store={props.war.store}
                handlers={{
                  onNewBattle: foundingHandlers.onNewWorld,
                  ...(handlers.onTutorialContinue && state.tutorialActive
                    ? { onTutorialContinue: handlers.onTutorialContinue }
                    : {}),
                  ...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {}),
                }}
              />
              <WarOverlayColony
                store={props.war.store}
                onChange={props.war.onOverlayColony}
                {...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {})}
              />
            </>
          )}
          {props.blueprint && (
            <BlueprintBar
              state={state}
              store={props.blueprint.store}
              handlers={props.blueprint.handlers}
            />
          )}
          <ViewBar state={state} store={store} handlers={handlers} />
        </div>
      )}
      <WorldDialog state={state} store={store} handlers={handlers} />
      <HelpDialog
        state={state}
        store={store}
        handlers={{
          ...(handlers.onReleaseFocus ? { onReleaseFocus: handlers.onReleaseFocus } : {}),
          ...(handlers.onStartTutorial ? { onStartTutorial: handlers.onStartTutorial } : {}),
        }}
      />
      <ConfirmNewWorld state={state} store={store} handlers={handlers} />
      {!fatal && <RunEndDialog state={state} store={store} handlers={foundingHandlers} />}
    </div>
  );
}

/** Mount the HUD into `root` (with the colony drawer when `colony` is given; policy sliders and the inspect card per `extras`); returns an unmount function. */
export function mountHud(
  root: HTMLElement,
  store: HudStore,
  handlers: HudHandlers,
  colony?: ColonyStore,
  extras: Omit<HudExtras, 'colony'> = {},
): () => void {
  render(
    <Hud store={store} handlers={handlers} {...(colony ? { colony } : {})} {...extras} />,
    root,
  );
  return () => render(null, root);
}
