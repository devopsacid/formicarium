/**
 * Trophallaxis, phase 7 (ADR-008 section d): food spreads between nestmates by contact, so the
 * colony is a diffusion network and a distant chamber can starve while the entrance is full.
 *
 * Rule, nest layers only:
 * 1. **Initiators.** A worker on a nest layer that is due (`due(i, tick, dt, 10)`, staggered by
 *    slot), is off its bout cooldown and whose crop fill is at or above `offerAbove` or at or
 *    below `solicitBelow` (a forager back from a source has a full crop; carrying a load does not
 *    matter, the load goes to the store and the crop is shared).
 * 2. **Partner search.** The 3 x 3 buckets around the initiator (`LayeredSpatialHash.query3x3`,
 *    runs in row-major bucket order, ascending slot inside a bucket), from the offset
 *    `rand(seed, TROPH, tick, id, 0) % total` and wrapping, at most `queryScanMax` entries.
 *    Eligible: another alive worker or the queen of the same colony, off cooldown, within the
 *    contact radius, whose fill differs so that the transfer is at least `minTransfer`. An
 *    eligible queen beats the first worker found. The queen only receives.
 * 3. **Pairing.** Initiators run in ascending slot order and a slot that took part is marked
 *    (`contactTick = tick + 1`), so it is in at most one pair per evaluation and sits out `bout`
 *    ticks (the bout of ADR-008 d, as a cooldown: it is not held still). No Map or Set.
 * 4. **Transfer.** The fuller crop is the giver; `amount = min((fillG - fillR) * fractionQ8 *
 *    capR / 2^17, capR - cropR, cropG)` with Q8 fills, so a fraction of 0.5 closes a quarter of the
 *    capacity at most. Integer ng, giver minus, receiver plus: conservation is exact.
 *
 * The pair buffer of the ADR is fused with the resolve step: the pairs are disjoint, so applying a
 * pair as it is found gives the same result as collecting them first.
 *
 * Nurses' crops reach larvae only through `BroodSystem.feedLarva`; larvae are never partners.
 * There is no global food counter: `TrophCounters` only counts exchanges for the panel.
 */
import type { TrophallaxisView } from './colony.ts';
import type { LayeredSpatialHash } from './spatial-hash.ts';
import type { NestTable } from './nest.ts';
import { FIRST_NEST_LAYER, NEST_ZONES } from './nest.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import { due } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Flag, Kind } from './store.ts';
import { ZoneKind } from '@formicarium/protocol';

/** Initiators are evaluated every this many ticks (ADR-008 d, staggered by slot). */
export const TROPH_PERIOD_TICKS = 10;
/**
 * TODO(data): entries scanned per initiator = `queryScanMax` x this. The ADR scans one 4 cm
 * bucket (about 13 ants at the real density); 3 x 3 buckets hold about 9 times as many, and a
 * 16 entry cap would find a contact within 0.6 cm only one time in seven.
 */
export const TROPH_SCAN_FACTOR = 8;

/**
 * Exchange counters per colony. Diagnostics: derived from the exchanges, which are already in the
 * hash through the crop column, so they are not hashed again.
 */
export class TrophCounters implements TrophallaxisView {
  readonly colonyCount: number;
  readonly exchangesCum: Float64Array;
  readonly ngCum: Float64Array;
  readonly exchangesDay: Float64Array;
  readonly ngDay: Float64Array;
  readonly exchangesPrev: Float64Array;
  readonly ngPrev: Float64Array;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    this.exchangesCum = new Float64Array(colonyCount);
    this.ngCum = new Float64Array(colonyCount);
    this.exchangesDay = new Float64Array(colonyCount);
    this.ngDay = new Float64Array(colonyCount);
    this.exchangesPrev = new Float64Array(colonyCount);
    this.ngPrev = new Float64Array(colonyCount);
  }

  record(colony: number, ng: number): void {
    this.exchangesCum[colony]!++;
    this.exchangesDay[colony]!++;
    this.ngCum[colony]! += ng;
    this.ngDay[colony]! += ng;
  }

  /** End of a game day: today becomes yesterday. */
  rollDay(): void {
    this.exchangesPrev.set(this.exchangesDay);
    this.ngPrev.set(this.ngDay);
    this.exchangesDay.fill(0);
    this.ngDay.fill(0);
  }
}

export interface TrophallaxisOptions {
  hash: LayeredSpatialHash;
  rt: Runtime;
  nests: NestTable;
  counters: TrophCounters;
}

export class TrophallaxisSystem implements System<World> {
  readonly id = SystemId.TROPH;
  readonly counters: TrophCounters;
  /** False switches the system off (a control in tests); true in a game. */
  enabled = true;
  /**
   * Called after each exchange with (donor slot, receiver slot, ng). For tests and the spread
   * harness; null in a game. Must not allocate.
   */
  onExchange: ((donor: number, receiver: number, ng: number) => void) | null = null;

  readonly #hash: LayeredSpatialHash;
  readonly #nests: NestTable;
  readonly #key = systemKey(SystemId.TROPH, 0);
  readonly #offerQ8: number;
  readonly #solicitQ8: number;
  readonly #fractionQ8: number;
  readonly #minNg: number;
  readonly #boutTicks: number;
  readonly #radiusSq: number;
  readonly #scanMax: number;
  readonly #queenCap: number;
  /** Worker crop capacity by species index. */
  readonly #workerCap: Int32Array;

  constructor(o: TrophallaxisOptions) {
    const ct = o.rt.tuning.colony;
    this.#hash = o.hash;
    this.#nests = o.nests;
    this.counters = o.counters;
    this.#offerQ8 = ct.trophallaxisOfferAboveQ8;
    this.#solicitQ8 = ct.trophallaxisSolicitBelowQ8;
    this.#fractionQ8 = ct.trophallaxisTransferQ8;
    this.#minNg = ct.trophallaxisMinTransferNg;
    this.#boutTicks = ct.trophallaxisBoutTicks;
    this.#radiusSq = ct.contactRadiusSqPu;
    this.#scanMax = ct.queryScanMax * TROPH_SCAN_FACTOR;
    this.#queenCap = ct.queenCropCapNg;
    let top = 0;
    for (const sp of o.rt.species) if (sp.index >= top) top = sp.index + 1;
    this.#workerCap = new Int32Array(top);
    for (const sp of o.rt.species) this.#workerCap[sp.index] = sp.worker.cropCapNg;
  }

  run = (ctx: TickContext, w: World): void => {
    if (!this.enabled) return;
    const ants = w.ants;
    const cols = ants.cols;
    const { flags, kind, stepDt, layer, posX, posY, crop, colony, species, contactTick } = cols;
    const hash = this.#hash;
    const entries = hash.entries;
    const rangeStart = hash.rangeStart;
    const rangeEnd = hash.rangeEnd;
    const tick = ctx.tick;
    const stamp = tick + 1; // contactTick 0 means never
    const offer = this.#offerQ8;
    const solicit = this.#solicitQ8;
    const frac = this.#fractionQ8;
    const minNg = this.#minNg;
    const bout = this.#boutTicks;
    const radiusSq = this.#radiusSq;
    const scanMax = this.#scanMax;
    const workerCap = this.#workerCap;
    const queenCap = this.#queenCap;
    const nestCount = this.#nests.count;
    const hook = this.onExchange;

    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (kind[i] !== Kind.WORKER) continue;
      const lay = layer[i] as number;
      if (lay < FIRST_NEST_LAYER || lay - FIRST_NEST_LAYER >= nestCount) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, TROPH_PERIOD_TICKS)) continue;
      const ci = contactTick[i] as number;
      if (ci !== 0 && stamp - ci < bout) continue;
      const capI = workerCap[species[i] as number] as number;
      if (capI <= 0) continue;
      const cropI = crop[i] as number;
      const fillI = Math.floor((cropI * 256) / capI);
      if (fillI < offer && fillI > solicit) continue;

      const x = posX[i] as number;
      const y = posY[i] as number;
      const runs = hash.query3x3(lay, x, y);
      let total = 0;
      for (let r = 0; r < runs; r++) total += (rangeEnd[r] as number) - (rangeStart[r] as number);
      if (total < 2) continue;
      const id = ants.idOf(i);
      let off = rand(ctx.seed, this.#key, tick, id, 0) % total;
      let r = 0;
      while (off >= (rangeEnd[r] as number) - (rangeStart[r] as number)) {
        off -= (rangeEnd[r] as number) - (rangeStart[r] as number);
        r++;
      }
      let at = (rangeStart[r] as number) + off;
      const scan = total < scanMax ? total : scanMax;
      const col = colony[i] as number;
      let best = -1;
      let bestDonorIsI = false;
      let bestAmount = 0;

      for (let s = 0; s < scan; s++) {
        const j = entries[at] as number;
        at++;
        if (at === rangeEnd[r]) {
          r++;
          if (r === runs) r = 0;
          at = rangeStart[r] as number;
        }
        if (j === i) continue;
        const kj = kind[j] as number;
        const queen = kj === Kind.QUEEN;
        if (!queen && kj !== Kind.WORKER) continue;
        if (colony[j] !== col) continue;
        const cj = contactTick[j] as number;
        if (cj !== 0 && stamp - cj < bout) continue;
        const dx = (posX[j] as number) - x;
        const dy = (posY[j] as number) - y;
        if (dx * dx + dy * dy > radiusSq) continue;
        const capJ = queen ? queenCap : (workerCap[species[j] as number] as number);
        if (capJ <= 0) continue;
        const cropJ = crop[j] as number;
        const fillJ = Math.floor((cropJ * 256) / capJ);
        if (fillJ === fillI) continue;
        const iGives = fillI > fillJ;
        if (!iGives && queen) continue; // the queen only receives
        const capR = iGives ? capJ : capI;
        const cropR = iGives ? cropJ : cropI;
        const cropG = iGives ? cropI : cropJ;
        const gap = iGives ? fillI - fillJ : fillJ - fillI;
        let amount = Math.floor((gap * frac * capR) / 131_072);
        if (amount > capR - cropR) amount = capR - cropR;
        if (amount > cropG) amount = cropG;
        if (amount < minNg) continue;
        if (queen) {
          best = j;
          bestDonorIsI = true;
          bestAmount = amount;
          break;
        }
        if (best < 0) {
          best = j;
          bestDonorIsI = iGives;
          bestAmount = amount;
        }
      }
      if (best < 0) continue;

      const donor = bestDonorIsI ? i : best;
      const recipient = bestDonorIsI ? best : i;
      crop[donor] = (crop[donor] as number) - bestAmount;
      crop[recipient] = (crop[recipient] as number) + bestAmount;
      contactTick[i] = stamp;
      contactTick[best] = stamp;
      this.counters.record(col, bestAmount);
      if (hook !== null) hook(donor, recipient, bestAmount);
    }
  };
}

/**
 * Gate for `PhysiologySystem.storeAccess`: an ant may drink straight from the nest store only
 * within `reachPu` of the store zone (rectangle distance; inside counts as 0). A nest without a
 * store zone allows it everywhere. Farther ants depend on trophallaxis, so a chamber far from the
 * store can starve while the entrance is full (spec section 6). Stands in for the walk to the
 * store of the IDLE FEED behaviour (ADR-008 e, S2-C).
 */
export function storeReachGate(
  nests: NestTable,
  reachPu: number,
): (nest: number, x: number, y: number) => boolean {
  const reachSq = reachPu * reachPu;
  return (nest, x, y) => {
    const z = nests.zoneIndexOfKind(nest, ZoneKind.STORE);
    if (z < 0) return true;
    const at = nest * NEST_ZONES + z;
    const x0 = nests.zoneX0[at] as number;
    const x1 = nests.zoneX1[at] as number;
    const y0 = nests.zoneY0[at] as number;
    const y1 = nests.zoneY1[at] as number;
    const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
    const dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
    return dx * dx + dy * dy <= reachSq;
  };
}
