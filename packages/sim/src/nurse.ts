/**
 * NURSE task (ADR-008 sections e.1 and c): carries prey portions from the nest store to hungry
 * larvae and to the queen. This file holds the hook interfaces first; the task follows.
 */

/** What nurses need from the brood system (S1-C `BroodSystem` implements both methods). */
export interface BroodHooks {
  /** True when larva `i` is short of protein by more than half a portion. */
  hungry(i: number): boolean;
  /**
   * Credit protein (and sugar) that a nurse brought to larva `i`; returns the protein accepted
   * (capped at the larva's remaining need).
   */
  feedLarva(i: number, proteinNg: number, sugarNg?: number): number;
}

/** What nurses need from the queen. */
export interface QueenHooks {
  /** True when the queen's protein buffer wants a portion. */
  hungry(i: number): boolean;
  /** Credit protein to the queen's buffer; returns what she accepted. */
  feed(i: number, proteinNg: number): number;
}

export interface NurseHooks {
  brood: BroodHooks | null;
  queen: QueenHooks | null;
}
