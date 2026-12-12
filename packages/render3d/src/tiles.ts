/**
 * Per-frame tile choice (ADR-012 section 4.3): each chunk-sized tile is culled against the view
 * and given a grid level by its distance to the eye. Offsets are written into preallocated
 * per-level arrays; nothing is allocated per frame. Pure.
 */
import { tileLevel, type QualityPreset } from './lod.ts';

export interface TileSet {
  /** Tiles per level. */
  counts: Int32Array;
  /** Per level, tile origins (x, y in cm) in pairs. */
  offsets: Float32Array[];
}

export function createTileSet(chunksX: number, chunksY: number): TileSet {
  const n = chunksX * chunksY;
  return {
    counts: new Int32Array(4),
    offsets: [0, 1, 2, 3].map(() => new Float32Array(n * 2)),
  };
}

/** True when the box (x0, y0)-(x1, y1) over `zMin..zMax` is inside the view. */
export type TileVisible = (x0: number, y0: number, x1: number, y1: number) => boolean;

export function selectTiles(
  chunksX: number,
  chunksY: number,
  chunkCm: number,
  eye: { x: number; y: number; z: number },
  preset: QualityPreset,
  visible: TileVisible,
  out: TileSet,
): void {
  out.counts.fill(0);
  for (let cy = 0; cy < chunksY; cy++) {
    const y0 = cy * chunkCm;
    for (let cx = 0; cx < chunksX; cx++) {
      const x0 = cx * chunkCm;
      if (!visible(x0, y0, x0 + chunkCm, y0 + chunkCm)) continue;
      // distance from the eye to the nearest point of the tile footprint
      const dx = Math.max(x0 - eye.x, 0, eye.x - (x0 + chunkCm));
      const dy = Math.max(y0 - eye.y, 0, eye.y - (y0 + chunkCm));
      const lv = tileLevel(Math.sqrt(dx * dx + dy * dy + eye.z * eye.z), preset);
      const k = out.counts[lv] as number;
      const arr = out.offsets[lv] as Float32Array;
      arr[k * 2] = x0;
      arr[k * 2 + 1] = y0;
      out.counts[lv] = k + 1;
    }
  }
}
