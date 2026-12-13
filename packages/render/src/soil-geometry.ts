/**
 * Pure geometry of the soil view (ADR-006 sections 10 and 11.5): the section frame, cell lookup,
 * the blueprint rectangle statistics, room cell runs and the climate colour scales. No Pixi.
 */
import {
  Material,
  PU_PER_CM,
  RoomFlag,
  SOIL_HEADROOM_CELLS,
  markBits,
  MarkBit,
  soilGrains,
  soilMaterial,
  soilMirrorCell,
  type Nest,
  type SoilMirror,
  type SoilRoom,
} from '@formicarium/protocol';
import type { NestFrame } from './nest-geometry.ts';

/** Frame of a soil section: origin at the section's top-left cell of row 0 (the ground line). */
export function soilNestFrame(nest: Nest, sectionW: number, sectionD: number): NestFrame {
  return {
    offX: 0,
    offY: SOIL_HEADROOM_CELLS,
    worldW: sectionW,
    worldH: SOIL_HEADROOM_CELLS + sectionD,
    chamber: { x0: 0, y0: 0, x1: sectionW, y1: sectionD },
    surfaceY: 0,
    portalX: nest.portalX / PU_PER_CM,
    portalY: nest.portalY / PU_PER_CM,
    soil: true,
  };
}

export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The section cell under a point (cm, nest frame), or null outside rows -32..D-1 and 0..W-1. */
export function cellAtCm(
  sectionW: number,
  sectionD: number,
  xCm: number,
  yCm: number,
): { x: number; y: number } | null {
  const x = Math.floor(xCm);
  const y = Math.floor(yCm);
  if (x < 0 || x >= sectionW || y < -SOIL_HEADROOM_CELLS || y >= sectionD) return null;
  return { x, y };
}

export interface BlueprintStats {
  /** Cells in the (clamped) rectangle. */
  cells: number;
  /** Solid diggable cells that a MARK_DIG would mark (not marked yet). */
  toDig: number;
  /** Solid diggable cells that already carry DIG_MARK. */
  alreadyMarked: number;
  /** Solid cells no worker can dig (root, stone, bedrock, wood). */
  blocked: number;
  /** Dug air cells. */
  air: number;
  /** Cells marked DIG_MARK or FILL_MARK (what UNMARK would clear). */
  marked: number;
}

const DIGGABLE: ReadonlySet<number> = new Set([
  Material.TOPSOIL,
  Material.CLAY,
  Material.SAND,
  Material.LOOSE,
]);

export function isDiggableMaterial(material: number): boolean {
  return DIGGABLE.has(material);
}

/** What a rectangle of the mirror holds, for the blueprint preview. */
export function blueprintStats(mirror: SoilMirror, r: CellRect): BlueprintStats {
  const s: BlueprintStats = { cells: 0, toDig: 0, alreadyMarked: 0, blocked: 0, air: 0, marked: 0 };
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      s.cells++;
      const c = soilMirrorCell(mirror, x, y);
      const bits = markBits(c.mark);
      if ((bits & (MarkBit.DIG_MARK | MarkBit.FILL_MARK)) !== 0) s.marked++;
      if (soilGrains(c.soil) === 0) {
        s.air++;
        continue;
      }
      const m = soilMaterial(c.soil);
      if (!isDiggableMaterial(m)) s.blocked++;
      else if ((bits & MarkBit.DIG_MARK) !== 0) s.alreadyMarked++;
      else s.toDig++;
    }
  }
  return s;
}

/** The room of an air cell, by bounding box (the stream carries no cell-to-room plane). */
export function roomAt(rooms: readonly SoilRoom[], x: number, y: number): SoilRoom | null {
  let best: SoilRoom | null = null;
  for (const r of rooms) {
    if (x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1) continue;
    if (best === null || r.cells < best.cells) best = r;
  }
  return best;
}

export interface CellRun {
  x: number;
  y: number;
  w: number;
}

/** Horizontal runs of air cells inside a room's bounding box (to fill the room, not the rock). */
export function roomAirRuns(mirror: SoilMirror, room: SoilRoom): CellRun[] {
  const runs: CellRun[] = [];
  for (let y = room.y0; y < room.y1; y++) {
    let start = -1;
    for (let x = room.x0; x <= room.x1; x++) {
      const air = x < room.x1 && soilGrains(soilMirrorCell(mirror, x, y).soil) === 0;
      if (air && start < 0) start = x;
      else if (!air && start >= 0) {
        runs.push({ x: start, y, w: x - start });
        start = -1;
      }
    }
  }
  return runs;
}

export type ClimateMode = 'none' | 'temperature' | 'humidity' | 'co2';
export const CLIMATE_MODES: readonly ClimateMode[] = ['none', 'temperature', 'humidity', 'co2'];

/**
 * What colours the rooms (one exclusive choice): the department tint that the soil texture
 * already carries (`departments`), a climate scale, or nothing but the outlines (`none`).
 */
export type RoomColourMode = 'departments' | ClimateMode;

/** The climate scale of a room colour mode, or null for `departments` and `none`. */
export function climateOf(mode: RoomColourMode): Exclude<ClimateMode, 'none'> | null {
  return mode === 'temperature' || mode === 'humidity' || mode === 'co2' ? mode : null;
}

/** Raw room value of a climate mode (Q8 words; temperature in degrees C x 256). */
export function climateWord(mode: ClimateMode, room: SoilRoom): number {
  switch (mode) {
    case 'temperature':
      return room.temperatureCQ8;
    case 'humidity':
      return room.humidityQ8;
    case 'co2':
      return room.co2Q8;
    default:
      return 0;
  }
}

/** Display value: degrees C for temperature, percent for humidity, index (0..) for CO2. */
export function climateValue(mode: ClimateMode, word: number): number {
  if (mode === 'temperature') return word / 256;
  if (mode === 'humidity') return (word / 256) * 100;
  return word / 256;
}

/** Scale ends of each mode in display units. */
export const CLIMATE_RANGE: Readonly<Record<Exclude<ClimateMode, 'none'>, [number, number]>> = {
  temperature: [5, 35],
  humidity: [30, 100],
  co2: [0, 1],
};

/**
 * Sequential scales, light to dark, lightness-monotone so they read without hue: temperature
 * blue to orange (through pale), humidity pale to deep teal, CO2 pale to deep purple.
 */
const SCALES: Readonly<Record<Exclude<ClimateMode, 'none'>, readonly number[]>> = {
  temperature: [0x2c4d9b, 0x7fb3d5, 0xf4e8c1, 0xf2a04a, 0xc4410c],
  humidity: [0xeaf4e4, 0x9fd3c7, 0x4aa3a6, 0x1d6c85, 0x0b3a63],
  co2: [0xf3ebf5, 0xcfb2de, 0x9a6bbd, 0x6a3a96, 0x35145c],
};

export function climateColor(mode: Exclude<ClimateMode, 'none'>, word: number): number {
  const [lo, hi] = CLIMATE_RANGE[mode];
  const t = Math.min(1, Math.max(0, (climateValue(mode, word) - lo) / (hi - lo)));
  const stops = SCALES[mode];
  const f = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const a = stops[i] as number;
  const b = stops[i + 1] as number;
  const u = f - i;
  const ch = (sh: number): number =>
    Math.round(((a >> sh) & 255) * (1 - u) + ((b >> sh) & 255) * u);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Flags a room label may show (flooded, preferred brood room, ...), as i18n key suffixes. */
export function roomFlagNames(flags: number): string[] {
  const out: string[] = [];
  if ((flags & RoomFlag.FLOODED) !== 0) out.push('flooded');
  if ((flags & RoomFlag.PREFERRED_BROOD) !== 0) out.push('preferredBrood');
  if ((flags & RoomFlag.PREFERRED_PUPA) !== 0) out.push('preferredPupa');
  if ((flags & RoomFlag.UNSTABLE_CEILING_MOIST) !== 0) out.push('unstableCeiling');
  return out;
}
