import type { SpeedLevel } from '@formicarium/protocol';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t, type MessageKey } from './i18n/index.ts';
import type { HudState, HudStore } from './hud-store.ts';

export interface TimeHandlers {
  onPause(paused: boolean): void;
  onSpeed(level: SpeedLevel): void;
}

const SPEED_KEYS: readonly { level: SpeedLevel; key: MessageKey }[] = [
  { level: 1, key: 'time.speed1' },
  { level: 3, key: 'time.speed3' },
  { level: 10, key: 'time.speed10' },
];

export function useHudState(store: HudStore): HudState {
  const [state, setState] = useState(store.get());
  useEffect(() => store.subscribe(setState), [store]);
  return state;
}

export function TimeControls(props: { state: HudState; handlers: TimeHandlers }) {
  const { state, handlers } = props;
  return (
    <div role="group" aria-label={t('time.group')} class="time-controls">
      <button
        type="button"
        id="btn-pause"
        aria-pressed={state.paused}
        onClick={() => handlers.onPause(!state.paused)}
      >
        {t('time.pause')}
      </button>
      {SPEED_KEYS.map(({ level, key }) => (
        <button
          type="button"
          id={`btn-speed-${level}`}
          key={level}
          aria-pressed={!state.paused && state.speed === level}
          onClick={() => {
            handlers.onSpeed(level);
            if (state.paused) handlers.onPause(false);
          }}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
}

export function DebugReadout(props: { state: HudState }) {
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
  ];
  return (
    <section aria-label={t('hud.title')} class="debug-readout">
      <dl>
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
      <DebugReadout state={state} />
      <TimeControls state={state} handlers={props.handlers} />
    </>
  );
}

/** Mount the HUD into `root`; returns an unmount function. */
export function mountHud(root: HTMLElement, store: HudStore, handlers: TimeHandlers): () => void {
  render(<Hud store={store} handlers={handlers} />, root);
  return () => render(null, root);
}
