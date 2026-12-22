import {
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  PU_PER_CM,
  PlaceRefusal,
  PredatorState,
  type AnimalRow,
  type PredatorPanel,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { setLocale, t } from '../i18n/index.ts';
import {
  PLACE_KINDS,
  PredatorWatch,
  isDaylight,
  pickAnimal,
  predatorToolState,
  refusalKey,
} from './model.ts';
import { animalView } from './animal-view.ts';
import './predators-ui.ts';

const panel = (over: Partial<PredatorPanel> = {}): PredatorPanel => ({
  enabled: true,
  colonySmall: false,
  hwm: 3,
  huntersAlive: 3,
  placedAlive: 0,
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

const row = (over: Partial<AnimalRow> = {}): AnimalRow => ({
  posX: 100 * PU_PER_CM,
  posY: 50 * PU_PER_CM,
  heading: 0,
  gen: 1,
  kind: AnimalKind.WOLF_SPIDER,
  state: PredatorState.STALK,
  layer: 0,
  flags: AnimalRowFlag.ALIVE,
  kills: 2,
  timer: 0,
  ...over,
});

describe('place kinds', () => {
  it('offers the four slice 1 kinds in the order of the picker', () => {
    expect(PLACE_KINDS.map((k) => k.kind)).toEqual([
      AnimalKind.WOLF_SPIDER,
      AnimalKind.JUMPING_SPIDER,
      AnimalKind.GROUND_BEETLE,
      AnimalKind.BIRD,
    ]);
    setLocale('en');
    expect(PLACE_KINDS.map((k) => t(k.name))).toEqual([
      'Wolf spider',
      'Jumping spider',
      'Ground beetle',
      'Bird',
    ]);
  });
});

describe('refusal text', () => {
  it('maps every reason of the sim to a string of the design file', () => {
    setLocale('en');
    expect(t(refusalKey(PlaceRefusal.GROUND) as never)).toBe(
      'Predators need dry ground to walk on.',
    );
    expect(t(refusalKey(PlaceRefusal.NIGHT) as never)).toBe('Birds hunt only by day.');
    expect(t(refusalKey(PlaceRefusal.LIMIT) as never)).toBe(
      'Too many predators at once. Wait until one hides.',
    );
    expect(refusalKey(PlaceRefusal.BIRD_ACTIVE)).toBe('predator.refused.bird');
    expect(refusalKey(PlaceRefusal.BIRD_COOLDOWN)).toBe('predator.refused.bird');
    expect(refusalKey(PlaceRefusal.NONE)).toBeNull();
    expect(refusalKey(99)).toBeNull();
  });
});

describe('isDaylight (night fraction 0.49: 05:53 to 18:07)', () => {
  it('uses dayStartTick = round(3600 x nightFraction)', () => {
    expect(isDaylight(1763, 0.49)).toBe(false);
    expect(isDaylight(1764, 0.49)).toBe(true);
    expect(isDaylight(5435, 0.49)).toBe(true);
    expect(isDaylight(5436, 0.49)).toBe(false);
    expect(isDaylight(0, 0.49)).toBe(false);
    expect(isDaylight(7199, 0.49)).toBe(false);
  });
  it('is the same on every game day', () => {
    expect(isDaylight(7200 * 3 + 3000, 0.49)).toBe(true);
    expect(isDaylight(7200 * 3 + 100, 0.49)).toBe(false);
  });
});

describe('predatorToolState', () => {
  const base = { predators: 'on' as const, viewLayer: 0, tick: 3000, nightFraction: 0.49 };
  it('is hidden without the switch in the world', () => {
    expect(predatorToolState({ ...base, predators: 'hidden' }).visible).toBe(false);
  });
  it('is usable on the surface of a run with predators', () => {
    const s = predatorToolState(base);
    expect(s).toMatchObject({ visible: true, disabled: false, reason: null });
    expect(s.kindDisabled).toEqual({});
  });
  it('is disabled with a reason when the switch is off', () => {
    const s = predatorToolState({ ...base, predators: 'off' });
    expect(s).toMatchObject({ visible: true, disabled: true, reason: 'predator.tool.off' });
  });
  it('is disabled with a reason in the nest view', () => {
    const s = predatorToolState({ ...base, viewLayer: 2 });
    expect(s).toMatchObject({ visible: true, disabled: true, reason: 'predator.tool.nest' });
  });
  it('disables only the bird at night, and says why', () => {
    const s = predatorToolState({ ...base, tick: 100 });
    expect(s.disabled).toBe(false);
    expect(s.kindDisabled).toEqual({ [AnimalKind.BIRD]: 'predator.refused.night' });
  });
});

describe('PredatorWatch', () => {
  it('says nothing on the first look, whatever the counters already are', () => {
    const w = new PredatorWatch();
    expect(w.update(panel({ placeRefusedCum: 4, birdState: BirdState.STRIKING }))).toEqual([]);
  });
  it('reports a new refusal with its reason, once', () => {
    const w = new PredatorWatch();
    w.update(panel());
    expect(w.update(panel({ placeRefusedCum: 1, placeRefusedWhy: PlaceRefusal.LIMIT }))).toEqual([
      'predator.refused.limit',
    ]);
    expect(w.update(panel({ placeRefusedCum: 1, placeRefusedWhy: PlaceRefusal.LIMIT }))).toEqual(
      [],
    );
    expect(w.update(panel({ placeRefusedCum: 2, placeRefusedWhy: PlaceRefusal.GROUND }))).toEqual([
      'predator.refused.ground',
    ]);
  });
  it('reports the bird landing once per visit', () => {
    const w = new PredatorWatch();
    w.update(panel());
    expect(w.update(panel({ birdState: BirdState.CIRCLING }))).toEqual([]);
    expect(w.update(panel({ birdState: BirdState.STRIKING }))).toEqual(['predator.bird.landed']);
    expect(w.update(panel({ birdState: BirdState.STRIKING }))).toEqual([]);
    expect(w.update(panel({ birdState: BirdState.LEAVING }))).toEqual([]);
    expect(w.update(panel({ birdState: BirdState.STRIKING }))).toEqual(['predator.bird.landed']);
  });
  it('says the colony is too small once, when the player lets a predator loose', () => {
    const w = new PredatorWatch();
    w.update(panel({ colonySmall: true }));
    expect(w.noteDrop()).toEqual(['predator.colonySmall']);
    expect(w.noteDrop()).toEqual([]);
    const big = new PredatorWatch();
    big.update(panel());
    expect(big.noteDrop()).toEqual([]);
  });
  it('forgets everything on reset (a loaded save)', () => {
    const w = new PredatorWatch();
    w.update(panel({ placeRefusedCum: 3 }));
    w.reset();
    expect(w.update(panel({ placeRefusedCum: 0 }))).toEqual([]);
    expect(w.update(panel({ placeRefusedCum: 1, placeRefusedWhy: PlaceRefusal.GROUND }))).toEqual([
      'predator.refused.ground',
    ]);
  });
});

describe('animalView (the inspect card of a predator)', () => {
  it('names the kind and shows state, kills and origin', () => {
    setLocale('en');
    const v = animalView(row());
    expect(v.title).toBe('Wolf spider');
    expect(v.guide).toBe('wolf_spider');
    expect(v.rows.map((r) => [r.id, r.value])).toEqual([
      ['doing', 'Stalking an ant'],
      ['kills', '2'],
      ['origin', 'Wild'],
    ]);
  });
  it('shows a dropped predator as yours and the time left while it eats or rests', () => {
    setLocale('en');
    const v = animalView(
      row({
        kind: AnimalKind.GROUND_BEETLE,
        flags: AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED,
        state: PredatorState.HANDLE,
        timer: 600,
      }),
    );
    expect(v.title).toBe('Ground beetle');
    expect(v.rows.find((r) => r.id === 'origin')?.value).toBe('Let loose by you');
    expect(v.rows.find((r) => r.id === 'timer')?.value).toMatch(/1\s?min|60\s?s|1:00/);
  });
  it('has Slovak text for every state', () => {
    setLocale('sk');
    for (let s = 0; s < 8; s++) {
      const v = animalView(row({ state: s }));
      expect(v.rows[0]?.value.length).toBeGreaterThan(0);
    }
    setLocale('en');
  });
});

describe('pickAnimal', () => {
  const words = new Int32Array(64 * 6);
  const put = (i: number, r: AnimalRow): void => {
    const at = i * 6;
    words[at] = r.posX;
    words[at + 1] = r.posY;
    words[at + 2] = ((r.gen & 0xffff) << 16) | r.heading;
    words[at + 3] = (r.kind & 0xff) | ((r.state & 0xff) << 8) | ((r.flags & 0xff) << 24);
  };
  put(0, row({ posX: 100 * PU_PER_CM, posY: 100 * PU_PER_CM }));
  put(
    1,
    row({ posX: 130 * PU_PER_CM, posY: 100 * PU_PER_CM, gen: 7, kind: AnimalKind.JUMPING_SPIDER }),
  );
  put(2, row({ posX: 100 * PU_PER_CM, posY: 100 * PU_PER_CM, flags: 0 })); // dead slot, same place

  it('finds the nearest living animal inside the radius', () => {
    expect(pickAnimal(words, 3, 101, 100, 5)).toEqual({ slot: 0, gen: 1 });
    expect(pickAnimal(words, 3, 128, 101, 5)).toEqual({ slot: 1, gen: 7 });
  });
  it('misses outside the radius and ignores freed rows', () => {
    expect(pickAnimal(words, 3, 115, 100, 5)).toBeNull();
    expect(pickAnimal(words, 0, 100, 100, 5)).toBeNull();
    expect(pickAnimal(words, 3, 100, 100, 0.0001)?.slot).toBe(0);
  });
});
