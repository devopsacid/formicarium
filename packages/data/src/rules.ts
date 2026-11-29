/**
 * Cross-field rules that the schema subset cannot express (ADR-005 section 2). One function per
 * rule; each throws `Error("<path>: <message>")` and has a test in `rules.test.ts`.
 */
import { MAX_FOOD_PILES } from './limits.ts';
import type {
  BibliographyDef,
  FoodsDef,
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

export const TUNING_RULES: readonly ((t: Tuning) => void)[] = [
  ruleFieldTypeIdsDistinct,
  ruleAntSpeedFitsUint16,
  ruleTrophallaxisBands,
];

// -------------------------------------------------------------- scenario

export interface ScenarioContext {
  war?: WarDef;
  tuning?: Tuning;
  foods?: FoodsDef;
  species?: readonly SpeciesDef[];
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
  const livingOnly = ['species', 'nest', 'founders', 'events', 'piles'] as const;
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
  if (n === undefined) return;
  if (n.portalXCm > n.chamberWidthCm) fail(at(s, 'nest.portalXCm'), 'lies outside the chamber');
  n.zones.forEach((z, i) => {
    const p = at(s, `nest.zones[${i}]`);
    if (z.xCm + z.widthCm > n.chamberWidthCm || z.yCm + z.heightCm > n.chamberHeightCm)
      fail(p, 'lies outside the chamber');
    n.zones.forEach((o, j) => {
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
    if (!n.zones.some((z) => z.kind === kind)) fail(at(s, 'nest.zones'), `needs a ${kind} zone`);
}

export function ruleNestSizing(s: ScenarioDef, t: Tuning): void {
  const n = s.nest;
  if (n === undefined) return;
  const need = s.capacityAnts * t.colony.nestAreaPerEntityCm2;
  if (n.chamberWidthCm * n.chamberHeightCm < need)
    fail(at(s, 'nest'), `chamber area is below ${need} cm2 (capacityAnts x nestAreaPerEntityCm2)`);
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
    const need = { cutNutrient: 'nutrient', removeQueen: 'colony', addPile: 'pile' } as const;
    for (const k of ['nutrient', 'colony', 'pile'] as const) {
      if (k === need[e.kind]) {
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

export const SCENARIO_RULES: readonly ((s: ScenarioDef) => void)[] = [
  ruleAntCountWithinCapacity,
  rulePlacementsInsideWorld,
  rulePileCount,
  ruleEmergenceNearPile,
  ruleColonyModelBlocks,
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
      ['raidSizeRatio', p.raidSizeRatio, sp.aggression.raidSizeRatio],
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

export const SPECIES_RULES: readonly ((s: SpeciesDef) => void)[] = [
  ruleActivityTemps,
  ruleActivityFactorsOrdered,
  ruleWorkerAgeBands,
  ruleLoadFitsCrop,
  ruleEggRates,
  ruleCannibalismOrder,
];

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
