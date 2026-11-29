/**
 * Deterministic snapshot-v3 fixture builder (ADR-009 section 8.1, lane MS-P0). Client lanes
 * (F1, F2) build against it, or against the committed files in
 * `packages/protocol/fixtures/snapshot-v3/`, which a test keeps equal to this output, before the
 * sim produces layout 3. It is not a simulation. The colony is the v2 fixture colony plus a
 * second, founding nest (layer 3, its own entrance), a seed pile and granary, a seed carrier, a
 * processor, a relocating worker, a walking queen and body sizes. Counts add up (a test checks).
 *
 * Differences from the v2 fixture, all additive: 46 workers, 2 queens, 2 nests (rows 0 and 1 of
 * the per-nest block), 3 piles (sugar, prey, seed), `size` column filled (0.1 mm, 0 for brood).
 */
import {
  ColonyFlag,
  QueenState,
  TaskId,
  writeColonyPanel,
  type ColonyPanel,
} from './aggregates-v2.ts';
import {
  NestRowFlag,
  writeColonyPanelV3,
  writeNestRow,
  type ColonyPanelV3,
  type NestRow,
} from './aggregates-v3.ts';
import { encodeInspectWords, INSPECT_WORDS, InspectKindId, type InspectInfo } from './inspect.ts';
import {
  Agg,
  EntityFlag,
  Hdr,
  createSlotViewsV3,
  slotByteLengthV3,
  type SlotViewsV3,
} from './snapshot-layout.ts';
import {
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  FIXTURE_TICK_B,
  fixtureColonyPanel,
  fixtureEntitiesV2,
  fixtureInspectLarva,
  fixtureInspectWorker,
  fixtureWorld,
  type Ent,
} from './snapshot-v2-fixture.ts';
import { KindCode, QueenVisual, WorkerVisual, packVisual } from './visual.ts';
import {
  NestWorldFlag,
  ZoneKind,
  encodeWorldObjectsV3,
  type WorldObjects,
} from './world-objects.ts';

const PU = 256;
const CM = PU;

/** Body size in 0.1 mm of a fixture entity: workers 3.0 to 4.4 mm by index, queen 9 mm. */
function sizeOf(e: Ent, index: number): number {
  switch (e.visual >> 4) {
    case KindCode.WORKER:
      return 30 + ((index * 7) % 15);
    case KindCode.QUEEN:
      return 90;
    case KindCode.CORPSE:
      return 35;
    default:
      return 0; // brood: not drawn by size
  }
}

export interface EntV3 extends Ent {
  size: number;
}

/** The v2 entity list plus the layout 3 additions, with sizes. */
export function fixtureEntitiesV3(step: number): EntV3[] {
  const base = fixtureEntitiesV2(step);
  const alive = EntityFlag.ALIVE;
  const mk = (visual: number, layer: number, x: number, y: number, extra = 0): Ent => ({
    x: (x + step * 3) * PU,
    y: (y + step * 2) * PU,
    heading: ((base.length + 1) * 1031) & 0xffff,
    layer,
    flags: alive | extra,
    visual,
  });
  const added: Ent[] = [
    // a seed carrier on the surface, a processor in nest 0, a relocating worker on the surface
    mk(packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SEED), 0, 1250, 840, EntityFlag.CARRYING),
    mk(packVisual(KindCode.WORKER, WorkerVisual.PROCESSING), 2, 44, 36),
    mk(packVisual(KindCode.WORKER, WorkerVisual.RELOCATING), 0, 1300, 880),
    // the founding nest (layer 3): a walking queen and two idle workers
    mk(packVisual(KindCode.QUEEN, QueenVisual.WALKING), 3, 20, 20),
    mk(packVisual(KindCode.WORKER, WorkerVisual.IDLE), 3, 28, 24),
    mk(packVisual(KindCode.WORKER, WorkerVisual.IDLE), 3, 34, 28),
  ];
  return [...base, ...added].map((e, i) => ({ ...e, size: sizeOf(e, i) }));
}

export function fixtureColonyPanelV2Part(): Partial<ColonyPanel> {
  const p = fixtureColonyPanel();
  return {
    ...p,
    workersOutside: 8,
    workers: 46,
    queens: 2,
    ageBands: [5, 18, 17, 6],
    taskCount: [13, 13, 14, 2, 3, 0, 1, 0],
    ageDecile: [7, 10, 9, 8, 5, 3, 2, 1, 1, 0],
    flags: ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ALIVE,
    queen: { ...(p.queen as NonNullable<ColonyPanel['queen']>), state: QueenState.ALIVE },
    storeSugarUg: 2400,
    storePreyUg: 310,
  };
}

export function fixtureColonyPanelV3(): ColonyPanelV3 {
  return {
    storeSeedUg: 600,
    targetSeedUg: 900,
    carriedSeedUg: 40,
    loadsSeedCum: 12,
    loadMultiplierSeed: 1,
    seedOpenedUgCum: 300,
    processYieldSugarUgCum: 120,
    processYieldPreyUgCum: 30,
    nestCount: 2,
    nestsFoundedCum: 1,
    nestsAbandonedCum: 0,
    workersRelocating: 1,
    queensRearedCum: 1,
    temperatureCQ8: 18 * 256,
    policyTargetExpansion: 30,
    workersByCaste: [40, 5, 1, 0, 0, 0, 0, 0],
    broodDestinedByCaste: [14, 3, 1, 0, 0, 0, 0, 0],
  };
}

export function fixtureNestRows(): NestRow[] {
  return [
    {
      index: 0,
      layer: 2,
      flags: NestRowFlag.ACTIVE | NestRowFlag.QUEEN_PRESENT,
      workersInside: 10,
      queens: 1,
      brood: 30,
      storeSugarUg: 2400,
      storePreyUg: 310,
      storeSeedUg: 600,
      targetSugarUg: 3000,
      targetPreyUg: 800,
      targetSeedUg: 900,
      corpsesCue: 1,
    },
    {
      index: 1,
      layer: 3,
      flags: NestRowFlag.ACTIVE | NestRowFlag.QUEEN_PRESENT | NestRowFlag.FOUNDING,
      workersInside: 2,
      queens: 1,
      brood: 0,
      storeSugarUg: 0,
      storePreyUg: 0,
      storeSeedUg: 0,
      targetSugarUg: 300,
      targetPreyUg: 80,
      targetSeedUg: 90,
      corpsesCue: 0,
    },
  ];
}

function fillSlot(v: SlotViewsV3, step: 0 | 1): void {
  const ents = fixtureEntitiesV3(step);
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
  });
  const a = v.aggregates;
  a[Agg.ANTS_ALIVE] = ents.length;
  a[Agg.ANTS_CARRYING] = 4;
  a[Agg.FOOD_DELIVERED] = 195;
  a[Agg.FOOD_REMAINING] = 8200 + 4000;
  a[Agg.PILE_COUNT] = 3;
  a[Agg.PILE_STOCK_UG_FIRST] = 5200;
  a[Agg.PILE_STOCK_UG_FIRST + 1] = 3000;
  a[Agg.PILE_STOCK_UG_FIRST + 2] = 4000;
  a[Agg.CHECKPOINT_TICK] = -1;
  writeColonyPanel(a, fixtureColonyPanelV2Part());
  writeColonyPanelV3(a, fixtureColonyPanelV3());
  for (const row of fixtureNestRows()) writeNestRow(a, row);
}

/** One slot (header, aggregates, columns) as bytes, for `step` 0 (tick A) or 1 (tick B). */
export function buildSnapshotV3Slot(step: 0 | 1): ArrayBuffer {
  const buf = new ArrayBuffer(slotByteLengthV3(FIXTURE_CAPACITY));
  fillSlot(createSlotViewsV3(buf, 0, FIXTURE_CAPACITY), step);
  return buf;
}

/** The v2 fixture world plus a seed pile, a granary zone and the founding nest. */
export function fixtureWorldV3(): WorldObjects {
  const w = fixtureWorld();
  const n0 = (w.nests ?? [])[0];
  if (n0 === undefined) throw new Error('fixture world has no nest');
  return {
    ...w,
    entrances: [...w.entrances, { x: 80 * CM, y: 120 * CM, layer: 0, colony: 0 }],
    piles: [
      ...w.piles.map((p) => ({ ...p, storeKind: p.nutrient ?? 0, food: p.nutrient ?? 0 })),
      {
        x: 150 * CM,
        y: 40 * CM,
        layer: 0,
        radiusPu: 6 * CM,
        amount: 4000,
        storeKind: 2,
        food: 2,
        capUg: 4000,
      },
    ],
    nests: [
      {
        ...n0,
        flags: NestWorldFlag.ACTIVE,
        zones: [
          ...n0.zones,
          { kind: ZoneKind.GRANARY, x0: 4 * CM, y0: 40 * CM, x1: 14 * CM, y1: 46 * CM },
        ],
      },
      {
        layer: 3,
        colony: 0,
        entrance: 1,
        widthPu: 40 * CM,
        heightPu: 32 * CM,
        portalX: 4 * CM,
        portalY: 3 * CM,
        middenX: 90 * CM,
        middenY: 130 * CM,
        flags: NestWorldFlag.ACTIVE,
        zones: [
          { kind: ZoneKind.ENTRY, x0: 0, y0: 0, x1: 8 * CM, y1: 6 * CM },
          { kind: ZoneKind.QUEEN, x0: 20 * CM, y0: 8 * CM, x1: 32 * CM, y1: 20 * CM },
        ],
      },
    ],
  };
}

export function buildSnapshotV3World(): ArrayBuffer {
  return encodeWorldObjectsV3(fixtureWorldV3());
}

export function fixtureInspectWorkerV3(): InspectInfo {
  return { ...fixtureInspectWorker(), nest: 0, sizeTenthMm: 38 };
}
export function fixtureInspectLarvaV3(): InspectInfo {
  return { ...fixtureInspectLarva(), nest: 0, sizeTenthMm: 0 };
}
export function fixtureInspectQueenV3(): InspectInfo {
  return {
    ...fixtureInspectWorker(),
    kind: InspectKindId.QUEEN,
    layer: 3,
    nest: 1,
    sizeTenthMm: 90,
    task: TaskId.IDLE,
    taskState: 0,
    ageTicks: 7200 * 40,
    lifespanTicks: 7200 * 900,
    crop: 30_000,
    cropCap: 60_000,
    reserve: 9_000,
    reserveCap: 10_000,
  };
}

export function buildSnapshotV3Inspect(): Int32Array[] {
  return [fixtureInspectWorkerV3(), fixtureInspectLarvaV3(), fixtureInspectQueenV3()].map((info) =>
    encodeInspectWords(info, new Int32Array(INSPECT_WORDS)),
  );
}
