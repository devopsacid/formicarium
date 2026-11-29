import { GRAINS_PER_CELL, Material, MarkBit, RoomFlag, type CellInfo } from '@formicarium/protocol';
import { en } from '../i18n/en.ts';
import { formatNumber, t, type MessageKey } from '../i18n/index.ts';
import type { InspectRow } from './inspect-format.ts';

const MATERIAL_KEYS = [
  'air',
  'topsoil',
  'clay',
  'sand',
  'loose',
  'root',
  'stone',
  'wood',
  'bedrock',
] as const;

const exists = (key: string): boolean => Object.hasOwn(en, key);

/** Name of a zone tag (0 = general), from the nest zone names. */
export function tagName(tag: number): string {
  return t(
    (exists(`inspect.zone.${tag}`) ? `inspect.zone.${tag}` : 'inspect.zone.0') as MessageKey,
  );
}

export function materialName(material: number): string {
  const name = MATERIAL_KEYS[material];
  return name === undefined ? t('nest.material.bedrock') : t(`nest.material.${name}` as MessageKey);
}

/** Room climate words as display values (degrees C, percent, CO2 index). */
export function climateTexts(
  info: Pick<CellInfo, 'roomTemperatureCQ8' | 'roomHumidityQ8' | 'roomCo2Q8'>,
): {
  temperature: string;
  humidity: string;
  co2: string;
} {
  return {
    temperature: t('climate.value.temperature', {
      value: formatNumber(info.roomTemperatureCQ8 / 256, 1),
    }),
    humidity: t('climate.value.humidity', {
      value: formatNumber((info.roomHumidityQ8 / 256) * 100, 0),
    }),
    co2: formatNumber(info.roomCo2Q8 / 256, 2),
  };
}

/** The room flags of a cell card as readable notes. */
export function roomNotes(flags: number): string[] {
  const notes: string[] = [];
  if ((flags & RoomFlag.FLOODED) !== 0) notes.push(t('inspect.cell.note.flooded'));
  if ((flags & RoomFlag.PREFERRED_BROOD) !== 0) notes.push(t('inspect.cell.note.preferredBrood'));
  if ((flags & RoomFlag.PREFERRED_PUPA) !== 0) notes.push(t('inspect.cell.note.preferredPupa'));
  if ((flags & RoomFlag.UNSTABLE_CEILING_MOIST) !== 0)
    notes.push(t('inspect.cell.note.unstableCeiling'));
  return notes;
}

function markNames(bits: number): string {
  const names: string[] = [];
  if ((bits & MarkBit.DIG_MARK) !== 0) names.push(t('inspect.cell.mark.dig'));
  if ((bits & MarkBit.FILL_MARK) !== 0) names.push(t('inspect.cell.mark.fill'));
  if ((bits & MarkBit.WET) !== 0) names.push(t('inspect.cell.mark.wet'));
  return names.length === 0 ? t('inspect.cell.marks.none') : names.join(', ');
}

export interface CellView {
  title: string;
  rows: InspectRow[];
}

/**
 * Rows of the soil cell card: material, grains left, tag, marks, distance to the exit and, when
 * the cell lies in a listed room, the room and its climate (ADR-006 section 11.2 `cellInfo`).
 * `x` and `y` are the cell in section coordinates (`y` negative above the ground line).
 */
export function cellView(info: CellInfo, x: number, y: number): CellView {
  const rows: InspectRow[] = [];
  const row = (r: InspectRow): void => void rows.push(r);
  const solid = info.grains > 0;
  row({
    id: 'position',
    label: t('inspect.cell.position'),
    value:
      y >= 0
        ? t('inspect.cell.positionValue', { x, y })
        : t('inspect.cell.positionAbove', { x, y: -y }),
  });
  row({
    id: 'material',
    label: t('inspect.cell.material'),
    value: materialName(solid ? info.material : Material.AIR),
    raw: solid ? info.material : Material.AIR,
  });
  if (solid) {
    row({
      id: 'grains',
      label: t('inspect.cell.grains'),
      value: t('inspect.cell.grainsValue', { n: info.grains, max: GRAINS_PER_CELL }),
      percent: Math.round((info.grains * 100) / GRAINS_PER_CELL),
      raw: info.grains,
    });
  }
  row({ id: 'tag', label: t('inspect.cell.tag'), value: tagName(info.tag), raw: info.tag });
  row({
    id: 'marks',
    label: t('inspect.cell.marks'),
    value: markNames(info.markBits),
    raw: info.markBits,
  });
  if (!solid && y >= 0) {
    row({
      id: 'exit',
      label: t('inspect.cell.exit'),
      value:
        info.exitDistanceCm < 0
          ? t('inspect.cell.exit.unreachable')
          : t('inspect.cell.exitValue', { n: info.exitDistanceCm }),
      raw: info.exitDistanceCm,
      warn: info.exitDistanceCm < 0,
    });
  }
  row({
    id: 'room',
    label: t('inspect.cell.room'),
    value:
      info.roomId === 0
        ? t('inspect.cell.room.none')
        : t('inspect.cell.roomValue', { id: info.roomId, n: info.roomCells }),
    raw: info.roomId,
  });
  if (info.roomId !== 0) {
    const c = climateTexts(info);
    row({
      id: 'temperature',
      label: t('inspect.cell.temperature'),
      value: c.temperature,
      raw: info.roomTemperatureCQ8,
    });
    row({
      id: 'humidity',
      label: t('inspect.cell.humidity'),
      value: c.humidity,
      raw: info.roomHumidityQ8,
    });
    row({ id: 'co2', label: t('inspect.cell.co2'), value: c.co2, raw: info.roomCo2Q8 });
    const notes = roomNotes(info.roomFlags);
    if (notes.length > 0)
      row({
        id: 'notes',
        label: t('inspect.cell.notes'),
        value: notes.join(', '),
        raw: info.roomFlags,
      });
  }
  if (!solid) {
    row({
      id: 'flooded',
      label: t('inspect.cell.flooded'),
      value: t(info.flooded ? 'inspect.cell.yes' : 'inspect.cell.no'),
      raw: info.flooded ? 1 : 0,
      warn: info.flooded,
    });
  }
  return { title: t('inspect.cell.title'), rows };
}
