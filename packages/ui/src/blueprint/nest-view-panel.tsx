import { CLIMATE_CHOICES, type ClimateChoice, type HudState, type HudStore } from '../hud-store.ts';
import { t, type MessageKey } from '../i18n/index.ts';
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

const CLIMATE_LABEL: Record<ClimateChoice, MessageKey> = {
  none: 'climate.none',
  temperature: 'climate.temperature',
  humidity: 'climate.humidity',
  co2: 'climate.co2',
};

/**
 * Nest-view options of the tool panel: the climate overlay of the rooms and the soil key. The
 * swatches read `--soil-<id>` and `--climate-<mode>` custom properties that the page sets from
 * the renderer's colour tables, so the key can never drift from what is drawn.
 */
export function NestViewPanel(props: {
  state: Pick<HudState, 'climate'>;
  store: HudStore;
  onReleaseFocus?: () => void;
}) {
  const { state, store } = props;
  return (
    <fieldset class="nest-view" id="nest-view-panel">
      <legend>{t('climate.group')}</legend>
      <div class="climate-row" role="group" aria-label={t('climate.group')}>
        {CLIMATE_CHOICES.map((c) => (
          <button
            type="button"
            id={`climate-${c}`}
            key={c}
            aria-pressed={state.climate === c}
            onClick={(e) => {
              store.set({ climate: c });
              if (e.detail > 0) props.onReleaseFocus?.();
            }}
          >
            {t(CLIMATE_LABEL[c])}
          </button>
        ))}
      </div>
      {state.climate !== 'none' && (
        <>
          <div
            class="climate-scale"
            id="climate-scale"
            role="img"
            aria-label={t(`climate.scale.${state.climate}` as MessageKey)}
            style={{ background: `var(--climate-${state.climate})` }}
          />
          <p class="panel-hint">{t(`climate.scale.${state.climate}` as MessageKey)}</p>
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
  );
}
