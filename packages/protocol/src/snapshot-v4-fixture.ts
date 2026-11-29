/**
 * Deterministic snapshot-v4 fixture builder (ADR-006 section 11, lane M2-P2). Client lanes (F-N,
 * F-S) build against it, or against the committed files in
 * `packages/protocol/fixtures/snapshot-v4/`, which a test keeps equal to this output, before the
 * sim produces layout 4. It is not a simulation. It is the v3 fixture colony plus: the `carried`
 * column (sugar, prey, portion and corpse carriers, a digger carrying soil, a nurse carrying
 * brood), one egg with the brood CARRIED bit, two diggers (one with a soil load) and the nurse in
 * nest 0, the founding queen of nest 1 digging in slot A and sealed in in slot B, the nest-
 * building aggregate words 448..470, and a format 4 world whose nests are sections of the
 * `soil-v1` fixture (nest 0: 128 x 96 cm; nest 1: 64 x 32 cm) with four entrances (one sealed).
 *
 * The aggregates add up (a test checks): 49 workers, 2 queens, 30 brood. As in the v2 and v3
 * fixtures the entity list is a sample of that colony (capacity 64), not all of it.
 */
import { QueenState, TaskId, writeColonyPanel } from './aggregates-v2.ts';
import {
  writeColonyPanelV3,
  writeNestRow,
  type ColonyPanelV3,
  type NestRow,
} from './aggregates-v3.ts';
import { FoundingState, writeNestBuildPanel, type NestBuildPanel } from './aggregates-v4.ts';
import { encodeInspectWords, INSPECT_WORDS, type InspectInfo } from './inspect.ts';
import {
  Agg,
  EntityFlag,
  Hdr,
  createSlotViewsV4,
  slotByteLengthV4,
  type SlotViewsV4,
} from './snapshot-layout.ts';
import {
  fixtureColonyPanelV2Part,
  fixtureColonyPanelV3,
  fixtureEntitiesV3,
  fixtureInspectLarvaV3,
  fixtureInspectQueenV3,
  fixtureInspectWorkerV3,
  fixtureNestRows,
  fixtureWorldV3,
  type EntV3,
} from './snapshot-v3-fixture.ts';
import { FIXTURE_CAPACITY, FIXTURE_TICK_A, FIXTURE_TICK_B } from './snapshot-v2-fixture.ts';
import { FIXTURE_ENTRANCE_CELL_X, FIXTURE_SOIL_NEST0, FIXTURE_SOIL_NEST1 } from './soil-fixture.ts';
import {
  BroodVisual,
  CarriedType,
  KindCode,
  QueenVisual,
  WorkerVisual,
  packVisual,
  visualDetail,
  visualKind,
} from './visual.ts';
import {
  EntranceFlag,
  NestWorldFlag,
  encodeWorldObjects,
  type WorldObjects,
} from './world-objects.ts';
import { DeathCause } from './aggregates-v2.ts';

const CM = 256;

export interface EntV4 extends EntV3 {
  /** `carriedType` (layout 4). */
  carried: number;
}

function carriedOf(visual: number): number {
  if (visualKind(visual) !== KindCode.WORKER) return CarriedType.NONE;
  switch (visualDetail(visual)) {
    case WorkerVisual.CARRYING_SUGAR:
      return CarriedType.SUGAR_LOAD;
    case WorkerVisual.CARRYING_SEED:
      return CarriedType.SEED;
    case WorkerVisual.CARRYING_PREY:
      return CarriedType.PREY_LOAD;
    case WorkerVisual.NURSE_WITH_PORTION:
      return CarriedType.PREY_PORTION;
    case WorkerVisual.UNDERTAKER_WITH_CORPSE:
      return CarriedType.CORPSE;
    default:
      return CarriedType.NONE;
  }
}

/** The v3 entity list with the layout 4 changes (`step` 0 = tick A, 1 = tick B). */
export function fixtureEntitiesV4(step: 0 | 1): EntV4[] {
  const base = fixtureEntitiesV3(step);
  let eggDone = false;
  const out: EntV4[] = base.map((e) => {
    let visual = e.visual;
    const kind = visualKind(visual);
    if (kind === KindCode.EGG && !eggDone) {
      eggDone = true;
      visual |= BroodVisual.CARRIED;
    }
    // the founding queen of nest 1 (layer 3): digging in slot A, sealed in in slot B
    if (kind === KindCode.QUEEN && e.layer === 3)
      visual = packVisual(KindCode.QUEEN, step === 0 ? QueenVisual.DIGGING : QueenVisual.SEALED_IN);
    return { ...e, visual, carried: carriedOf(visual) };
  });
  const alive = EntityFlag.ALIVE;
  const mk = (detail: number, x: number, y: number, carried: number, extra = 0): EntV4 => ({
    x: (x + step * 3) * CM,
    y: (y + step * 2) * CM,
    heading: ((out.length + 1) * 1031) & 0xffff,
    layer: 2,
    flags: alive | extra,
    visual: packVisual(KindCode.WORKER, detail),
    size: 30 + ((out.length * 7) % 15),
    carried,
  });
  out.push(
    mk(WorkerVisual.DIG, 100, 44, CarriedType.SOIL, EntityFlag.CARRYING),
    mk(WorkerVisual.DIG, 94, 42, CarriedType.NONE),
    mk(WorkerVisual.NURSE, 76, 30, CarriedType.BROOD, EntityFlag.CARRYING),
  );
  return out;
}

export function fixtureColonyPanelV4Part(): ReturnType<typeof fixtureColonyPanelV2Part> {
  const p = fixtureColonyPanelV2Part();
  return {
    ...p,
    workers: 49,
    ageBands: [5, 18, 18, 8],
    taskCount: [13, 13, 15, 2, 3, 2, 1, 0],
    ageDecile: [8, 10, 10, 8, 5, 3, 2, 1, 1, 1],
  };
}

export function fixtureColonyPanelV4(): ColonyPanelV3 {
  return { ...fixtureColonyPanelV3(), workersByCaste: [43, 5, 1, 0, 0, 0, 0, 0] };
}

export function fixtureNestBuildPanel(step: 0 | 1): NestBuildPanel {
  return {
    cellsDugCum: 1480 + step * 10,
    grainsDugCum: 11_840 + step * 80,
    grainsOnMound: 60,
    digMarkedCells: 80,
    airCells: 520,
    roomCount: 3,
    entrancesOpen: 2,
    entrancesSealed: 1,
    deepestCm: 39,
    collapsesCum: 1,
    cellsCollapsedCum: 12,
    buriedCum: 0,
    floodedCells: 30,
    groundwaterDepthCm: 90,
    rainActive: 0,
    foundingState: step === 0 ? FoundingState.DIGGING : FoundingState.SEALED,
    runEndCause: DeathCause.NONE,
    naniticsEclosed: 0,
    co2MaxQ8: 40,
    broodRoomTemperatureCQ8: 25 * 256 + step * 64,
    soilCarriers: 1,
    broodCarried: 1,
    infectedCount: 0,
  };
}

export function fixtureNestRowsV4(): NestRow[] {
  return fixtureNestRows().map((r) => (r.index === 0 ? { ...r, workersInside: 13 } : r));
}

function fillSlot(v: SlotViewsV4, step: 0 | 1): void {
  const ents = fixtureEntitiesV4(step);
  const tick = step === 0 ? FIXTURE_TICK_A : FIXTURE_TICK_B;
  v.header[Hdr.TICK] = tick;
  v.header[Hdr.HWM] = ents.length;
  v.header[Hdr.LIVE_COUNT] = ents.length;
  v.header[Hdr.FLAGS] = 0;
  v.header[Hdr.SPEED] = 1;
  v.header[Hdr.TICK_OF_DAY] = tick % 7200;
  ents.forEach((e, i) => {
    v.posX[i] = e.x;
    v.posY[i] = e.y;
    v.heading[i] = e.heading;
    v.gen[i] = 1;
    v.layer[i] = e.layer;
    v.flags[i] = e.flags;
    v.colony[i] = 0;
    v.visual[i] = e.visual;
    v.size[i] = e.size;
    v.carried[i] = e.carried;
  });
  const a = v.aggregates;
  a[Agg.ANTS_ALIVE] = ents.length;
  a[Agg.ANTS_CARRYING] = 6;
  a[Agg.FOOD_DELIVERED] = 195;
  a[Agg.FOOD_REMAINING] = 8200 + 4000;
  a[Agg.PILE_COUNT] = 3;
  a[Agg.PILE_STOCK_UG_FIRST] = 5200;
  a[Agg.PILE_STOCK_UG_FIRST + 1] = 3000;
  a[Agg.PILE_STOCK_UG_FIRST + 2] = 4000;
  a[Agg.CHECKPOINT_TICK] = -1;
  writeColonyPanel(a, {
    ...fixtureColonyPanelV4Part(),
    queen: {
      ...(fixtureColonyPanelV4Part().queen as NonNullable<
        ReturnType<typeof fixtureColonyPanelV2Part>['queen']
      >),
      state: QueenState.ALIVE,
    },
  });
  writeColonyPanelV3(a, fixtureColonyPanelV4());
  for (const row of fixtureNestRowsV4()) writeNestRow(a, row);
  writeNestBuildPanel(a, fixtureNestBuildPanel(step));
}

/** One slot (header, aggregates, columns) as bytes, for `step` 0 (tick A) or 1 (tick B). */
export function buildSnapshotV4Slot(step: 0 | 1): ArrayBuffer {
  const buf = new ArrayBuffer(slotByteLengthV4(FIXTURE_CAPACITY));
  fillSlot(createSlotViewsV4(buf, 0, FIXTURE_CAPACITY), step);
  return buf;
}

/** The format 4 world: sections of the soil-v1 fixture, four entrances (one sealed), a seed pile. */
export function fixtureWorldV4(): WorldObjects {
  const w = fixtureWorldV3();
  const n0 = (w.nests ?? [])[0];
  const n1 = (w.nests ?? [])[1];
  if (n0 === undefined || n1 === undefined) throw new Error('fixture world has no nests');
  const s0 = FIXTURE_SOIL_NEST0;
  const s1 = FIXTURE_SOIL_NEST1;
  const e0 = w.entrances[0] as WorldObjects['entrances'][number];
  const e1 = w.entrances[1] as WorldObjects['entrances'][number];
  return {
    ...w,
    entrances: [
      { ...e0, nest: 0, flags: EntranceFlag.OPEN | EntranceFlag.MAIN, moundCells: 6 },
      { ...e1, nest: 1, flags: EntranceFlag.OPEN | EntranceFlag.MAIN, moundCells: 0 },
      {
        x: e0.x + 12 * CM,
        y: e0.y,
        layer: 0,
        colony: 0,
        nest: 0,
        flags: EntranceFlag.SEALED,
        moundCells: 2,
      },
      {
        x: e0.x - 14 * CM,
        y: e0.y,
        layer: 0,
        colony: 0,
        nest: 0,
        flags: EntranceFlag.OPEN,
        moundCells: 1,
      },
    ],
    nests: [
      {
        ...n0,
        widthPu: s0.sectionW * CM,
        heightPu: s0.sectionD * CM,
        portalX: FIXTURE_ENTRANCE_CELL_X * CM,
        portalY: 0,
        flags: NestWorldFlag.ACTIVE,
        zones: [],
      },
      {
        ...n1,
        widthPu: s1.sectionW * CM,
        heightPu: s1.sectionD * CM,
        portalX: 30 * CM,
        portalY: 0,
        flags: NestWorldFlag.ACTIVE | NestWorldFlag.FOUNDING,
        zones: [],
      },
    ],
  };
}

export function buildSnapshotV4World(): ArrayBuffer {
  return encodeWorldObjects(fixtureWorldV4());
}

export function fixtureInspectWorkerV4(): InspectInfo {
  return {
    ...fixtureInspectWorkerV3(),
    layer: 2,
    task: TaskId.DIG,
    taskState: 2,
    carriedType: CarriedType.SOIL,
    carriedAmount: 1,
  };
}
export function fixtureInspectNurseV4(): InspectInfo {
  return {
    ...fixtureInspectWorkerV3(),
    layer: 2,
    task: TaskId.NURSE,
    taskState: 5,
    carriedType: CarriedType.BROOD,
    carriedAmount: 0x0001_0007,
  };
}

export function buildSnapshotV4Inspect(): Int32Array[] {
  return [
    fixtureInspectWorkerV4(),
    fixtureInspectNurseV4(),
    fixtureInspectLarvaV3(),
    fixtureInspectQueenV3(),
  ].map((info) => encodeInspectWords(info, new Int32Array(INSPECT_WORDS)));
}
