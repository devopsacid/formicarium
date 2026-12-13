/**
 * Brood (ADR-008 c.1, c.4, c.5, numbers file section 3): egg, larva and pupa are rows of the ant
 * store (`Kind.BROOD`, `broodStage` 0/1/2) and the pupa becomes an adult worker in the same slot.
 *
 * Time and columns. `birthTick` is the start tick of the current stage and `lifespanTicks` its
 * length, with the +-`stageJitterQ8` jitter drawn on entering the stage (the founders' columns
 * follow the same convention). A stage ends when `(tick - birthTick) >= lifespanTicks`; the next
 * stage starts exactly at `birthTick + lifespanTicks`, so the egg-to-adult time is the sum of the
 * stage lengths plus at most one physiology period (detection of the last step). Progress
 * (`broodProgress`, Q16) is derived from elapsed time and never rounds a rate. A stalled larva
 * shifts its start by one period per visit, which freezes its progress.
 *
 * Larvae (N 3.2). Protein gates progress: `allowed = fed / need + lead`, one portion of lead.
 * A larva with a protein shortfall of more than half a portion is hungry and, while
 * `directFeeding` is on, draws one portion from the nest prey store at its visit. This direct
 * draw is the hook of the nurse task: S2-C sets `directFeeding = false`, finds hungry larvae
 * with `hungry(i)` and credits what a nurse carried with `feedLarva(i, proteinNg, sugarNg)`.
 * The draw is capped at the remaining need, so a raised worker costs `proteinPerWorkerNg` (76.7 ug).
 * Larval sugar travels with the protein and never gates progress. Pupae need no food. Brood
 * mortality is not modelled: the numbers file gives survival fractions, but the species data
 * carries no field for them (they include eggs eaten, which famine cannibalism covers).
 *
 * Famine cannibalism (`updateFamine`, `famineCannibalism`) runs in the colony phase (colony.ts,
 * every 10 ticks); `selfCannibalism` makes this system run it itself instead (tests).
 */
import { DeathCause } from '@formicarium/protocol';
import { initAdultWorker } from './newborn.ts';
import type { NestTable } from './nest.ts';
import type { ColonyLedger } from './queen.ts';
import { randInto, systemKey, SystemId } from './rng.ts';
import { Nutrient } from './runtime/foods.ts';
import type { Runtime } from './runtime/load.ts';
import { CannibalStage, type RuntimeSpecies } from './runtime/species.ts';
import { due, dueStart } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Flag, Kind, type AntColumns, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';

const Q16 = 65_536;
/** Draw cell of `stageLength` (see `randInto`). */
const DRAW = new Uint32Array(1);
const BROOD_KEY = systemKey(SystemId.BROOD, 0);
export const BroodStage = { EGG: 0, LARVA: 1, PUPA: 2 } as const;

/**
 * Caste of a new pupa (ADR-008 c.4 hook). *L. niger* has one caste, the minor worker (index 0).
 * Majors (release 1.1) and gynes and males (M5) decide here from the protein received, the colony
 * size and the policy word.
 */
export function chooseCaste(
  species: RuntimeSpecies,
  broodFedNg: number,
  colonyWorkers: number,
  policy?: number,
): number {
  void [species, broodFedNg, colonyWorkers, policy]; // inputs of the future castes
  return 0;
}

/** Stage length with the species jitter: `nominal x (1 + j x u)`, u uniform in [-1, 1]. */
function stageLength(
  nominal: number,
  jitterQ8: number,
  seed: number,
  tick: number,
  id: number,
  draw: number,
): number {
  randInto(DRAW, 0, seed, BROOD_KEY, tick, id, draw);
  const off = ((DRAW[0] as number) % (2 * jitterQ8 + 1)) - jitterQ8;
  return Math.floor((nominal * (256 + off)) / 256);
}

/**
 * Initialise a queen-laid egg (spawn hook, `SPAWN_ROLE_LAID_EGG`): stage 0 starting at the
 * laying tick, with its jittered length.
 */
export function initLaidEgg(
  cols: AntColumns,
  i: number,
  id: number,
  sp: RuntimeSpecies,
  seed: number,
  layTick: number,
  durationQ8 = 256,
): void {
  cols.broodStage[i] = BroodStage.EGG;
  cols.broodProgress[i] = 0;
  cols.birthTick[i] = layTick;
  cols.lifespanTicks[i] = stageLength(
    durationQ8 === 256 ? sp.brood.eggTicks : Math.floor((sp.brood.eggTicks * durationQ8) / 256),
    sp.brood.stageJitterQ8,
    seed,
    layTick,
    id,
    0,
  );
}

/**
 * The founding phase's hooks into brood (ADR-006 section 8, M2-F). Brood laid while the queen is
 * sealed in carries a nonzero `size` column (the nanitic size, 0.1 mm); every other brood item has
 * 0. Marked larvae need `massQ16` of a worker's protein and sugar and develop in `durationQ8` of
 * the M1 stage lengths; a marked pupa that ecloses is handed to `onEclose`.
 */
export interface NaniticHooks {
  /** Nanitic mass share of a worker, Q16 (size ratio cubed). */
  massQ16: number;
  /** Stage length share, Q8 (256 = the M1 stage). */
  durationQ8: number;
  /** A marked pupa became a worker in slot `i` (normal worker columns set); `marker` is its size. */
  onEclose(i: number, marker: number): void;
}

export interface BroodOptions {
  ants: AntStore;
  rt: Runtime;
  nests: NestTable;
  stores: NestStores;
  ledger: ColonyLedger;
}

export class BroodSystem implements System<World> {
  readonly id = SystemId.BROOD;
  /** Larvae draw their protein and sugar from the nest stores themselves (until S2-C nurses). */
  directFeeding = true;
  /**
   * Run the famine update and cannibalism every period from this system. Off in a living colony,
   * where the colony phase (colony.ts) calls them.
   */
  selfCannibalism = true;
  /**
   * How an eaten brood item dies. The default records the cause and frees the slot; the colony
   * installer wraps it to count the death, and S2-C replaces it with `die(i, CANNIBALISED)`.
   */
  killBrood: (i: number, colony: number, tick: number) => void;
  /** Founding brood (M2-F); null in every scenario without a founding colony. */
  nanitic: NaniticHooks | null = null;

  readonly #ants: AntStore;
  readonly #rt: Runtime;
  readonly #sp: RuntimeSpecies;
  readonly #nests: NestTable;
  readonly #stores: NestStores;
  readonly #ledger: ColonyLedger;
  readonly #rankEgg: number;
  readonly #rankYoung: number;
  readonly #rankOld: number;
  readonly #leadQ16: number;
  readonly #halfPortion: number;

  constructor(o: BroodOptions) {
    this.#ants = o.ants;
    this.#rt = o.rt;
    const sp = o.rt.species[o.rt.scenario.speciesIndex];
    if (sp === undefined) throw new Error('BroodSystem needs a living scenario with a species');
    this.#sp = sp;
    this.#nests = o.nests;
    this.#stores = o.stores;
    this.#ledger = o.ledger;
    const order = sp.brood.cannibalismOrder;
    this.#rankEgg = order.indexOf(CannibalStage.EGG);
    this.#rankYoung = order.indexOf(CannibalStage.LARVA_YOUNG);
    this.#rankOld = order.indexOf(CannibalStage.LARVA_OLD);
    const portion = o.rt.tuning.colony.larvaFeedPortionNg;
    this.#leadQ16 = Math.floor((portion * Q16) / sp.brood.proteinPerWorkerNg);
    this.#halfPortion = portion >> 1;
    this.killBrood = (i, _colony, tick) => {
      const cols = this.#ants.cols;
      cols.deathCause[i] = DeathCause.CANNIBALISED;
      cols.deathTick[i] = tick;
      this.#ants.kill(i);
    };
  }

  /** Protein a larva `i` needs to become an adult: a worker's, or the nanitic share of it. */
  needOf(i: number): number {
    const nan = this.nanitic;
    const need = this.#sp.brood.proteinPerWorkerNg;
    return nan !== null && (this.#ants.cols.size[i] as number) !== 0
      ? Math.floor((need * nan.massQ16) / Q16)
      : need;
  }

  /** Sugar a larva `i` carries by the time it pupates (the same share). */
  sugarNeedOf(i: number): number {
    const nan = this.nanitic;
    const need = this.#sp.brood.larvaSugarPerWorkerNg;
    return nan !== null && (this.#ants.cols.size[i] as number) !== 0
      ? Math.floor((need * nan.massQ16) / Q16)
      : need;
  }

  /** `nominal` scaled to the development speed of brood `i` (founding brood is faster). */
  #stageNominal(i: number, nominal: number): number {
    const nan = this.nanitic;
    return nan !== null && (this.#ants.cols.size[i] as number) !== 0
      ? Math.floor((nominal * nan.durationQ8) / 256)
      : nominal;
  }

  /** True when larva `i` is short of protein by more than half a portion (the brood-hunger rule). */
  hungry(i: number): boolean {
    const c = this.#ants.cols;
    if (c.kind[i] !== Kind.BROOD || c.broodStage[i] !== BroodStage.LARVA) return false;
    const need = this.needOf(i);
    const fed = c.broodFed[i] as number;
    if (fed >= need) return false;
    return fed - Math.floor(((c.broodProgress[i] as number) * need) / Q16) < this.#halfPortion;
  }

  /**
   * Credit protein (and sugar) that a nurse brought to larva `i`. Returns the protein accepted
   * (capped at the larva's remaining need).
   */
  feedLarva(i: number, proteinNg: number, sugarNg = 0): number {
    const c = this.#ants.cols;
    if (c.kind[i] !== Kind.BROOD || c.broodStage[i] !== BroodStage.LARVA) return 0;
    const need = this.needOf(i);
    const fed = c.broodFed[i] as number;
    const take = Math.min(proteinNg, need - fed);
    if (take <= 0) return 0;
    c.broodFed[i] = fed + take;
    const roomS = this.sugarNeedOf(i) - (c.crop[i] as number);
    if (sugarNg > 0 && roomS > 0) c.crop[i] = (c.crop[i] as number) + Math.min(sugarNg, roomS);
    return take;
  }

  run = (ctx: TickContext, w: World): void => {
    this.#sweep(ctx, w);
    const period = this.#rt.tuning.colony.physiologyPeriodTicks;
    if (ctx.tick % period === period - 1 && this.selfCannibalism) this.#famine(ctx.tick);
  };

  // The ant loop and the once-per-period famine pass are separate methods: a hot loop is compiled
  // by on-stack replacement through to the end of its function, and a rarely run tail without
  // type feedback made that code deoptimise on every call.
  #sweep(ctx: TickContext, w: World): void {
    const ants = w.ants;
    const cols = ants.cols;
    const { flags, kind, stepDt } = cols;
    const tick = ctx.tick;
    const period = this.#rt.tuning.colony.physiologyPeriodTicks;
    const reduced = ctx.reducedDetail;
    const step = reduced ? 1 : period;
    for (let i = reduced ? 0 : dueStart(tick, period), hwm = ants.hwm; i < hwm; i += step) {
      if (kind[i] !== Kind.BROOD) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, period)) continue;
      this.#visit(i, tick, ctx.seed, period);
    }
  }

  #famine(tick: number): void {
    for (let c = 0; c < this.#ledger.colonyCount; c++) {
      this.#ledger.triagePeriod[c] = 0;
      this.updateFamine(c, tick);
      this.famineCannibalism(c, tick);
    }
  }

  #visit(i: number, tick: number, seed: number, period: number): void {
    const cols = this.#ants.cols;
    const sp = this.#sp;
    const id = this.#ants.idOf(i);
    let stage = cols.broodStage[i] as number;
    let start = cols.birthTick[i] as number;
    let len = cols.lifespanTicks[i] as number;

    if (stage === BroodStage.EGG) {
      const elapsed = (tick - start) >>> 0;
      if (elapsed < len) {
        cols.broodProgress[i] = Math.min(Q16 - 1, Math.floor((elapsed * Q16) / len));
        return;
      }
      // hatch: the larva starts exactly where the egg ended
      stage = BroodStage.LARVA;
      start = (start + len) >>> 0;
      len = stageLength(
        this.#stageNominal(i, sp.brood.larvaTicks),
        sp.brood.stageJitterQ8,
        seed,
        tick,
        id,
        1,
      );
      cols.broodStage[i] = stage;
      cols.birthTick[i] = start;
      cols.lifespanTicks[i] = len;
      cols.broodProgress[i] = 0;
      cols.broodFed[i] = 0;
      cols.taskTimer[i] = 0;
      cols.crop[i] = 0;
    }

    if (stage === BroodStage.LARVA) {
      this.#larva(i, tick, seed, period);
      return;
    }

    // pupa
    const elapsed = (tick - start) >>> 0;
    if (elapsed < len) {
      cols.broodProgress[i] = Math.min(Q16 - 1, Math.floor((elapsed * Q16) / len));
      return;
    }
    this.#eclose(i, tick, seed, id);
  }

  #larva(i: number, tick: number, seed: number, period: number): void {
    const cols = this.#ants.cols;
    // start, length and id are re-read here: a uint32 above 2^30 (a founder's wrapped birth tick)
    // passed as an argument of a call V8 does not inline is boxed, a column read is not
    const start = cols.birthTick[i] as number;
    const len = cols.lifespanTicks[i] as number;
    const id = this.#ants.idOf(i);
    const sp = this.#sp;
    const need = this.needOf(i);
    const ct = this.#rt.tuning.colony;
    const progress = cols.broodProgress[i] as number;
    let fed = cols.broodFed[i] as number;

    if (this.directFeeding && fed < need && this.hungry(i)) {
      const nest = this.#nests.nestOfLayer(cols.layer[i] as number);
      if (nest >= 0) {
        const got = this.#stores.withdraw(
          nest,
          Nutrient.PREY,
          Math.min(ct.larvaFeedPortionNg, need - fed),
        );
        if (got > 0) {
          fed += got;
          cols.broodFed[i] = fed;
          const roomS = this.sugarNeedOf(i) - (cols.crop[i] as number);
          if (roomS > 0)
            cols.crop[i] =
              (cols.crop[i] as number) +
              this.#stores.withdraw(nest, Nutrient.SUGAR, Math.min(ct.larvaSugarPortionNg, roomS));
        }
      }
    }

    const elapsed = (tick - start) >>> 0;
    let stalled: boolean;
    if (elapsed >= len) {
      if (fed >= need) {
        // pupation: the next stage starts where the larval stage ended
        const pupaLen = stageLength(
          this.#stageNominal(i, sp.brood.pupaTicks),
          sp.brood.stageJitterQ8,
          seed,
          tick,
          id,
          2,
        );
        cols.broodStage[i] = BroodStage.PUPA;
        cols.birthTick[i] = (start + len) >>> 0;
        cols.lifespanTicks[i] = pupaLen;
        cols.broodProgress[i] = 0;
        cols.taskTimer[i] = 0;
        cols.destinedCaste[i] = chooseCaste(
          sp,
          fed,
          this.#ledger.workers[cols.colony[i] as number] as number,
        );
        return;
      }
      stalled = true;
    } else {
      const p = Math.floor((elapsed * Q16) / len);
      const allowed =
        Math.floor((fed * Q16) / need) +
        (need === sp.brood.proteinPerWorkerNg
          ? this.#leadQ16
          : Math.floor((ct.larvaFeedPortionNg * Q16) / need));
      stalled = p > allowed;
      if (!stalled) cols.broodProgress[i] = Math.min(Q16 - 1, p);
    }
    if (stalled) {
      cols.birthTick[i] = (start + period) >>> 0;
      const t = (cols.taskTimer[i] as number) + period;
      cols.taskTimer[i] = t > 65_535 ? 65_535 : t;
      // D2.2 c: triage. A larva stalled for `larvaTriageStallTicks` is eaten, at most
      // `cannibalPerEval` per colony per period, and half its protein goes back to the store
      if (t >= sp.brood.larvaTriageStallTicks) {
        const colony = cols.colony[i] as number;
        const L = this.#ledger;
        if ((L.triagePeriod[colony] as number) < ct.cannibalPerEval) {
          const nest = this.#nests.nestOfColony(colony);
          if (nest >= 0)
            this.#stores.depositNutrient(
              nest,
              Nutrient.PREY,
              ((cols.broodFed[i] as number) * sp.brood.cannibalismRecoveryQ8) >> 8,
            );
          L.triagePeriod[colony]!++;
          L.cannibalised[colony]!++;
          this.killBrood(i, colony, tick);
        }
      }
    } else {
      cols.taskTimer[i] = 0;
    }
    void progress;
  }

  /** Eclosion in place: the slot becomes a worker (ADR-008 c.4). */
  #eclose(i: number, tick: number, seed: number, id: number): void {
    const cols = this.#ants.cols;
    const sp = this.#sp;
    const colony = cols.colony[i] as number;
    const marker = cols.size[i] as number;
    cols.kind[i] = Kind.WORKER;
    cols.flags[i] = (cols.flags[i] as number) & ~Flag.CARRIED; // a pupa that ecloses in its carrier's arms
    cols.caste[i] = cols.destinedCaste[i] as number;
    cols.destinedCaste[i] = 0;
    cols.birthTick[i] = tick;
    cols.broodStage[i] = 0;
    cols.broodProgress[i] = 0;
    cols.broodFed[i] = 0;
    cols.taskTimer[i] = 0;
    cols.taskTarget[i] = 0;
    cols.task[i] = 0;
    cols.taskState[i] = 0;
    initAdultWorker(cols, i, sp, this.#rt.tuning.colony, seed, id, 0);
    cols.speed[i] = sp.worker.speedUnits;
    this.#ledger.eclosed[colony]!++;
    if (marker !== 0 && this.nanitic !== null) this.nanitic.onEclose(i, marker);
  }

  /**
   * Famine cannibalism of one colony (ADR-008 c.5): when its prey store is at or below
   * `cannibalismStartStoreNg` and a larva has been stalled for `larvaStallLimitTicks`, eat up to
   * `cannibalPerEval` brood in `cannibalismOrder` (eggs, young larvae, old larvae; lowest progress
   * first, ties by ascending slot; pupae never) and return `cannibalismRecoveryQ8` of each one's
   * invested protein to the store. Returns the number eaten.
   */
  famineCannibalism(colony: number, tick: number): number {
    const nest = this.#nests.nestOfColony(colony);
    const ct = this.#rt.tuning.colony;
    if (nest < 0 || this.#stores.amount(nest, Nutrient.PREY) > ct.cannibalismStartStoreNg) return 0;
    if (!this.#anyStalled(colony)) return 0;
    const ants = this.#ants;
    const cols = ants.cols;
    const { broodStage } = cols;
    const recoveryQ8 = this.#sp.brood.cannibalismRecoveryQ8;
    let recovered = 0;
    let eaten = 0;
    while (eaten < ct.cannibalPerEval) {
      const v = this.#victim(colony);
      if (v < 0) break;
      const invested =
        broodStage[v] === BroodStage.EGG
          ? this.#sp.queen.proteinPerEggNg
          : (cols.broodFed[v] as number);
      recovered += (invested * recoveryQ8) >> 8;
      this.killBrood(v, colony, tick);
      this.#ledger.cannibalised[colony]!++;
      eaten++;
    }
    if (recovered > 0) this.#stores.depositNutrient(nest, Nutrient.PREY, recovered);
    return eaten;
  }

  /**
   * Famine flag of a colony (D3.2): set when the cannibalism trigger holds (prey store at or below
   * the start level with a stalled larva), cleared only once foragers have delivered
   * `famineClearPortionsCount` larval portions since it was set (`famineIncomeNg`). The protein
   * that cannibalism and triage return to the store is the colony's own brood and does not count.
   * Floor: it also clears `famineMaxDurationTicks` after it was set (`famineSinceTick`), so a
   * colony that never reaches prey cannot keep its queen unfed for ever. If a larva is still
   * stalled and the store still low, the next update sets it again from that tick.
   */
  updateFamine(colony: number, tick: number): void {
    const nest = this.#nests.nestOfColony(colony);
    if (nest < 0) return;
    const store = this.#stores.amount(nest, Nutrient.PREY);
    const ct = this.#rt.tuning.colony;
    const L = this.#ledger;
    if (L.famine[colony] !== 0) {
      if (
        (L.famineIncomeNg[colony] as number) >= ct.larvaFeedPortionNg * ct.famineClearPortions ||
        (tick - (L.famineSinceTick[colony] as number)) >>> 0 >= ct.famineMaxDurationTicks
      )
        L.famine[colony] = 0;
    } else if (store <= ct.cannibalismStartStoreNg && this.#anyStalled(colony)) {
      L.famine[colony] = 1;
      L.famineIncomeNg[colony] = 0;
      L.famineSinceTick[colony] = tick;
    }
  }

  /** True when a living larva of the colony has been stalled for the stall limit. */
  #anyStalled(colony: number): boolean {
    const ants = this.#ants;
    const { flags, kind, broodStage, taskTimer } = ants.cols;
    const limit = this.#sp.brood.larvaStallLimitTicks;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (
        kind[i] === Kind.BROOD &&
        broodStage[i] === BroodStage.LARVA &&
        ants.cols.colony[i] === colony &&
        (taskTimer[i] as number) >= limit &&
        ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE
      )
        return true;
    }
    return false;
  }

  /** Next brood item to eat in the species' order, or -1. */
  #victim(colony: number): number {
    const ants = this.#ants;
    const { flags, kind, broodStage, broodProgress } = ants.cols;
    let best = -1;
    let bestKey = 0;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (kind[i] !== Kind.BROOD || ants.cols.colony[i] !== colony) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const stage = broodStage[i];
      let rank: number;
      let key: number;
      if (stage === BroodStage.EGG) {
        rank = this.#rankEgg;
        key = 0;
      } else if (stage === BroodStage.LARVA) {
        const p = broodProgress[i] as number;
        rank = p < Q16 / 2 ? this.#rankYoung : this.#rankOld;
        key = p;
      } else continue;
      if (rank < 0) continue;
      key += rank * Q16;
      if (best < 0 || key < bestKey) {
        best = i;
        bestKey = key;
      }
    }
    return best;
  }
}
