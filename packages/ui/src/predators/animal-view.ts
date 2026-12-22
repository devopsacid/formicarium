/** Title and rows of the inspect card of an animal (part of the lazy predator chunk). */
import { AnimalRowFlag, type AnimalRow } from '@formicarium/protocol';
import { predatorsEn } from '../i18n/predators-en.ts';
import { formatNumber, t, type MessageKey } from '../i18n/index.ts';
import type { InspectRow } from '../inspect/inspect-format.ts';
import { kindDef, type PlaceKindDef } from './model.ts';

export interface AnimalView {
  title: string;
  /** Field-guide entry of the kind (`guide.predator.<id>`). */
  guide: PlaceKindDef['id'] | null;
  rows: InspectRow[];
}

const exists = (key: string): boolean => Object.hasOwn(predatorsEn, key);

/** m:ss from ticks (10 per second). */
function clock(ticks: number): string {
  const s = Math.max(0, Math.round(ticks / 10));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Title and rows of the inspect card of one animal row. */
export function animalView(row: AnimalRow): AnimalView {
  const def = kindDef(row.kind);
  const stateKey = `predator.state.${row.state}`;
  const rows: InspectRow[] = [
    {
      id: 'doing',
      label: t('predator.card.doing'),
      value: exists(stateKey) ? t(stateKey as MessageKey) : '',
      raw: row.state,
    },
    {
      id: 'kills',
      label: t('predator.card.kills'),
      value: formatNumber(row.kills),
      raw: row.kills,
    },
    {
      id: 'origin',
      label: t('predator.card.origin'),
      value: t(
        (row.flags & AnimalRowFlag.PLACED) !== 0
          ? 'predator.card.origin.placed'
          : 'predator.card.origin.wild',
      ),
    },
  ];
  if (row.timer > 0)
    rows.push({
      id: 'timer',
      label: t('predator.card.timer'),
      value: clock(row.timer),
      raw: row.timer,
    });
  return { title: def === undefined ? '' : t(def.name), guide: def?.id ?? null, rows };
}
