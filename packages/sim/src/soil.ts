/**
 * The soil grid (ADR-006 sections 3 and 12): one dense cross-section of 1 cm cells per nest row,
 * two byte planes per cell, all allocated at load for every row the scenario may use so founding
 * and budding never allocate in the tick.
 *
 * - `soil` plane: material id in bits 7..4, grains left in bits 3..0 (0..8). AIR is 0.
 * - `mark` plane: tag (zone kind) in bits 7..4, `Mark` bits in 3..0.
 *
 * Plane index of cell `(cx, cy)` is `(cy + SOIL_HEADROOM) * stride + cx`; `cy` runs from
 * `-SOIL_HEADROOM` (mound headroom above the ground line) to `depth - 1`. Everything outside the
 * logical section (padding up to the 64-cell allocation) is BEDROCK. Dirty bits per 64 x 64
 * chunk drive streaming and the renderer; they are derived and neither hashed nor saved.
 *
 * The planes are state (hash section SOIL, tag 11). Everything computed from them (rooms, tag
 * boxes, distance fields, climate) is derived, rebuilt by the topology commit (ADR-006 section 12).
 */
import { HashTag, type StateSection } from './sim.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import type { RuntimeSoil } from './runtime/scenario.ts';

/** Rows of mound headroom above the ground line. */
export const SOIL_HEADROOM = 32;
/** Chunk edge in cells. */
export const SOIL_CHUNK_CELLS = 64;
export const MAX_SECTION_W = 512;
export const MAX_SECTION_D = 200;
/** Grains in a whole cell (spec section 5). */
export const GRAINS_PER_CELL = 8;

/** Material ids (ADR-006 section 3.1; fixed forever). */
export const Material = {
  AIR: 0,
  TOPSOIL: 1,
  CLAY: 2,
  SAND: 3,
  LOOSE: 4,
  ROOT: 5,
  STONE: 6,
  WOOD: 7,
  BEDROCK: 8,
} as const;

/** `mark` plane bits 3..0. */
export const Mark = { DIG: 1, FILL: 2, WET: 4 } as const;

export const soilByte = (material: number, grains: number): number => (material << 4) | grains;
export const materialOf = (b: number): number => b >> 4;
export const grainsOf = (b: number): number => b & 15;
export const markByte = (tag: number, bits: number): number => (tag << 4) | bits;
export const tagOf = (m: number): number => m >> 4;

/** Material ids of a legacy band's four cumulative weights. */
const LEGACY_BAND_IDS: readonly number[] = [1, 2, 3, 4];
const BEDROCK_BYTE = soilByte(Material.BEDROCK, GRAINS_PER_CELL);
const ceil64 = (n: number): number => (n + 63) & ~63;
/** Draw `n`-way from a uint32 (`u * n` stays below 2^53). */
const scale32 = (u: number, n: number): number => Math.floor((u * n) / 4_294_967_296);

/** Entity-id offsets of the generator's draws (ADR-006 section 3.3: entity = row * 65,536 + k). */
const GEN_BAND_ROW = 0x8000; // + cy; draw j = cx
const GEN_STONE = 0x9000; // + stone index; draws 0 x, 1 y, 2 radius
const GEN_ROOT = 0xa000; // + root index; draws 0 x, 1 length, then 2.. the sideways steps

export class SoilGrid {
  /** Nest rows allocated. */
  readonly rows: number;
  /** Largest logical section the rows can hold, cells. */
  readonly maxW: number;
  readonly maxD: number;
  /** Plane row length (the allocated width, a multiple of 64). */
  readonly stride: number;
  /** Plane rows including the headroom (a multiple of 64). */
  readonly rowsAllocated: number;
  readonly chunksAcross: number;
  readonly chunksDown: number;

  readonly #soil: Uint8Array[] = [];
  readonly #mark: Uint8Array[] = [];
  readonly #soil32: Uint32Array[] = [];
  readonly #mark32: Uint32Array[] = [];
  readonly #dirty: Uint8Array[] = [];
  readonly #dirtyCount: Int32Array;
  readonly #w: Int32Array;
  readonly #d: Int32Array;
  readonly #filled: Uint8Array;
  readonly #topology: Uint8Array;
  readonly #consumers: ((row: number) => void)[] = [];

  constructor(rows: number, maxW: number, maxD: number) {
    if (!Number.isInteger(rows) || rows < 0 || rows > 16)
      throw new Error(`soil rows must be 0..16, got ${rows}`);
    if (maxW < 1 || maxW > MAX_SECTION_W || maxD < 1 || maxD > MAX_SECTION_D)
      throw new Error(`section ${maxW} x ${maxD} cm is outside 1..512 x 1..200`);
    this.rows = rows;
    this.maxW = maxW;
    this.maxD = maxD;
    this.stride = ceil64(maxW);
    this.rowsAllocated = ceil64(SOIL_HEADROOM + maxD);
    this.chunksAcross = this.stride / SOIL_CHUNK_CELLS;
    this.chunksDown = this.rowsAllocated / SOIL_CHUNK_CELLS;
    const size = this.stride * this.rowsAllocated;
    for (let r = 0; r < rows; r++) {
      const s = new Uint8Array(size);
      const m = new Uint8Array(size);
      this.#soil.push(s);
      this.#mark.push(m);
      this.#soil32.push(new Uint32Array(s.buffer));
      this.#mark32.push(new Uint32Array(m.buffer));
      this.#dirty.push(new Uint8Array(this.chunksAcross * this.chunksDown));
    }
    this.#dirtyCount = new Int32Array(rows);
    this.#w = new Int32Array(rows);
    this.#d = new Int32Array(rows);
    this.#filled = new Uint8Array(rows);
    this.#topology = new Uint8Array(rows);
  }

  soil(row: number): Uint8Array {
    return this.#soil[row] as Uint8Array;
  }
  mark(row: number): Uint8Array {
    return this.#mark[row] as Uint8Array;
  }
  width(row: number): number {
    return this.#w[row] as number;
  }
  depth(row: number): number {
    return this.#d[row] as number;
  }
  isFilled(row: number): boolean {
    return this.#filled[row] === 1;
  }

  index(cx: number, cy: number): number {
    return (cy + SOIL_HEADROOM) * this.stride + cx;
  }

  getSoil(row: number, cx: number, cy: number): number {
    return (this.#soil[row] as Uint8Array)[(cy + SOIL_HEADROOM) * this.stride + cx] as number;
  }
  getMark(row: number, cx: number, cy: number): number {
    return (this.#mark[row] as Uint8Array)[(cy + SOIL_HEADROOM) * this.stride + cx] as number;
  }

  /** Write a cell of the soil plane: marks its chunk dirty and the row for a topology commit. */
  setSoil(row: number, cx: number, cy: number, value: number): void {
    (this.#soil[row] as Uint8Array)[(cy + SOIL_HEADROOM) * this.stride + cx] = value;
    this.#touch(row, cx, cy);
  }
  setMark(row: number, cx: number, cy: number, value: number): void {
    (this.#mark[row] as Uint8Array)[(cy + SOIL_HEADROOM) * this.stride + cx] = value;
    this.#touch(row, cx, cy);
  }

  /** True for an air cell in the soil rows of the logical section (the only cells ants stand in). */
  passable(row: number, cx: number, cy: number): boolean {
    return (
      cx >= 0 &&
      cy >= 0 &&
      cx < (this.#w[row] as number) &&
      cy < (this.#d[row] as number) &&
      (this.#soil[row] as Uint8Array)[(cy + SOIL_HEADROOM) * this.stride + cx] === 0
    );
  }

  #touch(row: number, cx: number, cy: number): void {
    const chunk = ((cy + SOIL_HEADROOM) >> 6) * this.chunksAcross + (cx >> 6);
    const dirty = this.#dirty[row] as Uint8Array;
    if (dirty[chunk] === 0) {
      dirty[chunk] = 1;
      this.#dirtyCount[row] = (this.#dirtyCount[row] as number) + 1;
    }
    this.#topology[row] = 1;
  }

  #touchAll(row: number): void {
    (this.#dirty[row] as Uint8Array).fill(1);
    this.#dirtyCount[row] = this.chunksAcross * this.chunksDown;
    this.#topology[row] = 1;
  }

  anyDirty(row: number): boolean {
    return (this.#dirtyCount[row] as number) > 0;
  }
  /** Chunk `(chunkX, chunkY)`; `chunkY` counts from the top of the headroom. */
  chunkDirty(row: number, chunkX: number, chunkY: number): boolean {
    return (this.#dirty[row] as Uint8Array)[chunkY * this.chunksAcross + chunkX] === 1;
  }
  clearDirty(row: number): void {
    (this.#dirty[row] as Uint8Array).fill(0);
    this.#dirtyCount[row] = 0;
  }

  /**
   * Start a section in a row: the whole allocation becomes BEDROCK, the headroom and the soil
   * rows of the logical `w x d` section AIR. Fill it with `fillMaterial`, `generate` or `carve`.
   */
  beginSection(row: number, w: number, d: number): void {
    if (!Number.isInteger(row) || row < 0 || row >= this.rows)
      throw new Error(`soil row ${row} is not allocated (${this.rows} rows)`);
    if (w < 1 || d < 1 || w > this.maxW || d > this.maxD)
      throw new Error(
        `section ${w} x ${d} is larger than the allocation ${this.maxW} x ${this.maxD}`,
      );
    const s = this.#soil[row] as Uint8Array;
    s.fill(BEDROCK_BYTE);
    (this.#mark[row] as Uint8Array).fill(0);
    const stride = this.stride;
    for (let cy = -SOIL_HEADROOM; cy < d; cy++) {
      const at = (cy + SOIL_HEADROOM) * stride;
      s.fill(0, at, at + w);
    }
    this.#w[row] = w;
    this.#d[row] = d;
    this.#filled[row] = 1;
    this.#touchAll(row);
  }

  /** Every soil cell of the section becomes `material` with a whole cell of grains. */
  fillMaterial(row: number, material: number): void {
    const s = this.#soil[row] as Uint8Array;
    const w = this.#w[row] as number;
    const v = soilByte(material, GRAINS_PER_CELL);
    for (let cy = 0, d = this.#d[row] as number; cy < d; cy++) {
      const at = (cy + SOIL_HEADROOM) * this.stride;
      s.fill(v, at, at + w);
    }
    this.#touchAll(row);
  }

  /** Excavate the rectangle `[x, x + w) x [y, y + h)` to AIR and paint it with `tag`. */
  carve(row: number, x: number, y: number, w: number, h: number, tag: number): void {
    const s = this.#soil[row] as Uint8Array;
    const m = this.#mark[row] as Uint8Array;
    const mv = markByte(tag, 0);
    for (let cy = y; cy < y + h; cy++)
      for (let cx = x; cx < x + w; cx++) {
        const at = (cy + SOIL_HEADROOM) * this.stride + cx;
        s[at] = 0;
        m[at] = mv;
      }
    this.#touchAll(row);
  }

  /** Paint `tag` on the air cells of a rectangle (keeps the mark bits). */
  paintTag(row: number, x: number, y: number, w: number, h: number, tag: number): void {
    const s = this.#soil[row] as Uint8Array;
    const m = this.#mark[row] as Uint8Array;
    for (let cy = y; cy < y + h; cy++)
      for (let cx = x; cx < x + w; cx++) {
        const at = (cy + SOIL_HEADROOM) * this.stride + cx;
        if (s[at] === 0) m[at] = ((m[at] as number) & 15) | (tag << 4);
      }
    this.#touchAll(row);
  }

  /**
   * Fill a new section from the scenario's soil block (ADR-006 section 3.3): material draws by
   * depth band row by row, then stones, then roots. Draws are `rand(seed, WORLDGEN, 0,
   * row * 65,536 + k, j)`; integer maths only; writes into the preallocated planes.
   */
  generate(row: number, w: number, d: number, soil: RuntimeSoil, seed: number): void {
    this.beginSection(row, w, d);
    const s = this.#soil[row] as Uint8Array;
    const key = systemKey(SystemId.WORLDGEN, 0);
    const base = row * 65_536;
    const stride = this.stride;
    const bands = soil.bands;
    for (let cy = 0; cy < d; cy++) {
      let b = 0;
      while (b < bands.length - 1 && cy >= (bands[b] as { toDepth: number }).toDepth) b++;
      const band = bands[b] as { cumQ16: number[]; ids?: number[] };
      const cum = band.cumQ16;
      const ids = band.ids ?? LEGACY_BAND_IDS;
      const last = cum.length - 1;
      const at = (cy + SOIL_HEADROOM) * stride;
      for (let cx = 0; cx < w; cx++) {
        const u = rand(seed, key, 0, base + GEN_BAND_ROW + cy, cx) >>> 16;
        let k = 0;
        while (k < last && u >= (cum[k] as number)) k++;
        s[at + cx] = soilByte(ids[k] as number, GRAINS_PER_CELL);
      }
    }
    const rMin = Math.round(soil.stoneRadiusMinPu / 256);
    const rMax = Math.max(rMin, Math.round(soil.stoneRadiusMaxPu / 256));
    for (let k = 0; k < soil.stoneCount; k++) {
      const cx = scale32(rand(seed, key, 0, base + GEN_STONE + k, 0), w);
      const cy = scale32(rand(seed, key, 0, base + GEN_STONE + k, 1), d);
      const r = rMin + scale32(rand(seed, key, 0, base + GEN_STONE + k, 2), rMax - rMin + 1);
      for (let y = cy - r; y <= cy + r; y++) {
        if (y < 0 || y >= d) continue;
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || x >= w) continue;
          if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r)
            s[(y + SOIL_HEADROOM) * stride + x] = soilByte(Material.STONE, GRAINS_PER_CELL);
        }
      }
    }
    const span = soil.rootLengthMax - soil.rootLengthMin + 1;
    for (let k = 0; k < soil.rootCount; k++) {
      let cx = scale32(rand(seed, key, 0, base + GEN_ROOT + k, 0), w);
      const len = soil.rootLengthMin + scale32(rand(seed, key, 0, base + GEN_ROOT + k, 1), span);
      const end = Math.min(len, soil.rootMaxDepth, d);
      for (let cy = 0; cy < end; cy++) {
        s[(cy + SOIL_HEADROOM) * stride + cx] = soilByte(Material.ROOT, GRAINS_PER_CELL);
        const step = scale32(rand(seed, key, 0, base + GEN_ROOT + k, 2 + cy), 3) - 1;
        cx += step;
        cx = cx < 0 ? 0 : cx >= w ? w - 1 : cx;
      }
    }
    this.#touchAll(row);
  }

  /** Grains in the logical section of a row, headroom included, bedrock padding excluded. */
  totalGrains(row: number): number {
    const s = this.#soil[row] as Uint8Array;
    const w = this.#w[row] as number;
    let sum = 0;
    for (let cy = -SOIL_HEADROOM, d = this.#d[row] as number; cy < d; cy++) {
      const at = (cy + SOIL_HEADROOM) * this.stride;
      for (let cx = 0; cx < w; cx++) sum += (s[at + cx] as number) & 15;
    }
    return sum;
  }

  // ---- topology commit (ADR-006 section 12) ----

  /** Register a consumer run for each row with a plane change, in registration order. */
  onTopologyCommit(consumer: (row: number) => void): void {
    this.#consumers.push(consumer);
  }

  /** True while some row has plane changes that no commit has processed. */
  get topologyPending(): boolean {
    for (let r = 0; r < this.rows; r++) if (this.#topology[r] === 1) return true;
    return false;
  }

  /**
   * One topology commit per changed row, ascending: run every consumer, then clear the flag.
   * Callers run it at the end of the phase that changed planes, so nothing derived lags the
   * planes across a tick boundary. Consumers may change planes (a flag set again is picked up by
   * the next commit).
   */
  commitTopology(): void {
    for (let r = 0; r < this.rows; r++) {
      if (this.#topology[r] !== 1) continue;
      this.#topology[r] = 0;
      for (let c = 0; c < this.#consumers.length; c++)
        (this.#consumers[c] as (row: number) => void)(r);
    }
  }

  /** Rebuild every derived structure of every filled row (after a load). */
  restoreDerived(): void {
    for (let r = 0; r < this.rows; r++) if (this.#filled[r] === 1) this.#touchAll(r);
    this.commitTopology();
  }

  /** @internal Forget every section (a load starts from nothing). */
  clearSections(): void {
    for (let r = 0; r < this.rows; r++) {
      this.#filled[r] = 0;
      this.#w[r] = 0;
      this.#d[r] = 0;
      (this.#soil[r] as Uint8Array).fill(BEDROCK_BYTE);
      (this.#mark[r] as Uint8Array).fill(0);
    }
  }

  /** @internal Section state for the SOIL hash section and its `read`. */
  restoreSection(row: number, w: number, d: number): void {
    this.#w[row] = w;
    this.#d[row] = d;
    this.#filled[row] = 1;
    this.#touchAll(row);
  }
  /** @internal */
  u32(row: number, plane: 'soil' | 'mark'): Uint32Array {
    return plane === 'soil'
      ? (this.#soil32[row] as Uint32Array)
      : (this.#mark32[row] as Uint32Array);
  }
  /** @internal Bytes hashed per plane: the headroom and soil rows at the full allocated stride. */
  hashedBytes(row: number): number {
    return (SOIL_HEADROOM + (this.#d[row] as number)) * this.stride;
  }
}

/**
 * Hash and save section SOIL (tag 11): the number of filled rows, then per filled row ascending
 * the row, W and D and the `soil` and `mark` bytes of the headroom and soil rows. Whole allocated
 * rows are written (the padding columns are constant BEDROCK and 0), which equals the ADR's
 * `columns 0..W-1` as state.
 */
export function soilSection(g: SoilGrid): StateSection {
  return {
    tag: HashTag.SOIL,
    version: 1,
    wordCount() {
      let n = 1;
      for (let r = 0; r < g.rows; r++)
        if (g.isFilled(r)) n += 3 + 2 * ((g.hashedBytes(r) + 3) >> 2);
      return n;
    },
    write(h) {
      let filled = 0;
      for (let r = 0; r < g.rows; r++) if (g.isFilled(r)) filled++;
      h.word(filled);
      for (let r = 0; r < g.rows; r++) {
        if (!g.isFilled(r)) continue;
        h.word(r);
        h.word(g.width(r));
        h.word(g.depth(r));
        const bytes = g.hashedBytes(r);
        h.bytes(g.u32(r, 'soil'), g.soil(r), 0, bytes);
        h.bytes(g.u32(r, 'mark'), g.mark(r), 0, bytes);
      }
    },
    read(src) {
      g.clearSections();
      for (let k = 0, n = src.word(); k < n; k++) {
        const r = src.word();
        const w = src.word();
        const d = src.word();
        g.restoreSection(r, w, d);
        const bytes = g.hashedBytes(r);
        src.bytes(g.soil(r), 0, bytes);
        src.bytes(g.mark(r), 0, bytes);
      }
    },
  };
}
