/**
 * Deterministic snapshot-v6 fixture builder (ADR-015 section 9, lane PRED-P). Client lanes build
 * against it, or against `packages/protocol/fixtures/snapshot-v6/`, which a test keeps equal to
 * this output, before the sim writes the animal block. It is not a simulation. It is one daytime
 * moment at slot A (a bird warning, CIRCLING) and the next tick at slot B (the bird visit,
 * STRIKING, after its first catch): 16 workers (capacity 64) and 6 animals with every hunter
 * state of slice 1 across the two slots. The rows keep their `gen` between the slots, so a
 * renderer can interpolate them.
 */
import {
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  PredatorState,
  writeAnimalRow,
  writePredatorPanel,
  type AnimalRow,
  type PredatorPanel,
} from './predators.ts';
import {
  Agg,
  EntityFlag,
  Hdr,
  createSlotViews,
  slotByteLength,
  type SlotViews,
} from './snapshot-layout.ts';
import { KindCode, WorkerVisual, packVisual } from './visual.ts';

export const FIXTURE_V6_CAPACITY = 64;
/** Game day 4, hour 10 (tick of day 3,000 of 7,200). */
export const FIXTURE_V6_TICK_A = 31_800;
export const FIXTURE_V6_TICK_B = 31_801;
export const FIXTURE_V6_ANTS = 16;
/** Animal rows in use (the panel's `hwm`). */
export const FIXTURE_V6_ANIMALS = 6;

const CM = 256;

/** The predator panel of the fixture, `step` 0 = A (bird warning), 1 = B (bird visit). */
export function fixturePredatorPanel(step: 0 | 1): PredatorPanel {
  return {
    enabled: true,
    colonySmall: false,
    hwm: FIXTURE_V6_ANIMALS,
    huntersAlive: 6,
    placedAlive: 1,
    killsHunterCum: 5,
    killsBirdCum: step,
    birdState: step === 0 ? BirdState.CIRCLING : BirdState.STRIKING,
    birdKind: AnimalKind.BIRD,
    birdX: 70 * CM,
    birdY: 55 * CM,
    birdRadiusPu: 40 * CM,
    birdPhaseTicks: step === 0 ? 30 : 449,
    birdEventsCum: 1,
    placeRefusedCum: step === 0 ? 0 : 2,
    lastKillTick: step === 0 ? FIXTURE_V6_TICK_A - 120 : FIXTURE_V6_TICK_B - 1,
    lastKillX: step === 0 ? 62 * CM : 68 * CM,
    lastKillY: step === 0 ? 57 * CM : 54 * CM,
    placeRefusedWhy: step === 0 ? 0 : 2,
  };
}

function animal(
  i: number,
  step: 0 | 1,
  kind: number,
  stateA: number,
  stateB: number,
  over: Partial<AnimalRow> = {},
): AnimalRow {
  return {
    posX: (20 + 10 * i + step) * CM,
    posY: (30 + 6 * i) * CM,
    heading: (i * 7919 + step * 300) & 0xffff,
    gen: 1,
    kind,
    state: step === 0 ? stateA : stateB,
    layer: 0,
    flags: AnimalRowFlag.ALIVE,
    kills: 0,
    timer: 0,
    ...over,
  };
}

/** The `FIXTURE_V6_ANIMALS` rows of the fixture, `step` 0 = A, 1 = B. */
export function fixtureAnimalRows(step: 0 | 1): AnimalRow[] {
  const K = AnimalKind;
  const S = PredatorState;
  return [
    animal(0, step, K.WOLF_SPIDER, S.AMBUSH, S.STALK, { kills: 2 }),
    animal(1, step, K.WOLF_SPIDER, S.SEARCH, S.SEARCH),
    animal(2, step, K.JUMPING_SPIDER, S.STALK, S.STRIKE, { kills: 1 }),
    animal(3, step, K.GROUND_BEETLE, S.SHELTER, S.SHELTER),
    animal(4, step, K.GROUND_BEETLE, S.AREA_SEARCH, S.AREA_SEARCH, { kills: 2, timer: 400 - step }),
    animal(5, step, K.JUMPING_SPIDER, S.HANDLE, S.HIDE, {
      gen: 2,
      flags: AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED,
      timer: step === 0 ? 300 : 30,
    }),
  ];
}

function fillSlot(v: SlotViews, step: 0 | 1): void {
  const tick = step === 0 ? FIXTURE_V6_TICK_A : FIXTURE_V6_TICK_B;
  v.header[Hdr.TICK] = tick;
  v.header[Hdr.HWM] = FIXTURE_V6_ANTS;
  v.header[Hdr.LIVE_COUNT] = FIXTURE_V6_ANTS;
  v.header[Hdr.FLAGS] = 0;
  v.header[Hdr.SPEED] = 1;
  v.header[Hdr.TICK_OF_DAY] = tick % 7200;
  for (let i = 0; i < FIXTURE_V6_ANTS; i++) {
    const carrier = i === 6;
    v.posX[i] = (60 + 3 * i + step * 2) * CM;
    v.posY[i] = (50 + (i % 4) * 5 + step) * CM;
    v.heading[i] = (i * 4099) & 0xffff;
    v.gen[i] = 1;
    v.layer[i] = 0;
    v.flags[i] = EntityFlag.ALIVE | (carrier ? EntityFlag.CARRYING : 0);
    v.colony[i] = 0;
    v.visual[i] = packVisual(
      KindCode.WORKER,
      carrier ? WorkerVisual.CARRYING_SUGAR : WorkerVisual.FORAGE_OUTBOUND,
    );
    v.size[i] = 30;
    v.carried[i] = carrier ? 1 : 0;
  }
  const a = v.aggregates;
  a[Agg.ANTS_ALIVE] = FIXTURE_V6_ANTS;
  a[Agg.ANTS_CARRYING] = 1;
  a[Agg.CHECKPOINT_TICK] = -1;
  writePredatorPanel(a, fixturePredatorPanel(step));
  const rows = fixtureAnimalRows(step);
  for (let i = 0; i < rows.length; i++) writeAnimalRow(v.animals, i, rows[i] as AnimalRow);
}

/**
 * One slot (header, 768 aggregate words, 64 animal rows, entity columns) as bytes, `step` 0 = A,
 * 1 = B.
 */
export function buildSnapshotV6Slot(step: 0 | 1): ArrayBuffer {
  const buf = new ArrayBuffer(slotByteLength(FIXTURE_V6_CAPACITY));
  fillSlot(createSlotViews(buf, 0, FIXTURE_V6_CAPACITY), step);
  return buf;
}
