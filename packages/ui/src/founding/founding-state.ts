/**
 * Founding banners and the run-end screen (ADR-006 section 8), derived from the nest-building
 * aggregates (word 463 = the queen's founding state, 6 = run ended; 464 = cause of the last
 * death) and two facts of the page: the colony model is living, and the colony has a nest in
 * the world objects. No DOM.
 *
 * Why LANDED needs the second fact: aggregates words of an older layout read 0, which is also
 * LANDED, and a prebuilt colony has a nest from the start. The queen is waiting for a site only
 * while she is LANDED and no nest row is active yet. OPEN is shown only after the page saw the
 * founding states, so a colony that starts open gets no "founded" banner.
 */
import { FoundingState, type NestBuildPanel } from '@formicarium/protocol';

export interface FoundingModel {
  /** A founding state (1..4) was seen in this run. */
  seenFounding: boolean;
  /** The player picked a site while the queen was LANDED or WALKING. */
  siteChosen: boolean;
  /** The OPEN banner was dismissed. */
  openDismissed: boolean;
  /** The run-end screen was dismissed (keep watching). */
  endedDismissed: boolean;
}

export const initialFounding: FoundingModel = {
  seenFounding: false,
  siteChosen: false,
  openDismissed: false,
  endedDismissed: false,
};

export interface FoundingInput {
  panel: NestBuildPanel | null;
  /** The living colony model runs (colony panel flag). */
  living: boolean;
  /** The world objects list a nest of the colony. */
  nestAvailable: boolean;
}

/** The founding state the page acts on, or null when the run has no founding story. */
export function foundingPhase(input: FoundingInput, model: FoundingModel): number | null {
  const { panel } = input;
  if (panel === null || !input.living) return null;
  const s = panel.foundingState;
  if (s === FoundingState.LANDED) return input.nestAvailable ? null : s;
  if (s >= FoundingState.WALKING && s <= FoundingState.NANITICS) return s;
  if (s === FoundingState.OPEN) return model.seenFounding ? s : null;
  if (s === FoundingState.ENDED) return s;
  return null;
}

/** Fold one aggregates update into the model. */
export function nextFounding(model: FoundingModel, input: FoundingInput): FoundingModel {
  const phase = foundingPhase(input, model);
  let next = model;
  const set = (patch: Partial<FoundingModel>): void => {
    next = { ...next, ...patch };
  };
  if (
    phase !== null &&
    phase >= FoundingState.WALKING &&
    phase <= FoundingState.NANITICS &&
    !model.seenFounding
  )
    set({ seenFounding: true });
  if (phase !== null && phase >= FoundingState.DIGGING && model.siteChosen)
    set({ siteChosen: false });
  return next;
}

export function chooseSite(model: FoundingModel): FoundingModel {
  return model.siteChosen ? model : { ...model, siteChosen: true };
}

/** The queen takes a `nestSite` intent in these states only (the sim ignores it afterwards). */
export function canPickSite(input: FoundingInput, model: FoundingModel): boolean {
  const p = foundingPhase(input, model);
  return p === FoundingState.LANDED || p === FoundingState.WALKING;
}

/** Field-guide entry that goes with a phase (docs/design/m2-nest-numbers.md section 10). */
export function guideFor(phase: number): 'foundingQueen' | 'claustralReserves' | 'nanitics' | null {
  if (phase === FoundingState.LANDED || phase === FoundingState.WALKING) return 'foundingQueen';
  if (phase === FoundingState.SEALED) return 'claustralReserves';
  if (phase === FoundingState.NANITICS) return 'nanitics';
  return null;
}

export interface Banner {
  phase: number;
  guide: ReturnType<typeof guideFor>;
  canPick: boolean;
  siteChosen: boolean;
  /** Nanitics hatched so far, shown in the NANITICS phase. */
  nanitics: number;
}

/** The banner for the current aggregates, or null (no founding story, the run ended, or dismissed). */
export function bannerOf(model: FoundingModel, input: FoundingInput): Banner | null {
  const phase = foundingPhase(input, model);
  if (phase === null || phase === FoundingState.ENDED) return null;
  if (phase === FoundingState.OPEN && model.openDismissed) return null;
  return {
    phase,
    guide: guideFor(phase),
    canPick: phase === FoundingState.LANDED || phase === FoundingState.WALKING,
    siteChosen: model.siteChosen,
    nanitics: input.panel?.naniticsEclosed ?? 0,
  };
}

export interface RunEnd {
  /** `DeathCause` of the last death. */
  cause: number;
  /** The queen died during founding, before the nest was open. */
  founding: boolean;
}

/** The run-end screen, or null while the colony lives or after "keep watching". */
export function runEndOf(model: FoundingModel, input: FoundingInput): RunEnd | null {
  if (foundingPhase(input, model) !== FoundingState.ENDED || model.endedDismissed) return null;
  return { cause: input.panel?.runEndCause ?? 0, founding: model.seenFounding };
}
