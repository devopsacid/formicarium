import { OCCUPANCY_ROW_WORDS, OccWord, RoomFlag, ZoneKind } from '@formicarium/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import {
  deptOfTag,
  roomCardView,
  type RoomCardInput,
  type RoomCardRoom,
} from './room-card-format.ts';

const room = (tag: number, extra: Partial<RoomCardRoom> = {}): RoomCardRoom => ({
  id: 2,
  tag,
  cells: 120,
  x0: 10,
  y0: 20,
  x1: 36,
  y1: 32,
  depthCm: 30,
  temperatureCQ8: 25 * 256,
  humidityQ8: Math.round(0.66 * 256),
  co2Q8: Math.round(0.11 * 256),
  flags: 0,
  ...extra,
});
/** A fixture occupancy row: `words` by `OccWord`. */
const rowOf = (words: Record<number, number>): Int32Array => {
  const r = new Int32Array(OCCUPANCY_ROW_WORDS);
  for (const [k, v] of Object.entries(words)) r[Number(k)] = v;
  return r;
};
const input = (r: RoomCardRoom, row: Int32Array | null, extra: Partial<RoomCardInput> = {}) => ({
  room: r,
  row,
  hungryInNest: 3,
  storeSugarUg: 2400,
  storePreyUg: 310,
  observed: [],
  ...extra,
});
const T = OccWord.TASK_FIRST;

afterEach(() => setLocale('en'));

describe('roomCardView', () => {
  const brood = roomCardView(
    input(
      room(ZoneKind.BROOD, { flags: RoomFlag.PREFERRED_BROOD }),
      rowOf({
        [T + 2]: 7,
        [T]: 3,
        [OccWord.IDLE_REST]: 2,
        [OccWord.IDLE_MILL]: 1,
        [OccWord.EGGS]: 12,
        [OccWord.LARVAE]: 11,
        [OccWord.TAG_MASK]: (1 << ZoneKind.BROOD) | (1 << ZoneKind.STORE) | 1,
      }),
    ),
  );

  it('titles the room by its department and describes its box', () => {
    expect(brood.title).toBe('Brood chamber');
    expect(brood.glyph).toBe('brood');
    expect(brood.meta).toBe('Room 2 · 26 × 12 cm · 30 cm deep');
    expect(brood.flags).toEqual(['preferred brood room']);
    expect(brood.alsoTagged).toBe('Also tagged: Store');
  });

  it('lists the ants by work class, only those present, nurses first', () => {
    expect(brood.total).toBe(10);
    expect(brood.classes.map((c) => [c.id, c.name, c.n])).toEqual([
      [2, 'Nurse', 7],
      [0, 'Idle', 3],
    ]);
    expect(brood.idleSplit).toEqual(['resting 2', 'milling 1']); // feeding 0 is dropped
    expect(brood.attendants).toBeNull();
  });

  it('shows brood by stage and the nest hungry total on a brood room', () => {
    expect(brood.brood).toEqual({
      eggs: 12,
      larvae: 11,
      pupae: 0,
      hungry: '3 hungry in the nest',
    });
    expect(brood.food).toBeNull();
    expect(brood.queen).toBeNull();
  });

  it('formats the climate line from the room words', () => {
    expect(brood.climate).toBe('Climate: 25.0 °C · 66 % · CO₂ 0.11');
  });

  it('says so when a store room is empty, and shows the nest store labelled as such', () => {
    const v = roomCardView(input(room(ZoneKind.STORE), rowOf({})));
    expect(v.classes).toEqual([]);
    expect(v.total).toBe(0);
    expect(v.known).toBe(true);
    expect(v.brood).toBeNull();
    expect(v.food).toEqual({
      label: 'Food in the nest store',
      line: 'Sugar 2.40 mg · Prey 0.31 mg',
    });
  });

  it('queen chamber: attendants, the queen here or away', () => {
    const here = roomCardView(
      input(
        room(ZoneKind.QUEEN),
        rowOf({ [OccWord.QUEENS]: 1, [OccWord.QUEEN_ATTENDANTS]: 4, [T + 2]: 4 }),
      ),
    );
    expect(here.queen).toBe('The queen is here.');
    expect(here.attendants).toBe(4);
    expect(here.total).toBe(5);
    const away = roomCardView(input(room(ZoneKind.QUEEN), rowOf({})));
    expect(away.queen).toBe('The queen is not in her chamber.');
    // a general room with the queen in it: observed, the same line
    expect(roomCardView(input(room(0), rowOf({ [OccWord.QUEENS]: 1 }))).queen).toBe(
      'The queen is here.',
    );
  });

  it('observed uses become lines, with no queen duplicate', () => {
    const v = roomCardView(input(room(0), rowOf({}), { observed: ['brood', 'midden', 'queen'] }));
    expect(v.observed).toEqual(['In use as a nursery', 'Corpses are piling up here']);
  });

  it('knows nothing without a row (no counts, no queen line)', () => {
    const v = roomCardView(input(room(ZoneKind.QUEEN), null));
    expect(v.known).toBe(false);
    expect(v.queen).toBeNull();
    expect(v.attendants).toBeNull();
    expect(v.classes).toEqual([]);
  });

  it('speaks Slovak on a live switch', () => {
    setLocale('sk');
    const v = roomCardView(input(room(ZoneKind.BROOD), rowOf({ [T + 2]: 1 })));
    expect(v.meta).toBe('Komora 2 · 26 × 12 cm · hĺbka 30 cm');
    expect(v.classes[0]?.name).toBe('Ošetrovateľky');
    expect(v.brood?.hungry).toBe('3 hladné v mravenisku');
  });
});

describe('deptOfTag', () => {
  it('maps tags to the chip glyphs, general for the rest', () => {
    expect(deptOfTag(ZoneKind.GRANARY)).toBe('granary');
    expect(deptOfTag(ZoneKind.GENERAL)).toBe('general');
    expect(deptOfTag(11)).toBe('general');
  });
});
