import { EntityFlag, Hdr, SIM_MS_PER_TICK, type SlotViews } from '@formicarium/protocol';

/** Interpolation weight of the newest tick (ADR-004 section 4). */
export function computeAlpha(
  nowMs: number,
  arrivalMs: number,
  speed: number,
  paused: boolean,
): number {
  if (paused) return 1;
  const level = speed > 0 ? speed : 1;
  const a = (nowMs - arrivalMs) / (SIM_MS_PER_TICK / level);
  return a < 0 ? 0 : a > 1 ? 1 : a;
}

/** Shortest signed arc between two binary angles (65,536 steps per turn). */
export function headingDelta(h0: number, h1: number): number {
  return ((h1 - h0 + 32768) & 0xffff) - 32768;
}

/**
 * Write interpolated positions of all alive entities into `out` as x, y pairs in pu and
 * return how many were written. Entities alive in both slots with equal `gen` are lerped;
 * others are drawn at the latest position. `out` needs room for 2 * hwm floats.
 */
export function interpolatePositions(
  latest: SlotViews,
  prev: SlotViews | null,
  alpha: number,
  out: Float32Array,
): number {
  const hwm = Math.min(latest.header[Hdr.HWM] as number, latest.capacity);
  const prevHwm = prev ? Math.min(prev.header[Hdr.HWM] as number, prev.capacity) : 0;
  const { posX, posY, gen, flags } = latest;
  let n = 0;
  for (let i = 0; i < hwm; i++) {
    if (((flags[i] as number) & EntityFlag.ALIVE) === 0) continue;
    let x = posX[i] as number;
    let y = posY[i] as number;
    if (
      prev !== null &&
      i < prevHwm &&
      ((prev.flags[i] as number) & EntityFlag.ALIVE) !== 0 &&
      prev.gen[i] === gen[i]
    ) {
      const x0 = prev.posX[i] as number;
      const y0 = prev.posY[i] as number;
      x = x0 + (x - x0) * alpha;
      y = y0 + (y - y0) * alpha;
    }
    out[n++] = x;
    out[n++] = y;
  }
  return n >> 1;
}

/** Output columns of `interpolateAnts`, each with room for `hwm` entries. */
export interface AntColumns {
  /** cm */
  x: Float32Array;
  y: Float32Array;
  /** radians: 0 = +x, increasing towards +y (Pixi rotation convention, y down) */
  rot: Float32Array;
  carrying: Uint8Array;
  /** Visual code (`kind << 4 | detail`, ADR-008 i.3) and entity flags, copied from the snapshot. */
  visual: Uint8Array;
  flags: Uint8Array;
  /** Colony of each entity (snapshot `colony` byte): the war tint. */
  colony: Uint8Array;
}

const TWO_PI = Math.PI * 2;
const HEADING_TO_RAD = TWO_PI / 65536;
const PU_PER_CM = 256;

/**
 * Interpolate position (lerp) and heading (shortest arc) of alive entities on `layer`, convert
 * to cm and radians and optionally keep only those inside `rect` (cm). Returns the count.
 * Entities not alive in both slots, or with a different `gen`, are drawn at the latest state.
 */
export function interpolateAnts(
  latest: SlotViews,
  prev: SlotViews | null,
  alpha: number,
  out: AntColumns,
  rect: { x0: number; y0: number; x1: number; y1: number } | null,
  layer: number,
): number {
  const hwm = Math.min(latest.header[Hdr.HWM] as number, latest.capacity);
  const prevHwm = prev ? Math.min(prev.header[Hdr.HWM] as number, prev.capacity) : 0;
  const { posX, posY, heading, gen, flags } = latest;
  let n = 0;
  for (let i = 0; i < hwm; i++) {
    const f = flags[i] as number;
    if ((f & EntityFlag.ALIVE) === 0 || latest.layer[i] !== layer) continue;
    let x = posX[i] as number;
    let y = posY[i] as number;
    let h = heading[i] as number;
    if (
      prev !== null &&
      i < prevHwm &&
      ((prev.flags[i] as number) & EntityFlag.ALIVE) !== 0 &&
      prev.gen[i] === gen[i] &&
      prev.layer[i] === latest.layer[i] // a crossing is a jump to the portal, not a glide
    ) {
      const x0 = prev.posX[i] as number;
      const y0 = prev.posY[i] as number;
      const h0 = prev.heading[i] as number;
      x = x0 + (x - x0) * alpha;
      y = y0 + (y - y0) * alpha;
      h = h0 + headingDelta(h0, h) * alpha;
    }
    const xc = x / PU_PER_CM;
    const yc = y / PU_PER_CM;
    if (rect !== null && (xc < rect.x0 || xc > rect.x1 || yc < rect.y0 || yc > rect.y1)) continue;
    out.x[n] = xc;
    out.y[n] = yc;
    out.rot[n] = h * HEADING_TO_RAD;
    out.carrying[n] = (f & EntityFlag.CARRYING) !== 0 ? 1 : 0;
    out.visual[n] = latest.visual[i] as number;
    out.flags[n] = f;
    out.colony[n] = latest.colony[i] as number;
    n++;
  }
  return n;
}
