/**
 * Visual codes (ADR-008 section i.3): the snapshot `visual` byte is `kindCode << 4 | detail`.
 * The sim helper `visualCode(i)` produces it; renderers decode it with the functions below.
 */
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

/** Queen detail nibble: 0 = in the chamber, 1 = walking (layout 3, emigrating). */
export const QueenVisual = { STILL: 0, WALKING: 1 } as const;

/** Larva detail bits. */
export const LarvaVisual = { HUNGRY: 1, STALLED: 2 } as const;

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
