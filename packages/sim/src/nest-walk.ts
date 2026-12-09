/**
 * Walking inside a nest chamber, shared by the nest tasks (nurse, undertaker). The ant system
 * (`AntSystem`) moves every non-idle ant along its heading at its `speed`; a task steers by
 * writing `heading` here and stops by writing `speed` 0 (`stand`) and starts with `walk`.
 * No allocation.
 */
import { atan2Bam, headingDiff } from './detmath/angle.ts';
import { randCell, randTo } from './rng.ts';
import { due, type TickContext } from './scheduler.ts';
import type { RuntimeAnt } from './tuning.ts';
import { Flag, type AntColumns } from './store.ts';
import type { RuntimeSpecies } from './runtime/species.ts';
import type { NestNavigation } from './flowfield.ts';

export class NestWalker {
  readonly #cols: AntColumns;
  readonly #a: RuntimeAnt;
  readonly #species: readonly RuntimeSpecies[];
  readonly #starveSpeedQ8: number;
  readonly #key: number;
  readonly #v = new Int32Array(2);

  constructor(
    cols: AntColumns,
    a: RuntimeAnt,
    species: readonly RuntimeSpecies[],
    starveSpeedQ8: number,
    key: number,
  ) {
    this.#cols = cols;
    this.#a = a;
    this.#species = species;
    this.#starveSpeedQ8 = starveSpeedQ8;
    this.#key = key;
  }

  /** Turn toward the vector (dx, dy) with the return-trip turn limit, plus heading noise. */
  steer(i: number, dt0: number, id: number, ctx: TickContext, dx: number, dy: number): void {
    const c = this.#cols;
    const a = this.#a;
    // re-steer every `walkerSteerCadenceTicks`-th tick (staggered by slot), scaled by the interval
    let dt = dt0;
    if (dt0 === 1 && a.walkerSteerCadenceTicks > 1) {
      if (!due(i, ctx.tick, 1, a.walkerSteerCadenceTicks)) return;
      dt = a.walkerSteerCadenceTicks;
    }
    randTo(ctx.seed, this.#key, ctx.tick, id, 16);
    const u = randCell[0] as number;
    let h = c.heading[i] as number;
    if (dx !== 0 || dy !== 0) {
      const diff = headingDiff(h, atan2Bam(dy, dx));
      let maxTurn = a.returnTurnMaxBam * dt;
      if (maxTurn > 16_384) maxTurn = 16_384;
      h += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;
    }
    const tri = (u & 0xffff) + (u >>> 16) - 65_535;
    h += (((tri * a.returnNoiseBam) >> 16) * (a.sqrtDtQ8[dt] as number)) >> 8;
    c.heading[i] = h & 0xffff;
  }

  /**
   * Steer toward the point `(tx, ty)` of nest `nest` through its rooms (ADR-006 section 6.2):
   * straight at it inside one room (the M1 steering, the same vector and draws), along the
   * distance field `field` toward its room otherwise. The field step is not computed on a tick
   * the cadence skips.
   */
  steerTo(
    i: number,
    dt0: number,
    id: number,
    ctx: TickContext,
    nav: NestNavigation,
    nest: number,
    field: number,
    tx: number,
    ty: number,
  ): void {
    const a = this.#a;
    if (
      dt0 === 1 &&
      a.walkerSteerCadenceTicks > 1 &&
      !due(i, ctx.tick, 1, a.walkerSteerCadenceTicks)
    )
      return;
    const c = this.#cols;
    const v = this.#v;
    nav.steer(nest, field, c.posX[i] as number, c.posY[i] as number, tx, ty, v);
    this.steer(i, dt0, id, ctx, v[0] as number, v[1] as number);
  }

  /** The speed of a walking worker: the species speed, slowed while it starves. */
  walkSpeed(i: number): number {
    const c = this.#cols;
    const sp = this.#species[c.species[i] as number];
    if (sp === undefined) return 0;
    const full = sp.worker.speedUnits;
    return ((c.flags[i] as number) & Flag.STARVING) !== 0
      ? (full * this.#starveSpeedQ8) >> 8
      : full;
  }

  walk(i: number): void {
    this.#cols.speed[i] = this.walkSpeed(i);
  }

  stand(i: number): void {
    this.#cols.speed[i] = 0;
  }

  /** True while the ant stands still (`speed` 0). */
  standing(i: number): boolean {
    return this.#cols.speed[i] === 0;
  }
}
