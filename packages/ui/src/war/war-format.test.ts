import { WarState, type WarColonyRow, type WarPanel } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  aliveSummary,
  colonyLetter,
  durationMinutes,
  isObserver,
  isWar,
  nestStateKey,
  outcomeOf,
  playerColonyOf,
  pressurePercent,
  profileKey,
  reasonKey,
  statValue,
} from './war-format.ts';
import { createWarStore, samePanel } from './war-store.ts';

const row = (patch: Partial<WarColonyRow> = {}): WarColonyRow => ({
  alive: 10,
  inside: 2,
  fighting: 3,
  injured: 1,
  deadCum: 4,
  killsCum: 5,
  foodStore: 60,
  foodDeliveredCum: 50,
  corpsesRetrievedCum: 1,
  raidPressureQ8: 0,
  nestState: 0,
  control: 1,
  profileId: 1,
  startAnts: 14,
  ...patch,
});
const panel = (patch: Partial<WarPanel> = {}): WarPanel => ({
  state: WarState.RUNNING,
  colonyCount: 2,
  playerColony: 0,
  winner: 255,
  endReason: 0,
  endTick: 0,
  maxTick: 7200,
  colonies: [row(), row({ alive: 7 })],
  ...patch,
});

describe('war format', () => {
  it('knows a war from a normal scenario', () => {
    expect(isWar(null)).toBe(false);
    expect(isWar(panel({ state: WarState.NONE, colonyCount: 0, colonies: [] }))).toBe(false);
    expect(isWar(panel())).toBe(true);
    expect(isWar(panel({ state: WarState.ENDED }))).toBe(true);
  });

  it('reads observer mode from the player colony word', () => {
    expect(isObserver(panel({ playerColony: 255 }))).toBe(true);
    expect(playerColonyOf(panel({ playerColony: 255 }))).toBeNull();
    expect(playerColonyOf(panel({ playerColony: 0 }))).toBe(0);
    expect(playerColonyOf(panel({ playerColony: 9 }))).toBeNull();
    expect(playerColonyOf(null)).toBeNull();
  });

  it('names the outcome: running, a winner or a draw', () => {
    expect(outcomeOf(panel())).toEqual({ kind: 'running' });
    expect(outcomeOf(panel({ state: WarState.ENDED, winner: 1, endReason: 1 }))).toEqual({
      kind: 'win',
      colony: 1,
    });
    expect(outcomeOf(panel({ state: WarState.ENDED, winner: 255, endReason: 3 }))).toEqual({
      kind: 'draw',
    });
    expect(outcomeOf(panel({ state: WarState.ENDED, winner: 7 }))).toEqual({ kind: 'draw' });
  });

  it('maps reasons, nest states and profiles to message keys', () => {
    expect(reasonKey(1)).toBe('war.reason.elimination');
    expect(reasonKey(2)).toBe('war.reason.raidedOut');
    expect(reasonKey(3)).toBe('war.reason.timeout');
    expect(reasonKey(0)).toBeNull();
    expect(nestStateKey(0)).toBe('war.nest.ok');
    expect(nestStateKey(1)).toBe('war.nest.underAttack');
    expect(nestStateKey(2)).toBe('war.nest.breached');
    expect(nestStateKey(3)).toBe('war.nest.raidedOut');
    expect(nestStateKey(99)).toBe('war.nest.ok');
    expect(profileKey(1)).toBe('war.profile.lasiusNiger');
    expect(profileKey(2)).toBe('war.profile.tetramoriumCaespitum');
    expect(profileKey(77)).toBe('war.profile.generic');
  });

  it('turns ticks into minutes and pressure into percent', () => {
    expect(durationMinutes(600)).toBe(1);
    expect(durationMinutes(1500)).toBe(2.5);
    expect(durationMinutes(12_000)).toBe(20);
    expect(durationMinutes(-5)).toBe(0);
    expect(pressurePercent(0)).toBe(0);
    expect(pressurePercent(255)).toBe(100);
    expect(pressurePercent(128)).toBe(50);
    expect(pressurePercent(9999)).toBe(100);
  });

  it('reads the stat rows and the folded summary', () => {
    const r = row();
    expect(statValue(r, 'alive')).toBe(10);
    expect(statValue(r, 'dead')).toBe(4);
    expect(statValue(r, 'kills')).toBe(5);
    expect(statValue(r, 'food')).toBe(60);
    expect(aliveSummary(panel())).toBe('10 : 7');
    expect(colonyLetter(0)).toBe('A');
    expect(colonyLetter(1)).toBe('B');
  });

  it('compares panels word for word', () => {
    expect(samePanel(panel(), panel())).toBe(true);
    expect(samePanel(panel(), panel({ colonies: [row(), row({ alive: 6 })] }))).toBe(false);
    expect(samePanel(panel(), panel({ endTick: 1 }))).toBe(false);
    expect(samePanel(null, panel())).toBe(false);
    expect(samePanel(null, null)).toBe(true);
  });

  it('keeps the war store state and tells subscribers', () => {
    const store = createWarStore();
    const seen: number[] = [];
    store.subscribe((s) => seen.push(s.overlayColony));
    store.set({ overlayColony: 1 });
    expect(store.get()).toMatchObject({ overlayColony: 1, bannerDismissed: false, open: true });
    expect(seen).toEqual([1]);
  });
});
