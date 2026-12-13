/**
 * The room card (docs/design/nest-detail-view.md 3.3): what a room of the viewed nest says about
 * itself, from its `SoilRoom` and its `occupancy` row (ADR-014). Pure: the view model is built
 * from plain numbers, so a fixture occupancy row tests it. Lives in the lazy chunk of the card.
 */
import { OccWord, RoomFlag, ZoneKind } from '@formicarium/protocol';
import { formatMass, massText } from '../panel/colony-format.ts';
import { formatNumber, plural, t, getLocale, type MessageKey } from '../i18n/index.ts';

/** A room of the soil message (plain numbers; the page copies them out of the reader). */
export interface RoomCardRoom {
  id: number;
  tag: number;
  cells: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depthCm: number;
  temperatureCQ8: number;
  humidityQ8: number;
  co2Q8: number;
  flags: number;
}

/** What the page hands the card: one room, its occupancy row and the nest-level numbers. */
export interface RoomCardInput {
  room: RoomCardRoom;
  /** The room's occupancy row (`OccWord` words), or null while the worker has not sent one. */
  row: ArrayLike<number> | null;
  /** Hungry larvae of the whole nest (shown on brood rooms, labelled as the nest total). */
  hungryInNest: number;
  storeSugarUg: number;
  storePreyUg: number;
  /** Observed uses that the room's tag does not name (held for 0.75 s). */
  observed: readonly ('brood' | 'midden' | 'queen')[];
}

/** Department glyph names, the chip's (render `GlyphName`). */
export type DeptGlyph =
  'general' | 'queen' | 'brood' | 'pupa' | 'store' | 'granary' | 'midden' | 'entry' | 'guard';

export function deptOfTag(tag: number): DeptGlyph {
  switch (tag) {
    case ZoneKind.QUEEN:
      return 'queen';
    case ZoneKind.BROOD:
      return 'brood';
    case ZoneKind.PUPA:
      return 'pupa';
    case ZoneKind.STORE:
      return 'store';
    case ZoneKind.GRANARY:
      return 'granary';
    case ZoneKind.MIDDEN:
      return 'midden';
    case ZoneKind.ENTRY:
      return 'entry';
    case ZoneKind.GUARD:
      return 'guard';
    default:
      return 'general';
  }
}

/** Zone tags 1..8 and the `nest.zone.*` suffix of their short names. */
const ZONE_SUFFIX: Readonly<Record<number, string>> = {
  [ZoneKind.QUEEN]: 'queen',
  [ZoneKind.BROOD]: 'brood',
  [ZoneKind.STORE]: 'store',
  [ZoneKind.MIDDEN]: 'midden',
  [ZoneKind.ENTRY]: 'entry',
  [ZoneKind.PUPA]: 'pupa',
  [ZoneKind.GUARD]: 'guard',
  [ZoneKind.GRANARY]: 'granary',
};

export interface TaskRow {
  /** `TaskId` 0..8. */
  id: number;
  name: string;
  n: number;
}

export interface RoomCardView {
  tag: number;
  glyph: DeptGlyph;
  title: string;
  meta: string;
  /** Flag tags: flooded, preferred brood room, ... */
  flags: string[];
  /** "Also tagged: ..." or null. */
  alsoTagged: string | null;
  /** True once an occupancy row is known. */
  known: boolean;
  /** Ants in the room (workers, queens, alates). */
  total: number;
  classes: TaskRow[];
  /** Parts of the idle split with a count above zero. */
  idleSplit: string[];
  /** Nurses attending the queen (queen room), or null. */
  attendants: number | null;
  brood: { eggs: number; larvae: number; pupae: number; hungry: string | null } | null;
  /** The queen line: "is here", "is not in her chamber" or null. */
  queen: string | null;
  observed: string[];
  food: { label: string; line: string } | null;
  climate: string;
}

const n0 = (v: number): number => (Number.isFinite(v) ? v : 0);

/** Task ids in card order (the work legend's). */
const TASK_ORDER: readonly number[] = [2, 0, 1, 3, 4, 5, 6, 7, 8];

export function roomCardView(input: RoomCardInput): RoomCardView {
  const { room, row } = input;
  const w = (word: number): number => n0(row?.[word] ?? 0);
  const widthCm = room.x1 - room.x0;
  const heightCm = room.y1 - room.y0;
  const tagKey = `inspect.zone.${ZONE_SUFFIX[room.tag] === undefined ? 0 : room.tag}`;
  const flags: string[] = [];
  if ((room.flags & RoomFlag.FLOODED) !== 0) flags.push(t('inspect.cell.note.flooded'));
  if ((room.flags & RoomFlag.PREFERRED_BROOD) !== 0)
    flags.push(t('inspect.cell.note.preferredBrood'));
  if ((room.flags & RoomFlag.PREFERRED_PUPA) !== 0)
    flags.push(t('inspect.cell.note.preferredPupa'));
  if ((room.flags & RoomFlag.UNSTABLE_CEILING_MOIST) !== 0)
    flags.push(t('inspect.cell.note.unstableCeiling'));

  const mask = w(OccWord.TAG_MASK);
  const others = Object.keys(ZONE_SUFFIX)
    .map(Number)
    .filter((tag) => tag !== room.tag && (mask & (1 << tag)) !== 0)
    .map((tag) => t(`nest.zone.${ZONE_SUFFIX[tag]}` as MessageKey));
  const alsoTagged =
    others.length === 0
      ? null
      : t('room.alsoTagged', {
          tags: new Intl.ListFormat(getLocale(), { style: 'long', type: 'conjunction' }).format(
            others,
          ),
        });

  const classes: TaskRow[] = [];
  let workers = 0;
  for (const id of TASK_ORDER) {
    const n = w(OccWord.TASK_FIRST + id);
    workers += n;
    if (n > 0) classes.push({ id, name: t(`colony.task.${id}` as MessageKey), n });
  }
  const queens = w(OccWord.QUEENS);
  const idleSplit: string[] = [];
  if (w(OccWord.IDLE_REST) > 0) idleSplit.push(t('room.idle.rest', { n: w(OccWord.IDLE_REST) }));
  if (w(OccWord.IDLE_MILL) > 0) idleSplit.push(t('room.idle.mill', { n: w(OccWord.IDLE_MILL) }));
  if (w(OccWord.IDLE_FEED) > 0) idleSplit.push(t('room.idle.feed', { n: w(OccWord.IDLE_FEED) }));

  const eggs = w(OccWord.EGGS);
  const larvae = w(OccWord.LARVAE);
  const pupae = w(OccWord.PUPAE);
  const broodRoom = room.tag === ZoneKind.BROOD || room.tag === ZoneKind.PUPA;
  const brood =
    row !== null && (eggs + larvae + pupae > 0 || broodRoom)
      ? {
          eggs,
          larvae,
          pupae,
          hungry:
            room.tag === ZoneKind.BROOD && input.hungryInNest > 0
              ? plural('room.hungryNest', input.hungryInNest)
              : null,
        }
      : null;

  let queen: string | null = null;
  if (row !== null) {
    if (queens > 0) queen = t('room.queen');
    else if (room.tag === ZoneKind.QUEEN) queen = t('room.queenAway');
  }

  const observed: string[] = [];
  for (const use of input.observed) {
    if (use === 'brood') observed.push(t('room.observed.brood'));
    else if (use === 'midden') observed.push(t('room.observed.corpses'));
  }

  const storeRoom = room.tag === ZoneKind.STORE || room.tag === ZoneKind.GRANARY;
  const food = storeRoom
    ? {
        label: t('room.nestStore'),
        line: t('room.foodLine', {
          sugar: massText(formatMass(input.storeSugarUg)),
          prey: massText(formatMass(input.storePreyUg)),
        }),
      }
    : null;

  return {
    tag: room.tag,
    glyph: deptOfTag(room.tag),
    title: t(tagKey as MessageKey),
    meta: t('room.meta', {
      id: room.id,
      w: formatNumber(widthCm),
      h: formatNumber(heightCm),
      depth: formatNumber(room.depthCm),
    }),
    flags,
    alsoTagged,
    known: row !== null,
    total: workers + queens + w(OccWord.ALATES),
    classes,
    idleSplit,
    attendants: room.tag === ZoneKind.QUEEN && row !== null ? w(OccWord.QUEEN_ATTENDANTS) : null,
    brood,
    queen,
    observed,
    food,
    climate: t('room.climate', {
      t: t('climate.value.temperature', { value: formatNumber(room.temperatureCQ8 / 256, 1) }),
      h: t('climate.value.humidity', { value: formatNumber((room.humidityQ8 / 256) * 100, 0) }),
      c: formatNumber(room.co2Q8 / 256, 2),
    }),
  };
}
