/**
 * Cross-field rules that the schema subset cannot express (ADR-005 section 2). One function per
 * rule; each throws `Error("<path>: <message>")` and has a test in `rules.test.ts`.
 */
import { MAX_FOOD_PILES } from './limits.ts';
import type {
  BibliographyDef,
  FoodsDef,
  MaterialsDef,
  BiomeDef,
  PileDef,
  ScenarioDef,
  SourceRecord,
  SpeciesDef,
  Tuning,
  WarDef,
} from './generated/types.ts';
import type { JsonSchema, SchemaDoc } from './schema-check.ts';

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

const at = (s: { id: string }, k: string): string => `scenario(${s.id}).${k}`;

// ---------------------------------------------------------------- tuning

export function ruleFieldTypeIdsDistinct(t: Tuning): void {
  const ids = [t.fields.types.foodTrail, t.fields.types.home, t.fields.types.noEntry].map(
    (x) => x.typeId,
  );
  if (new Set(ids).size !== ids.length) fail('fields.types', 'typeIds must be distinct');
}

/** Speed units are Uint16 at 1/4096 cm per tick: speedCmS * 4096 / 10 must fit. */
export function ruleAntSpeedFitsUint16(t: Tuning): void {
  if (t.ant.speedCmS * 4096 > 65_535 * 10) fail('ant.speedCmS', 'exceeds Uint16 speed');
}

export function ruleTrophallaxisBands(t: Tuning): void {
  const c = t.colony;
  if (c.trophallaxisSolicitBelowFillFraction >= c.trophallaxisOfferAboveFillFraction)
    fail(
      'colony.trophallaxisSolicitBelowFillFraction',
      'must be below trophallaxisOfferAboveFillFraction',
    );
  if (c.slowBelowReserveFraction >= c.reserveRefillThresholdFraction)
    fail('colony.slowBelowReserveFraction', 'must be below reserveRefillThresholdFraction');
}

/** M2 digging: size clamp ordered, the auto-mark window fits its cap, the auto room is a room. */
export function ruleDigTuning(t: Tuning): void {
  const d = t.dig;
  if (!(d.digSizeFactorMinRatio < d.digSizeFactorMaxRatio))
    fail('dig.digSizeFactorMinRatio', 'must be below digSizeFactorMaxRatio');
  if (d.autoMarkCellsPerWindowCount > d.autoMarkCellsMaxCount)
    fail('dig.autoMarkCellsPerWindowCount', 'must not exceed autoMarkCellsMaxCount');
  if (d.autoRoomBlockWidthCm * d.autoRoomBlockHeightCm < t.soil.roomMinCellsCount)
    fail(
      'dig.autoRoomBlockWidthCm',
      'the auto room block (width x height) is below soil.roomMinCellsCount',
    );
}

/** M2 climate: the humidity bases rise from dry to wet, the CO2 slowdown starts below its end. */
export function ruleClimateTuning(t: Tuning): void {
  const c = t.climate;
  if (!(c.humidityBaseDryQ8 <= c.humidityBaseMoistQ8))
    fail('climate.humidityBaseDryQ8', 'must not exceed humidityBaseMoistQ8');
  if (!(c.humidityBaseMoistQ8 <= c.humidityBaseWetQ8))
    fail('climate.humidityBaseMoistQ8', 'must not exceed humidityBaseWetQ8');
  if (c.co2OnsetQ8 >= 255) fail('climate.co2OnsetQ8', 'must be below 255');
}

/** ENV terrain tuning (ADR-012 2.4): slope curves start at grade 0 with speed 1 and ascend in grade. */
export function ruleTerrainTuning(t: Tuning): void {
  for (const name of ['slopeSpeedUphill', 'slopeSpeedDownhill'] as const) {
    const pts = t.terrain[name];
    const first = pts[0];
    if (first === undefined || first.gradeRatio !== 0 || first.speedFraction !== 1)
      fail(`terrain.${name}[0]`, 'must start at grade 0 with speed 1');
    pts.forEach((p, i) => {
      const prev = pts[i - 1];
      if (prev !== undefined && p.gradeRatio <= prev.gradeRatio)
        fail(`terrain.${name}[${i}].gradeRatio`, 'must be above the breakpoint before it');
    });
  }
}

export const TUNING_RULES: readonly ((t: Tuning) => void)[] = [
  ruleFieldTypeIdsDistinct,
  ruleAntSpeedFitsUint16,
  ruleTrophallaxisBands,
  ruleDigTuning,
  ruleClimateTuning,
  ruleTerrainTuning,
];

// -------------------------------------------------------------- scenario

export interface ScenarioContext {
  war?: WarDef;
  tuning?: Tuning;
  foods?: FoodsDef;
  species?: readonly SpeciesDef[];
  /** The biome files, for scenarios that name a biome (ADR-012 3.3). */
  biomes?: readonly BiomeDef[];
}

export function ruleAntCountWithinCapacity(s: ScenarioDef): void {
  if (s.antCount > s.capacityAnts) fail(at(s, 'antCount'), 'exceeds capacityAnts');
}

export function rulePlacementsInsideWorld(s: ScenarioDef): void {
  const inside = (x: number, y: number): boolean =>
    x >= 0 && x <= s.worldWidthCm && y >= 0 && y <= s.worldHeightCm;
  s.entrances.forEach((e, i) => {
    if (!inside(e.xCm, e.yCm)) fail(at(s, `entrances[${i}]`), 'lies outside the world');
    if (e.colony >= s.colonyCount) fail(at(s, `entrances[${i}].colony`), 'is not a colony');
  });
  s.foodPiles.forEach((p, i) => {
    if (!inside(p.xCm, p.yCm)) fail(at(s, `foodPiles[${i}]`), 'lies outside the world');
  });
  (s.piles ?? []).forEach((p, i) => {
    if (!inside(p.xCm, p.yCm)) fail(at(s, `piles[${i}]`), 'lies outside the world');
  });
}

export function rulePileCount(s: ScenarioDef): void {
  if (s.foodPiles.length + (s.piles ?? []).length > MAX_FOOD_PILES)
    fail(at(s, 'foodPiles'), `at most ${MAX_FOOD_PILES} piles in total`);
}

export function ruleEmergenceNearPile(s: ScenarioDef): void {
  if (s.emergence !== undefined && s.emergence.nearPile >= s.foodPiles.length)
    fail(at(s, 'emergence.nearPile'), `must be in 0..${s.foodPiles.length - 1}`);
}

/** Toy scenarios carry no living blocks; living scenarios carry all of them and no toy piles. */
export function ruleColonyModelBlocks(s: ScenarioDef): void {
  const living = (s.colonyModel ?? 'toy') === 'living';
  const livingOnly = ['species', 'nest', 'founders', 'events', 'piles', 'soil'] as const;
  if (!living) {
    for (const k of livingOnly)
      if (s[k] !== undefined) fail(at(s, k), 'is only allowed with colonyModel living');
    return;
  }
  for (const k of ['species', 'nest', 'founders', 'piles'] as const)
    if (s[k] === undefined) fail(at(s, k), 'is required with colonyModel living');
  if (s.foodPiles.length > 0)
    fail(at(s, 'foodPiles'), 'must be empty with colonyModel living; use piles');
  if (s.emergence !== undefined) fail(at(s, 'emergence'), 'is only for toy scenarios');
  if (s.founders !== undefined && s.antCount !== s.founders.workerCount)
    fail(at(s, 'antCount'), 'must equal founders.workerCount');
  if (s.founders !== undefined && s.colonyCount !== 1)
    fail(at(s, 'colonyCount'), 'living scenarios have one colony in M1');
}

const ZONE_KINDS_REQUIRED = ['queen', 'brood', 'store', 'entry'] as const;

export function ruleNestZones(s: ScenarioDef): void {
  const n = s.nest;
  if (n?.zones === undefined || n.chamberWidthCm === undefined || n.chamberHeightCm === undefined)
    return;
  const chamberWidthCm = n.chamberWidthCm;
  const chamberHeightCm = n.chamberHeightCm;
  const zones = n.zones;
  if (n.portalXCm !== undefined && n.portalXCm > chamberWidthCm)
    fail(at(s, 'nest.portalXCm'), 'lies outside the chamber');
  zones.forEach((z, i) => {
    const p = at(s, `nest.zones[${i}]`);
    if (z.xCm + z.widthCm > chamberWidthCm || z.yCm + z.heightCm > chamberHeightCm)
      fail(p, 'lies outside the chamber');
    zones.forEach((o, j) => {
      if (j <= i) return;
      const apart =
        z.xCm + z.widthCm <= o.xCm ||
        o.xCm + o.widthCm <= z.xCm ||
        z.yCm + z.heightCm <= o.yCm ||
        o.yCm + o.heightCm <= z.yCm;
      if (!apart) fail(p, `overlaps zones[${j}]`);
    });
  });
  for (const kind of ZONE_KINDS_REQUIRED)
    if (!zones.some((z) => z.kind === kind)) fail(at(s, 'nest.zones'), `needs a ${kind} zone`);
}

export function ruleNestSizing(s: ScenarioDef, t: Tuning): void {
  const n = s.nest;
  if (n === undefined) return;
  const need = s.capacityAnts * t.colony.nestAreaPerEntityCm2;
  if (n.chamberWidthCm !== undefined && n.chamberHeightCm !== undefined) {
    if (n.chamberWidthCm * n.chamberHeightCm < need)
      fail(
        at(s, 'nest'),
        `chamber area is below ${need} cm2 (capacityAnts x nestAreaPerEntityCm2)`,
      );
    return;
  }
  // M2 prebuilt: the carved rectangles (overlaps counted twice) must hold the capacity.
  if (n.carve !== undefined) {
    const area = n.carve.reduce((a, c) => a + c.widthCm * c.heightCm, 0);
    if (area < need)
      fail(
        at(s, 'nest.carve'),
        `carved area is below ${need} cm2 (capacityAnts x nestAreaPerEntityCm2)`,
      );
  }
}

export function ruleMiddenDistance(s: ScenarioDef, t: Tuning): void {
  const n = s.nest;
  if (n === undefined) return;
  const d = Math.hypot(n.middenOffsetXCm, n.middenOffsetYCm);
  if (d < t.colony.middenMinDistanceFromEntranceCm)
    fail(
      at(s, 'nest.middenOffsetXCm'),
      `midden is ${d} cm from the entrance, below middenMinDistanceFromEntranceCm`,
    );
}

export function ruleFounders(s: ScenarioDef): void {
  const f = s.founders;
  if (f === undefined) return;
  if (f.workerAgeMinRealDays > f.workerAgeMaxRealDays)
    fail(at(s, 'founders.workerAgeMinRealDays'), 'must not exceed workerAgeMaxRealDays');
  const total = f.queenCount + f.workerCount + f.eggCount + f.larvaCount + f.pupaCount;
  if (total > s.capacityAnts) fail(at(s, 'founders'), 'do not fit in capacityAnts');
}

function pileCoherent(path: string, p: PileDef): void {
  if (p.capUg !== undefined && p.stockUg > p.capUg) fail(`${path}.stockUg`, 'exceeds capUg');
  if ((p.renewUgPerGameDay ?? 0) > 0 && p.capUg === undefined)
    fail(`${path}.capUg`, 'is required when the pile renews');
}

export function rulePilesCoherent(s: ScenarioDef): void {
  (s.piles ?? []).forEach((p, i) => pileCoherent(at(s, `piles[${i}]`), p));
}

export function ruleEvents(s: ScenarioDef): void {
  (s.events ?? []).forEach((e, i) => {
    const p = at(s, `events[${i}]`);
    const triggers = [e.atGameDays, e.whenWorkersAtLeastCount].filter((x) => x !== undefined);
    if (triggers.length !== 1)
      fail(p, 'needs exactly one trigger: atGameDays or whenWorkersAtLeastCount');
    const need = {
      cutNutrient: ['nutrient'],
      removeQueen: ['colony'],
      addPile: ['pile'],
      rain: ['durationGameDays', 'intensityFraction'],
      vibration: ['nest'],
    } as const;
    if (
      (e.kind === 'rain' || e.kind === 'vibration') &&
      s.soil === undefined &&
      s.biome === undefined
    )
      fail(p, `${e.kind} needs a soil block or a biome (an M2 nest)`);
    for (const k of [
      'nutrient',
      'colony',
      'pile',
      'durationGameDays',
      'intensityFraction',
      'nest',
    ] as const) {
      if ((need[e.kind] as readonly string[]).includes(k)) {
        if (e[k] === undefined) fail(`${p}.${k}`, `is required for ${e.kind}`);
      } else if (e[k] !== undefined) fail(`${p}.${k}`, `is not used by ${e.kind}`);
    }
    if (e.colony !== undefined && e.colony >= s.colonyCount) fail(`${p}.colony`, 'is not a colony');
    if (e.pile !== undefined) {
      pileCoherent(`${p}.pile`, e.pile);
      if (e.pile.xCm > s.worldWidthCm || e.pile.yCm > s.worldHeightCm)
        fail(`${p}.pile`, 'lies outside the world');
    }
  });
}

/** Cross-file: foods and species the scenario names exist. */
export function ruleScenarioReferences(s: ScenarioDef, ctx: ScenarioContext): void {
  if (s.species !== undefined && ctx.species !== undefined) {
    if (!ctx.species.some((sp) => sp.id === s.species))
      fail(at(s, 'species'), `unknown species ${s.species}`);
  }
  // Food names are an enum of the schema; the foods file has all of them by its own schema.
}

/**
 * A war scenario (ADR-011 section 2.2): toy model, two to four colonies, `control` and `colonies`
 * per colony, at most one player, an entrance per colony, ants that add up, and a capacity that
 * covers the reinforcements. Profile ids are checked against `war.json` when it is known.
 */
export function ruleWarScenario(s: ScenarioDef, ctx: ScenarioContext = {}): void {
  const w = s.war;
  if (w === undefined) return;
  if ((s.colonyModel ?? 'toy') !== 'toy') fail(at(s, 'colonyModel'), 'a war scenario is toy');
  if (s.colonyCount < 2 || s.colonyCount > 4)
    fail(at(s, 'colonyCount'), 'a war has 2 to 4 colonies');
  if (w.control.length !== s.colonyCount) fail(at(s, 'war.control'), 'needs one entry per colony');
  if (w.colonies.length !== s.colonyCount)
    fail(at(s, 'war.colonies'), 'needs one entry per colony');
  if (w.control.filter((c) => c === 'player').length > 1)
    fail(at(s, 'war.control'), 'player may appear at most once');
  for (let c = 0; c < s.colonyCount; c++)
    if (!s.entrances.some((e) => e.colony === c)) fail(at(s, 'entrances'), `colony ${c} has none`);
  const sum = w.colonies.reduce((a, c) => a + c.ants, 0);
  if (sum !== s.antCount)
    fail(at(s, 'antCount'), `must equal the sum of war.colonies ants (${sum})`);
  if (ctx.war !== undefined) {
    const reinforce = ctx.war.economy.reinforceMaxCount * s.colonyCount;
    if (s.capacityAnts < s.antCount + reinforce)
      fail(at(s, 'capacityAnts'), `must cover antCount plus ${reinforce} reinforcements`);
    w.colonies.forEach((col, i) => {
      if (!ctx.war?.profiles.some((p) => p.id === col.profile))
        fail(at(s, `war.colonies[${i}].profile`), `unknown profile ${col.profile}`);
    });
  }
}

const M2_NEST_KEYS = [
  'mode',
  'sectionWidthCm',
  'sectionDepthCm',
  'landingXCm',
  'landingYCm',
  'maxNestsCount',
  'sectionAxisBam',
  'anchorXCm',
  'anchorYCm',
  'carve',
  'entranceXCm',
] as const;
const LEGACY_NEST_KEYS = ['chamberWidthCm', 'chamberHeightCm', 'portalXCm', 'zones'] as const;

/**
 * The nest block (ADR-006 sections 4.3, 8, 15). Without a `soil` block it is the M1 chamber: the
 * four chamber keys come together and no M2 key is set. With one it is an M2 section: the section
 * size and `maxNestsCount` are required, no legacy chamber key is allowed, a founding nest has a
 * landing point and a queen-only start, a prebuilt nest has carved rectangles inside the section
 * and entrances on carved ground cells.
 */
export function ruleNestM2(s: ScenarioDef): void {
  const n = s.nest;
  if (n === undefined) {
    if (s.soil !== undefined) fail(at(s, 'soil'), 'needs a nest block');
    return;
  }
  // A biome scenario gets its soil from the biome file (ADR-012 2.5, 3.3).
  const hasSoil = s.soil !== undefined || s.biome !== undefined;
  const legacy = LEGACY_NEST_KEYS.filter((k) => n[k] !== undefined);
  const m2 = M2_NEST_KEYS.filter((k) => n[k] !== undefined);
  if (!hasSoil) {
    const first = m2[0];
    if (first !== undefined) fail(at(s, 'soil'), `is required (nest.${first} is set)`);
    const missing = LEGACY_NEST_KEYS.find((k) => n[k] === undefined);
    if (missing !== undefined)
      fail(at(s, `nest.${missing}`), 'is required: the legacy chamber keys come together');
    return;
  }
  for (const k of ['mode', 'sectionWidthCm', 'sectionDepthCm', 'maxNestsCount'] as const)
    if (n[k] === undefined) fail(at(s, `nest.${k}`), 'is required with a soil block');
  const w = n.sectionWidthCm as number;
  const d = n.sectionDepthCm as number;
  const first = legacy[0];
  if (first !== undefined)
    fail(at(s, `nest.${first}`), 'a legacy chamber key is not allowed in an M2 nest');
  const inside = (x: number, y: number): boolean =>
    x >= 0 && x <= s.worldWidthCm && y >= 0 && y <= s.worldHeightCm;
  if (n.mode === 'founding') {
    for (const k of ['carve', 'entranceXCm', 'anchorXCm', 'anchorYCm'] as const)
      if (n[k] !== undefined) fail(at(s, `nest.${k}`), 'is only for a prebuilt nest');
    for (const k of ['landingXCm', 'landingYCm'] as const)
      if (n[k] === undefined) fail(at(s, `nest.${k}`), 'is required for mode founding');
    if (!inside(n.landingXCm as number, n.landingYCm as number))
      fail(at(s, 'nest.landingYCm'), 'the landing point lies outside the world');
    const f = s.founders;
    if (
      f !== undefined &&
      !(f.queenCount === 1 && f.workerCount + f.eggCount + f.larvaCount + f.pupaCount === 0)
    )
      fail(at(s, 'founders'), 'a founding colony starts with one queen and nothing else');
  } else {
    for (const k of ['landingXCm', 'landingYCm'] as const)
      if (n[k] !== undefined) fail(at(s, `nest.${k}`), 'is only for mode founding');
    for (const k of ['carve', 'entranceXCm', 'anchorXCm', 'anchorYCm'] as const)
      if (n[k] === undefined) fail(at(s, `nest.${k}`), 'is required for a prebuilt M2 nest');
    if (!inside(n.anchorXCm as number, n.anchorYCm as number))
      fail(at(s, 'nest.anchorXCm'), 'the section anchor lies outside the world');
    const carve = n.carve as NonNullable<typeof n.carve>;
    carve.forEach((c, i) => {
      if (c.xCm + c.widthCm > w || c.yCm + c.heightCm > d)
        fail(at(s, `nest.carve[${i}]`), `lies outside the section (${w} x ${d} cm)`);
    });
    const xs = n.entranceXCm as number[];
    xs.forEach((x, i) => {
      if (x >= w) fail(at(s, `nest.entranceXCm[${i}]`), 'lies outside the section');
      if (!carve.some((c) => c.yCm === 0 && x >= c.xCm && x < c.xCm + c.widthCm))
        fail(at(s, `nest.entranceXCm[${i}]`), 'is not a carved ground-row cell');
      if (xs.indexOf(x) !== i) fail(at(s, `nest.entranceXCm[${i}]`), 'repeats an entrance');
    });
  }
  (s.events ?? []).forEach((e, i) => {
    if (e.kind === 'vibration' && e.nest !== undefined && e.nest >= (n.maxNestsCount as number))
      fail(at(s, `events[${i}].nest`), 'is not a nest row (maxNestsCount)');
  });
}

const SOIL_MATERIALS = ['topsoil', 'clay', 'sand', 'loose'] as const;

/** The soil block (ADR-006 section 3.3): bands cover the section and their weights sum to 1. */
export function ruleSoilBlock(s: ScenarioDef): void {
  const soil = s.soil;
  const depth = s.nest?.sectionDepthCm;
  if (soil === undefined || depth === undefined) return;
  soil.bands.forEach((b, i) => {
    const p = at(s, `soil.bands[${i}]`);
    const above = soil.bands[i - 1];
    if (above !== undefined && b.toDepthCm <= above.toDepthCm)
      fail(`${p}.toDepthCm`, 'must be below the band above');
    let sum = 0;
    for (const [k, w] of Object.entries(b.materialWeights)) {
      if (!(SOIL_MATERIALS as readonly string[]).includes(k))
        fail(`${p}.materialWeights.${k}`, `${k} is not a diggable soil material`);
      sum += w;
    }
    if (Math.abs(sum - 1) > 1e-6) fail(`${p}.materialWeights`, `weights must sum to 1, got ${sum}`);
  });
  const last = soil.bands[soil.bands.length - 1];
  if (last !== undefined && last.toDepthCm < depth)
    fail(
      at(s, `soil.bands[${soil.bands.length - 1}].toDepthCm`),
      `the bands must reach the section depth (${depth} cm)`,
    );
  if (soil.stones.radiusMinCm > soil.stones.radiusMaxCm)
    fail(at(s, 'soil.stones.radiusMinCm'), 'must not exceed radiusMaxCm');
  if (soil.roots.lengthMinCm > soil.roots.lengthMaxCm)
    fail(at(s, 'soil.roots.lengthMinCm'), 'must not exceed lengthMaxCm');
}

/** A biome scenario is living and carries no soil block of its own (ADR-012 2.5, 3.3). */
export function ruleBiomeBlocks(s: ScenarioDef): void {
  if (s.biome === undefined) return;
  if ((s.colonyModel ?? 'toy') !== 'living')
    fail(at(s, 'biome'), 'is only allowed with colonyModel living');
  if (s.soil !== undefined) fail(at(s, 'soil'), 'comes from the biome file; remove it');
}

export const SCENARIO_RULES: readonly ((s: ScenarioDef) => void)[] = [
  ruleAntCountWithinCapacity,
  rulePlacementsInsideWorld,
  rulePileCount,
  ruleEmergenceNearPile,
  ruleColonyModelBlocks,
  ruleBiomeBlocks,
  ruleNestM2,
  ruleSoilBlock,
  ruleNestZones,
  ruleFounders,
  rulePilesCoherent,
  ruleEvents,
];

// ------------------------------------------------------------------- war

/** Profile ids and `profileId`s are distinct; the alarm field id is Alarm (2). */
export function ruleWarProfilesDistinct(w: WarDef): void {
  const ids = w.profiles.map((p) => p.id);
  if (new Set(ids).size !== ids.length) fail('war.profiles', 'ids must be distinct');
  const nums = w.profiles.map((p) => p.profileId);
  if (new Set(nums).size !== nums.length) fail('war.profiles', 'profileIds must be distinct');
}

export function ruleWarBrush(w: WarDef): void {
  if (w.ai.strokeStrengthQ8 > 255) fail('war.ai.strokeStrengthQ8', 'exceeds the brush maximum');
  if (w.combat.localAdvantageMinRatio > w.combat.localAdvantageMaxRatio)
    fail('war.combat.localAdvantageMinRatio', 'must not exceed localAdvantageMaxRatio');
  if (w.combat.heldNoFleeCount > w.combat.holdersMaxCount)
    fail('war.combat.heldNoFleeCount', 'must not exceed holdersMaxCount');
}

/** A profile that names a species file must equal it (ADR-011 section 2.1). */
export function ruleWarProfilesMatchSpecies(w: WarDef, species: readonly SpeciesDef[]): void {
  w.profiles.forEach((p, i) => {
    const sp = species.find((x) => x.id === p.species);
    if (sp === undefined) return;
    const pairs: [string, number, number][] = [
      ['biteForceMn', p.biteForceMn, sp.castes.worker.biteForceMn],
      ['armourFraction', p.armourFraction, sp.castes.worker.armourFraction],
      ['speedCmS', p.speedCmS, sp.castes.worker.speedCmS],
      ['neutralGroundFraction', p.neutralGroundFraction, sp.aggression.neutralGroundFraction],
      ['homeGroundFraction', p.homeGroundFraction, sp.aggression.homeGroundFraction],
    ];
    for (const [k, a, b] of pairs)
      if (a !== b) fail(`war.profiles[${i}].${k}`, `is ${a} but species ${sp.id} has ${b}`);
  });
}

export const WAR_RULES: readonly ((w: WarDef) => void)[] = [ruleWarProfilesDistinct, ruleWarBrush];

// --------------------------------------------------------------- species

export function ruleActivityTemps(sp: SpeciesDef): void {
  const a = sp.activity;
  if (!(a.minTempC < a.optimumLowC)) fail('activity.minTempC', 'must be below optimumLowC');
  if (a.optimumLowC > a.optimumHighC) fail('activity.optimumLowC', 'must not exceed optimumHighC');
}

export function ruleActivityFactorsOrdered(sp: SpeciesDef): void {
  const f = sp.activityFactor;
  if (!(f.restRatio <= f.walkRatio && f.walkRatio <= f.carryRatio && f.carryRatio <= f.fightRatio))
    fail('activityFactor', 'rest <= walk <= carry <= fight is required');
}

export function ruleWorkerAgeBands(sp: SpeciesDef): void {
  const w = sp.castes.worker;
  if (!(w.callowRealDays < w.nurseBiasEndRealDays))
    fail('castes.worker.callowRealDays', 'must be below nurseBiasEndRealDays');
  if (!(w.nurseBiasEndRealDays < w.forageBiasStartRealDays))
    fail('castes.worker.nurseBiasEndRealDays', 'must be below forageBiasStartRealDays');
  if (w.forageBiasStartRealDays >= w.lifespanPotentialRealDays)
    fail('castes.worker.forageBiasStartRealDays', 'must be below lifespanPotentialRealDays');
}

export function ruleLoadFitsCrop(sp: SpeciesDef): void {
  const w = sp.castes.worker;
  if (w.sugarLoadUgSugar > w.cropCapacityUgSugar)
    fail('castes.worker.sugarLoadUgSugar', 'must not exceed cropCapacityUgSugar');
  if (w.reserveCapacityUgSugar > w.cropCapacityUgSugar)
    fail('castes.worker.reserveCapacityUgSugar', 'must not exceed cropCapacityUgSugar');
}

export function ruleEggRates(sp: SpeciesDef): void {
  const q = sp.castes.queen;
  if (q.eggBaseRatePerRealDay > q.eggMaxRatePerRealDay)
    fail('castes.queen.eggBaseRatePerRealDay', 'must not exceed eggMaxRatePerRealDay');
}

export function ruleCannibalismOrder(sp: SpeciesDef): void {
  const o = sp.brood.cannibalismOrder;
  if (new Set(o).size !== o.length) fail('brood.cannibalismOrder', 'must not repeat a stage');
}

export function ruleFoundingParams(sp: SpeciesDef): void {
  const f = sp.foundingParams;
  if (f.naniticsToOpenCount > f.naniticCountCount)
    fail('foundingParams.naniticsToOpenCount', 'must not exceed naniticCountCount');
}

export const SPECIES_RULES: readonly ((s: SpeciesDef) => void)[] = [
  ruleActivityTemps,
  ruleActivityFactorsOrdered,
  ruleWorkerAgeBands,
  ruleLoadFitsCrop,
  ruleEggRates,
  ruleCannibalismOrder,
  ruleFoundingParams,
];

// ----------------------------------------------------------------- materials

export const MATERIAL_NAMES = [
  'air',
  'topsoil',
  'clay',
  'sand',
  'loose',
  'root',
  'stone',
  'wood',
  'bedrock',
] as const;

/** Ids are fixed forever (ADR-006 3.1); a diggable material has a dig time and spans. */
export function ruleMaterials(m: MaterialsDef): void {
  MATERIAL_NAMES.forEach((name, id) => {
    const x = m.materials[name];
    const p = `materials.${name}`;
    if (x.materialId !== id) fail(`${p}.materialId`, `must be ${id}`);
    if (name === 'air') {
      if (x.diggableFlag) fail(`${p}.diggableFlag`, 'air is not diggable');
      if (!x.passableWhenDugFlag) fail(`${p}.passableWhenDugFlag`, 'air is passable');
      return;
    }
    if (x.anchorFlag && x.diggableFlag) fail(`${p}.diggableFlag`, 'an anchor cannot be dug');
    if (x.diggableFlag) {
      if (!(x.grainDigS > 0))
        fail(`${p}.grainDigS`, 'a diggable material needs a dig time above 0');
      for (const k of ['spanDryCm', 'spanMoistCm', 'spanWetCm'] as const)
        if (x[k] < 1) fail(`${p}.${k}`, 'a diggable material needs a span of at least 1 cell');
    }
  });
}

// ----------------------------------------------------------------- foods

export const M1_SUGAR_FOODS = ['honeydew', 'nectar', 'sugar'] as const;

export function ruleFoodComposition(f: FoodsDef): void {
  for (const id of Object.keys(f.foods) as (keyof FoodsDef['foods'])[]) {
    const food = f.foods[id];
    const p = `foods.${id}`;
    if (food.nutrient === 'prey') {
      if (food.preyProteinFraction === undefined) fail(p, 'a prey food needs preyProteinFraction');
      if (food.sugarFraction !== undefined) fail(p, 'a prey food has no sugarFraction');
    } else {
      if (food.preyProteinFraction !== undefined)
        fail(p, 'a sugar food has no preyProteinFraction');
      if ((M1_SUGAR_FOODS as readonly string[]).includes(id) && food.sugarFraction === undefined)
        fail(p, 'needs sugarFraction in M1');
    }
  }
}

// --------------------------------------------------------------- sources

/** JSON Pointer lookup (RFC 6901, without the `~` escapes, which no key here uses). */
export function resolvePointer(root: unknown, pointer: string): unknown {
  if (pointer === '') return root;
  if (!pointer.startsWith('/')) return undefined;
  let cur: unknown = root;
  for (const part of pointer.slice(1).split('/')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** Pointers of every present value whose schema is `x-sourced`. */
export function sourcedPointers(doc: SchemaDoc, value: unknown): string[] {
  const out: string[] = [];
  const walk = (schema: JsonSchema, v: unknown, ptr: string): void => {
    const s =
      schema.$ref === undefined ? schema : (doc.$defs?.[schema.$ref.slice(8)] as JsonSchema);
    if ((schema['x-sourced'] === true || s['x-sourced'] === true) && v !== undefined) out.push(ptr);
    if (v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) return;
    const rec = v as Record<string, unknown>;
    for (const k of Object.keys(s.properties ?? {}))
      if (k in rec)
        walk((s.properties as Record<string, JsonSchema>)[k] as JsonSchema, rec[k], `${ptr}/${k}`);
  };
  walk(doc, value, '');
  return out;
}

/**
 * Source coverage (ADR-005 section 4): every `x-sourced` value has an entry, every key exists in
 * the bibliography, every pointer resolves to a value.
 */
export function ruleSources(
  doc: SchemaDoc,
  value: { sources: Record<string, SourceRecord> },
  bibliography: BibliographyDef,
  label: string,
): void {
  for (const ptr of sourcedPointers(doc, value))
    if (value.sources[ptr] === undefined) fail(`${label}.sources`, `no source for ${ptr}`);
  for (const ptr of Object.keys(value.sources)) {
    if (resolvePointer(value, ptr) === undefined)
      fail(`${label}.sources`, `pointer ${ptr} does not resolve to a value`);
    for (const key of (value.sources[ptr] as SourceRecord).keys)
      if (bibliography.entries[key] === undefined)
        fail(`${label}.sources`, `${ptr}: unknown bibliography key ${key}`);
  }
}
