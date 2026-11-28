/** Shapes of the tuning and scenario data. Units are part of every field name. */

export interface FieldTypeTuning {
  /** Pheromone type id (protocol `PheromoneType`). */
  typeId: number;
  halfLifeS: number;
  /** 5-point diffusion weight per pass; at most 0.2 for stability (ADR-002). */
  diffusionD: number;
  /** Values below this become exactly 0 after evaporation and diffusion. */
  floorUnits: number;
  /** A chunk whose cell sum falls below this is freed. */
  chunkFreeSumUnits: number;
  maxUnits: number;
  /** A brush stroke of strength 255 deposits this much per cell. */
  brushMaxDepositUnits: number;
}

export interface FieldsTuning {
  chunkCap: number;
  diffusionPeriodTicks: number;
  types: {
    foodTrail: FieldTypeTuning;
    home: FieldTypeTuning;
    noEntry: FieldTypeTuning;
  };
}

export interface AntTuning {
  speedCmS: number;
  antennaReachCm: number;
  searchTurnNoiseBam: number;
  searchMaxS: number;
  followTurnBam: number;
  followGain: number;
  followNoiseBam: number;
  /**
   * A follower whose heading lies within this angle of the direction to the nest (and is not at
   * the nest) is walking the trail the wrong way and turns around: the polarity of a trail comes
   * from path integration, not from the trail.
   */
  followHomewardLimitBam: number;
  followDetectUnits: number;
  trailLossBaseProb: number;
  trailLossHalfUnits: number;
  foodDepositUnits: number;
  foodDepositFadeS: number;
  foodDepositMinFraction: number;
  homeDepositUnits: number;
  /** The home marker is laid only within this distance of the nest (keeps the field small). */
  homeDepositRangeCm: number;
  returnTurnMaxBam: number;
  returnNoiseBam: number;
  returnMarkerTurnBam: number;
  homeMarkerMinUnits: number;
  entranceRadiusCm: number;
  /** A follower that reaches the nest this long after leaving it goes back inside. */
  nestReenterAfterS: number;
  loadUnits: number;
  noEntryTurnBam: number;
  noEntryMinUnits: number;
  /** No-entry laid per tick by an exploring ant standing in an empty food pile (units). */
  emptyPileNoEntryUnits: number;
  idleLeaveProb: number;
  recruitLeaveProb: number;
  recruitSenseRadiusCm: number;
  recruitMinUnits: number;
  crowdThresholdAnts: number;
  crowdSpeedFraction: number;
}

export interface Tuning {
  tuningVersion: number;
  fields: FieldsTuning;
  ant: AntTuning;
}

export interface EntranceDef {
  xCm: number;
  yCm: number;
  colony: number;
}

export interface FoodPileDef {
  xCm: number;
  yCm: number;
  radiusCm: number;
  amountUnits: number;
  /** 0..255; scales the food trail laid by ants that carried from this pile. */
  qualityQ8: number;
}

export interface ScenarioDef {
  id: string;
  worldWidthCm: number;
  worldHeightCm: number;
  colonyCount: number;
  antCount: number;
  capacityAnts: number;
  /** `nest`: idle at the entrance. `scatter`: searching, spread around the entrance. */
  spawn: { mode: 'nest' | 'scatter'; scatterRadiusCm: number };
  entrances: EntranceDef[];
  foodPiles: FoodPileDef[];
  /** Marks a scenario as one layout of an emergence test group. */
  emergence?: {
    group: string;
    /** Index of the nearer pile (for `equal`: the pile whose share is reported). */
    nearPile: number;
    /**
     * `gate` (default): the nearer pile must win. `reported`: measured and printed, not gated.
     * `equal`: equal distances, a control for lock-in on whichever pile is found first.
     */
    role?: 'gate' | 'reported' | 'equal';
  };
}
