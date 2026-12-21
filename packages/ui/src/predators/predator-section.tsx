import { DeathCause, type ColonyPanel, type PredatorPanel } from '@formicarium/protocol';
import { t } from '../i18n/index.ts';
import { PredatorAlarmGuide } from './guide.tsx';
import { predatorLines } from './panel-format.ts';

/**
 * The Predators section of the colony panel (ADR-015 addendum I): hunters about, the bird, and
 * what predators caught yesterday and in all (the per-cause death words of the player colony),
 * the "colony too small" hint while it applies, and the field-guide note on panic and detour.
 */
export function PredatorSection(props: { panel: ColonyPanel; predators: PredatorPanel }) {
  const { panel, predators } = props;
  const lines = predatorLines(predators, {
    yesterday: panel.prevDayDeaths[DeathCause.PREDATION] ?? 0,
    total: panel.deathsCum[DeathCause.PREDATION] ?? 0,
  });
  return (
    <section
      class="colony-section"
      id="colony-predators"
      aria-labelledby="colony-predators-title"
    >
      <div class="colony-section-head">
        <h3 id="colony-predators-title">{t('predator.panel.title')}</h3>
      </div>
      <dl class="colony-stats" id="predator-lines">
        {lines.map((l) => (
          <div class="colony-stat" key={l.id}>
            <dt>{l.label}</dt>
            <dd id={`predator-${l.id}`} data-value={l.raw}>
              {l.value}
            </dd>
          </div>
        ))}
      </dl>
      {predators.colonySmall && (
        <p class="colony-alert" id="predator-small" role="status">
          {t('predator.colonySmall')}
        </p>
      )}
      <PredatorAlarmGuide />
      <p class="colony-hint">{t('predator.panel.hint')}</p>
    </section>
  );
}
