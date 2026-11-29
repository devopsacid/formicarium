import { afterEach, describe, expect, it } from 'vitest';
import { fixtureCellInfo } from '@formicarium/protocol';
import { cellView, climateTexts, materialName, roomNotes, tagName } from './cell-format.ts';
import { setLocale } from '../i18n/index.ts';
import { RoomFlag } from '@formicarium/protocol';

afterEach(() => setLocale('en'));
const rows = (v: ReturnType<typeof cellView>): Record<string, string> =>
  Object.fromEntries(v.rows.map((r) => [r.id, r.value]));

describe('cell card', () => {
  it('describes a solid clay cell: material, grains, no exit distance, no room', () => {
    const info = fixtureCellInfo(10, 20);
    const r = rows(cellView(info, 10, 20));
    expect(r['material']).toBe('Clay');
    expect(r['grains']).toBe('8 of 8');
    expect(r['exit']).toBeUndefined();
    expect(r['room']).toBe('None (tunnel or solid)');
    expect(r['flooded']).toBeUndefined();
  });

  it('describes an air cell of the brood chamber with its tag, exit distance and climate', () => {
    const info = fixtureCellInfo(75, 26);
    const v = cellView(info, 75, 26);
    const r = rows(v);
    expect(r['material']).toBe('Dug air');
    expect(r['tag']).toBe('Brood chamber');
    expect(r['exit']).toBe(`${info.exitDistanceCm} cm`);
    expect(r['room']).toMatch(/^Room 2, /);
    expect(r['temperature']).toBe('25.0 °C');
    expect(r['humidity']).toBe('66 %');
    expect(r['notes']).toBe('preferred brood room');
    expect(r['flooded']).toBe('No');
    expect(r['position']).toBe('75 cm across, 26 cm down');
  });

  it('flags a flooded store and says rows above the ground are above it', () => {
    const info = fixtureCellInfo(35, 38);
    const r = rows(cellView(info, 35, 38));
    expect(r['flooded']).toBe('Yes');
    expect(r['notes']).toContain('flooded');
    expect(rows(cellView(fixtureCellInfo(60, -2), 60, -2))['position']).toBe(
      '60 cm across, 2 cm above ground',
    );
  });

  it('marks a partly dug cell and a marked cell', () => {
    const half = fixtureCellInfo(49, 36); // CLAY, 3 grains, DIG_MARK
    const r = rows(cellView(half, 49, 36));
    expect(r['grains']).toBe('3 of 8');
    expect(r['marks']).toBe('dig');
  });

  it('is Slovak when the language is', () => {
    setLocale('sk');
    const info = fixtureCellInfo(75, 26);
    const r = rows(cellView(info, 75, 26));
    expect(r['material']).toBe('Vykopaný priestor');
    expect(r['flooded']).toBe('Nie');
    expect(r['temperature']).toBe('25,0 °C');
  });

  it('has names for every material id and tag, and falls back for an unknown id', () => {
    for (let m = 0; m < 9; m++) expect(materialName(m)).not.toBe('');
    expect(tagName(2)).toBe('Brood chamber');
    expect(tagName(99)).toBe('General');
    expect(materialName(14)).toBe('Bedrock');
  });

  it('formats climate words and notes', () => {
    expect(
      climateTexts({ roomTemperatureCQ8: 22 * 256, roomHumidityQ8: 128, roomCo2Q8: 64 }),
    ).toEqual({
      temperature: '22.0 °C',
      humidity: '50 %',
      co2: '0.25',
    });
    expect(roomNotes(RoomFlag.PREFERRED_PUPA | RoomFlag.UNSTABLE_CEILING_MOIST)).toHaveLength(2);
  });
});
