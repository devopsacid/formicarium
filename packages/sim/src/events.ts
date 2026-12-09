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

/** `DeathCause.REMOVED` (ADR-008 section f.1). The death system of S2-C owns the enum. */
export const DEATH_CAUSE_REMOVED = 11;
/** Worker-count triggers are looked at when `tick % WORKER_CHECK_PERIOD === 0`. */
export const WORKER_CHECK_PERIOD = 10;

export interface EventTargets {
  readonly tables: WorldTables;
  readonly nests: NestTable;
  readonly ants: AntStore;
}

export class ScenarioEvents {
  /** Index of the next event to fire (hashed). */
  next = 0;
  /**
   * Called for `removeQueen` with the queen's slot and the tick. The default records the cause
   * and the tick and kills her. S2-C replaces it with `die(queen, REMOVED)` so that she leaves a
   * corpse.
   */
  onRemoveQueen: (index: number, tick: number) => void;

  readonly #events: readonly RuntimeEvent[];
  readonly #t: EventTargets;

  constructor(events: readonly RuntimeEvent[], targets: EventTargets) {
    this.#events = events;
    this.#t = targets;
    this.onRemoveQueen = (index, tick) => {
      const c = targets.ants.cols;
      c.deathCause[index] = DEATH_CAUSE_REMOVED;
      c.deathTick[index] = tick;
      targets.ants.kill(index);
    };
  }

  /** Fire every event that is next in line and due at `tick`. */
  update(tick: number): void {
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
    } else if (e.pile !== null) {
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

/** Hash section EVENTS (tag 7): the index of the next event. */
export function eventsSection(events: ScenarioEvents): StateSection {
  return {
    tag: HashTag.EVENTS,
    version: 1,
    wordCount: () => 1,
    write(h: WordSink) {
      h.word(events.next);
    },
    read(src: WordSource) {
      events.next = src.word();
    },
  };
}
