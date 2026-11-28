import {
  Agg,
  EntityFlag,
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  Hdr,
  INSPECT_WORDS,
  KindCode,
  TICKS_PER_DAY,
  buildSnapshotV2Inspect,
  buildSnapshotV2Slot,
  createSlotViews,
  decodeVisual,
  fixtureColonyPanel,
  fixtureWorld,
  writeColonyPanel,
  type SlotViews,
  type WorldObjects,
} from '@formicarium/protocol';
import type { SimInitOptions } from './backend.ts';
import { StubBackend } from './stub-backend.ts';

/** Scenario id of the v2 stub: the protocol fixture colony, not a simulation. */
export const STUB_V2_SCENARIO = 'stub:v2';

const PU = 256;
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
  private inspectWords: Int32Array[] = [];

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
    this.inspectWords = buildSnapshotV2Inspect();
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
    const f = this.slot as SlotViews;
    if (gen !== 1 || index >= this.total) return false;
    const kind = decodeVisual(f.visual[index] as number).kind;
    const words = this.inspectWords[kind === KindCode.WORKER || kind === KindCode.QUEEN ? 0 : 1];
    if (words === undefined || words.length !== INSPECT_WORDS) return false;
    out.set(words);
    return true;
  }

  private countCarrying(): number {
    const f = this.slot as SlotViews;
    let n = 0;
    for (let i = 0; i < this.total; i++)
      if (((f.flags[i] as number) & EntityFlag.CARRYING) !== 0) n++;
    return n;
  }
}
