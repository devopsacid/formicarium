import { AnimalKind, BirdState, PlaceRefusal, type PredatorPanel } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { birdLine, predatorLines } from './panel-format.ts';
import './predators-ui.ts';

const panel = (over: Partial<PredatorPanel> = {}): PredatorPanel => ({
  enabled: true,
  colonySmall: false,
  hwm: 3,
  huntersAlive: 4,
  placedAlive: 1,
  killsHunterCum: 0,
  killsBirdCum: 0,
  birdState: BirdState.NONE,
  birdKind: AnimalKind.BIRD,
  birdX: 0,
  birdY: 0,
  birdRadiusPu: 0,
  birdPhaseTicks: 0,
  birdEventsCum: 0,
  placeRefusedCum: 0,
  lastKillTick: -1,
  lastKillX: 0,
  lastKillY: 0,
  placeRefusedWhy: PlaceRefusal.NONE,
  ...over,
});

describe('predator panel lines', () => {
  it('shows hunters, bird, and the kills of yesterday and in total from the death words', () => {
    setLocale('en');
    const lines = predatorLines(panel(), { yesterday: 3, total: 11 });
    expect(lines.map((l) => [l.id, l.value])).toEqual([
      ['hunters', '4'],
      ['bird', 'None now'],
      ['caught-yesterday', '3'],
      ['caught-total', '11'],
    ]);
  });
  it('names the bird phases', () => {
    setLocale('en');
    expect(birdLine(BirdState.CIRCLING)).toBe('Circling overhead');
    expect(birdLine(BirdState.STRIKING)).toBe('Feeding');
    expect(birdLine(BirdState.LEAVING)).toBe('Leaving');
    expect(birdLine(BirdState.NONE)).toBe('None now');
    expect(birdLine(77)).toBe('None now');
  });
  it('is Slovak too', () => {
    setLocale('sk');
    expect(predatorLines(panel(), { yesterday: 0, total: 0 })[1]?.label).toBeTruthy();
    setLocale('en');
  });
});
