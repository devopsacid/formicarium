/**
 * Deterministic snapshot-v5 fixture builder (ADR-011 section 5, lane WAR-C1). Client lanes build
 * against it, or against `packages/protocol/fixtures/snapshot-v5/`, which a test keeps equal to
 * this output, before the sim writes the war block. It is not a simulation. It is a two-colony war
 * in progress at slot A (tick 30,000) and ended by elimination at slot B: 16 ants (capacity 64),
 * colony byte 0 and 1, some FIGHTING and INJURED flags, a corpse and a corpse carrier, plus the
 * war panel. The surface scenario has no nest words, so words 0..511 hold only the basic counts.
 */
import {
  Agg,
  EntityFlag,
  Hdr,
  createSlotViewsV5,
  slotByteLengthV5,
  type SlotViewsV5,
} from './snapshot-layout.ts';
import {
  NestWarState,
  WAR_NONE_COLONY,
  WarControl,
  WarEndReason,
  WarProfileId,
  WarState,
  writeWarPanel,
  type WarColonyRow,
  type WarPanel,
} from './war-panel.ts';
import { CarriedType, KindCode, WorkerVisual, packVisual } from './visual.ts';

export const FIXTURE_V5_CAPACITY = 64;
export const FIXTURE_V5_TICK_A = 30_000;
export const FIXTURE_V5_TICK_B = 30_001;
export const FIXTURE_V5_ANTS = 16;
export const FIXTURE_V5_MAX_TICK = 72_000;

const CM = 256;

function row(over: Partial<WarColonyRow>): WarColonyRow {
  return {
    alive: 0,
    inside: 0,
    fighting: 0,
    injured: 0,
    deadCum: 0,
    killsCum: 0,
    foodStore: 0,
    foodDeliveredCum: 0,
    corpsesRetrievedCum: 0,
    raidPressureQ8: 0,
    nestState: NestWarState.OK,
    control: WarControl.NONE,
    profileId: WarProfileId.GENERIC,
    startAnts: 0,
    ...over,
  };
}

/** The war panel of the fixture: `step` 0 = running, 1 = colony 0 won by elimination. */
export function fixtureWarPanel(step: 0 | 1): WarPanel {
  const running = step === 0;
  return {
    state: running ? WarState.RUNNING : WarState.ENDED,
    colonyCount: 2,
    playerColony: 0,
    winner: running ? WAR_NONE_COLONY : 0,
    endReason: running ? WarEndReason.NONE : WarEndReason.ELIMINATION,
    endTick: running ? 0 : FIXTURE_V5_TICK_B,
    maxTick: FIXTURE_V5_MAX_TICK,
    colonies: [
      row({
        alive: 8,
        inside: 2,
        fighting: 3,
        injured: 2,
        deadCum: 3,
        killsCum: running ? 4 : 5,
        foodStore: 120,
        foodDeliveredCum: 14,
        corpsesRetrievedCum: 1,
        raidPressureQ8: 20,
        nestState: NestWarState.OK,
        control: WarControl.PLAYER,
        profileId: WarProfileId.LASIUS_NIGER,
        startAnts: 10,
      }),
      row({
        alive: running ? 6 : 0,
        inside: running ? 1 : 0,
        fighting: running ? 3 : 0,
        injured: running ? 1 : 0,
        deadCum: running ? 4 : 10,
        killsCum: 3,
        foodStore: running ? 80 : 0,
        foodDeliveredCum: 9,
        raidPressureQ8: running ? 128 : 255,
        nestState: running ? NestWarState.UNDER_ATTACK : NestWarState.RAIDED_OUT,
        control: WarControl.AI,
        profileId: WarProfileId.TETRAMORIUM_CAESPITUM,
        startAnts: 10,
      }),
    ],
  };
}

function fillSlot(v: SlotViewsV5, step: 0 | 1): void {
  v.header[Hdr.TICK] = step === 0 ? FIXTURE_V5_TICK_A : FIXTURE_V5_TICK_B;
  v.header[Hdr.HWM] = FIXTURE_V5_ANTS;
  v.header[Hdr.LIVE_COUNT] = FIXTURE_V5_ANTS;
  v.header[Hdr.FLAGS] = 0;
  v.header[Hdr.SPEED] = 1;
  v.header[Hdr.TICK_OF_DAY] = (step === 0 ? FIXTURE_V5_TICK_A : FIXTURE_V5_TICK_B) % 7200;
  for (let i = 0; i < FIXTURE_V5_ANTS; i++) {
    const colony = i < 8 ? 0 : 1;
    const corpse = i === 15;
    const fighting = (i >= 2 && i <= 4) || (i >= 9 && i <= 11);
    const injured = i === 3 || i === 4 || i === 10;
    const carrier = i === 6;
    let flags: number = EntityFlag.ALIVE;
    if (corpse) flags = 0;
    if (fighting) flags |= EntityFlag.FIGHTING;
    if (injured) flags |= EntityFlag.INJURED;
    if (carrier) flags |= EntityFlag.CARRYING;
    v.posX[i] = (60 + 3 * i + step * 2) * CM;
    v.posY[i] = (50 + (i % 4) * 5 + step) * CM;
    v.heading[i] = (i * 4099) & 0xffff;
    v.gen[i] = 1;
    v.layer[i] = 0;
    v.flags[i] = flags;
    v.colony[i] = colony;
    v.visual[i] = corpse
      ? packVisual(KindCode.CORPSE, 0)
      : packVisual(KindCode.WORKER, carrier ? WorkerVisual.CARRYING_PREY : WorkerVisual.GUARD);
    v.size[i] = 30;
    v.carried[i] = carrier ? CarriedType.CORPSE : CarriedType.NONE;
  }
  const a = v.aggregates;
  a[Agg.ANTS_ALIVE] = FIXTURE_V5_ANTS - 1;
  a[Agg.ANTS_CARRYING] = 1;
  a[Agg.CHECKPOINT_TICK] = -1;
  writeWarPanel(a, fixtureWarPanel(step));
}

/** One slot (header, 768 aggregate words, entity columns) as bytes, `step` 0 = A, 1 = B. */
export function buildSnapshotV5Slot(step: 0 | 1): ArrayBuffer {
  const buf = new ArrayBuffer(slotByteLengthV5(FIXTURE_V5_CAPACITY));
  fillSlot(createSlotViewsV5(buf, 0, FIXTURE_V5_CAPACITY), step);
  return buf;
}
