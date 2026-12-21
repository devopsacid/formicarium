import { fmix32, mixH } from './murmur.ts';

/** System ids for RNG keys and phase registration (ADR-002 section 5). Values never reused. */
export const SystemId = {
  INTENTS: 1,
  ENV: 2,
  FIELDS: 3,
  SENSING: 4,
  DECISION: 5,
  MOVEMENT: 6,
  INTERACT: 7,
  PHYSIO: 8,
  COLONY: 9,
  POPULATION: 10,
  WORLDGEN: 11,
  SPAWN: 12,
  // M1 (ADR-008): ids fixed by lane S2-A; the systems arrive with the later work packages
  TASKS: 13,
  TROPH: 14,
  QUEEN: 15,
  BROOD: 16,
  DEATH: 17,
  // 18-21 stay reserved for ADR-009 (BUD, RELOCATE, CASTE, PROCESS)
  // M2 (ADR-006 section 12): fixed by lane M2-K, the systems arrive with M2-G, M2-F and M2-H
  DIG: 22,
  SOIL: 23,
  FOUND: 24,
  DISEASE: 25,
  // war slice (ADR-011 section 3.2)
  COMBAT: 26,
  WAR_AI: 27,
  WAR: 28,
  WAR_SPAWN: 29,
  // predators (ADR-015 section 2.1): drawn with `systemKey(id, 1)`, store 1 = the animals
  PREDATOR: 30,
  PREDATOR_SPAWN: 31,
  BIRD: 32,
} as const;
export type SystemId = (typeof SystemId)[keyof typeof SystemId];

/** `system` word of a draw key: `systemId | (storeId << 16)`; store 0 = ants (ADR-003). */
export function systemKey(systemId: number, storeId: number): number {
  return systemId | (storeId << 16);
}

/**
 * Counter-based draw: uint32 for (seed, system, tick, entity, draw). No state; results do not
 * depend on iteration order or on skipped agents. `draw` counts from 0 per (system, tick,
 * entity) in code order.
 */
export function rand(
  seed: number,
  system: number,
  tick: number,
  entity: number,
  draw: number,
): number {
  let h = seed | 0;
  h = mixH(h, system);
  h = mixH(h, tick);
  h = mixH(h, entity);
  h = mixH(h, draw);
  return fmix32(h ^ 20);
}

/**
 * `rand` into `out[at]`. A uint32 above 2^30 is not a small integer, so returning it from a call
 * V8 does not inline allocates a heap number; a typed-array store does not (tick path callers).
 */
export const randCell = new Uint32Array(1);

/** `rand` into the shared `randCell[0]` (synchronous use only: read it before the next draw). */
export function randTo(
  seed: number,
  system: number,
  tick: number,
  entity: number,
  draw: number,
): void {
  let h = seed | 0;
  h = mixH(h, system);
  h = mixH(h, tick);
  h = mixH(h, entity);
  h = mixH(h, draw);
  randCell[0] = fmix32(h ^ 20);
}

export function randInto(
  out: Uint32Array,
  at: number,
  seed: number,
  system: number,
  tick: number,
  entity: number,
  draw: number,
): void {
  let h = seed | 0;
  h = mixH(h, system);
  h = mixH(h, tick);
  h = mixH(h, entity);
  h = mixH(h, draw);
  out[at] = fmix32(h ^ 20);
}
