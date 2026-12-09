/**
 * Rain, groundwater and flooding (ADR-006 section 9.2) and the moisture class of a cell (9.1).
 * This part holds the rain state a `rain` scenario event drives; the water system follows.
 */

import { Moisture } from './climate.ts';
import type { NestTable } from './nest.ts';
import { Mark, SOIL_HEADROOM } from './soil.ts';

/** The rain clock: hashed in the EVENTS section of a scenario with a soil block. */
export class RainState {
  /** 1 while it rains. */
  active = 0;
  /** Tick the current rain began, and the tick it stops (exclusive). */
  startTick = 0;
  endTick = 0;
  /** The strongest intensity of the current rain, Q8 (256 = 1). */
  intensityQ8 = 0;
}

export interface SoilMoistureOptions {
  nests: NestTable;
  rain: RainState;
  /** Cells within this depth of the ground are wet while it rains (`tuning.collapse.rainWetDepthCells`). */
  wetDepthCells: number;
  /** Class of a dry-weather cell: `Moisture.DRY` or `MOIST` (the soil block's base fraction). */
  baseClass: number;
  /** EXIT field cost of an air cell (2 per cell); cells within the wet depth of an open entrance by path are wet. */
  exitCost?: (row: number, cx: number, cy: number) => number;
}

/**
 * The moisture class of a cell (ADR-006 section 9.1): wet for a cell with the WET bit, at or below
 * the groundwater level, within `wetDepthCells` of the ground while it rains, or within that path
 * length of an open entrance (rain runs down the shaft); else the base class. A pure function of
 * the planes, the nest row's groundwater and the rain state.
 */
export class SoilMoisture {
  readonly #o: SoilMoistureOptions;
  readonly #nests: NestTable;

  constructor(o: SoilMoistureOptions) {
    this.#o = o;
    this.#nests = o.nests;
  }

  /** Class of the solid or air cell `(cx, cy)` of nest row `row`. */
  at(row: number, cx: number, cy: number): number {
    const soil = this.#nests.soil;
    if (((soil.mark(row)[(cy + SOIL_HEADROOM) * soil.stride + cx] as number) & Mark.WET) !== 0)
      return Moisture.WET;
    const gw = this.#nests.groundwaterY[row] as number;
    if (gw > 0 && cy * 256 >= gw) return Moisture.WET;
    const o = this.#o;
    if (o.rain.active !== 0) {
      if (cy < o.wetDepthCells) return Moisture.WET;
      if (o.exitCost !== undefined && o.exitCost(row, cx, cy + 1) <= 2 * o.wetDepthCells)
        return Moisture.WET;
    }
    return o.baseClass;
  }
}
