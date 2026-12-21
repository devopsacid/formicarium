/**
 * What the ant systems read of the predators (ADR-015 addendum C): the alarm field of each colony
 * for the panic turn, the bird disc while the bird strikes, and the nest hold flags. Plain
 * numbers, written by the predator system and read by `ants.ts`, `allocation.ts`.
 */
import { MAX_NESTS } from '../nest.ts';

export class PanicState {
  /** Per colony, the field index of its alarm field, -1 when none. */
  readonly alarmField: Int32Array;
  /** A forager panics when its stronger antenna reads at least this (war.json `detectUnits`). */
  readonly detectUnits: number;
  /** 1 while the bird is STRIKING: foragers inside the disc turn away from its centre. */
  birdActive = 0;
  birdX = 0;
  birdY = 0;
  /** Squared radius of the disc, pu squared (a double: up to 2.4e8). */
  birdR2 = 0;
  /** Per nest row, 1 while the alarm at the entrance holds idle ants inside (scratch, not state). */
  readonly nestHold = new Uint8Array(MAX_NESTS);

  constructor(colonyCount: number, detectUnits: number) {
    this.alarmField = new Int32Array(colonyCount).fill(-1);
    this.detectUnits = detectUnits;
  }
}
