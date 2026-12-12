/**
 * Client-side terrain state of the 2D renderer (ADR-012 section 4.2, lane R2D-TER): the world
 * height and feature planes and the object list merged from `terrain` parts, the water plane of
 * the last `water` message, and one RGBA buffer per 64 x 64 chunk. A message only marks the
 * chunks whose data changed (and the neighbours their hillshade reads); `flush` rebuilds the
 * dirty chunks, a few per frame, into their buffers. No Pixi, and nothing is allocated after a
 * chunk's first build.
 */
import {
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  applyTerrain,
  createTerrainMirror,
  terrainChunkGrid,
  type TerrainMirror,
  type TerrainObject,
  type TerrainReader,
  type WaterMessage,
} from '@formicarium/protocol';
import { buildTerrainChunkRgba } from './terrain-colors.ts';
import { currentCanvasTheme } from './canvas-theme.ts';
import type { CanvasTheme } from './tokens.ts';

/** Called by `flush` for each rebuilt chunk. */
export type ChunkSink = (cx: number, cy: number, rgba: Uint8Array) => void;

/** One terrain cell is 2 cm square (ADR-012 section 2). */
export const TERRAIN_CELL_CM = 2;

/**
 * Read-only view of the store's merged planes (no copy): treat the arrays as read-only. They are
 * rewritten in place by a later send of the same shape; a send of another shape or biome gives
 * new arrays (and a new view object).
 */
export interface TerrainPlanesView {
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  readonly eh: number;
  /** Ground height of every terrain cell in 1/4 mm (`hq`), row-major. */
  readonly heightHq: Uint16Array;
  /** Surface feature kind of every terrain cell. */
  readonly feature: Uint8Array;
  /** The sim's `groundHq`: rounded mean height of each environment cell's cells. */
  readonly groundHq: Uint16Array;
}

/** What is under a ground point: the surface kind and the water depth over it. */
export interface SurfaceInfo {
  tx: number;
  ty: number;
  feature: number;
  /** Water over the cell in hq, 0 when dry. */
  depthHq: number;
}

export interface TerrainInfo {
  biomeIndex: number;
  tw: number;
  th: number;
  chunks: number;
  dirty: number;
  objects: number;
  wetCells: number;
  revision: number;
}

export class TerrainStore {
  private mirror: TerrainMirror | null = null;
  private chunksX = 0;
  private chunksY = 0;
  private dirty = new Uint8Array(0);
  private dirtyCount = 0;
  private scan = 0;
  private buffers: (Uint8Array | undefined)[] = [];
  private water: Uint16Array | null = null;
  /** Mean height of the 64 cells of each environment cell (the sim's `groundHq`). */
  private ground: Uint16Array | null = null;
  private view: TerrainPlanesView | null = null;
  /** The latest `water` message that arrived before its terrain. */
  private pending: WaterMessage | null = null;
  private wet = 0;
  private theme: CanvasTheme;
  /** Bumped by every message that changed something. */
  revision = 0;

  constructor(theme: CanvasTheme = currentCanvasTheme()) {
    this.theme = theme;
  }

  get ready(): boolean {
    return this.mirror?.complete === true;
  }

  get objects(): readonly TerrainObject[] {
    return this.mirror?.objects ?? [];
  }

  get size(): { tw: number; th: number; ew: number; eh: number } | null {
    const m = this.mirror;
    return m === null ? null : { tw: m.tw, th: m.th, ew: m.ew, eh: m.eh };
  }

  get info(): TerrainInfo | null {
    const m = this.mirror;
    if (m === null) return null;
    return {
      biomeIndex: m.biomeIndex,
      tw: m.tw,
      th: m.th,
      chunks: this.chunksX * this.chunksY,
      dirty: this.dirtyCount,
      objects: m.objects.length,
      wetCells: this.wet,
      revision: this.revision,
    };
  }

  /** The merged height and feature planes and `groundHq`, or null until a send is complete. */
  get planes(): TerrainPlanesView | null {
    const m = this.mirror;
    const g = this.ground;
    if (m === null || !m.complete || g === null) return null;
    const v = this.view;
    if (v !== null && v.heightHq === m.heightHq && v.groundHq === g) return v;
    this.view = {
      tw: m.tw,
      th: m.th,
      ew: m.ew,
      eh: m.eh,
      heightHq: m.heightHq,
      feature: m.feature,
      groundHq: g,
    };
    return this.view;
  }

  /** Surface kind and water depth at a world point (cm), or null outside the world or before the data. */
  surfaceAt(xCm: number, yCm: number): SurfaceInfo | null {
    const tx = Math.floor(xCm / TERRAIN_CELL_CM);
    const ty = Math.floor(yCm / TERRAIN_CELL_CM);
    const c = this.cellAt(tx, ty);
    return c === null ? null : { tx, ty, feature: c.feature, depthHq: this.depthAt(tx, ty) };
  }

  /** Height (hq) and feature kind at a terrain cell, or null outside the world or before the data. */
  cellAt(tx: number, ty: number): { heightHq: number; feature: number } | null {
    const m = this.mirror;
    if (m === null || tx < 0 || ty < 0 || tx >= m.tw || ty >= m.th) return null;
    const i = ty * m.tw + tx;
    return { heightHq: m.heightHq[i] as number, feature: m.feature[i] as number };
  }

  /** Water above the mean ground of the environment cell holding a terrain cell (hq), 0 when dry or unknown. */
  waterAt(tx: number, ty: number): number {
    const m = this.mirror;
    if (m === null || this.water === null || tx < 0 || ty < 0 || tx >= m.tw || ty >= m.th) return 0;
    return this.water[(ty >> 3) * m.ew + (tx >> 3)] as number;
  }

  /** Water depth over one terrain cell (hq): the cell's water surface above its own ground. */
  depthAt(tx: number, ty: number): number {
    const m = this.mirror;
    const w = this.waterAt(tx, ty);
    if (m === null || w === 0 || this.ground === null) return 0;
    const d =
      (this.ground[(ty >> 3) * m.ew + (tx >> 3)] as number) +
      w -
      (m.heightHq[ty * m.tw + tx] as number);
    return d > 0 ? d : 0;
  }

  /** Merge one part of a `terrain` send; chunks whose planes changed become dirty. */
  apply(reader: TerrainReader): void {
    let m = this.mirror;
    if (
      m === null ||
      m.tw !== reader.tw ||
      m.th !== reader.th ||
      m.biomeIndex !== reader.biomeIndex
    ) {
      m = createTerrainMirror(reader);
      this.mirror = m;
      const g = terrainChunkGrid(m.tw, m.th);
      this.chunksX = g.chunksX;
      this.chunksY = g.chunksY;
      this.dirty = new Uint8Array(g.chunksX * g.chunksY);
      this.dirtyCount = 0;
      this.buffers = new Array<Uint8Array | undefined>(g.chunksX * g.chunksY).fill(undefined);
      this.water = null;
      this.ground = null;
      this.wet = 0;
    }
    const chunks: { cx: number; cy: number; height: Uint16Array; feature: Uint8Array }[] = [];
    for (let i = 0; i < reader.chunkCount; i++) chunks.push(reader.chunk(i));
    const changed = chunks.filter((c) => this.chunkDiffers(m as TerrainMirror, c));
    applyTerrain(m, {
      biomeIndex: reader.biomeIndex,
      tw: reader.tw,
      th: reader.th,
      ew: reader.ew,
      eh: reader.eh,
      digestA: reader.digestA,
      digestB: reader.digestB,
      partIndex: reader.partIndex,
      partCount: reader.partCount,
      chunks,
      objects: this.readObjects(reader),
    });
    if (m.complete) this.computeGround(m);
    const held = this.pending;
    if (m.complete && held !== null && held.ew === m.ew && held.eh === m.eh) {
      this.pending = null;
      this.applyWaterNow(m, held);
    }
    for (const c of changed) {
      this.mark(c.cx, c.cy);
      this.mark(c.cx - 1, c.cy);
      this.mark(c.cx + 1, c.cy);
      this.mark(c.cx, c.cy - 1);
      this.mark(c.cx, c.cy + 1);
    }
    this.revision++;
  }

  /** Merge a `water` message: the chunks holding a changed environment cell become dirty. */
  applyWater(msg: WaterMessage): void {
    const m = this.mirror;
    if (m === null || !m.complete || msg.ew !== m.ew || msg.eh !== m.eh) {
      // hold the latest message until the terrain it belongs to has arrived (ADR-012 addendum)
      this.pending = {
        ew: msg.ew,
        eh: msg.eh,
        wetCellCount: msg.wetCellCount,
        depthHq: msg.depthHq.slice(),
      };
      return;
    }
    this.pending = null;
    this.applyWaterNow(m, msg);
  }

  private applyWaterNow(m: TerrainMirror, msg: WaterMessage): void {
    const prev = this.water;
    if (prev === null) {
      this.water = msg.depthHq.slice();
      this.wet = msg.wetCellCount;
      // everything built so far has no water in it
      if (msg.wetCellCount > 0) this.markWetChunks(msg.depthHq);
      this.revision++;
      return;
    }
    let any = false;
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] === msg.depthHq[i]) continue;
      any = true;
      this.mark((i % m.ew) >> 3, ((i / m.ew) | 0) >> 3);
    }
    this.wet = msg.wetCellCount;
    if (any) {
      prev.set(msg.depthHq);
      this.revision++;
    }
  }

  /** Switch the palette: every chunk is rebuilt. */
  setTheme(theme: CanvasTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.markAll();
  }

  get dirtyChunks(): number {
    return this.dirtyCount;
  }

  /** Rebuild up to `limit` dirty chunks (once the whole send has arrived); returns the number built. */
  flush(limit: number, sink: ChunkSink): number {
    const m = this.mirror;
    if (m === null || !m.complete || this.dirtyCount === 0) return 0;
    const n = this.dirty.length;
    const start = this.scan;
    let built = 0;
    for (let k = 0; k < n && built < limit && this.dirtyCount > 0; k++) {
      const i = (start + k) % n;
      if (this.dirty[i] === 0) continue;
      const cx = i % this.chunksX;
      const cy = (i / this.chunksX) | 0;
      let rgba = this.buffers[i];
      if (rgba === undefined) {
        rgba = new Uint8Array(TERRAIN_CHUNK_AREA * 4);
        this.buffers[i] = rgba;
      }
      buildTerrainChunkRgba(
        {
          tw: m.tw,
          th: m.th,
          heightHq: m.heightHq,
          feature: m.feature,
          ew: m.ew,
          eh: m.eh,
          waterHq: this.water,
          groundHq: this.ground,
          biome: m.biomeIndex,
        },
        cx,
        cy,
        this.theme,
        rgba,
      );
      this.dirty[i] = 0;
      this.dirtyCount--;
      this.scan = (i + 1) % n;
      built++;
      sink(cx, cy, rgba);
    }
    return built;
  }

  private readObjects(reader: TerrainReader): TerrainObject[] {
    const out: TerrainObject[] = [];
    for (let i = 0; i < reader.objectCount; i++) out.push(reader.object(i));
    return out;
  }

  private chunkDiffers(
    m: TerrainMirror,
    c: { cx: number; cy: number; height: Uint16Array; feature: Uint8Array },
  ): boolean {
    const x0 = c.cx * TERRAIN_CHUNK_CELLS;
    const y0 = c.cy * TERRAIN_CHUNK_CELLS;
    const w = Math.min(TERRAIN_CHUNK_CELLS, m.tw - x0);
    const hh = Math.min(TERRAIN_CHUNK_CELLS, m.th - y0);
    // a chunk never seen before is always new
    if (this.buffers[c.cy * this.chunksX + c.cx] === undefined) return true;
    for (let y = 0; y < hh; y++) {
      const src = y * TERRAIN_CHUNK_CELLS;
      const dst = (y0 + y) * m.tw + x0;
      for (let x = 0; x < w; x++) {
        if (m.heightHq[dst + x] !== c.height[src + x] || m.feature[dst + x] !== c.feature[src + x])
          return true;
      }
    }
    return false;
  }

  /** `groundHq` of the sim: the rounded mean height of each environment cell's cells. */
  private computeGround(m: TerrainMirror): void {
    if (this.ground === null || this.ground.length !== m.ew * m.eh)
      this.ground = new Uint16Array(m.ew * m.eh);
    const g = this.ground;
    for (let ey = 0; ey < m.eh; ey++)
      for (let ex = 0; ex < m.ew; ex++) {
        let sum = 0;
        let n = 0;
        const yEnd = Math.min(m.th, ey * 8 + 8);
        const xEnd = Math.min(m.tw, ex * 8 + 8);
        for (let y = ey * 8; y < yEnd; y++)
          for (let x = ex * 8; x < xEnd; x++) {
            sum += m.heightHq[y * m.tw + x] as number;
            n++;
          }
        g[ey * m.ew + ex] = Math.floor((sum + (n >> 1)) / n);
      }
  }

  private markWetChunks(depth: Uint16Array): void {
    const m = this.mirror as TerrainMirror;
    for (let i = 0; i < depth.length; i++)
      if (depth[i] !== 0) this.mark((i % m.ew) >> 3, ((i / m.ew) | 0) >> 3);
  }

  private markAll(): void {
    this.dirty.fill(1);
    this.dirtyCount = this.dirty.length;
  }

  private mark(cx: number, cy: number): void {
    if (cx < 0 || cy < 0 || cx >= this.chunksX || cy >= this.chunksY) return;
    const i = cy * this.chunksX + cx;
    if (this.dirty[i] === 0) {
      this.dirty[i] = 1;
      this.dirtyCount++;
    }
  }
}
