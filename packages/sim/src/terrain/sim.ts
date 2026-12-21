/**
 * The terrain at run time (ADR-012 2.4, 2.5, 2.7): speed factors, the blocking sweep, the water
 * plane and the runoff pass, the deposit rule, surface drowning, the puddled-entrance record and
 * the read-only view for the worker. Everything here is a tick-path function: typed arrays only,
 * no allocation.
 */
import { addAmount } from '../runtime/amount64.ts';
import type { RuntimeTerrain } from '../runtime/terrain.ts';
import { cosQ14At, sinQ14At } from '../detmath/angle.ts';
import { randTo, randCell, systemKey, SystemId } from '../rng.ts';
import { NO_ENTRANCE, type NestTable } from '../nest.ts';
import { EntranceFlag } from '../world.ts';
import { cadenceAmount } from './amount.ts';
import {
  AMOUNT_PERIOD,
  FEATURE_SLOTS,
  Feature,
  TERRAIN_CELL_SHIFT,
  ENV_CELL_SHIFT,
  ENV_CELL_PU,
  NEAREST_SITE_RING_STEP_PU,
} from './constants.ts';
import { PACK_BLOCKS, PACK_WALK_MASK, type TerrainPlanes } from './planes.ts';
import { rateQ, rateR } from './amount.ts';

/** Ledger slots (Amount64, ADR-012 2.4 item 5). */
export const Ledger = { RAINED: 0, INFILTRATED: 1, DRAINED: 2, EVAPORATED: 3 } as const;

/** Rain state the runoff reads (the EVENTS rain clock). */
export interface RainSource {
  active: number;
  intensityQ8: number;
}

/** Read-only view of the terrain for the worker's encoders (ADR-012 5; `sim.terrainView()`). */
export interface TerrainView {
  readonly biomeId: string;
  readonly variantName: string;
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  readonly eh: number;
  readonly heightHq: Uint16Array;
  readonly feature: Uint8Array;
  readonly waterHq: Uint16Array;
  /** Object list, `OBJECT_WORDS` words each. */
  readonly objects: Int32Array;
  readonly objectCount: number;
  readonly digestA: number;
  readonly digestB: number;
  /** Environment cells with water, as of the last runoff pass. */
  readonly wetCellCount: number;
  /** Bumped whenever the water plane changed; the stream sends water only when it moved. */
  readonly generation: number;
}

class View implements TerrainView {
  readonly #t: TerrainSim;
  constructor(t: TerrainSim) {
    this.#t = t;
  }
  get biomeId(): string {
    return this.#t.rt.biome.id;
  }
  get variantName(): string {
    return this.#t.rt.variantName;
  }
  get tw(): number {
    return this.#t.planes.tw;
  }
  get th(): number {
    return this.#t.planes.th;
  }
  get ew(): number {
    return this.#t.planes.ew;
  }
  get eh(): number {
    return this.#t.planes.eh;
  }
  get heightHq(): Uint16Array {
    return this.#t.planes.heightHq;
  }
  get feature(): Uint8Array {
    return this.#t.planes.feature;
  }
  get waterHq(): Uint16Array {
    return this.#t.planes.waterHq;
  }
  get objects(): Int32Array {
    return this.#t.planes.objects;
  }
  get objectCount(): number {
    return this.#t.planes.objectCount;
  }
  get digestA(): number {
    return this.#t.planes.digestA;
  }
  get digestB(): number {
    return this.#t.planes.digestB;
  }
  get wetCellCount(): number {
    return this.#t.wetCellCount;
  }
  get generation(): number {
    return this.#t.generation;
  }
}

export class TerrainSim {
  readonly rt: RuntimeTerrain;
  readonly planes: TerrainPlanes;
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  /** Rained (initial pond water included), infiltrated, drained at the edge, evaporated; hq. */
  readonly ledger = new Float64Array(4);
  /** Deposits dropped on wet cells (hashed). */
  droppedDeposits = 0;
  /** Environment cells with water after the last runoff pass (hashed). */
  wetCellCount = 0;
  /** Water plane change counter for the 2 Hz stream; derived, never hashed or saved. */
  generation = 1;
  /** Per nest row: tick the entrance puddle formed and the tick it drained (0 = none). */
  readonly puddleStart = new Int32Array(64);
  readonly puddleEnd = new Int32Array(64);

  readonly #slope: Uint16Array;
  readonly #packed: Uint32Array;
  readonly #feature: Uint8Array;
  readonly #height: Uint16Array;
  readonly #ground: Uint16Array;
  readonly #water: Uint16Array;
  readonly #ew: number;
  readonly #eh: number;
  /** Per environment cell: lowest terrain height in it, hq (static). */
  readonly #minHeight: Uint16Array;
  /** Per environment cell: 1 when a terrain cell in it has a blocking kind (static). */
  readonly #blockEnv: Uint8Array;
  /**
   * Per environment cell: 1 when water in it may stand deeper than `waterBlockDepthHq` on some
   * terrain cell (`groundHq + waterHq - minHeight > threshold`). Derived from the water plane after
   * every runoff pass and at load: not hashed, not saved. The drown gate of the physiology phase
   * reads it (`deepGate`); the same object for the life of the sim.
   */
  readonly #deep: Uint8Array;
  /** Per environment cell: 1 when neither it nor its 8 neighbours blocks or may hold deep water. */
  readonly #clear: Uint8Array;
  readonly #dominant: Uint8Array;
  readonly #frozen: Int32Array;
  readonly #out: Int32Array;
  readonly #infilNow = new Int32Array(FEATURE_SLOTS);
  readonly #drownKey = systemKey(SystemId.PHYSIO, 2);
  readonly #p5 = new Int32Array(5);
  #nests: NestTable | null = null;
  readonly #view: TerrainView;

  constructor(rt: RuntimeTerrain, planes: TerrainPlanes) {
    this.rt = rt;
    this.planes = planes;
    this.tw = planes.tw;
    this.th = planes.th;
    this.ew = planes.ew;
    this.#slope = rt.slopeSpeedQ8;
    this.#packed = planes.packed;
    this.#feature = planes.feature;
    this.#height = planes.heightHq;
    this.#ground = planes.groundHq;
    this.#water = planes.waterHq;
    this.#dominant = planes.dominant;
    this.#ew = planes.ew;
    this.#eh = planes.eh;
    const e = planes.ew * planes.eh;
    this.#minHeight = new Uint16Array(e);
    this.#blockEnv = new Uint8Array(e);
    this.#deep = new Uint8Array(e);
    this.#clear = new Uint8Array(e);
    this.#frozen = new Int32Array(e);
    this.#out = new Int32Array(e);
    // the ponds start filled to the rim: their water is booked as "in"
    let initial = 0;
    let wet = 0;
    for (let i = 0; i < e; i++) {
      const w = planes.waterHq[i] as number;
      initial += w;
      if (w > 0) wet++;
    }
    this.ledger[Ledger.RAINED] = initial;
    this.wetCellCount = wet;
    this.#view = new View(this);
    this.refreshStatic();
  }

  /**
   * Rebuild the derived static data from `feature` and `heightHq`: the packed kind bits, the lowest
   * height and the blocking flag of each environment cell. Called at load; tests that repaint the
   * planes call it again. Then the water-derived bytes.
   */
  refreshStatic(): void {
    const p = this.planes;
    p.packKinds(this.rt.walkQ8, this.rt.blocks);
    const { tw, th } = p;
    const ew = this.#ew;
    this.#minHeight.fill(65_535);
    this.#blockEnv.fill(0);
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const c = y * tw + x;
        const e = (y >> 3) * ew + (x >> 3);
        const h = p.heightHq[c] as number;
        if (h < (this.#minHeight[e] as number)) this.#minHeight[e] = h;
        if (((this.#packed[c] as number) & PACK_BLOCKS) !== 0) this.#blockEnv[e] = 1;
      }
    this.refreshWater();
  }

  /**
   * Rebuild the deep-water and clear bytes from the water plane (after a runoff pass, a save read
   * and at load). Derived, so never hashed or saved.
   */
  refreshWater(): void {
    const ew = this.#ew;
    const eh = this.#eh;
    const thr = this.rt.waterBlockDepthHq;
    const water = this.#water;
    const ground = this.#ground;
    const deep = this.#deep;
    const blockEnv = this.#blockEnv;
    const minH = this.#minHeight;
    for (let e = 0, n = ew * eh; e < n; e++) {
      const w = water[e] as number;
      deep[e] = w !== 0 && (ground[e] as number) + w - (minH[e] as number) > thr ? 1 : 0;
    }
    const clear = this.#clear;
    for (let ey = 0; ey < eh; ey++)
      for (let ex = 0; ex < ew; ex++) {
        let bad = 0;
        for (let y = ey > 0 ? ey - 1 : 0, y1 = ey < eh - 1 ? ey + 1 : ey; y <= y1; y++)
          for (let x = ex > 0 ? ex - 1 : 0, x1 = ex < ew - 1 ? ex + 1 : ex; x <= x1; x++) {
            const k = y * ew + x;
            bad |= (deep[k] as number) | (blockEnv[k] as number);
          }
        clear[ey * ew + ex] = bad === 0 ? 1 : 0;
      }
  }

  /** Per environment cell: 1 when drowning may happen there (the physiology gate); see `#deep`. */
  get deepGate(): Uint8Array {
    return this.#deep;
  }

  /** Width of the environment grid, for the gate's cell index. */
  get envWidth(): number {
    return this.#ew;
  }

  /** The nest table, for the puddled-entrance record (set by the installer). */
  bindNests(nests: NestTable): void {
    this.#nests = nests;
  }

  /** Read-only accessor for the worker's encoders; the same object every call. */
  view(): TerrainView {
    return this.#view;
  }

  /** Σ water over the environment plane (hq). */
  totalWater(): number {
    let s = 0;
    for (let i = 0, n = this.#water.length; i < n; i++) s += this.#water[i] as number;
    return s;
  }

  // ---------------------------------------------------------------- queries

  /** Feature kind at a surface point (pu). */
  featureAt(xPu: number, yPu: number): number {
    return this.#feature[
      (yPu >> TERRAIN_CELL_SHIFT) * this.tw + (xPu >> TERRAIN_CELL_SHIFT)
    ] as number;
  }

  /** Water depth in hq at a surface point (pu): `max(0, groundHq[e] + waterHq[e] - heightHq[c])`. */
  waterDepthAt(xPu: number, yPu: number): number {
    const e = (yPu >> ENV_CELL_SHIFT) * this.ew + (xPu >> ENV_CELL_SHIFT);
    const w = this.#water[e] as number;
    if (w === 0) return 0;
    const d =
      (this.#ground[e] as number) +
      w -
      (this.#height[(yPu >> TERRAIN_CELL_SHIFT) * this.tw + (xPu >> TERRAIN_CELL_SHIFT)] as number);
    return d > 0 ? d : 0;
  }

  /**
   * True when a nest site or entrance may stand at the point: its kind has `nestSiteFlag` and it
   * carries no water (ADR-012 2.5; the refusal reason is `site: surface`).
   */
  siteOk(xPu: number, yPu: number): boolean {
    if (xPu < 0 || yPu < 0) return false;
    if (xPu >> TERRAIN_CELL_SHIFT >= this.tw || yPu >> TERRAIN_CELL_SHIFT >= this.th) return false;
    return this.rt.nestSite[this.featureAt(xPu, yPu)] === 1 && this.waterDepthAt(xPu, yPu) === 0;
  }

  /**
   * The nearest valid site to a point: the point itself, else the first valid cell on rings of
   * growing radius (`NEAREST_SITE_RING_STEP_PU` = 8 cm steps, 16 points, east first, counter-clockwise). Written to `out`.
   */
  nearestSite(xPu: number, yPu: number, out: Int32Array): void {
    out[0] = xPu;
    out[1] = yPu;
    if (this.siteOk(xPu, yPu)) return;
    const max = Math.max(this.tw, this.th) * 512;
    for (let ring = NEAREST_SITE_RING_STEP_PU; ring <= max; ring += NEAREST_SITE_RING_STEP_PU) {
      for (let k = 0; k < 16; k++) {
        const a = k * 256;
        const x = xPu + Math.floor((ring * cosQ14At(a) + 8192) / 16_384);
        const y = yPu + Math.floor((ring * sinQ14At(a) + 8192) / 16_384);
        if (this.siteOk(x, y)) {
          out[0] = x;
          out[1] = y;
          return;
        }
      }
    }
  }

  // ------------------------------------------------------------------ speed

  /**
   * The step speed `s` of a surface mover after the feature, slope and wading factors (ADR-012
   * 2.4 items 1 and 3): `walkQ8[feature]`, then the grade along heading `h`, then `wadeQ8` in
   * water shallower than `waterBlockDepthHq`.
   */
  scaleSpeed(s: number, x: number, y: number, h: number): number {
    const c = (y >> TERRAIN_CELL_SHIFT) * this.tw + (x >> TERRAIN_CELL_SHIFT);
    const word = this.#packed[c] as number;
    s = (s * (word & PACK_WALK_MASK)) >> 8;
    const g =
      (((word << 15) >> 24) * cosQ14At(h >>> 4) +
        ((word << 7) >> 24) * cosQ14At(((h >>> 4) - 1024) & 4095)) >>
      14;
    const k = g + 128;
    s = (s * (this.#slope[k < 0 ? 0 : k > 255 ? 255 : k] as number)) >> 8;
    const e = (y >> ENV_CELL_SHIFT) * this.#ew + (x >> ENV_CELL_SHIFT);
    const w = this.#water[e] as number;
    if (w !== 0 && (this.#ground[e] as number) + w > (this.#height[c] as number))
      s = (s * this.rt.wadeQ8) >> 8;
    return s;
  }

  /**
   * True when a walking animal may not enter the point: a blocking kind, or water deeper than
   * `waterBlockDepthHq` (the cells ants cannot enter; ADR-015 section 2.4). Outside the world: false.
   */
  blockedAt(xPu: number, yPu: number): boolean {
    return this.#blocked(xPu >> TERRAIN_CELL_SHIFT, yPu >> TERRAIN_CELL_SHIFT);
  }

  /** True while a step may be blocked: a blocking kind exists, or water stands somewhere. */
  get mayBlock(): boolean {
    return this.planes.hasBlocking || this.wetCellCount !== 0;
  }

  #blocked(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= this.tw || cy >= this.th) return false; // the world edge is the caller's
    const c = cy * this.tw + cx;
    if (((this.#packed[c] as number) & PACK_BLOCKS) !== 0) return true;
    const e = (cy >> 3) * this.#ew + (cx >> 3);
    if (this.#deep[e] === 0) return false;
    return (
      (this.#ground[e] as number) + (this.#water[e] as number) - (this.#height[c] as number) >
      this.rt.waterBlockDepthHq
    );
  }

  /**
   * Swept move (ADR-012 2.4 item 2; the ADR-006 6.1 contract): `p = [x0, y0, x1, y1, heading]` in
   * pu. A step that crosses terrain-cell boundaries walks the crossed cells by integer DDA, stops
   * at the edge of the last free cell at the first blocked one (a blocking kind, or water deeper
   * than `waterBlockDepthHq`), reflects the heading on the blocked axis and goes on along the
   * other (both axes at a corner). An ant that starts in a blocked cell may leave it. The result
   * is written to `p[2..4]`. No allocation.
   */
  sweep(p: Int32Array): void {
    let x0 = p[0] as number;
    let y0 = p[1] as number;
    let x1 = p[2] as number;
    let y1 = p[3] as number;
    const SH = TERRAIN_CELL_SHIFT;
    const CELL = 1 << SH;
    if (x0 >> SH === x1 >> SH && y0 >> SH === y1 >> SH) return;
    let h = p[4] as number;
    // a step shorter than one environment cell that starts in a clear one stays inside its 3 x 3
    // block of clear cells: no blocking kind and no deep water to meet (ster-perf idea 2)
    if (
      this.#clear[(y0 >> ENV_CELL_SHIFT) * this.#ew + (x0 >> ENV_CELL_SHIFT)] === 1 &&
      x1 - x0 < ENV_CELL_PU &&
      x0 - x1 < ENV_CELL_PU &&
      y1 - y0 < ENV_CELL_PU &&
      y0 - y1 < ENV_CELL_PU
    ) {
      p[2] = x1;
      p[3] = y1;
      p[4] = h;
      return;
    }
    for (let pass = 0; pass < 3; pass++) {
      let cx = x0 >> SH;
      let cy = y0 >> SH;
      const tx = x1 >> SH;
      const ty = y1 >> SH;
      if (cx === tx && cy === ty) break;
      if (this.#blocked(cx, cy)) break; // started inside: a free move
      const dx = x1 - x0;
      const dy = y1 - y0;
      const ax = dx < 0 ? -dx : dx;
      const ay = dy < 0 ? -dy : dy;
      const stepX = dx > 0 ? 1 : -1;
      const stepY = dy > 0 ? 1 : -1;
      let nx = stepX > 0 ? ((cx + 1) << SH) - x0 : x0 - (cx << SH) + 1;
      let ny = stepY > 0 ? ((cy + 1) << SH) - y0 : y0 - (cy << SH) + 1;
      let blocked = 0; // 1 x, 2 y
      let bx = 0;
      let by = 0;
      while (cx !== tx || cy !== ty) {
        const moveX = cx !== tx && (cy === ty || nx * ay <= ny * ax);
        if (moveX) {
          const ncx = cx + stepX;
          if (this.#blocked(ncx, cy)) {
            blocked = 1;
            bx = stepX > 0 ? (cx << SH) + (CELL - 1) : cx << SH;
            by =
              y0 +
              (ax === 0
                ? 0
                : Math.trunc((dy * (stepX > 0 ? ((cx + 1) << SH) - x0 : x0 - (cx << SH))) / ax));
            const lo = cy << SH;
            by = by < lo ? lo : by > lo + CELL - 1 ? lo + CELL - 1 : by;
            break;
          }
          cx = ncx;
          nx += CELL;
        } else {
          const ncy = cy + stepY;
          if (this.#blocked(cx, ncy)) {
            blocked = 2;
            by = stepY > 0 ? (cy << SH) + (CELL - 1) : cy << SH;
            bx =
              x0 +
              (ay === 0
                ? 0
                : Math.trunc((dx * (stepY > 0 ? ((cy + 1) << SH) - y0 : y0 - (cy << SH))) / ay));
            const lo = cx << SH;
            bx = bx < lo ? lo : bx > lo + CELL - 1 ? lo + CELL - 1 : bx;
            break;
          }
          cy = ncy;
          ny += CELL;
        }
      }
      if (blocked === 0) break;
      if (blocked === 1) {
        h = (32_768 - h) & 0xffff;
        x0 = bx;
        y0 = by;
        x1 = bx;
      } else {
        h = (65_536 - h) & 0xffff;
        x0 = bx;
        y0 = by;
        y1 = by;
      }
    }
    p[2] = x1;
    p[3] = y1;
    p[4] = h;
  }

  /** The scratch array of `sweep` callers that do not own one. */
  get scratch(): Int32Array {
    return this.#p5;
  }

  // ------------------------------------------------------------- deposits

  /**
   * A deposit queued on a cell with water depth above 0 is dropped and counted (ADR-012 2.4
   * item 4). True when the deposit may go ahead.
   */
  allowDeposit(xPu: number, yPu: number): boolean {
    const e = (yPu >> ENV_CELL_SHIFT) * this.#ew + (xPu >> ENV_CELL_SHIFT);
    const w = this.#water[e] as number;
    if (
      w === 0 ||
      (this.#ground[e] as number) + w <=
        (this.#height[
          (yPu >> TERRAIN_CELL_SHIFT) * this.tw + (xPu >> TERRAIN_CELL_SHIFT)
        ] as number)
    )
      return true;
    this.droppedDeposits = (this.droppedDeposits + 1) >>> 0;
    return false;
  }

  // ---------------------------------------------------------------- drowning

  /**
   * Surface drowning at a physiology visit (ADR-012 2.4 item 3, cause DROWNING): an ant standing
   * in water deeper than `waterBlockDepthHq` (it was caught by rising water) dies with the
   * per-visit hazard. True when it drowns.
   */
  drownVisit(x: number, y: number, tick: number, id: number, seed: number): boolean {
    if (this.wetCellCount === 0) return false;
    if (this.waterDepthAt(x, y) <= this.rt.waterBlockDepthHq) return false;
    randTo(seed, this.#drownKey, tick, id, 0);
    return (randCell[0] as number) < this.rt.drownPerVisitQ32;
  }

  // ---------------------------------------------------------------- runoff

  /**
   * The runoff pass of one environment period, at `tick % 50 === 25` (ADR-012 2.4 item 5 and the
   * S-TER rulings 2 and 3), in the order: rain in, freeze, flow, `waterHq = F + out`,
   * infiltration, evaporation. Every transfer is an integer, so water is conserved exactly.
   */
  runoff(tick: number, rain: RainSource | null): void {
    const rt = this.rt;
    const water = this.#water;
    const ground = this.#ground;
    const frozen = this.#frozen;
    const out = this.#out;
    const ew = this.ew;
    const eh = this.planes.eh;
    const n = ew * eh;
    const m = Math.floor(tick / 50) % AMOUNT_PERIOD;
    const led = this.ledger;
    let changed = false;

    // 1. rain in (non-roofed cells only)
    let rainAmt = 0;
    if (rain !== null && rain.active !== 0) {
      const a = (rt.rainFullA * rain.intensityQ8 + 128) >> 8;
      rainAmt = cadenceAmount(rateQ(a), rateR(a), m);
    }
    if (rainAmt > 0) {
      const roofed = rt.roofed;
      const dom = this.#dominant;
      let added = 0;
      for (let e = 0; e < n; e++) {
        if (roofed[dom[e] as number] === 1) continue;
        const w = water[e] as number;
        const room = 65_535 - w;
        const a = rainAmt < room ? rainAmt : room;
        if (a > 0) {
          water[e] = w + a;
          added += a;
        }
      }
      if (added > 0) {
        addAmount(led, Ledger.RAINED, added);
        changed = true;
      }
    }

    // 2. freeze
    let any = false;
    for (let e = 0; e < n; e++) {
      const w = water[e] as number;
      frozen[e] = w;
      out[e] = 0;
      if (w > 0) any = true;
    }

    if (any) {
      // 3. flow, row-major; neighbours W, E, N, S
      const flowQ8 = rt.flowQ8;
      const edge = rt.edgeDrainFlag;
      let drained = 0;
      for (let ey = 0; ey < eh; ey++) {
        for (let ex = 0; ex < ew; ex++) {
          const c = ey * ew + ex;
          const f = frozen[c] as number;
          if (f === 0) continue;
          const lc = (ground[c] as number) + f;
          const q = f >> 2;
          for (let k = 0; k < 4; k++) {
            const nb =
              k === 0
                ? ex > 0
                  ? c - 1
                  : -1
                : k === 1
                  ? ex < ew - 1
                    ? c + 1
                    : -1
                  : k === 2
                    ? ey > 0
                      ? c - ew
                      : -1
                    : ey < eh - 1
                      ? c + ew
                      : -1;
            if (nb < 0) {
              if (!edge) continue;
              const t = Math.min(q, (f * flowQ8) >> 10);
              if (t > 0) {
                out[c] = (out[c] as number) - t;
                drained += t;
              }
              continue;
            }
            const ln = (ground[nb] as number) + (frozen[nb] as number);
            if (ln >= lc) continue;
            const t = Math.min(q, ((lc - ln) * flowQ8) >> 10);
            if (t > 0) {
              out[c] = (out[c] as number) - t;
              out[nb] = (out[nb] as number) + t;
            }
          }
        }
      }
      if (drained > 0) addAmount(led, Ledger.DRAINED, drained);

      // 4. water = F + out; 5. infiltration; 6. evaporation
      this.#infiltrationNow(m);
      const infil = this.#infilNow;
      const evap = cadenceAmount(rt.evapQ, rt.evapR, m);
      const dom = this.#dominant;
      let infiltrated = 0;
      let evaporated = 0;
      let wet = 0;
      for (let e = 0; e < n; e++) {
        let w = (frozen[e] as number) + (out[e] as number);
        if (w > 0) {
          const k = dom[e] as number;
          const i = infil[k] as number;
          const take = i < w ? i : w;
          w -= take;
          infiltrated += take;
          // a pond is permanent: a water-dominant cell does not evaporate
          if (k !== Feature.WATER && w > 0) {
            const ev = evap < w ? evap : w;
            w -= ev;
            evaporated += ev;
          }
        }
        if (w !== (water[e] as number)) changed = true;
        water[e] = w;
        if (w > 0) wet++;
      }
      if (infiltrated > 0) addAmount(led, Ledger.INFILTRATED, infiltrated);
      if (evaporated > 0) addAmount(led, Ledger.EVAPORATED, evaporated);
      this.wetCellCount = wet;
    } else {
      this.wetCellCount = 0;
    }
    if (changed) this.generation = (this.generation + 1) >>> 0;
    this.refreshWater();
    this.#puddles(tick);
  }

  #infiltrationNow(m: number): void {
    const rt = this.rt;
    for (let k = 0; k < FEATURE_SLOTS; k++)
      this.#infilNow[k] = cadenceAmount(rt.infilQ[k] as number, rt.infilR[k] as number, m);
  }

  /** Per nest row: the tick an open main entrance's cell started to hold a puddle, and the tick it drained. */
  #puddles(tick: number): void {
    const nests = this.#nests;
    if (nests === null) return;
    const world = nests.world;
    const flood = this.rt.entranceFloodDepthHq;
    for (let row = 0, n = nests.count; row < n && row < 64; row++) {
      const e = nests.entrance[row] as number;
      if (nests.active[row] === 0 || e === NO_ENTRANCE) continue;
      const open = ((world.entranceFlags[e] as number) & EntranceFlag.OPEN) !== 0;
      const wet =
        open &&
        this.wetCellCount !== 0 &&
        this.waterDepthAt(world.entranceX[e] as number, world.entranceY[e] as number) > flood;
      const started = this.puddleStart[row] as number;
      const ended = this.puddleEnd[row] as number;
      const ongoing = started > 0 && ended === 0;
      if (wet && !ongoing) {
        this.puddleStart[row] = tick;
        this.puddleEnd[row] = 0;
      } else if (!wet && ongoing) {
        this.puddleEnd[row] = tick;
      }
    }
  }
}
