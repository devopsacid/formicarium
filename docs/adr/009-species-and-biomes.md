# ADR-009: Playable species, biomes and the New Game flow

- Status: Accepted with owner decisions (2026-11-29; see the addendum at the end). Scheduled
  after M5: the species roster is post-MVP content. Proposed 2026-11-28.
- Date: 2026-11-28
- Numbering: 006 (layers and navigation) and 007 (save format) stay reserved for M2. ADR-010 is
  reserved for aggregate populations inside a player colony (§7.3), needed before release 1.2.
- Governs: the species roster work ("MS", the species milestone in
  `docs/implementation-plan.md`), in `packages/data`, `sim`, `protocol`, `app`, `render`, `ui`
  and `tools`.
- Sources:
  - `docs/design/species-research.md` (cited as R§x): roster and release order (R§1, R§4.3), new
    features and MVP minimum per species (R§4.2), parameter tables (R§5), field-guide texts
    (R§6), Slovak names (R§7), open questions (R§8.1).
  - `docs/spec.md` §4 (castes, two-nutrient economy), §5 (chambers, reproduction), §7 (roster),
    §10 (size-gated unlocks, difficulty), §11 (views), §13 (species definition).
  - ADR-001…005 and ADR-008 with their addenda (ADR-008 addendum 2026-11-28 records what M1 built).
  - Code as of main `1f42b76`: `packages/sim/src/{store,nest,queen,brood,allocation,colony,
    trophallaxis,ants,tasks,world,scenario,rng}.ts`, `packages/sim/src/runtime/*`,
    `packages/data/schema/*.json`, `packages/data/src/{species/lasius_niger.json,foods.json,
    tuning.json,scenarios-living.json}`, `packages/protocol/src/{versions,snapshot-layout,
    world-objects,messages}.ts`, `packages/app/src/client/{scenario-table,world-params}.ts`.
- Values: this ADR fixes structure, formats and ownership. Biological numbers come from R§5 and
  from the species numbers the content lane is converting in `docs/design/`. Any number written
  here is either quoted with its R§ reference or marked *tuning* (a design value in
  `tuning.json`) or *des* (a placeholder the content lane replaces).

## Summary of decisions

| # | Decision |
| --- | --- |
| 1 | A species is one data file (schema version 2): an ordered caste list (index = `caste` column) with per-caste parameters and a size range; a queens and reproduction block; diet weights over food types; a foraging mode enum; activity window; nest type; defence; and an optional `mechanics` block per mechanic. Mechanics are a closed set, each implemented once in `sim` and switched on by the presence of its block. A lint rule bans species ids as literals in `packages/sim/src`. |
| 2 | Two nutrient currencies stay (ng sugar, ng prey, ADR-005 §6). Food types gain a **form** (liquid, solid, seed, leaf) and a **store kind**. Liquids and prey still convert to nutrients on unloading. Seeds are stored whole in a GRANARY zone (store kind SEED) and become sugar and prey only through a PROCESS task (lane STORE, task id 6) at per-caste rates. The ×k load rule applies per caste and food type. Leaf and fungus store kinds are reserved for *Atta*. |
| 3 | A colony is one identity that owns 1..16 nests. Queens are ordinary QUEEN entities; laying is pooled per nest (target and satiety per nest) with an accumulator per queen. Every entity gets a `nest` column. Stimuli, stores, store targets and forage room become per nest; policy and trail weights stay per colony. Budding (mechanic `budding`) creates a nest row at run time; workers and a queen walk there. An IDLE RELOCATE state moves full-cropped workers to a needier sister nest, which carries food between nests without surface trophallaxis. |
| 4 | Castes are entries of the caste list. Per-caste runtime arrays feed speed, crop, loads, metabolism, lifespan, processing rate and a fixed threshold offset per lane, latched into `thresholds` at eclosion. `chooseCaste` moves from pupation to hatching (egg → larva), so a larva's protein need and stall rule follow its destined caste; it also returns the queen caste for species that rear queens in the nest. |
| 5 | Biomes are a new data kind (`biomes/<id>.json`): world size, seeded pile rules, and an environment block (constant temperature now, the day and season curves of M3 later). A run is composed from **biome × start × difficulty × seed**; starts (`starts.json`) carry the species, founders, nest template and capacity. MVP biomes: `garden`, `garden_warm`; placeholders `arid_saltpan`, `rainforest`. |
| 6 | A New Game screen (species cards with EN/SK field-guide text, biome, difficulty, seed) produces a `GameSetup`. The worker composes the scenario; the FLG1 v4 header stores the setup as one ASCII string `biome/start` plus a difficulty byte, so replay rebuilds it. The main thread keeps a species and biome table (no `sim` or `data` import), checked by a drift test. Species of 1.1–1.3 show as "coming in 1.x" cards. |
| 7 | MVP minimum: *Linepithema* gets polygyny, up to 16 nests, budding, relocation, in-nest queen rearing, a constant brood survival factor and the warm garden; *Messor* gets seeds, a granary, PROCESS, minor and major castes and polygyny (budding off). Later species need swept movement checks above 3 cm per tick (*Cataglyphis*), a mobile nest row (*Eciton*) and ADR-010 aggregate populations (*Atta*, *Eciton*). |
| 8 | Versions: protocol 4, snapshot layout 3 (aggregates 512 words with a per-nest block, a `size` entity byte), entity layout 3 (`nest` column, size in 0.1 mm), input log 4 (setup header, record kind 6 `nestSite`), world objects format 3 (16 nests, GRANARY zone, pile store kind and food). One deliberate golden update per hash-changing lane. |
| 9 | Ten work packages in four waves (§8). The protocol contract P0 and the data schemas D1 land first. |
| 10 | Spike first: two nests of one colony with 4 queens each, 20,000 adults, measured against the ADR-008 §h budget before S-A is merged (§9). |

---

## 1. Species as data

### 1.1 What a species file expresses (schema version 2)

`packages/data/schema/species.schema.json` moves to `schemaVersion: 2`. The loader reads only
version 2 (ADR-005 §9: no migration of data files); D1 rewrites `lasius_niger.json` in the new
shape with unchanged values.

| Block | Fields (data suffixes per ADR-005 §3) | Read by |
| --- | --- | --- |
| identity | `id`, `commonName` (x-nohash), `latinName` (x-nohash), `release` (`mvp` \| `1.1` \| `1.2` \| `1.3`, x-nohash), `biomes` (array of biome ids, first = default) | loader, `fm data-report`, client table drift test |
| `castes` | **array**, index = value of the `caste` column (≤ 8 entries). Each: `id` (`^[a-z_]+$`), `role` (`worker` \| `queen` \| `male` \| `gyne`), `sizeClass` (0 = smallest worker), `bodyLengthMinMm`, `bodyLengthMaxMm`, `freshMassMg`, `speedCmS`, `lifespanPotentialRealDays` or `lifespanRealYears`, `lifespanJitterFraction`, `metabolismRestUgSugarPerRealDay`, `cropCapacityUgSugar`, `reserveCapacityUgSugar`, `loads` (array of `{ form, loadUg }`), `processRateRatio` (seed opening against the smallest worker, 1 for minors), `biteForceMn`, `armourFraction`, `proteinPerAdultRaisedRealUgPrey`, `larvaSugarPerAdultRaisedRealUgSugar`, `minColonySizeCount` (size gate, spec §10), `shareTargetFraction` (default share of workers), `thresholdOffsetsQ8` (8 integers, one per lane, §4.2), `tasksAllowed` (array of lane names), age-band fields (`callowRealDays`, `nurseBiasEndRealDays`, `forageBiasStartRealDays`), hazards (`foragerHazardPerRealDay`, `insideHazardPerRealDay`). The queen caste carries the laying fields of today (`eggBaseRatePerRealDay`, `eggsPerWorkerPerRealDay`, `eggMaxRatePerRealDay`, `proteinPerEggUgPrey`) plus `walkSpeedCmS` (budding) | runtime caste arrays (§4.1) |
| `queens` | `foundersCount` (default for starts), `maxPerNestCount`, `rearedInNestFlag` (queens come from the colony's own brood, no flight), `rearFromWorkersCount` | queen system, `chooseCaste` |
| `reproduction` | `nuptialFlightFlag`, `founding` (`claustral` \| `semiClaustral` \| `parasitic` \| `budding` \| `fission`) | M5 flight, field guide; MVP starts use founded colonies |
| `brood` | as today (durations, jitter, stall limit, cannibalism) | brood system |
| `diet` | array of `{ food, weightRatio }`; every `food` exists in `foods.json` | trail weights (§2.4), pile filter |
| `foraging` | `mode` (`massRecruit` \| `groupRecruit` \| `solitary`), `trailPheromoneFlag`, `recruitGain`, `homeVectorErrorFraction` (path-integration error per trip, 0 = exact), `maxRangeCm` | forage state machine |
| `activity` | `minTempC`, `optimumLowC`, `optimumHighC`, `stopTempC`, `lethalTempC`, `diel` (`day` \| `night` \| `both`) | M3 activity (constant temperature until then; §5.3) |
| `nest` | `type` (`excavated` \| `opportunistic` \| `bivouac` \| `carton`), `interNestMaxDistanceCm` | nest and budding systems; `bivouac` is refused by the loader until 1.3 |
| `defence` | `weapons` (closed enum: `bite`, `sting`, `formic_spray`, `formic_dab`, `repellent`), `aggression` block as today, `intraspecific` (`colony` \| `supercolony`) | M4 |
| `pheromones` | as today | fields |
| `mechanics` | an object whose keys are a closed set (§1.2). A key present = mechanic on; its value holds the mechanic's parameters. Every key is `x-optional` | systems installer (§1.3) |
| `sources` | JSON Pointer map as in ADR-005 §4; pointers into arrays use the index (`/castes/1/speedCmS`) | data gates |

The old `traits` string array is removed. Field-guide wording (aphid farmer, hibernates) moves
to i18n text; the mechanics it named become `mechanics` keys when they get code.

Schema subset (ADR-005 §2) has no maps, so keyed sets are arrays of records with an id field, and
uniqueness of ids is a rule in `rules.ts` (one function per rule, each with a test):

- caste ids unique; exactly one `role: queen`; at least one `role: worker`; `sizeClass` values of
  workers are 0..n−1 without gaps, in array order;
- `bodyLengthMinMm ≤ bodyLengthMaxMm`; the size fits the `size` column (§4.1, ≤ 25.5 mm);
- every `diet.food` and every `loads.form` exists in `foods.json`;
- a diet entry for a food of form `seed` needs `mechanics.seedHarvest`; a `leaf` food needs
  `mechanics.fungusGarden` (refused until 1.2);
- `mechanics.budding` needs `mechanics.polydomy`; `queens.maxPerNestCount > 1` needs
  `mechanics.polygyny`;
- every biome in `biomes` exists and is not a placeholder unless the species' `release` is not
  `mvp`.

### 1.2 Mechanics (closed set, ids fixed forever)

| Id | Key | Parameters (examples) | Implemented in | Ships |
| --- | --- | --- | --- | --- |
| 0 | `polygyny` | none (counts are in `queens`) | `queen.ts` | MS |
| 1 | `polydomy` | `maxNestsCount` (≤ 16) | `nest.ts`, `relocate.ts` | MS |
| 2 | `budding` | `fromWorkersPerNestCount`, `workerShareFraction`, `queensPerBudCount`, `distanceMinCm`, `distanceMaxCm`, `cooldownGameDays` | `budding.ts` | MS |
| 3 | `seedHarvest` | `processChunkUgSeed`, `processS`, `granaryBufferGameDays` | `process.ts`, `stores.ts` | MS |
| 4 | `broodSurvival` | `survivalEggToAdultFraction` (at the biome temperature until M3) | `brood.ts` | MS |
| 5 | `pathIntegration` | none (error is `foraging.homeVectorErrorFraction`) | `ants.ts` | 1.1 |
| 6 | `heatDeath` | none (uses `activity.lethalTempC`) | M3 physiology | 1.1 |
| 7 | `fungusGarden` | efficiency, temperature window | `garden.ts` | 1.2 |
| 8 | `wasteCaste` | none (caste `tasksAllowed`) | allocation | 1.2 |
| 9 | `bivouac` | core temperature | `nest.ts` mobile rows | 1.3 |
| 10 | `broodCycle` | phase lengths, batch size | `queen.ts` batch laying | 1.3 |
| 11 | `swarmRaid` | raids per day, angle | `raid.ts` | 1.3 |
| 12 | `fission` | threshold | `budding.ts` (whole-colony split) | 1.3 |
| 13 | `aphidFarming` | | M3.6 | M3 |
| 14 | `hibernation` | | M3.8 | M3 |
| 15 | `repletes` | | later | — |

New ids are appended; an id is never reused. A mechanic that is not yet implemented is refused by
the loader with a named error, so a data file cannot switch on code that does not exist.

### 1.3 How the sim reads it

- `loadRuntime` converts once (ADR-005 §5). `RuntimeSpecies` gains `castes: RuntimeCaste[]`,
  `mechanicMask: number` (bit = id) and one typed, frozen parameter struct per mechanic
  (`budding: RuntimeBudding | null`, …).
- The living installer in `scenario.ts` registers a mechanic's system only when some species of
  the run has the bit set. A system that is shared by all species reads the bit per colony
  (`(rt.colonySpeciesMask[c] & MECH_POLYGYNY) !== 0`), never the species id.
- **No species-name branches.** A new ESLint rule for `packages/sim/src/**` (not tests) rejects
  string literals that equal a species id in `packages/data/src/species/` (the rule reads the
  directory at lint time). Code switches on mechanics, modes and caste fields only.

---

## 2. Generalised food model

### 2.1 Food types (`foods.json`, schema version 2)

| Field | Meaning |
| --- | --- |
| `form` | `liquid` (drunk into the crop and carried as SUGAR_LOAD), `solid` (prey, carried), `seed` (carried and stored whole), `leaf` (carried; refused until 1.2) |
| `storeKind` | where it goes on unloading: `sugar`, `prey`, `seed`, `leaf` |
| `sugarFraction`, `preyProteinFraction` | as today, for liquid and solid foods |
| `processYieldSugarFraction`, `processYieldPreyFraction` | for `seed`: ng of sugar and ng of prey (protein equivalent) per ng of seed opened. Sourced or `des`; the content lane sets them |

Seed amounts use a new data suffix `UgSeed` (µg of seed fresh mass; runtime `NgSeed`, Int32 per
entity, Amount64 in stores), added to ADR-005 §3 by D1; `UgLeaf` follows in 1.2.

The two currencies of ADR-005 §6 stay: integer ng of sucrose equivalent and integer ng of dry prey.
Adults burn sugar, larvae grow on prey, as ADR-008 §a.1. A seed is a third **stock**, not a third
currency: it is worth nothing until a worker opens it. This keeps the ADR-008 budget, `fm budget`
and the B/S/P bands valid for every species.

### 2.2 Store kinds and where they live

`NestStores` (`stores.ts`) becomes `STORE_KINDS = 8` Amount64 slots per nest, ids fixed:

| Id | Store kind | Zone | Filled by | Emptied by |
| --- | --- | --- | --- | --- |
| 0 | SUGAR | STORE | unloading liquid loads; PROCESS yield | FEED, nurses, foragers topping up, physiology drink |
| 1 | PREY | STORE | unloading prey; PROCESS yield; cannibalism recovery | nurses |
| 2 | SEED | GRANARY (zone kind 8) | unloading seed loads | PROCESS |
| 3 | LEAF | GARDEN (zone kind 9, reserved) | 1.2 | fungus garden |
| 4 | FUNGUS | GARDEN | 1.2 | nurses (larval food) |
| 5–7 | reserved | | | |

`Nutrient.SUGAR = 0` and `Nutrient.PREY = 1` keep their values, so M1 code and hashes are
unchanged for those two kinds. The NESTS hash section writes all eight slots (two words each).
A nest without a GRANARY zone refuses seed unloading (the scenario validator requires the zone
when the species has `seedHarvest`).

### 2.3 PROCESS: seed opening (lane STORE, task id 6)

ADR-008 §e.1 reserved lane 5 "STORE / handle food". It becomes **PROCESS**. The name avoids a
clash with `IdleState.MILL`, which already means walking about the chamber.

- **States** (`taskState`): 0 TO_GRANARY, 1 OPEN (timer), 2 TO_STORE.
- **Rule.** In the GRANARY zone the worker withdraws `min(processChunkNgSeed, storeSeed)`, waits
  `round(processTicks / processRateQ8[caste] × 256)` ticks (majors open faster, R§5.3
  `majorSeedOpenSpeedupRatio`), then walks to the STORE zone and deposits
  `floor(chunk × yieldSugarQ16 >> 16)` sugar and `floor(chunk × yieldPreyQ16 >> 16)` prey. The
  remainder is husk: counted (aggregate 165), not stored. A worker that dies while opening loses
  the chunk into "food lost in deaths" (ADR-008 §f.2).
- **Stimulus**, per nest: `255 × min(1, deficit / (processorsEngaged + 1) / chunksPerProcessor)`
  where `deficit = max(sugarNeed, preyNeed)` of the nest (the store needs of §2.4) and the
  stimulus is 0 while `storeSeed < processChunkNgSeed`. Engaged processors lower it, as nurses do.
- **Allocation.** Only castes whose `tasksAllowed` contains `store` take it; the caste's
  `thresholdOffsetsQ8[5]` makes majors take it first (§4.2).

### 2.4 Forage need with N food types

The forage stimulus of ADR-008 §e.2 (as built: `(max(sugarNeed, preyNeed) + recruit) × room`,
see the ADR-008 addendum) gains a third need for seed-harvesting species:

```
seedNeed   = 255 × max(0, 1 − storeSeed / seedTarget)          // seedTarget = granaryBufferGameDays × the nest's seed demand
                                                               // seed demand = max(sugar demand / yieldSugar, prey demand / yieldPrey)
stimulus   = (max(sugarForageNeed, preyForageNeed, seedNeed) + recruit) × room
sugarNeed, preyNeed             : as built, against the SUGAR and PREY stores only (used by NURSE, PROCESS, relocation)
sugarForageNeed, preyForageNeed : the same formulas with storeSeed × yield added to the store (used by FORAGE only)
```

So a granivore keeps harvesting while its granary is below target even with full nutrient stores,
and a full granary lets the PROCESS lane, not foraging, answer a nutrient need. For a species
without `seedHarvest`, `storeSeed` is 0 and both pairs are equal, so *L. niger* is unchanged.

**Trail weight per food type.** The field is per colony and pheromone type, so trail weights stay
per colony (built from the colony's summed needs). For a food `f`:

```
weightQ8[f] = clamp(trailNeedFloorQ8, 255, needOf(f) × 255 / topNeed) × dietQ8[f] / 255
needOf(f)   = sugarNeed if storeKind = sugar; preyNeed if prey; max(seedNeed, sugarNeed, preyNeed) if seed
```

`dietQ8[f]` comes from `diet.weightRatio`, normalised so the species' top food is 255. A food the
species does not eat (no diet entry) is ignored at pickup: the forager does not pick it up and
does not lay trail from it. This is still the "deposit only" rule of the ADR-008 addendum: weights
change trail strength, there is no accept/reject probability at the pile.

### 2.5 The ×k load rule

```
loadNg[caste][food] = round(loads[caste][form(food)] µg × 1000 × loadMultiplier[food])   // k ∈ [1, 120], tuning, per food type
```

- `loads` are per caste and form (`liquid` for SUGAR_LOAD, `solid`, `seed`, `leaf`), sourced or
  `des` in the species file; majors carry more.
- `tuning.colony.loadMultiplier` keeps one k per food type (it already has `seedsRatio`). The
  loader assertion "every load within 1× and 120× of the real load" runs per caste.
- New carried types (ADR-008 §a.1 list, ids fixed): 7 SEED_LOAD, 8 LEAF_LOAD (1.2), 9 FUNGUS
  (1.2, nurses).

### 2.6 Protocol and aggregate changes

Snapshot layout 3 (§8.1 table) assigns words 160–167 to seeds and processing, and the per-nest
block carries `STORE_SEED_UG` and `TARGET_SEED_UG`. World objects format 3 gives each pile its
`storeKind` (replacing `nutrient`, same values 0 and 1) and its food index. The renderer draws seed
piles and SEED_LOAD crumbs with their own shape (visual detail 13).

---

## 3. Polygyny and multi-nest colonies

### 3.1 Identity

- **Colony** = one identity: the `colony` column, one pheromone field set per type (shared by all
  its nests), one policy, one panel, and in M4 one scent vector. `MAX_COLONIES` stays 8.
- **Nest** = one row of `NestTable` with its own layer (`2 + row`), chamber, zones, portal,
  surface entrance and stores. `MAX_NESTS` rises from 8 to 16 (sim and protocol), so layers are
  2..17. A row has `colony`, `active`, `foundedTick` and `sister` (the nearest other active nest of
  the colony, recomputed when a nest is founded or abandoned).
- **Entity column `nest`** (entity layout 3, u8, 255 = none): the home nest of a worker; the nest
  a queen, a brood item or a nest corpse lies in. Surface code uses it to pick the entrance a
  homeward ant walks to; nest code already knows the nest from the layer. Founders and eggs get
  the nest they spawn in; eclosion keeps it.

### 3.2 Queens

- Queens are QUEEN entities (no list structure). At each window close the colony census writes a
  fixed per-nest index `queenSlots[nest × MAX_QUEENS_PER_NEST + k]` (`MAX_QUEENS_PER_NEST` =
  8, *tuning* `queensPerNestCap`), in ascending slot order. `ColonyLedger.queenId` becomes that
  array; `QueenState` per colony becomes "any queen alive".
- **Laying is pooled per nest.** Per nest, every 10 ticks:
  `target = min(eggMax × q, eggBase × q + eggsPerWorker × workersInNest)` with `q` the nest's living
  queens; satiety is a per-nest EMA (the as-built request-outcome form, ADR-008 addendum), stored
  in the NESTS section. Each queen gets `target × satiety / q` into her own accumulator
  (`broodProgress` + `taskTimer`, as today) and lays from her own protein buffer (`broodFed`).
  Nurses feed the hungriest queen of the nest first.
- **Why pooled.** Workers limit brood care, so colony output saturates with workers, not queens
  (per-queen fecundity is lower in polygynous colonies, R§4.2). Per-queen satiety would need a new
  column and would let one queen starve beside a fed one, which the request-outcome EMA cannot
  express cheaply.
- **Queen loss.** The orphan flag (ADR-008 §k Q4) becomes per nest; the colony flag is set only
  when no nest has a queen.
- **Queen rearing in the nest** (`queens.rearedInNestFlag`): `chooseCaste` returns the queen caste
  for a hatching larva when `queensInNest < maxPerNestCount`, the colony has at least
  `rearFromWorkersCount` workers and the CASTE draw falls under *tuning* `queenRearProb` (Q16 at runtime). The
  pupa ecloses in place as `Kind.QUEEN` with speed 0 (mating in the nest is implied; R§5.2
  `nuptialFlightFlag: false`). Queen execution after a year (R§5.2 `queenReplacementRealYears`) is
  deferred.

### 3.3 Budding (mechanic `budding`)

Colony phase, at a window close, at most one bud per colony per `cooldownGameDays`:

1. **Trigger.** A nest with `workers ≥ fromWorkersPerNestCount × expansionFactor` and at least
   `queensPerBudCount + 1` queens (so the parent keeps one), active nests < `maxNestsCount`, and
   `liveCount < capacity − spawnReserve`. `expansionFactor = 1 − policy.EXPANSION / 200` (policy key
   7, §6.4: −100..100 → 1.5..0.5).
2. **Site.** The pending `nestSite` intent of the colony if it is valid (inside the world, at
   least `distanceMinCm` from every entrance, within `interNestMaxDistanceCm` of an own entrance),
   else up to 8 candidate points on a ring of radius `distanceMinCm..distanceMaxCm` around the
   parent entrance, from `rand(seed, BUD, tick, colony, k)`; the first valid one wins. No valid
   site: no bud this window.
3. **Create.** Take the lowest inactive `NestTable` row; write its chamber and zones from the
   run's nest template (§5.2), add an entrance to `WorldTables` (hashed in WORLD), set `active`,
   recompute `sister` for the colony, flag the world objects as changed.
4. **Emigrants.** One pass over the store in ascending slot order selects workers of the parent
   nest that are IDLE or NURSE without a claim and not carrying, each with probability
   `workerShareFraction` (Q16 draw `rand(seed, BUD, tick, id, 0)`), plus the `queensPerBudCount`
   youngest queens. Each gets `nest = child`. Workers enter `IdleState.RELOCATE` toward the child;
   before crossing the portal they top up their crops from the parent's sugar store (as foragers do
   at LEAVE, ADR-008 addendum), which moves food without any transfer from nothing. Queens get
   `speed = walkSpeedUnits` and queen state EMIGRATING; they walk the same route and stop in the
   child's QUEEN zone.
5. **No brood moves** in MS: brood carrying (`carriedType` 5 BROOD) is M2/M5.5 work. The child
   raises its own from its queens.
6. **Abandonment.** A nest with no workers, no queens and no brood for 1 game day becomes inactive;
   its stores are lost and counted. Its row and layer can be reused.

### 3.4 Relocation between sister nests (`IdleState.RELOCATE`, value 3)

- At the IDLE decision (ADR-008 §e.4 step 3, before FEED/MILL/REST), a worker with crop fill ≥
  `offerAbove`, in a nest whose colony has `polydomy` and an active `sister`, relocates with
  probability `relocateQ16 × imbalanceQ8[nest] / 255` (*tuning* `relocateProb`).
  `imbalanceQ8[nest] = clamp255(needQ8[sister] − needQ8[nest])`, where `needQ8` is the larger of the
  sister's sugar and prey store needs, computed per nest at window close. Only a needier sister
  draws workers.
- **Route.** Steer to the own portal, cross, steer on the surface to `sisterEntrance − ownEntrance`
  by the home vector, re-enter at the sister's entrance, set `nest = sister`, become IDLE. The
  full crop is then shared there by ordinary trophallaxis. Relocating workers lay the colony's
  home marker under the existing `homeDepositRangeCm` rule, so trunk trails between nests become
  visible.
- **Drift.** A homeward forager that passes within `entranceRadius` of any active entrance of its
  colony may enter it and adopt it as its nest. This is cheap and matches unicolonial behaviour.
- **Why not surface trophallaxis** (R§4.2 suggested it): the surface is the busiest layer;
  ADR-008 §d keeps trophallaxis nest-only for cost. Relocation moves food and workers together with
  no new pairing system, and its cost is bounded by the IDLE evaluations that already run.

### 3.5 Aggregation across nests

| Item | Rule |
| --- | --- |
| Colony panel (words 0–199) | sums over the colony's active nests; `QUEEN_*` words show the count and the mean satiety of the nests with queens |
| Per-nest block (words 256–447) | one 12-word record per nest row (§8.1) for the nest view, the nest picker and entrance badges |
| Stimuli (ALLOC hash section) | per nest: `stimulus[nest × 8 + lane]`; window sums per nest; the census tallies by the `nest` column |
| Store targets | per nest, from that nest's population (as built, with `storeBufferGameDays`) |
| Forage room | per nest (pool = forager-age workers of that nest) |
| Policy target and ramp | per colony (one slider set) |
| Trail weights | per colony, from the sum of the nests' needs |
| Death counters, day windows, ledger | per colony (unchanged) |

### 3.6 Capacity and cost at 20,000 adults

- **Capacity.** Living starts set `capacityAnts ≥ 2.5 × target adults` (ADR-008 §c.1). A
  *Linepithema* colony is capped at 20,000 adults over all nests by its
  `maxColonySizeCount` (the queen stops laying at the cap, as today at `capacity − spawnReserve`),
  capacity 65,536. The client's `MAX_CAPACITY` and `MAX_REPLAY_CAPACITY` rise from 32,768 to 65,536
  (already recommended in the ADR-004 addendum §8).
- **Cost estimate** (Node, idle machine; to be measured in the spike, §9):

  | Work | Estimate |
  | --- | --- |
  | Census by nest | same single pass; +1 column read: < 0.05 ms |
  | Stimuli, targets, room per nest | 16 × 8 lanes per window: ~0 |
  | Laying: up to 128 queens every tick | < 0.05 ms |
  | Relocation decision | one extra branch in IDLE evaluations already counted in §h: ~0 |
  | Relocating walkers on the surface | ≤ 3 % of adults (des) at the forager cost of §h: ≤ 0.1 ms |
  | Budding pass | O(hwm) once per bud (≤ 1 per colony per cooldown): ~0.3 ms on that tick only |
  | Layered spatial hash with 16 nest grids | same entity count; 16 small bucket grids: ~0 |
  | Trophallaxis | per nest layer, same initiators: unchanged |
  | Memory | `nest` column 64 KB at 65,536 slots; NestTable 16 rows; per-nest aggregates 768 B per slot |

  Expected total ≤ +0.3 ms mean against the ADR-008 §h table (≈ 7.5 ms target, 10 ms gate).

---

## 4. Caste polymorphism

### 4.1 Columns and runtime arrays

- `caste` (existing u8) = index into the species' caste list. `Kind` stays the life stage (WORKER,
  QUEEN, BROOD, …); the caste says which worker (or which reproductive) it is.
- `size` (existing u8) = body length in **0.1 mm** from entity layout 3 (ADR-005 §3 said 0.05 mm;
  0.05 mm caps at 12.75 mm, too small for *Atta* majors and *Camponotus*). Drawn at eclosion
  between the caste's `bodyLengthMinMm` and `bodyLengthMaxMm`, skewed up by the larva's protein
  surplus (`broodFed` above need), draw `rand(seed, CASTE, tick, id, 1)`. It is published in the
  snapshot (§8.1) so the renderer scales sprites.
- **Per-caste runtime arrays**, flat and indexed `species × 8 + caste`, built by the loader so hot
  paths read one typed array: `speedUnits`, `cropCapNg`, `reserveCapNg`, `restCostQ8`,
  `lifespanTicks`, `loadNg[form]`, `processRateQ8`, `proteinPerAdultNg`, `larvaSugarNg`,
  `thresholdOffsetQ8[8]`, `tasksAllowedMask`, `minColonyWorkers`, `shareTargetQ16`. Code that
  today reads species-level worker values (`#cropCap[species]` in `ants.ts`, physiology costs)
  switches to the caste index. For *L. niger* (one worker caste) every value is unchanged, so the
  M1 bands hold.

### 4.2 How allocation treats castes

- **Thresholds.** At eclosion `θ_ind[k] = clamp(1, 255, thresholdBaseQ8 + offset_k +
  thresholdOffsetsQ8[caste][k])`, latched in the `thresholds` column (caste is fixed for life, so
  latching is exact). Example for *Messor* majors (*des*): PROCESS −40, GUARD −40, NURSE +40,
  FORAGE +16. The age bias and the policy bias are added at evaluation as today.
- **Capability.** A lane not in `tasksAllowedMask[caste]` has stimulus 0 for that ant (an *Atta*
  gardener never forages; a soldier never nurses).
- **Stimuli are shared.** No stimulus is per caste: different castes answer the same need at
  different thresholds, so the division of labour by size emerges as it does by age.
- **Policy.** `CASTE_MAJOR_PCT` (ADR-008 §g, stored since M1) is now read by `chooseCaste`.

### 4.3 Brood caste determination (`chooseCaste`, moved to `caste.ts`)

```
chooseCaste(rt, speciesIdx, nest, colonyWorkers, casteCounts, policy, draw) → caste index
```

- **When:** at hatching (egg → larva), not at pupation as ADR-008 §c.4 says. The destined caste
  sets the larva's protein need (`proteinPerAdultNg[caste]`), so growth gating and the hungry and
  stalled rules need it while the larva grows. The value goes into `destinedCaste` (existing
  column).
- **Order of checks:** (1) queen caste if the queen-rearing rule of §3.2 fires; (2) for each worker
  caste above the smallest, in descending `sizeClass`: if `colonyWorkers ≥ minColonyWorkers` and
  the caste's share is below `shareTargetQ16 × (1 + CASTE_MAJOR_PCT_adjust)` (*tuning*
  `casteShareGainQ8` maps the slider's 0..100 to a 0.5..2× share), take it with probability
  `casteTakeProb`; (3) else the smallest worker caste.
- **Downgrade under famine:** a larva destined for a larger caste that stalls for
  `larvaStallLimitTicks` with `broodFed ≥ proteinPerAdultNg[smallest]` pupates as the smallest
  caste instead of becoming a cannibalism candidate. Size follows nutrition, as in nature.
- **Males and gynes** (M5) are added as further branches; *L. niger* returns the minor index on
  every path, so its hash is unchanged by the move except through the layout bump.

---

## 5. Biomes as data

### 5.1 Biome file (`biomes/<id>.json`, new kind, `biome.schema.json`)

| Field | Meaning | Until M3 |
| --- | --- | --- |
| `id`, `status` (`playable` \| `placeholder`), `release` | identity; placeholders cannot be loaded into a run | |
| `worldWidthCm`, `worldHeightCm` | world size (generic log bound 4,096 cm; §7.3 for arid) | used |
| `entrance` | `{ xFraction, yFraction }` of the first nest's entrance | used |
| `pileRules` | array of `{ food, count, distanceMinCm, distanceMaxCm, radiusCm, stockUg, renewUgPerGameDay, capUg, qualityQ8, region }`; `region` is `any` or a named region | used by the generator |
| `regions` | named rectangles in world fractions (`dryPatch`, `paving`, …) | used for seed piles |
| `environment` | `temperatureC` (constant), `dayAmplitudeC`, `dayPeakHour`, `nightFraction`, `seasonAmplitudeC`, `humidityFraction` | only `temperatureC` is read (replaces `tuning.colony.m1TemperatureC`); the rest is validated and stored for M3.1 |
| `soil` | material mix for M2 | stored, not read |

Biome values that describe nature (temperatures) are `x-sourced`; pile rules are design values
(ADR-005 §1 rule: they go in the biome file because they are per biome, and they carry no source).

**MVP biomes** (content lane fills the numbers):

| Biome | Notes |
| --- | --- |
| `garden` | today's `m1-colony` world (600 × 600 cm, 25 °C), as pile rules instead of fixed coordinates, plus a `dryPatch` region with seed piles |
| `garden_warm` | Mediterranean or urban paving variant for *Linepithema*: warmer constant (*des* about 28 °C, inside R§5.2's 30–34 °C foraging optimum once M3 makes it vary), more sugar sources, fewer prey |
| `arid_saltpan` | placeholder (1.1, *Cataglyphis*) |
| `rainforest` | placeholder (1.2/1.3, *Atta*, *Eciton*) |

### 5.2 Starts (`starts.json`, new kind)

A start is the design of a colony at tick 0 for one species: `{ id, species, founders, nest,
capacityAnts }`, reusing today's `FoundersDef` and `NestDef` (the nest block is also the template
for budded nests). Example ids: `lasius_niger.colony10`, `linepithema_humile.network`,
`messor_structor.colony`. The capacity is in the data (and mirrored in the client table, §6.2)
because the main thread sizes the snapshot buffers before the worker starts.

### 5.3 Composition: scenario = biome × start × difficulty × seed

```
composeScenario(bundle, setup: GameSetup, seed) → ScenarioDef   // packages/sim/src/runtime/compose.ts
```

- The result is an ordinary living `ScenarioDef` (today's schema), so everything after it
  (`loadRuntime`, the living installer, the tests) is unchanged.
- Piles: for each rule and `k < count × supplyRatio`, a point at a distance and angle from
  `rand(seed, WORLDGEN, 0, ruleIndex × 256 + k, j)`, rejected and redrawn (up to 8 draws) when it
  overlaps another pile or the midden; integer maths only, at load.
- **Difficulty** (spec §10: "changes the world, never the rules"): `tuning.difficulty.levels`
  (`easy`, `normal`, `hard`), each `{ supplyRatio, renewRatio, outsideHazardRatio }` (*tuning*).
  M3/M4 add predator and rival density to the same record.
- **Data hash** for a composed run: canonical JSON (ADR-005 §8) of
  `{ biome, difficulty: <level record>, foods, species: [<start's species>], start, tuning }`.
  `dataHashForSetup(setup)` is exported by `packages/sim` next to `dataHashFor(scenarioId)`.
- Named scenarios (`trail-toy`, `m1-*`, benches) stay as they are for tests and the golden log.

---

## 6. The start flow

### 6.1 New Game screen

- **Where:** `packages/ui/src/new-game/**`, opened on a first visit without URL parameters and by
  the existing "New world" action (the current world picker fieldset in `hud.tsx` becomes a button
  that opens it; the `confirmNew` dialog stays).
- **Content:**
  - species cards: common name and Latin name (Latin first where the Slovak name has low or
    proposal confidence, R§7), the field-guide text (R§6), a difficulty badge, the axis line
    ("supercolony", "granary") and the release state;
  - biome select (the species' `biomes`; placeholders hidden);
  - difficulty (easy, normal, hard);
  - seed (number field plus a "random" button using `crypto.getRandomValues` on the main thread;
    the seed then goes into the log, so determinism is untouched);
  - Start.
- **Text** goes through i18n keys (plan D4), English and Slovak: `species.<id>.name`,
  `species.<id>.latin`, `species.<id>.guide`, `species.<id>.axis`, `biome.<id>.name`,
  `difficulty.<level>`, `newGame.*`. The content comes from R§6 and R§7; the Slovak names marked
  "proposal" or "low" are shown only next to the Latin name.
- **URL:** `?species=<startId>&biome=<id>&difficulty=<level>&seed=<n>` (`world-params.ts`);
  `?scenario=` keeps working for named scenarios (dev, e2e, golden).
- **Accessibility:** cards are a radio group with keyboard selection; disabled cards stay
  focusable and say why.

### 6.2 What the main thread knows

The main thread may not import `sim` or `data` (CLAUDE.md, ADR-004 §1). It gets two hand-kept
tables, each checked against the data by a test in `packages/app/src/worker/` (the pattern of
`scenario-table.test.ts`):

```ts
// packages/app/src/client/species-table.ts
export const SPECIES_TABLE = [
  { id: 'lasius_niger', start: 'lasius_niger.colony10', release: 'mvp', status: 'playable',
    biomes: ['garden'], difficulty: 'easy', capacity: 8192 },
  { id: 'linepithema_humile', start: 'linepithema_humile.network', release: 'mvp',
    status: 'playable', biomes: ['garden_warm', 'garden'], difficulty: 'medium', capacity: 65536 },
  { id: 'messor_structor', start: 'messor_structor.colony', release: 'mvp', status: 'playable',
    biomes: ['garden'], difficulty: 'medium', capacity: 16384 },
  { id: 'cataglyphis_fortis', release: '1.1', status: 'later' },
  { id: 'atta', release: '1.2', status: 'later' },
  { id: 'eciton_burchellii', release: '1.3', status: 'later' },
] as const;
// packages/app/src/client/biome-table.ts: id, status
```

Capacities above are examples; the drift test makes them equal to `starts.json`. "Later" rows
have no start and are checked only for id and release (their species file may not exist yet; the
field-guide text lives in i18n).

### 6.3 Setup on the wire and in the log

```ts
export interface GameSetup { biome: string; start: string; difficulty: 0 | 1 | 2 }   // ids ^[a-z0-9_.]+$
// init (protocol 4): exactly one of
//   scenario: string            (named scenario, as today)
//   setup: GameSetup            (composed)
```

**FLG1 version 4 header** (ADR-004 addendum §8 layout, one field reinterpreted):

| Offset | v3 | v4 |
| --- | --- | --- |
| @40 | `u16` scenario byte length n | unchanged |
| @42 | `u16 0` | `u8 setupKind` (0 named scenario, 1 composed setup), `u8 difficulty` |
| @44 | n ASCII bytes, scenario id | setupKind 0: scenario id; setupKind 1: `<biome>/<start>` |

- `readInputLog` returns `{ scenario } | { setup }`. Replay (`fm replay`, worker replay) calls
  `composeScenario` with the header's setup and seed and compares `dataHashForSetup(setup)` with
  the header's `dataHash`, refusing a mismatch as today.
- Record kind 6 `nestSite`: payload 12 bytes `u8 colony, u8 0, u16 0, i32 x, i32 y` (pu, surface).
- v3 logs are no longer read (ADR-004 practice); the golden log is rewritten as v4 with the hash
  unchanged (log-format change only), then re-pinned by the lanes that change behaviour.

### 6.4 Intents and policy

- `PolicyKey.EXPANSION = 7` (−100..100): scales the budding threshold (§3.3). Validated like the
  other keys; ignored by colonies without `budding`.
- `nestSite { colony, x, y }`: the player marks where the next bud should go (a click with a new
  "nest site" tool, shown only for species with `budding`). It replaces the colony's pending site;
  the site is checked when the bud happens, not when the intent arrives (the intent is valid if
  the point is inside the world).

### 6.5 Coming-later species

Cards for 1.1–1.3 species show the field-guide text, the axis line and a "coming in 1.x" label,
and cannot be started. No unlock or progress gating in the MVP (§10, owner decision O4). The
cards are a field-guide teaser, in line with R§3.4 item 4.

---

## 7. Per-species minimum and future-proofing

### 7.1 *Linepithema humile* (MS)

| In | Deferred |
| --- | --- |
| `polygyny`, founders 3 queens in one nest (*des*; R§5.2 gives 5 per nest as a design value) | queen execution after about a year (R§5.2) |
| `polydomy` up to 16 nests, shared fields and policy | inter-supercolony aggression (M4, `defence.intraspecific`) |
| `budding` with `fromWorkersPerNestCount` 2,000 (R§5.2 *des*), EXPANSION policy, `nestSite` intent | brood carried to the bud (needs BROOD carrying, M2/M5.5) |
| relocation and drift between nests | surface trophallaxis |
| queen rearing in the nest (`rearedInNestFlag`) | temperature-dependent development (M3.1 Q10) and the 32 °C brood death (R§5.2) |
| `broodSurvival` as a per-stage survival draw at the biome's constant temperature: `p_stage = survival^(1/3)`, drawn at each stage change (CASTE/BROOD draw) | dispersal by vehicles |
| `garden_warm` biome; small, fast workers; sugar-weighted diet (R§5.2 `dietSugarShareFraction` 0.7 *des*) | nest abandonment by choice (only empty nests close) |

R§5.2 gives at best 16 % egg-to-adult survival. Played literally beside *L. niger*'s 100 %, it
needs a matching laying rate; the content lane sets both so that `fm budget` and the growth bands
hold (§10, O6).

### 7.2 *Messor structor* (MS; Central European polygynous, no-flight life history)

| In | Deferred |
| --- | --- |
| food `seeds` (form `seed`, store kind SEED) with process yields (*des*) | germination and mould in damp stores (R§5.3 `storeGerminationFlag`), store humidity |
| seed piles in the `garden` biome's `dryPatch` (renewable piles until M3.4 seed fall) | seed width limit for opening (R§5.3 `seedOpenMaxWidthMm`) |
| GRANARY zone, SEED store, PROCESS task, seed need in the forage stimulus | husks carried to the midden (counted only) |
| castes `minor` and `major`; major share target 0.15 (R§5.3 *des*), size gate `minColonySizeCount` 500 (spec §10), protein ratio 3–5 (spec §4), process rate 1.5× (R§5.3) | a medium caste (R§5.3 range 2–3 classes) |
| `polygyny`, founders 3 queens (R§5.3 *des*), `rearedInNestFlag`, `nuptialFlightFlag: false` | `polydomy` and `budding` (data switch later; the code exists from *Linepithema*) |
| | drought (M3.2 weather) |

**Life history.** The Retz form (polygynous, unicolonial, no flight; `schlicksteiner2006`,
`steiner2018`) is used, as asked. It is the Central European *M. structor* s. str.; the swarming,
multicolonial German populations are *M. ibericus* (R§2.1, F6). The cost: *Messor* cannot use the
M5 nuptial-flight score, so the score needs a non-flight reproduction measure (§10, O5). Budding
stays off in MS so that *Messor* plays as the granary economy, not as a second supercolony.

### 7.3 What later species need from today's structures

**1.1 *Cataglyphis fortis* (50 cm/s, R§5.4).**

- 50 cm/s = 5 cm per tick = 1,280 pu per tick = 20,480 speed units. The `speed` column (u16,
  1/4096 cm per tick) holds up to 160 cm/s, so storage is fine. The schema maximum `speedCmS` 16
  rises to 100 in D1.
- What breaks above about 3 cm per tick: point-in-circle tests with radii smaller than one step
  (entrance radius 3 cm, antenna reach 3 cm, contact radius 0.6 cm); at 10× far stepping (dt 5) a
  step is 25 cm. **Rule from now on** (S-A writes it into `ants.ts` and the portal code): every
  arrival test (entrance, pile, midden, portal, zone target) is a swept test of the segment from
  the old to the new position against the circle, not a point test. Trail deposits along a step
  longer than one field cell (2 cm) are rasterised per cell or skipped when the species has
  `trailPheromoneFlag: false`.
- Home-vector error: a per-trip scale on the integrated vector at the turn home
  (`homeVectorErrorFraction`, R§5.4 0.1 *des*), CASTE-free draw `rand(seed, DECISION, tick, id, k)`.
- World size: foraging over "some hundred metres" (R§5.4) does not fit the 4,096 cm generic bound
  of the log reader. The arid biome either scales the map or raises the bound to 16,384 cm (pu
  fits Int32 by a wide margin). Decide in the 1.1 ADR addendum; fields stay sparse because trails
  are off.

**1.2 *Atta* (fungus, 4+ castes, millions).**

- Caste list up to 8 entries covers 4–5 size classes (R§5.5) with `tasksAllowed`; the `size`
  column in 0.1 mm covers 0.5–20 mm.
- LEAF and FUNGUS store kinds, GARDEN zone kind 9, carried types 8 and 9 are reserved now.
- 1–8 million workers (R§5.5) cannot be entities. **ADR-010** (before 1.2) decides an aggregate
  population inside a player colony: entities stand for `agentScale` ants each, census and
  aggregates multiply by it, energy flows scale per entity. Today's rule that protects it: the
  panel and every gate read counts from the aggregates (Int32), never entity totals on the main
  thread.

**1.3 *Eciton burchellii* (no dug nest, bivouac, fission).**

- A bivouac is a `NestTable` row whose entrance moves: rows get a `mobile` flag bit (reserved in
  world objects format 3, nest word 10). Nothing outside `NestTable` and `WorldTables` may cache an
  entrance position (S-A rule; the home vector already resets at each crossing, ADR-008 §b.2).
- The nightly emigration is budding with `workerShareFraction` 1 plus abandonment of the old row,
  so §3.3 is the shared code path. Brood carrying arrives with M2/M5.5.
- Batch laying (`broodCycle`) is a laying-mode switch in the queen system, not a new system.

---

## 8. Contracts and lane split

### 8.1 Version bumps and formats

| Constant | Old | New | Why |
| --- | --- | --- | --- |
| `PROTOCOL_VERSION` | 3 | 4 | `init.setup`, `nestSite` intent, `PolicyKey.EXPANSION`, world objects format 3, inspect words appended |
| `SNAPSHOT_LAYOUT_VERSION` | 2 | 3 | aggregates 512 words (`AGGREGATE_BYTES` 2,048), entity byte `size`, visual codes |
| `ENTITY_LAYOUT_VERSION` | 2 | 3 | column 39 `nest`; `size` in 0.1 mm; carried types 7–9; `IdleState.RELOCATE`; task id 6 PROCESS states; queen state EMIGRATING |
| `INPUT_LOG_VERSION` | 3 | 4 | header setup kind and difficulty; record kind 6 `nestSite` |
| `WORLD_OBJECTS_FORMAT` | 2 | 3 | `MAX_NESTS` 16; nest word 10 = flags (bit0 active, bit1 mobile reserved); zone kinds GRANARY 8, GARDEN 9 (reserved), WASTE 10 (reserved); piles 8 words `x, y, layer, radiusPu, stockUg, storeKind, capUg, food` |
| species, foods `schemaVersion` | 1 | 2 | §1, §2 |

**Snapshot layout 3 aggregates** (Int32 words; 0–199 keep their layout-2 meaning, the colony block
being sums over nests; bridge words 200–216 unchanged):

| Words | Name |
| --- | --- |
| 160 | STORE_SEED_UG |
| 161 | TARGET_SEED_UG |
| 162 | CARRIED_SEED_UG |
| 163 | LOADS_SEED_CUM |
| 164 | LOAD_MULTIPLIER_SEED |
| 165 | SEED_OPENED_UG_CUM (husk = opened − yields) |
| 166 | PROCESS_YIELD_SUGAR_UG_CUM |
| 167 | PROCESS_YIELD_PREY_UG_CUM |
| 168 | NEST_COUNT (active) |
| 169 | NESTS_FOUNDED_CUM |
| 170 | NESTS_ABANDONED_CUM |
| 171 | WORKERS_RELOCATING |
| 172 | QUEENS_REARED_CUM |
| 173 | TEMPERATURE_CQ8 (biome temperature × 256) |
| 174–181 | WORKERS_BY_CASTE[0..7] |
| 182–189 | BROOD_DESTINED_BY_CASTE[0..7] (larvae and pupae) |
| 190–199 | reserved (leaf, fungus: 1.2) |
| 217–255 | reserved (bridge growth) |
| 256–447 | per-nest block: 16 rows × 12 words: `LAYER` (0 = unused row), `FLAGS` (bit0 active, bit1 queen present, bit2 founding, bit3 orphan), `WORKERS_INSIDE`, `QUEENS`, `BROOD`, `STORE_SUGAR_UG`, `STORE_PREY_UG`, `STORE_SEED_UG`, `TARGET_SUGAR_UG`, `TARGET_PREY_UG`, `TARGET_SEED_UG`, `CORPSES_CUE` |
| 448–511 | reserved |

`TASK_COUNT[6]` (word 46) now counts PROCESS. **Entity snapshot:** `ENTITY_BYTES` 17, the new
u8 column `size` (0.1 mm) after `visual`. **Visual details** for workers: 13 carrying seed,
14 processing, 15 relocating; queen detail 1 = walking.

**Inspect words** append `nest` and `sizeTenthMm` after the θ block.

**Hash:** NESTS section adds per row `active`, `foundedTick`, `sister`, per-nest satiety EMA, eight
store slots; ALLOC section grows to per-nest stimuli; COLONY adds bud cooldown and pending
`nestSite`. New `SystemId`s (`rng.ts`, ids fixed): 18 BUD, 19 RELOCATE, 20 CASTE, 21 PROCESS;
WORLDGEN (11) is used by `composeScenario`.

### 8.2 Work packages

Ownership follows CLAUDE.md (sim lanes: `sim`, `tools`, `data`, `eslint.config.js`, `config`;
client lanes: `app`, `render`, `ui`, `protocol`, `e2e`; content lanes: `docs/design` and data
content). Each WP is one worktree and branch, test-first, ff-merged after `tester` or `tester-ui`
and `code-reviewer`.

**Order:**

1. Wave 0 (now, already running): M1 balance pass, Slovak i18n, species numbers. MS lanes do not
   start in `packages/sim` until the balance lane has merged (it owns `allocation.ts` tuning and
   the exit scenarios).
2. Wave 1: **P0** and **D1**, in parallel; the **spike** (§9) on a throwaway branch.
3. Wave 2: **S-A**, **S-C1**, **F1**, **C1** in parallel.
4. Wave 3: **S-B**, **S-C2**, **F2** in parallel.
5. Wave 4: **S-E**, then the species balance pass (game-designer with S-E).

| WP | Owner | Scope | Files owned (exclusive while open) | Needs | Done when |
| --- | --- | --- | --- | --- | --- |
| **P0** Protocol contract | frontend-dev | §8.1: versions; `GameSetup`; `init.setup`; `nestSite` intent and `LogKind` 6 payload codec; `PolicyKey.EXPANSION`; `Agg` layout-3 indices with a per-nest reader and writer; `ENTITY_BYTES` 17 and the `size` column offsets; visual codes 13–15 and queen detail; world objects format 3 codec (format 2 still decoded); `MAX_NESTS` 16; FLG1 v4 header codec in protocol `input-log.ts`; fixtures `snapshot-v3/` | `packages/protocol/**` | this ADR | protocol tests green; app builds against a v3-tolerant stub |
| **D1** Data schemas v2 and composer | developer | species schema v2, foods v2, `biome.schema.json`, `starts.json` schema, `tuning.difficulty`, `tuning.colony` additions (`queensPerNestCap`, `relocateProb`, `queenRearProb`, `casteShareGainQ8`, `casteTakeProb`); rules of §1.1; generated types; `lasius_niger.json` v2 (values unchanged); `garden` biome and `lasius_niger.colony10` start equal to `m1-colony`; `runtime/` caste arrays, mechanic mask and refusal of unimplemented mechanics, `compose.ts`, `dataHashForSetup`; species-id lint rule; `fm data-report` per species; `fm budget --setup` | `packages/data/**` (schemas, rules, generated, `lasius_niger.json`, `garden` biome), `packages/sim/src/runtime/**`, `packages/tools/src/{gen-data-types,data-report,budget}.ts`, `eslint.config.js` | P0 (`GameSetup` type) | data gates green; `lasius_niger.colony10` on `garden` gives the same `fm colony` bands as `m1-colony`; golden re-pinned once if the hashed data shape changed (reported) |
| **S-A** Multi-nest kernel and polygyny | developer | entity layout 3 (`nest` column, `size` units, carried types, `IdleState.RELOCATE` and PROCESS state constants in `tasks.ts`); `NestTable` 16 rows, `active`, `sister`, row creation API (used by S-B); per-nest census, stimuli, targets, room and satiety; queen system per nest (§3.2); `queenSlots`; per-nest orphan flag; aggregates layout 3 (all words of §8.1, seed words written as 0 until S-C2); swept arrival tests (§7.3); hash sections; SystemIds 18–21 | `packages/sim/src/{store,nest,queen,colony,allocation,aggregates,tasks,scenario,rng,sim,spatial-hash}.ts` and their tests; `ants.ts` arrival tests only | D1, spike result | M1 bands unchanged on `m1-colony` (hash changes by layout: reported); two-nest unit tests; spike numbers met |
| **S-C1** Food kinds and castes | developer (second) | `stores.ts` eight store kinds; `world.ts` pile store kind and food; seed pickup and SEED_LOAD unloading into the GRANARY (the pile branch of `#interact` in `ants.ts`); diet filter at pickup; per-caste reads in `physiology.ts`, `newborn.ts` (size draw), `brood.ts` (need by destined caste, downgrade rule); `caste.ts` with `chooseCaste` (worker castes and the queen branch, with a `queenDeficit(nest)` input that S-A provides) | `packages/sim/src/{stores,world,physiology,newborn,brood,caste}.ts`; `ants.ts` pile branch only | D1; rebases onto S-A before merging (`ants.ts`, `tasks.ts`) | seed pile → granary conservation test; caste share and size-gate tests; *L. niger* hash identical to S-A's |
| **S-B** Budding and relocation | developer | `budding.ts` (§3.3), `relocate.ts` (IDLE RELOCATE and drift, §3.4), queen walking (EMIGRATING) through a hook in `queen.ts` that S-A leaves, `nestSite` intent apply and validation, EXPANSION policy read, abandonment | `packages/sim/src/{budding,relocate}.ts`, `validate-intent.ts`, `intents.ts`, `input-log.ts`; IDLE decision branch in `ants.ts` | S-A | bud creates a nest that gets a queen and workers in a 2-game-day test; relocation moves food (conservation); replay with `nestSite` |
| **S-C2** PROCESS and seed economy | developer (second) | `process.ts` (§2.3); STORE lane stimulus and seed need in `allocation.ts`; trail weights per food (§2.4); seed and process aggregates (words 160–167); `broodSurvival` draw | `packages/sim/src/process.ts`; `allocation.ts` (after S-A merged); `aggregates.ts` seed words | S-A, S-C1 | a *Messor* colony grows on seeds alone; majors take PROCESS first; seed conservation (piles − granary − opened = carried) |
| **F1** New Game screen and setup plumbing | frontend-dev | `new-game/**` (§6.1), species and biome tables with drift tests, `world-params.ts` setup parameters, `init.setup`, capacity 65,536 caps, i18n keys EN and SK (after the Slovak lane has merged; field-guide texts from R§6) | `packages/ui/src/new-game/**`, `packages/ui/src/i18n/**` (after i18n-sk merges), `packages/app/src/client/{species-table,biome-table,world-params,scenario-table}.ts`, `packages/app/src/worker/*-table.test.ts`, `packages/app/src/replay-limits.ts` | P0; real starts after D1 (stub until then) | e2e: pick each playable species, start, URL round-trip, keyboard, EN/SK, "later" cards disabled |
| **F2** Renderer and panels for castes, granary and nests | frontend-dev + ui-designer | size-scaled sprites from the `size` byte; seed piles and crumbs; GRANARY zone tint and seed gauge; nest picker and per-nest gauges from the per-nest block; entrance badges per nest; Tab/N toggle keeps "surface ↔ last viewed nest", `[` and `]` cycle nests, an entrance click opens that nest; "nest site" tool (species with budding); panel rows by caste (words 174–189), nest count | `packages/render/**`, `packages/ui/src/{hud.tsx,view-toggle.tsx,hud-store.ts,panel/**}`, new `packages/ui/src/nest-site/**` | P0, F1 (hud), stub v3 | tester-ui pass on the v3 stub; real data after S-B/S-C2 |
| **C1** Species content | game-designer | `linepithema_humile.json`, `messor_structor.json` v2 with sources; `garden_warm` biome and the `garden` `dryPatch`; seed food yields; starts; difficulty levels; per-species exit bands in `docs/design/` | `packages/data/src/species/{linepithema_humile,messor_structor}.json`, `packages/data/src/biomes/garden_warm.json`, `packages/data/src/starts.json` (content rows), `docs/design/**` | D1 schema merged | data gates green; `fm budget --setup` passes for each start |
| **S-E** Species scenarios, exit tests, bench, golden | developer | `fm colony` per start (bands from C1); `bench-20k-linepithema` (16 nests, 8 queens per nest) in the CI bench gate; replay of a composed setup in Node and three browsers; one `pnpm golden:update` | `packages/tools/src/{colony*,bench}.ts`, `packages/data/src/scenarios*.json`, `e2e/golden.spec.ts` (with the client lane's review) | all S WPs, C1 | bands green; bench ≤ 10 ms mean (Node, idle); browser golden passes |

**Conflict notes:**

1. `ants.ts` is still the hot spot. S-A owns the arrival tests, S-C1 the pile branch, S-B the IDLE
   decision branch. Merge order S-A → S-C1 → S-B; each rebases on the previous.
2. `allocation.ts`: the balance lane first, then S-A (per-nest indexing), then S-C2 (STORE lane,
   seed need). Never two at once.
3. `tasks.ts` constants for RELOCATE and PROCESS are added by S-A, so S-B and S-C2 do not touch
   it.
4. `packages/ui/src/i18n/**` belongs to the Slovak lane until it merges, then to F1; F2 adds its
   keys through F1 or after F1 merges.
5. `packages/data` belongs to D1 until it merges; then C1 owns the new species, biome and start
   content rows, and S-E owns `scenarios*.json`.
6. Protocol changes after P0 go through the architect (plan §7), as an addendum to this ADR.

---

## 9. Risks and what to verify first

| # | Risk | Check first | Response |
| --- | --- | --- | --- |
| 1 | Multi-nest costs more than estimated, or per-nest stimuli break the M1 bands | **Spike** (wave 1, throwaway branch, developer): hard-code a second nest row for colony 0 in `bench-20k-living`, split workers and 4 queens per nest, index the census and stimuli by nest. Measure `fm bench` mean and p95 against the same run with one nest, and run `fm colony` B1–B5 on a two-nest `m1-colony`. Gate: ≤ +0.5 ms mean, bands still inside the wide band | If over: per-nest stimuli only for nests with ≥ 1 % of the colony, others share the parent's |
| 2 | Pooled laying lets a bud with few workers out-lay its means, or starve its queen | S-B test: a bud of 5 % of the parent survives 4 game days and lays | Raise `workerShareFraction`; let the parent's queens refuse to bud below a nest size |
| 3 | Relocation oscillates (workers flow back and forth) | S-B test: imbalance halves within 1 game day and the flow then stays under 1 % of workers per game day | Lower `relocateProb`; hysteresis on `imbalanceQ8` |
| 4 | Seeds dominate the budget (a full granary removes all foraging pressure) | `fm budget` with the seed need; *Messor* run with a seed cut shows the granary carrying the colony for `granaryBufferGameDays` | Tune buffer and yields (C1) |
| 5 | Caste at hatching changes *L. niger* behaviour | S-C1: *L. niger* hash identical to S-A's (single caste) | none needed if equal |
| 6 | Golden churn: four lanes change the hash | Each lane reports old → new hash in its commit (CLAUDE.md); S-E re-pins last | — |
| 7 | Scope: the MVP grows by about 3–5 weeks (estimate, not measured) | Owner decision O1 | Ship *L. niger* first, the two species in a point release |
| 8 | Swept arrival tests change M0 emergence | S-A: `pnpm test:emergence` unchanged rates (at 3 cm/s a step is 0.3 cm, under every radius, so the swept and point tests agree) | — |
| 9 | Species data too thin (many `des` rows in R§5.2–5.3) | `fm data-report` lists them; myrmecologist list R§8.2 | Game ships with the `verify` flags visible in the field guide |

---

## 10. Decisions for the owner

| # | Question | Architect's recommendation |
| --- | --- | --- |
| O1 | Where the species milestone goes. R§4.3 puts *Linepithema* and *Messor* in the MVP; the plan's MVP (spec §14) ships one playable species. | Insert "MS species roster" after the M1 exit gate and before M2, about 3–5 weeks (estimate). The structures (nests per colony, castes, store kinds) are what ADR-006 and M2 build on, so building them first avoids a rewrite. |
| O2 | The spec text (§7 "all species occur in Central Europe", §14 release table) disagrees with the worldwide roster. | Update the spec doc (the owner's Claude doc is the source of truth) with R§1's roster and release order. |
| O3 | Three-biome plan, with species picks gating the biome (R§8.1 Q7). | Yes: species first, then its biomes. |
| O4 | Unlocks: are *Linepithema* and *Messor* open from the start? | Open from the start, with difficulty badges; no progress gating in the MVP. |
| O5 | Score for species without a nuptial flight (*Linepithema*, *Messor*; spec §10 counts founded daughter colonies). | Count surviving nests founded by budding (and later fission) as the fitness measure for those species; decide before M5.6. |
| O6 | *Linepithema* brood survival 16 % (R§5.2) played literally needs a higher laying rate to keep the growth bands. | Keep the real survival figure in data and let the content lane raise the laying rate with a `des` note, rather than softening the survival. |
| O7 | *Messor* life history: Retz polygynous no-flight form (chosen here) vs the swarming *M. ibericus* form. | Retz form, budding off in MS (§7.2). |
| O8 | A player "nest site" tool for budding (§6.4). | Include it: it gives the supercolony player one direct lever without unit control. |

---

## Addendum 2026-11-29: owner decisions, schedule and reconciliation with the numbers files

The owner decided O1 and O3–O8 of §10 on 2026-11-29. O2 (updating the spec doc's roster text)
is still open. Where this addendum and the text above disagree, the addendum wins. Sources for
the reconciliation: `docs/design/species-linepithema-humile.md` (cited L§x) and
`docs/design/species-messor-structor.md` (M§x).

### Owner decisions

| # | Decision | Effect |
| --- | --- | --- |
| O1 | The species roster (*Linepithema*, *Messor*, the New Game screen, the MS lanes) is scheduled **after M5**, not before M2 | The MVP stays the spec's one playable species, *Lasius niger*, in the garden. Species are post-MVP content (1.0+). Milestone MS follows the M5 exit gate. See "Schedule" below |
| O3 | Three biomes approved: `garden` with its `garden_warm` variant; `arid_saltpan` for *Cataglyphis*; `rainforest` for *Atta* and *Eciton* | The chosen species decides the biome: its `biomes` list (first entry = default); the New Game screen offers only those. The MVP uses `garden` only; `garden_warm` comes with *Linepithema* in MS |
| O4 | As recommended: *Linepithema* and *Messor* open from the start, with difficulty badges, no progress gating | §6.5 unchanged |
| O5 | Budding species score by **surviving budded nests and their queens**; flying species keep the daughter-colony score (spec §10) | The exact formula is set with M5.6 (flight score) and extended in MS. *Messor* needs a call, below |
| O6 | As recommended: keep the sourced 16 % *Linepithema* egg-to-adult survival and raise laying as a design value | Reconciled with L§3.2 below (loss on eggs, not equal thirds) |
| O7 | As recommended: *Messor* Retz form (polygynous, unicolonial, no flight) | Budding: see the *Messor* call below |
| O8 | The "nest site" tool for budding species is approved | F2 builds it in MS; only for species with `budding` |

### Schedule (replaces §8.2 "Order")

1. **Wave 0, done:** P0 protocol contract merged as `66c075e` (protocol) and `33832d0` (callers);
   the two-nest spike done (`d05a44f`, `docs/design/spike-two-nest.md`: cost gate met, behaviour
   gate not judgeable on unbalanced data); species numbers files (`ddcca5d`); Slovak i18n
   (`d5aee21` and follow-ups); M1 balance pass (`c99ad5a` and the commits before it).
2. **M2–M5** as in `docs/implementation-plan.md`. ADR-006 (M2) builds nests as `NestTable` rows with
   a `nest` entity column and up to 16 rows, so nothing in M2–M5 blocks MS (ADR-006 §14).
3. **MS, after the M5 exit gate:** waves 1–4 of §8.2 unchanged in content (D1; S-A, S-C1, F1, C1;
   S-B, S-C2, F2; S-E, then the species balance pass). Before MS starts, the architect writes a
   pre-MS addendum that rebases §8 on what M2–M5 built (the M3 temperature field, M4 rival nests,
   M5 scoring), and the spike's behaviour gate is re-run on the balanced data before S-A merges.

### What M2 takes over, and the version numbers that move

- Protocol 4 stays on main as merged; it is inert until MS (the worker ignores `init.setup`, the
  sim refuses `nestSite`; ADR-004 addendum 2026-11-29).
- **M2 implements entity layout 3** with the `nest` column, `size` in 0.1 mm, carried types 5 BROOD
  and 6 SOIL, and `contactTick` hashed (ADR-006 §11.1). The species semantics that §8.1 put in
  layout 3 (carried types 7–9, `IdleState.RELOCATE`, PROCESS states, queen state EMIGRATING) move
  to **entity layout 4**, bumped by S-A in MS.
- M2 also takes from S-A: `MAX_NESTS` 16 in the sim, nest rows activated at run time (lowest
  inactive row), crossings per entrance, the end of `nestOfColony` keyed by colony, spawn-queue
  sizing over all founders (ADR-006 §2, §5, §8; spike notes 1, 4 and the pitfalls).
- ADR-006 takes protocol 5, snapshot layout 4, input log 5 and world objects format 4. MS takes
  the next free numbers (at least protocol 6) for whatever §8.1 content is not yet on the wire;
  aggregate words 448–470 belong to ADR-006, so MS's new words go to 471–511 or a later layout.
- `nestSite` (log kind 6) gets its first use in M2 as the founding site (ADR-006 §8); its payload
  is unchanged, and MS extends its meaning to the next bud.
- Soil: ADR-006 keeps the soil profile in scenario `soil` blocks and `materials.json`; D1 moves the
  block into biome files (§5.1 `soil` becomes read).

### Reconciliation with the species numbers files

| Topic | Text above | Numbers file | Call |
| --- | --- | --- | --- |
| `garden_warm` temperature | about 28 °C, *des* (§5.1) | 26 °C, the best measured brood survival (`abril2010`, L§0, L§3.1) | **26 °C** (sourced) |
| *Linepithema* founders | 3 queens (§7.1) | 4 queens, 40 workers, 24/16/8 brood (L§2, L§4.1) | **L§4.1** |
| Budding threshold | 2,000 workers per nest (§7.1, R§5.2 *des*) | 150 (L§4.2), so the first bud comes at game day 6.8 instead of 21 | **150** (design value); EXPANSION scales it by 0.5–1.5 |
| Nests per colony | up to 16 | `polydomy.maxNestsCount` 12, leaving 4 rows for rivals (L§4.2) | **12** |
| Brood survival | `p_stage = survival^(1/3)` (§7.1) | per stage 0.21 / 0.8 / 0.95, the loss on eggs; equal thirds would kill 46 % of fed larvae and pupae and fail `fm budget` (L§0.1, L§3.2) | **Per-stage fractions.** D1 schema: `mechanics.broodSurvival { survivalEggToAdultFraction, eggSurvivalFraction, larvaSurvivalFraction, pupaSurvivalFraction }`, rule: the product is within 1 % of the sourced total |
| Laying for 16 % survival (O6) | content lane raises laying | `eggsPerWorkerPerRealDay` 0.2 (*des*), so eclosions per worker-day equal *L. niger*'s 0.032 (L§2) | **L§2**; fallback "drop lost eggs at laying" of L§3.2 if brood entities cost too much |
| `queenRearProb` | one tuning value (§3.2, D1 list) | 0.005 *Linepithema*, 0.001 *Messor* (L§2, M§8.1 O5) | **Per species**: `queens.rearProbPerLarva` in the species file, Q16 at runtime; removed from the D1 tuning list |
| Queen execution after a year | deferred (§3.2) | a one-year queen lifespan stands in (L§2, L§8.1 O8) | **Accept** |
| Small-ant rest cost | ADR-005 §5 asserts ≥ 16 ng per physiology visit | 13.9 ng for *Linepithema* (L§0.1, L§8.1 O6) | **Lower the bound to 8 ng** (stochastic rounding keeps the expectation exact). D1 changes the rule and adds an ADR-005 addendum. Visiting small species every 20 ticks is rejected: it would make the scheduler species-dependent |
| Capacity sizing | 2.5 × adults (ADR-008 W7) | brood : worker about 4.5; about 22,000 entities at the plateau (L§0.1) | **Capacity 65,536 kept**; the start's capacity comes from its numbers file, not the 2.5 × rule |
| Confidence value `sp` | not in the conf enum | used throughout (L§8.1 O7) | **Add `sp`** (species-level source) to the conf enum in D1 |
| *Messor* major size gate | 500 colony workers (§7.2) | 300, so majors appear within a session (M§8.1 O2) | **300** |
| *Messor* schema additions | — | PROCESS activity cost, per-caste larval duration ratio (majors 1.3 ×), seed-carry speed factor (M§8.1 O6) | **Accept** into the D1 schema v2 (names fixed by D1) |
| *Messor* dry spell | — | a scenario event until M3 weather (M§8.1 O7) | **Accept**: generalise `cutNutrient` to a `cutFood { food }` event (D1, S-E) |
| *Messor* budding and score | budding off in MS (§7.2) | off; asks what the score is (M§8.1 O1) | **Conflict with O5**: with budding off and no flight, *Messor* has no score. Recommended: switch budding on for *Messor* in MS with the M§5.3 "later" values (`fromWorkersPerNestCount` 4,000, *des*; polydomy on), so it scores by budded nests like *Linepithema* while its first hours stay a granary game (the first bud comes late). Needs the owner's confirmation; the alternative is a granary or colony-size milestone score |

### Release table (replaces the plan's MVP row for species)

| Release | Playable species | Biome |
| --- | --- | --- |
| MVP (M0–M5) | *Lasius niger* | `garden` |
| MS (first species release after the MVP) | *Linepithema humile*, *Messor structor* | `garden_warm`, `garden` |
| later, in this order | *Cataglyphis fortis*; *Atta*; *Eciton burchellii* | `arid_saltpan`; `rainforest`; `rainforest` |

Release numbers (§6.5's "coming in 1.x" labels, the `release` field values) are for the owner to
set once MS has a version; until then the cards say "coming later".

### Still open for the owner

- O2: update the spec doc (§7 roster, §14 release table) to this roster and order.
- *Messor* budding on (recommended) or a non-budding score (above).
- Version numbers of MS and the later species releases.

## Addendum 2026-12-10: biomes pulled forward by ADR-012

ADR-012 (terrain, environments and the 3D view, proposed 2026-12-10) builds the biome data kind
of §5.1 in its lane D-ENV, after the M2 exit gate instead of in MS's D1. It extends the file with
`terrain`, `soil` (read, replacing the scenario block for biome scenarios), `climate`, `rain`,
`light` and reserved `predators` blocks, and it adds the kind `surfaces.json`. The text above is
not changed. These points change §5.1 and the O3 decision **only once the owner confirms ADR-012
§13 E5**:

- `urban` replaces `garden_warm`, keeping its 26 °C;
- `steppe` becomes *Messor*'s first biome, with `garden` second;
- `forest_floor` is a new biome for a *Formica* species, which is not in this roster (ADR-012 §13
  E3).

The composer (§5.3) and the New Game screen (§6) stay MS work. They will read the ADR-012 biome
files.

## Addendum 2026-12-10: O3 amended by ADR-012 E5 (owner confirmed)

The owner confirmed ADR-012 §13 E5 on 2026-12-10 (ADR-012 addendum "owner answers to §13").
Decision O3 of the 2026-11-29 addendum is amended as follows; where this and the text above
differ, this wins.

| Item | Was (O3, §5.1, release table) | Now |
| --- | --- | --- |
| *Linepithema* biome | `garden_warm`, "Mediterranean or urban paving variant" | **`urban`** (ADR-012 §3.2): Mediterranean courtyard with a kitchen region. It keeps the sourced 26 °C (`abril2010`) as `urban.climate.temperatureC`. `garden_warm` is dropped: no file, no id |
| *Messor* biomes | `garden` (with its `dryPatch`) | **`steppe` first, `garden` second** (the species' `biomes` list order) |
| New biome | — | **`forest_floor`**, for a *Formica* species that is not in this roster yet (ADR-012 addendum §3, owner question E3) |
| Placeholders | `arid_saltpan` (*Cataglyphis*), `rainforest` (*Atta*, *Eciton*) | unchanged |
| Who builds the biome kind | D1 in MS | ADR-012 lane D-ENV, after the M2 exit gate; D1 reads those files |

Release table: the MS row becomes *Linepithema humile* in `urban`, and *Messor structor* in
`steppe` then `garden`. Until MS, all four ENV biomes are playable with *L. niger* (ADR-012 E4).
The composer (§5.3) and the New Game screen (§6) stay MS work and read the ADR-012 biome files.
Lane C1's file `packages/data/src/biomes/garden_warm.json` is not created; its content goes to
`urban.json`, owned by D-ENV (structure) and ENV-C (values).
