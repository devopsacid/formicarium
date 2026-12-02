# ADR-005: Data schema and units

- Status: Accepted (working decisions, 2026-11-28; the coordinator settled the points the owner
  has not yet been asked about, listed in ADR-008 §m)
- Date: 2026-11-28
- Governs:
  - `packages/data`: schemas, files, validator, generated types;
  - the runtime loader in `packages/sim/src/runtime/`;
  - the data hash in FLG1 headers;
  - the CI data gates.

  ADR-008 (the M1 colony model) uses it, and so will ADR-006 and ADR-007.
- Sources:
  - `docs/spec.md` §4, §6, §7, §13 ("Species definition", "`sources` field is mandatory");
  - `docs/implementation-plan.md` §2 D1, §5 (ADR-005 row), M1.1, M5.14;
  - ADR-001 (duration classes, suffixes, Consequence 1), ADR-002 §2 (15 significant digits,
    conversion at init time), ADR-004 §8 (`dataHash`);
  - code as of main `5436f27`: `packages/data/src/{types,validate,index}.ts`, `tuning.json`,
    `scenarios.json`, `packages/sim/src/tuning.ts`, `packages/sim/src/scenario.ts`.
- Biological values come from **`docs/design/m1-colony-numbers.md`** (the "numbers file"; its
  section numbers are cited as N§x) and **`docs/design/bibliography.md`**. This ADR fixes names,
  units, conversion classes and formats; it introduces no biological numbers of its own.

## Context

M0 has two data files (`tuning.json`, `scenarios.json`) with hand-written TypeScript types and a
hand-written validator (`packages/data/src/validate.ts`). The validator enforces unit suffixes,
ranges and the 15-digit rule. `packages/sim/src/tuning.ts` converts seconds and centimetres to
ticks and fixed point once, at load. The repo has:

- no species file;
- no machine-readable bibliography;
- no unit for food.

Some biological values sit in `tuning.json` without a source: `ant.speedCmS` and
`fields.types.*.halfLifeS`.

Spec §13's species JSON is underspecified:

- `proteinCost: 1` and `carryFactor: 20` have no unit;
- metabolism exists only as the "1, 3, 5, 8 units per tick" of §4;
- there is no crop or reserve capacity, no brood food requirement and no queen laying rate;
- `bite` and `armour` have no unit;
- `sources` is a flat list, so a reader cannot tell which number a citation supports.

The numbers file proposes:

- food units: µg of sucrose equivalent, and µg of dry prey (N§0);
- identifiers with unit suffixes (`…RealDays`, `…PerRealDay`, `…UgSugar`, …);
- a confidence code and a verify flag on every row.

## Options

1. **Keep hand-written types and validators**, one per data kind. No dependencies, but the two
   drift apart and nothing documents them.
2. **JSON Schema with Ajv at runtime and json-schema-to-typescript at build time.** These are
   standard tools, but Ajv:
   - adds about 120 kB to the worker bundle;
   - compiles validators with `new Function`, which the strict CSP blocks
     (`packages/app/public/_headers` has no `'unsafe-eval'`);
   - would be a runtime dependency, and the sim must not take runtime dependencies (CLAUDE.md).
3. **JSON Schema files as the single source of truth**, read by a small interpreter for a fixed
   subset of the language and by a project generator that writes the TypeScript types. No
   runtime dependency, compatible with the CSP, and one file drives both the types and the
   validation.

## Decision

Option 3.

### 1. Data kinds and files

| Kind | File(s) under `packages/data/src/` | Schema `packages/data/schema/` | Sources required | Hashed | Milestone |
| --- | --- | --- | --- | --- | --- |
| species | `species/<id>.json`, one per species | `species.schema.json` | yes, every biological number | yes (without `sources` and names) | M1 (`lasius_niger`) |
| foods | `foods.json`: food types and their composition | `foods.schema.json` | yes | yes | M1 |
| tuning | `tuning.json`: model, algorithm and design parameters | `tuning.schema.json` | no | yes | M0, extended in M1 |
| scenarios | `scenarios.json` | `scenario.schema.json` | no | the run's scenario only | M0, extended in M1 |
| bibliography | `bibliography.json`, transcribed from `docs/design/bibliography.md` | `bibliography.schema.json` | n/a | no | M1 |
| animals | `animals/<id>.json` (reserved) | `animal.schema.json` | yes | yes | M3 |
| plants | `plants/<id>.json` (reserved) | `plant.schema.json` | yes | yes | M3 |
| maps | `maps/<id>.json` (reserved) | `map.schema.json` | no | the run's map only | M3 |

**Where a number goes:**

- **Observed in nature** (the numbers file's `conf` codes `Ln`, `rel` and `gen`): species, foods,
  animals or plants. It needs a source.
- **A design value of the game**: tuning. This covers `des` rows that are not biology, for
  example `thresholdBaseQ8`, `deathCueDelaySec`, `policyRampGameDays`, `larvaFeedPortionUgPrey`,
  load multipliers, diffusion weights, floors and caps. Each tuning key has a `description` in
  its schema and needs no source.
- **A `des` row that stands in for an unknown biological value** (for example
  `metabolismRestUgSugarPerRealDay`, `cropCapacityUgSugar`): species, with its `conf` and
  `verify` flags. It counts toward the M5.14 review list.

In M1.1 (ADR-008 §l), `ant.speedCmS` and the pheromone half-lives move from tuning to species.

Every file has a top-level `schemaVersion` (integer). `tuning.json`'s `tuningVersion` is renamed
to `schemaVersion`.

### 2. Schema subset and generator

The schemas use JSON Schema 2020-12, restricted to:

- `type` (object, array, number, integer, string, boolean);
- `properties`, `required` (all properties are required unless listed in `x-optional`), and
  `additionalProperties: false`, mandatory on every object;
- `minimum`, `maximum`, `enum`, `const`;
- `items`, `minItems`, `maxItems`;
- `$ref` to `#/$defs/...`;
- `description`.

Custom keywords:

| Keyword | Meaning |
| --- | --- |
| `x-unit` | Unit suffix of the key (§3). The validator checks that the key ends with it |
| `x-class` | Conversion class (§5). A loader-coverage test checks that the loader converts the field with the matching helper |
| `x-sourced` | `true` on a biological number: it needs a `sources` entry (§4) |
| `x-nohash` | Excluded from the data hash (names, descriptions, `sources`) |

- **Interpreter:** `packages/data/src/schema-check.ts`. It is pure, has no dependencies, and runs
  at module load in Node and in the worker. It replaces the per-kind code in `validate.ts` and
  keeps today's checks:
  - exact key sets;
  - finite numbers in range;
  - at most 15 significant digits (ADR-002 §2);
  - unit suffix, now from `x-unit`;
  - an ASCII-only bundle.
- **Generator:** `packages/tools/src/gen-data-types.ts` writes
  `packages/data/src/generated/types.ts`: interfaces, string-literal unions for enums, and doc
  comments from `description`, `x-unit` and `x-class`. CI regenerates the file and fails on a
  diff, as for `generated/tables.ts` (ADR-002 §4). `packages/data/src/types.ts` re-exports it.
- **Cross-field rules** that the subset cannot express live in `packages/data/src/rules.ts`, one
  function per rule, each with a test. Examples:
  - pile indices exist;
  - zones lie inside the chamber;
  - `nurseBiasEndRealDays` < `forageBiasStartRealDays`;
  - every `x-sourced` field has a source;
  - every load lies within 1× and 120× of the real load.

### 3. Unit suffixes

Units are part of the key name (ADR-001 rule). Data keys describe inputs; runtime names (the
ADR-001 code suffixes) describe sim units. The data suffixes follow the numbers file (N§0) and
extend today's `UNIT_SUFFIXES` (`packages/data/src/validate.ts`):

| Data suffix | Meaning | Typical class (§5) | Runtime counterpart |
| --- | --- | --- | --- |
| `S` | real seconds (= sim seconds) | behaviour | `Ticks` |
| `RealDays`, `RealYears` | real days, real years (× 365) | life history | `Ticks` |
| `PerRealDay` | amount or count per real day | daily rate or life-history rate, set per field | `…PerTickQ8` / `…Q32PerTick` |
| `Sec` | sim seconds, a design value, not converted | design | `Ticks` (× 10) |
| `GameDays` | game days, a design value | design | `Ticks` (× 7,200) |
| `PerGameDay` | amount per game day, a design value | design | `…PerTickQ8` |
| `Ticks` | ticks | design | as is |
| `CmS` | cm per second | speed | speed units (1/4,096 cm per tick) |
| `Cm`, `Mm` | length | none | `Pu` (1/256 cm), or 0.05 mm for the `size` column |
| `Mg`, `Ug` | mass (body masses, reference values) | none | read at load only |
| `UgSugar` | µg of sucrose equivalent (N§0; 16.5 J/mg) | stock, load, life-history total | `NgSugar` Int32 |
| `UgPrey` | µg of dry prey mass (N§0; about 60 % protein) | stock, load, life-history total | `NgPrey` Int32 |
| `C` | degrees Celsius | none | constant until M3 |
| `Fraction`, `Prob`, `Ratio` | dimensionless | none | Q8, Q16 or Q32 |
| `Q8` | an integer 0..255, already fixed point | none | as is |
| `Count`, `Ants` | integers | none | as is |
| `Bam`, `Gain`, `D`, `Cap`, `Id`, `Version`, `Units` | as in M0 | — | as in M0 |

The species JSON in spec §13 says `eggDays` and `lifespanDays`. These become
`eggDurationRealDays` and `workerLifespanPotentialRealDays` (N§3.1, N§1.2), which matches
ADR-001's data suffix `RealDays`.

### 4. Mandatory sources and the bibliography

`sources` is no longer a flat list. It maps a JSON Pointer, aimed at the number it supports, to a
source record:

```json
"sources": {
  "/castes/worker/speedCmS": { "keys": ["design-m1-numbers"], "conf": "des", "verify": true },
  "/brood/eggDurationRealDays": { "keys": ["holldobler1990"], "conf": "gen", "verify": true }
}
```

- `keys` are bibliography keys from `docs/design/bibliography.md`, transcribed into
  `bibliography.json` with the entry's `status` (`verified` / `to-verify`).
- `conf` and `verify` carry the numbers file's confidence code (`Ln`, `rel`, `gen`, `des`) and
  verify flag unchanged.
- A design estimate cites the pseudo-key `design-m1-numbers`. Its bibliography entry has
  `type: "design"` and points to the numbers file, where the reasoning is written down.
- A derived value cites `derived`, and the numbers file shows the formula.

Validation:

- every field marked `x-sourced` has an entry;
- every key exists in `bibliography.json`;
- every pointer resolves to a number.

`fm data-report` lists each species field with its `conf`, `verify` and source status, which
gives the myrmecologist review list (N§12.2). M5.14 requires every `verify: true` row to be
reviewed and every `to-verify` key to be checked. Until then they are legal but visible.

The bibliography is not part of the data hash, so editing a citation never invalidates a golden
replay.

### 5. Conversion classes and the `Runtime*` structs

All conversion happens once, in `packages/sim/src/runtime/`. `loadRuntime(bundle, scenarioId)`
returns:

- `RuntimeSpecies[]`
- `RuntimeFoods`
- `RuntimeTuning`
- `RuntimeScenario`

No system reads a `@formicarium/data` object inside a tick. The existing `loadTuning` in
`packages/sim/src/tuning.ts` moves into this module.

Conventions: `Y` = days per year (`4 × daysPerSeason`, default 28). Every product is taken
before any division. Results are integers or float32 (ADR-001, ADR-002). The classes are those
of N§9.1:

| `x-class` | Input | Formula (once, at load) | Output |
| --- | --- | --- | --- |
| `behaviour` | `…S` | `round(s × 10)` | ticks, Uint32 |
| `speed` | `…CmS` | `round(v × 4096 / 10)` | speed units, Uint16 |
| `lifeHistory` | `…RealDays`, `…RealYears` | `round(d × Y × 7200 / 365)` (years × 365 first) | ticks |
| `lifeHistoryTotal` | a total over a life-history duration (`proteinPerWorkerRaisedRealUgPrey`, `queenProteinPerEggUgPrey`, `larvaSugarPerWorkerRaisedRealUgSugar`) | `round(µg × 1000 × Y / 365)` | Int32 ng |
| `lifeHistoryRate` | counts or probabilities `…PerRealDay` (eggs, hazards) | per game day = per real day × 365 / Y; per tick `round(r × 365 × 2^32 / (Y × 7200))` as a Q32 probability or rate | Uint32 |
| `dailyRate` | energy `…UgSugarPerRealDay`, `…UgPreyPerRealDay` | per game day = per real day (ADR-001); `ngPerTickQ8 = round(µg × 1000 × 256 / 7200)` | Int32 Q8 ng per tick |
| `stock` | crop and reserve capacities, thresholds in µg (`…UgSugar`) | game units as given, no time scaling (N§9.1: "stocks are balance targets") | Int32 ng |
| `load` | `sugarLoadUgSugar`, `preyLoadUgPrey` | `round(µg × 1000 × loadMultiplier[foodType])` (§6.3) | Int32 ng |
| `design` | `…Sec`, `…GameDays`, `…PerGameDay`, `…Ticks` | `Sec`: × 10; `GameDays`: × 7,200; `PerGameDay`: Q8 per tick; `Ticks`: as is | integer |
| `none` | everything else | unit change only (cm → pu, mm → 0.05 mm, fraction → Q8, Q16 or Q32) | integer |

ADR-001's class table had no `lifeHistoryTotal`, `lifeHistoryRate`, `stock` or `design` rows.
The numbers file adds them and gives the reasons (N§9.1):

- **Life-history rates.** Egg laying and hazards per real day become × 365/Y per game day, so
  their ratios to stage durations stay real. Read as daily rates instead, a queen would lay 13×
  fewer eggs per worker lifetime.
- **Stocks.** Stocks are not time-scaled. Starvation therefore runs at the real-day pace in game
  days, giving 2–8 game days for a colony (N§9.3). This is the working decision of ADR-008 §a.2.
  It deliberately overrides the strict life-history mapping of 0.54 game days for a full ant.

**Loader assertions.** The loader fails loudly, naming the field, when any of these does not
hold:

- every Int32 result is below 2^31 − 1, and every Uint16 below 65,536;
- a worker's resting cost over one physiology period (10 ticks, ADR-008 §h) is at least 16 ng
  (at N§1.3 values it is 27.8 ng; costs are rounded stochastically, ADR-008 §a.2);
- the per-feeding larval portion is at least 1,000 ng;
- every load lies within 1× and 120× of the real load;
- no tick count is 0 where the schema says `x-min-ticks: 1`.

### 6. Food, amounts and formats

1. **Units.**
   - Carbohydrate: an integer in **ng of sucrose equivalent** (`NgSugar`; lipids fold in, spec
     §4).
   - Protein: an integer in **ng of dry prey** (`NgPrey`).

   The two never convert into each other in M1. Data files use µg (`UgSugar`, `UgPrey`, N§0).
   The loader multiplies by 1,000.
2. **Formats.**

   | Value | Format |
   | --- | --- |
   | Per-entity stocks: `crop`, `reserve`, `carriedAmount`, `broodFed` | Int32 ng |
   | Colony stores, pile stocks and caps | `Amount64` |
   | Per-tick rates | `…PerTickQ8` Int32 |
   | Probabilities and rates per tick | Uint32 Q32 (compare `rand(...) < pQ32`) |
   | Fractions | Q8 or Q16 |

   An `Amount64` is a `Float64Array` element that always holds an exact non-negative integer
   below 2^53. Only exact additions and subtractions of Int32-range integers are allowed on it.
   It is hashed as two uint32 words, low word first. This is still "integers only" in the sense
   of ADR-002, and the same technique as the `Float64Array` chunk keys in
   `packages/sim/src/fields.ts`.
3. **Loads (ADR-008 §a.3).**
   - The load per trip is the real load (`sugarLoadUgSugar`, `preyLoadUgPrey`, N§1.4) × a tuning
     multiplier `tuning.colony.loadMultiplier.<foodType>`.
   - Range 1..120, default 1, set per food type so that a distant source type can get its own
     value (N§5.2, recommendation 2).
   - The literal ADR-001 reading (× 120 on every load) is just the end of this range.
   - `fm budget` reports the implied multiplier k and the forager share that the budget needs.
4. **Food composition (`foods.json`).** Each food type (honeydew, nectar, sugar, prey, seeds,
   human) gives:
   - `nutrient`: `sugar` or `prey`;
   - `sugarFraction` for sugar foods (sucrose equivalent per mass of food);
   - `preyProteinFraction` for prey (`dryPreyProteinFraction`, N§5.3).

   In M1 a pile carries one nutrient (ADR-008 §a.5).
5. **Pile amounts.** Scenarios give piles in game units: `stockUgSugar` or `stockUgPrey`, plus an
   optional renewal `renewPerGameDayUg` and a cap `capUg`. These are design values: N§5.3 has
   "3 sugar sources renewing 25 mg per game day each, cap 50 mg". M3 replaces piles by plants
   and prey with their own units.

### 7. The species file, corrected from spec §13

Ids follow the numbers file. `…` marks a value transcribed from the numbers file; † marks an
`x-sourced` field.

```json
{
  "schemaVersion": 1,
  "id": "lasius_niger",
  "commonName": "Black garden ant",
  "queens": "single",
  "founding": "claustral",
  "maxColonySizeCount": "…†",
  "activity": { "minTempC": "…†", "optimumLowC": "…†", "optimumHighC": "…†", "diel": "day" },
  "developmentRefTempC": "…†",
  "activityFactor": { "restRatio": 1, "walkRatio": "…†", "carryRatio": "…†", "fightRatio": "…†" },
  "castes": {
    "worker": {
      "role": "minor",
      "bodyLengthMm": "…†", "freshMassMg": "…†", "speedCmS": "…†",
      "lifespanPotentialRealDays": "…†", "lifespanJitterFraction": "…",
      "metabolismRestUgSugarPerRealDay": "…†",
      "cropCapacityUgSugar": "…†", "reserveCapacityUgSugar": "…†",
      "sugarLoadUgSugar": "…†", "preyLoadUgPrey": "…†", "soloCarryMaxFreshMassRatio": "…†",
      "foragerHazardPerRealDay": "…†", "insideHazardPerRealDay": "…†",
      "callowRealDays": "…†", "nurseBiasEndRealDays": "…†", "forageBiasStartRealDays": "…†",
      "biteForceMn": "…† (M4)", "armourFraction": "…† (M4)"
    },
    "queen": {
      "role": "queen",
      "bodyLengthMm": "…†", "freshMassMg": "…†", "lifespanRealYears": "…†",
      "metabolismRestUgSugarPerRealDay": "…†",
      "eggBaseRatePerRealDay": "…†", "eggsPerWorkerPerRealDay": "…†", "eggMaxRatePerRealDay": "…†",
      "proteinPerEggUgPrey": "…†"
    }
  },
  "brood": {
    "eggDurationRealDays": "…†", "larvaDurationRealDays": "…†", "pupaDurationRealDays": "…†",
    "stageJitterFraction": "…",
    "proteinPerWorkerRaisedRealUgPrey": "…†", "larvaSugarPerWorkerRaisedRealUgSugar": "…†",
    "larvaStallLimitRealDays": "…†", "cannibalismRecoveryFraction": "…",
    "cannibalismOrder": ["egg", "larvaYoung", "larvaOld"]
  },
  "diet": { "honeydew": "…†", "nectar": "…†", "prey": "…†", "seeds": "…†", "human": "…†" },
  "pheromones": {
    "foodTrail": { "halfLifeS": "…†" }, "home": { "halfLifeS": "…†" }, "noEntry": { "halfLifeS": "…†" }
  },
  "recruitGain": "…",
  "weapons": ["bite", "formic_dab"],
  "aggression": { "neutralGroundFraction": "…", "homeGroundFraction": "…", "raidSizeRatio": "…" },
  "traits": ["aphid_farmer", "mass_recruiter", "hibernates"],
  "sources": { "/castes/worker/speedCmS": { "keys": ["design-m1-numbers"], "conf": "des", "verify": true } }
}
```

Fields the numbers file marks `conf: des` and calls "game units" go to `tuning.colony`, not to
the species file:

- the threshold model (N§8);
- the trophallaxis parameters (N§6);
- `larvaFeedPortionUgPrey`, `larvaFeedBoutS`, `sourceFeedS`;
- `deathCueDelaySec`, `undertakerPickupS`, `corpseDecayToGoneGameDays`;
- `queenLayingSatietyWindowGameDays`;
- `reserveRefillThresholdFraction`, `slowBelowReserveFraction`.

Corrections to spec §13, with reasons:

| Spec §13 | Here | Reason |
| --- | --- | --- |
| `proteinCost: 1` | `proteinPerWorkerRaisedRealUgPrey` (life-history total) | the "protein unit" was undefined; N§3.2 defines it as the dry prey needed to raise one worker |
| `carryFactor: 20` | `sugarLoadUgSugar`, `preyLoadUgPrey`, `soloCarryMaxFreshMassRatio` | N§0.1 C3; a carried mass per nutrient is what the model reads |
| `lifespanDays` | `lifespanPotentialRealDays` + `lifespanJitterFraction` + `foragerHazardPerRealDay` | N§1.2: potential lifespan and outside hazard are separate quantities |
| §4 "1, 3, 5, 8 units per tick" | `metabolismRestUgSugarPerRealDay` per caste × `activityFactor` ratios | ADR-001 point 5; N§0.1 C8 |
| none | crop, reserve, refill and slow-down fractions | spec §4 crop and private reserve; N§1.3 |
| none | queen `eggBaseRate…`, `eggsPerWorker…`, `eggMaxRate…`, `proteinPerEggUgPrey` | N§2 laying rule |
| age bands of 20 % / 60 % of lifespan (spec §4) | `callowRealDays`, `nurseBiasEndRealDays`, `forageBiasStartRealDays` | N§0.1 C1: absolute ages, overridable by need |
| `brood.eggDays` etc. | `…DurationRealDays` + `stageJitterFraction` | suffix rule; N§3.1 |
| `bite: 2`, `armour: 0.1` | `biteForceMn`, `armourFraction` | units; used from M4 |
| top-level `trailHalfLifeS` | `pheromones.<type>.halfLifeS` | one block per pheromone type; tuning keeps diffusion, floors and caps |
| `optimumC: [24, 30]` | `optimumLowC`, `optimumHighC` | one number per key, so each has a unit suffix and a source pointer |
| `maxColonySize`, `aggression` values | `…Count`, `…Fraction` | suffix rule |
| `sources: [list]` | JSON Pointer map with `conf` and `verify` | §4 |

*L. niger* has a single worker caste (spec §4; N§1). `castes` is an object keyed by caste name:

- `role` is one of `minor`, `major`, `gyne`, `male`, `queen`;
- caste indices are assigned in key order;
- species with majors (release 1.1) add a `major` entry with `minColonySizeCount` and their own
  `proteinPerWorkerRaisedRealUgPrey`.

### 8. Data hash

The FLG1 header field `dataHash` (ADR-004 §8) becomes a **per-run hash of what the run loads**:
`murmur3_32` with seed 0 over the canonical JSON of

```
{ "foods": …, "scenario": <the run's scenario>, "species": [<species the scenario uses, sorted by id>], "tuning": … }
```

- **Canonical JSON:**
  - object keys sorted by UTF-16 code unit at every level;
  - no whitespace;
  - numbers as `JSON.stringify` prints them.

  Keys marked `x-nohash` (`sources`, `commonName`, `description`, `notes`) are removed first.
- **Why change it.** Today's hash covers `JSON.stringify({ tuning, scenarios })` of every
  scenario in file order (ADR-004 addendum). Adding any scenario therefore invalidated every
  golden log, and reordering keys changed the hash.
- **Readers.** `fm replay` (`packages/tools/src/run.ts`) and the worker replay
  (`packages/app/src/worker/replay-run.ts`) already refuse a log whose `dataHash` differs from
  the build's. They now compare against `dataHashFor(scenarioId)`, exported by `packages/sim`.

### 9. Versioning, golden replays and saves

| Change | Data hash | Golden replay | Action |
| --- | --- | --- | --- |
| A hashed value in a loaded file | changes | fails with "data hash mismatch" | deliberate: `pnpm golden:update`, reported in the commit (CLAUDE.md) |
| A citation, name, description, `conf` or `verify` flag | unchanged | passes | none |
| A scenario that the golden run does not use | unchanged | passes | none |
| `schemaVersion` bump (shape change) | changes | regenerate | the loader reads only the current version; data files are not migrated |
| A save written under another data hash (M2) | — | — | ADR-007 decides. Default: refuse to load and offer replay from the log |

Saves need not stay compatible before M2 (ADR-008 §j).

### 10. CI gates

`pnpm check` runs these as data-package tests:

- schema check of every file;
- source coverage (`x-sourced` ↔ `sources`), bibliography keys and pointer resolution;
- unit suffixes, the 15-digit rule and ASCII;
- generated types up to date (regenerate and diff);
- the loader assertions (§5) for every species × scenario pair;
- the loader-coverage test (each `x-class` field is read through its helper);
- `fm budget` for every scenario with a living colony (ADR-008 §a.4). It fails when the forager
  share needed by a fed steady state exceeds the available share.

## Consequences

1. `packages/data/src/validate.ts` becomes generated types plus the schema interpreter. The M0
   files keep their content apart from the moves in §1 and the rename to `schemaVersion`. M0
   scenarios keep running in `"toy"` colony mode (ADR-008 §b.7).
2. The data hash changes once, in the M1.1 lane (new definition plus new files). The golden log
   is regenerated deliberately.
3. Biology reaches the sim only through the schema plus a source record. The numbers file's
   `verify` flags survive into data, so the M5.14 review list is generated, not hand-kept.
4. The load multiplier is data. If the owner prefers the literal × 120, or a source type needs a
   larger k, that is a data change and not a code change.
5. Design values in sim units (`Sec`, `GameDays`) are a deliberate class. Each one documents in
   the numbers file why it is not converted from a real duration: for example the death-cue
   delay (N§0.1 C5), the satiety window, the policy ramp and corpse decay.

## Addendum 2026-12-02: resting cost per visit

The §5 loader assertion "at N§1.3 values it is 27.8 ng" used a resting metabolism of 20 µg of
sugar per real day. Since the *L. niger* revision (`docs/design/m1-colony-numbers.md` R.1; ADR-008
addendum 2026-11-30, part 1) the worker rests at 28 µg per real day
(`packages/data/src/species/lasius_niger.json`, `castes.worker.metabolismRestUgSugarPerRealDay`).
One physiology period of 10 ticks therefore costs 28,000 × 10 / 7,200 = **38.9 ng** at rest. The
assertion itself (at least 16 ng per period) is unchanged.
