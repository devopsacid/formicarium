import {
  ROOM_COLOUR_CHOICES,
  type HudState,
  type HudStore,
  type RoomColourChoice,
} from '../hud-store.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { WorkLegend } from './work-legend.tsx';
import { GuideNote } from '../founding/guide-note.tsx';
import './blueprint-panel.css';

/** Material ids the legend lists (dug air has no swatch) and their `nest.material.*` names. */
const LEGEND: readonly { id: number; name: string }[] = [
  { id: 1, name: 'topsoil' },
  { id: 2, name: 'clay' },
  { id: 3, name: 'sand' },
  { id: 4, name: 'loose' },
  { id: 5, name: 'root' },
  { id: 6, name: 'stone' },
  { id: 8, name: 'bedrock' },
];

const ROOM_COLOUR_LABEL: Record<RoomColourChoice, MessageKey> = {
  departments: 'nestview.departments',
  none: 'climate.none',
  temperature: 'climate.temperature',
  humidity: 'climate.humidity',
  co2: 'climate.co2',
};

/**
 * Nest-view options of the tool panel: the colour of the rooms and the soil key. The
 * swatches read `--soil-<id>` and `--climate-<mode>` custom properties that the page sets from
 * the renderer's colour tables, so the key can never drift from what is drawn.
 */
export function NestViewPanel(props: {
  state: Pick<
    HudState,
    'roomColour' | 'workMarks' | 'workIsolate' | 'workCounts' | 'workReduced' | 'warActive'
  >;
  store: HudStore;
  onReleaseFocus?: () => void;
  /** Larger legend rows (the phone sheet). */
  touch?: boolean;
}) {
  const { state, store } = props;
  return (
    <>
      <fieldset class="nest-view" id="nest-view-panel">
        <legend>{t('nestview.roomColour')}</legend>
        <div class="climate-row" role="group" aria-label={t('nestview.roomColour')}>
          {ROOM_COLOUR_CHOICES.map((c) => (
            <button
              type="button"
              id={`room-colour-${c}`}
              key={c}
              aria-pressed={state.roomColour === c}
              onClick={(e) => {
                store.set({ roomColour: c });
                if (e.detail > 0) props.onReleaseFocus?.();
              }}
            >
              {t(ROOM_COLOUR_LABEL[c])}
            </button>
          ))}
        </div>
        {state.roomColour === 'departments' && (
          <p class="panel-hint" id="room-colour-hint">
            {t('nestview.departmentsHint')}
          </p>
        )}
        {(state.roomColour === 'temperature' ||
          state.roomColour === 'humidity' ||
          state.roomColour === 'co2') && (
          <>
            <div
              class="climate-scale"
              id="climate-scale"
              role="img"
              aria-label={t(`climate.scale.${state.roomColour}` as MessageKey)}
              style={{ background: `var(--climate-${state.roomColour})` }}
            />
            <p class="panel-hint">{t(`climate.scale.${state.roomColour}` as MessageKey)}</p>
            <GuideNote id="nestClimate" />
          </>
        )}
        <details class="soil-legend" id="soil-legend">
          <summary>{t('soil.legend.title')}</summary>
          <ul class="legend-list">
            {LEGEND.map(({ id, name }) => (
              <li key={id}>
                <span class="swatch" style={{ background: `var(--soil-${id})` }} />
                {t(`nest.material.${name}` as MessageKey)}
              </li>
            ))}
            <li>
              <span class="swatch" style={{ background: 'var(--soil-mark-dig)' }} />
              {t('soil.legend.dig')}
            </li>
            <li>
              <span class="swatch" style={{ background: 'var(--soil-mark-fill)' }} />
              {t('soil.legend.fill')}
            </li>
            <li>
              <span class="swatch" style={{ background: 'var(--soil-mark-wet)' }} />
              {t('soil.legend.wet')}
            </li>
          </ul>
          <p class="panel-hint">{t('soil.legend.hint')}</p>
        </details>
      </fieldset>
      <WorkLegend
        state={state}
        store={store}
        {...(props.touch ? { touch: true } : {})}
        {...(props.onReleaseFocus ? { onReleaseFocus: props.onReleaseFocus } : {})}
      />
    </>
  );
}
