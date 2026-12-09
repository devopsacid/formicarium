/**
 * Scenario events (ADR-008 section j): data in `scenario.events[]`, applied in phase 1 after the
 * intents, in array order. Each event has one trigger, `atTick` (design time converted at load)
 * or `whenWorkersAtLeast`. The runner keeps one hashed word, the index of the next event, so the
 * events are a strict sequence: an event waits for every earlier one, even when its own trigger
 * is already true (list time-triggered events in time order). Worker-count triggers are checked
 * on ticks divisible by 10, the tick after a colony window closes.
 */
import type { NestTable } from './nest.ts';
import { EventKind, type RuntimeEvent } from './runtime/scenario.ts';
import { SystemId } from './rng.ts';
import type { TickContext } from './scheduler.ts';
import type { StateSection, WordSink, WordSource, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { WorldTables } from './world.ts';
import type { RainState } from './water.ts';

/** `DeathCause.REMOVED` (ADR-008 section f.1). The death system of S2-C owns the enum. */
export const DEATH_CAUSE_REMOVED = 11;
/** Worker-count triggers are looked at when `tick % WORKER_CHECK_PERIOD === 0`. */
export const WORKER_CHECK_PERIOD = 10;

export interface EventTargets {
  readonly tables: WorldTables;
  readonly nests: NestTable;
  readonly ants: AntStore;
}

export interface ScenarioEventsOptions {
  /** The rain state a `rain` event drives (hashed with the EVENTS section when given). */
  rain?: RainState;
  /** Ticks between collapse checks while it rains (`tuning.collapse.rainCollapseCheckTicks`). */
  rainCheckTicks?: number;
}

export class ScenarioEvents {
  /** Index of the next event to fire (hashed). */
  next = 0;
  /** Collapse trigger hooks of M2-G (ADR-006 section 9.1); no-ops until `collapse.ts` sets them. */
  onRainStart: (tick: number) => void = () => undefined;
  onRainCheck: (tick: number) => void = () => undefined;
  onVibration: (nest: number, tick: number) => void = () => undefined;
  /**
   * Called for `removeQueen` with the queen's slot and the tick. The default records the cause
   * and the tick and kills her. S2-C replaces it with `die(queen, REMOVED)` so that she leaves a
   * corpse.
   */
  onRemoveQueen: (index: number, tick: number) => void;

  readonly #events: readonly RuntimeEvent[];
  readonly #t: EventTargets;
  readonly #rain: RainState | null;
  readonly #rainCheckTicks: number;

  constructor(
    events: readonly RuntimeEvent[],
    targets: EventTargets,
    options: ScenarioEventsOptions = {},
  ) {
    this.#events = events;
    this.#t = targets;
    this.#rain = options.rain ?? null;
    this.#rainCheckTicks = options.rainCheckTicks ?? 0;
    this.onRemoveQueen = (index, tick) => {
      const c = targets.ants.cols;
      c.deathCause[index] = DEATH_CAUSE_REMOVED;
      c.deathTick[index] = tick;
      targets.ants.kill(index);
    };
  }

  /** Fire every event that is next in line and due at `tick`, then run the rain clock. */
  update(tick: number): void {
    this.#sequence(tick);
    const rain = this.#rain;
    if (rain !== null && rain.active !== 0) {
      if (tick >= rain.endTick) rain.active = 0;
      else if (
        this.#rainCheckTicks > 0 &&
        tick > rain.startTick &&
        (tick - rain.startTick) % this.#rainCheckTicks === 0
      )
        this.onRainCheck(tick);
    }
  }

  #sequence(tick: number): void {
    const events = this.#events;
    let workers = -1; // counted at most once per call, only for a worker-count trigger
    while (this.next < events.length) {
      const e = events[this.next] as RuntimeEvent;
      if (e.atTick >= 0) {
        if (tick < e.atTick) return;
      } else {
        if (tick % WORKER_CHECK_PERIOD !== 0) return;
        if (workers < 0) workers = this.#countWorkers();
        if (workers < e.whenWorkersAtLeast) return;
      }
      this.#apply(e, tick);
      this.next++;
    }
  }

  /** The phase 1 system. */
  run = (ctx: TickContext): void => this.update(ctx.tick);

  #countWorkers(): number {
    const { flags, kind } = this.#t.ants.cols;
    let n = 0;
    for (let i = 0, hwm = this.#t.ants.hwm; i < hwm; i++) {
      if (
        kind[i] === Kind.WORKER &&
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE
      )
        n++;
    }
    return n;
  }

  #apply(e: RuntimeEvent, tick: number): void {
    const t = this.#t;
    if (e.kind === EventKind.CUT_NUTRIENT) {
      t.tables.cutNutrient(e.nutrient);
      if (e.nutrient === 1) t.nests.storePrey.fill(0); // prey: the nest store goes too (N§10 P)
    } else if (e.kind === EventKind.REMOVE_QUEEN) {
      const { flags, kind, colony } = t.ants.cols;
      for (let i = 0, hwm = t.ants.hwm; i < hwm; i++) {
        if (
          kind[i] === Kind.QUEEN &&
          colony[i] === e.colony &&
          ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE
        ) {
          this.onRemoveQueen(i, tick);
          break;
        }
      }
    } else if (e.kind === EventKind.RAIN) {
      const rain = this.#rain;
      if (rain === null) return;
      const end = tick + (e.durationTicks ?? 0);
      const q = e.intensityQ8 ?? 0;
      if (rain.active === 0) {
        rain.active = 1;
        rain.startTick = tick;
        rain.endTick = end;
        rain.intensityQ8 = q;
      } else {
        if (end > rain.endTick) rain.endTick = end;
        if (q > rain.intensityQ8) rain.intensityQ8 = q;
      }
      this.onRainStart(tick);
    } else if (e.kind === EventKind.VIBRATION) {
      this.onVibration(e.nest ?? 0, tick);
    } else if (e.kind === EventKind.ADD_PILE && e.pile !== null) {
      const p = e.pile;
      t.tables.addPile(p.xPu, p.yPu, 0, p.radiusPu, p.stockNg, p.qualityQ8, {
        nutrient: p.nutrient,
        food: p.food,
        cap: p.capNg,
        renewQ8: p.renewNgPerTickQ8,
      });
    }
  }
}

/** Phase 1 registration: `sim.register('intents', eventsSystem(events))`. */
export function eventsSystem(events: ScenarioEvents): {
  id: typeof SystemId.INTENTS;
  run: (ctx: TickContext, w: World) => void;
} {
  return { id: SystemId.INTENTS, run: events.run };
}

/**
 * Hash section EVENTS (tag 7): the index of the next event and, in a scenario with a soil block,
 * the rain state (four words; legacy scenarios hash the one word they always did).
 */
export function eventsSection(events: ScenarioEvents, rain: RainState | null = null): StateSection {
  return {
    tag: HashTag.EVENTS,
    version: rain === null ? 1 : 2,
    wordCount: () => (rain === null ? 1 : 1 + RAIN_WORDS),
    write(h: WordSink) {
      h.word(events.next);
      if (rain !== null) {
        h.word(rain.active);
        h.word(rain.startTick);
        h.word(rain.endTick);
        h.word(rain.intensityQ8);
      }
    },
    read(src: WordSource) {
      events.next = src.word();
      if (rain !== null) {
        rain.active = src.word();
        rain.startTick = src.word();
        rain.endTick = src.word();
        rain.intensityQ8 = src.word();
      }
    },
  };
}

const RAIN_WORDS = 4;
