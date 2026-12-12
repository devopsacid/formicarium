import { DeathCause, TICKS_PER_DAY, type InspectInfo } from '@formicarium/protocol';
import { en } from '../i18n/en.ts';
import { formatNumber, formatPercent, t, type MessageKey } from '../i18n/index.ts';
import { surfaceKey } from '../view3d/surface-names.ts';
import { formatMass, massText, massValue } from '../panel/colony-format.ts';

/**
 * Entity `kind` word of the inspect vector: the sim's store `Kind` (ADR-008 c.1). The brood kind
 * covers egg, larva and pupa, told apart by `broodStage`.
 */
export const InspectKind = {
  NONE: 0,
  WORKER: 1,
  QUEEN: 2,
  MALE: 3,
  GYNE: 4,
  BROOD: 5,
  CORPSE: 6,
} as const;

/** Task ids that carry a state name table (`inspect.state.<task>.<state>`). */
const STATE_TASKS: ReadonlySet<number> = new Set([0, 1]);
const STATE_COUNT: Readonly<Record<number, number>> = { 0: 3, 1: 7 };
const TASK_NAME_COUNT = 8;

export interface InspectRow {
  id: string;
  label: string;
  value: string;
  /** A fill bar next to the value, 0..100. */
  percent?: number;
  /** Raw number for tests and assistive hooks. */
  raw?: number;
  warn?: boolean;
}

export interface InspectView {
  title: string;
  kindId: number;
  alive: boolean;
  starving: boolean;
  rows: InspectRow[];
}

export const clampPct = (v: number): number => Math.min(100, Math.max(0, Math.round(v)));

/** `part` of `whole` as a whole percent, 0 when the whole is not positive. */
export function fillPercent(part: number, whole: number): number {
  return whole > 0 ? clampPct((part * 100) / whole) : 0;
}

/** Game days with one decimal: 150,000 ticks of 7,200 per day is 20.8. */
export function formatDays(ticks: number): string {
  return formatNumber(Math.max(0, ticks) / TICKS_PER_DAY, 1);
}

const nanoToMass = (ng: number): string => massText(formatMass(ng / 1000));

/** True when the catalog has `key`: an id from a newer sim than this UI falls back to a generic text. */
const exists = (key: string): boolean => Object.hasOwn(en, key);

/** Title and rows of the card of one entity answer. `starving` is the snapshot flag, if known. */
export function inspectView(info: InspectInfo, alive: boolean, starving: boolean): InspectView {
  const kind = info.kind;
  const kindKnown = exists(`inspect.kind.${kind}`) ? kind : InspectKind.NONE;
  let title = t(`inspect.kind.${kindKnown}` as MessageKey);
  const rows: InspectRow[] = [];
  const row = (r: InspectRow): void => void rows.push(r);

  const isAdult = kind === InspectKind.WORKER || kind === InspectKind.QUEEN;
  if (kind === InspectKind.BROOD) {
    const stageKey = `inspect.brood.${info.broodStage}`;
    if (exists(stageKey)) title = t(stageKey as MessageKey);
  }
  if (kind === InspectKind.WORKER) {
    const caste = `inspect.caste.${info.caste}`;
    row({
      id: 'caste',
      label: t('inspect.caste'),
      value: exists(caste) ? t(caste as MessageKey) : t('inspect.caste.0'),
      raw: info.caste,
    });
    const task = info.task >= 0 && info.task < TASK_NAME_COUNT ? info.task : 0;
    row({
      id: 'task',
      label: t('inspect.task'),
      value: t(`colony.task.${task}` as MessageKey),
      raw: info.task,
    });
    if (
      STATE_TASKS.has(info.task) &&
      info.taskState >= 0 &&
      info.taskState < (STATE_COUNT[info.task] ?? 0)
    ) {
      row({
        id: 'state',
        label: t('inspect.doing'),
        value: t(`inspect.state.${info.task}.${info.taskState}` as MessageKey),
        raw: info.taskState,
      });
    }
  }
  if (kind !== InspectKind.CORPSE && info.lifespanTicks > 0) {
    row({
      id: 'age',
      label: t('inspect.age'),
      value: t('inspect.ageValue', {
        age: formatDays(info.ageTicks),
        life: formatDays(info.lifespanTicks),
      }),
      percent: fillPercent(info.ageTicks, info.lifespanTicks),
      raw: info.ageTicks,
    });
  } else if (kind !== InspectKind.CORPSE && info.ageTicks > 0) {
    row({
      id: 'age',
      label: t('inspect.age'),
      value: t('inspect.ageOnly', { age: formatDays(info.ageTicks) }),
      raw: info.ageTicks,
    });
  }
  if (isAdult && info.cropCap > 0) {
    const pct = fillPercent(info.crop, info.cropCap);
    row({
      id: 'crop',
      label: t('inspect.crop'),
      value: formatPercent(pct),
      percent: pct,
      raw: pct,
    });
  }
  if (isAdult && info.reserveCap > 0) {
    const pct = fillPercent(info.reserve, info.reserveCap);
    row({
      id: 'reserve',
      label: t('inspect.reserve'),
      value: formatPercent(pct),
      percent: pct,
      raw: pct,
    });
  }
  if (kind === InspectKind.WORKER) {
    const carried = exists(`inspect.carried.${info.carriedType}`) ? info.carriedType : 0;
    const name = t(`inspect.carried.${carried}` as MessageKey);
    const withMass = (carried === 1 || carried === 2 || carried === 3) && info.carriedAmount > 0;
    row({
      id: 'carrying',
      label: t('inspect.carrying'),
      value: withMass ? `${name} (${nanoToMass(info.carriedAmount)})` : name,
      raw: carried,
    });
  }
  if (kind === InspectKind.BROOD) {
    const pct = clampPct((info.broodProgressQ16 * 100) / 65536);
    row({
      id: 'growth',
      label: t('inspect.growth'),
      value: formatPercent(pct),
      percent: pct,
      raw: pct,
    });
    if (info.broodStage === 1) {
      const fed = fillPercent(info.broodFed, info.broodNeed);
      row({
        id: 'protein',
        label: t('inspect.protein'),
        value: t('inspect.protein.of', {
          fed: nanoToMass(info.broodFed),
          need: nanoToMass(info.broodNeed),
        }),
        percent: fed,
        raw: fed,
      });
      if (info.cropCap > 0) {
        const pct2 = fillPercent(info.crop, info.cropCap);
        row({
          id: 'crop',
          label: t('inspect.crop'),
          value: formatPercent(pct2),
          percent: pct2,
          raw: pct2,
        });
      }
    }
  }
  if (kind === InspectKind.CORPSE) {
    const cause = KNOWN_CAUSES.has(info.deathCause) ? info.deathCause : 0;
    row({
      id: 'cause',
      label: t('inspect.cause'),
      value: t(`colony.cause.${cause}` as MessageKey),
      raw: info.deathCause,
    });
  }
  return {
    title,
    kindId: kind,
    alive,
    starving: starving && alive && kind === InspectKind.WORKER,
    rows,
  };
}

const KNOWN_CAUSES: ReadonlySet<number> = new Set(Object.values(DeathCause));

export interface PileCardInput {
  nutrient: number;
  stockUg: number;
  capUg: number;
  /** Position on the surface, cm (for "centre the view"). */
  xCm?: number;
  yCm?: number;
}

/** Rows of a food pile card: its food and the stock against its capacity. */
export function pileView(pile: PileCardInput): { title: string; rows: InspectRow[] } {
  const stock = formatMass(pile.stockUg);
  const cap = formatMass(pile.capUg);
  const pct = fillPercent(pile.stockUg, pile.capUg);
  return {
    title: t('inspect.pile.title'),
    rows: [
      {
        id: 'food',
        label: t('inspect.pile.food'),
        value: t(pile.nutrient === 1 ? 'colony.food.prey' : 'colony.food.sugar'),
        raw: pile.nutrient,
      },
      {
        id: 'stock',
        label: t('inspect.pile.stock'),
        value: t('inspect.pile.stockOf', {
          value: massValue(stock),
          unit: stock.unit,
          cap: massValue(cap),
          capUnit: cap.unit,
        }),
        percent: pct,
        raw: pct,
      },
    ],
  };
}

/** Rows of a nest zone card: its kind and size in cm (rectangle in pu). */
export function zoneView(zone: { kind: number; x0: number; y0: number; x1: number; y1: number }): {
  title: string;
  rows: InspectRow[];
} {
  const kindKey = `inspect.zone.${zone.kind}`;
  const w = Math.round(((zone.x1 - zone.x0) * 10) / 256) / 10;
  const h = Math.round(((zone.y1 - zone.y0) * 10) / 256) / 10;
  return {
    title: t('inspect.zone.title'),
    rows: [
      {
        id: 'kind',
        label: t('inspect.zone.kind'),
        value: t((exists(kindKey) ? kindKey : 'inspect.zone.0') as MessageKey),
        raw: zone.kind,
      },
      {
        id: 'size',
        label: t('inspect.zone.size'),
        value: t('inspect.zone.sizeValue', { w, h }),
      },
    ],
  };
}

/** One hq (1/4 mm) in cm. */
const HQ_CM = 0.025;

/** Card of a ground point of an environment world: the surface kind, and the water depth when wet. */
export function groundView(
  feature: number,
  depthHq: number,
): { title: string; rows: InspectRow[] } {
  const rows: InspectRow[] = [
    {
      id: 'surface',
      label: t('inspect.ground.surface'),
      value: t(surfaceKey(feature) ?? 'surface.bare'),
      raw: feature,
    },
  ];
  if (depthHq > 0)
    rows.push({
      id: 'water',
      label: t('inspect.ground.water'),
      value: t('inspect.ground.depthValue', { value: formatNumber(depthHq * HQ_CM, 1) }),
      raw: depthHq,
    });
  return { title: t('inspect.ground.title'), rows };
}
