# M1 colony numbers: Lasius niger reference values and balance targets

- Status: Draft for M1.1 (data package) and M1.9 (balance pass). Owner: game-designer.
- Date: 2026-11-28; revised 2026-11-28 with the species research (worker mass, lifespan, citations; see the Revision section at the end).
- Read with: `docs/spec.md` §4, §5, §6, §13; `docs/adr/001-time-scales.md`; `docs/design/bibliography.md` (source keys).
- Consumers: ADR-005 (data schema and units) and ADR-008 (M1 colony model) refer to this file by path. A
  developer transcribes the tables into `packages/data` JSON.

## 0. How to read this file

**No web access was available when this was first written.** The 2026-11-28 revision (end of
file) replaces the values that the species research lane checked with web access (`seifert2017`,
`kramer2016`, `anage2017`, `bwars2026a`). Every other value is either (a) one I am
confident appears in the cited literature, given without page numbers, or (b) a design estimate
with its reasoning shown. All source keys point to `docs/design/bibliography.md`, which marks
each entry `verified` or `to verify`. Every row with `verify = yes` goes on the myrmecologist
review list (section 12.2). No row attributes a precise figure to a paper I could not check.

**Table columns.** Every parameter row has the same columns, so tables can be transcribed
mechanically:

| Column | Meaning |
| --- | --- |
| `id` | camelCase identifier with unit suffix. Suffixes: `RealDays`, `RealYears`, `PerRealDay` (real-world input, converted once at load as ADR-001 requires); `S` (real seconds, behaviour class, same in sim seconds); `Sec`, `Ticks`, `GameDays`, `PerGameDay` (game-side values that are not converted); `Mm`, `Mg`, `Ug` (micrograms), `CmS`, `Cm`, `C` (°C); `Fraction`, `Ratio`, `Count`, `Q8` (0–255 integer scale). |
| `value` | recommended default |
| `range` | plausible range (biology) or allowed tuning range (design values) |
| `unit` | physical unit in words |
| `source` | bibliography key(s), or `derived` (formula shown in the note) or `—` |
| `conf` | one of four confidence codes, below |
| `verify` | `yes` = goes to the myrmecologist review list |
| `note` | reasoning, derivation, or caveat |

**Confidence codes.**

| Code | Meaning |
| --- | --- |
| `Ln` | measured for *L. niger* |
| `rel` | measured for a related *Lasius* or *Formica* species |
| `gen` | general ant (or insect) literature, not species-specific |
| `des` | design estimate: no published value known to me, reasoning given |

**Units of food (proposal for ADR-005).** Carbohydrate is counted in **µg of sucrose
equivalent** (`UgSugar`, energy 16.5 J/mg). Protein is counted in **µg of dry prey mass**
(`UgPrey`), of which about 60 % is protein (design estimate, insect prey is protein-rich).
Both fit in integers once converted to nanograms if ADR-005 wants integer stocks. One "protein
unit" of spec §4 (cost of one minor worker) is defined here as the dry prey needed to raise one
worker (section 3).

## 0.1 Spec and ADR numbers this file corrects or questions

| # | Where | Spec / ADR says | This file recommends | Why |
| --- | --- | --- | --- | --- |
| C1 | spec §4 age bands | Nurse first 20 % of lifespan, forager last 40 % | Bands by absolute age: nurse bias to about 30 real days, forager bias from about 60 real days, both overridable by need | With a 500-day lifespan the spec bands mean nursing for 100 days and no foraging before day 300. In a colony growing at the M1 target rate fewer than 1 % of workers are older than 300 days, so there would be no foragers. Real age schedules are not fractions of maximum lifespan and shift with colony need (`robinson1992`, `holldobler1990`). |
| C2 | ADR-001 Consequence 1 | ×120 applies to the energy value of every carried load | Per-trip load ≈ real crop load (150 µg sugar since the 2026-11-28 revision, multiplier k ≈ 1) at M1 trip lengths; load is a tuning value, bounded by 1× and 120× the real load | See section 5.2. With ×120 loads (18 mg sugar, about 12× the ant's body mass) a 1,000-worker colony is fed by about 4 trips per game day, so no trail could form. The ×120 is absorbed by forager duty cycle: game foragers work nonstop at real speed, real foragers spend most of the day idle or waiting at aphids. Metabolism stays ×120 (per real day = per game day) exactly as ADR-001 says. Decision for the architect (ADR-008). |
| C3 | spec §13 `carryFactor: 20` | A worker carries 20× its body mass | 5× body mass for solo transport (design), group retrieval above | The "ants carry 20–50× their weight" figure is a popular generalisation; for walking solo transport in a small *Lasius* a few times body mass is more plausible. Design estimate, `verify`. |
| C4 | spec §3 "about 5 mm" vs §13 `sizeMm: 4` | Two different worker lengths | 4 mm default, range 3–5 mm | *L. niger* workers vary in size; 5 mm is the upper end (`seifert2007`). |
| C5 | ADR-001 point 4 | Death-cue delay is behaviour class (real seconds) | A design value in sim seconds (60 s), not converted | Real delays are about an hour to two days (`choe2009`, `wilson1958`). As behaviour class one hour = 3,600 sim s = 5 game days, longer than any hygiene timescale in the game. |
| C6 | spec §4 table | "Larvae are the colony's only digesters of solid protein" | Keep the M1 rule (larvae need prey protein to grow), soften the field-guide wording | Adults of *Lasius* cannot swallow solid particles but do drink liquid from prey; the claim about larvae holds for solid food in many species. `verify`. |
| C7 | spec §4 idle share | 30–40 % idle | Target 30–45 % | Published inactivity shares in some ants (e.g. *Temnothorax*, `charbonneau2015`) are near or above 40–50 %. The spec band is plausible but should not exclude higher values. |
| C8 | spec §4 metabolism | "resting 1, walking 3, carrying 5, fighting 8 units per tick" | Keep the ratios, express rates per game day (ADR-001 point 5), base rate 28 µg sugar per game day (20 before the 2026-11-28 mass revision) | Ratios are design values; the walking and load-carrying cost ratio is the kind of quantity measured in `lighton1987` (leaf-cutter ants), not for *L. niger*. `verify`. |
| C9 | spec §13 `speedCmS: 3.0` | 3 cm/s | Keep 3 cm/s for M1 (M0 is tuned to it) | Possibly high for *L. niger* at 25 °C; I do not know a published value. `verify`. Lowering it later rescales trip rate and hence the per-trip load (section 5). |

Values that I checked and consider plausible as they stand: brood durations 12/18/18 days at
25 °C (spec §13; see section 3 on the larva/pupa split); queen 15–25 years (lab record about 29
years, `kutter1969`; 28 years in `kramer2016`, `anage2017`); single queen; 5–15 nanitics;
`maxColonySize: 10000` (a ceiling; a typical mature nest holds about 5,000, `seifert2017`). The
worker lifespan of 1–2 years was replaced by the measured 434 days (Revision R9).

---

## 1. Worker (*Lasius niger*)

### 1.1 Body and movement

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerBodyLengthMm` | 4 | 3–5 | mm | seifert2007 | Ln | yes | Monomorphic but size-variable worker caste. |
| `workerFreshMassMg` | 1.54 | 1.0–2.0 | mg | seifert2017 | Ln | yes | Mean fresh mass of a *L. niger* nest population, head size CS 977 µm (`seifert2017` Table 3). Was 1.0 (`des`) before the revision. Drives every per-capita energy figure below. Foragers may be lighter than nest workers (in *Formica* 72 %, Otto 1960 cited in `seifert2017`). |
| `workerDryMassMg` | 0.46 | 0.3–0.6 | mg | derived | des | yes | Fresh mass × 0.3 (typical insect dry-matter fraction, `chown2004`). |
| `workerSpeedCmS` | 3.0 | 1.0–4.0 | cm/s | — | des | yes | At 25 °C, unloaded, on a trail. M0 value, kept for M1. |
| `speedQ10Ratio` | 2.0 | 1.5–3.0 | ratio per 10 °C | — | gen | yes | Spec §3. M1 runs at constant temperature, so it is unused until M3.1. |
| `m1TemperatureC` | 25 | — | °C | — | des | no | M1 constant temperature, chosen to match the brood table (spec §4 is "at 25 °C"). |

### 1.2 Lifespan and mortality

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workerLifespanPotentialRealDays` | 434 | 309–564 | real days | kramer2016 | Ln | yes | Age-only lifespan without outside hazard. `kramer2016`, laboratory at 22 °C without hibernation: mean 434 ± 44 days for workers of 1-year colonies, 309 ± 36 days for 2-year colonies; maxima 1,129 and 1,094 days. Field workers rarely reach it. Was 500 (`gen`, citing `kramer2015`, which is a *Cardiocondyla* study). |
| `workerLifespanJitterFraction` | 0.3 | 0.1–0.3 | fraction (±, uniform) | — | des | no | Spreads age deaths so cohorts do not die on one tick. 0.3 gives 304–564 days; the real spread is wider and right-skewed (maximum 2.6 × the mean), which a uniform jitter cannot show. |
| `foragerHazardPerRealDay` | 0.02 | 0.005–0.10 | probability per real day while foraging | schmidhempel1984 | gen | yes | Extrinsic outside mortality. Foragers of desert *Cataglyphis* live only days to weeks once they start foraging; a garden *Lasius* is likely lower. 0.02 gives a mean foraging life of 50 real days. In M1 this stands in for predators and accidents (M3 adds real predators; then set it to the residual). Death cause: `outside`. |
| `insideHazardPerRealDay` | 0 | 0–0.002 | probability per real day | — | des | no | Inside workers die of age, starvation or (M2) disease only. |

### 1.3 Crop, reserve and energy

Derivation of daily need (all inputs `verify`; revised 2026-11-28 for the 1.54 mg worker):

1. Resting O₂ uptake of a 1 mg insect at 25 °C: about 0.7 µl O₂ per hour (general insect
   metabolic scaling, range 0.4–1.2; method in `lighton2008`, `chown2004`). Scaled to the
   worker by mass^0.75 (the usual exponent for insect resting metabolism, `chown2004`):
   0.7 × 1.54^0.75 = 0.7 × 1.383 = 0.97 µl O₂ per hour.
2. Per day: 0.97 × 24 = 23.2 µl O₂.
3. Sugar-fuelled metabolism yields about 21.1 J per ml O₂ (respiratory quotient 1): 23.2 µl ×
   21.1 J/ml = 0.490 J per day.
4. Sucrose yields 16.5 J/mg: 0.490 / 16.5 = 0.0297 mg. The 1 mg value of this chain (21.5 µg)
   was rounded to 20; the same rounding (× 20 / 21.5) gives **28 µg sucrose per day at rest**.
   Equivalently: rest = 20 × (mass in mg)^0.75, the rule the species files use.
5. Colony average with activity (spec ratios; time budget: 40 % resting ×1, 40 % moving inside
   ×1.5, 20 % foragers averaging ×3.5): 0.4 + 0.6 + 0.7 = 1.7; using 1.75 (a little margin for
   brood care) gives **49 µg per worker per day**.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `restingO2UlPerHour` | 0.97 | 0.55–1.65 | µl O₂ per hour per worker | lighton2008, chown2004 | gen | yes | Input to the derivation above, not used by the sim. 0.7 for a 1 mg insect, × 1.54^0.75. |
| `sucroseEnergyJPerMg` | 16.5 | 15.6–17.0 | J/mg | — | gen | no | Standard physiological energy of sucrose. |
| `metabolismRestUgSugarPerRealDay` | 28 | 14–56 | µg sugar per real day | derived | des | yes | Steps 1–4. Daily-rate class: same number per game day. Was 20 for a 1.0 mg worker. |
| `activityFactorRestRatio` | 1 | — | × rest | spec §4 | des | no | |
| `activityFactorWalkRatio` | 3 | 2–5 | × rest | spec §4, lighton1987 | des | yes | Moving unloaded (inside or outside). |
| `activityFactorCarryRatio` | 5 | 3–6 | × rest | spec §4, lighton1987 | des | yes | Moving with a load or full crop. |
| `activityFactorFightRatio` | 8 | 5–10 | × rest | spec §4 | des | no | M4. |
| `colonyAvgMetabolismUgSugarPerRealDay` | 49 | 28–98 | µg sugar per worker per real day | derived | des | yes | Balance check value (step 5), not a sim input: the sim sums individual activity. Was 35. `tuning.colony.budget.avgMetabolismUgSugarPerRealDay`. |
| `cropCapacityUgSugar` | 150 | 75–300 | µg sugar equivalent | mailleux2000 | des | yes | Social stomach. Real crop load of a *L. niger* forager is a fraction of a microlitre (`mailleux2000` measured how load depends on drop size; figures not taken). A liquid load of 30–50 % of body mass (0.46–0.77 mg) at 20–35 % sugar is 90–270 µg sugar; 150 keeps the pre-revision ratio of crop to body mass (100 µg per 1.0 mg × 1.54), so starvation pace and trips per worker stay as tuned. Game-unit stock, not converted (ADR-001: stocks are balance targets). Was 100. |
| `reserveCapacityUgSugar` | 15 | 8–45 | µg sugar | — | des | no | Private reserve (stands for fat body and midgut). About 0.5 game day at rest. Was 10. |
| `reserveRefillThresholdFraction` | 0.5 | 0.3–0.8 | fraction of reserve | — | des | no | Below this the ant moves food from its own crop to its reserve. |
| `slowBelowReserveFraction` | 0.2 | 0.1–0.3 | fraction of reserve | — | des | no | With an empty crop and reserve below this, speed × 0.5 (spec: "the ant slows and dies"). |
| `starvationResistanceRealDays` | 7 | 3–14 | real days | — | des | yes | Unfed worker with water at 25 °C. Real-world reference for the field guide only; the game value follows from crop + reserve (section 9.3). |

### 1.4 Loads

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sugarLoadUgSugar` | 150 | 75–300 | µg sugar per trip | derived | des | no | A full crop. Equal to `cropCapacityUgSugar`. See section 5.2 for why this is not ×120. Was 100. |
| `preyLoadUgPrey` | 150 | 75–450 | µg dry prey per trip | — | des | yes | One small prey item or fragment, about 0.5 mg fresh (a small fly or a few springtails), roughly a third of the ant's own mass. Scaled with body mass (was 100 for a 1.0 mg worker), so prey trips per worker raised stay as tuned. |
| `soloCarryMaxFreshMassRatio` | 5 | 2–10 | × own fresh mass | — | des | yes | Replaces spec `carryFactor: 20` (C3). Above this, group retrieval or cutting (M3). |

---

## 2. Queen

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `queenBodyLengthMm` | 9 | 8–10 | mm | seifert2007 | Ln | yes | Dealate queen. |
| `queenFreshMassMg` | 12 | 8–20 | mg | — | des | yes | |
| `queenLifespanRealYears` | 20 | 15–29 | real years | kutter1969, holldobler1990, kramer2016, anage2017 | Ln | yes | Spec 15–25. A laboratory *L. niger* queen lived about 28¾ years (`kutter1969`, widely cited in `holldobler1990`); `kramer2016` and `anage2017` give a 28-year maximum. Field lifespan unknown and likely shorter. Life-history class: 20 years = 20 game years, longer than the 5–15-year mode, so "whole game" holds. |
| `queenMetabolismRestUgSugarPerRealDay` | 130 | 60–250 | µg sugar per real day | derived | des | yes | The 1 mg anchor rate × 12^0.75 = 20 × 6.45 = 129. Depends on queen mass only, so the worker-mass revision leaves it unchanged. Fed by workers; she does not forage. |
| `eggBaseRatePerRealDay` | 1 | 0.5–3 | eggs per real day | — | des | yes | Laying with no workers (founding queen). |
| `eggsPerWorkerPerRealDay` | 0.04 | 0.02–0.06 | eggs per worker per real day | derived | des | yes | Ergonomic coupling: laying grows with the number of workers that feed her. Calibrated so the colony reaches 1,000 workers in about 2 active seasons (section 4.1). |
| `eggMaxRatePerRealDay` | 100 | 50–300 | eggs per real day | — | des | yes | Mature-colony ceiling. Reasoning: a colony of about 10,000 workers that replaces its workforce once a year over about 150 laying days, plus brood losses, needs on the order of 70–150 eggs per day. Reached at 2,500 workers. |
| `queenProteinPerEggUgPrey` | 40 | 20–80 | µg dry prey per egg (real) | — | des | yes | Egg mass on the order of 0.01–0.02 mg; 2× for conversion losses. Life-history total, ×28/365 in game. |
| `queenLayingSatietyWindowGameDays` | 0.5 | 0.25–1 | game days | — | des | no | Laying rate × fraction of her protein and sugar need met over this trailing window. A protein cut drops laying within about one window. |
| `queenEggsPerLayingEventCount` | 1 | — | eggs | — | des | no | One egg entity per event; events spaced by the rate. |

Egg-laying rule (game):

```
eggsPerGameDay = min(eggMax, eggBase + eggsPerWorker × workers) × 365/28 × satiety
satiety        = min(1, protein received / protein needed, sugar received / sugar needed)   over the trailing window
```

What limits laying, in order: (1) number of workers feeding her (ergonomic coupling, real
colonies show it as the slow start of founding and early years, `oster1978`, `holldobler1990`);
(2) protein reaching her (a protein cut stops laying, the spec §13 emergence test); (3) the
ceiling. In real colonies season and temperature also limit laying (M3).

### 2.1 Claustral founding (M2, brief)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `naniticCountCount` | 10 | 5–15 | workers | spec §5 | gen | yes | First workers, smaller than normal workers. |
| `foundingToFirstWorkerRealDays` | 55 | 40–70 | real days | — | gen | yes | Sealed chamber, room temperature; first workers appear after about 6–8 weeks. Game: 4.2 game days. |
| `foundingQueenMassLossFraction` | 0.4 | 0.3–0.5 | fraction of fresh mass | holldobler1990 | gen | yes | Wing-muscle histolysis and fat body pay for the first brood; she does not feed. |
| `pleometrosisAllowed` | true | — | flag | sommer1995 | Ln | yes | Several *L. niger* queens may found together; after the first workers appear only one survives. Optional M2 feature. |

---

## 3. Brood

### 3.1 Durations and survival (25 °C)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `eggDurationRealDays` | 12 | 10–15 | real days | spec §13 | gen | yes | Kipyatkov and Lopatina published temperature-development data for *L. niger* (lead in bibliography); figures not recalled. |
| `larvaDurationRealDays` | 18 | 12–24 | real days | spec §13 | gen | yes | |
| `pupaDurationRealDays` | 18 | 10–21 | real days | spec §13 | gen | yes | In many ants the pupal stage is shorter than the larval stage; an alternative split with the same 48-day total is 12/22/14. Reviewer to choose. *L. niger* pupae are in cocoons. |
| `broodStageJitterFraction` | 0.1 | 0–0.2 | fraction (±, uniform) | — | des | no | Avoids synchronous cohorts. Widens the queen-removal tolerance (section 10). |
| `eggSurvivalFraction` | 0.9 | 0.7–0.95 | fraction | — | des | yes | Fed colony, good conditions. Losses include eggs eaten. |
| `larvaSurvivalFraction` | 0.9 | 0.7–0.95 | fraction | — | des | yes | |
| `pupaSurvivalFraction` | 0.98 | 0.9–1.0 | fraction | — | des | yes | |

### 3.2 Protein and sugar to raise one worker

Derivation: worker dry mass 0.46 mg; gross conversion of ingested dry prey into ant dry mass about
30 % (larval growth efficiency on animal food is commonly in the range 15–50 % in insects; design
estimate) → 0.46 / 0.3 = **1.54 mg dry prey per worker raised** (real). Rule of thumb: 1 mg of
dry prey per mg of worker fresh mass. Larvae also receive sugars; 0.5 mg per mg of worker fresh
mass (0.77 mg here) is a design placeholder.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `larvalConversionEfficiencyFraction` | 0.3 | 0.15–0.5 | fraction | — | gen | yes | Input to the derivation. |
| `proteinPerWorkerRaisedRealUgPrey` | 1540 | 770–3080 | µg dry prey per worker (real) | derived | des | yes | = spec §4 "1 protein unit". Life-history total: ×28/365 = 118.1 µg in game. Was 1,000 (76.7 in game). |
| `larvaSugarPerWorkerRaisedRealUgSugar` | 770 | 0–1540 | µg sugar per worker (real) | — | des | yes | ×28/365 = 59.1 µg in game. Was 500 (38.4). M1 may set 0 and fold brood carbohydrate into nurse metabolism. Larval progress is gated by protein only. |
| `larvaFeedPortionUgPrey` | 15 | 8–30 | µg dry prey per feeding | — | des | no | Game unit. One nurse feeding event. A larva needs about 8 feedings (118.1 / 15) over its 1.38 game days. Was 10. Sugar portion `larvaSugarPortionUgSugar` (tuning) 5 → 8 by the same factor. |
| `larvaFeedBoutS` | 10 | 5–30 | s | — | des | no | Behaviour class, 100 ticks. |
| `larvaStallLimitRealDays` | 3 | 1–10 | real days | — | des | yes | An unfed larva stops developing; after this long behind schedule it is a cannibalism candidate. Game 0.23 game days. Real larvae can survive much longer unfed; the short value makes famine visible. |

### 3.3 Feeding frequency and famine

- **Feeding frequency (design).** A larva signals hunger (spec brood-hunger pheromone, 1 min
  half-life) whenever its fed amount lags its development schedule by more than one portion.
  At M1 defaults each larva is fed about 6 times per game day (85.6 µg per game day / 15 µg).
  Real larvae are fed far more often; the game shows fewer, larger feedings.
- **Brood cannibalism in famine** (`holldobler1990`, general ant literature; `verify` for
  *L. niger*). When the nest protein store is empty and larvae are stalled, nurses eat brood in
  this order: eggs, then the youngest larvae. Each eaten item returns
  `cannibalismRecoveryFraction` of the protein invested so far.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cannibalismRecoveryFraction` | 0.5 | 0.3–0.8 | fraction of invested protein | — | des | no | |
| `cannibalismOrder` | `egg,larvaYoung,larvaOld` | — | list | holldobler1990 | gen | yes | Pupae are not eaten in M1. |
| `cannibalismStartStoreUgPrey` | 0 | — | µg | — | des | no | Starts only when the protein store is empty and at least one larva is stalled. |

---

## 4. Colony growth and division of labour

### 4.1 Worker counts by year (real colonies)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `workersEndYear1Count` | 10 | 5–20 | workers | — | gen | yes | Founded in July–August, overwinters with nanitics and some brood. |
| `workersEndYear2Count` | 150 | 50–300 | workers | — | gen | yes | |
| `workersEndYear3Count` | 1000 | 500–2000 | workers | — | gen | yes | |
| `workersMatureCount` | 5000 | 2000–10000 | workers | seifert2017, bwars2026a | Ln | yes | Mean nest population 5,000 (`seifert2017` Table 3); "several hundred to about 10,000" (`bwars2026a`). Was 8,000 (`gen`). The year figures above are typical of keeping reports and general accounts, not of a study I can cite. |
| `cooperativeForagingFromWorkersCount` | 75 | 50–150 | workers | kramer2016 | Ln | yes | Colonies switch from individual to cooperative foraging at about this size (`kramer2016`, citing Mailleux et al. 2003). Balance target B11 (section 10). |
| `sexualProductionMinWorkersCount` | 2000 | 1000–5000 | workers | spec §5 | des | yes | |

**Ergonomic growth curve for M1.** Colony growth follows the founding → ergonomic → reproductive
sequence (`oster1978`). With the queen rule of section 2 and the brood values of section 3, a
cohort model (queen + 10 workers + 10 eggs, 10 larvae, 5 pupae at start; 20 % of workers
foraging at `foragerHazardPerRealDay` 0.02; no winter) gives:

| Workers reached | Real active days | Game days | Minutes at 1× / 3× / 10× | Eggs per real day at that point | Brood : worker |
| --- | --- | --- | --- | --- | --- |
| 10 (start) | 0 | 0 | 0 | 1.4 | 2.5 |
| 100 | 107 | 8.2 | 99 / 33 / 10 | 5 | 1.6 |
| 300 | 179 | 13.8 | 165 / 55 / 17 | 13 | 1.4 |
| 1,000 | 267 | 20.5 | 246 / 82 / 25 | 41 | 1.3 |
| 2,000 | 320 | 24.5 | 294 / 98 / 29 | 81 | 1.3 |

267 active days ≈ two summers, which matches the year-1 → year-3 progression above. The model
is exponential with a brood delay: per real day r ≈ 0.014 at the 100–1,000 stage, per game day
≈ 0.19, doubling every 3.7 game days. Sensitivity (game days to 1,000): no forager mortality 18.0;
`foragerHazardPerRealDay` 0.05: 25.5; brood times −20 %: 18.2; +20 %: 22.3; `eggsPerWorker`
0.03: 23.5; 0.05: 18.6.

### 4.2 Activity and polyethism

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `idleShareTargetFraction` | 0.38 | 0.30–0.45 | fraction of workers | charbonneau2015, charbonneau2017 | gen | yes | Emergent, not a parameter: a balance target (section 10). |
| `callowRealDays` | 5 | 2–10 | real days | — | gen | yes | Newly eclosed, pale workers; stay with the brood and take no outside task. |
| `nurseBiasEndRealDays` | 30 | 14–60 | real days | robinson1992, mersch2013 | gen | yes | Age up to which nursing and queen care have the lowest thresholds (C1). |
| `forageBiasStartRealDays` | 60 | 30–120 | real days | robinson1992, mersch2013 | gen | yes | Age from which foraging and scouting have the lowest thresholds. In between: digging, storage, undertaking, guarding. *L. niger*-specific ages not known to me. |
| `foragerShareTargetFraction` | 0.22 | 0.15–0.30 | fraction of workers outside or on forage task | derived | des | yes | Section 5.3: 23 % at 1,000 workers, more in small colonies. |

Age-band check at the M1 growth rate (r ≈ 0.014 per real day): share of workers older than 30
days ≈ 65 %, older than 60 days ≈ 42 %, older than 300 days < 1 %. The 60-day forager band leaves
enough eligible foragers for the 22 % target with idle reserve; the spec's 300-day band does not.

---

## 5. Foraging economics

### 5.1 Trip rate at M1 geometry

Default M1 scenario: sources 60–150 cm from the entrance. A trip is 2 × 100 cm at 3 cm/s × 1.4
path tortuosity ≈ 95 s, plus 30 s at the source (drinking or seizing prey, design), plus about
60 s unloading in the nest, plus search losses: **about 200 s per trip → 3.5 trips per forager
per game day** (720 s, no night in M1).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sourceFeedS` | 30 | 10–120 | s | — | des | yes | Time to fill the crop at a sugar source or seize a prey item. |
| `tripsPerForagerPerGameDay` | 3.5 | 2–6 | trips | derived | des | no | Balance check value; follows from geometry and speed. |

### 5.2 The ×120 question: why the default load is the real load

ADR-001 keeps per-second energetics at real ratios by applying ×120 to all energy flows,
including "the energy value of a carried load". Applied literally, a sugar trip would carry
120 × 150 µg = **18 mg of sugar, about 12 times the ant's own body mass**. A 1,000-worker colony
needs about 71 mg of sugar per game day (5.3), i.e. **4 such trips per game day**: one forager
could feed the colony, and traffic would be far too thin to form or hold a trail.

Where the factor really goes: a real colony needs per real day what the game colony needs per
game day (daily-rate class). With the numbers above a real colony could meet its metabolic need
with about 2 full crop loads per forager per real day. Real foragers make more trips than that
but spend most of the day resting, waiting at aphid colonies, or carrying partial loads. Game
foragers work nonstop at real speed. **The 120:1 compression is absorbed by forager duty cycle,
not by the size of the load.** With real-sized loads and continuous trips, a 22 % forager share
meets demand (5.3).

Recommendation for ADR-008:

1. `sugarLoadUgSugar` and `preyLoadUgPrey` are tuning values set by the balance pass, bounded by
   1× and 120× the real load. Default 1× (150 µg each).
2. Define the implied multiplier `k = game load / real load` and report it in balance runs. It is
   1 at M1 trip lengths. It must rise where trips get long: a source 5 m away (M3 aphids on a
   rose bed) is about 11 minutes each way at 3 cm/s, under one trip per game day, so `k` ≈ 5–10
   there. If balance needs `k` > 2 for some source type, give that source type its own load value
   rather than raising all loads.
3. Metabolism stays exactly as ADR-001: per real day = per game day.

The compression the player does see is the **life-history** one, in protein: a game worker costs
118.1 µg of dry prey (1.54 mg × 28/365), so **one prey item (150 µg) raises about one worker**
(1.3), where a real colony needs about ten such items per worker.

How to present it:

- Inspect panel: crop fill as a fraction of capacity (a bar), not in µg. Prey item size as a
  silhouette, not in mg.
- Field guide (section 11, "brood feeding"): one sentence states the real figure: "In a real
  colony a worker is raised from roughly ten small prey items; the game compresses a colony's
  life, so here one item goes a long way."
- Only if a source type needs `k` > 2: the inspect text for that source says "a trip here
  stands for about k real trips".

### 5.3 Daily food flow (default M1 scenario)

From the cohort model of 4.1 at the moment each size is reached. Sugar = workers × 49 µg + queen
130 µg + larvae × 42.8 µg. Protein = larvae × 85.6 µg + eggs × 3.07 µg. All per game day, in game
units (= the real colony's needs per real day, by ADR-001). Revised 2026-11-28 (loads 150 µg).

| Colony | Larvae | Eggs laid per game day | Workers eclosing per game day | Sugar per game day | Dry prey per game day | Sugar trips | Prey trips | Foragers needed (3.5 trips each) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 workers | 10 | 18 | 4 | 1.05 mg | 0.91 mg | 7 | 6 | 3.7 (37 %) |
| 100 workers | 62 | 65 | 27 | 7.68 mg | 5.50 mg | 51 | 37 | 25.1 (25 %) |
| 1,000 workers | 506 | 534 | 226 | 70.8 mg | 44.9 mg | 472 | 300 | 220.4 (22 %) |

Before the revision (1.0 mg worker, 100 µg loads) the 1,000-worker row was 49.2 mg sugar, 29.8 mg
prey, 492 + 298 trips, 23 %: scaling loads and stocks with body mass keeps the forager share
within one point, while metabolism (mass^0.75) grows a little less than loads (mass^1).

**Carbohydrate : protein.** Sugar : dry prey is 1.15–1.6 by mass during growth; with dry prey
about 60 % protein, protein : carbohydrate is **about 1 : 2.6** at 1,000 workers. A non-growing
colony is more carbohydrate-biased (brood demand falls). Colonies regulate intake toward a
target ratio and suffer from excess protein (`dussutour2009`, `cook2010`, review `csata2019`);
I do not recall a measured target for *Lasius*, so the target is the emergent demand ratio, not a
fixed constant.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `intakeTargetProteinToCarbRatio` | 0.38 | 0.15–0.5 | protein mass / carbohydrate mass | dussutour2009, csata2019 | des | yes | 1 : 2.6 during growth (was 0.36 before the revision). Used only as a balance check: foragers choose by the two deficit stimuli (section 8), not by this constant. |
| `dryPreyProteinFraction` | 0.6 | 0.5–0.7 | fraction | — | gen | yes | |

**Default M1 scenario supply** (renewable sources, so the growth test is not limited by finite
piles; revised 2026-11-28 by × 1.5 with the per-capita demand): 3 sugar sources renewing
37.5 mg sugar per game day each (stock cap 75 mg each, about 1.6× demand at 1,000 workers in
total) and 3 prey patches producing 22.5 mg dry prey per game day each (150 items of 150 µg;
cap 45 mg). Before the revision: 25 mg (cap 50) and 15 mg (cap 30). The colony becomes food-limited at about 1,500–2,000 workers, which gives
a natural plateau above the 1,000 exit target. A `lean` variant at one third of this supply
should plateau at 400–700 workers.

---

## 6. Trophallaxis

Qualitative facts: formicine ants such as *Lasius* hold liquid food in the crop and pass it mouth
to mouth; a valve (proventriculus) keeps the crop contents from passing into the midgut, so the
crop works as a social stomach (`holldobler1990`, `wilson1971`). Experiments with labelled food
showed liquid food from a few foragers spreading to a large part of the colony (`wilson1957`;
with individual tracking in *Camponotus*, `greenwald2015`). I do not recall spread times that I
would put in a table.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `trophallaxisBoutS` | 10 | 5–60 | s | — | des | yes | Behaviour class, 100 ticks. Real bouts last from seconds to over a minute. |
| `trophallaxisTransferFraction` | 0.5 | 0.25–0.75 | fraction of the fill difference | — | des | no | Donor gives `fraction × (donorFill − receiverFill) / 2` of capacity, so 0.5 closes half the gap. |
| `trophallaxisSolicitBelowFillFraction` | 0.3 | 0.1–0.5 | crop fill | — | des | no | A worker asks for food below this fill. |
| `trophallaxisOfferAboveFillFraction` | 0.6 | 0.4–0.9 | crop fill | — | des | no | A worker offers food above this fill (returning foragers are above it). |
| `trophallaxisMinTransferUgSugar` | 2 | 1–5 | µg | — | des | no | Skip tiny transfers. |

Balance target (section 10): after a pulse of food from foragers, at least 50 % of nest workers
have received some of it within 0.25 game days and 80 % within 1 game day. Reasoning: real spread
to much of a colony happens within a day; mapped by day fraction.

---

## 7. Death and hygiene

- **Death cue.** A dead ant is not removed at once. Classic work on harvester ants
  (`wilson1958`) showed that decomposition products, oleic acid in particular, trigger corpse
  removal: even live ants daubed with oleic acid were carried out. Later work on Argentine ants
  (`choe2009`) showed that live ants carry chemicals that inhibit necrophoresis and that these
  fade within about an hour after death. Real delays therefore range from under an hour to a day
  or two depending on species; the value for *L. niger* is unknown to me.
- **Corpse removal.** Undertakers pick up the corpse (about 1 mg, within solo carrying range) and
  carry it out of the nest. Spec death cue does not decay; it is removed with the corpse.
- **Midden.** Ants deposit corpses and refuse away from brood and food, often in piles outside
  the nest (`holldobler1990`; waste workers kept apart in *Atta*, `hart2002`). For *Lasius*,
  refuse outside near the entrance is the design default.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `deathCueDelaySec` | 60 | 20–180 | sim seconds (not converted) | wilson1958, choe2009 | des | yes | Real: about 1 h to 2 days. Game value chosen so the delay is visible and short (C5). |
| `deathCueStrengthUnits` | 1 | — | field units | — | des | no | Point source, `decays: false` (ADR-001 point 4). |
| `undertakerPickupS` | 3 | 1–10 | s | — | des | no | Behaviour class. |
| `middenMinDistanceFromEntranceCm` | 30 | 10–100 | cm | — | des | yes | Drop point: first spot at least this far from the entrance with no brood or food chamber nearby. M1 nest is one flat chamber, so the midden is outside. |
| `corpseDecayToGoneGameDays` | 2 | 1–5 | game days | — | des | no | A corpse left in place disappears after this; in M2 it raises infection risk while present. |
| `deathCauseList` | `age,starvation,outside,cannibalised,removed` | — | list | — | des | no | Causes for the colony panel. `outside` = forager hazard in M1. |

---

## 8. Task allocation (all design estimates)

Model: fixed response thresholds with age bias (`bonabeau1996`, `theraulaz1998`; overview
`gordon1996`, `robinson1992`). Probability that an idle ant takes task *t* at an evaluation:

```
P(t) = s_t^2 / (s_t^2 + θ_t^2)          s_t, θ_t on the 0–255 scale (Q8)
θ_t  = base_t + individual_t + age_t(age) + policy_t
```

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `thresholdBaseQ8` | 128 | 96–160 | Q8 | bonabeau1996 | des | no | Same base for all 8 tasks; stimuli are scaled to it. |
| `thresholdExponentCount` | 2 | 2–4 | — | bonabeau1996 | gen | no | Classic choice n = 2. |
| `thresholdIndividualSpreadQ8` | 32 | 16–48 | Q8, ± uniform, fixed per ant | theraulaz1998 | des | no | Fixed per ant at eclosion (from RNG). Spread drives idle share and specialisation. |
| `thresholdAgeBiasQ8` | 48 | 24–64 | Q8 | — | des | no | Nurse/queen tasks: −48 up to `nurseBiasEnd`, ramping linearly to +48 at `forageBiasStart`; forage/scout the mirror image; middle tasks (dig, store, undertake, guard) −24 between the two ages, +24 outside. Callows: all tasks except nursing +96. |
| `taskEvaluationPeriodTicks` | 10 | — | ticks | spec §13 | des | no | Staggered per ant. |
| `taskQuitProbPerEvaluation` | 0.008 | 0.004–0.02 | probability | — | des | no | Mean in-nest bout about 125 s. |
| `forageQuitProbPerTrip` | 0.1 | 0.05–0.3 | probability | — | des | no | Checked on return; foragers also quit when their task stimulus is below threshold. |
| `policyTaskBiasMaxShiftQ8` | 40 | 24–64 | Q8 | — | des | no | Slider −1…+1 shifts θ by ∓40. At s = 128 the response moves from 0.50 to 0.68 (slider +1, θ = 88) or 0.37 (slider −1, θ = 168). |
| `policyRampGameDays` | 1 | 0.5–3.7 | game days (time constant) | — | des | no | Task-bias changes reach thresholds by exponential approach. Spec asks for "a brood cycle" (3.7 game days, 44 min at 1×); 1 game day is recommended for feedback. Owner question. Caste-ratio sliders act only on newly laid eggs, so they lag by a brood cycle naturally. |

Policy effect sizes (exact, at s = 128): θ = 88 → P = 0.68; θ = 108 → 0.58; θ = 128 → 0.50;
θ = 148 → 0.43; θ = 168 → 0.37. So a full slider swing changes the response to a balanced
stimulus by +0.18 / −0.13, and the share of the workforce on that task by roughly a third
(design target; the balance pass measures the real effect).

**Stimuli (no global counters; per chamber or local samples).**

| Task | Stimulus (Q8) | Source of the signal |
| --- | --- | --- |
| Nurse (feed larvae) | brood-hunger field at the ant's position | larvae deposit it when behind schedule |
| Queen care | queen satiety deficit, near the queen | queen |
| Forage sugar | 255 × max(0, 1 − mean crop fill of the last 8 contacts / 0.6) | trophallaxis contacts |
| Forage protein | 255 × min(1, stalled-larva count near the store / (store µg / 100 + 1)) | per-chamber stimulus map |
| Scout | low constant (16) plus the share of forage stimulus not met | — |
| Dig, guard | M2, M4 (stimulus 0 in M1) | — |
| Undertake | death-cue field | corpses |
| Store/handle food | food items on the chamber floor | chamber |

The two forage stimuli implement two-nutrient regulation: a sugar shortage shows up as empty
crops at contacts, a protein shortage as stalled larvae, and foragers switch to the nutrient
in deficit (`portha2002` showed that *L. niger* trail laying depends on food type and colony
needs; `dussutour2009`).

---

## 9. Game-time conversion (ADR-001, default 28-day year)

### 9.1 Formulas (applied once, at load)

```
Behaviour  (…S):          ticks = round(s × 10)                          (1 sim s = 1 real s)
Life history (…RealDays): ticks = round(d × 28 × 7200 / 365)             game days = d × 28/365 = d × 0.076712
Life-history totals:      game amount = real total × 28/365              (brood cost per individual)
Life-history rates:       per game day = per real day × 365/28 = × 13.0357   (egg laying, hazards)
Daily rates (energy):     per game day = per real day;  per tick = per game day / 7200
Stocks (crop, reserve):   game units as given (balance targets, not converted)
Design sim values (…Sec, …GameDays, …Ticks): not converted
```

Life-history rates scale up because a life-history duration scales down: a rate per real day
that keeps its ratio to stage durations must be ×365/28 per game day. Daily energy rates are
not scaled (ADR-001 "Daily rate"). Hazards are applied per tick as `p = rate / 7200` (all rates
here are small enough that the linear form differs from `1 − e^(−rate/7200)` by less than 10⁻⁸).

### 9.2 Durations

| Parameter | Real | Class | Game days | Ticks | Minutes at 1× |
| --- | --- | --- | --- | --- | --- |
| `eggDurationRealDays` | 12 d (10–15) | life history | 0.921 (0.767–1.151) | 6,628 (5,523–8,285) | 11.0 |
| `larvaDurationRealDays` | 18 d (12–24) | life history | 1.381 (0.921–1.841) | 9,942 (6,628–13,256) | 16.6 |
| `pupaDurationRealDays` | 18 d (10–21) | life history | 1.381 (0.767–1.611) | 9,942 (5,523–11,599) | 16.6 |
| egg → adult total | 48 d | life history | 3.682 | 26,512 | 44.2 |
| `workerLifespanPotentialRealDays` | 434 d (304–564 with jitter) | life history | 33.29 (23.3–43.3) | 239,711 (167,797–311,624) | 400 |
| lab maximum worker (reference) | 1,129 d | life history | 86.6 | 623,579 | 1,039 |
| `callowRealDays` | 5 d | life history | 0.384 | 2,762 | 4.6 |
| `nurseBiasEndRealDays` | 30 d (14–60) | life history | 2.301 | 16,570 | 27.6 |
| `forageBiasStartRealDays` | 60 d (30–120) | life history | 4.603 | 33,140 | 55.2 |
| `larvaStallLimitRealDays` | 3 d | life history | 0.230 | 1,657 | 2.8 |
| `queenLifespanRealYears` | 20 y (7,300 d) | life history | 560 (20 game years) | 4,032,000 | — |
| lab record queen | 28¾ y (10,592 d) | life history | 812.5 (29 game years) | 5,850,266 | — |
| `foundingToFirstWorkerRealDays` (M2) | 55 d | life history | 4.219 | 30,378 | 50.6 |
| `starvationResistanceRealDays` (reference) | 7 d | life history if mapped | 0.537 | 3,866 | 6.4 |
| `trophallaxisBoutS` | 10 s | behaviour | — | 100 | — |
| `larvaFeedBoutS` | 10 s | behaviour | — | 100 | — |
| `sourceFeedS` | 30 s | behaviour | — | 300 | — |
| `undertakerPickupS` | 3 s | behaviour | — | 30 | — |
| `deathCueDelaySec` | (1 h–2 d real) | design, sim s | — | 600 | 1.0 |
| `queenLayingSatietyWindowGameDays` | — | design | 0.5 | 3,600 | 6.0 |
| `policyRampGameDays` | — | design | 1.0 | 7,200 | 12.0 |
| `corpseDecayToGoneGameDays` | — | design | 2.0 | 14,400 | 24.0 |

### 9.3 Rates and amounts

| Parameter | Real | Class | Per game day | Per tick |
| --- | --- | --- | --- | --- |
| `metabolismRestUgSugarPerRealDay` | 28 µg/d | daily rate | 28 µg | 0.003889 µg (38.9 ng per 10-tick physiology visit; `restQ8` = 996) |
| colony-average worker need | 49 µg/d | daily rate | 49 µg | 0.006806 µg |
| `queenMetabolismRestUgSugarPerRealDay` | 130 µg/d | daily rate | 130 µg | 0.01806 µg |
| larva protein intake | 1,540 µg over 18 d = 85.6 µg/d | daily rate | 85.6 µg | 0.01188 µg |
| larva sugar intake | 770 µg over 18 d = 42.8 µg/d | daily rate | 42.8 µg | 0.00594 µg |
| `proteinPerWorkerRaisedRealUgPrey` | 1,540 µg (total) | life-history total | 118.1 µg per worker (118,137 ng) | — |
| `larvaSugarPerWorkerRaisedRealUgSugar` | 770 µg (total) | life-history total | 59.1 µg per worker (59,068 ng) | — |
| `queenProteinPerEggUgPrey` | 40 µg (total) | life-history total | 3.07 µg per egg | — |
| `eggBaseRatePerRealDay` | 1 /d | life-history rate | 13.04 eggs | 0.001811 |
| `eggsPerWorkerPerRealDay` | 0.04 /worker/d | life-history rate | 0.5214 per worker | 7.242 × 10⁻⁵ per worker |
| `eggMaxRatePerRealDay` | 100 /d | life-history rate | 1,303.6 eggs | 0.1811 |
| `foragerHazardPerRealDay` | 0.02 /d | life-history rate | 0.2607 (77 % of foragers survive a game day) | 3.621 × 10⁻⁵ |
| `cropCapacityUgSugar` | ~90–270 µg real | stock | 150 µg | — |
| `reserveCapacityUgSugar` | — | stock | 15 µg | — |
| `sugarLoadUgSugar` | ~150 µg real | load (k = 1) | 150 µg per trip | — |
| `preyLoadUgPrey` | ~150 µg real | load (k = 1) | 150 µg per trip | — |

**Starvation in game time.** Because stocks are not converted and daily rates are not scaled,
starvation runs in game days at the real-day pace: a resting worker with a full crop lasts
(150 + 15) / 28 = 5.9 game days; with an empty crop 0.54 game days; a forager walking with an
empty crop (×3) about 0.18 game days (2 min at 1×). A full life-history mapping of the real 7-day
resistance would be 0.54 game days for a full ant. The colony-level outcome (section 10: first
deaths 0.5–2.5 game days after a sugar cut) sits between the two and is the deliberate target:
fast enough to see in one session, slow enough that a player can react. Biologically, a colony
cut off from all carbohydrate starves within days to weeks; in the game it takes 2–8 game days
(30–100 minutes at 1×).

---

## 10. M1 balance targets (headless tests)

Default setup: scenario `m1-colony` (queen, 10 workers, 10 eggs, 10 larvae, 5 pupae with ages
spread evenly; rich supply of 5.3; 25 °C; no night; default data). Measure over at least 20
seeds; a target passes when the seed median is inside the band and at least 18 of 20 seeds are
inside the wide band.

| # | Target | Value | Band (median) | Wide band (18/20 seeds) |
| --- | --- | --- | --- | --- |
| B1 | Game days to 100 workers | 8.2 | 6.5–10.5 | 5.5–12 |
| B2 | Game days to 1,000 workers | 20.5 | 17–25 | 15–28 |
| B3 | Doubling time between 100 and 1,000 workers | 3.7 gd | 3.0–4.6 | 2.6–5.5 |
| B4 | Idle share in a fed colony (≥ 300 workers, 1-gd window) | 0.38 | 0.30–0.45 | 0.25–0.50 |
| B5 | Forager share at 1,000 workers | 0.23 | 0.15–0.30 | 0.12–0.35 |
| B6 | Brood : worker at 1,000 workers | 1.3 | 1.0–1.6 | 0.8–1.9 |
| B7 | Egg : larva : pupa shares at 1,000 | 0.34 : 0.38 : 0.27 | each ±0.06 | each ±0.10 |
| B8 | Sugar : dry-prey intake at 1,000 workers | 1.58 | 1.2–2.2 | 1.0–2.8 |
| B9 | Trophallaxis spread (marked pulse): share of nest workers reached | 0.25 gd: ≥ 50 %; 1 gd: ≥ 80 % | as stated | 0.25 gd: ≥ 40 %; 1 gd: ≥ 70 % |
| B10 | Plateau with rich supply (revised supply, section 5.3) | 1,500–2,000 workers | 1,300–2,300 | 1,100–2,600 |
| B11 | Workers when the first stable trail forms (≥ 10 ants on one trail for 0.25 game days) | 75 | 40–150 | 25–200 |

Cut tests, all started at the moment the colony reaches 1,000 workers (time *t* in game days
after the cut):

| # | Intervention | Expected | Band |
| --- | --- | --- | --- |
| S1 | **Sugar cut** (all sugar sources emptied, no renewal) | First starvation death | t = 0.5–2.5 |
| S2 | Sugar cut | Starvation deaths among foragers / outside workers in the first 2 gd after the first death | ≥ 50 % of starvation deaths (spec: "loses foragers mid-trail") |
| S3 | Sugar cut | Workers alive | ≤ 50 % by t = 5; ≤ 10 % by t = 9 |
| S4 | Sugar cut | Brood continues: eclosions in t = 0–2 | ≥ 70 % of the pre-cut rate |
| P1 | **Protein cut** (prey removed, nest protein store emptied) | Queen laying rate | ≤ 20 % of pre-cut within t = 1 |
| P2 | Protein cut | Eclosions | < 10 % of pre-cut rate by t = 3; ≤ 2 % after t = 4.5 |
| P3 | Protein cut | Brood count | −50 % or more by t = 2 (eggs and young larvae cannibalised) |
| P4 | Protein cut | Workforce survives | starvation deaths < 1 % of workers over t = 0–5; worker count within ±10 % of the background-mortality expectation |
| Q1 | **Queen removed** | New eggs | zero from t = 0 |
| Q2 | Queen removed | Last eclosion | t ≤ 3.68 × (1 + jitter) = 4.05 with 10 % stage jitter; zero eclosions after t = 4.1 |
| Q3 | Queen removed | Workers alive at t = 10 | 50–80 % of the peak (background forager hazard only) |
| Q4 | Queen removed | Orphan state | queen-signal-absent flag set by t = 0.5 (5-min half-life, spec §5) |

**Session-length tension and recommendation.** Spec §1 wants a session of 20–60 minutes and a
full colony life of 8–15 hours; a game year is 5.6 h at 1×. With these numbers:

- Growth from 10 to 1,000 takes 20.5 game days: 4.1 h at 1×, **82 min at 3×, 25 min at 10×**. In a
  30-minute session at 3× (7.5 game days) the colony grows from 10 to about 80; at 10× (25 game
  days) it passes 1,500. A colony visibly grows in one session at 3× (doubling every 15 minutes)
  and reaches the 1,000 milestone in one session at 10×. This meets the brief without any
  non-biological boost.
- Recommended defaults: `eggsPerWorkerPerRealDay` 0.04, brood 12/18/18, forager hazard 0.02,
  start with brood in the nest (first eclosion within the first game day). Offer a "nest of 100"
  start for demos rather than speeding growth.
- Watch for M3: the game year has 21 non-winter game days, while a real *L. niger* active season
  of about 150 days maps to 11.5 game days. Without temperature slowing activity in spring and
  autumn, game colonies would grow about 1.8× faster per calendar year than real ones. The Q10
  curve in M3.1 should bring the effective active season back toward 12–15 game days.

### 10.1 What the player experiences (first 20–60 minutes), added 2026-11-28

Worker counts from the cohort model of 4.1 (the revision does not change it: growth follows the
egg rule, and worker deaths of age start only after about 300 real days).

- **At 3× (one game day = 4 minutes).** Minute 10: about 20 workers; minute 20: about 45; minute
  30: about 85. Foraging starts ant by ant; the first trail that holds appears at about 75
  workers (B11, `kramer2016`), around minute 28. By minute 60 (15 game days): about 380 workers,
  three or four trails, the first protein shortages if the player neglects prey.
- **At 10× (one game day = 72 s).** 500 workers at minute 20, the 1,000 milestone at minute 25,
  the plateau of 1,500–2,000 by minute 30. The second half of the session is a steady economy:
  the player tunes the sugar/prey balance and watches cut tests play out.
- **The distinctive test** is the two-nutrient economy itself: S1–S4 (sugar cut kills foragers
  first) against P1–P4 (protein cut stops brood, spares workers). *L. niger* is the reference
  the other two MVP species are compared with (`species-linepithema-humile.md` §7,
  `species-messor-structor.md` §7).

---

## 11. Field-guide seeds

Plain English, factual, ready for i18n. Message keys follow `guide.behaviour.<id>.title` and
`guide.behaviour.<id>.body`. Entries with `verify` contain a claim that must pass review before
release.

| id | Title | Body | Sources | Unlock event (M1) | verify |
| --- | --- | --- | --- | --- | --- |
| `trophallaxis` | Sharing food mouth to mouth | Ants pass liquid food from mouth to mouth, a behaviour called trophallaxis. A forager returning with sugar shares it with nestmates, who share it again, so food from a few foragers reaches much of the colony. Studies that followed labelled food through ant colonies showed this spread directly. | holldobler1990, wilson1957, greenwald2015 | first transfer seen | no |
| `socialStomach` | The social stomach | Behind an ant's mouth sits the crop, a stretchy sac that holds food for sharing. A valve keeps most of it out of the ant's own gut, so the crop works as a stomach for the whole colony. When the colony runs short, the crops of all its workers empty together. | holldobler1990, wilson1971 | inspect a worker with a full crop | no |
| `temporalPolyethism` | Jobs change with age | Young workers usually stay deep in the nest caring for eggs and larvae; older workers take outside jobs such as foraging. The most dangerous work goes to the ants with the least life left. The schedule bends to need: when foragers are lost, younger workers start foraging early. | holldobler1990, robinson1992, mersch2013 | first worker changes from nursing to foraging | no |
| `idleReserve` | The idle reserve | At any moment a large share of the workers in an ant colony are doing nothing visible. These resting ants are a reserve: when food is found or the nest is damaged, they can be recruited at once. In experiments, inactive workers replaced active workers that were removed. | charbonneau2015, charbonneau2017 | idle share above 30 % for one game day | no |
| `responseThresholds` | Work without a boss | No ant gives orders. Each worker responds to a need, such as hungry larvae or an empty crop, when the signal is stronger than its own threshold, and thresholds differ between ants. Biologists use this response-threshold model to explain how colonies divide work among thousands of workers. | bonabeau1996, theraulaz1998, gordon1996 | open the task overlay | no |
| `broodStages` | Egg, larva, pupa | Ants go through complete metamorphosis: egg, larva, pupa, adult. In the black garden ant the pupa is wrapped in a silk cocoon, and the whole path from egg to worker takes about six to eight weeks in summer warmth. Warmer brood develops faster, which is why workers carry brood to warm chambers. | holldobler1990, seifert2007 | first eclosion | yes |
| `broodFeeding` | Larvae need protein | Adult workers live mostly on sugars, such as aphid honeydew, but larvae need protein to grow. Foragers bring in insect prey, and nurses feed the larvae piece by piece. In a real colony a worker is raised from roughly ten small prey items; the game compresses a colony's life, so here one item goes a long way. | holldobler1990, dussutour2009 | first larva fed | yes |
| `twoNutrients` | Balancing protein and sugar | A colony needs carbohydrate for its workers and protein for its brood, and it adjusts what its foragers collect to what it lacks. In laboratory experiments, ant colonies given a choice of foods collected them in a fairly steady ratio, and diets too rich in protein shortened workers' lives. | dussutour2009, cook2010, csata2019 | foragers switch nutrient after a deficit | yes |
| `queenEggLayer` | The queen lays, she does not rule | The queen of the black garden ant is the colony's only egg layer, but she gives no orders. Workers feed her, and how many eggs she lays depends on how well she is fed. One black garden ant queen kept in a laboratory lived almost 29 years, among the longest lifespans known for any insect. | holldobler1990, kutter1969, kramer2016 | inspect the queen | yes |
| `ergonomicGrowth` | Slow start, fast growth | A young colony spends almost everything on new workers. Each new worker helps feed the queen and the brood, so growth speeds up as the colony grows: a black garden ant colony may have a dozen workers after its first summer and a thousand or more two summers later. Only large colonies raise new queens and males. | oster1978, holldobler1990 | colony reaches 100 workers | yes |
| `foragerDanger` | Foraging is dangerous | Outside the nest, foragers meet predators, weather and accidents, and most workers die out there rather than of old age. In studies of desert ants, foragers survived only days to a few weeks once they began foraging. | schmidhempel1984, holldobler1990 | first `outside` death | yes |
| `necrophoresis` | Undertakers | Ants carry their dead out of the nest, a behaviour called necrophoresis. A dead ant is not recognised at once: in classic experiments with harvester ants, the trigger was a chemical released as the body decomposes, oleic acid, and even living ants daubed with it were carried out. In Argentine ants, living ants carry chemicals that block the response, and these fade within about an hour after death. | wilson1958, choe2009 | first corpse removed | yes |
| `midden` | The colony rubbish heap | Ants keep their dead and their waste away from the brood and the food. Many species pile refuse in a midden outside the nest or in a separate chamber, which lowers the risk of disease. | holldobler1990, hart2002 | first corpse dropped at the midden | no |
| `broodCannibalism` | Eating the brood in hard times | When protein runs out, workers eat eggs and young larvae and recover part of the protein for the queen and the older larvae. This saves the colony but sets its growth back by weeks. | holldobler1990 | first brood item cannibalised | yes |
| `orphanColony` | A colony without a queen | Without its queen, a colony lays no new worker eggs. The brood already in the nest still hatches, and then the colony slowly shrinks as its workers die. In many ants, including the genus Lasius, workers of an orphaned colony can lay unfertilised eggs that develop into males. | holldobler1990 | queen removed or dead | yes |
| `trailRecruitment` | Following the trail | A black garden ant that finds good food lays a scent trail on its way home, and nestmates follow it out. Ants lay more trail to richer food, so a colony offered two food sources usually ends up concentrating on the better one. | beckers1990, beckers1993 | first trail with 10 ants on it | no |

---

## 12. Open questions

### 12.1 For the owner (and the architect)

1. **Per-trip load (C2).** Adopt `k` = 1 (real-sized loads) for M1 instead of ADR-001's ×120 on
   loads? ADR-008 should state it. If the answer is ×120, foraging traffic for 1,000 workers
   drops to about 4 trips per game day and the trail mechanics of M0 no longer show.
2. **Starvation pace (9.3).** Accept colony starvation over 2–8 game days after a sugar cut
   (stocks in game units, daily rates unscaled), rather than the life-history-consistent 0.5 game
   days per individual?
3. **Policy ramp.** 1 game day (12 min at 1×) instead of the spec's "a brood cycle" (44 min at 1×)
   for task-bias sliders. Caste-ratio sliders keep the natural brood-cycle delay.
4. **Death-cue delay (C5).** A design value of 60 sim seconds instead of a converted real delay.
5. **Brood as entities.** Brood : worker is about 1.3 in a growing colony, so 1,000 workers come
   with about 1,300 brood items and a mature 10,000-worker colony with many thousands. ADR-008
   should decide whether eggs and young larvae are individual entities or cohorts per chamber
   (the 20,000-ant budget counts adults only).
6. **M1 start.** Scenario starts with queen + 10 workers + 25 brood items, so the first eclosion
   falls in the first game day. A "nest of 100" start for demos.
7. **Forager hazard in M1.** Keep the abstract 0.02-per-real-day outside mortality until M3
   predators exist, or set it to 0 (growth to 1,000 then takes 18 game days, and nothing dies
   outside)?
8. **Larval sugar.** Keep `larvaSugarPerWorkerRaisedRealUgSugar` = 500 or set 0 for M1 simplicity.
9. **Active season length (M3).** Accept that game years have about 1.8× the real active growing
   time unless the M3 temperature curve slows spring and autumn.

### 12.2 For the myrmecologist review

Every `verify = yes` row above, and in particular:

1. *L. niger* worker fresh and dry mass (drives all per-capita energy). Revised to the
   nest-population mean 1.54 mg (`seifert2017`); confirm it as the game's worker mass.
2. Crop capacity of an *L. niger* forager (volume, typical sugar concentration of honeydew it
   collects); what `mailleux2000` reports.
3. Resting metabolic rate of *L. niger* (or a related *Lasius*) workers at 20–25 °C, and the
   walking and load-carrying factors.
4. Egg, larva and pupa durations at 25 °C; is the pupal stage shorter than the larval stage?
   (Kipyatkov and Lopatina's data.)
5. Walking speed of *L. niger* workers on a trail at 25 °C, and its temperature dependence.
6. Worker counts in years 1, 2, 3 and at maturity; usual mature colony size in Central European
   gardens; what `boomsma1982` reports on colony production.
7. Queen laying rates in young and mature colonies.
8. Dry prey per worker raised (conversion efficiency).
9. Age at first foraging in *L. niger*; length of the callow period.
10. Share of inactive workers in *Lasius* colonies.
11. Necrophoresis delay and corpse-disposal sites in *Lasius*.
12. Worker egg-laying and male production in queenless *L. niger* colonies.
13. Protein : carbohydrate intake target of *Lasius* colonies, if measured.
14. Field mortality of *L. niger* foragers (daily hazard or foraging lifespan).
15. Solo carrying capacity relative to body mass (replacing `carryFactor: 20`).
16. Starvation resistance of *L. niger* workers (with water, 25 °C).
17. Trophallaxis bout length and spread speed in *Lasius*.
18. ~~What `kramer2015` reports and for which species.~~ Resolved 2026-11-28: *Cardiocondyla
    obscurior*; the *L. niger* study is `kramer2016` (lab worker lifespan 309–434 days at 22 °C:
    confirm it as the default).
19. Survival rate of founding queens (spec "1 in 1,000").

---

## Revision 2026-11-28: species research findings

Source: `docs/design/species-research.md` §1 findings F1–F4 and §5.1, checked against the
bibliography entries `seifert2017`, `kramer2016`, `anage2017`, `bwars2026a` (all `verified`,
opened with web access). The tables above already carry the new values; this section lists every
change, why, and what the balance lane must change in code and data. **Nothing in
`packages/` was changed by this revision.**

### R.1 Changed numbers

| # | Parameter (section) | Old | New | Reason |
| --- | --- | --- | --- | --- |
| R1 | `workerFreshMassMg` (1.1) | 1.0 mg, `des` | **1.54 mg**, `seifert2017`, `Ln` | F1: measured nest-population mean. |
| R2 | `workerDryMassMg` (1.1) | 0.3 mg | 0.46 mg | 0.3 × R1. |
| R3 | `restingO2UlPerHour` (1.3) | 0.7 | 0.97 | 0.7 × 1.54^0.75. |
| R4 | `metabolismRestUgSugarPerRealDay` (1.3) | 20 | **28** | 20 × 1.54^0.75 = 27.7. Runtime `restQ8` 711 → 996; rest cost per 10-tick visit 27.8 → 38.9 ng. |
| R5 | `colonyAvgMetabolismUgSugarPerRealDay` (1.3) | 35 | **49** | 1.75 × R4. |
| R6 | `larvaSugarPerWorkerRaisedRealUgSugar` (3.2) | 500 (38.4 in game) | 770 (59.1) | Placeholder kept at 0.5 mg per mg of worker mass. |
| R7 | `cropCapacityUgSugar` (1.3) | 100 | **150** | Same crop-to-mass ratio, so a resting worker still lasts about 5.5–5.9 game days and S1–S3 keep their bands. |
| R8 | `reserveCapacityUgSugar` (1.3) | 10 | 15 | Half a game day at rest. |
| R9 | `workerLifespanPotentialRealDays` (1.2) | 500, `gen`, `holldobler1990` + `kramer2015` | **434**, `kramer2016`, `Ln` | F2: lab mean at 22 °C, 1-year colonies (309 for 2-year colonies; maximum 1,129). 38.36 → 33.29 game days. |
| R10 | `workerLifespanJitterFraction` (1.2) | 0.2 | 0.3 | Wider spread toward the measured 309–564 days. |
| R11 | `sugarLoadUgSugar`, `preyLoadUgPrey` (1.4) | 100, 100 | **150, 150** | Loads scale with body mass (k stays 1), so the forager share stays at 22 % (was 23 %). |
| R12 | `proteinPerWorkerRaisedRealUgPrey` (3.2) | 1,000 (76.7 in game) | **1,540 (118.1)** | Dry mass 0.46 / 0.3. |
| R13 | `larvaFeedPortionUgPrey` (3.2, tuning) | 10 | 15 | Still about 8 feedings per larva. |
| R14 | `larvaSugarPortionUgSugar` (tuning only) | 5 | 8 | Same factor as R13. |
| R15 | Scenario supply (5.3) | sugar 3 × 25 mg/gd (cap 50); prey 3 × 15 mg/gd (cap 30) | sugar 3 × 37.5 (cap 75); prey 3 × 22.5 (cap 45); `lean` one third of that | Demand at 1,000 workers rose to 70.8 mg sugar and 44.9 mg prey; the old supply would plateau near 1,050 workers and fail B10. |
| R16 | `intakeTargetProteinToCarbRatio` (5.3) | 0.36 | 0.38 | Recomputed demand ratio. |
| R17 | B8 target (10) | 1.65 | 1.58 | Recomputed demand ratio; bands unchanged. |
| R18 | `workersMatureCount` (4.1) | 8,000, `gen` | 5,000, `seifert2017`, `bwars2026a` | F4. Reference value only (not in data). |
| R19 | New row `cooperativeForagingFromWorkersCount` (4.1) and target B11 (10) | — | 75 workers, `kramer2016` | Gives the balance pass a trail-onset target. |
| R20 | Citations | `kramer2015` for *L. niger* worker lifespan | `kramer2016` | F3: `kramer2015` is a *Cardiocondyla obscurior* study (bibliography entry already corrected). `queenLifespanRealYears` gains `kramer2016`, `anage2017`; `maxColonySize` gains `seifert2017`, `bwars2026a` (10,000 stays as a ceiling). |

Unchanged on purpose: `queenMetabolismRestUgSugarPerRealDay` 130 (depends on queen mass only),
`queenProteinPerEggUgPrey` 40, the egg rule (`eggBase` 1, `eggsPerWorker` 0.04, `eggMax` 100),
brood durations, survival fractions, the threshold model, `foragerHazardPerRealDay`,
`soloCarryMaxFreshMassRatio` 5 (the absolute limit rises from 5 to 7.7 mg).

### R.2 Consequences for balance

1. **Growth (B1–B3, B6, B7): no change.** Growth follows the egg rule; the cohort model gives
   the same 8.2 / 20.5 game days. The shorter lifespan touches only founders older than about
   300 real days and the mature colony's turnover.
2. **Forager share (B5) and `fm budget`: unchanged within a point** (22 % against 0.26
   available at 1,000 workers), *only if* loads and crops scale with mass (R7, R8, R11). If the
   balance lane changes R4 without R11, the share needed rises to 33 % and `fm budget` fails.
3. **Starvation (S1–S3): unchanged** if R7, R8 and R4 change together (resting full worker 5.9
   game days, was 5.5; colony buffer ratio unchanged with `storeBufferGameDays` 2).
4. **Protein (P1–P4): unchanged in shape.** Each worker now costs 118.1 µg in game; one 150 µg
   prey load raises 1.27 workers (was 1.30).
5. **Plateau (B10): needs R15.** Without the supply change the plateau falls to about 1,000–1,100
   workers.
6. **Mature turnover.** A 5,000-worker colony loses about 150 workers per game day to age
   (5,000 / 33.3) and about 290 to the outside hazard (22 % foragers × 0.26), so it needs about
   550 eggs per game day to hold steady: well inside `eggMax` (1,304 per game day). The old
   500-day lifespan needed about 510.

### R.3 What the balance lane must update (not done here)

Keys are given in today's schema (version 1). ADR-009 D1 rewrites `lasius_niger.json` to schema
version 2 "with unchanged values"; if D1 lands first, the same changes apply to `castes[0]`
(worker; `proteinPerAdultRaisedRealUgPrey`, `larvaSugarPerAdultRaisedRealUgSugar`, `loads` liquid
and solid 150) and to the `garden` biome pile rules instead of `scenarios-living.json`. Either
order works, but make the value change its own commit so the golden-hash change is attributable.

| File | Key | Old → new |
| --- | --- | --- |
| `packages/data/src/species/lasius_niger.json` | `castes.worker.freshMassMg` | 1 → 1.54; source → `seifert2017`, `conf` `Ln`, `verify` true |
| same | `castes.worker.metabolismRestUgSugarPerRealDay` | 20 → 28 |
| same | `castes.worker.cropCapacityUgSugar` / `reserveCapacityUgSugar` | 100 → 150 / 10 → 15 |
| same | `castes.worker.sugarLoadUgSugar` / `preyLoadUgPrey` | 100 → 150 / 100 → 150 |
| same | `castes.worker.lifespanPotentialRealDays` / `lifespanJitterFraction` | 500 → 434 / 0.2 → 0.3; source `holldobler1990, kramer2015` → `kramer2016`, `conf` `gen` → `Ln` |
| same | `brood.proteinPerWorkerRaisedRealUgPrey` / `larvaSugarPerWorkerRaisedRealUgSugar` | 1000 → 1540 / 500 → 770 |
| same | `sources./castes/queen/lifespanRealYears`, `sources./maxColonySizeCount` | add `kramer2016`, `anage2017` / add `seifert2017`, `bwars2026a` |
| `packages/data/src/tuning.json` | `colony.larvaFeedPortionUgPrey` / `larvaSugarPortionUgSugar` | 10 → 15 / 5 → 8 |
| same | `colony.budget.avgMetabolismUgSugarPerRealDay` | 35 → 49 |
| `packages/data/src/scenarios-living.json` | `m1-colony` sugar piles `renewUgPerGameDay` / `capUg` / `stockUg` | 25000 / 50000 / 50000 → 37500 / 75000 / 75000 |
| same | `m1-colony` prey piles | 15000 / 30000 / 30000 → 22500 / 45000 / 45000 |
| same | `m1-colony-lean` piles | one third of the new `m1-colony` values (12500 / 25000 sugar; 7500 / 15000 prey) |
| `packages/data/src/bibliography.json` | new entries | `seifert2017`, `kramer2016`, `anage2017`, `bwars2026a` (status `verified`, from `bibliography.md`) |
| tests and goldens | exit-test expectations that hard-code 20 / 35 / 76.7 / 100 | recompute; the golden hash changes (data change, `pnpm golden:update`) |

**ADR text now stale (for the architect, not edited here):** ADR-008 §a.1 (crop 100 µg, reserve
10 µg), §a.2 (`restQ8` 711, 27.8 ng per visit, 5.5 game days), §a.3 (100 µg loads), §a.4 (budget
table, supply), §c.4 (`proteinPerWorkerNg` 76,700 → 118,137; larval sugar 38.4 → 59.1 µg), §m W2;
ADR-001 Addendum point 3 (12 mg per trip at ×120 → 18 mg); ADR-005 §5 (27.8 ng → 38.9 ng).

