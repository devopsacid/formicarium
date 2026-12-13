/**
 * Visual codes (ADR-008 section i.3): the snapshot `visual` byte is `kindCode << 4 | detail`.
 * The sim helper `visualCode(i)` produces it; renderers decode it with the functions below.
 */
import { TaskId } from './aggregates-v2.ts';
import { EntityFlag } from './snapshot-layout.ts';

export const KindCode = {
  WORKER: 0,
  QUEEN: 1,
  EGG: 2,
  LARVA: 3,
  PUPA: 4,
  CORPSE: 5,
  MALE: 6,
  GYNE: 7,
} as const;
export type KindCode = (typeof KindCode)[keyof typeof KindCode];

/** Worker detail nibble. */
export const WorkerVisual = {
  IDLE: 0,
  FORAGE_OUTBOUND: 1,
  CARRYING_SUGAR: 2,
  CARRYING_PREY: 3,
  RETURNING_EMPTY: 4,
  NURSE: 5,
  NURSE_WITH_PORTION: 6,
  UNDERTAKER: 7,
  UNDERTAKER_WITH_CORPSE: 8,
  GUARD: 9,
  DIG: 10,
  TROPHALLAXIS: 11,
  CALLOW: 12,
  /** Layout 3 (ADR-009 section 8.1). */
  CARRYING_SEED: 13,
  PROCESSING: 14,
  RELOCATING: 15,
} as const;

/**
 * Queen detail nibble: 0 = in the chamber, 1 = walking (layout 3, emigrating). Layout 4 (ADR-006
 * section 11.2): 2 = digging, 3 = sealed in (founding states 2 to 4 of ADR-006 section 8).
 */
export const QueenVisual = { STILL: 0, WALKING: 1, DIGGING: 2, SEALED_IN: 3 } as const;

/** Larva detail bits. */
export const LarvaVisual = { HUNGRY: 1, STALLED: 2 } as const;

/**
 * Brood detail bit 3 (layout 4): the egg, larva or pupa is carried by a nurse. Larva bits 1 and 2
 * keep their meaning; the bit is independent of them.
 */
export const BroodVisual = { CARRIED: 8 } as const;

/**
 * `carried` column values, the sim's `carriedType` (`Carried` in `packages/sim/src/tasks.ts`,
 * ADR-008 section a.1); 5 and 6 are used from M2 (ADR-006 sections 7.1 and 10.3).
 */
export const CarriedType = {
  NONE: 0,
  SUGAR_LOAD: 1,
  PREY_LOAD: 2,
  PREY_PORTION: 3,
  CORPSE: 4,
  BROOD: 5,
  SOIL: 6,
  /** Seed load (ADR-009 section 4.1 reserves types 7 to 9 for seeds). */
  SEED: 7,
} as const;

/** Corpse detail nibble. */
export const CorpseVisual = { FRESH: 0, CUE: 1, CARRIED: 2, AT_MIDDEN: 3 } as const;

export function packVisual(kind: number, detail: number): number {
  return ((kind & 15) << 4) | (detail & 15);
}
export function visualKind(visual: number): number {
  return (visual >> 4) & 15;
}
export function visualDetail(visual: number): number {
  return visual & 15;
}
export interface VisualDecoded {
  kind: number;
  detail: number;
}
export function decodeVisual(visual: number): VisualDecoded {
  return { kind: visualKind(visual), detail: visualDetail(visual) };
}
/** True for a worker carrying a load (sugar, prey or, from layout 3, a seed). */
export function isCarryingVisual(visual: number): boolean {
  if (visualKind(visual) !== KindCode.WORKER) return false;
  const d = visualDetail(visual);
  return (
    d === WorkerVisual.CARRYING_SUGAR ||
    d === WorkerVisual.CARRYING_PREY ||
    d === WorkerVisual.CARRYING_SEED
  );
}

/** True for an egg, larva or pupa that is being carried (layout 4, detail bit 3). */
export function isBroodCarriedVisual(visual: number): boolean {
  const k = visualKind(visual);
  return (
    (k === KindCode.EGG || k === KindCode.LARVA || k === KindCode.PUPA) &&
    (visualDetail(visual) & BroodVisual.CARRIED) !== 0
  );
}

/** `taskOfVisual` result for an entity that is not a worker (ADR-014 section 1.3). */
export const TASK_NONE = 255;

const TASK_OF_WORKER_DETAIL: readonly number[] = [
  TaskId.IDLE, // 0 IDLE
  TaskId.FORAGE, // 1 FORAGE_OUTBOUND
  TaskId.FORAGE, // 2 CARRYING_SUGAR
  TaskId.FORAGE, // 3 CARRYING_PREY
  TaskId.FORAGE, // 4 RETURNING_EMPTY
  TaskId.NURSE, // 5 NURSE
  TaskId.NURSE, // 6 NURSE_WITH_PORTION
  TaskId.UNDERTAKE, // 7 UNDERTAKER
  TaskId.UNDERTAKE, // 8 UNDERTAKER_WITH_CORPSE
  TaskId.GUARD, // 9 GUARD
  TaskId.DIG, // 10 DIG
  TaskId.IDLE, // 11 TROPHALLAXIS
  TaskId.IDLE, // 12 CALLOW
  TaskId.FORAGE, // 13 CARRYING_SEED
  TaskId.STORE, // 14 PROCESSING
  TaskId.IDLE, // 15 RELOCATING (emigration is not a task, ADR-009)
];

/** 256 entries, built once: visual byte to `TaskId`, or `TASK_NONE` for anything but a worker. */
const TASK_OF_VISUAL: Uint8Array = (() => {
  const t = new Uint8Array(256).fill(TASK_NONE);
  for (let d = 0; d < 16; d++) t[(KindCode.WORKER << 4) | d] = TASK_OF_WORKER_DETAIL[d] as number;
  return t;
})();

/**
 * Task of an entity from its snapshot bytes (ADR-014 section 1.3): a `TaskId` 0..8 for a worker,
 * `TASK_NONE` for the queen, brood, corpses and alates. `flags` FIGHTING on a worker gives FIGHT.
 * Pure table lookup: no allocation.
 */
export function taskOfVisual(visual: number, flags: number): number {
  const t = TASK_OF_VISUAL[visual & 255] as number;
  if (t !== TASK_NONE && (flags & EntityFlag.FIGHTING) !== 0) return TaskId.FIGHT;
  return t;
}
