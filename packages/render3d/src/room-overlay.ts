/**
 * The room layer of the 3D slice (nest-detail-view 3.1): an RGBA plane the size of the soil
 * texture that holds the climate fill of the rooms and a 1-cell outline in the department colour
 * (a dashed light outline for a room without a department), blended over the soil in the slice
 * shader. The department tint itself is already baked into the soil texture. Pure.
 */
import {
  SOIL_HEADROOM_CELLS,
  soilGrains,
  soilMirrorCell,
  type SoilMirror,
} from '@formicarium/protocol';
import { ZONE_COLORS } from '@formicarium/render/nest-geometry';
import {
  climateColor,
  climateOf,
  climateWord,
  type RoomColourMode,
} from '@formicarium/render/soil-geometry';

/** Alpha of the climate fill, as the 2D renderer draws it. */
export const CLIMATE_FILL_ALPHA = 0.6;
const OUTLINE_ALPHA = 0.95;
/** Outline of a room without a department, and its alpha. */
export const GENERAL_OUTLINE = 0xe8d9b5;
const GENERAL_ALPHA = 0.7;
/** Dashes of the general outline: cells drawn, then cells skipped. */
const DASH_ON = 3;
const DASH_OFF = 2;

function put(out: Uint8Array, wa: number, x: number, row: number, color: number, a: number): void {
  const o = (row * wa + x) * 4;
  out[o] = (color >> 16) & 255;
  out[o + 1] = (color >> 8) & 255;
  out[o + 2] = color & 255;
  out[o + 3] = Math.round(a * 255);
}

/** Paint the room layer of `m` for `mode` into `out` (`wa * ha * 4` bytes); clears it first. */
export function paintRoomOverlay(m: SoilMirror, mode: RoomColourMode, out: Uint8Array): void {
  out.fill(0);
  const scale = climateOf(mode);
  for (const room of m.rooms) {
    if (scale !== null) {
      const color = climateColor(scale, climateWord(scale, room));
      for (let y = room.y0; y < room.y1; y++) {
        for (let x = room.x0; x < room.x1; x++) {
          if (soilGrains(soilMirrorCell(m, x, y).soil) === 0)
            put(out, m.wa, x, y + SOIL_HEADROOM_CELLS, color, CLIMATE_FILL_ALPHA);
        }
      }
    }
    const tint = ZONE_COLORS[room.tag];
    const colour = tint ?? GENERAL_OUTLINE;
    const alpha = tint === undefined ? GENERAL_ALPHA : OUTLINE_ALPHA;
    const edge = (x: number, y: number, along: number): void => {
      if (tint === undefined && along % (DASH_ON + DASH_OFF) >= DASH_ON) return;
      put(out, m.wa, x, y + SOIL_HEADROOM_CELLS, colour, alpha);
    };
    for (let x = room.x0; x < room.x1; x++) {
      edge(x, room.y0, x - room.x0);
      edge(x, room.y1 - 1, x - room.x0);
    }
    for (let y = room.y0; y < room.y1; y++) {
      edge(room.x0, y, y - room.y0);
      edge(room.x1 - 1, y, y - room.y0);
    }
  }
}
