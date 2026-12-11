import { FeatureKind, TERRAIN_CELL_PU, TERRAIN_ENV_CELLS } from '@formicarium/protocol';
import type { TerrainSource } from './terrain-stream.ts';

/** Ticks between two water level changes of the stub pond (10 s of sim time). */
export const STUB_WATER_PERIOD_TICKS = 100;

const BASE_HQ = 4000;
const POND_LOWER_HQ = 800;
/** Pond depth in hq at the lowest and highest "level" of the slow tide. */
const POND_DEPTH_MIN_HQ = 300;
const POND_DEPTH_STEP_HQ = 60;

const tri = (n: number, period: number, amp: number): number => {
  const p = ((n % period) + period) % period;
  const half = period >> 1;
  return Math.floor(((p < half ? p : period - p) * amp) / half);
};

/**
 * Synthetic terrain for the stub backend (ADR-012 lane W-TER): triangle-wave hills, a round pond
 * with a slowly changing level, a stone dome, a log and two trunks. Integer maths only, no random
 * numbers, so it is the same every run. It is not the sim generator; client lanes render it
 * before (or without) the real terrain. Satisfies `TerrainSource`.
 */
export class StubTerrain implements TerrainSource {
  readonly biomeId = 'garden';
  readonly tw: number;
  readonly th: number;
  readonly ew: number;
  readonly eh: number;
  readonly heightHq: Uint16Array;
  readonly feature: Uint8Array;
  readonly waterHq: Uint16Array;
  readonly objects: Int32Array;
  readonly objectCount: number;
  readonly digestA = 0x5742;
  readonly digestB = 0x7e51;
  wetCellCount = 0;
  generation = 1;
  private readonly pond: { cx: number; cy: number; r: number };
  private tideStep = 0;

  constructor(worldPu: number) {
    this.tw = Math.floor(worldPu / TERRAIN_CELL_PU);
    this.th = this.tw;
    this.ew = Math.ceil(this.tw / TERRAIN_ENV_CELLS);
    this.eh = this.ew;
    const { tw, th } = this;
    this.heightHq = new Uint16Array(tw * th);
    this.feature = new Uint8Array(tw * th);
    this.waterHq = new Uint16Array(this.ew * this.eh);
    const unit = Math.max(8, Math.floor(tw / 50)); // feature scale: 2 % of the world
    const pond = { cx: Math.floor(tw * 0.3), cy: Math.floor(th * 0.35), r: unit * 3 };
    this.pond = pond;
    const stone = { cx: Math.floor(tw * 0.7), cy: Math.floor(th * 0.3), r: unit * 2, h: 600 };
    const log = {
      x0: Math.floor(tw * 0.5),
      y0: Math.floor(th * 0.7),
      x1: Math.floor(tw * 0.5) + unit * 8,
      y1: Math.floor(th * 0.7) + unit,
    };
    const trunks = [
      { cx: Math.floor(tw * 0.15), cy: Math.floor(th * 0.8), r: unit },
      { cx: Math.floor(tw * 0.85), cy: Math.floor(th * 0.75), r: unit + 2 },
    ];
    const inDisc = (x: number, y: number, c: { cx: number; cy: number; r: number }): boolean =>
      (x - c.cx) * (x - c.cx) + (y - c.cy) * (y - c.cy) <= c.r * c.r;
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        let h = BASE_HQ + tri(x, unit * 30, 1200) + tri(y, unit * 20, 800);
        let f: number = h > BASE_HQ + 1400 ? FeatureKind.BARE : FeatureKind.SHORT_GRASS;
        if (inDisc(x, y, pond)) {
          h -= POND_LOWER_HQ;
          f = FeatureKind.WATER;
        } else if (inDisc(x, y, stone)) {
          const d2 = (x - stone.cx) * (x - stone.cx) + (y - stone.cy) * (y - stone.cy);
          h += Math.floor((stone.h * (stone.r * stone.r - d2)) / (stone.r * stone.r));
          f = FeatureKind.STONE;
        } else if (x >= log.x0 && x < log.x1 && y >= log.y0 && y < log.y1) {
          f = FeatureKind.LOG;
        } else if (trunks.some((t) => inDisc(x, y, t))) {
          f = FeatureKind.TRUNK;
        }
        this.heightHq[y * tw + x] = h;
        this.feature[y * tw + x] = f;
      }
    const pu = (cell: number): number => cell * TERRAIN_CELL_PU;
    const objs: number[][] = [
      [
        FeatureKind.STONE,
        pu(stone.cx),
        pu(stone.cy),
        pu(stone.cx),
        pu(stone.cy),
        pu(stone.r),
        stone.h,
        17,
      ],
      [
        FeatureKind.LOG,
        pu(log.x0),
        pu(log.y0) + 256,
        pu(log.x1),
        pu(log.y0) + 256,
        pu(unit >> 1),
        500,
        3,
      ],
      ...trunks.map((t, i) => [
        FeatureKind.TRUNK,
        pu(t.cx),
        pu(t.cy),
        pu(t.cx),
        pu(t.cy),
        pu(t.r),
        60_000 - i * 9000,
        40 + i,
      ]),
    ];
    this.objectCount = objs.length;
    this.objects = Int32Array.from(objs.flat());
    this.fillWater();
  }

  /**
   * Move the stub clock to `tick`. Every `STUB_WATER_PERIOD_TICKS` the pond level takes one step
   * up or down and the generation moves; between steps nothing changes.
   */
  advanceTo(tick: number): void {
    const step = Math.floor(tick / STUB_WATER_PERIOD_TICKS);
    if (step === this.tideStep) return;
    this.tideStep = step;
    this.fillWater();
    this.generation++;
  }

  /** Pond depth in hq on environment cells whose centre is inside the pond. */
  private fillWater(): void {
    const level = POND_DEPTH_MIN_HQ + tri(this.tideStep, 8, 4 * POND_DEPTH_STEP_HQ);
    let wet = 0;
    for (let ey = 0; ey < this.eh; ey++)
      for (let ex = 0; ex < this.ew; ex++) {
        const cx = Math.min(this.tw - 1, ex * TERRAIN_ENV_CELLS + (TERRAIN_ENV_CELLS >> 1));
        const cy = Math.min(this.th - 1, ey * TERRAIN_ENV_CELLS + (TERRAIN_ENV_CELLS >> 1));
        const inside =
          this.feature[cy * this.tw + cx] === FeatureKind.WATER &&
          (cx - this.pond.cx) * (cx - this.pond.cx) + (cy - this.pond.cy) * (cy - this.pond.cy) <=
            this.pond.r * this.pond.r;
        const d = inside ? level : 0;
        this.waterHq[ey * this.ew + ex] = d;
        if (d > 0) wet++;
      }
    this.wetCellCount = wet;
  }
}
