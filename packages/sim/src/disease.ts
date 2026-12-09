/**
 * Disease (M2.7, docs/design/m2-nest-numbers.md section 7, ADR-006 section 15 row M2-H).
 *
 * A worker or queen is healthy, exposed (spores on the cuticle, contagious) or infected (not
 * contagious). Sources: infectious corpses lying in a room of a nest, and contact with an exposed
 * nestmate (a trophallaxis exchange, `TrophallaxisSystem.onExchange`). Exposed ants clear
 * themselves (self-grooming) or are groomed clean after a contact with a healthy nestmate;
 * otherwise they are infected after `exposedCarryTicks`. An infection is fatal with the room or
 * the contact kill fraction (one draw, at infection) after `infectionLethalTicks` (death cause
 * DISEASE), else the ant recovers (no immunity).
 *
 * State lives in two entity columns, so it is hashed with the store and saved with it, and there
 * is no section of its own:
 * - `infection` (ADR-003 column 30): bits 0-1 the state (`InfectionState`), bit 2 the route
 *   (1 = contact), bit 3 the fatal draw;
 * - `deathTick` of a living ant: the tick the current state began (the column is 0 for a living
 *   ant otherwise and is overwritten by `becomeCorpse`).
 * `counters` are diagnostics for tests and bands (not state, not saved, reset on load).
 *
 * Per-ant work rides the physiology visit (`PhysiologySystem.visitHook` = `visit`): once per
 * physiology period per ant, so probabilities are per period. The room source counts are rebuilt
 * once per period by `run` (a scan of the corpse slots, no allocation). Which room a corpse lies
 * in is `roomOf`, one function (the tag of the air cell, `NestTable.zoneAt`); M2-N and M2-G can
 * replace it with `rooms.ts` rooms without touching the rest. Without a source nothing is drawn.
 */
import type { NestTable } from './nest.ts';
import { MAX_NESTS } from './nest.ts';
import { randInto, SystemId, systemKey } from './rng.ts';
import type { RuntimeDisease } from './runtime/nest-tuning.ts';
import type { System, TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Flag, Kind, type AntColumns, type AntStore } from './store.ts';

/** `infection & STATE_MASK`. */
export const InfectionState = { HEALTHY: 0, EXPOSED: 1, INFECTED: 2 } as const;
const STATE_MASK = 3;
/** `infection` bit: the route of the exposure was contact (else a room). */
export const ROUTE_CONTACT = 4;
/** `infection` bit: this infection is fatal. */
export const FATAL = 8;

const ROOM_TAGS = 16;
/** `DeathCause.DISEASE` of the protocol (aggregates-v2). */
export const DISEASE_CAUSE = 8;

/** Random draw streams of this system. */
const Draw = { ROOM: 0, SELF: 1, FATE: 2, CONTACT: 3, GROOM: 4 } as const;

export interface DiseaseCounters {
  exposedRoom: number;
  exposedContact: number;
  infected: number;
  recovered: number;
  groomed: number;
}

export interface DiseaseOptions {
  ants: AntStore;
  nests: NestTable;
  tuning: RuntimeDisease;
  /** Physiology period in ticks. */
  periodTicks: number;
  seed: number;
  /** The tick being run (`sim.nextTick` during a step). */
  clock: () => number;
  /** The death path (`DeathSystem.die`). */
  die: (i: number, cause: number) => boolean;
}

export class DiseaseSystem implements System<World> {
  readonly id = SystemId.DISEASE;
  readonly counters: DiseaseCounters = {
    exposedRoom: 0,
    exposedContact: 0,
    infected: 0,
    recovered: 0,
    groomed: 0,
  };
  /**
   * The room of a point of a nest: a key `nest * 16 + tag` or -1 outside a room. Default: the
   * tagged (non-general) air cell. Must not allocate.
   */
  roomOf: (nest: number, xPu: number, yPu: number) => number;

  readonly #o: DiseaseOptions;
  readonly #cols: AntColumns;
  readonly #key = systemKey(SystemId.DISEASE, 0);
  readonly #r = new Uint32Array(1);
  /** Infectious corpses per room key, rebuilt once per period. */
  readonly #sources = new Int32Array(MAX_NESTS * ROOM_TAGS);
  #any = false;

  constructor(o: DiseaseOptions) {
    this.#o = o;
    this.#cols = o.ants.cols;
    this.roomOf = (nest, x, y) => {
      const z = o.nests.zoneAt(nest, x, y);
      return z > 0 ? nest * ROOM_TAGS + z : -1;
    };
  }

  /** Infectious corpses counted in the room of tag `zone` of `nest` at the last refresh. */
  sourcesAt(nest: number, zone: number): number {
    return this.#sources[nest * ROOM_TAGS + zone] as number;
  }

  run = (ctx: TickContext): void => {
    if (ctx.tick % this.#o.periodTicks === 0) this.refreshSources(ctx.tick);
  };

  /** Rebuild the per-room counts of infectious corpses (a corpse older than the delay, not carried). */
  refreshSources(tick: number): void {
    const { kind, flags, layer, posX, posY, deathTick } = this.#cols;
    const src = this.#sources;
    const nests = this.#o.nests;
    const delay = this.#o.tuning.corpseInfectiousTicks;
    src.fill(0);
    let any = false;
    for (let i = 0, hwm = this.#o.ants.hwm; i < hwm; i++) {
      if (kind[i] !== Kind.CORPSE) continue;
      const f = flags[i] as number;
      if ((f & (Flag.ALIVE | Flag.DYING | Flag.CARRIED)) !== Flag.ALIVE) continue;
      if ((tick - (deathTick[i] as number)) >>> 0 < delay) continue;
      const nest = nests.nestOfLayer(layer[i] as number);
      if (nest < 0) continue;
      const room = this.roomOf(nest, posX[i] as number, posY[i] as number);
      if (room < 0) continue;
      src[room]!++;
      any = true;
    }
    this.#any = any;
  }

  /** Expose a healthy ant now (for tests and events); false when it is not healthy. */
  expose(i: number, contact: boolean): boolean {
    return this.#expose(i, contact, this.#o.clock());
  }

  #expose(i: number, contact: boolean, tick: number): boolean {
    const c = this.#cols;
    if ((c.infection[i] as number) & STATE_MASK) return false;
    c.infection[i] = InfectionState.EXPOSED | (contact ? ROUTE_CONTACT : 0);
    c.deathTick[i] = tick;
    if (contact) this.counters.exposedContact++;
    else this.counters.exposedRoom++;
    return true;
  }

  /** One uniform draw below `q` (a Q32 probability). */
  #draw(tick: number, id: number, stream: number, q: number): boolean {
    if (q <= 0) return false;
    randInto(this.#r, 0, this.#o.seed, this.#key, tick, id, stream);
    return (this.#r[0] as number) < q;
  }

  /**
   * The physiology visit of a living worker or queen, once per period. Returns true when the ant
   * died of the disease (the caller skips the rest of its visit).
   */
  visit = (i: number, tick: number): boolean => {
    const c = this.#cols;
    const inf = c.infection[i] as number;
    const st = inf & STATE_MASK;
    const t = this.#o.tuning;
    const period = this.#o.periodTicks;
    if (st === InfectionState.HEALTHY) {
      if (!this.#any) return false;
      const nest = this.#o.nests.nestOfLayer(c.layer[i] as number);
      if (nest < 0) return false;
      const room = this.roomOf(nest, c.posX[i] as number, c.posY[i] as number);
      if (room < 0) return false;
      const n = this.#sources[room] as number;
      if (n === 0) return false;
      const id = this.#o.ants.idOf(i);
      if (this.#draw(tick, id, Draw.ROOM, n * t.roomExposurePerCorpsePerTickQ32 * period))
        this.#expose(i, false, tick);
      return false;
    }
    const id = this.#o.ants.idOf(i);
    const age = (tick - (c.deathTick[i] as number)) >>> 0;
    if (st === InfectionState.EXPOSED) {
      if (this.#draw(tick, id, Draw.SELF, t.selfGroomPerTickQ32 * period)) {
        c.infection[i] = 0;
        c.deathTick[i] = 0;
        return false;
      }
      if (age >= t.exposedCarryTicks) {
        const kill = inf & ROUTE_CONTACT ? t.contactKillQ32 : t.killQ32;
        const fatal = this.#draw(tick, id, Draw.FATE, kill);
        c.infection[i] = InfectionState.INFECTED | (inf & ROUTE_CONTACT) | (fatal ? FATAL : 0);
        c.deathTick[i] = tick;
        this.counters.infected++;
      }
      return false;
    }
    if (age < t.infectionLethalTicks) return false;
    c.infection[i] = 0;
    c.deathTick[i] = 0;
    if (inf & FATAL) return this.#o.die(i, DISEASE_CAUSE);
    this.counters.recovered++;
    return false;
  };

  /** A trophallaxis exchange between two ants (`TrophallaxisSystem.onExchange`). */
  onContact = (a: number, b: number): void => {
    this.#contact(a, b);
    this.#contact(b, a);
  };

  /** `a` is exposed and in contact with a healthy `b`: it may pass spores on and be groomed clean. */
  #contact(a: number, b: number): void {
    const c = this.#cols;
    if (((c.infection[a] as number) & STATE_MASK) !== InfectionState.EXPOSED) return;
    if ((c.infection[b] as number) & STATE_MASK) return;
    const tick = this.#o.clock();
    const t = this.#o.tuning;
    const id = this.#o.ants.idOf(a);
    if (this.#draw(tick, id, Draw.CONTACT, t.contactTransmissionQ32)) this.#expose(b, true, tick);
    if (this.#draw(tick, id, Draw.GROOM, t.groomClearQ32)) {
      c.infection[a] = 0;
      c.deathTick[a] = 0;
      this.counters.groomed++;
    }
  }
}
