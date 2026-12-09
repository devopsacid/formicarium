/**
 * Rain, groundwater and flooding (ADR-006 section 9.2) and the moisture class of a cell (9.1).
 * This part holds the rain state a `rain` scenario event drives; the water system follows.
 */

/** The rain clock: hashed in the EVENTS section of a scenario with a soil block. */
export class RainState {
  /** 1 while it rains. */
  active = 0;
  /** Tick the current rain began, and the tick it stops (exclusive). */
  startTick = 0;
  endTick = 0;
  /** The strongest intensity of the current rain, Q8 (256 = 1). */
  intensityQ8 = 0;
}
