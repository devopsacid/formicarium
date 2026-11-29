/**
 * Deterministic snapshot-v2 fixture builder (ADR-008 section i; ADR-004 Consequence 5). Client
 * lanes use it (or the committed files in `packages/protocol/fixtures/snapshot-v2/`, which a test
 * keeps equal to this output) before the sim produces layout 2. It is not a simulation: the
 * numbers are a plausible mid-game M1 colony, hand-set and self-consistent (counts add up).
 */
import {
  writeColonyPanel,
  ColonyFlag,
  QueenState,
  TaskId,
  type ColonyPanel,
} from './aggregates-v2.ts';
import {
  encodeInspectWords,
  INSPECT_WORDS_V3,
  InspectKindId,
  type InspectInfo,
} from './inspect.ts';
import { PolicyKey } from './policy.ts';
import {
  Agg,
  EntityFlag,
  Hdr,
  createSlotViewsV2,
  slotByteLengthV2,
  type SlotViewsV2,
} from './snapshot-layout.ts';
import { KindCode, CorpseVisual, LarvaVisual, WorkerVisual, packVisual } from './visual.ts';
import { ZoneKind, encodeWorldObjectsV3, type WorldObjects } from './world-objects.ts';

export const FIXTURE_CAPACITY = 64;
export const FIXTURE_TICK_A = 3 * 7200 + 1200; // game day 3, 2 min in
export const FIXTURE_TICK_B = FIXTURE_TICK_A + 1;
const PU = 256;

/**
 * The v2 fixture is frozen at snapshot layout 2 (256 aggregate words, 16 entity bytes) so the
 * committed `fixtures/snapshot-v2/` files stay valid for old clients. The v3 builders live in
 * `snapshot-v3-fixture.ts`.
 */
export interface Ent {
  x: number;
  y: number;
  heading: number;
  layer: number;
  flags: number;
  visual: number;
}

/** Fixed entity list: queen, brood, workers of every visual detail, a corpse, one hungry ant. */
export function fixtureEntitiesV2(step: number): Ent[] {
  const out: Ent[] = [];
  const alive = EntityFlag.ALIVE;
  const add = (
    kind: number,
    detail: number,
    layer: number,
    x: number,
    y: number,
    extra = 0,
  ): void => {
    out.push({
      x: (x + step * 3) * PU,
      y: (y + step * 2) * PU,
      heading: (out.length * 1031) & 0xffff,
      layer,
      flags: alive | extra,
      visual: packVisual(kind, detail),
    });
  };
  const nest = 2; // nest layer id = 2 + nest index (ADR-008 b.1)
  add(KindCode.QUEEN, 0, nest, 40, 20);
  for (let k = 0; k < 4; k++) add(KindCode.EGG, 0, nest, 20 + 3 * k, 30);
  add(KindCode.LARVA, 0, nest, 20, 36);
  add(KindCode.LARVA, LarvaVisual.HUNGRY, nest, 24, 36);
  add(KindCode.LARVA, LarvaVisual.HUNGRY | LarvaVisual.STALLED, nest, 28, 36);
  add(KindCode.PUPA, 0, nest, 20, 42);
  add(KindCode.PUPA, 0, nest, 25, 42);
  const nestWorkers = [
    WorkerVisual.IDLE,
    WorkerVisual.NURSE,
    WorkerVisual.NURSE_WITH_PORTION,
    WorkerVisual.UNDERTAKER,
    WorkerVisual.UNDERTAKER_WITH_CORPSE,
    WorkerVisual.GUARD,
    WorkerVisual.DIG,
    WorkerVisual.TROPHALLAXIS,
    WorkerVisual.CALLOW,
  ];
  nestWorkers.forEach((d, k) => add(KindCode.WORKER, d, nest, 30 + 4 * k, 10 + (k % 3) * 5));
  const surface = [
    WorkerVisual.FORAGE_OUTBOUND,
    WorkerVisual.FORAGE_OUTBOUND,
    WorkerVisual.CARRYING_SUGAR,
    WorkerVisual.CARRYING_SUGAR,
    WorkerVisual.CARRYING_PREY,
    WorkerVisual.RETURNING_EMPTY,
  ];
  surface.forEach((d, k) => {
    const carrying =
      d === WorkerVisual.CARRYING_SUGAR || d === WorkerVisual.CARRYING_PREY
        ? EntityFlag.CARRYING
        : 0;
    add(KindCode.WORKER, d, 0, 1200 + 30 * k, 800 + 20 * k, carrying);
  });
  // One starving forager and one far (reduced-detail) forager.
  add(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND, 0, 1500, 900, EntityFlag.STARVING);
  add(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND, 0, 1600, 950, EntityFlag.FAR);
  add(KindCode.CORPSE, CorpseVisual.FRESH, nest, 50, 44);
  add(KindCode.CORPSE, CorpseVisual.AT_MIDDEN, 0, 900, 700);
  return out;
}

export function fixtureColonyPanel(): Partial<ColonyPanel> {
  const deathsCum = new Array<number>(16).fill(0);
  deathsCum[1] = 3; // starvation
  deathsCum[2] = 5; // age
  deathsCum[9] = 1; // cannibalised
  deathsCum[12] = 4; // outside hazard
  const prevDayDeaths = new Array<number>(16).fill(0);
  prevDayDeaths[2] = 2;
  prevDayDeaths[12] = 1;
  prevDayDeaths[9] = 1;
  return {
    colony: 0,
    flags: ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ALIVE,
    gameDay: 3,
    workersOutside: 6,
    workers: 41,
    queens: 1,
    brood: 30,
    corpses: 2,
    ageBands: [4, 17, 14, 6],
    taskCount: [10, 12, 14, 2, 3, 0, 0, 0],
    ageDecile: [6, 9, 8, 7, 5, 3, 2, 1, 0, 0],
    workersStarving: 1,
    meanCropFillQ8: 96,
    eggs: 12,
    larvae: 11,
    pupae: 7,
    larvaeHungry: 3,
    larvaeStalled: 1,
    storeSugarUg: 2400,
    storePreyUg: 310,
    cropsSugarUg: 1500,
    reservesSugarUg: 260,
    carriedSugarUg: 90,
    carriedPreyUg: 40,
    broodPreyUg: 180,
    queenPreyUg: 60,
    targetSugarUg: 3000,
    targetPreyUg: 800,
    eggsLaidCum: 70,
    eclosedCum: 33,
    adultDeathsCum: 12,
    broodDeathsCum: 1,
    deathsCum,
    prevDay: { eggsLaid: 22, eclosed: 9, adultDeaths: 3, broodDeaths: 1 },
    prevDayDeaths,
    queen: {
      state: QueenState.ALIVE,
      reserveQ8: 220,
      satietyQ8: 200,
      layRatePerGameDay: 22,
      ageGameDays: 300,
    },
    stimulusQ8: [180, 120, 30, 0, 0, 0, 0, 0],
    policyTarget: (() => {
      const t = new Array<number>(7).fill(0);
      t[PolicyKey.FORAGE_BIAS] = 25;
      t[PolicyKey.NURSE_BIAS] = -10;
      return t;
    })(),
    policyBiasEffQ8: [-5, 2, 0, 0, 0, 0, 0, 0],
    corpsesCue: 1,
    corpsesMidden: 1,
    corpsesSurface: 0,
    starveDeathsSurfaceCum: 1,
    loadsSugarCum: 180,
    loadsPreyCum: 15,
    loadMultiplierSugar: 1,
    loadMultiplierPrey: 1,
  };
}

/** Fill the slot (header, aggregates, columns) for step 0 (tick A) or 1 (tick B). */
function fillSlot(v: SlotViewsV2, step: 0 | 1): void {
  const ents = fixtureEntitiesV2(step);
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
  });
  const a = v.aggregates;
  a[Agg.ANTS_ALIVE] = ents.length;
  a[Agg.ANTS_CARRYING] = 3;
  a[Agg.FOOD_DELIVERED] = 195;
  a[Agg.FOOD_REMAINING] = 8200;
  a[Agg.PILE_COUNT] = 2;
  a[Agg.PILE_STOCK_UG_FIRST] = 5200;
  a[Agg.PILE_STOCK_UG_FIRST + 1] = 3000;
  a[Agg.CHECKPOINT_TICK] = -1;
  writeColonyPanel(a, fixtureColonyPanel());
}

/** One slot (header, aggregates, columns) as bytes, for `step` 0 (tick A) or 1 (tick B). */
export function buildSnapshotV2Slot(step: 0 | 1): ArrayBuffer {
  const buf = new ArrayBuffer(slotByteLengthV2(FIXTURE_CAPACITY));
  fillSlot(createSlotViewsV2(buf, 0, FIXTURE_CAPACITY), step);
  return buf;
}

const CM = PU;
export function fixtureWorld(): WorldObjects {
  return {
    widthPu: 300 * CM,
    heightPu: 200 * CM,
    entrances: [{ x: 60 * CM, y: 100 * CM, layer: 0, colony: 0 }],
    piles: [
      {
        x: 200 * CM,
        y: 60 * CM,
        layer: 0,
        radiusPu: 12 * CM,
        amount: 5200,
        nutrient: 0,
        capUg: 8000,
      },
      {
        x: 220 * CM,
        y: 150 * CM,
        layer: 0,
        radiusPu: 8 * CM,
        amount: 3000,
        nutrient: 1,
        capUg: 3000,
      },
    ],
    nests: [
      {
        layer: 2,
        colony: 0,
        entrance: 0,
        widthPu: 60 * CM,
        heightPu: 48 * CM,
        portalX: 6 * CM,
        portalY: 4 * CM,
        middenX: 30 * CM,
        middenY: 100 * CM,
        zones: [
          { kind: ZoneKind.ENTRY, x0: 0, y0: 0, x1: 12 * CM, y1: 8 * CM },
          { kind: ZoneKind.QUEEN, x0: 32 * CM, y0: 12 * CM, x1: 48 * CM, y1: 28 * CM },
          { kind: ZoneKind.BROOD, x0: 8 * CM, y0: 24 * CM, x1: 32 * CM, y1: 40 * CM },
          { kind: ZoneKind.STORE, x0: 36 * CM, y0: 32 * CM, x1: 56 * CM, y1: 44 * CM },
        ],
      },
    ],
  };
}

export function buildSnapshotV2World(): ArrayBuffer {
  return encodeWorldObjectsV3(fixtureWorld());
}

export function fixtureInspectWorker(): InspectInfo {
  return {
    kind: InspectKindId.WORKER,
    caste: 0,
    colony: 0,
    layer: 0,
    posX: 1500 * PU,
    posY: 900 * PU,
    task: TaskId.FORAGE,
    taskState: 1,
    ageTicks: 150_000,
    lifespanTicks: 600_000,
    crop: 8_000,
    cropCap: 100_000,
    reserve: 500,
    reserveCap: 10_000,
    carriedType: 0,
    carriedAmount: 0,
    broodStage: 0,
    broodProgressQ16: 0,
    broodFed: 0,
    broodNeed: 0,
    destinedCaste: 0,
    deathCause: 0,
    thetaInd: [40, 60, 80, 90, 100, 100, 100, 100],
    thetaEff: [35, 62, 80, 90, 100, 100, 100, 100],
    nest: 0,
    sizeTenthMm: 0,
  };
}

export function fixtureInspectLarva(): InspectInfo {
  return {
    ...fixtureInspectWorker(),
    kind: InspectKindId.BROOD,
    layer: 2,
    task: 0,
    taskState: 0,
    crop: 3_000,
    broodStage: 1,
    broodProgressQ16: 32_768,
    broodFed: 20_000,
    broodNeed: 50_000,
    destinedCaste: 0,
    thetaInd: [0, 0, 0, 0, 0, 0, 0, 0],
    thetaEff: [0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function buildSnapshotV2Inspect(): Int32Array[] {
  const out: Int32Array[] = [];
  for (const info of [fixtureInspectWorker(), fixtureInspectLarva()]) {
    out.push(encodeInspectWords(info, new Int32Array(INSPECT_WORDS_V3)));
  }
  return out;
}
