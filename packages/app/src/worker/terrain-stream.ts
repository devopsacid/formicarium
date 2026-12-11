import {
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  TERRAIN_OBJECT_WORDS,
  biomeIndexOf,
  encodeTerrain,
  encodeWater,
  splitTerrainChunks,
  terrainChunkGrid,
  type TerrainChunkInput,
  type TerrainObject,
} from '@formicarium/protocol';

/**
 * The read-only terrain a backend exposes to the stream (ADR-012 section 5). Structurally the
 * sim's `TerrainView`, so the worker never needs the sim's types; the stub backend implements it
 * too. Planes are world-size (`tw * th`) for height and feature and `ew * eh` for water.
 */
export interface TerrainSource {
  readonly biomeId: string;
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  readonly eh: number;
  readonly heightHq: Uint16Array;
  readonly feature: Uint8Array;
  readonly waterHq: Uint16Array;
  /** `TERRAIN_OBJECT_WORDS` words each: kind, x, y, x2, y2, radiusPu, heightHq, variant. */
  readonly objects: Int32Array;
  readonly objectCount: number;
  readonly digestA: number;
  readonly digestB: number;
  readonly wetCellCount: number;
  /** Bumped whenever the water plane changed. */
  readonly generation: number;
}

/** Water goes out at most at 2 Hz (ADR-012 section 5). */
export const WATER_MIN_INTERVAL_MS = 500;

/**
 * Host side of terrain streaming. Owns the water cadence and the scratch chunk planes of the
 * encoder; never writes to the sim, and skipping a send changes nothing in the sim (ADR-004 1).
 * The static planes are sent in full by `terrainParts` (after `world`, and again after `loaded`),
 * the water plane by `pollWater` (once after each terrain send, then on change, at most 2 Hz).
 */
export class TerrainStreamer {
  /** `generation` of the last water send; -1 forces the next poll to send. */
  private sentGeneration = -1;
  private nextWaterAt = 0;
  private readonly scratch: TerrainChunkInput[] = [];

  constructor(private readonly waterMinMs: number = WATER_MIN_INTERVAL_MS) {}

  /** All parts of one full send, in order (chunks of at most 64 per part, objects in the last). */
  terrainParts(src: TerrainSource): ArrayBuffer[] {
    const biomeIndex = biomeIndexOf(src.biomeId);
    if (biomeIndex < 0) throw new Error(`terrain: unknown biome ${src.biomeId}`);
    const grid = terrainChunkGrid(src.tw, src.th);
    const total = grid.chunksX * grid.chunksY;
    const spans = splitTerrainChunks(total);
    const objects: TerrainObject[] = [];
    for (let i = 0; i < src.objectCount; i++) {
      const o = i * TERRAIN_OBJECT_WORDS;
      const w = src.objects;
      objects.push({
        kind: w[o] as number,
        x: w[o + 1] as number,
        y: w[o + 2] as number,
        x2: w[o + 3] as number,
        y2: w[o + 4] as number,
        radiusPu: w[o + 5] as number,
        heightHq: w[o + 6] as number,
        variant: w[o + 7] as number,
      });
    }
    const out: ArrayBuffer[] = [];
    spans.forEach((span, partIndex) => {
      const chunks: TerrainChunkInput[] = [];
      for (let k = 0; k < span.count; k++) {
        const idx = span.first + k;
        const chunk = this.chunk(k);
        this.fill(src, idx % grid.chunksX, Math.floor(idx / grid.chunksX), chunk);
        chunks.push(chunk);
      }
      out.push(
        encodeTerrain({
          biomeIndex,
          tw: src.tw,
          th: src.th,
          ew: src.ew,
          eh: src.eh,
          digestA: src.digestA,
          digestB: src.digestB,
          partIndex,
          partCount: spans.length,
          chunks,
          objects: partIndex === spans.length - 1 ? objects : [],
        }),
      );
    });
    // the page replaces its terrain on part 0: send the water again right after
    this.sentGeneration = -1;
    this.nextWaterAt = 0;
    return out;
  }

  /**
   * The next `water` buffer if one is due: the plane changed since the last send and at least
   * `waterMinMs` passed, or a terrain send just went out. Null otherwise.
   */
  pollWater(nowMs: number, src: TerrainSource): ArrayBuffer | null {
    if (src.generation === this.sentGeneration || nowMs < this.nextWaterAt) return null;
    this.sentGeneration = src.generation;
    this.nextWaterAt = nowMs + this.waterMinMs;
    return encodeWater({
      ew: src.ew,
      eh: src.eh,
      wetCellCount: src.wetCellCount,
      depthHq: src.waterHq,
    });
  }

  private chunk(k: number): TerrainChunkInput {
    let c = this.scratch[k];
    if (c === undefined) {
      c = {
        cx: 0,
        cy: 0,
        height: new Uint16Array(TERRAIN_CHUNK_AREA),
        feature: new Uint8Array(TERRAIN_CHUNK_AREA),
      };
      this.scratch[k] = c;
    }
    return c;
  }

  /** Copy chunk (cx, cy) out of the world planes; cells beyond the edge are 0. */
  private fill(src: TerrainSource, cx: number, cy: number, c: TerrainChunkInput): void {
    c.cx = cx;
    c.cy = cy;
    c.height.fill(0);
    c.feature.fill(0);
    const x0 = cx * TERRAIN_CHUNK_CELLS;
    const y0 = cy * TERRAIN_CHUNK_CELLS;
    const w = Math.min(TERRAIN_CHUNK_CELLS, src.tw - x0);
    const h = Math.min(TERRAIN_CHUNK_CELLS, src.th - y0);
    for (let y = 0; y < h; y++) {
      const from = (y0 + y) * src.tw + x0;
      c.height.set(src.heightHq.subarray(from, from + w), y * TERRAIN_CHUNK_CELLS);
      c.feature.set(src.feature.subarray(from, from + w), y * TERRAIN_CHUNK_CELLS);
    }
  }
}
