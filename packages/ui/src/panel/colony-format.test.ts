import {
  ColonyFlag,
  DeathCause,
  QueenState,
  TaskId,
  fixtureColonyPanel,
  type ColonyPanel,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  broodStages,
  dayBalance,
  deathSlices,
  formatMass,
  idleShare,
  pyramidRows,
  q8Percent,
  queenStatus,
  shareOf,
  storeRow,
  taskSlices,
} from './colony-format.ts';

const panel = (patch: Partial<ColonyPanel> = {}): ColonyPanel =>
  ({ ...fixtureColonyPanel(), ...patch }) as ColonyPanel;

describe('formatMass', () => {
  it('shows micrograms as mg with precision that shrinks as the value grows', () => {
    expect(formatMass(2400)).toEqual({ value: '2.40', unit: 'mg' });
    expect(formatMass(310)).toEqual({ value: '0.31', unit: 'mg' });
    expect(formatMass(12_345)).toEqual({ value: '12.3', unit: 'mg' });
    expect(formatMass(456_789)).toEqual({ value: '457', unit: 'mg' });
  });
  it('switches to grams at 1,000 mg and keeps zero and negatives readable', () => {
    expect(formatMass(1_234_000)).toEqual({ value: '1.23', unit: 'g' });
    expect(formatMass(0)).toEqual({ value: '0', unit: 'mg' });
    expect(formatMass(-5)).toEqual({ value: '0', unit: 'mg' });
  });
});

describe('percentages', () => {
  it('rounds a Q8 fraction to a whole percent and clamps it', () => {
    expect(q8Percent(96)).toBe(38);
    expect(q8Percent(256)).toBe(100);
    expect(q8Percent(400)).toBe(100);
    expect(q8Percent(-3)).toBe(0);
  });
  it('shareOf is 0 for an empty whole', () => {
    expect(shareOf(1, 4)).toBe(25);
    expect(shareOf(3, 0)).toBe(0);
  });
  it('idle share is idle workers over all workers', () => {
    expect(idleShare(panel())).toBe(24); // 10 of 41
    expect(idleShare(panel({ workers: 0, taskCount: [0, 0, 0, 0, 0, 0, 0, 0] }))).toBe(0);
  });
});

describe('queenStatus', () => {
  it('a fed queen with a laying rate is laying', () => {
    expect(queenStatus(panel())).toBe('laying');
  });
  it('alive with no laying rate is resting', () => {
    const p = panel();
    expect(queenStatus({ ...p, queen: { ...p.queen, layRatePerGameDay: 0 } })).toBe('resting');
  });
  it('a low reserve wins over laying: she is starving', () => {
    const p = panel();
    expect(queenStatus({ ...p, queen: { ...p.queen, reserveQ8: 40 } })).toBe('starving');
  });
  it('dead, and none or the orphan flag, are reported as such', () => {
    const p = panel();
    expect(queenStatus({ ...p, queen: { ...p.queen, state: QueenState.DEAD } })).toBe('dead');
    expect(queenStatus({ ...p, queen: { ...p.queen, state: QueenState.NONE } })).toBe('absent');
    expect(queenStatus({ ...p, flags: ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ABSENT })).toBe(
      'absent',
    );
  });
});

describe('pyramidRows', () => {
  it('lists the deciles oldest first with widths relative to the largest', () => {
    const rows = pyramidRows(panel());
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({ decile: 9, count: 0, width: 0 });
    expect(rows[9]).toEqual({ decile: 0, count: 6, width: 67 });
    expect(rows.find((r) => r.decile === 1)?.width).toBe(100);
  });
  it('an empty colony has zero-width rows', () => {
    expect(pyramidRows(panel({ ageDecile: [] })).every((r) => r.width === 0)).toBe(true);
  });
});

describe('taskSlices', () => {
  it('keeps the non-zero tasks in id order with their share of the workers', () => {
    const s = taskSlices(panel());
    expect(s.map((x) => x.id)).toEqual([
      TaskId.IDLE,
      TaskId.FORAGE,
      TaskId.NURSE,
      TaskId.UNDERTAKE,
      TaskId.GUARD,
    ]);
    expect(s.map((x) => x.count)).toEqual([10, 12, 14, 2, 3]);
    expect(s[2]?.share).toBe(34);
  });
});

describe('deathSlices and dayBalance', () => {
  it('lists yesterday’s deaths by cause, largest first, ties by cause id', () => {
    expect(deathSlices(panel().prevDayDeaths)).toEqual([
      { cause: DeathCause.AGE, count: 2, share: 50 },
      { cause: DeathCause.CANNIBALISED, count: 1, share: 25 },
      { cause: DeathCause.OUTSIDE, count: 1, share: 25 },
    ]);
    expect(deathSlices([])).toEqual([]);
  });
  it('the day balance is new workers minus adult deaths', () => {
    expect(dayBalance(panel())).toEqual({
      laid: 22,
      born: 9,
      adultDeaths: 3,
      broodDeaths: 1,
      net: 6,
    });
  });
});

describe('storeRow', () => {
  it('fills against the colony target', () => {
    expect(storeRow(2400, 3000)).toEqual({ mass: { value: '2.40', unit: 'mg' }, fill: 80 });
    expect(storeRow(4000, 3000).fill).toBe(100);
    expect(storeRow(10, 0).fill).toBe(0);
  });
});

describe('broodStages', () => {
  it('eggs, larvae and pupae now, then new workers of the last day', () => {
    expect(broodStages(panel())).toEqual([
      { id: 'eggs', count: 12 },
      { id: 'larvae', count: 11 },
      { id: 'pupae', count: 7 },
      { id: 'eclosed', count: 9 },
    ]);
  });
});
