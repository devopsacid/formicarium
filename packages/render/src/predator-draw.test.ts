import {
  ANIMAL_ROWS,
  Agg,
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  FIXTURE_V6_CAPACITY,
  FIXTURE_V6_TICK_A,
  FIXTURE_V6_TICK_B,
  Hdr,
  PU_PER_CM,
  PredatorState,
  buildSnapshotV6Slot,
  createSlotViews,
  readAnimalRow,
  slotByteLength,
  writeAnimalRow,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { animalPickRadiusCm, pickAnimal } from './hit-test.ts';
import {
  ANIMAL_MIN_PX,
  ANIMAL_SPAN_CM,
  AnimalInterpolator,
  BIRD_FADE_TICKS,
  BIRD_ORBIT_SHARE,
  BIRD_WARN_FROM,
  BIRD_WARN_TO,
  Cue,
  HIDE_TICKS,
  KILL_FULL_TICKS,
  KILL_GONE_TICKS,
  SHELTER_FADE,
  animalBoost,
  birdDraw,
  cueOf,
  frameTick,
  killDraw,
  newBirdDraw,
  newKillDraw,
  predatorsOn,
} from './predator-draw.ts';

const slotA = (): SlotViews => createSlotViews(buildSnapshotV6Slot(0), 0, FIXTURE_V6_CAPACITY);
const slotB = (): SlotViews => createSlotViews(buildSnapshotV6Slot(1), 0, FIXTURE_V6_CAPACITY);
const CM = PU_PER_CM;

describe('predatorsOn', () => {
  it('is true for the fixture and false with the flag off or without a block', () => {
    const a = slotA();
    expect(predatorsOn(a)).toBe(true);
    a.aggregates[Agg.PRED_ENABLED] = 0;
    expect(predatorsOn(a)).toBe(false);
    expect(predatorsOn(null)).toBe(false);
    const v5 = { ...slotA(), animals: undefined } as unknown as SlotViews;
    expect(predatorsOn(v5)).toBe(false);
  });
});

describe('AnimalInterpolator', () => {
  it('decodes the six fixture rows into columns in cm and radians', () => {
    const it0 = new AnimalInterpolator();
    const n = it0.update(slotA(), null, 1);
    expect(n).toBe(6);
    const o = it0.out;
    expect(Array.from(o.kind.subarray(0, 6))).toEqual([
      AnimalKind.WOLF_SPIDER,
      AnimalKind.WOLF_SPIDER,
      AnimalKind.JUMPING_SPIDER,
      AnimalKind.GROUND_BEETLE,
      AnimalKind.GROUND_BEETLE,
      AnimalKind.JUMPING_SPIDER,
    ]);
    const row0 = readAnimalRow(slotA().animals, 0);
    expect(o.x[0]).toBeCloseTo(row0.posX / CM, 4);
    expect(o.y[0]).toBeCloseTo(row0.posY / CM, 4);
    expect(o.rot[0]).toBeCloseTo((row0.heading / 65536) * Math.PI * 2, 4);
    expect(o.state[0]).toBe(PredatorState.AMBUSH);
    expect(o.flags[5]).toBe(AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED);
  });

  it('lerps rows alive in both slots with an equal gen', () => {
    const it0 = new AnimalInterpolator();
    it0.update(slotB(), slotA(), 0.5);
    const a = readAnimalRow(slotA().animals, 1);
    const b = readAnimalRow(slotB().animals, 1);
    expect(it0.out.x[1]).toBeCloseTo((a.posX + b.posX) / 2 / CM, 3);
    // the rows move one cm in x between the two fixture slots
    expect(b.posX - a.posX).toBe(CM);
  });

  it('takes the shortest arc for the heading', () => {
    const a = slotA();
    const b = slotB();
    writeAnimalRow(a.animals, 0, { ...readAnimalRow(a.animals, 0), heading: 65000 });
    writeAnimalRow(b.animals, 0, { ...readAnimalRow(b.animals, 0), heading: 200 });
    const it0 = new AnimalInterpolator();
    it0.update(b, a, 0.5);
    const rad = it0.out.rot[0] as number;
    // halfway across the wrap is near 0 (or 2 pi), not near pi
    expect(Math.min(rad, Math.PI * 2 - rad)).toBeLessThan(0.1);
  });

  it('does not lerp a row whose gen changed (a new animal in the slot)', () => {
    const a = slotA();
    const b = slotB();
    writeAnimalRow(b.animals, 1, { ...readAnimalRow(b.animals, 1), gen: 9 });
    const it0 = new AnimalInterpolator();
    it0.update(b, a, 0);
    const row = readAnimalRow(b.animals, 1);
    expect(it0.out.x[1]).toBeCloseTo(row.posX / CM, 4);
  });

  it('does not draw dead rows, rows past the high-water mark or non-hunter kinds', () => {
    const b = slotB();
    writeAnimalRow(b.animals, 1, { ...readAnimalRow(b.animals, 1), flags: 0 });
    writeAnimalRow(b.animals, 2, { ...readAnimalRow(b.animals, 2), kind: AnimalKind.BIRD });
    // a live row beyond the hwm (stale block memory) is ignored
    writeAnimalRow(b.animals, 20, { ...readAnimalRow(b.animals, 0), gen: 3 });
    const it0 = new AnimalInterpolator();
    const n = it0.update(b, null, 1);
    expect(n).toBe(4);
    expect(Array.from(it0.out.slot.subarray(0, n))).toEqual([0, 3, 4, 5]);
  });

  it('draws only the viewed layer', () => {
    const it0 = new AnimalInterpolator();
    expect(it0.update(slotA(), null, 1, 2)).toBe(0);
  });

  it('draws nothing when the flag is off or the slot has no block', () => {
    const a = slotA();
    a.aggregates[Agg.PRED_ENABLED] = 0;
    const it0 = new AnimalInterpolator();
    expect(it0.update(a, null, 1)).toBe(0);
    const v5 = { ...slotA(), animals: undefined } as unknown as SlotViews;
    expect(it0.update(v5, null, 1)).toBe(0);
  });

  it('draws a SHELTER row half-faded', () => {
    const it0 = new AnimalInterpolator();
    it0.update(slotA(), null, 1);
    expect(it0.out.state[3]).toBe(PredatorState.SHELTER);
    expect(it0.out.fade[3]).toBe(SHELTER_FADE);
    expect(it0.out.fade[0]).toBe(1);
  });

  it('fades a HIDE row out over hideS and then drops it', () => {
    const it0 = new AnimalInterpolator();
    const mk = (tick: number): SlotViews => {
      const v = slotB();
      v.header[Hdr.TICK] = tick;
      return v;
    };
    it0.update(mk(1000), null, 1);
    const i = it0.out.state.indexOf(PredatorState.HIDE);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(it0.out.fade[i]).toBe(1);
    it0.update(mk(1000 + HIDE_TICKS / 2), null, 1);
    expect(it0.out.fade[i]).toBeCloseTo(0.5, 5);
    expect(it0.update(mk(1000 + HIDE_TICKS), null, 1)).toBe(5);
  });

  it('restarts the HIDE fade for a new animal in the slot', () => {
    const it0 = new AnimalInterpolator();
    const mk = (tick: number, gen: number): SlotViews => {
      const v = slotB();
      v.header[Hdr.TICK] = tick;
      writeAnimalRow(v.animals, 5, { ...readAnimalRow(v.animals, 5), gen });
      return v;
    };
    it0.update(mk(1000, 2), null, 1);
    it0.update(mk(1040, 2), null, 1);
    it0.update(mk(1041, 3), null, 1);
    expect(it0.out.fade[it0.out.state.indexOf(PredatorState.HIDE)]).toBe(1);
  });

  it('allocates nothing: the columns are the same objects after many updates', () => {
    const it0 = new AnimalInterpolator();
    const x = it0.out.x;
    for (let i = 0; i < 50; i++) it0.update(slotB(), slotA(), i / 50);
    expect(it0.out.x).toBe(x);
    expect(it0.out.x.length).toBe(ANIMAL_ROWS);
  });
});

describe('cue and size', () => {
  it('maps the three visible states to a cue each', () => {
    expect(cueOf(PredatorState.STALK)).toBe(Cue.STALK);
    expect(cueOf(PredatorState.STRIKE)).toBe(Cue.STRIKE);
    expect(cueOf(PredatorState.HANDLE)).toBe(Cue.HANDLE);
    for (const s of [
      PredatorState.SEARCH,
      PredatorState.AMBUSH,
      PredatorState.AREA_SEARCH,
      PredatorState.SHELTER,
      PredatorState.HIDE,
    ])
      expect(cueOf(s)).toBe(Cue.NONE);
  });

  it('keeps a hunter ANIMAL_MIN_PX long when zoomed out and leaves it alone when close', () => {
    const k = AnimalKind.WOLF_SPIDER;
    expect(animalBoost(k, 2) * ANIMAL_SPAN_CM[k]! * 2).toBeCloseTo(ANIMAL_MIN_PX, 5);
    expect(animalBoost(k, 50)).toBe(1);
    expect(animalBoost(0, 2)).toBe(1);
  });
});

describe('frameTick', () => {
  it('moves from the previous tick to the latest with alpha', () => {
    expect(frameTick(slotB(), slotA(), 0)).toBe(FIXTURE_V6_TICK_A);
    expect(frameTick(slotB(), slotA(), 1)).toBe(FIXTURE_V6_TICK_B);
    expect(frameTick(slotB(), null, 0.3)).toBe(FIXTURE_V6_TICK_B);
  });
});

describe('bird shadow', () => {
  const R = 40;
  it('fades in while circling from the first to the last tick of the warning', () => {
    const out = newBirdDraw();
    const a = slotA();
    a.aggregates[Agg.BIRD_PHASE_TICKS] = BIRD_FADE_TICKS;
    birdDraw(a, FIXTURE_V6_TICK_A, 0, false, out);
    expect(out.on).toBe(true);
    expect(out.strength).toBeCloseTo(BIRD_WARN_FROM, 5);
    a.aggregates[Agg.BIRD_PHASE_TICKS] = 0;
    birdDraw(a, FIXTURE_V6_TICK_A, 0, false, out);
    expect(out.strength).toBeCloseTo(BIRD_WARN_TO, 5);
  });

  it('uses BIRD_RADIUS_PU and BIRD_X/Y for the area', () => {
    const out = newBirdDraw();
    birdDraw(slotA(), FIXTURE_V6_TICK_A, 0, false, out);
    expect(out.radiusCm).toBe(R);
    expect(out.x).toBe(70);
    expect(out.y).toBe(55);
  });

  it('is solid while striking and fades out while leaving', () => {
    const out = newBirdDraw();
    birdDraw(slotB(), FIXTURE_V6_TICK_B, 0, false, out);
    expect(out.strength).toBe(1);
    const b = slotB();
    b.aggregates[Agg.BIRD_STATE] = BirdState.LEAVING;
    b.aggregates[Agg.BIRD_PHASE_TICKS] = 15;
    birdDraw(b, FIXTURE_V6_TICK_B, 0, false, out);
    expect(out.strength).toBeCloseTo(0.5, 5);
    b.aggregates[Agg.BIRD_PHASE_TICKS] = 0;
    birdDraw(b, FIXTURE_V6_TICK_B, 0, false, out);
    expect(out.on).toBe(false);
  });

  it('draws nothing with no bird, a zero radius or the flag off', () => {
    const out = newBirdDraw();
    const a = slotA();
    a.aggregates[Agg.BIRD_STATE] = BirdState.NONE;
    birdDraw(a, 0, 0, false, out);
    expect(out.on).toBe(false);
    const b = slotA();
    b.aggregates[Agg.BIRD_RADIUS_PU] = 0;
    birdDraw(b, 0, 0, false, out);
    expect(out.on).toBe(false);
    const c = slotA();
    c.aggregates[Agg.PRED_ENABLED] = 0;
    birdDraw(c, 0, 0, false, out);
    expect(out.on).toBe(false);
  });

  it('flies its own shadow on a circle inside the area, and holds still for reduced motion', () => {
    const out = newBirdDraw();
    for (const tick of [0, 7, 31_800, 40_001]) {
      birdDraw(slotA(), tick, 0, false, out);
      expect(Math.hypot(out.wingX - out.x, out.wingY - out.y)).toBeCloseTo(R * BIRD_ORBIT_SHARE, 4);
    }
    birdDraw(slotA(), 123, 0, true, out);
    const p = { x: out.wingX, y: out.wingY };
    birdDraw(slotA(), 999, 0, true, out);
    expect(out.wingX).toBe(p.x);
    expect(out.wingY).toBe(p.y);
  });
});

describe('kill-site marker', () => {
  it('is full right after a kill and fades out by KILL_GONE_TICKS', () => {
    const out = newKillDraw();
    const b = slotB();
    killDraw(b, FIXTURE_V6_TICK_B, out);
    expect(out.on).toBe(true);
    expect(out.alpha).toBe(1);
    expect(out.x).toBe(68);
    expect(out.y).toBe(54);
    const at = b.aggregates[Agg.PRED_LAST_KILL_TICK] as number;
    killDraw(b, at + KILL_FULL_TICKS + (KILL_GONE_TICKS - KILL_FULL_TICKS) / 2, out);
    expect(out.alpha).toBeCloseTo(0.5, 5);
    killDraw(b, at + KILL_GONE_TICKS, out);
    expect(out.on).toBe(false);
  });

  it('is off with no kill (-1), the flag off or a time before the kill', () => {
    const out = newKillDraw();
    const a = slotA();
    a.aggregates[Agg.PRED_LAST_KILL_TICK] = -1;
    killDraw(a, 5, out);
    expect(out.on).toBe(false);
    const b = slotB();
    killDraw(b, 0, out);
    expect(out.on).toBe(false);
    b.aggregates[Agg.PRED_ENABLED] = 0;
    killDraw(b, FIXTURE_V6_TICK_B, out);
    expect(out.on).toBe(false);
  });

  it('shows the older fixture kill dimly in slot A', () => {
    const out = newKillDraw();
    killDraw(slotA(), FIXTURE_V6_TICK_A, out);
    expect(out.on).toBe(true);
    expect(out.alpha).toBeGreaterThan(0);
    expect(out.alpha).toBeLessThan(0.5);
  });
});

describe('pickAnimal', () => {
  it('picks the nearest live hunter inside the radius, with its gen and kind', () => {
    const b = slotB();
    const row = readAnimalRow(b.animals, 5);
    const hit = pickAnimal(b, 0, row.posX / CM + 0.4, row.posY / CM, 1);
    expect(hit).not.toBeNull();
    expect(hit?.index).toBe(5);
    expect(hit?.gen).toBe(2);
    expect(hit?.kind).toBe(AnimalKind.JUMPING_SPIDER);
    expect(hit?.distCm).toBeCloseTo(0.4, 3);
  });

  it('misses outside the radius, on another layer, on dead rows and without a block', () => {
    const b = slotB();
    const row = readAnimalRow(b.animals, 0);
    const x = row.posX / CM;
    const y = row.posY / CM;
    expect(pickAnimal(b, 0, x + 5, y, 1)).toBeNull();
    expect(pickAnimal(b, 2, x, y, 1)).toBeNull();
    writeAnimalRow(b.animals, 0, { ...row, flags: 0 });
    expect(pickAnimal(b, 0, x, y, 0.5)).toBeNull();
    expect(pickAnimal({ ...b, animals: undefined } as unknown as SlotViews, 0, x, y, 5)).toBeNull();
  });

  it('breaks ties towards the lower row', () => {
    const b = slotB();
    writeAnimalRow(b.animals, 1, { ...readAnimalRow(b.animals, 0) });
    const r = readAnimalRow(b.animals, 0);
    expect(pickAnimal(b, 0, r.posX / CM, r.posY / CM, 1)?.index).toBe(0);
  });

  it('grows the pick radius to a fingertip when zoomed out', () => {
    expect(animalPickRadiusCm(100)).toBeCloseTo(ANIMAL_SPAN_CM[1]! / 2, 5);
    expect(animalPickRadiusCm(2)).toBeCloseTo(7, 5);
  });
});

it('sanity: the slot helper sizes match the fixture capacity', () => {
  expect(slotByteLength(FIXTURE_V6_CAPACITY)).toBe(buildSnapshotV6Slot(0).byteLength);
});
