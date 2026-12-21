import { t, type MessageKey } from '../i18n/index.ts';

export type PredatorGuideId = 'wolf_spider' | 'jumping_spider' | 'ground_beetle' | 'bird';

/** A collapsed "Field guide: title" note for a predator (docs/design/predators.md 9.3). */
export function PredatorGuide(props: { id: PredatorGuideId }) {
  const { id } = props;
  return (
    <details class="guide-note" data-guide={`predator.${id}`}>
      <summary>
        <span class="guide-tag">{t('guide.label')}</span>
        {t(`guide.predator.${id}.title` as MessageKey)}
      </summary>
      <p>{t(`guide.predator.${id}.body` as MessageKey)}</p>
    </details>
  );
}

/** The note on panic and the detour round a kill site (the Predators section of the colony panel). */
export function PredatorAlarmGuide() {
  return (
    <details class="guide-note" data-guide="predatorAlarm">
      <summary>
        <span class="guide-tag">{t('guide.label')}</span>
        {t('guide.behaviour.predatorAlarm.title')}
      </summary>
      <p>{t('guide.behaviour.predatorAlarm.body')}</p>
    </details>
  );
}
