/**
 * Climate per room and the preferred brood rooms (ADR-006 sections 10.2 and 10.3). Every value is
 * a pure function of the planes, the nest row's scalars (groundwater, open entrances, air) and the
 * surface temperature, recomputed at topology commits and on the environment cadence. Nothing here
 * is hashed or saved. Integer maths only, no allocation after construction: the damped depth
 * curve is the offline table `DEPTH_CURVE_Q16` (the sim lint forbids `exp`).
 *
 * The CO2 slowdown of nest-layer speed is M2-C's (it reads `co2Q8`); this file only computes it.
 */
import { ZoneKind } from '@formicarium/protocol';
import { DEPTH_CURVE_Q16 } from './generated/tables.ts';
import type { NestTable } from './nest.ts';
import type { RuntimeNestTuning } from './runtime/nest-tuning.ts';
import { Material, Mark, SOIL_HEADROOM, type SoilGrid } from './soil.ts';
import { MAX_ROOMS_PER_NEST, type RoomMap } from './rooms.ts';

const SLOTS = MAX_ROOMS_PER_NEST + 1;
const HEAD = SOIL_HEADROOM;
const WET = Mark.WET;
const STONE = Material.STONE;
const BROOD = ZoneKind.BROOD;
const PUPA = ZoneKind.PUPA;
const MAX_DEPTH_INDEX = DEPTH_CURVE_Q16.length - 1;

/** `roomFlags` bits (the wire layout of ADR-006 section 11.2 minus the shift: bit3 is M2-G's). */
export const RoomFlag = {
  FLOODED: 1,
  PREFERRED_BROOD: 2,
  PREFERRED_PUPA: 4,
  /** Set by the collapse code (M2-G): a ceiling run wider than its span at the moist value. */
  UNSTABLE: 8,
} as const;

/** Moisture classes of a nest (ADR-006 section 9.1): dry, moist, wet. */
export const Moisture = { DRY: 0, MOIST: 1, WET: 2 } as const;

export interface ClimateOptions {
  /** Surface temperature in degrees C x 256 (until M3.1: the scenario constant). */
  surfaceTempCQ8: number;
  /** Moisture class of a nest row (default moist). M2-G adds the rain: it returns WET while it rains. */
  moistureClass?: (row: number) => number;
}

export class NestClimate {
  readonly #soil: SoilGrid;
  readonly #rooms: RoomMap;
  readonly #nests: NestTable;
  readonly #t: RuntimeNestTuning['climate'];
  readonly #minHumidity: number;
  readonly #stoneNear: number;
  readonly #stoneReach: number;
  readonly #surface: number;
  readonly #moisture: (row: number) => number;
  readonly #temp: Int32Array;
  readonly #hum: Int32Array;
  readonly #co2: Int32Array;
  readonly #flags: Int32Array;
  readonly #brood: Int32Array;
  readonly #pupa: Int32Array;
  /** Nest-layer speed factor (Q8, 256 = 1) by CO2 index: 1 up to the onset, linear to the minimum at 255. */
  readonly #speed = new Uint16Array(256);

  constructor(
    nests: NestTable,
    rooms: RoomMap,
    tuning: RuntimeNestTuning,
    options: ClimateOptions,
  ) {
    this.#nests = nests;
    this.#soil = nests.soil;
    this.#rooms = rooms;
    this.#t = tuning.climate;
    this.#minHumidity = tuning.climate.broodHumidityMinQ8;
    this.#stoneNear = tuning.climate.stoneNearCeilingCells;
    this.#stoneReach = tuning.climate.stoneReachDepthCells;
    this.#surface = options.surfaceTempCQ8;
    this.#moisture = options.moistureClass ?? ((): number => Moisture.MOIST);
    const n = nests.soil.rows * SLOTS;
    this.#temp = new Int32Array(n);
    this.#hum = new Int32Array(n);
    this.#co2 = new Int32Array(n);
    this.#flags = new Int32Array(n);
    this.#brood = new Int32Array(nests.soil.rows);
    this.#pupa = new Int32Array(nests.soil.rows);
    const onset = tuning.climate.co2OnsetQ8;
    const min = tuning.climate.co2MinSpeedQ8;
    for (let k = 0; k < 256; k++)
      this.#speed[k] =
        k <= onset ? 256 : 256 - Math.floor(((256 - min) * (k - onset)) / (255 - onset));
  }

  /** Speed factor (Q8) of a CO2 index: the lookup of ADR-006 section 10.2. */
  co2SpeedQ8ForIndex(index: number): number {
    return this.#speed[index] as number;
  }
  /** Speed factor (Q8) in a room of a row (256 for room 0). */
  co2SpeedQ8(row: number, room: number): number {
    return this.#speed[this.#co2[row * SLOTS + room] as number] as number;
  }

  temperatureCQ8(row: number, room: number): number {
    return this.#temp[row * SLOTS + room] as number;
  }
  humidityQ8(row: number, room: number): number {
    return this.#hum[row * SLOTS + room] as number;
  }
  co2Q8(row: number, room: number): number {
    return this.#co2[row * SLOTS + room] as number;
  }
  roomFlags(row: number, room: number): number {
    return this.#flags[row * SLOTS + room] as number;
  }
  depthCm(row: number, room: number): number {
    return this.#rooms.depthCm(row, room);
  }
  /**
   * Set or clear `RoomFlag.UNSTABLE` of a room (the collapse code's scan, ADR-006 section 9.1: the
   * room has a ceiling run wider than its span at the moist value). `recompute` keeps the bit.
   */
  setUnstable(row: number, room: number, on: boolean): void {
    const i = row * SLOTS + room;
    this.#flags[i] = on
      ? (this.#flags[i] as number) | RoomFlag.UNSTABLE
      : (this.#flags[i] as number) & ~RoomFlag.UNSTABLE;
  }
  /** The preferred BROOD room of a row (0 = none eligible). */
  preferredBrood(row: number): number {
    return this.#brood[row] as number;
  }
  /** The preferred PUPA room of a row: the warmest PUPA room, else the preferred BROOD room (0 = neither). */
  preferredPupa(row: number): number {
    const p = this.#pupa[row] as number;
    return p !== 0 ? p : (this.#brood[row] as number);
  }
  /** The warmest PUPA-tagged room itself (0 = none eligible; the PUPA seeds then follow BROOD). */
  pupaRoom(row: number): number {
    return this.#pupa[row] as number;
  }

  /** Forget a row (its section is gone). */
  clear(row: number): void {
    const b = row * SLOTS;
    this.#temp.fill(0, b, b + SLOTS);
    this.#hum.fill(0, b, b + SLOTS);
    this.#co2.fill(0, b, b + SLOTS);
    this.#flags.fill(0, b, b + SLOTS);
    this.#brood[row] = 0;
    this.#pupa[row] = 0;
  }

  /**
   * Recompute every room of a row and its preferred rooms. Needs the rooms rebuilt and their EXIT
   * distances set. Returns true when the preferred BROOD or PUPA room changed (so the seeds of
   * the BROOD and PUPA fields must be rebuilt).
   */
  recompute(row: number): boolean {
    const rooms = this.#rooms;
    const nests = this.#nests;
    const s = this.#soil;
    const stride = s.stride;
    const soil = s.soil(row);
    const mark = s.mark(row);
    const t = this.#t;
    const count = rooms.count(row);
    const base = row * SLOTS;
    const gwPu = nests.groundwaterY[row] as number;
    const open = nests.openEntrances(row);
    const air = nests.airCells(row);
    const moisture = this.#moisture(row);
    // ventilation load of the nest (the same for every room)
    const loadIdx =
      open === 0
        ? 255
        : Math.floor(
            (Math.floor((air * 256) / (open * t.airCellsPerEntranceCm2)) * t.co2LoadGainQ8) /
              65_536,
          );
    const oldBrood = this.#brood[row] as number;
    const oldPupa = this.#pupa[row] as number;
    let bestBrood = 0;
    let bestPupa = 0;
    let broodTier = 0; // 2: eligible and humid, 1: eligible, 0: none
    let broodDist = 0;
    let pupaTier = 0;
    let pupaTemp = 0;
    let pupaHum = 0;
    for (let r = 1; r <= count; r++) {
      const i = base + r;
      const depth = rooms.depthCm(row, r);
      const curve = DEPTH_CURVE_Q16[depth > MAX_DEPTH_INDEX ? MAX_DEPTH_INDEX : depth] as number;
      let temp = this.#surface - Math.floor((t.deepCoolingCQ8 * curve) / 65_536);
      // mound cells above the room's centre column
      const cx = rooms.centroidX(row, r);
      let mound = 0;
      for (let k = 1; k <= HEAD; k++) if (soil[(HEAD - k) * stride + cx] !== 0) mound++;
      if (mound > 0)
        temp += Math.floor(
          (t.moundBonusCQ8 * (mound < t.moundRefCells ? mound : t.moundRefCells)) / t.moundRefCells,
        );
      if (this.#stoneAbove(row, r)) temp += t.stoneBonusCQ8;
      this.#temp[i] = temp;
      // flooded cells: WET bit, or at or below the groundwater level (no groundwater when <= 0)
      let wet = 0;
      const list = rooms.cellList(row);
      const from = rooms.listStart(row, r);
      const n = rooms.cellCount(row, r);
      for (let k = from; k < from + n; k++) {
        const cell = list[k] as number;
        const x = cell & 0xffff;
        const y = cell >> 16;
        if (
          ((mark[(y + HEAD) * stride + x] as number) & WET) !== 0 ||
          (gwPu > 0 && y * 256 + 128 >= gwPu)
        )
          wet++;
      }
      const flooded = wet * 2 > n;
      // humidity
      const exit = rooms.exitDistance(row, r);
      let hum = (t.humidityBaseQ8[moisture] as number) + ((depth * t.humidityDepthGainQ8) >> 8);
      if (gwPu > 0) {
        const gap = (gwPu >> 8) - (rooms.maxY(row, r) + 1);
        if (gap <= 0) hum += t.humidityGroundwaterGainQ8;
        else if (gap < 10) hum += Math.floor((t.humidityGroundwaterGainQ8 * (10 - gap)) / 10);
      }
      if (exit <= 10) hum -= t.humidityEntranceDryingQ8;
      hum = hum < 0 ? 0 : hum > 255 ? 255 : hum;
      this.#hum[i] = hum;
      // CO2
      let co2 = 255;
      if (open > 0 && exit < 65_535) {
        co2 = loadIdx + Math.floor((exit * t.co2ExitGainQ8) / 512);
        co2 = co2 > 255 ? 255 : co2;
      }
      this.#co2[i] = co2;
      this.#flags[i] =
        ((this.#flags[i] as number) & RoomFlag.UNSTABLE) | (flooded ? RoomFlag.FLOODED : 0);
      // preferred BROOD room: the nearest to the optimum, eligible rooms first (not flooded, humid enough)
      if (!flooded && rooms.tagCount(row, r, BROOD) > 0) {
        const tier = hum >= this.#minHumidity ? 2 : 1;
        const dist = temp > t.broodOptimumCQ8 ? temp - t.broodOptimumCQ8 : t.broodOptimumCQ8 - temp;
        if (tier > broodTier || (tier === broodTier && dist < broodDist)) {
          bestBrood = r;
          broodTier = tier;
          broodDist = dist;
        }
      }
      // preferred PUPA room: the warmest, then the driest
      if (!flooded && rooms.tagCount(row, r, PUPA) > 0) {
        if (pupaTier === 0 || temp > pupaTemp || (temp === pupaTemp && hum < pupaHum)) {
          bestPupa = r;
          pupaTier = 1;
          pupaTemp = temp;
          pupaHum = hum;
        }
      }
    }
    for (let r = 1; r <= count; r++)
      this.#flags[base + r] =
        (this.#flags[base + r] as number) & ~(RoomFlag.PREFERRED_BROOD | RoomFlag.PREFERRED_PUPA);
    if (bestBrood > 0)
      this.#flags[base + bestBrood] =
        (this.#flags[base + bestBrood] as number) | RoomFlag.PREFERRED_BROOD;
    if (bestPupa > 0)
      this.#flags[base + bestPupa] =
        (this.#flags[base + bestPupa] as number) | RoomFlag.PREFERRED_PUPA;
    this.#brood[row] = bestBrood;
    this.#pupa[row] = bestPupa;
    return bestBrood !== oldBrood || bestPupa !== oldPupa;
  }

  /**
   * A STONE cell within `stoneNearCeilingCells` above a ceiling cell of the room whose stone
   * reaches within `stoneReachDepthCells` of the surface (spec section 5, design 5.1).
   */
  #stoneAbove(row: number, room: number): boolean {
    const rooms = this.#rooms;
    const s = this.#soil;
    const soil = s.soil(row);
    const stride = s.stride;
    const ids = rooms.ids(row);
    const y0 = rooms.minY(row, room);
    const y1 = rooms.maxY(row, room);
    for (let x = rooms.minX(row, room), x1 = rooms.maxX(row, room); x <= x1; x++) {
      let top = -1;
      for (let y = y0; y <= y1; y++)
        if (ids[(y + HEAD) * stride + x] === room) {
          top = y;
          break;
        }
      if (top < 0) continue;
      for (let k = 1; k <= this.#stoneNear && top - k >= 0; k++) {
        const y = top - k;
        if ((soil[(y + HEAD) * stride + x] as number) >> 4 !== STONE) continue;
        let up = y;
        while (up > 0 && (soil[(up - 1 + HEAD) * stride + x] as number) >> 4 === STONE) up--;
        if (up <= this.#stoneReach) return true;
        break;
      }
    }
    return false;
  }
}
