import {
  Agg,
  EntityFlag,
  Hdr,
  KindCode,
  NestWarState,
  PU_PER_CM,
  PheromoneType,
  TICKS_PER_DAY,
  WAR_NONE_COLONY,
  WarControl,
  WarEndReason,
  WarProfileId,
  WarState,
  WorkerVisual,
  packVisual,
  writeWarPanel,
  type Intent,
  type SlotViews,
  type WarColonyRow,
  type WorldObjects,
} from '@formicarium/protocol';
import type { SimInitOptions } from './backend.ts';
import { StubBackend } from './stub-backend.ts';

/**
 * Stub war scenarios (ADR-011 section 6, lane WAR-C2): a scripted battle that writes layout 5, so
 * the war UI is built and tested before (and independently of) the real sim. Not a simulation:
 * every number is a function of the tick.
 *
 * - `stub:war`: you lead colony A, the computer colony B; A wins, every B ant dies.
 * - `stub:war-watch`: observer mode; B wins because A's nest is raided out.
 * - `stub:war-draw`: you lead A; time runs out with ants alive on both sides: a draw.
 */
export const STUB_WAR_SCENARIO = 'stub:war';
export const STUB_WAR_WATCH_SCENARIO = 'stub:war-watch';
export const STUB_WAR_DRAW_SCENARIO = 'stub:war-draw';
export type StubWarKind = 'win' | 'watch' | 'draw';

export const STUB_WAR_SCENARIOS: readonly string[] = [
  STUB_WAR_SCENARIO,
  STUB_WAR_WATCH_SCENARIO,
  STUB_WAR_DRAW_SCENARIO,
];

/** Ants per colony and the tick the war ends on (60 s at 1x). */
export const STUB_WAR_ANTS = 30;
export const STUB_WAR_END_TICK = 600;
/** Tick the two lines meet. */
const CONTACT_TICK = 150;
const WORLD_CM = { w: 300, h: 200 } as const;
const ENTRANCES = [
  { x: 60, y: 100 },
  { x: 240, y: 100 },
] as const;
/** Real kernel timeout, in ticks (word `WAR_MAX_TICK`). */
const STUB_MAX_TICK = 3000;

/** Ants of each colony that die by the end, per kind. */
const LOSSES: Readonly<Record<StubWarKind, readonly [number, number]>> = {
  win: [12, 30],
  watch: [24, 10],
  draw: [20, 20],
};

const WORKER = packVisual(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND);
const CORPSE = packVisual(KindCode.CORPSE, 0);
/** Synthetic brush strokes (the "AI" painting its alarm and home marks) get their own seq range. */
const SYNTH_SEQ = 0x7f000000;

/** Tick colony `colony` ant `k` dies on, or Infinity. Spread over the battle, never at its end tick. */
export function stubWarDeathTick(kind: StubWarKind, colony: number, k: number): number {
  const losses = (LOSSES[kind][colony] as number) ?? 0;
  if (k >= losses) return Infinity;
  const span = STUB_WAR_END_TICK - 10 - (CONTACT_TICK + 10);
  return CONTACT_TICK + 10 + Math.floor(((k + 1) * span) / losses);
}

export function stubWarKind(scenario: string): StubWarKind {
  if (scenario === STUB_WAR_WATCH_SCENARIO) return 'watch';
  if (scenario === STUB_WAR_DRAW_SCENARIO) return 'draw';
  return 'win';
}

export class StubWarBackend extends StubBackend {
  private kind: StubWarKind = 'win';
  private synthSeq = 0;

  override init(options: SimInitOptions): void {
    super.init({ ...options, scenario: 'stub:0' });
    this.scenarioId = options.scenario;
    this.kind = stubWarKind(options.scenario);
    this.nextTick = 0;
    this.synthSeq = 0;
  }

  private get playerColony(): number {
    return this.kind === 'watch' ? WAR_NONE_COLONY : 0;
  }

  /** The sim is the authority on whose brush counts: a stroke for another colony is refused. */
  override applyIntent(intent: Intent): boolean {
    if (intent.kind === 'brush' && intent.colony !== this.playerColony) return false;
    return super.applyIntent(intent);
  }

  /** The colony's marks the "AI" lays: territory around its nest, alarm at its side of the fight. */
  private paint(colony: number, pheromone: number, xCm: number, yCm: number, radius: number): void {
    const stroke: Intent = {
      kind: 'brush',
      pheromone: pheromone as PheromoneType,
      colony,
      layer: 0,
      strength: 220,
      radiusCells: radius,
      points: Int32Array.of(Math.round(xCm * PU_PER_CM), Math.round(yCm * PU_PER_CM)),
      tick: this.nextTick,
      seq: SYNTH_SEQ + this.synthSeq++,
    };
    super.applyIntent(stroke);
  }

  override step(): void {
    const t = this.nextTick;
    if (t % 40 === 0) {
      for (let c = 0; c < 2; c++) {
        const e = ENTRANCES[c] as { x: number; y: number };
        this.paint(c, PheromoneType.Home, e.x, e.y, 8);
      }
    }
    if (t >= CONTACT_TICK && t < STUB_WAR_END_TICK && t % 20 === 0) {
      this.paint(0, PheromoneType.Alarm, 140, 100, 5);
      this.paint(1, PheromoneType.Alarm, 160, 100, 5);
    }
    super.step();
  }

  /** Where ant `k` of `colony` is at tick `t`, in cm, and its heading (16-bit turn). */
  private place(colony: number, k: number, t: number): { x: number; y: number; h: number } {
    const e = ENTRANCES[colony] as { x: number; y: number };
    const dir = colony === 0 ? 1 : -1;
    const fx = 150 + (((k * 53) % 21) - 10) + dir * -1.5;
    const fy = 100 + (((k * 37) % 61) - 30);
    const sx = e.x + dir * (8 + (k % 5) * 2);
    const sy = 100 + (((k * 29) % 41) - 20);
    const p = Math.min(1, t / CONTACT_TICK);
    return {
      x: sx + (fx - sx) * p,
      y: sy + (fy - sy) * p,
      h: colony === 0 ? 0 : 32768,
    };
  }

  override writeSnapshot(slot: SlotViews): void {
    const t = this.nextTick;
    const n = 2 * STUB_WAR_ANTS;
    for (let k = 0; k < STUB_WAR_ANTS; k++) {
      for (let c = 0; c < 2; c++) {
        const i = 2 * k + c;
        const dead = (stubWarDeathTick(this.kind, c, k) as number) <= t;
        const p = this.place(c, k, dead ? Math.min(t, stubWarDeathTick(this.kind, c, k)) : t);
        slot.posX[i] = Math.round(p.x * PU_PER_CM);
        slot.posY[i] = Math.round(p.y * PU_PER_CM);
        slot.heading[i] = p.h;
        slot.gen[i] = 1;
        slot.layer[i] = 0;
        slot.colony[i] = c;
        slot.size[i] = 0;
        slot.carried[i] = 0;
        if (dead) {
          slot.visual[i] = CORPSE;
          slot.flags[i] = EntityFlag.ALIVE;
          continue;
        }
        slot.visual[i] = WORKER;
        const f = this.fightingOf(c, k, t);
        slot.flags[i] =
          EntityFlag.ALIVE |
          (f ? EntityFlag.FIGHTING : 0) |
          (this.injuredOf(c, k, t) ? EntityFlag.INJURED : 0);
      }
    }
    const h = slot.header;
    h[Hdr.TICK] = t;
    h[Hdr.HWM] = n;
    h[Hdr.LIVE_COUNT] = n;
    h[Hdr.FLAGS] = 0;
    h[Hdr.TICK_OF_DAY] = t % TICKS_PER_DAY;
  }

  private fightingOf(colony: number, k: number, t: number): boolean {
    if (t < CONTACT_TICK || t >= STUB_WAR_END_TICK) return false;
    return ((k + colony + (t >> 4)) & 3) !== 0;
  }

  private injuredOf(colony: number, k: number, t: number): boolean {
    if (t < CONTACT_TICK) return false;
    const die = stubWarDeathTick(this.kind, colony, k);
    return die - t < 60 || (k % 7 === 0 && t > 250);
  }

  /** The panel words at tick `t`, counted from the same per-ant rules the snapshot uses. */
  private panelRows(t: number, ended: boolean): WarColonyRow[] {
    const rows: WarColonyRow[] = [];
    const dead = [0, 0];
    for (let c = 0; c < 2; c++)
      for (let k = 0; k < STUB_WAR_ANTS; k++)
        if ((stubWarDeathTick(this.kind, c, k) as number) <= t) dead[c] = (dead[c] as number) + 1;
    for (let c = 0; c < 2; c++) {
      let fighting = 0;
      let injured = 0;
      for (let k = 0; k < STUB_WAR_ANTS; k++) {
        if ((stubWarDeathTick(this.kind, c, k) as number) <= t) continue;
        if (this.fightingOf(c, k, t)) fighting++;
        if (this.injuredOf(c, k, t)) injured++;
      }
      const loser = this.kind === 'win' ? 1 : this.kind === 'watch' ? 0 : -1;
      const ramp =
        c === loser ? Math.max(0, Math.min(255, Math.round(((t - 300) * 255) / 300))) : 0;
      const drawPressure = this.kind === 'draw' ? Math.min(90, Math.max(0, (t - 300) >> 2)) : 0;
      const pressure = Math.max(ramp, drawPressure);
      const raidedOut = this.kind === 'watch' && c === 0 && ended;
      const nestState = raidedOut
        ? NestWarState.RAIDED_OUT
        : pressure >= 200
          ? NestWarState.BREACHED
          : pressure >= 60
            ? NestWarState.UNDER_ATTACK
            : NestWarState.OK;
      rows.push({
        alive: STUB_WAR_ANTS - (dead[c] as number),
        inside: Math.max(0, STUB_WAR_ANTS - (dead[c] as number) - fighting - 6),
        fighting,
        injured,
        deadCum: dead[c] as number,
        killsCum: dead[1 - c] as number,
        foodStore: 40 + Math.floor(t / 5),
        foodDeliveredCum: Math.floor(t / 8),
        corpsesRetrievedCum: Math.floor((dead[1 - c] as number) / 3),
        raidPressureQ8: pressure,
        nestState,
        control: this.playerColony === c ? WarControl.PLAYER : WarControl.AI,
        profileId: c === 0 ? WarProfileId.LASIUS_NIGER : WarProfileId.TETRAMORIUM_CAESPITUM,
        startAnts: STUB_WAR_ANTS,
      });
    }
    return rows;
  }

  override writeAggregates(out: Int32Array): void {
    super.writeAggregates(out);
    const t = this.nextTick;
    const ended = t >= STUB_WAR_END_TICK;
    const winner = ended
      ? this.kind === 'win'
        ? 0
        : this.kind === 'watch'
          ? 1
          : WAR_NONE_COLONY
      : WAR_NONE_COLONY;
    const reason = !ended
      ? WarEndReason.NONE
      : this.kind === 'win'
        ? WarEndReason.ELIMINATION
        : this.kind === 'watch'
          ? WarEndReason.RAIDED_OUT
          : WarEndReason.TIMEOUT;
    out[Agg.ANTS_ALIVE] = 2 * STUB_WAR_ANTS;
    writeWarPanel(out, {
      state: ended ? WarState.ENDED : WarState.RUNNING,
      colonyCount: 2,
      playerColony: this.playerColony,
      winner,
      endReason: reason,
      endTick: ended ? STUB_WAR_END_TICK : 0,
      maxTick: STUB_MAX_TICK,
      colonies: this.panelRows(ended ? STUB_WAR_END_TICK : t, ended),
    });
  }

  override readWorldObjects(): WorldObjects {
    const pu = (cm: number): number => Math.round(cm * PU_PER_CM);
    return {
      widthPu: pu(WORLD_CM.w),
      heightPu: pu(WORLD_CM.h),
      entrances: ENTRANCES.map((e, colony) => ({ x: pu(e.x), y: pu(e.y), layer: 0, colony })),
      piles: [{ x: pu(150), y: pu(100), layer: 0, radiusPu: pu(8), amount: 300 }],
    };
  }
}
