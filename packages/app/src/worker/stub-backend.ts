import {
  Agg,
  EntityFlag,
  HDR_FLAG_REDUCED_DETAIL,
  Hdr,
  TICKS_PER_DAY,
  type Intent,
  type SlotViews,
} from '@formicarium/protocol';
import type { SimBackend, SimInitOptions } from './backend.ts';

/** Stub world: 200 cm square, in pu (1/256 cm). */
export const STUB_WORLD_PU = 256 * 200;
export const STUB_DEFAULT_DOTS = 5000;

// cos(k * 22.5 degrees) * 256, rounded; sin(k) = COS[(k + 12) & 15].
const COS16 = Int32Array.of(
  256,
  237,
  181,
  98,
  0,
  -98,
  -181,
  -237,
  -256,
  -237,
  -181,
  -98,
  0,
  98,
  181,
  237,
);

/** Integer hash of three words (murmur3 finaliser style), deterministic everywhere. */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35) ^ c;
  h = Math.imul(h ^ (h >>> 13), 0x85ebca6b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** `stub:N` selects the dot count; anything else uses the default. */
export function parseStubScenario(scenario: string, capacity: number): number {
  const m = /^stub:(\d{1,6})$/.exec(scenario);
  const n = m ? Number(m[1]) : STUB_DEFAULT_DOTS;
  return Math.max(0, Math.min(n, capacity));
}

/**
 * A few thousand dots doing a correlated random walk with integer maths only. It stands in
 * for the real kernel behind `SimBackend`; it has no sim semantics.
 */
export class StubBackend implements SimBackend {
  capacity = 0;
  nextTick = 0;
  private seed = 0;
  private count = 0;
  private reducedDetail = false;
  private posX = new Int32Array(0);
  private posY = new Int32Array(0);
  private heading = new Uint16Array(0);
  private flags = new Uint8Array(0);
  private queue: Intent[] = [];
  /** Intents applied so far (stub bookkeeping only). */
  intentsApplied = 0;

  init(options: SimInitOptions): void {
    this.capacity = options.capacity;
    this.seed = options.seed >>> 0;
    this.nextTick = 0;
    this.count = parseStubScenario(options.scenario, options.capacity);
    this.posX = new Int32Array(this.count);
    this.posY = new Int32Array(this.count);
    this.heading = new Uint16Array(this.count);
    this.flags = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const r = hash3(this.seed, 0xfffffff0, i);
      this.posX[i] = (r >>> 8) % STUB_WORLD_PU;
      this.posY[i] = hash3(this.seed, 0xfffffff1, i) % STUB_WORLD_PU;
      this.heading[i] = r & 0xffff;
      this.flags[i] = EntityFlag.ALIVE;
    }
  }

  applyIntent(intent: Intent): boolean {
    if (intent.tick < this.nextTick) return false;
    this.queue.push(intent);
    return true;
  }

  step(): void {
    const tick = this.nextTick;
    // Phase 1: intents stamped for this tick, in seq order.
    if (this.queue.length > 0) {
      const due = this.queue.filter((q) => q.tick === tick).sort((a, b) => a.seq - b.seq);
      this.queue = this.queue.filter((q) => q.tick > tick);
      for (const intent of due) {
        if (intent.kind === 'speed') this.reducedDetail = intent.level === 10;
        this.intentsApplied++;
      }
    }
    const { posX, posY, heading, flags, seed, count } = this;
    for (let i = 0; i < count; i++) {
      const r = hash3(seed, tick, i);
      const h = (heading[i]! + ((r & 0x7ff) - 0x400)) & 0xffff;
      const dir = h >>> 12;
      const speedPu = 60 + (i & 31) * 2;
      let x = posX[i]! + ((speedPu * COS16[dir]!) >> 8);
      let y = posY[i]! + ((speedPu * COS16[(dir + 12) & 15]!) >> 8);
      let hh = h;
      if (x < 0 || x >= STUB_WORLD_PU || y < 0 || y >= STUB_WORLD_PU) {
        x = Math.min(Math.max(x, 0), STUB_WORLD_PU - 1);
        y = Math.min(Math.max(y, 0), STUB_WORLD_PU - 1);
        hh = (h + 32768) & 0xffff;
      }
      posX[i] = x;
      posY[i] = y;
      heading[i] = hh;
      if (r >>> 20 === 0) flags[i] = flags[i]! ^ EntityFlag.CARRYING;
    }
    this.nextTick = tick + 1;
  }

  writeSnapshot(slot: SlotViews): void {
    const n = this.count;
    slot.posX.set(this.posX);
    slot.posY.set(this.posY);
    slot.heading.set(this.heading);
    slot.flags.set(this.flags);
    slot.gen.fill(1, 0, n);
    slot.layer.fill(0, 0, n);
    slot.colony.fill(0, 0, n);
    slot.visual.fill(1, 0, n);
    const h = slot.header;
    h[Hdr.TICK] = this.nextTick;
    h[Hdr.HWM] = n;
    h[Hdr.LIVE_COUNT] = n;
    h[Hdr.FLAGS] = this.reducedDetail ? HDR_FLAG_REDUCED_DETAIL : 0;
    h[Hdr.TICK_OF_DAY] = this.nextTick % TICKS_PER_DAY;
  }

  writeAggregates(out: Int32Array): void {
    let carrying = 0;
    for (let i = 0; i < this.count; i++)
      if ((this.flags[i]! & EntityFlag.CARRYING) !== 0) carrying++;
    out[Agg.ANTS_ALIVE] = this.count;
    out[Agg.ANTS_CARRYING] = carrying;
  }

  exportLog(): ArrayBuffer {
    return new ArrayBuffer(0);
  }
}
