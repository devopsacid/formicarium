/**
 * Inspect words (ADR-008 section i.5): one Int32 vector describing one entity, sent by the
 * worker at 4 Hz while an inspect id is set. Order is fixed; the sim exports `inspectWords`.
 * Request: `{ type: 'inspect', id }` (0 stops). Read-only, not logged, not an intent.
 */
export const InspectWord = {
  KIND: 0,
  CASTE: 1,
  COLONY: 2,
  LAYER: 3,
  POS_X: 4,
  POS_Y: 5,
  TASK: 6,
  TASK_STATE: 7,
  AGE_TICKS: 8,
  LIFESPAN_TICKS: 9,
  CROP: 10,
  CROP_CAP: 11,
  RESERVE: 12,
  RESERVE_CAP: 13,
  CARRIED_TYPE: 14,
  CARRIED_AMOUNT: 15,
  BROOD_STAGE: 16,
  BROOD_PROGRESS_Q16: 17,
  BROOD_FED: 18,
  BROOD_NEED: 19,
  DESTINED_CASTE: 20,
  DEATH_CAUSE: 21,
  /** theta_ind[0..7] at 22..29. */
  THETA_IND_FIRST: 22,
  /** theta_eff[0..7] at 30..37. */
  THETA_EFF_FIRST: 30,
  /** Protocol 4 (ADR-009 section 8.1): nest row of the entity (0 until the sim writes it). */
  NEST: 38,
  /** Body length in 0.1 mm (0 = unknown). */
  SIZE_TENTH_MM: 39,
} as const;
export const INSPECT_THETA_COUNT = 8;
/** Words in an inspect vector (protocol 4). Protocol 3 sent `INSPECT_WORDS_V3` = 38; decoded too. */
export const INSPECT_WORDS = 40;
export const INSPECT_WORDS_V3 = 38;

/** `kind` word values: the sim's store `Kind` (1 worker .. 6 corpse; 0 is a free slot). */
export const InspectKindId = {
  WORKER: 1,
  QUEEN: 2,
  MALE: 3,
  GYNE: 4,
  BROOD: 5,
  CORPSE: 6,
} as const;

/** Entity id 0 is "none" in an inspect request (ids carry a generation, ADR-003). */
export const INSPECT_STOP_ID = 0;

export interface InspectInfo {
  kind: number;
  caste: number;
  colony: number;
  layer: number;
  posX: number;
  posY: number;
  task: number;
  taskState: number;
  ageTicks: number;
  lifespanTicks: number;
  crop: number;
  cropCap: number;
  reserve: number;
  reserveCap: number;
  carriedType: number;
  carriedAmount: number;
  broodStage: number;
  broodProgressQ16: number;
  broodFed: number;
  broodNeed: number;
  destinedCaste: number;
  deathCause: number;
  thetaInd: number[];
  thetaEff: number[];
  nest: number;
  sizeTenthMm: number;
}

export function decodeInspectWords(words: Int32Array): InspectInfo {
  if (words.length !== INSPECT_WORDS && words.length !== INSPECT_WORDS_V3)
    throw new Error(`inspect needs ${INSPECT_WORDS} words`);
  const hasTail = words.length === INSPECT_WORDS;
  const w = (i: number): number => words[i] as number;
  return {
    kind: w(InspectWord.KIND),
    caste: w(InspectWord.CASTE),
    colony: w(InspectWord.COLONY),
    layer: w(InspectWord.LAYER),
    posX: w(InspectWord.POS_X),
    posY: w(InspectWord.POS_Y),
    task: w(InspectWord.TASK),
    taskState: w(InspectWord.TASK_STATE),
    ageTicks: w(InspectWord.AGE_TICKS),
    lifespanTicks: w(InspectWord.LIFESPAN_TICKS),
    crop: w(InspectWord.CROP),
    cropCap: w(InspectWord.CROP_CAP),
    reserve: w(InspectWord.RESERVE),
    reserveCap: w(InspectWord.RESERVE_CAP),
    carriedType: w(InspectWord.CARRIED_TYPE),
    carriedAmount: w(InspectWord.CARRIED_AMOUNT),
    broodStage: w(InspectWord.BROOD_STAGE),
    broodProgressQ16: w(InspectWord.BROOD_PROGRESS_Q16),
    broodFed: w(InspectWord.BROOD_FED),
    broodNeed: w(InspectWord.BROOD_NEED),
    destinedCaste: w(InspectWord.DESTINED_CASTE),
    deathCause: w(InspectWord.DEATH_CAUSE),
    thetaInd: Array.from(
      words.subarray(InspectWord.THETA_IND_FIRST, InspectWord.THETA_IND_FIRST + 8),
    ),
    thetaEff: Array.from(
      words.subarray(InspectWord.THETA_EFF_FIRST, InspectWord.THETA_EFF_FIRST + 8),
    ),
    nest: hasTail ? w(InspectWord.NEST) : 0,
    sizeTenthMm: hasTail ? w(InspectWord.SIZE_TENTH_MM) : 0,
  };
}

export function encodeInspectWords(
  info: InspectInfo,
  out = new Int32Array(INSPECT_WORDS),
): Int32Array {
  out[InspectWord.KIND] = info.kind;
  out[InspectWord.CASTE] = info.caste;
  out[InspectWord.COLONY] = info.colony;
  out[InspectWord.LAYER] = info.layer;
  out[InspectWord.POS_X] = info.posX;
  out[InspectWord.POS_Y] = info.posY;
  out[InspectWord.TASK] = info.task;
  out[InspectWord.TASK_STATE] = info.taskState;
  out[InspectWord.AGE_TICKS] = info.ageTicks;
  out[InspectWord.LIFESPAN_TICKS] = info.lifespanTicks;
  out[InspectWord.CROP] = info.crop;
  out[InspectWord.CROP_CAP] = info.cropCap;
  out[InspectWord.RESERVE] = info.reserve;
  out[InspectWord.RESERVE_CAP] = info.reserveCap;
  out[InspectWord.CARRIED_TYPE] = info.carriedType;
  out[InspectWord.CARRIED_AMOUNT] = info.carriedAmount;
  out[InspectWord.BROOD_STAGE] = info.broodStage;
  out[InspectWord.BROOD_PROGRESS_Q16] = info.broodProgressQ16;
  out[InspectWord.BROOD_FED] = info.broodFed;
  out[InspectWord.BROOD_NEED] = info.broodNeed;
  out[InspectWord.DESTINED_CASTE] = info.destinedCaste;
  out[InspectWord.DEATH_CAUSE] = info.deathCause;
  for (let k = 0; k < INSPECT_THETA_COUNT; k++) {
    out[InspectWord.THETA_IND_FIRST + k] = info.thetaInd[k] ?? 0;
    out[InspectWord.THETA_EFF_FIRST + k] = info.thetaEff[k] ?? 0;
  }
  if (out.length >= INSPECT_WORDS) {
    out[InspectWord.NEST] = info.nest;
    out[InspectWord.SIZE_TENTH_MM] = info.sizeTenthMm;
  }
  return out;
}
