# Species numbers: *Messor structor* (harvester ant, Central European populations)

- Status: Draft for the species milestone (MS) and its balance pass. Owner: game-designer.
- Date: 2026-11-28
- Read with: `docs/design/m1-colony-numbers.md` (format, conversion rules, *L. niger* reference,
  cited as N§x; values there are the 2026-11-28 revision), `docs/design/species-research.md`
  (R§x), `docs/design/species-linepithema-humile.md` (shared rules, LH§x),
  `docs/design/bibliography.md`, ADR-001, ADR-005, ADR-008 and **ADR-009** (species schema v2,
  seeds, granary, PROCESS, castes; A9§x).
- Consumers: `packages/data/src/species/messor_structor.json` (schema v2), `foods.json` (seed
  yields), `biomes/garden.json` (seed piles in `dryPatch`), `starts.json`
  (`messor_structor.colony`), `tuning.json`. §9 maps each row to its ADR-009 field.

## 0. How to read this file

Columns, suffixes, confidence codes (`sp`, `rel`, `gen`, `des`), the honesty rules and the
mass-based derivation chain are those of LH§0. `rel` here mostly means the Florida harvester ant
*Pogonomyrmex badius* (`tschinkel2016`) or the red harvester ant *P. barbatus* (`gordon2023`,
`jaimesnino2025`): other genera with the same seed-harvesting habit, named in each note.

**Which *Messor structor*.** "*M. structor*" is five species (`steiner2018`). This file is for
*M. structor* in the strict sense, recorded from Austria, Czechia and Hungary (`steiner2018`).
Whether the Slovak populations are the same species is on the checklist (§8.2).

**Life history.** The research offers two forms (R§5.3, R§8.1 Q8):

1. Lower Austrian (Retz): polygynous, unicolonial, mating in spring without swarming
   (`schlicksteiner2006`, `steiner2018`, both reporting `schlicksteiner2005`).
2. German *Messor*: swarming and multicolonial, now *M. ibericus* (`steiner2018`).

This file uses **form 1**, as the brief asks and as A9§7.2 decided. I keep it for two reasons:
it is the form of the species named in the game and the only one recorded close to Slovakia,
and its polygyny reuses the queen code that *Linepithema* needs. One gap: no opened source
describes how Retz colonies reproduce. Budding would make *Messor* play like *Linepithema* and
blur the MVP contrast, so budding stays off in MS (A9§7.2). The player's story is the granary.
Because form 1 has no nuptial flight, *Messor* needs a non-flight score (A9§10 O5; O1 here).

**Seeds** follow A9§2: a third stock (SEED store in a GRANARY zone), worth nothing until the
PROCESS task opens it into the two currencies (ng sugar, ng prey).

## 0.1 Engine limits checked (ADR-008 as built, ADR-009)

| Limit | Where | Consequence here |
| --- | --- | --- |
| Caste list ≤ 8; `size` column 0.1 mm, ≤ 25.5 mm | A9§1.1, §4.1 | Two worker castes in MS (minor, major; a medium caste is deferred, A9§7.2). Sizes 3.5–9.5 mm fit. |
| `chooseCaste` at hatching with a size gate and a fixed share target | A9§4.3 | Majors from 300 colony workers at a 0.15 share of new workers (§1.1). |
| GRANARY zone, SEED store, PROCESS (lane 5, task id 6) with one chunk per visit | A9§2.2, §2.3 | One chunk = one 1 mg seed (§4.2). |
| Germination, mould, seed width limit, husk items | deferred by A9§7.2 | §4.3 values are for later; husks are counted only. |
| Polydomy and budding off in MS | A9§7.2 | §5.3 gives the later data values. |
| Brood capacity about 2.5 × adults | ADR-008 §c.1 | Brood : worker 1.0–1.3 from 300 workers (§7.1): fits. 2.0–3.6 with 20–50 workers, inside capacity. |
| Larva feed portion ≥ 1,000 ng; rest cost ≥ 16 ng per visit | ADR-005 §5 | Portion 25 µg; minor rest 43 µg/day → 60 ng per visit. Both fit. |
| Loads within 1–120 × the real load, per caste | A9§2.5 | One seed per trip, k = 1. |

---

## 1. Workers (size-polymorphic)

### 1.1 Size distribution and castes

`steiner2018` describes minor, medium and major workers in its redescription of *M. structor*
s. str., but this lane took no lengths from it. No opened source gives worker lengths, masses or
the share of majors (R§5.3). The distribution below is a design estimate, consistent with R§5.3
(minor 3–6 mm, major 7–10 mm). Mass is length-cubed from the revised *L. niger* worker (1.54 mg
at 4 mm), × 1.15 in the two major bins because head width grows faster than body length in
big-headed majors.

| Body length bin | Mid | Share of workers at maturity | Fresh mass at mid | Caste |
| --- | --- | --- | --- | --- |
| 3.5–4.5 mm | 4.0 mm | 0.40 | 1.5 mg | minor |
| 4.5–5.5 mm | 5.0 mm | 0.28 | 3.0 mg | minor |
| 5.5–6.5 mm | 6.0 mm | 0.17 | 5.2 mg | minor |
| 6.5–8.0 mm | 7.25 mm | 0.10 | 10.5 mg | major |
| 8.0–9.5 mm | 8.75 mm | 0.05 | 18.5 mg | major |

The `size` column draws each worker's length inside its caste range, skewed up by the larva's
protein surplus (A9§4.1), so the bins above are the target shape of that draw.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerSizeClassCount` | 2 | 2–3 | classes | steiner2018 | sp | yes | Minor, medium, major in the redescription. MS: minor and major, cut at 6.5 mm. |
| `minorBodyLengthMm` | 4.7 | 3.5–6.5 | mm | — | des | yes | Share-weighted mean of the minor bins; the range is the caste's min and max. |
| `minorFreshMassMg` | 2.8 | 1.5–5.2 | mg | — | des | yes | Share-weighted mean (2.76). |
| `majorBodyLengthMm` | 7.8 | 6.5–9.5 | mm | — | des | yes | |
| `majorFreshMassMg` | 13 | 10–19 | mg | — | des | yes | Share-weighted mean (13.2). |
| `majorShareTargetFraction` | 0.15 | 0.05–0.30 | fraction of new workers | — | des | yes | Not found (R§5.3). A9§4.3 `shareTargetFraction`. The standing share lags: about 0.10 at 1,000 and 0.13 at 2,000 workers (§5.2). |
| `majorMinColonySizeCount` | 300 | 200–500 | colony workers | oster1978 | gen | yes | Young colonies raise small workers first (`oster1978`, general). A9§7.2 proposed 500 (spec §10 size gate); 500 would delay the first major to game day 14.5 (58 minutes at 3×), so the seed-opening story would not show in a session. 300 gives game day 11.2 (45 minutes at 3×). |
| `minorSpeedCmS` | 3.0 | 2.0–4.0 | cm/s | — | des | yes | As *L. niger* (a 4.7 mm worker with similar legs). |
| `majorSpeedCmS` | 3.0 | 2.0–4.0 | cm/s | — | des | yes | Majors seldom leave the nest. |
| `seedCarrySpeedFraction` | 0.8 | 0.6–1.0 | × unloaded speed | — | des | yes | A worker carrying a seed. Needs a carried-type speed factor (O6). |
| `majorThresholdOffsetsQ8` | NURSE +40, FORAGE +48, PROCESS −40, GUARD −40, others 0 | ±64 | Q8 per lane | — | des | no | A9§4.2 example, with FORAGE raised from +16 to +48 so that majors rarely forage (the budget of §5.2 assumes minor foragers). Minors: all 0. Both castes may do every task. |

### 1.2 Lifespan and age bands

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerLifespanPotentialRealDays` | 365 | 200–600 | real days | gordon2023 | rel | yes | *P. barbatus* workers live about a year. Same for both castes. |
| `workerLifespanJitterFraction` | 0.3 | 0.1–0.3 | fraction | — | des | no | |
| `foragerHazardPerRealDay` | 0.02 | 0.005–0.10 | probability per real day while foraging | schmidhempel1984 | gen | yes | As N§1.2. |
| `callowRealDays` / `nurseBiasEndRealDays` / `forageBiasStartRealDays` | 5 / 30 / 60 | as N§4.2 | real days | robinson1992, mersch2013 | gen | yes | As *L. niger*; the forager share needed (14 %) is well inside what this band allows. |

### 1.3 Energy

Derivation (LH§0 chain): minor 20 × 2.8^0.75 = **43 µg** sugar per real day at rest; major
20 × 13^0.75 = **137 µg**. Colony average: minors 1.75 × 43 = 76; majors 1.5 × 137 = 205 (they
spend most time in the nest, resting or processing).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `minorMetabolismRestUgSugarPerRealDay` | 43 | 25–80 | µg sugar per real day | derived | des | yes | Daily rate. |
| `majorMetabolismRestUgSugarPerRealDay` | 137 | 80–250 | µg sugar per real day | derived | des | yes | |
| `activityFactorProcessRatio` | 3 | 2–5 | × rest | — | des | yes | A worker in PROCESS state OPEN is stationary but working; it should cost as much as walking. ADR-008 §a.2 would class it as REST (O6). |
| other activity factors | 1 / 3 / 5 / 8 | as N§1.3 | × rest | spec §4 | des | yes | |
| `colonyAvgMetabolismUgSugarPerRealDay` | 89 | 70–120 | µg sugar per worker per real day | derived | des | yes | At 1,000 workers with 10 % majors. 76 below 300 workers, 95 at the mature 15 %. |
| `minorCropCapacityUgSugar` | 135 | 80–270 | µg sugar | derived | des | yes | Half the mass-scaled formicine value (97 × 2.8 / 2): myrmicine ants have no formicine-type social stomach. Not found. |
| `majorCropCapacityUgSugar` | 630 | 300–1300 | µg sugar | derived | des | yes | Same rule (97 × 13 / 2). |
| `minorReserveCapacityUgSugar` / `major…` | 22 / 68 | — | µg sugar | derived | des | no | Half a game day at rest. |
| starvation (reference) | — | — | — | — | — | — | A resting minor with a full crop lasts (135 + 22) / 43 = 3.7 game days; the granary, not the crop, carries the colony (§7). |

### 1.4 Loads

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `seedLoadUgSeed` (`loads` seed) | 1000 | 200–3000 | µg of seed per trip | — | des | yes | One 1 mg seed (§4.1). Both castes. Real load, k = 1. |
| `preyLoadUgPrey` (`loads` solid) | 270 | 100–500 | µg dry prey per trip | derived | des | yes | 97 µg per mg of body mass (minor). Major 1,260, rarely used. |
| `sugarLoadUgSugar` (`loads` liquid) | 135 | 80–270 | µg sugar per trip | derived | des | no | A full crop; rarely used (low sugar weight, §5.1). |
| `soloCarryMaxFreshMassRatio` | 5 | 2–10 | × own fresh mass | — | des | yes | As N§1.4. |

---

## 2. Queens

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `foundersQueensCount` | 3 | 1–6 | queens | schlicksteiner2006, steiner2018 | des | yes | Polygynous at Retz; the count is a design value (as A9§7.2). |
| `rearedInNestFlag` | true | — | flag | schlicksteiner2006 | des | yes | Mating in spring without swarming; whether new queens stay in their own nest is not stated. |
| `queenRearFromWorkersCount` | 500 | 300–2000 | colony workers | — | des | yes | |
| `maxQueensPerNestCount` | 6 | 3–8 | queens | — | des | no | |
| `queenRearProb` (tuning, species value) | 0.001 | 0.0005–0.003 | probability per hatching larva | — | des | no | About one new queen per 1,000 larvae: one or two per game year at 1,000–2,000 workers. A per-species value, since *Linepithema* wants 0.005 (O5). |
| `queenBodyLengthMm` | 10 | 9–12 | mm | — | des | yes | Not found. |
| `queenFreshMassMg` | 20 | 12–30 | mg | — | des | yes | Not found. *L. niger* queen (9 mm, 12 mg) length-cubed, rounded up for a robust granivore queen. |
| `queenMetabolismRestUgSugarPerRealDay` | 189 | 110–300 | µg sugar per real day | derived | des | yes | 20 × 20^0.75. |
| `queenCropCapacityUgSugar` / `queenReserveCapacityUgSugar` | 189 / 189 | — | µg | — | des | no | One game day of her need. |
| `queenLifespanRealYears` | 10 | 5–20 | real years | jaimesnino2025 | rel | yes | *P. barbatus* queens: mean 11, maximum 37 years. Queens of polygynous species are often shorter-lived; rounded down for that. |
| `nuptialFlightFlag` | false | — | flag | schlicksteiner2006, steiner2018 | sp | yes | No swarming at Retz. |
| `eggBaseRatePerRealDay` (per queen) | 1 | 0.5–3 | eggs per queen per real day | — | des | yes | As the *L. niger* queen. |
| `eggsPerWorkerPerRealDay` | 0.025 | 0.015–0.04 | eggs per worker per real day | — | des | yes | Calibrated so the egg rule alone reaches 1,000 workers in about 20 game days (§7.1). Lower than *L. niger*'s 0.04 because three queens and heavy majors would otherwise outgrow seed processing. |
| `eggMaxRatePerRealDay` (per queen) | 40 | 20–80 | eggs per queen per real day | — | des | yes | |
| `queenProteinPerEggUgPrey` | 65 | 30–120 | µg dry prey per egg (real) | — | des | yes | *L. niger* 40 × queen mass ratio (20 / 12) = 67. |
| `proteinPerQueenRaisedRealUgPrey` | 20000 | 10000–30000 | µg dry prey (real) | derived | des | yes | 1,000 × queen mass. |

Laying: A9§3.2 pooled rule (one nest in MS).

---

## 3. Brood (25 °C, `garden`)

### 3.1 Durations and survival

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `eggDurationRealDays` | 14 | 10–20 | real days | — | des | yes | Not found. A little longer than *L. niger* (12) for a larger worker. |
| `larvaDurationRealDays` | 20 | 14–30 | real days | — | des | yes | Minor larvae. |
| `majorLarvaDurationRatio` | 1.3 | 1.1–1.6 | × minor larva | — | des | yes | Majors grow longer as larvae (general in polymorphic ants; no *Messor* figure). 26 days. Needs a per-caste larval duration (O6). |
| `pupaDurationRealDays` | 20 | 14–25 | real days | — | des | yes | |
| `broodStageJitterFraction` | 0.1 | 0–0.2 | fraction | — | des | no | |
| `eggSurvivalFraction` / `larva…` / `pupa…` | 0.9 / 0.9 / 0.98 | as N§3.1 | fraction | — | des | yes | As *L. niger*; no `broodSurvival` mechanic. |

### 3.2 Protein and sugar per adult raised

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `minorProteinPerWorkerRaisedRealUgPrey` | 2800 | 1500–5000 | µg dry prey (real) | derived | des | yes | 1,000 × 2.8 mg. 215 µg in game, about 1.1 opened seeds' worth of protein. |
| `majorProteinPerWorkerRaisedRealUgPrey` | 13000 | 8000–20000 | µg dry prey (real) | derived | des | yes | 997 µg in game: one major costs 4.6 minors (spec §4: 3–5). |
| `minorLarvaSugarPerWorkerRaisedRealUgSugar` | 1400 | 0–2800 | µg sugar (real) | derived | des | yes | 500 × mass. 107 µg in game. |
| `majorLarvaSugarPerWorkerRaisedRealUgSugar` | 6500 | 0–13000 | µg sugar (real) | derived | des | yes | 499 µg in game. |
| `larvaFeedPortionUgPrey` | 25 | 10–50 | µg prey per feeding | — | des | no | Tuning. Minor larva about 9 feedings, major about 40. |
| `larvaSugarPortionUgSugar` | 12 | 5–25 | µg sugar | — | des | no | Tuning. |
| `larvaStallLimitRealDays` | 3 | 1–10 | real days | — | des | yes | As N§3.2. A stalled major larva pupates as a minor (A9§4.3 downgrade). |

---

## 4. Seeds

### 4.1 Seed item and process yields

The composition is a design estimate from the general make-up of grass and herb seeds (mostly
starch, about a tenth to a fifth protein, a few per cent fat); no opened source gives the seeds
*M. structor* collects. Energy factors: carbohydrate counts 1 : 1 as sucrose equivalent (N§0);
fat counts 2.3 × (about 38 J/mg against 16.5 J/mg for sucrose, standard physiological values).
Protein becomes dry-prey equivalent through `dryPreyProteinFraction` 0.6 (N§5.3).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `seedMassMg` | 1.0 | 0.2–2.0 | mg per seed | — | des | yes | One pile item. With 0.4 mg seeds the forager need about doubles (O4). |
| `seedHuskFraction` | 0.25 | 0.1–0.4 | fraction of seed mass | — | des | yes | Husk; counted, not stored (A9§2.3). |
| `seedKernelCarbFraction` | 0.65 | 0.5–0.75 | fraction of kernel mass | — | des | yes | Starch and sugars. |
| `seedKernelProteinFraction` | 0.15 | 0.08–0.25 | fraction of kernel mass | — | des | yes | |
| `seedKernelLipidFraction` | 0.05 | 0.01–0.2 | fraction of kernel mass | — | des | yes | |
| `lipidSugarEquivalentRatio` | 2.3 | 2.2–2.4 | µg sucrose equivalent per µg fat | — | gen | no | Physiological fuel values. |
| `processYieldSugarFraction` | 0.574 | 0.4–0.7 | ng sugar equivalent per ng seed | derived | des | yes | `foods.json` `seeds`. 0.75 × (0.65 + 0.05 × 2.3). |
| `processYieldPreyFraction` | 0.1875 | 0.1–0.3 | ng dry-prey equivalent per ng seed | derived | des | yes | `foods.json` `seeds`. 0.75 × 0.15 / 0.6. |

One 1 mg seed gives 574 µg sugar equivalent and 188 µg prey equivalent: about 3.8 *L. niger*
sugar loads and 1.3 prey loads, but only after processing.

### 4.2 Processing (A9§2.3)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `seedHarvest.processChunkUgSeed` | 1000 | 200–3000 | µg of seed per PROCESS visit | — | des | no | One seed. |
| `seedHarvest.processS` | 300 | 120–600 | s per chunk for a minor | — | des | yes | Behaviour class (3,000 ticks). A minor opens a 1 mg seed in 5 minutes: 2.4 seeds per game day of continuous work. |
| `majorProcessRateRatio` | 1.5 | 1.2–2.0 | × minor rate | tschinkel2016 | des | yes | *P. badius* majors significantly raise the number of small and medium seeds opened; the ratio is a design value (R§5.3). 200 s per seed, 3.6 per game day. Minor `processRateRatio` 1. |
| `seedHarvest.granaryBufferGameDays` | 10 | 5–20 | game days of seed demand | — | des | no | A9§2.4 seed need: seed foraging continues until the granary holds this much. |

### 4.3 Later: germination, spoilage, seed size (deferred by A9§7.2)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `storeGerminationFlag` | true | — | flag | tschinkel2016 | rel | yes | Seeds germinate in the store; ants feed germinating seeds to larvae. |
| `seedOpenMaxWidthMm` | 1.0 | — | mm | tschinkel2016 | rel | yes | *P. badius* opens seeds up to about 1 mm wide; majors do not raise this limit. |
| `seedLargeMassMg` | 3.0 | 2–8 | mg per seed | — | des | yes | Too wide to open; kept until it germinates. |
| `seedPileLargeShareFraction` | 0.2 | 0–0.5 | fraction of seeds | — | des | no | |
| `largeSeedGerminationRealDays` | 5 | 2–14 | real days | — | des | yes | Life history (0.38 game days); then openable at half the process time. In damp stores only, once humidity exists. |
| `seedSpoilDryPerRealDay` | 0.002 | 0.0005–0.005 | fraction per real day | — | des | yes | Life-history rate: 0.026 per game day, half-life 26.6 game days. |
| `seedSpoilDampPerRealDay` | 0.02 | 0.005–0.05 | fraction per real day | — | des | yes | Mould in a damp store: 0.26 per game day. |
| `seedStoreMaxMassMg` | none | — | — | tschinkel2016 | rel | no | *P. badius* stores exceed 0.5 kg and 300,000 seeds: no ceiling at game scale. |

---

## 5. Foraging, diet and defence

### 5.1 Diet, foraging mode, activity

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| diet `seeds` weight | 1.0 | — | weight, 0–1 | steiner2018, tschinkel2016 | des | yes | Granivore. Needs `mechanics.seedHarvest`. |
| diet `prey` weight | 0.5 | 0.2–0.8 | weight | — | des | yes | Insects as a protein supplement. |
| diet `nectar` / `sugar` weight | 0.3 / 0.3 | 0–0.5 | weight | — | des | yes | |
| diet `honeydew` weight | 0.1 | 0–0.3 | weight | — | des | yes | No aphid tending assumed. |
| diet `human` weight | 0.3 | 0–0.5 | weight | — | des | no | Crumbs. |
| `proteinFromSeedsFraction` | 0.75 | 0.5–0.95 | fraction of brood protein | — | des | yes | Balance reference; the rest from insects. R§5.3 `dietSeedShareFraction` 0.8 is the same idea by intake. |
| `foraging.mode` | `massRecruit` | — | enum | — | des | yes | Trail recruitment to seed patches. |
| `foraging.recruitGain` | 1.2 | 1.0–1.6 | — | — | des | yes | |
| `pheromones` food trail half-life | 480 | 240–900 | s | — | des | yes | Longer than *L. niger*: seed patches last, so do the trails. Home 1,200 s, no-entry 180 s. |
| `activity.minTempC` / `optimumLowC` / `optimumHighC` | 12 / 24 / 32 | — | °C | — | des | yes | Thermophilic species of warm dry grassland (R§2.1). Habitat reference: TMAX about 28 °C for warm dry plots in `seifert2017` (not measured for *Messor*). |
| `activity.diel` | `day` | — | enum | — | des | yes | |
| `nest.type` | `excavated` | — | enum | — | des | no | |

### 5.2 Daily food flow (25 °C)

From the cohort model of §7.1. Sugar = minors × 76 + majors × 205 + 3 queens × 189 + larvae ×
larval sugar per day; protein = larvae × larval protein per day + eggs × 4.99 µg (brood destined
15 % major from 300 workers). Seeds are foraged for protein, the binding nutrient: they bring
about 1.5 × more carbohydrate than the colony burns, and the surplus fills the SUGAR store. Trip:
2 × 100 cm × 1.4 at 3 cm/s, loaded half at 0.8 ×, plus 60 s finding and picking up a seed and
60 s unloading: about 240 s, **3.0 trips per forager per game day**. Processors: majors first
(3.6 seeds per game day each), minors for the rest (2.4).

| Colony | Majors | Larvae | Sugar per game day | Protein (prey eq.) per game day | Seeds per game day (1 mg) | Prey trips (270 µg) | Foragers | Processors | Majors' share of processing |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 workers (start) | 0 | 12 | 2.9 mg | 1.8 mg | 7 | 2 | 3 (15 %) | 3 (15 %) | 0 |
| 100 | 0 | 74 | 13.3 mg | 10.7 mg | 43 | 10 | 18 (18 %) | 18 (18 %) | 0 |
| 300 | 0 | 151 | 38.9 mg | 32.0 mg | 128 | 30 | 52 (17 %) | 53 (18 %) | 0 |
| 1,000 | 100 | 409 | 132 mg | 86.6 mg | 346 | 80 | 141 (14 %) | 96 (10 %) | 100 % |
| 2,000 | 260 | 776 | 266 mg | 164 mg | 657 | 152 | 268 (13 %) | 182 (9 %) | 100 % |

Reading: below 1,000 workers a third of the colony forages and processes (the slow start); once
majors exist they take over processing and free the minors. A 7-game-day dry spell at 1,000
workers costs about 2.4 g of seed at full brood rearing, or about 1.6 g with brood throttled to
maintenance.

**Supply, `garden` biome `dryPatch` pile rules** (proposal): 3 seed piles renewing 300 mg of
seed per game day each (cap 1.5 g), 60–200 cm from the entrance, plus one insect pile of 15 mg dry
prey per game day; no sugar pile in the patch (the garden's other piles stay). Seed supply is
2.6 × the 1,000-worker demand, so the granary can fill.

### 5.3 Defence and later nests

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `defence.weapons` | `bite` | — | enum list | — | gen | no | Harvester ants defend by biting (R§2.1); well known, no key needed. |
| `minorBiteForceMn` / `majorBiteForceMn` | 3 / 10 | 1–5 / 5–20 | mN | — | des | yes | Majors have the big mandible muscles. M4. |
| `minorArmourFraction` / `majorArmourFraction` | 0.15 / 0.3 | — | fraction | — | des | yes | M4. |
| `defence.intraspecific` | `supercolony` | — | enum | schlicksteiner2006 | sp | yes | Unicolonial at Retz. |
| `aggression.neutralGroundFraction` / `homeGroundFraction` | 0.4 / 0.9 | — | fraction | — | des | no | M4; majors guard the granary. |
| later `budding.fromWorkersPerNestCount` | 4000 | 2000–8000 | workers | — | des | no | Off in MS (A9§7.2). When switched on, high on purpose (§0). |
| later `polydomy.maxNestsCount` | 2 | 1–3 | nests | — | des | no | |

---

## 6. Game-time conversion (ADR-001, 28-day year)

### 6.1 Durations

| Parameter | Real | Class | Game days | Ticks | Minutes at 1× |
| --- | --- | --- | --- | --- | --- |
| `eggDurationRealDays` | 14 d | life history | 1.074 | 7,733 | 12.9 |
| `larvaDurationRealDays` (minor) | 20 d | life history | 1.534 | 11,047 | 18.4 |
| major larva (× 1.3) | 26 d | life history | 1.995 | 14,361 | 23.9 |
| `pupaDurationRealDays` | 20 d | life history | 1.534 | 11,047 | 18.4 |
| egg → adult, minor / major | 54 / 60 d | life history | 4.142 / 4.603 | 29,826 / 33,140 | 49.7 / 55.2 |
| `workerLifespanPotentialRealDays` | 365 d | life history | 28.0 | 201,600 | 336 |
| `callowRealDays` / `nurseBiasEndRealDays` / `forageBiasStartRealDays` | 5 / 30 / 60 d | life history | 0.384 / 2.301 / 4.603 | 2,762 / 16,570 / 33,140 | 4.6 / 27.6 / 55.2 |
| `queenLifespanRealYears` | 10 y | life history | 280 (10 game years) | 2,016,000 | — |
| `larvaStallLimitRealDays` | 3 d | life history | 0.230 | 1,657 | 2.8 |
| `largeSeedGerminationRealDays` (later) | 5 d (2–14) | life history | 0.384 (0.153–1.074) | 2,762 (1,105–7,733) | 4.6 |
| `seedHarvest.processS`, minor | 300 s | behaviour | — | 3,000 | 5.0 |
| same, major (÷ 1.5) | 200 s | behaviour | — | 2,000 | 3.3 |
| food trail half-life | 480 s | behaviour | — | 4,800 | 8.0 |
| `seedHarvest.granaryBufferGameDays` | — | design | 10 | 72,000 | 120 |

### 6.2 Rates and amounts

| Parameter | Real | Class | Per game day | Per tick |
| --- | --- | --- | --- | --- |
| `minorMetabolismRestUgSugarPerRealDay` | 43 µg/d | daily rate | 43 µg | 0.005972 µg (59.7 ng per 10-tick visit) |
| `majorMetabolismRestUgSugarPerRealDay` | 137 µg/d | daily rate | 137 µg | 0.01903 µg |
| `queenMetabolismRestUgSugarPerRealDay` | 189 µg/d | daily rate | 189 µg | 0.02625 µg |
| colony-average worker need (1,000 workers) | 89 µg/d | daily rate | 89 µg | 0.01236 µg |
| `minorProteinPerWorkerRaisedRealUgPrey` | 2,800 µg | life-history total | 214.8 µg | — |
| `majorProteinPerWorkerRaisedRealUgPrey` | 13,000 µg | life-history total | 997.3 µg | — |
| `minorLarvaSugarPerWorkerRaisedRealUgSugar` | 1,400 µg | life-history total | 107.4 µg | — |
| `majorLarvaSugarPerWorkerRaisedRealUgSugar` | 6,500 µg | life-history total | 498.6 µg | — |
| `queenProteinPerEggUgPrey` | 65 µg | life-history total | 4.99 µg | — |
| `proteinPerQueenRaisedRealUgPrey` | 20,000 µg | life-history total | 1,534 µg | — |
| `eggBaseRatePerRealDay` (per queen) | 1 /d | life-history rate | 13.04 per queen | 0.001811 |
| `eggsPerWorkerPerRealDay` | 0.025 /worker/d | life-history rate | 0.3259 per worker | 4.526 × 10⁻⁵ |
| `eggMaxRatePerRealDay` (per queen) | 40 /d | life-history rate | 521.4 per queen | 0.07242 |
| `foragerHazardPerRealDay` | 0.02 /d | life-history rate | 0.2607 | 3.621 × 10⁻⁵ |
| `seedSpoilDryPerRealDay` (later) | 0.002 /d | life-history rate | 0.02607 | 3.621 × 10⁻⁶ |
| `seedSpoilDampPerRealDay` (later) | 0.02 /d | life-history rate | 0.2607 | 3.621 × 10⁻⁵ |
| crops, reserves (minor / major) | — | stock | 135 / 630; 22 / 68 µg | — |
| seed load, prey load (minor) | 1 seed = 1,000 µg; 270 µg | load (k = 1) | as real | — |

---

## 7. Balance targets (headless, 20 seeds, bands as N§10)

### 7.1 Growth curve

Setup: biome `garden` with the `dryPatch` seed piles of §5.2, 25 °C, start
`messor_structor.colony`: 3 queens, 20 workers (ages 5–90 real days), 15 eggs, 12 larvae,
6 pupae, a GRANARY zone in the nest template. Cohort model as N§4.1 with the egg rule of §2 (20 %
foraging at 0.02; seed and processing labour not limiting):

| Workers | Real days | Game days | Minutes at 1× / 3× / 10× | Brood : worker |
| --- | --- | --- | --- | --- |
| 20 (start) | 0 | 0 | 0 | 1.7 |
| 100 | 77 | 5.9 | 71 / 24 / 7 | 2.1 |
| 300 (majors start) | 146 | 11.2 | 134 / 45 / 13 | 1.3 |
| 1,000 | 256 | 19.6 | 235 / 78 / 24 | 1.1 |
| 2,000 | 329 | 25.3 | 303 / 101 / 30 | 1.0 |

The processing labour of the young colony (a third of workers on foraging and processing below
1,000 workers) and the heavy majors are expected to slow the real run by 10–20 %, so the bands
below sit later than this egg-rule curve.

### 7.2 Targets

| # | Target | Value | Band (median) | Wide band |
| --- | --- | --- | --- | --- |
| MB1 | Game days to 100 workers | 6.5 | 5–9 | 4.5–10.5 |
| MB2 | Game days to 1,000 workers | 22 | 18–26 | 16–29 |
| MB3 | Major share of workers at 1,000 / at 2,000 | 0.10 / 0.13 | 0.06–0.13 / 0.10–0.16 | 0.04–0.15 / 0.08–0.18 |
| MB4 | **Granary** at 1,000 workers, in game days of seed demand | 6 | 4–10 | 3–12 |
| MB5 | Granary in mass at 1,000 workers | 2.1 g | 1.4–3.5 g | 1.0–4.2 g |
| MB6 | Processor share at 1,000 workers | 0.10 | 0.06–0.14 | 0.04–0.17 |
| MB7 | Majors' share of processing work at 1,000 workers | 0.8 | ≥ 0.6 | ≥ 0.5 |
| MB8 | Forager share at 1,000 workers | 0.14 | 0.09–0.20 | 0.07–0.24 |
| MB9 | Idle share in a fed colony (≥ 300 workers) | 0.38 | 0.30–0.45 | 0.25–0.50 |
| MB10 | Brood : worker at 1,000 workers | 1.1 | 0.9–1.4 | 0.7–1.6 |
| MB11 | Husks counted per seed opened | 0.25 mg per mg | exact | exact |

**Dry-spell tests** (the distinctive test). Start at game day 22 or at 1,000 workers, whichever
comes first. All seed piles are emptied and their renewal set to 0 for 7 game days (one season);
the insect pile stays. Until M3 weather exists this is a scenario event.

| # | Intervention | Expected | Band |
| --- | --- | --- | --- |
| D1 | Dry spell, 7 game days | Workers alive at t = 7 | ≥ 85 % of the pre-cut count minus background hazard |
| D2 | Dry spell | Granary not empty | at t = 5 in the median seed; ≥ 15 of 20 seeds at t = 4 |
| D3 | Dry spell | Laying throttles but does not stop | laying at t = 3 between 20 % and 70 % of pre-cut |
| D4 | Dry spell | Starvation deaths | < 2 % of workers over t = 0–7 |
| D5 | Control: the same dry spell with the SEED store set to 0 at t = 0 | Workers alive | ≤ 50 % by t = 5, like the *L. niger* sugar cut (N§10 S3): the granary is what saves the colony |
| D6 | (later) Granary left unopened for 7 game days | Spoilage loss | 15–20 % of stored seed (dry rate) |
| D7 | (later) Large seeds only | Germination | first germinated seed opened within 0.6 game days; larvae fed from it |

### 7.3 What the player experiences (first 20–60 minutes)

- **At 3× (one game day = 4 minutes).** First 20 minutes (5 game days): about 70 workers, short
  columns to the seed piles, a growing heap in the granary and husk counts rising. Growth looks
  slow, because a third of the workers are busy foraging and opening seeds. The first majors
  appear at about minute 45 (300 workers). By minute 60 (15 game days) about 500 workers with a
  granary of several game days.
- **At 10× (one game day = 72 s).** 1,000 workers and a filled granary at about minute 25; the
  dry spell arrives at about minute 26 and is the session's tension: the piles empty, traffic
  stops, the granary shrinks, and the colony comes out the other side.
- **The distinctive test** is D1–D5: granary size and survival through a seed-free dry spell,
  against the same colony with an empty granary.

---

## 8. Open questions

### 8.1 For the owner and the architect

1. **O1 Long-term goal.** Retz form (no flight, budding off in MS, as A9§7.2): is the score
   for *Messor* a granary or colony-size milestone, or budded nests once budding is on?
2. **O2 Major size gate** 300 workers instead of A9§7.2's 500, so majors appear within a session.
3. **O3 Two worker castes now,** with the size distribution of §1.1 kept for the `size` draw,
   the field guide and *Atta*.
4. **O4 Seed size.** 1 mg default; with 0.4 mg seeds foragers and processors about double. The
   balance pass should try both.
5. **O5 `queenRearProb` per species** (0.001 here, 0.005 for *Linepithema*): A9§3.2 has one
   tuning value.
6. **O6 Small schema additions** this file needs: a PROCESS activity factor (OPEN state costs as
   walking), a per-caste larval duration ratio (majors 1.3 ×), and a seed-carry speed factor.
7. **O7 Dry spell** as a scenario event until M3 weather and M3.4 seed fall replace it.

### 8.2 Myrmecologist checklist additions

- [ ] Confirm that Slovak *Messor* populations are *M. structor* s. str. (not *M. muticus*), and
      polygynous and unicolonial like Retz.
- [ ] Worker length range, mass by size, and the share of majors at maturity (design
      distribution of §1.1); colony size at which majors first appear.
- [ ] Mature colony size in Central Europe; how Retz colonies reproduce (budding?).
- [ ] Brood durations at 25 °C, minor and major (all design values).
- [ ] Seed-opening role and rate of majors in *Messor* (only *P. badius* data).
- [ ] Seeds actually collected by *M. structor*: species, mass, width, composition.
- [ ] Germination and mould in *Messor* granaries; "ant bread" (chewed seed paste) for larvae
      (Goetsch, cited in `tschinkel2016`, not opened).
- [ ] Share of insect prey in the diet.
- [ ] Whether the reduced sting has any defensive use.
- [ ] Field-guide sentences in `species-player-content.md`, both languages.

## 9. Field map to ADR-009 schema v2

| This file | `messor_structor.json` (or other file) |
| --- | --- |
| minor rows | `castes[0]`: `id` `minor`, `role` worker, `sizeClass` 0, `bodyLengthMinMm` 3.5, `bodyLengthMaxMm` 6.5, `freshMassMg` 2.8, `speedCmS` 3, `lifespanPotentialRealDays` 365, `metabolismRestUgSugarPerRealDay` 43, `cropCapacityUgSugar` 135, `reserveCapacityUgSugar` 22, `loads` [seed 1000, solid 270, liquid 135], `processRateRatio` 1, `proteinPerAdultRaisedRealUgPrey` 2800, `larvaSugarPerAdultRaisedRealUgSugar` 1400, `minColonySizeCount` 0, `thresholdOffsetsQ8` all 0, age bands and hazards of §1.2, bite 3, armour 0.15 |
| major rows | `castes[1]`: `id` `major`, `sizeClass` 1, 6.5–9.5 mm, 13 mg, speed 3, metabolism 137, crop 630, reserve 68, `loads` [seed 1000, solid 1260, liquid 630], `processRateRatio` 1.5, protein 13000, sugar 6500, `minColonySizeCount` 300, `shareTargetFraction` 0.15, `thresholdOffsetsQ8` NURSE +40, FORAGE +48, PROCESS −40, GUARD −40, bite 10, armour 0.3 |
| queen rows | `castes[2]` (`role` queen): 10 mm, 20 mg, `lifespanRealYears` 10, metabolism 189, `eggBaseRatePerRealDay` 1, `eggsPerWorkerPerRealDay` 0.025, `eggMaxRatePerRealDay` 40, `proteinPerEggUgPrey` 65, `proteinPerAdultRaisedRealUgPrey` 20000 |
| queens | `queens.foundersCount` 3, `maxPerNestCount` 6, `rearedInNestFlag` true, `rearFromWorkersCount` 500 |
| reproduction | `nuptialFlightFlag` false, `founding` `budding` (the start is a colony, A9§1.1) |
| brood | `brood.*` 14 / 20 / 20 days, survival 0.9 / 0.9 / 0.98 |
| seeds | `mechanics.seedHarvest { processChunkUgSeed: 1000, processS: 300, granaryBufferGameDays: 10 }`; `mechanics.polygyny {}`; `foods.json` `seeds`: form `seed`, `storeKind` `seed`, `processYieldSugarFraction` 0.574, `processYieldPreyFraction` 0.1875 |
| diet, foraging, activity, nest, defence | blocks of §5 |
| supply | `biomes/garden.json` `dryPatch` pile rules of §5.2 |
| start | `starts.json` `messor_structor.colony`: founders of §7.1, GRANARY zone, `capacityAnts` 16384 |
