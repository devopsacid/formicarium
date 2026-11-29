import {
  Agg,
  DeathCause,
  EntityFlag,
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  Hdr,
  INSPECT_WORDS,
  KindCode,
  LarvaVisual,
  TICKS_PER_DAY,
  TaskId,
  WorkerVisual,
  encodeInspectWords,
  fixtureInspectLarva,
  fixtureInspectWorker,
  buildSnapshotV2Slot,
  CELL_INFO_WORDS,
  buildSnapshotV3Slot,
  buildSnapshotV4Slot,
  createSlotViewsV2,
  createSlotViewsV3,
  createSlotViews,
  encodeCellInfo,
  encodeSoil,
  fixtureCellInfo,
  fixtureNestBuildPanel,
  fixtureNestRowsV4,
  fixtureSoilMessage,
  fixtureColonyPanelV4,
  fixtureColonyPanelV4Part,
  fixtureWorldV4,
  writeNestBuildPanel,
  decodeVisual,
  fixtureColonyPanel,
  fixtureColonyPanelV2Part,
  fixtureColonyPanelV3,
  fixtureNestRows,
  fixtureWorld,
  fixtureWorldV3,
  writeColonyPanel,
  writeColonyPanelV3,
  writeNestRow,
  type InspectInfo,
  type SlotViews,
  type SlotViewsV2,
  type WorldObjects,
} from '@formicarium/protocol';
import type { SimInitOptions } from './backend.ts';
import { StubBackend } from './stub-backend.ts';

/** Scenario id of the v2 stub: the protocol fixture colony, not a simulation. */
export const STUB_V2_SCENARIO = 'stub:v2';
/**
 * Scenario id of the v3 stub: the snapshot-v3 fixture (two nests, a seed pile and granary, seed,
 * processing and relocating workers, a walking queen, body sizes, the per-nest block and the
 * caste words). Clients are built against it before the real sim writes layout 3.
 */
export const STUB_V3_SCENARIO = 'stub:v3';
/**
 * Scenario id of the v4 stub (protocol 5, lane M2-P2): the snapshot-v4 fixture (carried column,
 * carried brood, diggers with soil, a founding queen digging then sealed in, nest-building
 * aggregates, format 4 world with a sealed entrance) and the soil-v1 fixtures. It answers
 * `soilSubscribe` with the full soil message of that nest (nest 0: a 128 x 96 cm section with
 * three rooms; nest 1: the founding section), then streams a one-chunk delta every 10 s of sim time
 * (the brood chamber widens and narrows) so the nest view can test its chunk updates. It answers
 * `inspectCell` for nest 0. Clients F-N and F-S build against it before the sim streams soil.
 */
export const STUB_V4_SCENARIO = 'stub:v4';

/** Sim ticks between the two states of the v4 stub's brood chamber (10 s at 1x). */
const SOIL_TOGGLE_TICKS = 100;

const PU = 256;

/** Task id and state of a fixture worker, from its visual detail. */
function workerTask(detail: number): { id: number; state: number } {
  switch (detail) {
    case WorkerVisual.FORAGE_OUTBOUND:
      return { id: TaskId.FORAGE, state: 1 };
    case WorkerVisual.CARRYING_SUGAR:
    case WorkerVisual.CARRYING_PREY:
    case WorkerVisual.CARRYING_SEED:
      return { id: TaskId.FORAGE, state: 4 };
    case WorkerVisual.PROCESSING:
      return { id: TaskId.STORE, state: 0 }; // PROCESS is a state of task id 6 (ADR-009 2.3)
    case WorkerVisual.RELOCATING:
      return { id: TaskId.IDLE, state: 3 }; // IdleState.RELOCATE
    case WorkerVisual.RETURNING_EMPTY:
      return { id: TaskId.FORAGE, state: 5 };
    case WorkerVisual.NURSE:
    case WorkerVisual.NURSE_WITH_PORTION:
      return { id: TaskId.NURSE, state: 0 };
    case WorkerVisual.UNDERTAKER:
    case WorkerVisual.UNDERTAKER_WITH_CORPSE:
      return { id: TaskId.UNDERTAKE, state: 0 };
    case WorkerVisual.GUARD:
      return { id: TaskId.GUARD, state: 0 };
    case WorkerVisual.DIG:
      return { id: TaskId.DIG, state: 0 };
    default:
      return { id: TaskId.IDLE, state: 0 };
  }
}
/** Entity index mask of an id (ADR-003: `id = gen * 2^18 + index`). */
const INDEX_BITS = 18;

/**
 * Stub that speaks protocol v3 from the committed fixture builders: entities of every visual
 * code (nest layer 2 as in the fixture, surface ants re-placed inside the fixture's 300 x 200 cm
 * world), aggregates layout 3 (colony panel; v3 variant adds nest rows and caste words), world objects
 * format 3 with one
 * nest and a sugar and a prey pile, and inspect answers. Fields and brushes come from the base
 * stub. Dev and e2e builds only (loaded through `stub-factory.ts`).
 */
export class StubV2Backend extends StubBackend {
  /**
   * `variant` 2: the layout 2 fixture colony (the numbers the existing e2e specs know), written
   * in the current snapshot layout with sizes and carried 0 and no nest block. `variant` 3: the
   * snapshot-v3 fixture. `variant` 4: the snapshot-v4 fixture with soil.
   */
  constructor(private readonly variant: 2 | 3 | 4 = 2) {
    super();
  }

  private slot: SlotViewsV2 | null = null;
  private sizes: Uint8Array | null = null;
  private carried: Uint8Array | null = null;
  /** Parity of the last soil state sent per nest row (-1 = nothing sent). */
  private soilSent: number[] = [-1, -1];
  private total = 0;
  /** Surface x, y of the fixture ants in pu, before the walk offset. */
  private baseX = new Int32Array(0);
  private baseY = new Int32Array(0);

  override init(options: SimInitOptions): void {
    super.init({ ...options, scenario: 'stub:0' });
    this.scenarioId = options.scenario;
    this.nextTick = FIXTURE_TICK_A;
    let fixture: SlotViewsV2;
    if (this.variant === 4) {
      const v4 = createSlotViews(buildSnapshotV4Slot(0), 0, FIXTURE_CAPACITY);
      this.sizes = v4.size;
      this.carried = v4.carried;
      fixture = v4;
    } else if (this.variant === 3) {
      const v3 = createSlotViewsV3(buildSnapshotV3Slot(0), 0, FIXTURE_CAPACITY);
      this.sizes = v3.size;
      fixture = v3;
    } else {
      fixture = createSlotViewsV2(buildSnapshotV2Slot(0), 0, FIXTURE_CAPACITY);
    }
    this.slot = fixture;
    this.total = Math.min(fixture.header[Hdr.HWM] as number, options.capacity);
    this.baseX = new Int32Array(this.total);
    this.baseY = new Int32Array(this.total);
    const midden = this.readWorldObjects().nests?.[0];
    for (let i = 0; i < this.total; i++) {
      const x = fixture.posX[i] as number;
      const y = fixture.posY[i] as number;
      if (fixture.layer[i] !== 0) {
        this.baseX[i] = x; // nest frame, kept as is
        this.baseY[i] = y;
      } else if (decodeVisual(fixture.visual[i] as number).kind === KindCode.CORPSE) {
        this.baseX[i] = (midden?.middenX ?? 0) + 4 * PU; // the fixture corpse lies at the midden
        this.baseY[i] = (midden?.middenY ?? 0) + 2 * PU;
      } else {
        // fixture surface ants are spread over 1200..1600 cm: pull them into the world
        this.baseX[i] = 80 * PU + Math.round((x - 1200 * PU) * 0.25);
        this.baseY[i] = 70 * PU + Math.round((y - 800 * PU) * 0.5);
      }
    }
  }

  override writeSnapshot(out: SlotViews): void {
    const f = this.slot as SlotViewsV2;
    const n = this.total;
    // surface ants (layer 0) walk a small triangle wave of the tick; the rest stay put
    const t = this.nextTick;
    for (let i = 0; i < n; i++) {
      let x = this.baseX[i] as number;
      if (f.layer[i] === 0 && decodeVisual(f.visual[i] as number).kind === KindCode.WORKER) {
        const phase = (Math.trunc(t / 4) + i * 7) % 40;
        x += (phase < 20 ? phase : 40 - phase) * (PU / 2);
      }
      out.posX[i] = x;
      out.posY[i] = this.baseY[i] as number;
    }
    out.heading.set(f.heading.subarray(0, n));
    out.gen.set(f.gen.subarray(0, n));
    out.layer.set(f.layer.subarray(0, n));
    out.flags.set(f.flags.subarray(0, n));
    out.colony.set(f.colony.subarray(0, n));
    out.visual.set(f.visual.subarray(0, n));
    if (this.sizes !== null) out.size.set(this.sizes.subarray(0, n));
    else out.size.fill(0, 0, n);
    if (this.carried !== null) out.carried.set(this.carried.subarray(0, n));
    else out.carried.fill(0, 0, n);
    const h = out.header;
    h[Hdr.TICK] = this.nextTick;
    h[Hdr.HWM] = n;
    h[Hdr.LIVE_COUNT] = n;
    h[Hdr.FLAGS] = 0;
    h[Hdr.TICK_OF_DAY] = this.nextTick % TICKS_PER_DAY;
  }

  override writeAggregates(out: Int32Array): void {
    super.writeAggregates(out); // piles (from our world objects) and active field chunks
    out[Agg.ANTS_ALIVE] = this.total;
    out[Agg.ANTS_CARRYING] = this.countCarrying();
    if (this.variant === 4) {
      writeColonyPanel(out, fixtureColonyPanelV4Part());
      writeColonyPanelV3(out, fixtureColonyPanelV4());
      for (const row of fixtureNestRowsV4()) writeNestRow(out, row);
      writeNestBuildPanel(out, fixtureNestBuildPanel(this.soilParity()));
    } else if (this.variant === 3) {
      writeColonyPanel(out, fixtureColonyPanelV2Part());
      writeColonyPanelV3(out, fixtureColonyPanelV3());
      for (const row of fixtureNestRows()) writeNestRow(out, row);
    } else {
      writeColonyPanel(out, fixtureColonyPanel());
    }
  }

  override readWorldObjects(): WorldObjects {
    if (this.variant === 4) return fixtureWorldV4();
    return this.variant === 3 ? fixtureWorldV3() : fixtureWorld();
  }

  /** 0 or 1: which state of the brood chamber the soil shows (toggles every 10 s of sim time). */
  private soilParity(): 0 | 1 {
    return (Math.trunc(this.nextTick / SOIL_TOGGLE_TICKS) % 2) as 0 | 1;
  }

  /** v4 only: the soil message of a nest row, in full or only when its state toggled. */
  readSoil(nest: number, full: boolean): ArrayBuffer | null {
    if (this.variant !== 4 || (nest !== 0 && nest !== 1)) return null;
    const parity = this.soilParity();
    if (!full && (nest === 1 || this.soilSent[nest] === parity)) return null;
    this.soilSent[nest] = parity;
    if (nest === 1) return encodeSoil(fixtureSoilMessage('founding'));
    const kind = full ? (parity === 0 ? 'full' : 'full1') : parity === 0 ? 'delta0' : 'delta';
    return encodeSoil(fixtureSoilMessage(kind));
  }

  /** v4 only: cell words of nest 0 from the soil fixture. */
  readCellInfo(nest: number, x: number, y: number, out: Int32Array): boolean {
    if (this.variant !== 4 || nest !== 0 || out.length !== CELL_INFO_WORDS) return false;
    encodeCellInfo(fixtureCellInfo(x, y), out);
    return true;
  }

  readInspect(id: number, out: Int32Array): boolean {
    const gen = Math.floor(id / 2 ** INDEX_BITS);
    const index = id % 2 ** INDEX_BITS;
    if (gen !== 1 || index >= this.total) return false;
    out.set(encodeInspectWords(this.infoOf(index), new Int32Array(INSPECT_WORDS)));
    return true;
  }

  /**
   * Inspect answer for fixture entity `index`: the protocol's worker and larva vectors, adapted
   * to the entity's own kind, place and state (the `kind` word is the sim's store `Kind`, 1 worker
   * to 6 corpse). A dev and e2e stand-in; the real answer comes from the sim.
   */
  private infoOf(index: number): InspectInfo {
    const f = this.slot as SlotViewsV2;
    const { kind, detail } = decodeVisual(f.visual[index] as number);
    const layer = f.layer[index] as number;
    const where = {
      layer,
      nest: layer >= 2 ? layer - 2 : 0,
      sizeTenthMm: this.sizes?.[index] ?? 0,
      posX: this.baseX[index] as number,
      posY: this.baseY[index] as number,
    };
    const worker = fixtureInspectWorker();
    const larva = fixtureInspectLarva();
    switch (kind) {
      case KindCode.QUEEN:
        return {
          ...worker,
          ...where,
          kind: 2,
          task: 0,
          taskState: 0,
          ageTicks: 7200 * 40,
          lifespanTicks: 7200 * 900,
          crop: 30_000,
          cropCap: 60_000,
          reserve: 9_000,
          reserveCap: 10_000,
        };
      case KindCode.EGG:
      case KindCode.LARVA:
      case KindCode.PUPA: {
        const stage = kind === KindCode.EGG ? 0 : kind === KindCode.LARVA ? 1 : 2;
        const hungry = kind === KindCode.LARVA && (detail & LarvaVisual.HUNGRY) !== 0;
        return {
          ...larva,
          ...where,
          kind: 5,
          broodStage: stage,
          broodNeed: stage === 1 ? 50_000 : 0,
          broodFed: stage === 1 ? (hungry ? 5_000 : 20_000) : 0,
          cropCap: stage === 1 ? 20_000 : 0,
          crop: stage === 1 ? 3_000 : 0,
          ageTicks: 7200 * (1 + stage),
          lifespanTicks: 0,
        };
      }
      case KindCode.CORPSE:
        return {
          ...worker,
          ...where,
          kind: 6,
          task: 0,
          taskState: 0,
          lifespanTicks: 0,
          ageTicks: 0,
          cropCap: 0,
          reserveCap: 0,
          deathCause: where.layer === 0 ? DeathCause.OUTSIDE : DeathCause.AGE,
        };
      default: {
        const task = workerTask(detail);
        return {
          ...worker,
          ...where,
          kind: 1,
          task: task.id,
          taskState: task.state,
          carriedType:
            detail === WorkerVisual.CARRYING_SUGAR
              ? 1
              : detail === WorkerVisual.CARRYING_PREY
                ? 2
                : detail === WorkerVisual.CARRYING_SEED
                  ? 7 // carried type 7: seed (ADR-009 4.1, types 7 to 9)
                  : 0,
          carriedAmount:
            detail === WorkerVisual.CARRYING_SUGAR ||
            detail === WorkerVisual.CARRYING_PREY ||
            detail === WorkerVisual.CARRYING_SEED
              ? 20_000
              : 0,
        };
      }
    }
  }

  private countCarrying(): number {
    const f = this.slot as SlotViewsV2;
    let n = 0;
    for (let i = 0; i < this.total; i++)
      if (((f.flags[i] as number) & EntityFlag.CARRYING) !== 0) n++;
    return n;
  }
}
