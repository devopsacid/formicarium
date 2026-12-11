/**
 * The founding phase (ADR-006 section 8, numbers file section 3): a claustral queen lands, picks or
 * is given a site, walks, digs a shaft and a chamber, seals herself in, raises the first brood from
 * her reserves, and the colony opens again when the first nanitics have dug the seal out.
 *
 * States (`FoundingState` of the protocol, one per colony, hashed):
 *
 * - LANDED waits for a `nestSite` intent up to `foundingPickTimeoutS`, else digs where she is.
 * - WALKING goes to the site at the queen's speed.
 * - DIGGING activates the colony's nest row (the section is generated, the entrance cell and the
 *   chamber column are chosen, the anchor puts the entrance at the site), then removes the grains of
 *   `foundingShaftDepthCm` shaft cells and a `width x height` chamber, one at a time at `queenDigRatio`
 *   of the reference worker rate, dropping each on the mound of the entrance (no walk to the surface),
 *   then seals the two top shaft cells from the mound and settles in the chamber.
 * - SEALED: nest state 2. The first egg follows `foundingFirstEggRealDays` after the seal, the batch is
 *   `foundingEggBatchCount`; she feeds the larvae herself from her reserve and protein buffer
 *   (claustral feeding) and pays `foundingQueenMetabolismRatio` of her rest metabolism.
 * - NANITICS: the first eclosion. Marked brood (laid sealed in) eclose as smaller workers whose
 *   stocks she paid; at `naniticsToOpenCount` workers the colony marks the seal with DIG_MARK.
 * - OPEN: the seal is dug out (by the ordinary DIG task); nest state 3; the founding rules end.
 *
 * Threats: until the seal is complete the queen has `foundingHazardPerGameHour`, drawn per
 * physiology visit (death cause PREDATION). The run ends (`ended`) when a colony has no queen, no
 * workers and no brood; the cause is that of the last death.
 *
 * State is per colony and hashed in its own section (tag 12, only in scenarios with a founding
 * colony, so every other hash is unchanged). Nothing is cached that a load could not rebuild.
 */
import { applySectionCap } from './terrain/cap.ts';
import type { TerrainSim } from './terrain/sim.ts';
import { DeathCause, FoundingState, QueenState, ZoneKind } from '@formicarium/protocol';
import { atan2Bam } from './detmath/angle.ts';
import { isqrt } from './detmath/fixed.ts';
import { MARK_AUTO, type DigSystem } from './dig.ts';
import { syncEntranceFlags } from './collapse.ts';
import type { NaniticHooks } from './brood.ts';
import type { ColonyLedger, QueenFoundingGate } from './queen.ts';
import { stepQueenTo } from './queen-walk.ts';
import { EGG_Q24 } from './queen.ts';
import type { BroodSystem } from './brood.ts';
import { NestState, type NestTable } from './nest.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import type { RuntimeFounding } from './runtime/species.ts';
import type { System, TickContext } from './scheduler.ts';
import type { StateSection, WordSink, WordSource, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Material, Mark, SOIL_HEADROOM, soilByte } from './soil.ts';
import { Flag, Kind, sizeTenthMm, type AntStore } from './store.ts';
import { EntranceFlag } from './world.ts';

/** Hash tag of the founding section (after SOIL). */
export const FOUNDING_HASH_TAG: number = HashTag.SOIL + 1;
const HEAD = SOIL_HEADROOM;
const CELL = 256;
const CELL_GRAINS = 8;
/** Words per colony of the section. */
export const FOUNDING_WORDS_PER_COLONY = 24;
/** The player's colony: the only one a `nestSite` intent may move. */
const PLAYER_COLONY = 0;
/**
 * Share of a nanitic's crop the queen fills at eclosion, Q8 (a third: the numbers file 3.4 budget
 * leaves 20 to 40 % of her sugar at the opening only if the nanitics carry little out of the seal).
 */
const NANITIC_CROP_Q8 = 85;
/** Sub-steps of the seal and the settling (`sealStep`). */
const Seal = { WALK_UP: 0, FILL_TOP: 1, STEP_DOWN: 2, FILL_SECOND: 3, SETTLE: 4, DONE: 5 } as const;

/** Founding state of every colony (hashed). */
export class FoundingLedger {
  readonly colonyCount: number;
  /** `FoundingState` 0..5 (the run end is `ended`, not a state). */
  readonly state: Uint8Array;
  readonly stateTick: Uint32Array;
  readonly siteSet: Uint8Array;
  readonly siteX: Int32Array;
  readonly siteY: Int32Array;
  /** Entrance column of the nest, and cells dug so far, grains taken from the current cell, its timer. */
  readonly col: Uint16Array;
  readonly digIndex: Uint16Array;
  readonly digTimer: Uint16Array;
  readonly sealStep: Uint8Array;
  readonly sealTimer: Uint16Array;
  readonly sealedTick: Uint32Array;
  readonly openTick: Uint32Array;
  /** Tick from which the first egg may be laid. */
  readonly layFrom: Uint32Array;
  readonly eggsLaid: Uint16Array;
  readonly nanitics: Uint16Array;
  /** The colony marked its seal for digging. */
  readonly marked: Uint8Array;
  readonly ended: Uint8Array;
  readonly endTick: Uint32Array;
  readonly endCause: Uint8Array;
  readonly lastCause: Uint8Array;
  readonly lastTick: Uint32Array;
  /** Cells dug and grains removed by the queen (for the bands). */
  readonly cellsDug: Uint32Array;
  readonly grainsDug: Uint32Array;
  readonly activeTick: Uint32Array;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    this.state = new Uint8Array(colonyCount);
    this.stateTick = new Uint32Array(colonyCount);
    this.siteSet = new Uint8Array(colonyCount);
    this.siteX = new Int32Array(colonyCount);
    this.siteY = new Int32Array(colonyCount);
    this.col = new Uint16Array(colonyCount);
    this.digIndex = new Uint16Array(colonyCount);
    this.digTimer = new Uint16Array(colonyCount);
    this.sealStep = new Uint8Array(colonyCount);
    this.sealTimer = new Uint16Array(colonyCount);
    this.sealedTick = new Uint32Array(colonyCount);
    this.openTick = new Uint32Array(colonyCount);
    this.layFrom = new Uint32Array(colonyCount);
    this.eggsLaid = new Uint16Array(colonyCount);
    this.nanitics = new Uint16Array(colonyCount);
    this.marked = new Uint8Array(colonyCount);
    this.ended = new Uint8Array(colonyCount);
    this.endTick = new Uint32Array(colonyCount);
    this.endCause = new Uint8Array(colonyCount);
    this.lastCause = new Uint8Array(colonyCount);
    this.lastTick = new Uint32Array(colonyCount);
    this.cellsDug = new Uint32Array(colonyCount);
    this.grainsDug = new Uint32Array(colonyCount);
    this.activeTick = new Uint32Array(colonyCount);
  }

  write(h: WordSink): void {
    h.word(this.colonyCount);
    for (let c = 0; c < this.colonyCount; c++) {
      h.word(this.state[c] as number);
      h.word(this.stateTick[c] as number);
      h.word(this.siteSet[c] as number);
      h.word((this.siteX[c] as number) >>> 0);
      h.word((this.siteY[c] as number) >>> 0);
      h.word(this.col[c] as number);
      h.word(this.digIndex[c] as number);
      h.word(this.digTimer[c] as number);
      h.word(this.sealStep[c] as number);
      h.word(this.sealTimer[c] as number);
      h.word(this.sealedTick[c] as number);
      h.word(this.openTick[c] as number);
      h.word(this.layFrom[c] as number);
      h.word(this.eggsLaid[c] as number);
      h.word(this.nanitics[c] as number);
      h.word(this.marked[c] as number);
      h.word(this.ended[c] as number);
      h.word(this.endTick[c] as number);
      h.word(this.endCause[c] as number);
      h.word(this.lastCause[c] as number);
      h.word(this.lastTick[c] as number);
      h.word(this.cellsDug[c] as number);
      h.word(this.grainsDug[c] as number);
      h.word(this.activeTick[c] as number);
    }
  }

  read(src: WordSource): void {
    if (src.word() !== this.colonyCount) throw new Error('save has another colony count');
    for (let c = 0; c < this.colonyCount; c++) {
      this.state[c] = src.word();
      this.stateTick[c] = src.word();
      this.siteSet[c] = src.word();
      this.siteX[c] = src.word() | 0;
      this.siteY[c] = src.word() | 0;
      this.col[c] = src.word();
      this.digIndex[c] = src.word();
      this.digTimer[c] = src.word();
      this.sealStep[c] = src.word();
      this.sealTimer[c] = src.word();
      this.sealedTick[c] = src.word();
      this.openTick[c] = src.word();
      this.layFrom[c] = src.word();
      this.eggsLaid[c] = src.word();
      this.nanitics[c] = src.word();
      this.marked[c] = src.word();
      this.ended[c] = src.word();
      this.endTick[c] = src.word();
      this.endCause[c] = src.word();
      this.lastCause[c] = src.word();
      this.lastTick[c] = src.word();
      this.cellsDug[c] = src.word();
      this.grainsDug[c] = src.word();
      this.activeTick[c] = src.word();
    }
  }
}

export function foundingSection(l: FoundingLedger): StateSection {
  return {
    tag: FOUNDING_HASH_TAG,
    version: 1,
    wordCount: () => 1 + FOUNDING_WORDS_PER_COLONY * l.colonyCount,
    write: (h) => l.write(h),
    read: (src) => l.read(src),
  };
}

export interface FoundingOptions {
  ants: AntStore;
  rt: Runtime;
  nests: NestTable;
  ledger: ColonyLedger;
  brood: BroodSystem;
  dig: DigSystem;
  seed: number;
  /** The single death path (`DeathSystem.die`). */
  die: (i: number, cause: number) => boolean;
  /** The tick being run (`sim.nextTick` during a step and when an intent is applied). */
  clock: () => number;
  /** The terrain of a biome run (ADR-012 2.5): site validation and the section cap; null otherwise. */
  terrain?: TerrainSim | null;
}

export class FoundingSystem implements System<World>, QueenFoundingGate {
  readonly id = SystemId.FOUND;
  readonly ledger: FoundingLedger;

  readonly #o: FoundingOptions;
  readonly #c: AntStore['cols'];
  readonly #sp: RuntimeFounding;
  readonly #slot: Int32Array;
  readonly #key = systemKey(SystemId.FOUND, 0);
  readonly #period: number;
  readonly #pt = new Int32Array(2);
  readonly #opt = { nest: 0, cellX: 0, flags: 0 };
  readonly #m2: NonNullable<Runtime['scenario']['nestM2']>;
  readonly #queenRate: number;
  readonly #walkStep: number;
  readonly #count: Int32Array;
  readonly #nan: NaniticHooks;

  constructor(o: FoundingOptions) {
    this.#o = o;
    this.#c = o.ants.cols;
    const sp = o.rt.species[o.rt.scenario.speciesIndex];
    const m2 = o.rt.scenario.nestM2;
    if (sp === undefined || m2 === null) throw new Error('founding needs a species and an M2 nest');
    this.#sp = sp.founding;
    this.#m2 = m2;
    const n = o.ledger.colonyCount;
    this.ledger = new FoundingLedger(n);
    this.#slot = new Int32Array(n).fill(-1);
    this.#count = new Int32Array(3 * n);
    this.#period = o.rt.tuning.colony.physiologyPeriodTicks;
    this.#queenRate = Math.max(1, this.#sp.queenDigQ8);
    this.#walkStep = Math.max(1, (this.#sp.queenWalkSpeedUnits + 8) >> 4);
    this.#nan = {
      massQ16: this.#sp.naniticMassQ16,
      durationQ8: this.#sp.broodDurationQ8,
      onEclose: (i, marker) => this.#onEclose(i, marker),
    };
    o.brood.nanitic = this.#nan;
  }

  // ---- accessors ----

  state(colony: number): number {
    return this.ledger.state[colony] as number;
  }
  ended(colony: number): boolean {
    return this.ledger.ended[colony] === 1;
  }
  endTick(colony: number): number {
    return this.ledger.endTick[colony] as number;
  }
  endCause(colony: number): number {
    return this.ledger.endCause[colony] as number;
  }
  nanitics(colony: number): number {
    return this.ledger.nanitics[colony] as number;
  }
  sealedTick(colony: number): number {
    return this.ledger.sealedTick[colony] as number;
  }
  openTick(colony: number): number {
    return this.ledger.openTick[colony] as number;
  }
  /** The state word of the aggregates: the founding state, 6 once the run has ended. */
  stateWord(colony: number): number {
    return this.ledger.ended[colony] === 1
      ? FoundingState.ENDED
      : (this.ledger.state[colony] as number);
  }

  /**
   * The share of her rest metabolism a queen pays, Q8, for `PhysiologySystem.queenRestScaleQ8`:
   * `foundingQueenMetabolismRatio` while sealed in (SEALED and NANITICS), else all of it. A function
   * of the hashed state, so a load needs no repair.
   */
  restScaleQ8 = (colony: number): number =>
    this.claustral(colony) ? this.#sp.queenMetabolismQ8 : 256;

  // ---- the queen's gate (queen.ts) ----

  claustral(colony: number): boolean {
    const s = this.ledger.state[colony] as number;
    return s === FoundingState.SEALED || s === FoundingState.NANITICS;
  }

  /** The colony is open: the queen's own rules (the walk to the BROOD room) apply, not founding's. */
  settled(colony: number): boolean {
    return (this.ledger.state[colony] as number) >= FoundingState.OPEN;
  }

  mayLay(colony: number, tick: number): boolean {
    const L = this.ledger;
    const s = L.state[colony] as number;
    if (s < FoundingState.SEALED) return false;
    // the batch, then a pause until the colony opens (the numbers file 3.4 budget has no second batch)
    if (s === FoundingState.SEALED)
      return (
        (L.eggsLaid[colony] as number) < this.#sp.eggBatch && tick >= (L.layFrom[colony] as number)
      );
    return s >= FoundingState.OPEN;
  }

  eggMarker(colony: number): number {
    return this.claustral(colony) ? this.#naniticSize() : 0;
  }

  onLaid(colony: number): void {
    if (this.claustral(colony)) this.ledger.eggsLaid[colony]!++;
  }

  /**
   * What `PhysiologySystem.naniticRest` takes: the nanitic size and its share of a worker's rest
   * metabolism, the mass ratio to the power 3/4 (numbers file 3.3) in integers: `sqrt(m * sqrt(m))`.
   */
  naniticRest(): { size: number; scaleQ8: number } {
    const m = this.#sp.naniticMassQ16;
    const root = isqrt(m * 65_536); // sqrt(m), Q16
    const m15 = Math.floor((m * root) / 65_536); // m^1.5, Q16
    const m075 = isqrt(m15 * 65_536); // m^0.75, Q16
    return { size: this.#naniticSize(), scaleQ8: Math.max(1, Math.round(m075 / 256)) };
  }

  /** The nanitic size, 0.1 mm: the worker's times `naniticSizeRatio`, rounded half up. */
  #naniticSize(): number {
    const sp = this.#o.rt.species[this.#o.rt.scenario.speciesIndex];
    const worker = sp === undefined ? 0 : sizeTenthMm(sp.worker.size005Mm);
    return Math.max(1, Math.floor((worker * this.#sp.naniticSizeQ8 + 128) / 256));
  }

  // ---- the nestSite intent ----

  /**
   * Apply a `nestSite` intent (ADR-006 section 8): valid for the player colony while the queen is
   * LANDED or WALKING, at least `entranceMinSpacingCm` from every entrance; otherwise ignored (it
   * is logged either way, so a replay agrees).
   */
  applyNestSite = (intent: { colony: number; x: number; y: number }): boolean => {
    const c = intent.colony;
    const L = this.ledger;
    if (c !== PLAYER_COLONY || c >= L.colonyCount || L.ended[c] === 1) return false;
    const s = L.state[c] as number;
    if (s !== FoundingState.LANDED && s !== FoundingState.WALKING) return false;
    const w = this.#o.nests.world;
    const gap = this.#o.rt.tuning.nest.soil.entranceMinSpacingCells * CELL;
    for (let e = 0; e < w.entranceCount; e++) {
      const dx = intent.x - (w.entranceX[e] as number);
      const dy = intent.y - (w.entranceY[e] as number);
      if (dx * dx + dy * dy < gap * gap) return false;
    }
    if (intent.x < 0 || intent.y < 0 || intent.x > w.widthPu || intent.y > w.heightPu) return false;
    // `site: surface` (ADR-012 2.5): a kind without `nestSiteFlag`, or a cell under water, is refused
    const terrain = this.#o.terrain ?? null;
    if (terrain !== null && !terrain.siteOk(intent.x, intent.y)) return false;
    L.siteSet[c] = 1;
    L.siteX[c] = intent.x;
    L.siteY[c] = intent.y;
    if (s === FoundingState.LANDED) this.#enter(c, FoundingState.WALKING, this.#o.clock());
    return true;
  };

  #enter(c: number, state: number, tick: number): void {
    this.ledger.state[c] = state;
    this.ledger.stateTick[c] = tick;
  }

  // ---- the tick ----

  run = (ctx: TickContext): void => {
    const L = this.ledger;
    const tick = ctx.tick;
    for (let c = 0; c < L.colonyCount; c++) {
      if (L.ended[c] === 1) continue;
      const s = L.state[c] as number;
      if (s === FoundingState.OPEN) continue;
      const q = this.#queenOf(c);
      if (q >= 0) {
        if (s === FoundingState.LANDED) this.#landed(c, q, tick);
        else if (s === FoundingState.WALKING) this.#walking(c, q, tick);
        else if (s === FoundingState.DIGGING) this.#digging(c, q, tick);
      }
      if (s >= FoundingState.SEALED) this.#sealedTick(c, q, tick);
    }
    if (tick % this.#period === 0) this.#visit(ctx);
  };

  /** The slot of colony `c`'s queen, or -1. Scans only when the cached slot no longer holds her. */
  #queenOf(c: number): number {
    const a = this.#o.ants;
    const cols = this.#c;
    let i = this.#slot[c] as number;
    if (
      i >= 0 &&
      i < a.hwm &&
      cols.kind[i] === Kind.QUEEN &&
      cols.colony[i] === c &&
      ((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE
    )
      return i;
    i = -1;
    for (let k = 0, hwm = a.hwm; k < hwm && i < 0; k++)
      if (
        cols.kind[k] === Kind.QUEEN &&
        cols.colony[k] === c &&
        ((cols.flags[k] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE
      )
        i = k;
    this.#slot[c] = i;
    return i;
  }

  #landed(c: number, q: number, tick: number): void {
    const L = this.ledger;
    if (tick - (L.stateTick[c] as number) < this.#o.rt.tuning.nest.founding.pickTimeoutTicks)
      return;
    // no site was given: she digs where she is (on a terrain, at the nearest valid site)
    L.siteSet[c] = 1;
    L.siteX[c] = this.#c.posX[q] as number;
    L.siteY[c] = this.#c.posY[q] as number;
    const terrain = this.#o.terrain ?? null;
    if (terrain !== null && !terrain.siteOk(L.siteX[c] as number, L.siteY[c] as number)) {
      terrain.nearestSite(L.siteX[c] as number, L.siteY[c] as number, this.#pt);
      L.siteX[c] = this.#pt[0] as number;
      L.siteY[c] = this.#pt[1] as number;
    }
    this.#startDigging(c, q, tick);
  }

  #walking(c: number, q: number, tick: number): void {
    const L = this.ledger;
    const cols = this.#c;
    const px = cols.posX[q] as number;
    const py = cols.posY[q] as number;
    const dx = (L.siteX[c] as number) - px;
    const dy = (L.siteY[c] as number) - py;
    const dist = isqrt(dx * dx + dy * dy);
    const step = this.#walkStep;
    if (dist <= step) {
      cols.posX[q] = L.siteX[c] as number;
      cols.posY[q] = L.siteY[c] as number;
      cols.speed[q] = 0;
      this.#startDigging(c, q, tick);
      return;
    }
    cols.posX[q] = px + Math.trunc((dx * step) / dist);
    cols.posY[q] = py + Math.trunc((dy * step) / dist);
    cols.heading[q] = atan2Bam(dy, dx);
    cols.speed[q] = this.#sp.queenWalkSpeedUnits;
  }

  // ---- digging ----

  #shaftDepth(): number {
    return this.#sp.shaftDepthCells;
  }
  #totalCells(): number {
    return this.#sp.shaftDepthCells + this.#sp.chamberWidthCells * this.#sp.chamberHeightCells;
  }

  /** Cell `index` of the dig order, into `#pt` (x, y): the shaft, then the chamber row by row, alternating direction. */
  #cellAt(col: number, index: number): void {
    const sd = this.#shaftDepth();
    const pt = this.#pt;
    if (index < sd) {
      pt[0] = col;
      pt[1] = index;
      return;
    }
    const cw = this.#sp.chamberWidthCells;
    const j = index - sd;
    const r = Math.floor(j / cw);
    const k = j - r * cw;
    pt[0] = col + (r % 2 === 0 ? k : cw - 1 - k);
    pt[1] = sd + r;
  }

  /** True when the whole dig of a nest with the shaft in column `col` is diggable soil above the water. */
  #clear(row: number, col: number): boolean {
    const nests = this.#o.nests;
    const soil = nests.soil;
    const cw = this.#sp.chamberWidthCells;
    const ch = this.#sp.chamberHeightCells;
    const sd = this.#shaftDepth();
    if (col < 1 || col + cw >= soil.width(row) - 1 || sd + ch >= soil.depth(row) - 1) return false;
    const gw = nests.groundwaterY[row] as number;
    if (gw > 0 && (sd + ch) * CELL >= gw) return false;
    const diggable = this.#o.rt.materials.diggable;
    const total = this.#totalCells();
    for (let idx = 0; idx < total; idx++) {
      this.#cellAt(col, idx);
      const b = soil.getSoil(row, this.#pt[0] as number, this.#pt[1] as number);
      if (b === 0 || (b & 15) === 0 || diggable[b >> 4] !== 1) return false;
    }
    return true;
  }

  /** Activate the colony's nest row and start the dig at the site (state DIGGING). */
  #startDigging(c: number, q: number, tick: number): void {
    const o = this.#o;
    const nests = o.nests;
    const L = this.ledger;
    const row = c;
    const m2 = this.#m2;
    const soil = nests.soil;
    soil.generate(
      row,
      nests.sectionW[row] as number,
      nests.sectionD[row] as number,
      m2.soil,
      o.seed,
    );
    const w = soil.width(row);
    // the shaft column: the middle of the section, else the nearest column whose dig is clear soil
    let col = w >> 1;
    let found = false;
    for (let k = 0; k < w && !found; k++) {
      const cand = (w >> 1) + ((k & 1) === 1 ? (k + 1) >> 1 : -(k >> 1));
      if (this.#clear(row, cand)) {
        col = cand;
        found = true;
      }
    }
    if (!found) this.#forceClear(row, col);
    L.col[c] = col;
    // anchor: the surface point of the entrance cell is the site
    nests.anchorX[row] = 0;
    nests.anchorY[row] = 0;
    nests.surfacePoint(row, col * CELL + CELL / 2, this.#pt);
    const sx = L.siteX[c] as number;
    const sy = L.siteY[c] as number;
    nests.anchorX[row] = sx - (this.#pt[0] as number);
    nests.anchorY[row] = sy - (this.#pt[1] as number);
    const terrain = this.#o.terrain ?? null;
    // the stone cap and wall footing of ADR-012 2.5; the columns of the dig stay open
    if (terrain !== null)
      applySectionCap(terrain, nests, row, col - 1, col + this.#sp.chamberWidthCells + 1);
    nests.active[row] = 1;
    nests.state[row] = NestState.FOUNDING;
    nests.foundedTick[row] = tick;
    const nestDef = o.rt.scenario.def.nest;
    nests.middenX[row] = sx + Math.round((nestDef?.middenOffsetXCm ?? 0) * CELL);
    nests.middenY[row] = sy + Math.round((nestDef?.middenOffsetYCm ?? 0) * CELL);
    const flags = EntranceFlag.MAIN | EntranceFlag.SEALED;
    const opt = this.#opt;
    opt.nest = row;
    opt.cellX = col;
    opt.flags = flags;
    const e = nests.world.addEntrance(sx, sy, 0, nests.colony[row] as number, opt);
    nests.linkEntrance(row, e, col, flags);
    L.digIndex[c] = 0;
    L.digTimer[c] = 0;
    L.activeTick[c] = tick;
    this.#enter(c, FoundingState.DIGGING, tick);
    this.#c.speed[q] = 0;
    this.#c.heading[q] = 16_384;
  }

  /** The unlikely case that no column is clear: soften what is in the way (grains are created; noted in ADR-006). */
  #forceClear(row: number, col: number): void {
    const soil = this.#o.nests.soil;
    const diggable = this.#o.rt.materials.diggable;
    const total = this.#totalCells();
    for (let idx = 0; idx < total; idx++) {
      this.#cellAt(col, idx);
      const x = this.#pt[0] as number;
      const y = this.#pt[1] as number;
      const b = soil.getSoil(row, x, y);
      if (b === 0 || (b & 15) === 0 || diggable[b >> 4] !== 1)
        soil.setSoil(row, x, y, soilByte(Material.TOPSOIL, CELL_GRAINS));
    }
  }

  #mainEntrance(row: number): number {
    return this.#o.nests.entrance[row] as number;
  }

  #digging(c: number, q: number, tick: number): void {
    const L = this.ledger;
    const nests = this.#o.nests;
    const row = c;
    const cols = this.#c;
    const total = this.#totalCells();
    const idx = L.digIndex[c] as number;
    if (idx < total) {
      const soil = nests.soil;
      this.#cellAt(L.col[c] as number, idx);
      const cx = this.#pt[0] as number;
      const cy = this.#pt[1] as number;
      const at = (cy + HEAD) * soil.stride + cx;
      const b = soil.soil(row)[at] as number;
      const timer = (L.digTimer[c] as number) + 1;
      if (timer < this.#o.dig.grainTicksAt(row, at, this.#queenRate)) {
        L.digTimer[c] = timer;
        return;
      }
      L.digTimer[c] = 0;
      const grains = b & 15;
      L.grainsDug[c]!++;
      this.#o.dig.dumpGrainAt(this.#mainEntrance(row));
      if (grains > 1) {
        soil.setSoil(row, cx, cy, (b & 0xf0) | (grains - 1));
        return;
      }
      // the cell is open: tagged QUEEN in the chamber, general in the shaft
      soil.setSoil(row, cx, cy, 0);
      soil.setMark(row, cx, cy, (idx < this.#shaftDepth() ? 0 : ZoneKind.QUEEN) << 4);
      nests.cellsDug[row] = (nests.cellsDug[row] as number) + 1;
      L.cellsDug[c]!++;
      L.digIndex[c] = idx + 1;
      if (idx === 0) syncEntranceFlags(nests, row);
      // she steps into the cell she opened
      cols.layer[q] = nests.layer[row] as number;
      cols.posX[q] = cx * CELL + CELL / 2;
      cols.posY[q] = cy * CELL + CELL / 2;
      cols.homeX[q] = (nests.portalX[row] as number) - (cols.posX[q] as number);
      cols.homeY[q] = -(cols.posY[q] as number);
      return;
    }
    this.#seal(c, q, tick);
  }

  /** Move the queen one step toward `(tx, ty)` (section pu): vertical first. True when she is there. */
  #stepTo(q: number, tx: number, ty: number): boolean {
    return stepQueenTo(this.#c, q, tx, ty, this.#walkStep);
  }

  #seal(c: number, q: number, tick: number): void {
    const L = this.ledger;
    const o = this.#o;
    const nests = o.nests;
    const soil = nests.soil;
    const row = c;
    const cols = this.#c;
    const col = L.col[c] as number;
    const step = L.sealStep[c] as number;
    const e = this.#mainEntrance(row);
    if (step === Seal.WALK_UP) {
      if (this.#stepTo(q, col * CELL + CELL / 2, 1 * CELL + CELL / 2)) {
        // the two top shaft cells are marked for filling
        for (let y = 0; y < this.#o.rt.tuning.nest.founding.sealCells; y++)
          soil.setMark(row, col, y, soil.getMark(row, col, y) | Mark.FILL);
        L.sealStep[c] = Seal.FILL_TOP;
        L.sealTimer[c] = 0;
      }
      return;
    }
    if (step === Seal.FILL_TOP || step === Seal.FILL_SECOND) {
      const cy = step === Seal.FILL_TOP ? 0 : 1;
      const t = (L.sealTimer[c] as number) + 1;
      L.sealTimer[c] = t > 65_535 ? 65_535 : t;
      if (t < o.dig.fillTicksAt(this.#queenRate)) return;
      if (!o.dig.drawFromMound(e, CELL_GRAINS)) return; // wait for soil
      soil.setSoil(row, col, cy, soilByte(Material.LOOSE, CELL_GRAINS));
      soil.setMark(row, col, cy, 0);
      syncEntranceFlags(nests, row);
      L.sealTimer[c] = 0;
      if (step === Seal.FILL_TOP) L.sealStep[c] = Seal.STEP_DOWN;
      else {
        this.#sealed(c, tick);
        L.sealStep[c] = Seal.SETTLE;
      }
      return;
    }
    if (step === Seal.STEP_DOWN) {
      if (this.#stepTo(q, col * CELL + CELL / 2, 2 * CELL + CELL / 2))
        L.sealStep[c] = Seal.FILL_SECOND;
      return;
    }
    // SETTLE is handled in `#sealedTick`; DONE: nothing
    void cols;
  }

  /** The seal is complete: state SEALED, nest state 2, first-egg clock, the sealed queen's metabolism. */
  #sealed(c: number, tick: number): void {
    const L = this.ledger;
    this.#o.nests.state[c] = NestState.SEALED;
    L.sealedTick[c] = tick;
    L.layFrom[c] = tick + this.#sp.firstEggTicks;
    this.#enter(c, FoundingState.SEALED, tick);
  }

  // ---- sealed in ----

  #sealedTick(c: number, q: number, tick: number): void {
    const L = this.ledger;
    if (q >= 0 && L.sealStep[c] === Seal.SETTLE) {
      // she settles in the middle of the chamber: down the shaft first, then across
      const nests = this.#o.nests;
      if (
        !nests.zoneCentre(c, ZoneKind.QUEEN, this.#pt) ||
        this.#stepTo(q, this.#pt[0] as number, this.#pt[1] as number)
      )
        L.sealStep[c] = Seal.DONE;
    }
    // the first egg is due: the accumulator starts full, so she lays on the next tick
    if (tick === (L.layFrom[c] as number) && L.state[c] === FoundingState.SEALED)
      if ((this.#o.ledger.acc[c] as number) < EGG_Q24) this.#o.ledger.acc[c] = EGG_Q24;
  }

  // ---- once per physiology period ----

  #visit(ctx: TickContext): void {
    const L = this.ledger;
    const tick = ctx.tick;
    for (let c = 0; c < L.colonyCount; c++) {
      if (L.ended[c] === 1) continue;
      const s = L.state[c] as number;
      if (s < FoundingState.SEALED) this.#hazard(c, ctx);
      else if (s < FoundingState.OPEN) this.#claustral(c, tick);
    }
    this.#checkEnd(tick);
  }

  /** The founding hazard: one draw per physiology visit of the exposed queen (PREDATION). */
  #hazard(c: number, ctx: TickContext): void {
    const q = this.#queenOf(c);
    if (q < 0) return;
    randTo(ctx.seed, this.#key, ctx.tick, this.#o.ants.idOf(q), 0);
    if ((randCell[0] as number) < this.#o.rt.tuning.nest.founding.hazardPerVisitQ32)
      this.#o.die(q, DeathCause.PREDATION);
  }

  /** Claustral feeding, the opening rule and the open check of a sealed colony. */
  #claustral(c: number, tick: number): void {
    const L = this.ledger;
    const o = this.#o;
    const nests = o.nests;
    const row = c;
    const q = this.#queenOf(c);
    if (q >= 0) this.#feedLarvae(c, q);
    if (L.state[c] === FoundingState.NANITICS) {
      const sp = this.#sp;
      if (L.marked[c] === 0 && (o.ledger.workers[c] as number) >= sp.naniticsToOpen) {
        const soil = nests.soil;
        const col = L.col[c] as number;
        for (let y = 0; y < o.rt.tuning.nest.founding.sealCells; y++)
          soil.setMark(row, col, y, soil.getMark(row, col, y) | Mark.DIG | MARK_AUTO); // the colony's own mark, not the player's
        L.marked[c] = 1;
      }
      const e = this.#mainEntrance(row);
      if (
        L.marked[c] === 1 &&
        ((nests.world.entranceFlags[e] as number) & EntranceFlag.OPEN) !== 0
      ) {
        nests.state[row] = NestState.OPEN;
        L.openTick[c] = tick;
        this.#enter(c, FoundingState.OPEN, tick);
      }
    }
  }

  /** Larvae that are short of protein take a portion from her buffer and sugar from her reserve. */
  #feedLarvae(c: number, q: number): void {
    const o = this.#o;
    const cols = this.#c;
    const ct = o.rt.tuning.colony;
    const ants = o.ants;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (cols.kind[i] !== Kind.BROOD || cols.colony[i] !== c) continue;
      if (((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (!o.brood.hungry(i)) continue;
      const buf = cols.broodFed[q] as number;
      if (buf <= 0) break;
      const give = buf < ct.larvaFeedPortionNg ? buf : ct.larvaFeedPortionNg;
      const res = cols.reserve[q] as number;
      const sugar = res < ct.larvaSugarPortionNg ? res : ct.larvaSugarPortionNg;
      const cropBefore = cols.crop[i] as number;
      const got = o.brood.feedLarva(i, give, sugar);
      cols.broodFed[q] = buf - got;
      cols.reserve[q] = res - ((cols.crop[i] as number) - cropBefore);
    }
  }

  /**
   * A marked pupa became a worker in slot `i` (brood.ts). The first `naniticCount` are nanitics:
   * smaller, shorter-lived, and their stocks (scaled by the mass ratio) are paid by the queen.
   */
  #onEclose(i: number, marker: number): void {
    const cols = this.#c;
    const L = this.ledger;
    const c = cols.colony[i] as number;
    if ((L.nanitics[c] as number) >= this.#sp.naniticCount) return;
    const sp = this.#o.rt.species[this.#o.rt.scenario.speciesIndex];
    if (sp === undefined) return;
    cols.size[i] = marker;
    cols.lifespanTicks[i] = Math.floor(
      ((cols.lifespanTicks[i] as number) * this.#sp.naniticLifespanQ8) / 256,
    );
    const mass = this.#sp.naniticMassQ16;
    const wantRes = Math.floor((sp.worker.reserveCapNg * mass) / 65_536);
    const wantCrop = Math.floor(
      (Math.floor((sp.worker.cropCapNg * mass) / 65_536) * NANITIC_CROP_Q8) / 256,
    );
    const q = this.#queenOf(c);
    let total = 0;
    if (q >= 0) {
      const have = (cols.reserve[q] as number) >> 2;
      total = Math.min(wantRes + wantCrop, have);
      cols.reserve[q] = (cols.reserve[q] as number) - total;
    }
    const res = Math.min(wantRes, total);
    cols.reserve[i] = res;
    cols.crop[i] = total - res;
    L.nanitics[c]!++;
    if (L.state[c] === FoundingState.SEALED)
      this.#enter(c, FoundingState.NANITICS, this.#o.clock());
  }

  // ---- the run end ----

  /** Record a death (any cause) for the run-end cause; installed around the death path. */
  noteDeath(i: number, cause: number): void {
    const c = this.#c.colony[i] as number;
    if (c >= this.ledger.colonyCount) return;
    this.ledger.lastCause[c] = cause;
    this.ledger.lastTick[c] = this.#o.clock();
  }

  /** `COLONY.ended`: a colony with no queen, no workers and no brood has ended its run. */
  #checkEnd(tick: number): void {
    const L = this.ledger;
    const o = this.#o;
    let need = false;
    // a colony that has not had its queen evaluated yet (the founders spawn at the first commit) has not begun
    for (let c = 0; c < L.colonyCount; c++)
      if (
        L.ended[c] === 0 &&
        o.ledger.queenState[c] !== QueenState.NONE &&
        (o.ledger.workers[c] as number) === 0
      )
        need = true;
    if (!need) return;
    const n = this.#count;
    n.fill(0);
    const cols = this.#c;
    for (let i = 0, hwm = o.ants.hwm; i < hwm; i++) {
      if (((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const k = cols.kind[i] as number;
      const col = cols.colony[i] as number;
      if (col >= L.colonyCount) continue;
      if (k === Kind.QUEEN) n[col * 3]!++;
      else if (k === Kind.WORKER) n[col * 3 + 1]!++;
      else if (k === Kind.BROOD) n[col * 3 + 2]!++;
    }
    for (let c = 0; c < L.colonyCount; c++) {
      if (L.ended[c] === 1 || o.ledger.queenState[c] === QueenState.NONE) continue;
      if (n[c * 3] === 0 && n[c * 3 + 1] === 0 && n[c * 3 + 2] === 0) {
        L.ended[c] = 1;
        L.endTick[c] = tick;
        L.endCause[c] = L.lastCause[c] as number;
      }
    }
  }
}
