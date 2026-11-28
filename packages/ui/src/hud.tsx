import { PheromoneType, type SpeedLevel } from '@formicarium/protocol';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { formatClock, formatTick, worldClock } from './clock.ts';
import { t, type MessageKey } from './i18n/index.ts';
import {
  OVERLAY_TYPES,
  toggleOverlay,
  type BrushType,
  type HudState,
  type HudStore,
} from './hud-store.ts';

export interface TimeHandlers {
  onPause(paused: boolean): void;
  onSpeed(level: SpeedLevel): void;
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
};
const OVERLAY_VAR: Record<number, string> = {
  [PheromoneType.FoodTrail]: 'var(--ph-food)',
  [PheromoneType.Home]: 'var(--ph-home)',
  [PheromoneType.NoEntry]: 'var(--ph-noentry)',
};
const BRUSH_TYPES: readonly { type: BrushType; key: MessageKey; id: string }[] = [
  { type: PheromoneType.FoodTrail, key: 'brush.food', id: 'food' },
  { type: PheromoneType.NoEntry, key: 'brush.noEntry', id: 'noentry' },
];

export function useHudState(store: HudStore): HudState {
  const [state, setState] = useState(store.get());
  useEffect(() => store.subscribe(setState), [store]);
  return state;
}

/** After a pointer click drop focus so that global shortcuts (Space) keep working. */
function blurOnPointer(e: MouseEvent): void {
  if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
}

export function TimeControls(props: { state: HudState; handlers: TimeHandlers }) {
  const { state, handlers } = props;
  const clock = worldClock(state.tick);
  return (
    <div class="time-bar">
      <div role="group" aria-label={t('time.group')} class="time-controls">
        <button
          type="button"
          id="btn-pause"
          aria-pressed={state.paused}
          onClick={(e) => {
            blurOnPointer(e);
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
              blurOnPointer(e);
              handlers.onSpeed(level);
              if (state.paused) handlers.onPause(false);
            }}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <div class="clock" role="timer" aria-label={t('time.clock')}>
        <span id="clock-day" data-value={clock.day}>
          {t('clock.day')} {clock.day}
        </span>
        <span>{t(`clock.season.${clock.season}` as MessageKey)}</span>
        <span id="clock-time">{formatClock(clock)}</span>
        <span id="clock-tick" class="dim" data-value={state.tick}>
          {formatTick(state.tick)}
        </span>
      </div>
    </div>
  );
}

export function ToolPanel(props: { state: HudState; store: HudStore }) {
  const { state, store } = props;
  const brush = state.tool === 'brush';
  return (
    <aside class="tool-panel" aria-label={t('tools.panel')} data-open={state.toolsOpen}>
      <button
        type="button"
        id="btn-tools-toggle"
        class="panel-toggle"
        aria-expanded={state.toolsOpen}
        aria-controls="tool-panel-body"
        onClick={(e) => {
          blurOnPointer(e);
          store.set({ toolsOpen: !state.toolsOpen });
        }}
      >
        <span aria-hidden="true">{state.toolsOpen ? '−' : '+'}</span>
        <span class="sr-or-text">{t('tools.panel')}</span>
      </button>
      <div id="tool-panel-body" hidden={!state.toolsOpen}>
        <div role="group" aria-label={t('tools.group')} class="row">
          <button
            type="button"
            id="tool-pan"
            aria-pressed={!brush}
            onClick={(e) => {
              blurOnPointer(e);
              store.set({ tool: 'pan' });
            }}
          >
            {t('tools.pan')}
            <kbd>V</kbd>
          </button>
          <button
            type="button"
            id="tool-brush"
            aria-pressed={brush}
            onClick={(e) => {
              blurOnPointer(e);
              store.set({ tool: 'brush' });
            }}
          >
            {t('tools.brush')}
            <kbd>B</kbd>
          </button>
        </div>
        <fieldset class="brush" hidden={!brush}>
          <legend>{t('brush.group')}</legend>
          <div class="row">
            {BRUSH_TYPES.map(({ type, key, id }) => (
              <button
                type="button"
                id={`brush-${id}`}
                key={id}
                aria-pressed={state.brushType === type}
                onClick={(e) => {
                  blurOnPointer(e);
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
        <div role="group" aria-label={t('overlay.group')} class="row overlays">
          {OVERLAY_TYPES.map((type, i) => (
            <button
              type="button"
              id={`overlay-${type}`}
              key={type}
              aria-pressed={state.overlays.includes(type)}
              onClick={(e) => {
                blurOnPointer(e);
                store.set({ overlays: toggleOverlay(state.overlays, type) });
              }}
            >
              <span class="swatch" style={{ background: OVERLAY_VAR[type] ?? '' }} />
              {t(OVERLAY_LABEL[type] as MessageKey)}
              <kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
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
  ];
  const store = props.store;
  return (
    <section aria-label={t('hud.title')} class="debug-readout">
      <button
        type="button"
        id="btn-debug-toggle"
        class="panel-toggle"
        aria-expanded={s.debugOpen}
        aria-controls="debug-body"
        onClick={(e) => {
          blurOnPointer(e);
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
      </dl>
      {s.error !== null && (
        <p role="alert" id="hud-error">
          {t('app.error')}: {s.error}
        </p>
      )}
    </section>
  );
}

export function Hud(props: { store: HudStore; handlers: TimeHandlers }) {
  const state = useHudState(props.store);
  return (
    <>
      <DebugReadout state={state} store={props.store} />
      <ToolPanel state={state} store={props.store} />
      <TimeControls state={state} handlers={props.handlers} />
    </>
  );
}

/** Mount the HUD into `root`; returns an unmount function. */
export function mountHud(root: HTMLElement, store: HudStore, handlers: TimeHandlers): () => void {
  render(<Hud store={store} handlers={handlers} />, root);
  return () => render(null, root);
}
