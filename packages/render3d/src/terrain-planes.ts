/**
 * The world height and feature planes of the 3D view (ADR-012 section 4.2), assembled from the
 * `terrain` chunks, with the mean ground of each environment cell and the water sheets derived
 * from a `water` message (ADR-012 addendum "P3 correction": the level of a cell is
 * `groundHq + waterHq`, a flat surface). Pure apart from `three`'s half-float helper.
 */
import { TERRAIN_CHUNK_CELLS, type TerrainReader } from '@formicarium/protocol';
import { DataUtils } from 'three';
import { HQ_CM } from './picking.ts';

/** Terrain cell, cm. */
export const CELL_CM = 2;
/** Terrain cells per environment cell side. */
export const ENV_CELLS = 8;
/** Environment cell, cm. */
export const ENV_CM = CELL_CM * ENV_CELLS;

export class TerrainPlanes {
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  readonly eh: number;
  readonly heightHq: Uint16Array;
  readonly feature: Uint8Array;
  /** `groundHq` of each environment cell, once `computeGround` ran. */
  ground: Uint16Array;
  minHq = 0;
  maxHq = 0;

  constructor(tw: number, th: number, ew: number, eh: number) {
    this.tw = tw;
    this.th = th;
    this.ew = ew;
    this.eh = eh;
    this.heightHq = new Uint16Array(tw * th);
    this.feature = new Uint8Array(tw * th);
    this.ground = new Uint16Array(ew * eh);
  }

  get worldW(): number {
    return this.tw * CELL_CM;
  }
  get worldH(): number {
    return this.th * CELL_CM;
  }

  sameShape(r: { tw: number; th: number; ew: number; eh: number }): boolean {
    return r.tw === this.tw && r.th === this.th && r.ew === this.ew && r.eh === this.eh;
  }

  /** Copy the chunks of one part into the planes. */
  applyPart(reader: TerrainReader): void {
    for (let i = 0; i < reader.chunkCount; i++) {
      const c = reader.chunk(i);
      const x0 = c.cx * TERRAIN_CHUNK_CELLS;
      const y0 = c.cy * TERRAIN_CHUNK_CELLS;
      const w = Math.min(TERRAIN_CHUNK_CELLS, this.tw - x0);
      const h = Math.min(TERRAIN_CHUNK_CELLS, this.th - y0);
      for (let y = 0; y < h; y++) {
        const src = y * TERRAIN_CHUNK_CELLS;
        const dst = (y0 + y) * this.tw + x0;
        this.heightHq.set(c.height.subarray(src, src + w), dst);
        this.feature.set(c.feature.subarray(src, src + w), dst);
      }
    }
  }

  /** Minimum and maximum height (after all parts), and the environment cells' mean ground. */
  finish(): void {
    let lo = 65535;
    let hi = 0;
    const h = this.heightHq;
    for (let i = 0; i < h.length; i++) {
      const v = h[i] as number;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    this.minHq = h.length === 0 ? 0 : lo;
    this.maxHq = hi;
    this.computeGround();
  }

  /** `groundHq[e] = floor((s + (n >> 1)) / n)` over the in-world cells of environment cell `e` (the sim's rule). */
  private computeGround(): void {
    const { tw, th, ew, eh, heightHq: h, ground: g } = this;
    for (let ey = 0; ey < eh; ey++)
      for (let ex = 0; ex < ew; ex++) {
        let sum = 0;
        let n = 0;
        const yEnd = Math.min(th, ey * ENV_CELLS + ENV_CELLS);
        const xEnd = Math.min(tw, ex * ENV_CELLS + ENV_CELLS);
        for (let y = ey * ENV_CELLS; y < yEnd; y++)
          for (let x = ex * ENV_CELLS; x < xEnd; x++) {
            sum += h[y * tw + x] as number;
            n++;
          }
        g[ey * ew + ex] = n === 0 ? 0 : Math.floor((sum + (n >> 1)) / n);
      }
  }

  /** Heights as half floats in cm above the lowest cell (`DataTexture` R16F data). */
  fillHalfHeights(out: Uint16Array): void {
    const base = this.minHq;
    const h = this.heightHq;
    // the 16-bit input only has 65,536 values: convert each one once
    const lut = new Uint16Array(65536 - base);
    for (let v = base; v < 65536; v++) lut[v - base] = DataUtils.toHalfFloat((v - base) * HQ_CM);
    for (let i = 0; i < h.length; i++) out[i] = lut[(h[i] as number) - base] as number;
  }

  /** Height in cm above the lowest cell (the scene's z). */
  zAt(tx: number, ty: number): number {
    return ((this.heightHq[ty * this.tw + tx] as number) - this.minHq) * HQ_CM;
  }
}

/** Floats per water sheet instance: x0, y0 of the environment cell (cm) and its level (cm above the base). */
export const WATER_STRIDE = 3;

/**
 * One instance per wet environment cell: the sheet is flat at `groundHq + waterHq`
 * (the fragment shader discards where the terrain is above it). Returns the count.
 */
export function buildWaterInstances(
  planes: TerrainPlanes,
  waterHq: Uint16Array,
  out: Float32Array,
): number {
  let n = 0;
  const cap = Math.floor(out.length / WATER_STRIDE);
  for (let e = 0; e < waterHq.length && n < cap; e++) {
    const w = waterHq[e] as number;
    if (w === 0) continue;
    const ex = e % planes.ew;
    const ey = (e / planes.ew) | 0;
    const o = n * WATER_STRIDE;
    out[o] = ex * ENV_CM;
    out[o + 1] = ey * ENV_CM;
    out[o + 2] = ((planes.ground[e] as number) + w - planes.minHq) * HQ_CM;
    n++;
  }
  return n;
}
