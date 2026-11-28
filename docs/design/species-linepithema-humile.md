# Species numbers: *Linepithema humile* (Argentine ant)

- Status: Draft for the species milestone (MS) and its balance pass. Owner: game-designer.
- Date: 2026-11-28
- Read with: `docs/design/m1-colony-numbers.md` (format, conversion rules, *L. niger* reference,
  cited as N§x; values there are the 2026-11-28 revision), `docs/design/species-research.md`
  (R§x), `docs/design/bibliography.md` (source keys), ADR-001, ADR-005, ADR-008 and
  **ADR-009** (species schema v2, polygyny, multi-nest colonies, budding; cited as A9§x).
- Consumers: `packages/data/src/species/linepithema_humile.json` (schema v2), `starts.json`
  (`linepithema_humile.network`), `biomes/garden_warm.json`, `tuning.json`. The id column gives
  the numbers-file name; the last column of §9 maps each to its ADR-009 field.

## 0. How to read this file

**Columns** are those of N§0: `id` (camelCase with unit suffix), `value`, `range`, `unit`,
`source`, `conf`, `verify`, `note`. Suffixes as N§0 and ADR-005 §3; `Flag` for booleans and `Cm`
for game-map distances (design values, not converted).

**Confidence codes.** As N§0, with `sp` in the role `Ln` plays there:

| Code | Meaning |
| --- | --- |
| `sp` | measured for *L. humile* |
| `rel` | measured for a related species (named in the note) |
| `gen` | general ant or insect literature |
| `des` | design estimate: no published value found, reasoning given |

For the data lane: ADR-005 §4 copies `conf` unchanged and lists `Ln`, `rel`, `gen`, `des`. The
enum needs `sp` (or `Ln` renamed to `sp` everywhere). Open question O7.

**Honesty rules.** Source keys resolve in `bibliography.md`. Only entries with status
`verified` carry a value, and only for what the opened text says (abstract-only entries: only
what the abstract says). `schmidhempel1984` is `to verify` and is cited only for the general idea
of an outside hazard, as in N§1.2. Every other number is `des` or `derived` with its reasoning.

**Mass-based derivations** use the revised *L. niger* chain (N§1.3 and N Revision R1–R12):

```
rest metabolism (µg sugar per real day) = 20 × (fresh mass in mg)^0.75      anchor: 0.7 µl O₂/h for a 1 mg insect at 25 °C
colony-average metabolism              = 1.75 × rest                       N§1.3 step 5
dry mass                               = 0.3 × fresh mass                   N§1.1
protein per adult raised (µg dry prey) = dry mass / 0.3 = 1,000 × fresh mass (mg)     N§3.2
larval sugar per adult raised (µg)     = 500 × fresh mass (mg)              N Revision R6
crop capacity (µg sugar)               = 97 × fresh mass (mg)               150 µg / 1.54 mg, N Revision R7
liquid and solid loads (µg)            = crop capacity                      k = 1 (ADR-008 §a.3, A9§2.5)
reserve (µg sugar)                     = rest metabolism of half a day      N§1.3
egg protein (µg dry prey)              = 40 × queen mass / 12 mg            scaled from the L. niger queen
```

**Temperature.** M1 runs at 25 °C. *L. humile* is a warm-climate species whose best brood
survival was measured at 26 °C (`abril2010`). This file gives brood values at **26 °C** and
recommends that as the `garden_warm` biome constant (A9§5.1 suggested about 28 °C as `des`; at
28 °C brood survival is not measured and lies between the 16 % at 26 °C and 0 % at 32 °C, so
26 °C is the sourced choice). Values at 25 °C are in §3.1 in case the species runs in `garden`.

## 0.1 Engine limits checked (ADR-008 as built, ADR-009)

| Limit | Where | Consequence here |
| --- | --- | --- |
| Queens per nest ≤ 8 (`MAX_QUEENS_PER_NEST`) | A9§3.2 | `maxPerNestCount` 8; expected 2–3 per nest (§2). |
| Nests: `MAX_NESTS` 16 for the whole world | A9§3.1 | `polydomy.maxNestsCount` 12, leaving 4 for rival colonies (§4). |
| One bud per colony per cooldown | A9§3.3 | Nest count grows at most one per `cooldownGameDays` (2): §4.3. |
| No brood carried to a bud in MS | A9§3.3 item 5 | The bud starts with workers and a queen only. |
| Capacity 65,536, colony cap 20,000 adults | A9§3.6 | Brood : worker is about 4.5 here (§3.2), so a 4,000-worker plateau holds about 22,000 entities. Fits; the ADR-008 W7 rule "2.5 × adults" does not hold for this species. |
| `broodSurvival` as `p_stage = survival^(1/3)` | A9§7.1 | **Changed here** (§3.2): equal thirds would let 46 % of fully fed larvae and pupae die and raise the protein cost per adult 3.4 ×; the forager share needed would rise from 30 % to over 50 % and fail `fm budget`. This file puts the loss on eggs. |
| Rest cost per physiology visit ≥ 16 ng | ADR-005 §5 | 10 µg/day gives 13.9 ng per 10-tick visit. **Fails the assertion.** O6: lower the bound to 8 ng (stochastic rounding keeps the expectation exact) or visit small species every 20 ticks. |
| Larva feed portion ≥ 1,000 ng | ADR-005 §5 | Portion 4 µg (§3.3). |
| World 600 × 600 cm | `garden`, `garden_warm` | Bud ring 60–150 cm and `interNestMaxDistanceCm` 300 keep 12 nests inside the map. |

---

## 1. Worker

### 1.1 Body and movement

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerBodyLengthMm` | 2.4 | 2.2–2.6 | mm | carroll2021 | sp | no | Monomorphic, no sting. Schema: `bodyLengthMinMm` 2.2, `bodyLengthMaxMm` 2.6. |
| `workerFreshMassMg` | 0.4 | 0.25–0.6 | mg | — | des | yes | Not found. Length-cubed from the revised *L. niger* value: 1.54 × (2.4 / 4)³ = 0.33 mg, rounded up because the gaster distends when fed. Drives every per-capita figure below. |
| `workerDryMassMg` | 0.12 | 0.08–0.18 | mg | derived | des | yes | 0.3 × fresh mass. |
| `workerSpeedCmS` | 2.5 | 1.5–3.5 | cm/s | — | des | yes | Not found. Slightly below the *L. niger* game speed (3 cm/s, itself `des`) for a worker 0.6 times as long. Changing it rescales the trip rate (§5.2). |
| `workerSizeClassCount` | 1 | — | classes | carroll2021 | sp | no | Monomorphic. |

### 1.2 Lifespan and age bands

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerLifespanPotentialRealDays` | 300 | 100–365 | real days | — | des | yes | Not found (R§5.2). Shorter than *L. niger* (434, `kramer2016`) for a small warm-climate ant. |
| `workerLifespanJitterFraction` | 0.3 | 0.1–0.3 | fraction (±, uniform) | — | des | no | As revised *L. niger*. |
| `foragerHazardPerRealDay` | 0.02 | 0.005–0.10 | probability per real day while foraging | schmidhempel1984 | gen | yes | As N§1.2. |
| `insideHazardPerRealDay` | 0 | 0–0.002 | probability per real day | — | des | no | |
| `callowRealDays` | 4 | 2–8 | real days | — | des | yes | *L. niger* band × 0.7 (lifespan ratio 300 / 434 = 0.69). |
| `nurseBiasEndRealDays` | 21 | 10–40 | real days | — | des | yes | 30 × 0.7. |
| `forageBiasStartRealDays` | 42 | 20–80 | real days | — | des | yes | 60 × 0.7. Needed for the forager budget (§5.2): with 60 days only 0.27 is available against 0.30 needed. |

### 1.3 Crop, reserve and energy

Derivation (§0 chain): rest O₂ = 0.7 × 0.4^0.75 = 0.35 µl/h; rest metabolism 20 × 0.503 =
**10 µg sugar per real day**; colony average 1.75 × 10 = **17.5 µg**.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `restingO2UlPerHour` | 0.35 | 0.2–0.6 | µl O₂ per hour per worker | derived | des | yes | Not a sim input. |
| `metabolismRestUgSugarPerRealDay` | 10 | 5–20 | µg sugar per real day | derived | des | yes | Daily rate: same number per game day. 13.9 ng per 10-tick visit (§0.1, O6). |
| `colonyAvgMetabolismUgSugarPerRealDay` | 17.5 | 10–35 | µg sugar per worker per real day | derived | des | yes | Balance check value for `fm budget`. |
| activity factors rest / walk / carry / fight | 1 / 3 / 5 / 8 | as N§1.3 | × rest | spec §4 | des | yes | As *L. niger*. |
| `cropCapacityUgSugar` | 40 | 25–60 | µg sugar equivalent | derived | des | yes | 97 µg per mg of body mass. Stock, not time-scaled. |
| `reserveCapacityUgSugar` | 5 | 3–10 | µg sugar | derived | des | no | Half a game day at rest. |
| starvation (reference) | — | — | — | — | — | yes | Real resistance not found. Game: a resting worker with a full crop lasts (40 + 5) / 10 = 4.5 game days (*L. niger* 5.9). |

### 1.4 Loads

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sugarLoadUgSugar` (`loads` liquid) | 40 | 25–60 | µg sugar per trip | derived | des | no | A full crop, k = 1. |
| `preyLoadUgPrey` (`loads` solid) | 40 | 20–100 | µg dry prey per trip | derived | des | yes | A prey fragment of about the worker's own mass. Small loads mean many trips and dense trails, which is the look this species should have. |
| `soloCarryMaxFreshMassRatio` | 5 | 2–10 | × own fresh mass | — | des | yes | As N§1.4. |

---

## 2. Queens (polygynous, reared in the nest)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `queenBodyLengthMm` | 4.8 | 4–6 | mm | — | des | yes | Not found. Twice the worker length, about the *L. niger* ratio (9 / 4). |
| `queenFreshMassMg` | 3.0 | 2–5 | mg | — | des | yes | Not found. Worker mass × 8 (length ratio cubed). |
| `queenMetabolismRestUgSugarPerRealDay` | 46 | 25–80 | µg sugar per real day | derived | des | yes | 20 × 3.0^0.75 = 45.6. |
| `queenCropCapacityUgSugar` / `queenReserveCapacityUgSugar` | 46 / 46 | — | µg sugar | — | des | no | One game day of her need (ADR-008 §c.3 rule). |
| `queenWalkSpeedCmS` | 1.5 | 1–2.5 | cm/s | — | des | yes | A9§1.1 `walkSpeedCmS`, used when she walks to a bud. 60 % of the worker speed. |
| `queenLifespanRealYears` | 1 | 0.5–3 | real years | — | des | yes | Not found (R§5.2). Matches the replacement row below; until execution is modelled (deferred, A9§3.2), a one-year lifespan stands in for it. |
| `queenReplacementRealYears` | 1 | — | real years | gisd2026a | sp | yes | Workers may kill a queen after about a year and replace her. Field guide; game effect through the lifespan above. |
| `nuptialFlightFlag` | false | — | flag | carroll2021 | sp | no | |
| `rearedInNestFlag` | true | — | flag | carroll2021 | sp | no | Queens mate inside the nest (`carroll2021`); males are not modelled in MS. |
| `foundersQueensCount` | 4 | 2–8 | queens | — | des | no | A9§7.1 suggested 3 (`des`); 4 gives the start nest one queen to bud with and one to spare before rearing starts. |
| `maxQueensPerNestCount` | 8 | 4–8 | queens | — | des | no | Engine cap (A9§3.2). |
| `queenRearFromWorkersCount` | 100 | 50–300 | colony workers | — | des | yes | Rearing starts at this colony size. |
| `queenRearProb` (tuning) | 0.005 | 0.002–0.01 | probability per hatching larva while rearing is allowed | — | des | yes | Calibrated so queens follow about 1 per 100 workers: 4 → 9 queens between 300 and 1,000 workers (about 1,300 larvae hatched), plus replacement of one-year-old queens. Real queen-to-worker ratios not found. |
| `proteinPerQueenRaisedRealUgPrey` | 3000 | 1500–5000 | µg dry prey (real, total) | derived | des | yes | 1,000 × queen mass. Life-history total: 230 µg in game. Queen caste's `proteinPerAdultRaisedRealUgPrey`. |
| `eggBaseRatePerRealDay` (per queen) | 2 | 1–5 | eggs per queen per real day | — | des | yes | A9§3.2 pooled rule: `eggBase × q`. |
| `eggsPerWorkerPerRealDay` | 0.2 | 0.1–0.3 | eggs per worker in the nest per real day | — | des | yes | Ergonomic coupling, per nest. Raised for the 16 % survival (A9§10 O6): eclosions per worker-day are 0.2 × 0.16 = 0.032, against *L. niger*'s 0.04 × 0.79 = 0.032. |
| `eggMaxRatePerRealDay` (per queen) | 40 | 20–80 | eggs per queen per real day | — | des | yes | A9§3.2: `eggMax × q`. Not found. |
| `queenProteinPerEggUgPrey` | 10 | 5–20 | µg dry prey per egg (real) | — | des | yes | *L. niger* 40 × queen mass ratio (3 / 12). Life-history total 0.77 µg in game. |
| `maleLifespanRealDays` | 8.5 | 8.5–14.1 | real days | carroll2021 | sp | no | Longer if they fly. Field guide and M5 only. |

**Laying rule** (A9§3.2, pooled per nest, per real day before the × 365/28 conversion):

```
target_n = min(eggMax × q_n, eggBase × q_n + eggsPerWorker × workersInNest_n) × satiety_n
```

A bud therefore starts laying at its queen's base rate and catches up as its workforce grows;
the ergonomic slow start shows in every new nest.

---

## 3. Brood

### 3.1 Durations and temperature

`abril2010` (full text through Europe PMC) gives: egg 58 days at 18 °C and under 15 days at
30 °C; pupa about 25 days at 21 °C and about 8 days at 30 °C. Values at 25–26 °C are interpolated
linearly in development **rate** (1 / duration), the usual degree-day reading. The larval stage
was not transcribed (R§5.2).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `biomeTemperatureC` (`garden_warm`) | 26 | 25–28 | °C | abril2010 | sp | yes | Temperature of the best measured brood survival (§0). |
| `eggDurationRealDays` | 20 | 15–58 | real days | abril2010 | sp | yes | Derived: rate 1/58 at 18 °C, 1/15 at 30 °C → 0.0502 per day at 26 °C = 19.9 days. 22 days at 25 °C. |
| `larvaDurationRealDays` | 14 | 10–40 | real days | — | des | yes | In `abril2010` full text, not transcribed. A little longer than the pupa, as in fire ants (larva 6–12, pupa 9–16 days, `collins2013`, `rel`). 15 days at 25 °C. |
| `pupaDurationRealDays` | 12 | 8–25 | real days | abril2010 | sp | yes | Derived: rate 1/25 at 21 °C, 1/8 at 30 °C → 0.0872 at 26 °C = 11.5 days. 13 days at 25 °C. |
| `eggDevZeroC` | 13.8 | — | °C | derived | des | yes | Where the linear egg rate reaches 0. For the M3.1 curve. |
| `pupaDevZeroC` | 16.8 | — | °C | derived | des | yes | Same for the pupa. |
| `broodStageJitterFraction` | 0.1 | 0–0.2 | fraction | — | des | no | As N§3.1. |

Egg to adult: 46 days at 26 °C (50 at 25 °C); *L. niger* 48 days at 25 °C.

### 3.2 Survival

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `broodSurvival.survivalEggToAdultFraction` | 0.16 | — | fraction, egg to adult | abril2010 | sp | yes | Best case, 26 °C, laboratory. Field colonies may do better; not found. |
| `eggSurvivalFraction` | 0.21 | 0.15–0.4 | fraction, egg to larva | derived | des | yes | Game split of the 0.16: 0.21 × 0.8 × 0.95 = 0.16. The loss falls where it is cheapest (an egg costs 0.77 µg of protein in game, a grown larva 30.7). Proposed schema change: three per-stage fractions instead of A9§7.1's cube root (§0.1). |
| `larvaSurvivalFraction` | 0.8 | 0.6–0.95 | fraction | — | des | yes | Visible larval loss, so famine and cannibalism still read. |
| `pupaSurvivalFraction` | 0.95 | 0.9–1.0 | fraction | — | des | yes | |
| `broodLethalEggAboveC` | 32 | — | °C | abril2010 | sp | no | No egg survives at 32 °C. M3 (deferred, A9§7.1). |
| `broodSurvivalAt22CFraction` | 0.08 | 0.03–0.16 | fraction, egg to adult | — | des | yes | M3 curve point; linear to 0.03 at 18 °C and to 0 at 32 °C. Only 26 °C and 32 °C are measured. |

Fallback if brood entities cost too much: drop the lost eggs at laying instead of spawning them
(eggs are "eaten at once") and charge `queenProteinPerEggUgPrey / 0.21 × 0.5` = 24 µg per spawned
egg. Growth is identical; brood : worker falls from 4.5 to 1.5.

### 3.3 Protein and sugar

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `proteinPerWorkerRaisedRealUgPrey` | 400 | 200–800 | µg dry prey per worker (real) | derived | des | yes | 0.12 mg dry / 0.3. Life-history total: 30.7 µg in game. One 40 µg prey load raises 1.3 workers. |
| `larvaSugarPerWorkerRaisedRealUgSugar` | 200 | 0–400 | µg sugar per worker (real) | derived | des | yes | 500 × 0.4. 15.3 µg in game. |
| `larvaFeedPortionUgPrey` | 4 | 2–8 | µg dry prey per feeding | — | des | no | Tuning, game unit. About 8 feedings per larva, as *L. niger*. |
| `larvaSugarPortionUgSugar` | 2 | 1–4 | µg sugar per feeding | — | des | no | Tuning. |
| `larvaStallLimitRealDays` | 3 | 1–10 | real days | — | des | yes | As N§3.2. |
| `cannibalismRecoveryFraction` | 0.5 | 0.3–0.8 | fraction | — | des | no | As N§3.3. |

---

## 4. Colony, nests and budding

### 4.1 Start (`starts.json`: `linepithema_humile.network`)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `founding` | `budding` | — | enum | carroll2021 | sp | no | No independent founding. The player starts as a propagule: a nest fragment, say a flowerpot carried into the garden (`gisd2026a`: spread with goods and vehicles). |
| `startQueensCount` | 4 | 2–8 | queens | — | des | no | §2. |
| `startWorkersCount` | 40 | 20–80 | workers | — | des | no | Ages 4–60 real days. |
| `startEggs` / `startLarvae` / `startPupae` | 24 / 16 / 8 | — | items | — | des | no | First eclosion in the first game day. |
| `capacityAnts` | 65536 | ≥ 25,000 | entities | — | des | no | A9§3.6. At the expected plateau (§7.2 LB12) about 22,000 entities are alive. |

### 4.2 Polydomy and budding (A9§3.3, §3.4)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `buddingFlag` | true | — | flag | carroll2021, gisd2026a | sp | no | |
| `budding.fromWorkersPerNestCount` | 150 | 100–500 | workers in the parent nest | — | des | yes | Game threshold. A9§7.1 and R§5.2 used 2,000; no nest census found. With 2,000 the first bud would come at about 2,000 colony workers (game day 21, 84 minutes at 3×), after a normal session. 150 puts it at game day 6.8 (27 minutes at 3×). The EXPANSION policy scales it by 0.5–1.5 (A9§3.3). |
| `budding.queensPerBudCount` | 1 | 1–2 | queens per bud | — | des | yes | The parent needs this + 1 queens (A9§3.3). |
| `budding.workerShareFraction` | 0.3 | 0.2–0.5 | fraction of the parent's eligible workers | — | des | yes | About 45 workers at the threshold. A9§9 risk 2 tests that a bud this size survives. |
| `budding.distanceMinCm` | 60 | 30–100 | cm (game map) | — | des | no | Spatial design value, not converted. |
| `budding.distanceMaxCm` | 150 | 100–300 | cm (game map) | — | des | no | |
| `budding.cooldownGameDays` | 2 | 1–4 | game days | — | des | no | Per colony (A9§3.3). |
| `polydomy.maxNestsCount` | 12 | 6–16 | nests | — | des | no | Four of the world's 16 nest rows stay free for rivals. |
| `nest.type` | `opportunistic` | — | enum | carroll2021 | sp | no | Shallow, opportunistic nests (R§2.2). |
| `nest.interNestMaxDistanceCm` | 300 | 150–600 | cm (game map) | — | des | no | A player-chosen bud site must lie within this of an own entrance. |
| `relocateProb` (tuning) | 0.05 | 0.01–0.2 | probability per IDLE decision × imbalance | — | des | no | A9§3.4. Tuned against A9§9 risk 3. |
| `defence.intraspecific` | `supercolony` | — | enum | carroll2021, giraud2002 | sp | no | No aggression between nests of one supercolony; two supercolonies are mutually aggressive (`giraud2002`, M4). |

### 4.3 Expected nests

With the cohort model of §7.1, the first nest reaches 150 workers at game day 6.8. After that
the colony can bud at most every 2 game days, and only from a nest with 150 workers and two
queens; queens arrive at about one per 1.5 game days. Expected nest count: 2 at about day 7,
3–4 at day 10, 5–7 at day 15, 9–12 at day 25 (the cap of 12 at about 2,000–3,000 workers).

---

## 5. Foraging, diet and defence

### 5.1 Diet, foraging mode, activity

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| diet `honeydew` weight | 1.0 | — | weight, 0–1 | carroll2021 | des | yes | Tends aphids and scale insects. A9§1.1 `diet` array; the top food is 1. |
| diet `nectar` weight | 0.9 | 0.7–1 | weight | gisd2026a | des | yes | "Prefers sugar". |
| diet `sugar` weight | 0.9 | 0.7–1 | weight | gisd2026a | des | yes | As nectar. |
| diet `prey` weight | 0.6 | 0.4–0.8 | weight | — | des | yes | Generalist. |
| diet `seeds` | none | — | — | — | — | — | No diet entry (A9§1.1: seeds need `seedHarvest`). |
| diet `human` weight | 1.0 | 0.8–1 | weight | — | des | yes | Household pest of sweet food in invaded ranges (urban variant). |
| `dietSugarShareFraction` | 0.7 | 0.5–0.9 | fraction of intake by mass | gisd2026a | des | yes | Balance reference only; the emergent share at 1,000 workers is 0.62 (§5.2). |
| `foraging.mode` | `massRecruit` | — | enum | carroll2021 | sp | no | Trail recruitment. |
| `foraging.recruitGain` | 1.6 | 1.2–2.0 | — | — | des | yes | Denser trails than *L. niger* (1.4). |
| `pheromones` food trail / home / no-entry half-life | 240 / 1200 / 180 | — | s | — | des | yes | As *L. niger*. |
| `activity.minTempC` | 10 | 5–15 | °C | — | des | yes | Not found. |
| `activity.optimumLowC` | 25 | 20–28 | °C | — | des | yes | |
| `activity.optimumHighC` | 34 | 30–34 | °C | abril2010, gisd2026a | sp | no | Foraging optimum up to 30–34 °C. |
| `activity.stopTempC` | 42 | 40–44 | °C | gisd2026a | sp | no | Foraging stops. M3. |
| `activity.lethalTempC` | — | — | °C | — | — | yes | Adult lethal temperature not found; leave unset until M3. |
| `activity.diel` | `both` | — | enum | — | des | yes | Not found; warm-season night foraging is plausible. |

### 5.2 Daily food flow (26 °C)

From the cohort model of §7.1. Sugar = W × 17.5 + Q × 46 + larvae × 14.3 µg; protein = larvae ×
28.6 + eggs laid × 0.77 µg; per game day, game units. Trip: 2 × 100 cm × 1.4 at 2.5 cm/s = 114 s,
plus 30 s at the source, 60 s unloading, 15 s search: about 219 s, so **3.3 trips per forager per
game day**.

| Colony | Queens | Larvae | Eggs laid per game day | Sugar per game day | Dry prey per game day | Sugar trips (40 µg) | Prey trips (40 µg) | Foragers needed | Share |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 40 workers (start) | 4 | 16 | 209 | 1.11 mg | 0.62 mg | 28 | 15 | 13 | 33 % |
| 100 | 4 | 55 | 365 | 2.72 mg | 1.85 mg | 68 | 46 | 35 | 35 % |
| 1,000 | 9 | 446 | 2,839 | 24.3 mg | 14.9 mg | 607 | 373 | 298 | 30 % |

**Budget check (ADR-008 §a.4).** Growth between 300 and 1,000 workers is r ≈ 0.014 per real day
(as *L. niger*), so about 56 % of workers are older than 42 real days; with 0.38 idle, 0.35 is
available against 0.30 needed. With the *L. niger* 60-day band only 0.27 would be available,
which is why §1.2 scales the age bands. If `fm budget` still fails, raise
`loadMultiplier.honeydew` to 1.25 before touching anything else.

**Supply, `garden_warm` pile rules** (proposal; A9§5.1 "more sugar, fewer prey"): 4 sugar or
honeydew piles renewing 37.5 mg per game day each (cap 75 mg) and 3 prey piles renewing 20 mg
(cap 40 mg), distances as `garden`. At the 1,000-worker per-capita demand, prey supports about
4,000 and sugar about 6,000 workers, so the colony plateaus at **3,500–4,500 workers**, prey-
limited, about twice *L. niger*'s plateau on `garden`.

### 5.3 Defence

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `defence.weapons` | `bite, repellent` | — | enum list | carroll2021 | sp | yes | Stingless; chemical defence (R§2.2 "bite, chemical"). Compound names not taken from an opened source. |
| `biteForceMn` | 1 | 0.5–2 | mN | — | des | yes | Half *L. niger*'s spec value. M4. |
| `armourFraction` | 0.05 | 0–0.1 | fraction | — | des | yes | M4. |
| `aggression.neutralGroundFraction` | 0.6 | 0.3–0.8 | fraction | — | des | yes | Displaces native ants where it invades (known in general; no opened source gives a measure). M4. |
| `aggression.homeGroundFraction` | 0.9 | — | fraction | — | des | no | M4. |
| `aggression.raidSizeRatio` | 2 | 1–4 | ratio | — | des | no | M4. Wins by numbers. |

---

## 6. Game-time conversion (ADR-001, 28-day year)

Formulas as N§9.1. Values at 26 °C.

### 6.1 Durations

| Parameter | Real | Class | Game days | Ticks | Minutes at 1× |
| --- | --- | --- | --- | --- | --- |
| `eggDurationRealDays` | 20 d (15–58) | life history | 1.534 | 11,047 | 18.4 |
| `larvaDurationRealDays` | 14 d | life history | 1.074 | 7,733 | 12.9 |
| `pupaDurationRealDays` | 12 d (8–25) | life history | 0.921 | 6,628 | 11.0 |
| egg → adult | 46 d | life history | 3.529 | 25,407 | 42.3 |
| at 25 °C: egg / larva / pupa | 22 / 15 / 13 d | life history | 1.688 / 1.151 / 0.997 | 12,151 / 8,285 / 7,180 | 20.3 / 13.8 / 12.0 |
| egg at 18 °C (reference) | 58 d | life history | 4.449 | 32,035 | 53.4 |
| `workerLifespanPotentialRealDays` | 300 d (100–365) | life history | 23.01 | 165,699 | 276 |
| `callowRealDays` | 4 d | life history | 0.307 | 2,209 | 3.7 |
| `nurseBiasEndRealDays` | 21 d | life history | 1.611 | 11,599 | 19.3 |
| `forageBiasStartRealDays` | 42 d | life history | 3.222 | 23,198 | 38.7 |
| `larvaStallLimitRealDays` | 3 d | life history | 0.230 | 1,657 | 2.8 |
| `queenLifespanRealYears` | 1 y (365 d) | life history | 28.0 (one game year) | 201,600 | 336 |
| `maleLifespanRealDays` | 8.5–14.1 d | life history | 0.652–1.082 | 4,695–7,788 | 7.8–13.0 |
| `budding.cooldownGameDays` | — | design | 2.0 | 14,400 | 24 |
| food trail half-life | 240 s | behaviour | — | 2,400 | 4.0 |

### 6.2 Rates and amounts

| Parameter | Real | Class | Per game day | Per tick |
| --- | --- | --- | --- | --- |
| `metabolismRestUgSugarPerRealDay` | 10 µg/d | daily rate | 10 µg | 0.001389 µg (13.9 ng per 10-tick visit) |
| colony-average worker need | 17.5 µg/d | daily rate | 17.5 µg | 0.002431 µg |
| `queenMetabolismRestUgSugarPerRealDay` | 46 µg/d | daily rate | 46 µg | 0.006389 µg |
| larva protein intake | 400 µg over 14 d = 28.6 µg/d | daily rate | 28.6 µg | 0.00397 µg |
| larva sugar intake | 200 µg over 14 d = 14.3 µg/d | daily rate | 14.3 µg | 0.00198 µg |
| `proteinPerWorkerRaisedRealUgPrey` | 400 µg | life-history total | 30.7 µg (30,685 ng) | — |
| `larvaSugarPerWorkerRaisedRealUgSugar` | 200 µg | life-history total | 15.3 µg (15,342 ng) | — |
| `proteinPerQueenRaisedRealUgPrey` | 3,000 µg | life-history total | 230 µg | — |
| `queenProteinPerEggUgPrey` | 10 µg | life-history total | 0.77 µg (767 ng) | — |
| `eggBaseRatePerRealDay` (per queen) | 2 /d | life-history rate | 26.07 per queen | 0.003621 |
| `eggsPerWorkerPerRealDay` | 0.2 /worker/d | life-history rate | 2.607 per worker | 3.621 × 10⁻⁴ |
| `eggMaxRatePerRealDay` (per queen) | 40 /d | life-history rate | 521.4 per queen | 0.07242 |
| `foragerHazardPerRealDay` | 0.02 /d | life-history rate | 0.2607 | 3.621 × 10⁻⁵ |
| crop / reserve | — | stock | 40 / 5 µg | — |
| liquid / solid load | — | load (k = 1) | 40 / 40 µg per trip | — |

---

## 7. Balance targets (headless, 20 seeds; median band and 18/20 wide band as N§10)

### 7.1 Setup and growth curve

Setup: biome `garden_warm` (26 °C, pile rules of §5.2), start of §4.1, normal difficulty.
Cohort model as N§4.1 (daily pipeline, 25 % foraging at 0.02, no winter; pooled laying of §2 with
queens at about 1 per 100 workers; stage survival of §3.2):

| Workers | Real days | Game days | Minutes at 1× / 3× / 10× | Queens | Brood : worker |
| --- | --- | --- | --- | --- | --- |
| 40 (start) | 0 | 0 | 0 | 4 | 1.2 |
| 100 | 67 | 5.1 | 61 / 20 / 6 | 4 | 5.6 |
| 150 (first bud) | 88 | 6.8 | 81 / 27 / 8 | 4 | 5.2 |
| 300 | 134 | 10.3 | 123 / 41 / 12 | 4 | 4.7 |
| 1,000 | 220 | 16.9 | 203 / 68 / 20 | 9 | 4.5 |
| 2,000 | 271 | 20.8 | 249 / 83 / 25 | 19 | 4.5 |
| 3,000 | 301 | 23.1 | 277 / 92 / 28 | 29 | 4.5 |

Brood : worker is high because 79 % of the brood are eggs that will not hatch; the spawned
larvae and pupae alone are 0.7 per worker.

### 7.2 Targets

| # | Target | Value | Band (median) | Wide band |
| --- | --- | --- | --- | --- |
| LB1 | Game days to 100 workers (whole colony) | 5.1 | 4–7 | 3.5–8.5 |
| LB2 | Game days to 1,000 workers | 16.9 | 14–20.5 | 12–23 |
| LB3 | Game day of the first bud | 6.8 | 5.5–9 | 4.5–11 |
| LB4 | Active nests at game day 10 / 15 / 25 | 3 / 6 / 11 | 2–4 / 4–7 / 8–12 | 2–5 / 3–8 / 6–12 |
| LB5 | Spread: largest distance from the start nest to an own nest, game day 15 | 220 cm | 130–350 cm | 100–450 cm |
| LB6 | Spread: convex-hull area of own nest entrances, game day 25 | 4 m² | 2–8 m² | 1–11 m² |
| LB7 | Idle share in a fed colony (≥ 300 workers) | 0.38 | 0.30–0.45 | 0.25–0.50 |
| LB8 | Forager share at 1,000 workers | 0.30 | 0.23–0.37 | 0.19–0.41 |
| LB9 | Eclosions per egg laid | 0.16 | 0.12–0.20 | 0.10–0.22 |
| LB10 | Brood : worker at 1,000 workers (all stages) | 4.5 | 3.6–5.4 | 3.0–6.0 |
| LB11 | Sugar : dry-prey intake at 1,000 workers | 1.6 | 1.2–2.2 | 1.0–2.6 |
| LB12 | Plateau (whole colony) | 3,500–4,500 | 3,000–5,000 | 2,600–5,500 |
| LB13 | Queens at 1,000 workers | 9 | 6–14 | 4–18 |
| LB14 | Relocating workers per game day once nests are balanced | < 1 % of workers | < 1 % | < 2 % (A9§9 risk 3) |

Cut tests (started at 1,000 workers; *t* in game days):

| # | Intervention | Expected | Band |
| --- | --- | --- | --- |
| LS1 | Sugar cut | First starvation death | t = 0.4–2.0 (smaller crops than *L. niger*) |
| LS2 | Sugar cut | Workers alive | ≤ 50 % by t = 4; ≤ 10 % by t = 8 |
| LQ1 | All queens of the start nest removed | Colony laying | ≥ 60 % of pre-cut within t = 1 (other nests keep laying) |
| LQ2 | All queens of the start nest removed | The queenless nest | Rears a queen (rearing rule) or empties into sisters by relocation; no colony collapse |
| LN1 | One outer nest emptied (workers inside removed) | Active nests | Back to the pre-cut count within 6 game days |
| LT1 | (M3) Brood temperature 32 °C | Eclosions from eggs laid after the switch | zero |

### 7.3 What the player experiences (first 20–60 minutes)

- **At 3× (one game day = 4 minutes).** Minutes 0–20: about 100 workers, dense traffic on short
  sugar trails, many eggs that never hatch (the panel shows eggs laid against workers hatched).
  At about minute 27 the first bud walks out: a queen and about 45 workers. By minute 60 (15
  game days) about 700 workers in 5–7 nests spread over about 2 m, with workers walking food
  between them.
- **At 10× (one game day = 72 s).** First bud at about minute 8, 1,000 workers at minute 20,
  about 11 nests and the plateau of 3,500–4,500 workers by minute 30. From then on the session is
  about holding a wide network: every nest is a front, and losing the start nest does not end
  the game. The nest-site tool (A9§6.4) and the EXPANSION slider are the player's levers.
- **The distinctive test** is LB4–LB6: the number of nests and the area they cover over time.
  No other MVP species changes its own footprint.

---

## 8. Open questions

### 8.1 For the owner and the architect

1. **O1 `garden_warm` temperature** 26 °C (sourced best survival) rather than A9§5.1's 28 °C
   (`des`)?
2. **O2 Brood survival split** (§3.2): three per-stage fractions with the loss on eggs, instead
   of the cube root of A9§7.1. Needed for `fm budget`.
3. **O3 Budding threshold** 150 workers per nest instead of 2,000 (A9§7.1, R§5.2), so the
   supercolony shows in a session.
4. **O4 Founders** 4 queens and 40 workers (A9§7.1 says 3 queens).
5. **O5 Score** for a species without nuptial flight (A9§10 O5): surviving budded nests. This
   file's LB4–LB6 measure the same thing.
6. **O6 Small-ant metabolism bound** in the loader (13.9 ng against 16 ng per visit).
7. **O7 Confidence enum**: add `sp` (or rename `Ln` to `sp`).
8. **O8 Queen execution** after a year: deferred by A9§3.2; this file uses a one-year queen
   lifespan in its place. Accept?

### 8.2 Myrmecologist checklist additions

- [ ] Worker fresh mass (design 0.4 mg) and walking speed at 25 °C (design 2.5 cm/s).
- [ ] Larval duration at 25–26 °C from `abril2010` full text, and stage-specific survival there
      (this file puts 79 % of the loss on eggs).
- [ ] Worker and queen lifespans (not found).
- [ ] Queens per nest and workers per queen in European supercolony nests; nest size when a nest
      buds; typical distance between nests of one supercolony.
- [ ] Per-queen laying rate and its ceiling.
- [ ] Whether egg-to-adult survival in field colonies is close to the laboratory 16 %.
- [ ] Night foraging, the lower activity temperature, the adult lethal temperature.
- [ ] Field-guide sentences in `species-player-content.md`, both languages.

## 9. Field map to ADR-009 schema v2

| This file | `linepithema_humile.json` (or other file) |
| --- | --- |
| `workerBodyLengthMm` range | `castes[0].bodyLengthMinMm` 2.2, `bodyLengthMaxMm` 2.6 (`role` worker, `id` `worker`, `sizeClass` 0) |
| worker mass, speed, lifespan, jitter, metabolism, crop, reserve, hazards, age bands | `castes[0].*` same names |
| loads | `castes[0].loads`: `[{ form: liquid, loadUg: 40 }, { form: solid, loadUg: 40 }]` |
| `proteinPerWorkerRaisedRealUgPrey`, `larvaSugarPerWorkerRaisedRealUgSugar` | `castes[0].proteinPerAdultRaisedRealUgPrey` 400, `larvaSugarPerAdultRaisedRealUgSugar` 200 |
| queen rows | `castes[1]` (`role` queen): mass, `lifespanRealYears` 1, metabolism, `walkSpeedCmS` 1.5, `eggBaseRatePerRealDay` 2, `eggsPerWorkerPerRealDay` 0.2, `eggMaxRatePerRealDay` 40, `proteinPerEggUgPrey` 10, `proteinPerAdultRaisedRealUgPrey` 3000 |
| queen numbers | `queens.foundersCount` 4, `maxPerNestCount` 8, `rearedInNestFlag` true, `rearFromWorkersCount` 100; `tuning.colony.queenRearProb` 0.005 |
| reproduction | `reproduction.nuptialFlightFlag` false, `founding` `budding` |
| brood | `brood.*` 20 / 14 / 12 days; `mechanics.broodSurvival` with per-stage fractions 0.21 / 0.8 / 0.95 (schema change, O2) |
| budding, polydomy | `mechanics.polygyny {}`, `mechanics.polydomy { maxNestsCount: 12 }`, `mechanics.budding { fromWorkersPerNestCount: 150, workerShareFraction: 0.3, queensPerBudCount: 1, distanceMinCm: 60, distanceMaxCm: 150, cooldownGameDays: 2 }` |
| nest | `nest.type` `opportunistic`, `interNestMaxDistanceCm` 300 |
| diet, foraging, activity, defence | `diet`, `foraging`, `activity`, `defence` blocks of §5 |
| temperature, piles | `biomes/garden_warm.json`: `environment.temperatureC` 26 (source `abril2010`), pile rules of §5.2 |
| start | `starts.json` `linepithema_humile.network`: founders of §4.1, `capacityAnts` 65536 |
