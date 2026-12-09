/** Tick scheduler pieces (ADR-003 section 4): phases, step pre-pass, staggering. */
import type { SpeedLevel } from '@formicarium/protocol';
import type { SystemId } from './rng.ts';
import type { AntColumns, AntStore } from './store.ts';
import { Flag } from './store.ts';

/** Spec section 13 order; 'commit' (deferred structural changes) sits before 'publish'. */
export const TICK_PHASES = [
  'intents',
  'env',
  'fields',
  'sensing',
  'decision',
  'movement',
  'interactions',
  'physiology',
  'colony',
  'population',
  'commit',
  'publish',
] as const;
export type TickPhase = (typeof TICK_PHASES)[number];

/** Chunk rectangle (128 cm chunks, `pos >> 15`) plus layer; inclusive; set only by intents. */
export interface FocusRect {
  layer: number;
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
}

export interface TickContext {
  readonly tick: number;
  readonly seed: number;
  /** True while speed level 10 is active (set by a logged intent). */
  readonly reducedDetail: boolean;
  readonly focus: FocusRect;
}

/** The world a system sees; extended by later lanes (field chunks, tables, colony). */
export interface SystemWorld {
  readonly ants: AntStore;
}
export interface System<W = SystemWorld> {
  readonly id: SystemId;
  run(ctx: TickContext, w: W): void;
}

export const FOCUS_MARGIN_CHUNKS = 1;
/** Largest chunk index of a non-negative int32 position (`2^31 >> 15` is 65536, exclusive). */
export const DEFAULT_FOCUS_MAX_CHUNK = 65_535;

/** Default focus: everything on layer 0 is near, so 10x changes nothing until a focus intent. */
export function createFocus(): FocusRect {
  return { layer: 0, cx0: 0, cy0: 0, cx1: DEFAULT_FOCUS_MAX_CHUNK, cy1: DEFAULT_FOCUS_MAX_CHUNK };
}

export function reducedDetailForSpeed(level: SpeedLevel): boolean {
  return level === 10;
}

/**
 * Staggered cadence: true if some tick in the step window `[tick, tick + dt - 1]` has
 * `(i + tau) % n === 0`. With dt = 1 this is `(i + tick) % n === 0`. Never coerce `tick`.
 */
export function due(i: number, tick: number, dt: number, n: number): boolean {
  return (n - ((i + tick) % n)) % n < dt;
}

/**
 * First slot of a strided scan at dt = 1: the smallest `i >= 0` with `(i + tick) % n === 0`
 * (`due` for every slot with dt = 1). Visit `start, start + n, ...` in ascending order, which
 * is the order of the full scan. Valid only while no slot has dt > 1 (no reduced detail).
 */
export function dueStart(tick: number, n: number): number {
  return (n - (tick % n)) % n;
}

export function isFar(layer: number, posX: number, posY: number, focus: FocusRect): boolean {
  if (layer !== focus.layer) return true;
  const cx = posX >> 15;
  const cy = posY >> 15;
  return (
    cx < focus.cx0 - FOCUS_MARGIN_CHUNKS ||
    cx > focus.cx1 + FOCUS_MARGIN_CHUNKS ||
    cy < focus.cy0 - FOCUS_MARGIN_CHUNKS ||
    cy > focus.cy1 + FOCUS_MARGIN_CHUNKS
  );
}

/**
 * Step pre-pass (end of phase 1): sets `stepDt` (0 = skip) and `nextStepTick` for every alive,
 * non-DYING slot. A far agent at 10x steps every fifth tick with a five-tick dt; its first far
 * step spreads phases by `1 + (i + tick) % 5`.
 */
export function stepPrepass(
  cols: Pick<AntColumns, 'flags' | 'layer' | 'posX' | 'posY' | 'nextStepTick' | 'stepDt'>,
  hwm: number,
  tick: number,
  reducedDetail: boolean,
  focus: FocusRect,
): void {
  const { flags, layer, posX, posY, nextStepTick, stepDt } = cols;
  for (let i = 0; i < hwm; i++) {
    const f = flags[i] as number;
    if ((f & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) {
      stepDt[i] = 0;
      continue;
    }
    if (tick < (nextStepTick[i] as number)) {
      stepDt[i] = 0;
      continue;
    }
    const far =
      reducedDetail && isFar(layer[i] as number, posX[i] as number, posY[i] as number, focus);
    const dt = !far ? 1 : (f & Flag.FAR) !== 0 ? 5 : 1 + ((i + tick) % 5);
    flags[i] = far ? f | Flag.FAR : f & ~Flag.FAR;
    stepDt[i] = dt;
    nextStepTick[i] = tick + dt;
  }
}
