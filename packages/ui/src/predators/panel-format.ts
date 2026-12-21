import { BirdState, type PredatorPanel } from '@formicarium/protocol';
import { formatNumber, t } from '../i18n/index.ts';

export interface PredatorLine {
  id: string;
  label: string;
  value: string;
  raw: number;
}

/** The bird line of the panel for a `BirdState`. */
export function birdLine(state: number): string {
  switch (state) {
    case BirdState.CIRCLING:
      return t('predator.panel.bird.circling');
    case BirdState.STRIKING:
      return t('predator.panel.bird.striking');
    case BirdState.LEAVING:
      return t('predator.panel.bird.leaving');
    default:
      return t('predator.panel.bird.none');
  }
}

/**
 * The lines of the colony panel's Predators section. `caught` are the player colony's deaths by
 * predators from the per-cause words (cause 3: cumulative at 84 + 3, previous game day at 104 + 3).
 */
export function predatorLines(
  p: PredatorPanel,
  caught: { yesterday: number; total: number },
): PredatorLine[] {
  return [
    {
      id: 'hunters',
      label: t('predator.panel.hunters'),
      value: formatNumber(p.huntersAlive),
      raw: p.huntersAlive,
    },
    { id: 'bird', label: t('predator.panel.bird'), value: birdLine(p.birdState), raw: p.birdState },
    {
      id: 'caught-yesterday',
      label: t('predator.panel.caughtYesterday'),
      value: formatNumber(caught.yesterday),
      raw: caught.yesterday,
    },
    {
      id: 'caught-total',
      label: t('predator.panel.caughtTotal'),
      value: formatNumber(caught.total),
      raw: caught.total,
    },
  ];
}
