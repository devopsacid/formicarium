/**
 * Far-zoom density heat: a per-cell ant count over the world, converted to a premultiplied RGBA
 * buffer that the renderer uploads as one texture. The cost is O(ants + cells) per frame, so
 * 20,000 ants cost the same as 200.
 */
export class DensityGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellCm: number;
  readonly counts: Uint16Array;
  readonly rgba: Uint8Array;

  constructor(
    private readonly worldW: number,
    private readonly worldH: number,
    maxCells = 256,
  ) {
    this.cellCm = Math.max(worldW, worldH) / maxCells;
    this.cols = Math.max(1, Math.ceil(worldW / this.cellCm - 1e-9));
    this.rows = Math.max(1, Math.ceil(worldH / this.cellCm - 1e-9));
    this.counts = new Uint16Array(this.cols * this.rows);
    this.rgba = new Uint8Array(this.cols * this.rows * 4);
  }

  clear(): void {
    this.counts.fill(0);
  }

  /** `xy` holds x, y pairs in cm; `n` pairs are counted. */
  accumulate(xy: Float32Array, n: number): void {
    const inv = 1 / this.cellCm;
    const { counts, cols, rows } = this;
    for (let i = 0; i < n; i++) {
      const x = xy[2 * i] as number;
      const y = xy[2 * i + 1] as number;
      if (x < 0 || y < 0 || x >= this.worldW || y >= this.worldH) continue;
      const cx = Math.min(cols - 1, Math.floor(x * inv));
      const cy = Math.min(rows - 1, Math.floor(y * inv));
      const at = cy * cols + cx;
      if ((counts[at] as number) < 65535) counts[at] = (counts[at] as number) + 1;
    }
  }

  /** Colour ramp: alpha = sqrt(count / saturation), premultiplied into rgb. */
  toRgba(rgb: number, saturation: number, maxAlpha = 0.9): void {
    const r = (rgb >> 16) & 255;
    const g = (rgb >> 8) & 255;
    const b = rgb & 255;
    const { counts, rgba } = this;
    for (let i = 0; i < counts.length; i++) {
      const c = counts[i] as number;
      const o = i * 4;
      if (c === 0) {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = rgba[o + 3] = 0;
        continue;
      }
      const a = Math.min(1, Math.sqrt(c / saturation)) * maxAlpha;
      rgba[o] = Math.round(r * a);
      rgba[o + 1] = Math.round(g * a);
      rgba[o + 2] = Math.round(b * a);
      rgba[o + 3] = Math.round(255 * a);
    }
  }
}
