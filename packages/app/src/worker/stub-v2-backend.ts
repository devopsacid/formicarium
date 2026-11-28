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
  createSlotViews,
  decodeVisual,
  fixtureColonyPanel,
  fixtureWorld,
  writeColonyPanel,
  type InspectInfo,
  type SlotViews,
  type WorldObjects,
} from '@formicarium/protocol';
import type { SimInitOptions } from './backend.ts';
import { StubBackend } from './stub-backend.ts';

/** Scenario id of the v2 stub: the protocol fixture colony, not a simulation. */
export const STUB_V2_SCENARIO = 'stub:v2';

const PU = 256;

/** Task id and state of a fixture worker, from its visual detail. */
function workerTask(detail: number): { id: number; state: number } {
  switch (detail) {
    case WorkerVisual.FORAGE_OUTBOUND:
      return { id: TaskId.FORAGE, state: 1 };
    case WorkerVisual.CARRYING_SUGAR:
    case WorkerVisual.CARRYING_PREY:
      return { id: TaskId.FORAGE, state: 4 };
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
 * world), aggregates layout 2 with the fixture colony panel, world objects format 2 with one
 * nest and a sugar and a prey pile, and inspect answers. Fields and brushes come from the base
 * stub. Dev and e2e builds only (loaded through `stub-factory.ts`).
 */
export class StubV2Backend extends StubBackend {
  private slot: SlotViews | null = null;
  private total = 0;
  /** Surface x, y of the fixture ants in pu, before the walk offset. */
  private baseX = new Int32Array(0);
  private baseY = new Int32Array(0);

  override init(options: SimInitOptions): void {
    super.init({ ...options, scenario: 'stub:0' });
    this.nextTick = FIXTURE_TICK_A;
    const fixture = createSlotViews(buildSnapshotV2Slot(0), 0, FIXTURE_CAPACITY);
    this.slot = fixture;
    this.total = Math.min(fixture.header[Hdr.HWM] as number, options.capacity);
    this.baseX = new Int32Array(this.total);
    this.baseY = new Int32Array(this.total);
    const midden = fixtureWorld().nests?.[0];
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
    const f = this.slot as SlotViews;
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
    writeColonyPanel(out, fixtureColonyPanel());
  }

  override readWorldObjects(): WorldObjects {
    return fixtureWorld();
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
    const f = this.slot as SlotViews;
    const { kind, detail } = decodeVisual(f.visual[index] as number);
    const where = {
      layer: f.layer[index] as number,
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
                : 0,
          carriedAmount:
            detail === WorkerVisual.CARRYING_SUGAR || detail === WorkerVisual.CARRYING_PREY
              ? 20_000
              : 0,
        };
      }
    }
  }

  private countCarrying(): number {
    const f = this.slot as SlotViews;
    let n = 0;
    for (let i = 0; i < this.total; i++)
      if (((f.flags[i] as number) & EntityFlag.CARRYING) !== 0) n++;
    return n;
  }
}
