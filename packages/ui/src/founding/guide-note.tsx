import { t, type MessageKey } from '../i18n/index.ts';

/** Field-guide entries (docs/design/m2-nest-numbers.md section 10) that surface in the nest UI. */
export type GuideId =
  | 'foundingQueen'
  | 'claustralReserves'
  | 'nanitics'
  | 'diggingSoil'
  | 'collapseRain'
  | 'chambersTunnels'
  | 'broodMoving'
  | 'nestClimate';

/** A collapsed "Field guide: title" note with the entry's text; the page never opens it by itself. */
export function GuideNote(props: { id: GuideId; open?: boolean }) {
  const { id } = props;
  return (
    <details class="guide-note" data-guide={id} {...(props.open === true ? { open: true } : {})}>
      <summary>
        <span class="guide-tag">{t('guide.label')}</span>
        {t(`guide.behaviour.${id}.title` as MessageKey)}
      </summary>
      <p>{t(`guide.behaviour.${id}.body` as MessageKey)}</p>
    </details>
  );
}
