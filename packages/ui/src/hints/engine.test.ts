import { NestWarState, PheromoneType, WarState } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../hud-store.ts';
import { makeFacts, stroke } from '../tutorial/testing.ts';
import { BUDGET_PER_LOAD, COOLDOWN_PLAY_MS, createHintEngine } from './engine.ts';
import { HINTS_KEY, readStored } from './storage.ts';
import type { HintFacts } from './types.ts';

function store(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

function facts(over: Partial<HintFacts> = {}): HintFacts {
  return {
    ...makeFacts({ paused: false, tick: 1000 }),
    scenario: 'trail-toy',
    warMode: 'none',
    tutorialStatus: 'done',
    tutorialActive: false,
    introDismissed: true,
    locale: 'en',
    localeChosen: true,
    browserLanguages: ['en-US'],
    everSavedByHand: false,
    everQuickloaded: false,
    quicksaves: 0,
    quickloads: 0,
    abSwitched: false,
    antPx: 8,
    modalOpen: false,
    visibleMs: 100_000,
    playMs: 100_000,
    nowMs: 100_000,
    ...over,
  };
}

const at = (playMs: number, over: Partial<HintFacts> = {}): HintFacts =>
  facts({ playMs, visibleMs: playMs, nowMs: playMs, ...over });

function engine(s = store()) {
  return { s, e: createHintEngine({ storage: () => s }) };
}

describe('hint engine', () => {
  it('shows brushFirst after 60 play s without a food stroke, anchored to the Brush button', () => {
    const { e } = engine();
    expect(e.evaluate(at(30_000))).toBeNull();
    const h = e.evaluate(at(61_000));
    expect(h).toMatchObject({
      id: 'brushFirst',
      key: 'hint.brushFirst',
      anchor: { kind: 'control', id: 'tools.brush' },
    });
  });

  it('keeps brushFirst back in a world with no nest yet (a founding queen)', () => {
    const { e } = engine();
    expect(e.evaluate(at(61_000, { scenario: 'env-garden', entrances: [] }))?.id).not.toBe(
      'brushFirst',
    );
  });

  it('paintEarly only offers itself while time is paused, never while it runs', () => {
    const running = engine().e.evaluate(at(30_000, { paused: false, tick: 50 }));
    expect(running?.id).not.toBe('paintEarly');
    const paused = engine().e.evaluate(at(30_000, { paused: true, tick: 0 }));
    expect(paused?.id).toBe('paintEarly');
  });

  it('stays quiet while a dialog, menu or sheet is open', () => {
    const { e } = engine();
    expect(e.evaluate(at(61_000, { modalOpen: true }))).toBeNull();
  });

  it('never repeats a dismissed hint, also after a reload', () => {
    const { e, s } = engine();
    e.evaluate(at(61_000));
    e.dismiss();
    expect(e.current()).toBeNull();
    expect(e.evaluate(at(400_000))?.id).not.toBe('brushFirst');
    const again = createHintEngine({ storage: () => s });
    expect(again.evaluate(at(61_000))?.id).not.toBe('brushFirst');
    expect(readStored(() => s).dismissed).toContain('brushFirst');
  });

  it('retires a hint the player already learned, without ever showing it', () => {
    const { e, s } = engine();
    const painted = [stroke(1, PheromoneType.FoodTrail, [120, 150, 230, 90])];
    expect(e.evaluate(at(30_000, { strokes: painted }))).toBeNull();
    expect(e.evaluate(at(70_000, { strokes: painted }))?.id).not.toBe('brushFirst');
    expect(readStored(() => s).retired).toContain('brushFirst');
    expect(readStored(() => s).shown.brushFirst).toBeUndefined();
  });

  it('keeps 90 play s between hints and 4 per load, and shows the lowest priority number first', () => {
    const { e } = engine();
    const base = { speed: 1 as const };
    // brushFirst (2) and speedUp (3) are both true at 181 s: priority 2 wins
    expect(e.evaluate(at(181_000, base))?.id).toBe('brushFirst');
    e.hide();
    expect(e.evaluate(at(200_000, base))).toBeNull(); // cooldown
    expect(e.evaluate(at(181_000 + COOLDOWN_PLAY_MS + 1, base))?.id).toBe('speedUp');
    e.hide();
    expect(BUDGET_PER_LOAD).toBe(4);
    let n = 2;
    let t = 181_000 + COOLDOWN_PLAY_MS + 1;
    for (let i = 0; i < 6; i++) {
      t += COOLDOWN_PLAY_MS + 1;
      const h = e.evaluate(at(t, { ...base, playMs: t }));
      if (h !== null) {
        n++;
        e.dismiss();
      }
    }
    expect(n).toBeLessThanOrEqual(BUDGET_PER_LOAD);
  });

  it('lets a warning replace a visible lower-priority hint at once', () => {
    const { e } = engine();
    expect(e.evaluate(at(61_000))?.id).toBe('brushFirst');
    const near = stroke(1, PheromoneType.NoEntry, [135, 140, 135, 160]);
    const h = e.evaluate(at(62_000, { strokes: [near] }));
    expect(h).toMatchObject({
      id: 'noEntryNest',
      anchor: { kind: 'world', at: 'point:135,140' },
    });
    // once per run
    e.hide();
    expect(e.evaluate(at(63_000, { strokes: [near] }))?.id).not.toBe('noEntryNest');
  });

  it('is quiet during the tutorial, modal surfaces and the first 10 s, and keeps counting', () => {
    const { e } = engine();
    expect(e.evaluate(at(61_000, { tutorialActive: true }))).toBeNull();
    expect(e.evaluate(at(62_000, { modalOpen: true }))).toBeNull();
    expect(e.evaluate(at(5_000, { playMs: 61_000, visibleMs: 5_000 }))).toBeNull();
    expect(e.evaluate(at(63_000))?.id).toBe('brushFirst');
  });

  it('hides itself after 12 s and may come back, but not within 10 play min', () => {
    const { e } = engine();
    expect(e.evaluate(at(61_000))?.id).toBe('brushFirst');
    expect(e.evaluate(at(70_000))?.id).toBe('brushFirst');
    expect(e.evaluate(at(74_000))).toBeNull();
    expect(e.evaluate(at(61_000 + COOLDOWN_PLAY_MS + 5_000))).toBeNull();
    const later = e.evaluate(at(61_000 + 10 * 60_000 + 1000));
    expect(later?.id).toBe('brushFirst');
  });

  it('shows nothing and writes enabled false when tips are off', () => {
    const { e, s } = engine();
    e.setEnabled(false);
    expect(e.evaluate(at(61_000))).toBeNull();
    expect(JSON.parse(s.data.get(HINTS_KEY) as string).enabled).toBe(false);
    const again = createHintEngine({ storage: () => s });
    expect(again.evaluate(at(61_000))).toBeNull();
    again.setEnabled(true);
    expect(again.evaluate(at(61_000))?.id).toBe('brushFirst');
  });

  it('reset clears dismissed, shown and retired', () => {
    const { e, s } = engine();
    e.evaluate(at(61_000));
    e.dismiss();
    e.reset();
    expect(readStored(() => s)).toMatchObject({ dismissed: [], shown: {}, retired: [] });
  });

  it('works when storage throws', () => {
    const bad: KeyValueStore = {
      getItem() {
        throw new Error('x');
      },
      setItem() {
        throw new Error('x');
      },
    };
    const e = createHintEngine({ storage: () => bad });
    expect(e.evaluate(at(61_000))?.id).toBe('brushFirst');
    e.dismiss();
    expect(e.evaluate(at(400_000))?.id).not.toBe('brushFirst');
  });

  it('retires the T1 hints when chapter 1 is completed, and T2 for chapter 2', () => {
    const { e, s } = engine();
    e.retireChapter('meadow');
    for (const id of ['brushFirst', 'speedUp', 'overlays', 'inspect', 'zoomIn', 'paintEarly'])
      expect(e.stored().retired).toContain(id);
    expect(e.evaluate(at(61_000))?.id).not.toBe('brushFirst');
    e.retireChapter('duel');
    expect(readStored(() => s).retired).toContain('warAlarm');
  });
});

function warFacts(over: Partial<HintFacts> = {}, a = {}, b = {}): HintFacts {
  const row = {
    alive: 24,
    inside: 0,
    fighting: 0,
    injured: 0,
    deadCum: 0,
    killsCum: 0,
    foodStore: 0,
    foodDeliveredCum: 0,
    corpsesRetrievedCum: 0,
    raidPressureQ8: 0,
    nestState: 0,
    control: 1,
    profileId: 1,
    startAnts: 24,
  };
  return at(20_000, {
    scenario: 'war-symmetric',
    warMode: 'played',
    war: {
      state: WarState.RUNNING,
      colonyCount: 2,
      playerColony: 0,
      winner: 255,
      endReason: 0,
      endTick: 0,
      maxTick: 0,
      colonies: [
        { ...row, ...a },
        { ...row, control: 2, ...b },
      ],
    },
    ...over,
  });
}

describe('war hints', () => {
  it('warAlarm after A fights for 10 sim s without an alarm stroke; warObserver never alarms', () => {
    const { e } = engine();
    expect(e.evaluate(warFacts({ tick: 1000 }, { fighting: 3 }))).toBeNull();
    expect(e.evaluate(warFacts({ tick: 1101 }, { fighting: 3 }))).toMatchObject({
      id: 'warAlarm',
      anchor: { kind: 'control', id: 'brush.alarm' },
    });
    const w = engine();
    const watched = (tick: number, playMs: number) =>
      warFacts(
        { tick, warMode: 'watched', scenario: 'war-symmetric-watch', playMs, visibleMs: playMs },
        { fighting: 3 },
      );
    expect(w.e.evaluate(watched(1000, 20_000))).toBeNull();
    expect(w.e.evaluate(watched(1200, 26_000))?.id).toBe('warObserver');
  });

  it('warBreached shows even in a quiet moment; warRaid is a pin at the nest', () => {
    const { e } = engine();
    expect(e.evaluate(warFacts({}, { nestState: NestWarState.OK }))).toBeNull();
    const raid = e.evaluate(warFacts({}, { nestState: NestWarState.UNDER_ATTACK }));
    expect(raid).toMatchObject({ id: 'warRaid', anchor: { kind: 'world', at: 'colonyNest:0' } });
    const breach = e.evaluate(warFacts({ modalOpen: true }, { nestState: NestWarState.BREACHED }));
    expect(breach?.id).toBe('warBreached');
  });

  it('warLosing counts A alive for the plural and prints the enemy count', () => {
    const { e } = engine();
    const losing = (tick: number) =>
      warFacts(
        { tick, playMs: 100_000, visibleMs: 100_000 },
        { alive: 10, deadCum: 14 },
        { alive: 20 },
      );
    expect(e.evaluate(losing(100))).toBeNull();
    const h = e.evaluate(losing(320));
    expect(h).toMatchObject({ id: 'warLosing', count: 10, vars: { enemy: 20 } });
  });
});

describe('other triggers', () => {
  it('lang for a Slovak browser in a detected English UI, retired once chosen', () => {
    const { e } = engine();
    const f = at(20_000, { localeChosen: false, browserLanguages: ['cs-CZ'] });
    expect(e.evaluate(f)?.id).toBe('lang');
    e.hide();
    expect(e.evaluate(at(30_000, { localeChosen: true }))).toBeNull();
    expect(e.stored().retired).toContain('lang');
  });
  it('pileEmpty fires when a stock falls to 0', () => {
    const { e } = engine();
    e.evaluate(at(20_000, { pileStock: [5, 1000] }));
    expect(e.evaluate(at(21_000, { pileStock: [0, 990] }))).toMatchObject({
      id: 'pileEmpty',
      anchor: { kind: 'world', at: 'pile:0' },
    });
  });
  it('quickload follows the first quicksave', () => {
    const { e } = engine();
    expect(e.evaluate(at(20_000, { quicksaves: 1 }))?.id).toBe('quickload');
  });
});
