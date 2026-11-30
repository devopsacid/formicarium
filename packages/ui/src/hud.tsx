import { PHASE_NAMES, PheromoneType, type SpeedLevel } from '@formicarium/protocol';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatClock, worldClock } from './clock.ts';
import { LOCALES, formatNumber, setLocale, t, type MessageKey } from './i18n/index.ts';
import { useLocale } from './i18n/use-locale.ts';
import { scaleBar, scaleLabel } from './scale-bar.ts';
import { ColonyDrawer } from './panel/colony-panel.tsx';
import type { ColonyStore } from './panel/colony-store.ts';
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
  MAX_NEW_WORLD_ANTS,
  OVERLAY_TYPES,
  WAR_OVERLAY_TYPES,
  needsNewWorldConfirm,
  parseNewWorld,
  toggleOverlay,
  type BrushType,
  type HudState,
  type HudStore,
  type NewWorldChoice,
} from './hud-store.ts';
import { ViewToggle } from './view-toggle.tsx';
import { WarBanner, WarDrawer, WarNotice, WarOverlayColony } from './war/war-panel.tsx';
import type { WarStore } from './war/war-store.ts';

export interface TimeHandlers {
  onPause(paused: boolean): void;
  onSpeed(level: SpeedLevel): void;
  /** Give keyboard focus back to the view (not to BODY) after a control was used. */
  onReleaseFocus?(): void;
}

export interface HudHandlers extends TimeHandlers {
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
  onReload(): void;
}

const SCENARIO_CHOICES: readonly { id: string; key: MessageKey }[] = [
  { id: 'trail-toy', key: 'world.scenario.trail-toy' },
  { id: 'two-sources', key: 'world.scenario.two-sources' },
  { id: 'bench-20k', key: 'world.scenario.bench-20k' },
];

/** The war scenarios of the menu (ADR-011 section 2.2); `war-duel` is the short one. */
const WAR_SCENARIO_CHOICES: readonly { id: string; key: MessageKey; desc: MessageKey | null }[] = [
  { id: 'war-symmetric', key: 'world.scenario.war-symmetric', desc: 'war.desc.war-symmetric' },
  {
    id: 'war-symmetric-watch',
    key: 'world.scenario.war-symmetric-watch',
    desc: 'war.desc.war-symmetric',
  },
  {
    id: 'war-outnumbered',
    key: 'world.scenario.war-outnumbered',
    desc: 'war.desc.war-outnumbered',
  },
  {
    id: 'war-outnumbered-watch',
    key: 'world.scenario.war-outnumbered-watch',
    desc: 'war.desc.war-outnumbered',
  },
  { id: 'war-pavement', key: 'world.scenario.war-pavement', desc: 'war.desc.war-pavement' },
  {
    id: 'war-pavement-watch',
    key: 'world.scenario.war-pavement-watch',
    desc: 'war.desc.war-pavement',
  },
  { id: 'war-duel', key: 'world.scenario.war-duel', desc: 'war.desc.war-duel' },
];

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

/**
 * After a pointer click hand focus to the view instead of leaving it on the button: Space then
 * pauses (a focused button would swallow it) and keyboard focus is not lost to BODY.
 */
function releaseFocus(e: MouseEvent, handlers?: Pick<TimeHandlers, 'onReleaseFocus'>): void {
  if (e.detail <= 0) return;
  if (handlers?.onReleaseFocus) handlers.onReleaseFocus();
  else (e.currentTarget as HTMLElement).blur();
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
        aria-expanded={state.introOpen}
        aria-controls="intro-card"
        aria-label={t('view.help')}
        title={t('view.help')}
        onClick={(e) => {
          releaseFocus(e, handlers);
          store.set({ introOpen: !state.introOpen });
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

export function IntroCard(props: { handlers: HudHandlers }) {
  return (
    <section class="intro" id="intro-card" aria-labelledby="intro-title">
      <h2 id="intro-title">{t('intro.title')}</h2>
      <p>{t('intro.what')}</p>
      <ul>
        <li>{t('intro.step1')}</li>
        <li>{t('intro.step2')}</li>
        <li>{t('intro.step3')}</li>
      </ul>
      <button
        type="button"
        id="btn-intro-dismiss"
        class="btn-primary"
        onClick={() => {
          props.handlers.onDismissIntro();
          props.handlers.onReleaseFocus?.();
        }}
      >
        {t('intro.dismiss')}
      </button>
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
          <a class="button btn-primary" id="problem-default" href="./">
            {t('problem.unknownScenario.action')}
          </a>
        )}
        {(p.kind === 'worker' || p.kind === 'render') && (
          <button type="button" id="problem-reload" onClick={() => handlers.onReload()}>
            {t('problem.reload')}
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
        <WorldControls state={state} store={store} handlers={handlers} />
        <LanguageSwitch handlers={handlers} />
      </div>
    </aside>
  );
}

/** EN / SK switch: a pressed-state button group; the choice is applied and saved by the app. */
export function LanguageSwitch(props: { handlers?: Pick<TimeHandlers, 'onReleaseFocus'> }) {
  const active = useLocale();
  return (
    <div class="language" id="language-switch" role="group" aria-labelledby="language-label">
      <span id="language-label" class="language-label">
        {t('lang.group')}
      </span>
      {LOCALES.map(({ id, label, name }) => (
        <button
          type="button"
          id={`lang-${id}`}
          key={id}
          lang={id}
          title={name}
          aria-pressed={active === id}
          onClick={(e) => {
            releaseFocus(e, props.handlers);
            setLocale(id);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function WorldControls(props: { state: HudState; store: HudStore; handlers: HudHandlers }) {
  const { state, store, handlers } = props;
  const choice = parseNewWorld(state.draftScenario, state.draftSeed, state.draftAnts);
  const warDesc = state.warScenarios
    ? (WAR_SCENARIO_CHOICES.find((w) => w.id === state.draftScenario)?.desc ?? null)
    : null;
  return (
    <fieldset class="world" aria-label={t('world.group')}>
      <legend>{t('world.group')}</legend>
      <label class="field">
        <span>{t('world.scenario')}</span>
        <select
          id="world-scenario"
          value={state.draftScenario}
          onChange={(e) => store.set({ draftScenario: e.currentTarget.value })}
        >
          {SCENARIO_CHOICES.map(({ id, key }) => (
            <option key={id} value={id} selected={state.draftScenario === id}>
              {t(key)}
            </option>
          ))}
          {state.warScenarios &&
            WAR_SCENARIO_CHOICES.map(({ id, key }) => (
              <option key={id} value={id} selected={state.draftScenario === id}>
                {t(key)}
              </option>
            ))}
        </select>
      </label>
      {warDesc !== null && (
        <p class="scenario-desc" id="world-scenario-desc">
          {t(warDesc)}
        </p>
      )}
      <label class="field">
        <span>{t('world.seed')}</span>
        <input
          id="world-seed"
          type="number"
          inputMode="numeric"
          min={0}
          max={4294967295}
          step={1}
          value={state.draftSeed}
          onInput={(e) => store.set({ draftSeed: e.currentTarget.value })}
        />
      </label>
      <label class="field">
        <span>{t('world.ants')}</span>
        <input
          id="world-ants"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_NEW_WORLD_ANTS}
          step={1}
          value={state.draftAnts}
          onInput={(e) => store.set({ draftAnts: e.currentTarget.value })}
        />
      </label>
      <p id="world-invalid" role="alert" hidden={choice !== null} class="invalid">
        {t('world.invalid')}
      </p>
      <div class="row">
        <button
          type="button"
          id="btn-new-world"
          disabled={choice === null}
          onClick={(e) => {
            releaseFocus(e, handlers);
            if (choice === null) return;
            if (needsNewWorldConfirm(state.tick)) store.set({ confirmNew: choice });
            else handlers.onNewWorld(choice);
          }}
        >
          {t('world.new')}
        </button>
        <button
          type="button"
          id="btn-export-log"
          onClick={(e) => {
            releaseFocus(e, handlers);
            handlers.onExportLog();
          }}
        >
          {t('log.export')}
        </button>
      </div>
    </fieldset>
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
    <section aria-label={t('hud.title')} class="debug-readout" data-open={s.debugOpen}>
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
  // DOM order is the tab order: tools, colony, debug, messages, then the bottom dock.
  return (
    <div class="hud-layout">
      <div class="hud-top">
        <ToolPanel
          state={state}
          store={store}
          handlers={handlers}
          {...(props.blueprint ? { blueprint: props.blueprint } : {})}
        />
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
          <FoundingBanner state={state} store={store} handlers={foundingHandlers} />
          {props.blueprint && (
            <BlueprintBar
              state={state}
              store={props.blueprint.store}
              handlers={props.blueprint.handlers}
            />
          )}
          <ViewBar state={state} store={store} handlers={handlers} />
          <TimeControls state={state} handlers={handlers} />
        </div>
      )}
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
