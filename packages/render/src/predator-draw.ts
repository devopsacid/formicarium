/**
 * What the renderers draw of the predators (ADR-015 section 6.2 and section 9, lane PRED-R): pure
 * functions and preallocated state over the snapshot slot, shared by the Pixi view and the three.js
 * layer. No Pixi, no three.js, no allocation per frame.
 *
 * - Hunters: the animal rows (`AnimalKind` 1..3) alive on the viewed layer, interpolated like ants
 *   (same `gen` in both slots). The state cue and the fade of a row come from `PredatorState`.
 * - The bird has no row: its ground shadow comes from the aggregate words (`BIRD_STATE`,
 *   `BIRD_X`, `BIRD_Y`, `BIRD_RADIUS_PU`, `BIRD_PHASE_TICKS`).
 * - The kill-site marker comes from `PRED_LAST_KILL_TICK`, `_X` and `_Y`.
 * With the run's predator flag off (`PRED_ENABLED` bit 0) or a layout-5 slot, everything is empty.
 */
import {
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  AnimalCol,
  AnimalKind,
  AnimalRowFlag,
  Agg,
  BirdState,
  Hdr,
  PU_PER_CM,
  PredEnabledBit,
  PredatorState,
  type SlotViews,
} from '@formicarium/protocol';
import { headingDelta } from './interpolate.ts';

export { ANIMAL_MIN_PX, ANIMAL_PICK_PX, ANIMAL_SPAN_CM, animalBoost } from './predator-size.ts';

/** A SHELTER row (inactive predator at its anchor) is drawn half-faded (addendum A). */
export const SHELTER_FADE = 0.5;
/** HIDE lasts `hideS` = 5 s = 50 ticks; the row fades out over it (addendum A). */
export const HIDE_TICKS = 50;
/** The bird warning (`warningS` 3) and the leaving phase last 30 ticks. */
export const BIRD_FADE_TICKS = 30;
/** Darkness of the circling shadow at the start of the warning and at its end; striking is 1. */
export const BIRD_WARN_FROM = 0.25;
export const BIRD_WARN_TO = 0.7;
/** The bird's own shadow flies a circle of this share of the area radius. */
export const BIRD_ORBIT_SHARE = 0.55;
/** Wing span of the bird shadow as a share of the area radius. */
export const BIRD_WING_SHARE = 0.4;
/** Radians per tick of the bird shadow along its circle. */
export const BIRD_ORBIT_RAD_PER_TICK = 0.12;
/** The kill-site marker: full for 20 ticks, gone after 150 (15 s), edge length in cm. */
export const KILL_FULL_TICKS = 20;
export const KILL_GONE_TICKS = 150;
export const KILL_MARK_CM = 3;

/** The cue a state draws under the body: nothing, a ring (creeping), a burst (the strike), a pad (eating). */
export const Cue = { NONE: 0, STALK: 1, STRIKE: 2, HANDLE: 3 } as const;
export type Cue = (typeof Cue)[keyof typeof Cue];

export function cueOf(state: number): Cue {
  switch (state) {
    case PredatorState.STALK:
      return Cue.STALK;
    case PredatorState.STRIKE:
      return Cue.STRIKE;
    case PredatorState.HANDLE:
      return Cue.HANDLE;
    default:
      return Cue.NONE;
  }
}

/** True when the slot carries an animal block and the run's flag is on (nothing is created otherwise). */
export function predatorsOn(views: SlotViews | null | undefined): views is SlotViews {
  if (views === null || views === undefined || views.animals === undefined) return false;
  return ((views.aggregates[Agg.PRED_ENABLED] as number) & PredEnabledBit.ENABLED) !== 0;
}

/** Sim tick of the displayed moment, fractional: between the previous and the latest snapshot. */
export function frameTick(latest: SlotViews, prev: SlotViews | null, alpha: number): number {
  const t1 = latest.header[Hdr.TICK] as number;
  if (prev === null) return t1;
  const t0 = prev.header[Hdr.TICK] as number;
  return t0 < t1 ? t0 + (t1 - t0) * alpha : t1;
}

export interface AnimalDraw {
  /** Rows to draw. */
  n: number;
  /** Row index (snapshot animal slot) of each drawn animal. */
  slot: Uint8Array;
  kind: Uint8Array;
  state: Uint8Array;
  /** `AnimalRowFlag` bits. */
  flags: Uint8Array;
  /** cm and radians (0 = +x, towards +y, as the ants). */
  x: Float32Array;
  y: Float32Array;
  rot: Float32Array;
  /** 0..1: how solid the row is (SHELTER half, HIDE fading out, else 1). */
  fade: Float32Array;
}

const HEADING_TO_RAD = (Math.PI * 2) / 65536;

/** Decodes and interpolates the animal rows into preallocated columns. */
export class AnimalInterpolator {
  readonly out: AnimalDraw = {
    n: 0,
    slot: new Uint8Array(ANIMAL_ROWS),
    kind: new Uint8Array(ANIMAL_ROWS),
    state: new Uint8Array(ANIMAL_ROWS),
    flags: new Uint8Array(ANIMAL_ROWS),
    x: new Float32Array(ANIMAL_ROWS),
    y: new Float32Array(ANIMAL_ROWS),
    rot: new Float32Array(ANIMAL_ROWS),
    fade: new Float32Array(ANIMAL_ROWS),
  };
  /** Generation of the HIDE a row was last seen in (-1 none) and the tick it began. */
  private readonly hideGen = new Int32Array(ANIMAL_ROWS).fill(-1);
  private readonly hideSince = new Float64Array(ANIMAL_ROWS);

  /** Fill `out` for `layer` and return the count. `alpha` is the weight of the latest snapshot. */
  update(latest: SlotViews, prev: SlotViews | null, alpha: number, layer = 0): number {
    const o = this.out;
    o.n = 0;
    if (!predatorsOn(latest)) return 0;
    const hwm = Math.min(Math.max(latest.aggregates[Agg.PRED_HWM] as number, 0), ANIMAL_ROWS);
    const w = latest.animals;
    const pw = prev !== null && predatorsOn(prev) ? prev.animals : null;
    const prevHwm =
      pw === null || prev === null
        ? 0
        : Math.min(Math.max(prev.aggregates[Agg.PRED_HWM] as number, 0), ANIMAL_ROWS);
    const tick = frameTick(latest, prev, alpha);
    let n = 0;
    for (let i = 0; i < ANIMAL_ROWS; i++) {
      const at = i * ANIMAL_ROW_WORDS;
      const ks = w[at + AnimalCol.KIND_STATE] as number;
      const kind = ks & 0xff;
      const flags = (ks >>> 24) & 0xff;
      if (i >= hwm || (flags & AnimalRowFlag.ALIVE) === 0) {
        this.hideGen[i] = -1;
        continue;
      }
      if (kind < AnimalKind.WOLF_SPIDER || kind > AnimalKind.GROUND_BEETLE) continue;
      if (((ks >>> 16) & 0xff) !== layer) continue;
      const hg = w[at + AnimalCol.HEADING_GEN] as number;
      const gen = (hg >>> 16) & 0xffff;
      const state = (ks >>> 8) & 0xff;
      let x = w[at + AnimalCol.POS_X] as number;
      let y = w[at + AnimalCol.POS_Y] as number;
      let h = hg & 0xffff;
      if (pw !== null && i < prevHwm) {
        const pat = i * ANIMAL_ROW_WORDS;
        const pks = pw[pat + AnimalCol.KIND_STATE] as number;
        const phg = pw[pat + AnimalCol.HEADING_GEN] as number;
        if (
          ((pks >>> 24) & AnimalRowFlag.ALIVE) !== 0 &&
          (pks & 0xff) === kind &&
          ((phg >>> 16) & 0xffff) === gen
        ) {
          const x0 = pw[pat + AnimalCol.POS_X] as number;
          const y0 = pw[pat + AnimalCol.POS_Y] as number;
          const h0 = phg & 0xffff;
          x = x0 + (x - x0) * alpha;
          y = y0 + (y - y0) * alpha;
          h = h0 + headingDelta(h0, h) * alpha;
        }
      }
      let fade = 1;
      if (state === PredatorState.SHELTER) {
        fade = SHELTER_FADE;
        this.hideGen[i] = -1;
      } else if (state === PredatorState.HIDE) {
        if (this.hideGen[i] !== gen) {
          this.hideGen[i] = gen;
          this.hideSince[i] = tick;
        }
        fade = 1 - (tick - (this.hideSince[i] as number)) / HIDE_TICKS;
        fade = fade < 0 ? 0 : fade > 1 ? 1 : fade;
        if (fade <= 0) continue;
      } else this.hideGen[i] = -1;
      o.slot[n] = i;
      o.kind[n] = kind;
      o.state[n] = state;
      o.flags[n] = flags;
      o.x[n] = x / PU_PER_CM;
      o.y[n] = y / PU_PER_CM;
      o.rot[n] = h * HEADING_TO_RAD;
      o.fade[n] = fade;
      n++;
    }
    o.n = n;
    return n;
  }
}

export interface BirdDraw {
  on: boolean;
  /** Centre and radius of the danger area, cm. */
  x: number;
  y: number;
  radiusCm: number;
  /** Darkness 0..1 of the area shadow: fades in while circling, solid while striking, out while leaving. */
  strength: number;
  /** The bird's own shadow, flying a circle in the area: centre, heading (rad) and wing span (cm). */
  wingX: number;
  wingY: number;
  wingRot: number;
  wingCm: number;
}

export function newBirdDraw(): BirdDraw {
  return {
    on: false,
    x: 0,
    y: 0,
    radiusCm: 0,
    strength: 0,
    wingX: 0,
    wingY: 0,
    wingRot: 0,
    wingCm: 0,
  };
}

/**
 * The bird's shadow for this snapshot pair. `tick` is `frameTick` (the shadow's flight is a
 * function of it); `still` freezes the flight (reduced motion).
 */
export function birdDraw(
  latest: SlotViews | null,
  tick: number,
  alpha: number,
  still: boolean,
  out: BirdDraw,
): void {
  out.on = false;
  out.strength = 0;
  if (!predatorsOn(latest)) return;
  const a = latest.aggregates;
  const state = a[Agg.BIRD_STATE] as number;
  const radius = (a[Agg.BIRD_RADIUS_PU] as number) / PU_PER_CM;
  if (state === BirdState.NONE || radius <= 0) return;
  const left = Math.max((a[Agg.BIRD_PHASE_TICKS] as number) - alpha, 0);
  let s: number;
  if (state === BirdState.CIRCLING) {
    const t = 1 - Math.min(left / BIRD_FADE_TICKS, 1);
    s = BIRD_WARN_FROM + (BIRD_WARN_TO - BIRD_WARN_FROM) * t;
  } else if (state === BirdState.STRIKING) s = 1;
  else if (state === BirdState.LEAVING) s = Math.min(left / BIRD_FADE_TICKS, 1);
  else return;
  out.on = s > 0;
  out.strength = s;
  const x = (a[Agg.BIRD_X] as number) / PU_PER_CM;
  const y = (a[Agg.BIRD_Y] as number) / PU_PER_CM;
  out.x = x;
  out.y = y;
  out.radiusCm = radius;
  const ang = still ? 0 : tick * BIRD_ORBIT_RAD_PER_TICK;
  const r = radius * BIRD_ORBIT_SHARE;
  out.wingX = x + Math.cos(ang) * r;
  out.wingY = y + Math.sin(ang) * r;
  out.wingRot = ang + Math.PI / 2;
  out.wingCm = radius * BIRD_WING_SHARE;
}

export interface KillDraw {
  on: boolean;
  x: number;
  y: number;
  /** 1 for the first ticks, then fading to 0. */
  alpha: number;
}

export function newKillDraw(): KillDraw {
  return { on: false, x: 0, y: 0, alpha: 0 };
}

/** The kill-site marker (words `PRED_LAST_KILL_*`): shown for `KILL_GONE_TICKS` after the kill. */
export function killDraw(latest: SlotViews | null, tick: number, out: KillDraw): void {
  out.on = false;
  out.alpha = 0;
  if (!predatorsOn(latest)) return;
  const a = latest.aggregates;
  const at = a[Agg.PRED_LAST_KILL_TICK] as number;
  if (at < 0) return;
  const age = tick - at;
  if (age < 0 || age >= KILL_GONE_TICKS) return;
  out.on = true;
  out.alpha =
    age <= KILL_FULL_TICKS ? 1 : 1 - (age - KILL_FULL_TICKS) / (KILL_GONE_TICKS - KILL_FULL_TICKS);
  out.x = (a[Agg.PRED_LAST_KILL_X] as number) / PU_PER_CM;
  out.y = (a[Agg.PRED_LAST_KILL_Y] as number) / PU_PER_CM;
}
