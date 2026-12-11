/**
 * Nests (ADR-006 sections 2, 4, 5 and 6; M1 model in ADR-008 section b): one nest row per
 * cross-section on layer `2 + row`, in the side-view section frame (pu, origin at the left end of
 * the ground line, y down). The geometry is the soil grid (`soil.ts`); this table holds the per
 * row scalars, the entrance list and the queries over the planes:
 *
 * - a zone is the set of air cells whose tag equals the zone kind, so `zoneAt` is one array read;
 *   the per-tag bounding boxes behind `zoneCentre` and `pointInZone` are derived and rebuilt at
 *   every topology commit;
 * - an entrance is a ground-row cell registered in the world's entrance table; crossings are
 *   deterministic teleports per entrance;
 * - movement is a swept cell test (`sweep`) instead of the M1 chamber clamp.
 *
 * The table is part of the state hash (section NESTS). The legacy M1 chamber is carved into the
 * grid at load (`addLegacyNest`, ADR-006 section 4.3); its rectangle and zone rectangles stay as
 * non-hashed world-object data for the client until the nest view draws soil.
 */
import { ZoneKind } from '@formicarium/protocol';
import { cosQ14At, sinQ14At } from './detmath/angle.ts';
import type { HashLayerDef } from './spatial-hash.ts';
import type { StateSection, WordSink, WordSource } from './sim.ts';
import { HashTag } from './sim.ts';
import { Material, SOIL_HEADROOM, type SoilGrid } from './soil.ts';
import { NEST_LAYER_BASE, type AntColumns } from './store.ts';
import {
  EntranceFlag,
  MAX_ENTRANCES_PER_NEST,
  amount64Read,
  amount64Words,
  type WorldTables,
} from './world.ts';

/** Nest rows (layers 2..17); equals the protocol's value (ADR-006 section 2). */
export const MAX_NESTS = 16;
/** Legacy zone slots per nest (world objects, not hashed). */
export const NEST_ZONES = 8;
/** Layer 0 is the surface, 1 is reserved for indoor, nests start here. */
export const FIRST_NEST_LAYER = NEST_LAYER_BASE;
/** Words one nest writes into the NESTS hash section. */
export const NEST_HASH_WORDS = 11 + MAX_ENTRANCES_PER_NEST + 4 + 2 + 4;
/** `entranceList` value of an empty slot. */
export const NO_ENTRANCE = 255;

/** Heading (binary angle) pointing down in the side view. */
export const HEADING_DOWN = 16_384;
/** 1 cm cells (`1 << CELL_SHIFT` pu). Also the grid of the M1 zone lookup. */
const CELL_SHIFT = 8;
export const ZONE_CELL_SHIFT = CELL_SHIFT;
const CELL = 1 << CELL_SHIFT;
const TAGS = 16;

/** Nest `state` (ADR-006 section 2). */
export const NestState = { INACTIVE: 0, FOUNDING: 1, SEALED: 2, OPEN: 3 } as const;

const ZONE_KINDS: ReadonlySet<number> = new Set([
  ZoneKind.QUEEN,
  ZoneKind.BROOD,
  ZoneKind.STORE,
  ZoneKind.ENTRY,
  ZoneKind.PUPA,
  ZoneKind.GUARD,
]);

export interface LegacyZoneDef {
  /** `ZoneKind` (not MIDDEN, which is a surface point). */
  kind: number;
  /** Half-open rectangle `[x0, x1) x [y0, y1)` in chamber pu. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The M1 chamber of a legacy scenario (ADR-008 section b.1), carved into a section at load. */
export interface LegacyNestDef {
  colony: number;
  /** Index into the world's entrances (its surface point). */
  entrance: number;
  widthPu: number;
  heightPu: number;
  /** Portal x on the top edge of the chamber (`portalY` is 0). */
  portalXPu: number;
  /** Midden offset from the entrance, surface pu. */
  middenOffsetXPu: number;
  middenOffsetYPu: number;
  zones: readonly LegacyZoneDef[];
}

/** A nest row to declare (ADR-006 section 2). */
export interface NestDef {
  colony: number;
  /** False declares a row that a founding queen activates later. */
  active: boolean;
  sectionW: number;
  sectionD: number;
  anchorXPu: number;
  anchorYPu: number;
  axisBam: number;
  /** Surface point of the midden, pu. */
  middenXPu: number;
  middenYPu: number;
}

/** Section size in cells of a legacy chamber (ADR-006 section 4.3). */
export function legacySection(widthPu: number, heightPu: number): { w: number; d: number } {
  const wCm = Math.ceil(widthPu / CELL);
  const hCm = Math.ceil(heightPu / CELL);
  return { w: Math.max(256, wCm + 64), d: Math.max(hCm + 32, 64) };
}

/** Columns that a crossing writes. */
export type CrossColumns = Pick<
  AntColumns,
  'layer' | 'posX' | 'posY' | 'heading' | 'homeX' | 'homeY'
>;

export class NestTable {
  count = 0;
  readonly layer = new Uint8Array(MAX_NESTS);
  readonly colony = new Uint8Array(MAX_NESTS);
  readonly active = new Uint8Array(MAX_NESTS);
  readonly foundedTick = new Uint32Array(MAX_NESTS);
  /** `NestState`. */
  readonly state = new Uint8Array(MAX_NESTS);
  /** Logical section size in cells. */
  readonly sectionW = new Uint16Array(MAX_NESTS);
  readonly sectionD = new Uint16Array(MAX_NESTS);
  /** Surface point of the left end of the ground line and the axis heading (u16 binary angle). */
  readonly anchorX = new Int32Array(MAX_NESTS);
  readonly anchorY = new Int32Array(MAX_NESTS);
  readonly axis = new Uint16Array(MAX_NESTS);
  readonly groundwaterY = new Int32Array(MAX_NESTS);
  /** Up to `MAX_ENTRANCES_PER_NEST` world entrance indices per nest, `NO_ENTRANCE` = empty. */
  readonly entranceList = new Uint8Array(MAX_NESTS * MAX_ENTRANCES_PER_NEST).fill(NO_ENTRANCE);
  /** Counters: cells dug, grains to the mound, collapses, cells collapsed. */
  readonly cellsDug = new Uint32Array(MAX_NESTS);
  readonly grainsToMound = new Uint32Array(MAX_NESTS);
  readonly collapses = new Uint32Array(MAX_NESTS);
  readonly cellsCollapsed = new Uint32Array(MAX_NESTS);
  /** Midden point on the surface, pu. */
  readonly middenX = new Int32Array(MAX_NESTS);
  readonly middenY = new Int32Array(MAX_NESTS);
  /** Nest food stores in ng (Amount64). */
  readonly storeSugar = new Float64Array(MAX_NESTS);
  readonly storePrey = new Float64Array(MAX_NESTS);

  // ---- derived, not hashed ----
  /** Main entrance (first of the list), or `NO_ENTRANCE`. */
  readonly entrance = new Uint8Array(MAX_NESTS).fill(NO_ENTRANCE);
  /**
   * Frame of the world-objects record: the legacy chamber for a legacy nest, else the section
   * (pu). `portalX` is the main entrance cell centre, `portalY` 0 (the ground line).
   */
  readonly widthPu = new Int32Array(MAX_NESTS);
  readonly heightPu = new Int32Array(MAX_NESTS);
  readonly portalX = new Int32Array(MAX_NESTS);
  readonly portalY = new Int32Array(MAX_NESTS);
  /** Legacy zone rectangles (world objects only; the tags are in the soil grid). */
  readonly zoneCount = new Uint8Array(MAX_NESTS);
  readonly zoneKind = new Uint8Array(MAX_NESTS * NEST_ZONES);
  readonly zoneX0 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneY0 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneX1 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneY1 = new Int32Array(MAX_NESTS * NEST_ZONES);

  readonly world: WorldTables;
  readonly soil: SoilGrid;
  /** Per nest and tag: cell count and bounding box (cells) of the tagged air cells. */
  readonly #tagCount = new Int32Array(MAX_NESTS * TAGS);
  readonly #tagBox = new Int32Array(MAX_NESTS * TAGS * 4); // minX, minY, maxX, maxY
  /** Per nest: air cell count and bounding box. */
  readonly #airCount = new Int32Array(MAX_NESTS);
  readonly #airBox = new Int32Array(MAX_NESTS * 4);
  /** Per nest and tag: the tag's centre point (pu) snapped to a tagged cell. */
  readonly #tagCentre = new Int32Array(MAX_NESTS * TAGS * 2);
  /** Per nest row: the air cells in scan order as `cy << 16 | cx`, and the same grouped by tag. */
  readonly #airList: Int32Array[] = [];
  readonly #tagList: Int32Array[] = [];
  /** Start of each tag's run in `#tagList` (17 entries per nest). */
  readonly #tagStart = new Int32Array(MAX_NESTS * (TAGS + 1));
  /** Scratch cursor per tag of `rebuildDerived`. */
  readonly #cur = new Int32Array(TAGS);
  /** Scratch of `sweep`. */
  readonly #sw = new Int32Array(8);

  constructor(world: WorldTables, soil: SoilGrid) {
    this.world = world;
    this.soil = soil;
    for (let r = 0; r < soil.rows; r++) {
      this.#airList.push(new Int32Array(soil.maxW * soil.maxD));
      this.#tagList.push(new Int32Array(soil.maxW * soil.maxD));
    }
    soil.onTopologyCommit((row) => this.rebuildDerived(row));
  }

  /** Declare the next nest row; returns its index. Throws on bad geometry. */
  add(def: NestDef): number {
    const n = this.count;
    if (n >= MAX_NESTS) throw new Error(`at most ${MAX_NESTS} nests`);
    if (n >= this.soil.rows) throw new Error(`nest row ${n} has no soil allocation`);
    if (
      !Number.isInteger(def.sectionW) ||
      !Number.isInteger(def.sectionD) ||
      def.sectionW < 1 ||
      def.sectionD < 1 ||
      def.sectionW > this.soil.maxW ||
      def.sectionD > this.soil.maxD
    )
      throw new Error('section size must be positive integers within the soil allocation');
    this.layer[n] = FIRST_NEST_LAYER + n;
    this.colony[n] = def.colony;
    this.active[n] = def.active ? 1 : 0;
    this.state[n] = def.active ? NestState.OPEN : NestState.INACTIVE;
    this.sectionW[n] = def.sectionW;
    this.sectionD[n] = def.sectionD;
    this.anchorX[n] = def.anchorXPu;
    this.anchorY[n] = def.anchorYPu;
    this.axis[n] = def.axisBam;
    this.groundwaterY[n] = 0;
    this.middenX[n] = def.middenXPu;
    this.middenY[n] = def.middenYPu;
    this.widthPu[n] = def.sectionW * CELL;
    this.heightPu[n] = def.sectionD * CELL;
    this.count = n + 1;
    return n;
  }

  /** Nest index of a layer id, or -1 (the surface, indoor and unused layers). */
  nestOfLayer(layer: number): number {
    const n = layer - FIRST_NEST_LAYER;
    return n >= 0 && n < this.count ? n : -1;
  }

  /** Nest index of a colony (the first one), or -1. */
  nestOfColony(colony: number): number {
    for (let n = 0; n < this.count; n++) if (this.colony[n] === colony) return n;
    return -1;
  }

  /**
   * Bucket grids to give `LayeredSpatialHash`: the surface, then one grid over the whole soil
   * section of every allocated nest row (so founding needs no rebuild of the index space).
   */
  hashLayers(surfaceWidthPu: number, surfaceHeightPu: number): HashLayerDef[] {
    const out: HashLayerDef[] = [{ layer: 0, widthPu: surfaceWidthPu, heightPu: surfaceHeightPu }];
    for (let n = 0; n < this.soil.rows; n++)
      out.push({
        layer: FIRST_NEST_LAYER + n,
        widthPu: this.soil.maxW * CELL,
        heightPu: this.soil.maxD * CELL,
      });
    return out;
  }

  // ---- entrances ----

  /** Surface point of section x (pu) along the nest's axis, into `out[0..1]` (ADR-006 section 2). */
  surfacePoint(nest: number, xPu: number, out: Int32Array): void {
    const a = (this.axis[nest] as number) >>> 4; // 12-bit angle index
    out[0] = (this.anchorX[nest] as number) + Math.floor((xPu * cosQ14At(a) + 8192) / 16_384);
    out[1] = (this.anchorY[nest] as number) + Math.floor((xPu * sinQ14At(a) + 8192) / 16_384);
  }

  /** Link an existing world entrance row to a nest's ground-row cell (a legacy scenario's portal). */
  linkEntrance(nest: number, entrance: number, cellX: number, flags: number): void {
    const w = this.world;
    w.entranceNest[entrance] = nest;
    w.entranceCellX[entrance] = cellX;
    w.entranceFlags[entrance] = flags;
    this.#listAdd(nest, entrance);
  }

  /** Register a ground-row cell as an entrance whose surface point follows the section axis. */
  registerEntrance(nest: number, cellX: number, flags: number): number {
    const p = new Int32Array(2);
    this.surfacePoint(nest, cellX * CELL + CELL / 2, p);
    const e = this.world.addEntrance(
      p[0] as number,
      p[1] as number,
      0,
      this.colony[nest] as number,
      {
        nest,
        cellX,
        flags,
      },
    );
    this.#listAdd(nest, e);
    return e;
  }

  #listAdd(nest: number, entrance: number): void {
    const base = nest * MAX_ENTRANCES_PER_NEST;
    let k = 0;
    while (k < MAX_ENTRANCES_PER_NEST && this.entranceList[base + k] !== NO_ENTRANCE) k++;
    if (k >= MAX_ENTRANCES_PER_NEST)
      throw new Error(`nest ${nest} has at most ${MAX_ENTRANCES_PER_NEST} entrances`);
    this.entranceList[base + k] = entrance;
    this.syncMain(nest);
  }

  /** Recompute the derived main entrance and portal point of a nest from its list. */
  syncMain(nest: number): void {
    const e = this.entranceList[nest * MAX_ENTRANCES_PER_NEST] as number;
    this.entrance[nest] = e;
    if (e !== NO_ENTRANCE) {
      this.portalX[nest] = (this.world.entranceCellX[e] as number) * CELL + CELL / 2;
      this.portalY[nest] = 0;
    }
  }

  /** Entrances of a nest that are open, in list order, count (use `entranceAt` to read them). */
  openEntrances(nest: number): number {
    let n = 0;
    const base = nest * MAX_ENTRANCES_PER_NEST;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = this.entranceList[base + k] as number;
      if (e !== NO_ENTRANCE && ((this.world.entranceFlags[e] as number) & EntranceFlag.OPEN) !== 0)
        n++;
    }
    return n;
  }

  // ---- zones: tags over the planes ----

  /**
   * Zone kind at a section point: the tag of the air cell (0 = general), -1 outside the section
   * or in a solid cell. One plane read (ADR-006 section 4.1).
   */
  zoneAt(nest: number, xPu: number, yPu: number): number {
    if (xPu < 0 || yPu < 0) return -1;
    const cx = xPu >> CELL_SHIFT;
    const cy = yPu >> CELL_SHIFT;
    const s = this.soil;
    if (cx >= (this.sectionW[nest] as number) || cy >= (this.sectionD[nest] as number)) return -1;
    const at = (cy + SOIL_HEADROOM) * s.stride + cx;
    if (s.soil(nest)[at] !== 0) return -1;
    return (s.mark(nest)[at] as number) >> 4;
  }

  /** 0 when some air cell of the nest carries the tag `kind`, else -1 (M1: index of the zone). */
  zoneIndexOfKind(nest: number, kind: number): number {
    return (this.#tagCount[nest * TAGS + kind] as number) > 0 ? 0 : -1;
  }

  /** Air cells of the nest carrying `kind`. */
  tagCells(nest: number, kind: number): number {
    return this.#tagCount[nest * TAGS + kind] as number;
  }

  /** Air cells of the nest. */
  airCells(nest: number): number {
    return this.#airCount[nest] as number;
  }

  /** Depth in cells of the deepest air cell of the nest (its lowest row + 1), 0 without air. */
  airDeepest(nest: number): number {
    return this.#airCount[nest] === 0 ? 0 : (this.#airBox[nest * 4 + 3] as number) + 1;
  }

  /** Bounding box (cells) of a tag into `out[0..3]` = minX, minY, maxX, maxY; false when empty. */
  tagBox(nest: number, kind: number, out: Int32Array): boolean {
    if ((this.#tagCount[nest * TAGS + kind] as number) === 0) return false;
    const b = (nest * TAGS + kind) * 4;
    for (let k = 0; k < 4; k++) out[k] = this.#tagBox[b + k] as number;
    return true;
  }

  /** M1 treats PUPA as BROOD and GUARD as ENTRY (ADR-008 section b.1). */
  zoneKindM1(kind: number): number {
    return kind === ZoneKind.PUPA
      ? ZoneKind.BROOD
      : kind === ZoneKind.GUARD
        ? ZoneKind.ENTRY
        : kind;
  }

  #isTagged(nest: number, cx: number, cy: number, kind: number): boolean {
    const s = this.soil;
    const at = (cy + SOIL_HEADROOM) * s.stride + cx;
    return s.soil(nest)[at] === 0 && (s.mark(nest)[at] as number) >> 4 === kind;
  }

  /**
   * Centre of the cells tagged `kind` into `out[0..1]` (pu): the centre of their bounding box,
   * snapped to the nearest tagged cell (first in scan order on a tie) when that point is not
   * tagged; false when the nest has none (ADR-006 section 4.2). Derived: computed at the commit.
   */
  zoneCentre(nest: number, kind: number, out: Int32Array): boolean {
    const i = nest * TAGS + kind;
    if ((this.#tagCount[i] as number) === 0) return false;
    out[0] = this.#tagCentre[i * 2] as number;
    out[1] = this.#tagCentre[i * 2 + 1] as number;
    return true;
  }

  /**
   * A point inside the cells tagged `kind`, chosen by a 32-bit word (low half scales x, high
   * half y) over their bounding box (M1's formula); when that cell is not tagged, a tagged cell
   * picked uniformly from the same word. False when the nest has none.
   */
  pointInZone(nest: number, kind: number, word: number, out: Int32Array): boolean {
    return this.pointInZoneHalves(nest, kind, word & 0xffff, word >>> 16, out);
  }

  /** `pointInZone` of the word `hi << 16 | lo` (halves are small integers, so no heap number). */
  pointInZoneHalves(nest: number, kind: number, lo: number, hi: number, out: Int32Array): boolean {
    const i = nest * TAGS + kind;
    const n = this.#tagCount[i] as number;
    if (n === 0) return false;
    const b = i * 4;
    const x0 = this.#tagBox[b] as number;
    const y0 = this.#tagBox[b + 1] as number;
    const w = ((this.#tagBox[b + 2] as number) + 1 - x0) * CELL;
    const h = ((this.#tagBox[b + 3] as number) + 1 - y0) * CELL;
    const px = x0 * CELL + Math.floor((lo * w) / 65_536);
    const py = y0 * CELL + Math.floor((hi * h) / 65_536);
    if (this.#isTagged(nest, px >> CELL_SHIFT, py >> CELL_SHIFT, kind)) {
      out[0] = px;
      out[1] = py;
      return true;
    }
    const cell = (this.#tagList[nest] as Int32Array)[
      (this.#tagStart[nest * (TAGS + 1) + kind] as number) + ((hi * 65_536 + lo) % n)
    ] as number;
    out[0] = (cell & 0xffff) * CELL + CELL / 2;
    out[1] = (cell >> 16) * CELL + CELL / 2;
    return true;
  }

  /**
   * `pointInChamber` of the word `hi << 16 | lo`: a point over the bounding box of the nest's air
   * (M1's formula); when the drawn cell is rock, an air cell picked uniformly from the same word.
   */
  pointInChamberHalves(nest: number, lo: number, hi: number, out: Int32Array): void {
    const n = this.#airCount[nest] as number;
    if (n === 0) {
      out[0] = 0;
      out[1] = 0;
      return;
    }
    const b = nest * 4;
    const x0 = this.#airBox[b] as number;
    const y0 = this.#airBox[b + 1] as number;
    const px =
      x0 * CELL + Math.floor((lo * ((this.#airBox[b + 2] as number) + 1 - x0) * CELL) / 65_536);
    const py =
      y0 * CELL + Math.floor((hi * ((this.#airBox[b + 3] as number) + 1 - y0) * CELL) / 65_536);
    const s = this.soil;
    if (s.soil(nest)[((py >> CELL_SHIFT) + SOIL_HEADROOM) * s.stride + (px >> CELL_SHIFT)] === 0) {
      out[0] = px;
      out[1] = py;
      return;
    }
    const cell = (this.#airList[nest] as Int32Array)[(hi * 65_536 + lo) % n] as number;
    out[0] = (cell & 0xffff) * CELL + CELL / 2;
    out[1] = (cell >> 16) * CELL + CELL / 2;
  }

  /** A point anywhere in the nest's air chosen by a 32-bit word (low half scales x, high half y). */
  pointInChamber(nest: number, word: number, out: Int32Array): void {
    this.pointInChamberHalves(nest, word & 0xffff, word >>> 16, out);
  }

  /** Rebuild the derived tag boxes and the air box of one nest row from the planes. */
  rebuildDerived(row: number): void {
    const tc = this.#tagCount;
    const tb = this.#tagBox;
    tc.fill(0, row * TAGS, row * TAGS + TAGS);
    this.#airCount[row] = 0;
    const s = this.soil;
    if (!s.isFilled(row)) return;
    const soil = s.soil(row);
    const mark = s.mark(row);
    const w = s.width(row);
    const d = s.depth(row);
    let air = 0;
    let ax0 = 1 << 30;
    let ay0 = 1 << 30;
    let ax1 = -1;
    let ay1 = -1;
    for (let cy = 0; cy < d; cy++) {
      const base = (cy + SOIL_HEADROOM) * s.stride;
      for (let cx = 0; cx < w; cx++) {
        if (soil[base + cx] !== 0) continue;
        air++;
        if (cx < ax0) ax0 = cx;
        if (cx > ax1) ax1 = cx;
        if (cy < ay0) ay0 = cy;
        if (cy > ay1) ay1 = cy;
        const t = row * TAGS + ((mark[base + cx] as number) >> 4);
        const b = t * 4;
        if ((tc[t] as number) === 0) {
          tb[b] = cx;
          tb[b + 1] = cy;
          tb[b + 2] = cx;
          tb[b + 3] = cy;
        } else {
          if (cx < (tb[b] as number)) tb[b] = cx;
          if (cy < (tb[b + 1] as number)) tb[b + 1] = cy;
          if (cx > (tb[b + 2] as number)) tb[b + 2] = cx;
          if (cy > (tb[b + 3] as number)) tb[b + 3] = cy;
        }
        tc[t] = (tc[t] as number) + 1;
      }
    }
    this.#airCount[row] = air;
    const a = row * 4;
    this.#airBox[a] = ax0;
    this.#airBox[a + 1] = ay0;
    this.#airBox[a + 2] = ax1;
    this.#airBox[a + 3] = ay1;
    // the air cells in scan order, and grouped by tag, for O(1) picks when a draw misses
    const airList = this.#airList[row] as Int32Array;
    const tagList = this.#tagList[row] as Int32Array;
    const start = this.#tagStart;
    const sb = row * (TAGS + 1);
    let run = 0;
    for (let t = 0; t < TAGS; t++) {
      start[sb + t] = run;
      run += tc[row * TAGS + t] as number;
    }
    start[sb + TAGS] = run;
    const cur = this.#cur;
    for (let t = 0; t < TAGS; t++) cur[t] = start[sb + t] as number;
    let ai = 0;
    for (let cy = 0; cy < d; cy++) {
      const base = (cy + SOIL_HEADROOM) * s.stride;
      for (let cx = 0; cx < w; cx++) {
        if (soil[base + cx] !== 0) continue;
        const cell = (cy << 16) | cx;
        airList[ai++] = cell;
        const t = (mark[base + cx] as number) >> 4;
        tagList[cur[t] as number] = cell;
        cur[t] = (cur[t] as number) + 1;
      }
    }
    // the centre of each tag: its box centre, snapped to the nearest tagged cell when it is not one
    for (let t = 0; t < TAGS; t++) {
      const i = row * TAGS + t;
      const count = tc[i] as number;
      if (count === 0) continue;
      const bb = i * 4;
      const px = (((tb[bb] as number) + (tb[bb + 2] as number) + 1) * CELL) >> 1;
      const py = (((tb[bb + 1] as number) + (tb[bb + 3] as number) + 1) * CELL) >> 1;
      if (this.#isTagged(row, px >> CELL_SHIFT, py >> CELL_SHIFT, t)) {
        this.#tagCentre[i * 2] = px;
        this.#tagCentre[i * 2 + 1] = py;
        continue;
      }
      let best = -1;
      let bx = 0;
      let by = 0;
      const from = start[sb + t] as number;
      for (let k = from; k < from + count; k++) {
        const cell = tagList[k] as number;
        const cx = (cell & 0xffff) * CELL + CELL / 2;
        const cy = (cell >> 16) * CELL + CELL / 2;
        const dd = (cx - px) * (cx - px) + (cy - py) * (cy - py);
        if (best < 0 || dd < best) {
          best = dd;
          bx = cx;
          by = cy;
        }
      }
      this.#tagCentre[i * 2] = bx;
      this.#tagCentre[i * 2 + 1] = by;
    }
  }

  /** The derived tables of a nest as words (for the derived-equals-rebuild test). */
  derivedWords(row: number): number[] {
    const out: number[] = [this.#airCount[row] as number];
    for (let k = 0; k < 4; k++) out.push(this.#airBox[row * 4 + k] as number);
    for (let t = 0; t < TAGS; t++) {
      const c = this.#tagCount[row * TAGS + t] as number;
      out.push(c);
      for (let k = 0; k < 4; k++)
        out.push(c === 0 ? 0 : (this.#tagBox[(row * TAGS + t) * 4 + k] as number));
      for (let k = 0; k < 2; k++)
        out.push(c === 0 ? 0 : (this.#tagCentre[(row * TAGS + t) * 2 + k] as number));
    }
    const n = this.#airCount[row] as number;
    out.push(...(this.#airList[row] as Int32Array).subarray(0, n));
    out.push(...(this.#tagList[row] as Int32Array).subarray(0, n));
    return out;
  }

  // ---- crossings ----

  /** True when a surface position is within `radiusPu` of an open entrance of the nest. */
  nearEntrance(nest: number, xPu: number, yPu: number, radiusPu: number): boolean {
    const w = this.world;
    const base = nest * MAX_ENTRANCES_PER_NEST;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = this.entranceList[base + k] as number;
      if (e === NO_ENTRANCE || ((w.entranceFlags[e] as number) & EntranceFlag.OPEN) === 0) continue;
      const dx = xPu - (w.entranceX[e] as number);
      const dy = yPu - (w.entranceY[e] as number);
      if (dx * dx + dy * dy <= radiusPu * radiusPu) return true;
    }
    return false;
  }

  /** True when a section position is within `radiusPu` of an open entrance cell of the nest. */
  nearPortal(nest: number, xPu: number, yPu: number, radiusPu: number): boolean {
    const r2 = radiusPu * radiusPu;
    if (yPu * yPu > r2) return false; // entrances sit on the ground line (y = 0): most walkers are deeper
    const w = this.world;
    const base = nest * MAX_ENTRANCES_PER_NEST;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = this.entranceList[base + k] as number;
      if (e === NO_ENTRANCE || ((w.entranceFlags[e] as number) & EntranceFlag.OPEN) === 0) continue;
      const dx = xPu - ((w.entranceCellX[e] as number) * CELL + CELL / 2);
      if (dx * dx + yPu * yPu <= r2) return true;
    }
    return false;
  }

  /**
   * Surface -> nest through the open entrance nearest to the ant (ties: list order). The ant
   * lands `radiusPu` below the ground line in that entrance's column (kept inside a short shaft),
   * facing down, with its home vector reset to `entrance cell - position`. Task, carried load and
   * everything else are the caller's business. No randomness. False when no entrance is open.
   */
  crossToNest(nest: number, c: CrossColumns, i: number, radiusPu: number): boolean {
    const w = this.world;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    const base = nest * MAX_ENTRANCES_PER_NEST;
    let best = -1;
    let bestD = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = this.entranceList[base + k] as number;
      if (e === NO_ENTRANCE || ((w.entranceFlags[e] as number) & EntranceFlag.OPEN) === 0) continue;
      const dx = x - (w.entranceX[e] as number);
      const dy = y - (w.entranceY[e] as number);
      const d = dx * dx + dy * dy;
      if (best < 0 || d < bestD) {
        best = e;
        bestD = d;
      }
    }
    if (best < 0) return false;
    const cx = w.entranceCellX[best] as number;
    let cy = radiusPu >> CELL_SHIFT;
    let ly = radiusPu;
    while (cy > 0 && !this.soil.passable(nest, cx, cy)) cy--;
    if (cy !== radiusPu >> CELL_SHIFT) ly = cy * CELL + CELL / 2;
    const px = cx * CELL + CELL / 2;
    c.layer[i] = this.layer[nest] as number;
    c.posX[i] = px;
    c.posY[i] = ly;
    c.heading[i] = HEADING_DOWN;
    c.homeX[i] = 0;
    c.homeY[i] = -ly;
    return true;
  }

  /**
   * Nest -> surface through the open entrance nearest to the ant: onto its surface point, home
   * vector zero, heading kept. False when no entrance is open.
   */
  crossToSurface(nest: number, c: CrossColumns, i: number): boolean {
    const w = this.world;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    const base = nest * MAX_ENTRANCES_PER_NEST;
    let best = -1;
    let bestD = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = this.entranceList[base + k] as number;
      if (e === NO_ENTRANCE || ((w.entranceFlags[e] as number) & EntranceFlag.OPEN) === 0) continue;
      const dx = x - ((w.entranceCellX[e] as number) * CELL + CELL / 2);
      const d = dx * dx + y * y;
      if (best < 0 || d < bestD) {
        best = e;
        bestD = d;
      }
    }
    if (best < 0) return false;
    c.layer[i] = 0;
    c.posX[i] = w.entranceX[best] as number;
    c.posY[i] = w.entranceY[best] as number;
    c.homeX[i] = 0;
    c.homeY[i] = 0;
    return true;
  }

  // ---- swept movement (ADR-006 section 6.1) ----

  /**
   * Move through the section's cells. `p = [x0, y0, x1, y1, heading]` (pu): the step from
   * `(x0, y0)` to `(x1, y1)` walks the cells the segment crosses (integer DDA). At the first
   * solid cell the ant stops at the edge of the last air cell, the heading reflects on the
   * blocked axis, and the motion along the other axis goes on from there (both axes reflect at a
   * corner). The result is written to `p[2..4]`. An ant that starts in a solid cell may leave it.
   * No allocation.
   */
  sweep(nest: number, p: Int32Array): void {
    let x0 = p[0] as number;
    let y0 = p[1] as number;
    let x1 = p[2] as number;
    let y1 = p[3] as number;
    if (x0 >> CELL_SHIFT === x1 >> CELL_SHIFT && y0 >> CELL_SHIFT === y1 >> CELL_SHIFT) return;
    let h = p[4] as number;
    const s = this.soil;
    const plane = s.soil(nest);
    const stride = s.stride;
    const sw = this.sectionW[nest] as number;
    const sd = this.sectionD[nest] as number;
    // x >> 8 floors, so negative positions land in cell -1 (solid by the bounds test)
    for (let pass = 0; pass < 3; pass++) {
      let cx = x0 >> CELL_SHIFT;
      let cy = y0 >> CELL_SHIFT;
      const tx = x1 >> CELL_SHIFT;
      const ty = y1 >> CELL_SHIFT;
      if (cx === tx && cy === ty) break;
      const startIn = cx >= 0 && cy >= 0 && cx < sw && cy < sd;
      if (startIn && plane[(cy + SOIL_HEADROOM) * stride + cx] !== 0) break; // buried: free move
      if (!startIn) break;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const ax = dx < 0 ? -dx : dx;
      const ay = dy < 0 ? -dy : dy;
      const stepX = dx > 0 ? 1 : -1;
      const stepY = dy > 0 ? 1 : -1;
      // pu to travel until the segment is in the next cell of each axis
      let nx = stepX > 0 ? ((cx + 1) << CELL_SHIFT) - x0 : x0 - (cx << CELL_SHIFT) + 1;
      let ny = stepY > 0 ? ((cy + 1) << CELL_SHIFT) - y0 : y0 - (cy << CELL_SHIFT) + 1;
      let blocked = 0; // 1 x, 2 y
      let bx = 0;
      let by = 0;
      while (cx !== tx || cy !== ty) {
        const moveX = cx !== tx && (cy === ty || nx * ay <= ny * ax);
        if (moveX) {
          const ncx = cx + stepX;
          if (ncx < 0 || ncx >= sw || plane[(cy + SOIL_HEADROOM) * stride + ncx] !== 0) {
            blocked = 1;
            bx = stepX > 0 ? (cx << CELL_SHIFT) + (CELL - 1) : cx << CELL_SHIFT;
            // y where the segment reaches the wall (still inside cell cy: x is crossed first)
            by =
              y0 +
              (ax === 0
                ? 0
                : Math.trunc(
                    (dy * (stepX > 0 ? ((cx + 1) << CELL_SHIFT) - x0 : x0 - (cx << CELL_SHIFT))) /
                      ax,
                  ));
            const lo = cy << CELL_SHIFT;
            by = by < lo ? lo : by > lo + CELL - 1 ? lo + CELL - 1 : by;
            break;
          }
          cx = ncx;
          nx += CELL;
        } else {
          const ncy = cy + stepY;
          if (ncy < 0 || ncy >= sd || plane[(ncy + SOIL_HEADROOM) * stride + cx] !== 0) {
            blocked = 2;
            by = stepY > 0 ? (cy << CELL_SHIFT) + (CELL - 1) : cy << CELL_SHIFT;
            bx =
              x0 +
              (ay === 0
                ? 0
                : Math.trunc(
                    (dx * (stepY > 0 ? ((cy + 1) << CELL_SHIFT) - y0 : y0 - (cy << CELL_SHIFT))) /
                      ay,
                  ));
            const lo = cx << CELL_SHIFT;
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
        x1 = bx; // the remaining motion is along y from the wall
      } else {
        h = (65_536 - h) & 0xffff;
        x0 = bx;
        y0 = by;
        y1 = by; // the remaining motion is along x from the floor or ceiling
      }
    }
    p[2] = x1;
    p[3] = y1;
    p[4] = h;
  }

  /** Scratch `[x0, y0, x1, y1, heading]` for callers of `sweep` that have no buffer of their own. */
  get sweepBuffer(): Int32Array {
    return this.#sw;
  }
}

/**
 * Carve a legacy chamber into the soil section of the next nest row (ADR-006 section 4.3): the
 * whole section is TOPSOIL, the chamber rectangle (top edge at the ground line, left edge at the
 * section's left edge, so the chamber frame equals the M1 frame) is AIR, each zone rectangle is
 * painted as its tag by cell centres, and the portal cell is entrance 0 of the nest. The
 * world's entrance `def.entrance` (its surface point) must exist. Returns the nest row.
 */
export function addLegacyNest(t: NestTable, def: LegacyNestDef): number {
  const w = t.world;
  if (
    !Number.isInteger(def.widthPu) ||
    !Number.isInteger(def.heightPu) ||
    def.widthPu < 1 ||
    def.heightPu < 1
  )
    throw new Error('chamber size must be positive integers (pu)');
  if (!Number.isInteger(def.portalXPu) || def.portalXPu < 0 || def.portalXPu >= def.widthPu)
    throw new Error('portal must lie on the top edge of the chamber');
  if (!Number.isInteger(def.entrance) || def.entrance < 0 || def.entrance >= w.entranceCount)
    throw new Error(`entrance ${def.entrance} does not exist`);
  if (def.zones.length > NEST_ZONES) throw new Error(`at most ${NEST_ZONES} zones per nest`);
  for (let a = 0; a < def.zones.length; a++) {
    const z = def.zones[a] as LegacyZoneDef;
    if (!ZONE_KINDS.has(z.kind)) throw new Error(`zone kind ${z.kind} is not a chamber zone`);
    if (z.x0 >= z.x1 || z.y0 >= z.y1) throw new Error('zone rectangle is empty');
    if (z.x0 < 0 || z.y0 < 0 || z.x1 > def.widthPu || z.y1 > def.heightPu)
      throw new Error('zone must lie inside the chamber');
    for (let b = 0; b < a; b++) {
      const o = def.zones[b] as LegacyZoneDef;
      if (z.x0 < o.x1 && o.x0 < z.x1 && z.y0 < o.y1 && o.y0 < z.y1)
        throw new Error(`zones ${b} and ${a} overlap`);
    }
  }
  const { w: sw, d: sd } = legacySection(def.widthPu, def.heightPu);
  const row = t.count;
  const nest = t.add({
    colony: def.colony,
    active: true,
    sectionW: sw,
    sectionD: sd,
    anchorXPu: (w.entranceX[def.entrance] as number) - def.portalXPu,
    anchorYPu: w.entranceY[def.entrance] as number,
    axisBam: 0,
    middenXPu: (w.entranceX[def.entrance] as number) + def.middenOffsetXPu,
    middenYPu: (w.entranceY[def.entrance] as number) + def.middenOffsetYPu,
  });
  const s = t.soil;
  s.beginSection(row, sw, sd);
  s.fillMaterial(row, Material.TOPSOIL);
  const cw = Math.ceil(def.widthPu / CELL);
  const ch = Math.ceil(def.heightPu / CELL);
  s.carve(row, 0, 0, cw, ch, 0);
  // zones by cell centre, the first zone wins (as the M1 grid did)
  for (let cy = 0; cy < ch; cy++)
    for (let cx = 0; cx < cw; cx++) {
      const px = cx * CELL + CELL / 2;
      const py = cy * CELL + CELL / 2;
      for (let z = 0; z < def.zones.length; z++) {
        const zd = def.zones[z] as LegacyZoneDef;
        if (px >= zd.x0 && px < zd.x1 && py >= zd.y0 && py < zd.y1) {
          s.paintTag(row, cx, cy, 1, 1, zd.kind);
          break;
        }
      }
    }
  t.widthPu[nest] = def.widthPu;
  t.heightPu[nest] = def.heightPu;
  t.zoneCount[nest] = def.zones.length;
  for (let z = 0; z < def.zones.length; z++) {
    const zd = def.zones[z] as LegacyZoneDef;
    const at = nest * NEST_ZONES + z;
    t.zoneKind[at] = zd.kind;
    t.zoneX0[at] = zd.x0;
    t.zoneY0[at] = zd.y0;
    t.zoneX1[at] = zd.x1;
    t.zoneY1[at] = zd.y1;
  }
  t.linkEntrance(
    nest,
    def.entrance,
    Math.floor(def.portalXPu / CELL),
    EntranceFlag.OPEN | EntranceFlag.MAIN,
  );
  t.rebuildDerived(nest);
  return nest;
}

/** Hash and save section NESTS (tag 6): the rows' scalars, entrance lists, counters and stores. */
export function nestsSection(t: NestTable): StateSection {
  return {
    tag: HashTag.NESTS,
    version: 2,
    wordCount: () => 1 + t.count * NEST_HASH_WORDS,
    write(h: WordSink) {
      h.word(t.count);
      for (let n = 0; n < t.count; n++) {
        h.word(t.layer[n] as number);
        h.word(t.colony[n] as number);
        h.word(t.active[n] as number);
        h.word(t.foundedTick[n] as number);
        h.word(t.state[n] as number);
        h.word(t.sectionW[n] as number);
        h.word(t.sectionD[n] as number);
        h.word(t.anchorX[n] as number);
        h.word(t.anchorY[n] as number);
        h.word(t.axis[n] as number);
        h.word(t.groundwaterY[n] as number);
        for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++)
          h.word(t.entranceList[n * MAX_ENTRANCES_PER_NEST + k] as number);
        h.word(t.cellsDug[n] as number);
        h.word(t.grainsToMound[n] as number);
        h.word(t.collapses[n] as number);
        h.word(t.cellsCollapsed[n] as number);
        h.word(t.middenX[n] as number);
        h.word(t.middenY[n] as number);
        amount64Words(h, t.storeSugar[n] as number);
        amount64Words(h, t.storePrey[n] as number);
      }
    },
    read(src: WordSource) {
      t.count = src.word();
      for (let n = 0; n < t.count; n++) {
        t.layer[n] = src.word();
        t.colony[n] = src.word();
        t.active[n] = src.word();
        t.foundedTick[n] = src.word();
        t.state[n] = src.word();
        t.sectionW[n] = src.word();
        t.sectionD[n] = src.word();
        t.anchorX[n] = src.word() | 0;
        t.anchorY[n] = src.word() | 0;
        t.axis[n] = src.word();
        t.groundwaterY[n] = src.word() | 0;
        for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++)
          t.entranceList[n * MAX_ENTRANCES_PER_NEST + k] = src.word();
        t.cellsDug[n] = src.word();
        t.grainsToMound[n] = src.word();
        t.collapses[n] = src.word();
        t.cellsCollapsed[n] = src.word();
        t.middenX[n] = src.word() | 0;
        t.middenY[n] = src.word() | 0;
        t.storeSugar[n] = amount64Read(src);
        t.storePrey[n] = amount64Read(src);
        t.syncMain(n);
      }
    },
  };
}
