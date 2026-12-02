# M1 colony numbers: Lasius niger reference values and balance targets

- Status: Draft for M1.1 (data package) and M1.9 (balance pass). Owner: game-designer.
- Date: 2026-11-28; revised 2026-11-28 with the species research (worker mass, lifespan, citations), and 2026-11-30 with the colony rules for the M1 exit gate (activity factor, brood regulation, re-derived Q2, Q3 and S2; see the Revision sections at the end); revised again 2026-11-30 by lane M1-D3 (B8 measured as net intake at the piles with a re-derived target, famine triage for P1/P2, forager fuel rule for S2, FIX2 data deviations accepted).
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
| `taskQuitProbPerEvaluation` | 0.007 | 0.004–0.02 | probability | — | des | no | Mean in-nest bout about 143 s. 2026-12-02: 0.008 to 0.007 (balance log Pass 6, B4 idle share 17/20 to 19/20 in the wide band; was 125 s). |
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


---

## Revision 2026-11-30: colony rules for the M1 exit gate (lane M1-D2)

Input: `docs/design/m1-balance-log.md`, second part (lane M1-COLONY-FIX, main at 6cb59f7), 20 seeds
over 40 game days. Passing: B1–B5, S3, S4, P2, P4a, Q1, Q4. Failing: B6–B8 (brood bloat), B10
(5 of 20 seeds crash), S1, S2, P1 (by 0.0015), P3, Q2, Q3. Data tuning has gone as far as it can,
so this revision proposes **rules**. Nothing in `packages/` or `docs/adr/` is changed here. The ADR
change request is at the end of the balance log.

Every item is labelled **sourced** (a published finding sets the rule or the value), **derived**
(follows by arithmetic from this file's values or from the model's own rules), or **game choice**
(a design value, reason given). New sources: `schilman2005`, `nielsen2001`, `tschinkel1995`,
`schultner2017`, `dussutour2012`; `dussutour2008` is now `verified` (abstracts opened 2026-11-30, see
`bibliography.md`).

### D2.1 Activity factor: cost by carried mass, only while moving

**Diagnosis.** `physiology.ts` counts an ant as CARRY (×5) when `carriedType ≠ 0`, standing or
not, or when it moves with its crop above 60 %. Every forager tops up its crop at LEAVE and drinks
at the source, so it is at ×5 for the whole trip, including the 30 s FEED_AT_SOURCE pause (its
`speed` stays above 0, so it counts as moving). Every nurse with a portion is at ×5, including the
10 s feeding bout. A milling idle ant with a full crop is at ×5. Measured mean: 3.8 at 717 workers,
against the 1.75 of the budget (§1.3 step 5).

**What the literature says (sourced).**

- A load inside the crop costs less than body mass. *Camponotus rufipes* (a formicine, 25 °C)
  carrying a full crop load of about 50 % of its body mass runs at 225 J kg⁻¹ m⁻¹ of total mass
  against 264 unladen: load carriage costs **about 60 % of body carriage per unit mass**
  (`schilman2005`).
- An external load costs about as much as body mass: 179 against 166 mJ mg⁻¹ km⁻¹ in
  *Rhytidoponera aurata* (`nielsen2001`; `lighton1987` is the older *Atta* source, still `to
  verify`).
- Both are costs **per distance**. Metabolic power rises with speed above the resting rate, so a
  standing ant pays rest whatever it holds. A slower walk costs less per second (gen: the papers
  above report cost per unit mass and distance; `verify` the linear form for *Lasius*).

**Rule (replaces "crop > 60 % = carry ×5").** For a worker at a physiology visit:

```
moving    = it is not in a stand state (nurse bout, FEED_AT_SOURCE, trophallaxis cooldown, IDLE REST) and speed > 0
factor    = 1                                                    if not moving
factor    = 1 + (walk × (1 + cI × rCrop × fill + cE × rLoad) − 1) × speed / speedUnits     if moving
factor    = min(factor, carryRatio)                              carryRatio (5) becomes the ceiling
```

- `walk` = 3 (spec §4, unchanged).
- `cI` = 0.6 (`schilman2005`, sourced).
- `cE` = 1.0 (`nielsen2001`, sourced).
- `rCrop` = 0.4, the liquid mass of a full crop as a fraction of body mass (derived: §1.3 gives
  30–50 %; 150 µg of sugar in 0.62 mg of liquid is a 24 % solution, inside the 20–35 % of §1.3;
  `schilman2005` measured 50 % in a larger *Camponotus*).
- `fill` = crop / cropCap. It is 1 while the ant carries a `SUGAR_LOAD`, because a real sugar load
  is a crop load (derived; the game's separate load is bookkeeping for k).
- `rLoad` = the real fresh mass of an external load over the worker's fresh mass, 1.54 mg (derived):
  - prey load: 150 µg dry × 3.33 fresh per dry (the dry fraction 0.3, §1.1) = 0.50 mg, so 0.325;
  - prey portion: 15 µg dry, so 0.050 mg and 0.0325;
  - corpse: 1.54 mg, so 1.0 (hits the ceiling, ×5);
  - sugar load: 0 (counted through `fill`).

  The load multiplier k does not enter: k compresses trips, not the mass an ant lifts (§5.2).

Resulting factors at full speed:

| Ant | Factor (old rule) | Factor (new rule) |
| --- | --- | --- |
| standing, anything held | 1 or 5 | 1.00 |
| walking, empty crop | 3 | 3.00 |
| walking, full crop or sugar load | 5 | 3.72 |
| walking, prey load and full crop | 5 | 4.69 |
| nurse walking, portion and half crop | 5 | 3.46 |
| milling at 0.4 speed, full crop | 5 | 2.09 |
| carrying a corpse | 5 | 5.00 (ceiling) |

**Budget arithmetic (derived).** Time budgets per class at 1,000 workers, from the trip of §5.1
(210 s: 30 s at the source, 90 s out with a topped-up crop, 90 s back with 61 % sugar and 39 % prey
loads, by the trip counts of §5.3) and a nurse cycle of 32 s per portion with 4-portion trips (D2.2):

| Class | Share (B4, B5, nurses at about 5 H / L) | Time budget | Old factor | New factor |
| --- | --- | --- | --- | --- |
| idle | 0.38 | 85 % rest, 15 % mill or feed walk at 0.4 speed, crop high | 1.60 | 1.16 |
| foragers | 0.22 | 30 s standing, 90 s out at 3.72, 90 s back at 4.10 | 5.00 | 3.49 |
| nurses | 0.25 | 22 s walking at 3.46, 10 s bout standing | 4.56 | 2.69 |
| others (undertakers, callows, feed walks) | 0.15 | half walking unloaded, half rest | 2.60 | 2.00 |
| **colony mean** | | | **3.24** | **2.18** |

Check against the measurement. With the class mix measured at 717 workers (25 % idle, 31 % nurses,
28 % foragers, 16 % others), the old rule gives 3.63 against the measured 3.8. The time-budget model
is within 5 %. The new rule on the same mix gives **2.42**. Both mixes land in the 1.75–2.5 window
the brief asked for.

**Why the budget's 1.75 was too low (derived).** Step 5 of §1.3 counted in-nest workers at ×1.5 on
average, which is half their time standing. Brood development is life-history compressed (×28/365):
a larva needs 8 feedings in 1.38 game days instead of 18 real days. So game nurses work nonstop, as
game foragers do (§5.2), and the nurse share walks nearly all the time. **New
`colonyAvgMetabolismUgSugarPerRealDay` = 2.2 × 28 = 62 µg** (was 49). Consequences:

- §5.3 sugar at 1,000 workers: 1,000 × 62 + 130 + 506 × 42.8 = **83.8 mg per game day** (was 70.8).
  Prey is unchanged at 44.9 mg.
- B8 target value 83.8 / 44.9 = **1.87** (was 1.58). The band 1.2–2.2 still contains it, so the
  band is unchanged.
- `allocation.ts` `AVG_ACTIVITY_Q4 = 28` (1.75 × 16) sizes the sugar store buffer. It should be 35
  (2.2 × 16), read from the budget value and not hard-coded.

**Expected effect.** The adult burn falls from about 3.8 × 28 = 106 to about 2.3 × 28 = 64 µg per
worker per game day. That is 42 mg per game day saved at 1,000 workers and 67 mg at 1,600, the size
of the margin the ×2 piles bought. B10 crashes should stop; see D2.4 for the piles. S3 is a risk:
starvation is slower, so measure it (D2.5).

### D2.2 Brood regulation: nurse throughput, laying brake, triage

**Diagnosis (numbers from the balance log).** At 1,000 workers there are 2,150 brood: 495 eggs,
1,355 larvae and 300 pupae.

- 495 eggs over the 0.92-game-day egg stage is about 538 eggs laid per game day, the full target
  of 534.
- 300 pupae over the 1.38-game-day pupal stage is about 217 pupations per game day.
- So larvae enter at about 538 per game day and leave at about 217. They pile up for 6.2 game days
  instead of 1.38 and stall.
- Famine cannibalism needs a prey store of 0. The store holds 20–80 mg (it is not the bottleneck),
  so nothing culls the stalled larvae.
- The queen lays at the full rate because her own buffer is fed first: a nurse's target search
  tries the queen before any larva.

There are three causes: nurses deliver too few portions, laying ignores the colony's ability to
raise brood, and stalled larvae are never removed.

**(a) Nurse throughput.**

1. **Random scan start (game choice, a bug fix in effect).** `nurse.ts #findTarget` reads the 3 × 3
   bucket runs from the start every time, and stops after 16 larvae or 128 entries. In a brood zone
   of 2,000 items, every nurse checks the same first larvae, which are usually just fed or claimed.
   The search should start at `rand(seed, TASKS, tick, id, 21) % n` over the concatenated runs and
   wrap once, as trophallaxis does (ADR-008 §d). The caps stay the same.
2. **Several portions per trip (sourced mechanism, game value).** Formicine nurses feed larvae by
   regurgitating crop contents (`holldobler1990`, `wilson1971`). One crop load serves several
   larvae: a full crop holds 0.62 mg of liquid, against 0.05 mg per portion, so up to about 12.
   - `nursePortionsPerTripCount` = 4: a nurse takes up to 4 × 15 µg at the store.
   - Each feeding gives `min(carried, portion)`, never the whole load.
   - The nurse returns to SEEK while it still carries prey. The code already does this when
     `left > 0`.
   - 4 rather than 12: it keeps nurses visiting the store, where they drink (D2.3).
3. **Constants to tuning (no behaviour change):** `nurseSeekTimeoutS` 60, `nurseWaypointS` 10,
   `nurseFindPeriodTicks` 5, `nurseFeedRadiusContactCount` 2. These are the `TODO(data)` constants
   of `nurse.ts`.

Throughput arithmetic (derived). The brood zone centre is about 20 cm from the store centre in the
`m1-colony` nest, so 7–8 s each way.

- One portion per trip: 8 + 8 s walking, plus the seek, 3 s to reach the larva and a 10 s bout. That
  is at least 29 s, so at most about 25 portions per nurse per game day.
- Four portions per trip: (8 + 8) / 4 + 15 (seek) + 3 + 10 = 32 s per portion, so 22 portions per
  nurse per game day, with the seek counted.
- Growth at 1,000 workers needs about 226 pupations × 8 portions = 1,810 portions per game day.
- 250 nurses at 40 % of the 4-portion maximum give 2,200 portions per game day, about 275
  pupations per game day.
- **Acceptance for this step:** pupations per game day at 1,000 workers ≥ 226; hungry larvae ≤ 50 %
  of larvae.

**(b) Laying brake from brood hunger and the sugar store.**

This is sourced in mechanism and derived in its thresholds. In ants the queen's laying is set by
what workers bring her, and the brood takes part:

- in *Solenopsis* the queen lays 60–170 % faster in the presence of maturing larvae, through
  workers that carry a factor from them to her (`tschinkel1995`);
- larvae give the workers the nutritional feedback that regulates intake (`dussutour2008`);
- workers control brood development (`schultner2017`, `holldobler1990`).

None of this is measured for *L. niger* (`verify`). The game rule: laying follows how well the
existing larvae are fed, and how much sugar is stored.

```
hungryShare = hungryLarvae / max(1, larvae)                          // census window, per colony
brakeP      = 1                                     if hungryShare ≤ h0
            = (h1 − hungryShare) / (h1 − h0)       if h0 < hungryShare < h1, never below floor
            = floor                                 if hungryShare ≥ h1
brakeS      = min(1, storeSugar / (sS × sugarBufferTarget))
brake       = EMA over queenLayingSatietyWindowGameDays of min(brakeP, brakeS)
eggsPerGameDay = target × satiety × brake
```

Thresholds, derived from the larva rules of ADR-008 §c.4:

- A larva is fed about every 1,240 ticks (8 portions over 9,942 ticks).
- It turns hungry half a portion behind, and stalls 1.5 portions later, which is about 1,860 ticks
  after turning hungry.
- With a delivery delay of D ticks, the hungry share is about D / (1,240 + D).
- **h0 = 0.3** is a delay of about 53 s (larvae well served).
- **h1 = 0.6** is the delay at which larvae begin to stall: 1,860 / 3,100.
- **floor = 0.25** (game choice). A founding queen keeps laying while her few nurses fall behind
  (protects B1). P1 is not affected: the queen's satiety still goes to 0 in a protein famine.
- **sS = 0.25** (game choice): the brake bites when the sugar store falls under a quarter of its
  target. Real colonies under carbohydrate shortage stop rearing brood (gen, `dussutour2008`,
  `verify`). This is the "brake when stores are low" that keeps a colony on the B10 cliff from
  turning its last sugar into eggs.

**(c) Triage of long-stalled larvae.**

This is sourced in mechanism, with a game-choice limit. Workers eat brood when protein is short
(`holldobler1990`, §3.3). In the game the shortage nurses face is delivery, not the store, so the
famine trigger (store = 0) never fires while larvae starve next to a full store.

- **Triage rule:** in the brood visit, a larva whose `taskTimer` (consecutive stall) reaches
  `larvaTriageStallRealDays` = 6 real days (0.46 game days, 3,314 ticks; twice the stall limit) is
  eaten. 50 % of its protein goes back to the store (`cannibalismRecoveryFraction`). At most
  `cannibalPerEvalCount` larvae per colony per period. Death cause CANNIBALISED.
  - 6 real days is a game choice: real larvae survive much longer unfed (§3.2 note).
  - The brood visit touches every larva every 10 ticks anyway, so the rule costs nothing extra.
- **Famine trigger** at less than one portion: `cannibalismStartStoreUgPrey` 0 → 15 (derived). At
  0 the 50 % protein that cannibalism returns lifts the store above 0 and stops the next eval, so
  the famine eats a few items per nurse trip instead of 4 per 10 ticks (this is why P3 stays at 0.7,
  see D2.3).

**Prey need: no formula change (derived).** The brief asked whether the prey need should count
stalled larvae. It already counts every hungry larva (`preyNeedQ8`). Its store damping (3 portions
per hungry larva) is correct: with 1,500 hungry larvae the buffer is 67 mg, and the store held
20–80 mg because nurses could not move it, not because foragers failed to bring it. Counting stalled
larvae against the store would send more foragers for prey that then sits in the store. B8 is
3.5 : 1 because larvae could not absorb prey. Once (a) moves it, the store drains and the existing
need rises.

**Expected effect on B6–B8 (derived).** In a colony growing at r = 0.19 per game day with no
stalls, the brood is the laying rate × the stage durations weighted by e^(−r·age):

| Stage | Weight (game days of laying) |
| --- | --- |
| egg | 0.85 |
| larva | 1.02 |
| pupa | 0.79 |
| total | 2.65 |

- **B7:** the shares are 0.32 / 0.39 / 0.30, inside the ±0.06 band of the target 0.34 / 0.38 /
  0.27. The target stands.
- **B6** = (eggs per worker per game day) × 2.65.
  - At the full target (0.534 per worker): 1.41.
  - If throughput reaches only 250 pupations per game day, the brake holds laying near 280 and B6
    falls to about 0.8–0.9 (wide band only). B3 would slow, which is a throughput shortfall to
    report, not a band issue.
- **B8:**
  - prey intake = 275 pupations × 118 µg + eggs 1.6 mg = about 34 mg (52 mg at the full 430
    pupations);
  - sugar = 1,000 × 2.3 × 28 + 275 × 59 µg + losses (about 5 %) = about 85 mg;
  - so 1.6–2.5, centred near the new 1.87 target.

### D2.3 Bands re-derived, and the S1/S2 nurse question

| Band | Old | New | Why (label) |
| --- | --- | --- | --- |
| B1–B11 | as §10 | unchanged; B8 target value 1.58 → 1.87, band unchanged | D2.1 budget (derived) |
| S1 | t = 0.5–2.5 | unchanged | The derivation holds once nurses drink (below) |
| S2 | ≥ 50 % of starvation deaths in the 2 gd after the first are foragers or on the surface | **≥ 50 % of the first starvation deaths, up to 2 % of the workers at the cut, are foragers or on the surface** | Derived; see below. Owner question |
| P1 | ≤ 20 % of pre-cut laying within t = 1 | unchanged | The derivation (one satiety window, N§2) is sound. 0.2015 is the as-built two-window queen buffer; brakeP drops to its floor within about 0.15 gd of the cut (every larva hungry), so laying falls with a margin |
| P3 | brood −50 % by t = 2 | unchanged | Derivation sound: without cannibalism 72 % of the brood (eggs plus larvae) would still be there at t = 2 as stalled larvae, so the band tests cannibalism. It failed on the store = 0 trigger (D2.2 c), not on the band |
| Q2 | last eclosion t ≤ 4.05 | **t ≤ 4.5** | Derived: 3.68 × 1.1 assumed no stall, but the model's protein gating lets a larva lag, and triage bounds a consecutive stall at 0.46 gd: 4.05 + 0.46 = 4.51. After queen removal the nurses per larva rise, so longer intermittent stalls point to a throughput fault, not to the band |
| Q3 | workers at t = 10: 50–80 % of the peak | **80–95 % of the peak** (peak = the maximum in t = 0–10) | Derived below |

**Q3 derivation.** The old band assumed `foragerHazardPerRealDay` 0.02 (0.26 per game day). The
balance pass set 0.005 (0.065 per game day, balance log first part).

- With the brood regulated, the peak comes at the last eclosion, t ≈ 4.
- From t = 4 to t = 10 the colony loses foragers only: 0.065 × a share of 0.18–0.30, which is
  1.2–2.0 % per game day, or e^(−6 × 0.012 … 0.020) = 0.89–0.93 over 6 game days.
- Age deaths at t = 10 (about game day 31) hit only workers eclosed before game day 7.7. The
  lifespan is 23.3–43.3 game days with jitter, and about 100 workers eclosed that early, so at most
  3 % of the peak.
- **0.86–0.90 expected; band 0.80–0.95.**
- The measured 1.00 was not a lifespan effect: the 6,000 stalled brood were still eclosing at
  t = 10, so t = 10 was the peak.
- If the owner wants a visibly shrinking orphan colony within 10 game days (spec: "slowly
  shrinks"), that is a game choice of a higher outside hazard, which costs B2. It is not proposed.

**S2 derivation.** ADR-008 §a.4 argues that "foragers outside walk at ×3–5 with no access to the
store, so they die first". That argument supports the first deaths, not the 2 game days after them.

- Once the store and crops run out inside, the wave is 75–80 % inside ants, by headcount.
- The forager give-up rules of the fix pass (empty-trip rest, delivered-share cap with floor 24)
  bring most foragers inside within a few trips after a cut. Real foragers also stop when sources
  fail, so that part is right.
- The re-derived band tests what the model claims: the first ants to run dry are the
  highest-burning ants without store access. Those are foragers (3.5) ahead of nurses (2.7) ahead of
  idle ants (1.16), because inside crops are evened out by trophallaxis.
- 2 % of 1,000 workers is the first 20 deaths.
- This narrows the window to what the derivation supports. It is not a lowered threshold.

**Nurses and the store (S1, S2).** Nurses die first today because:

- ADR-008 §a.6 says a nurse at the store "takes a portion **and tops up its own crop**", and the code
  never did the top-up;
- nurses spend crop sugar on every larva (8 µg per feeding, up to about 176 µg per game day);
- the self-drink needs a physiology visit inside the 12 cm store reach, which a nurse crosses in a
  few ticks.

Answer: **direct from the store, no relay.** The relay already exists as trophallaxis, but a nurse
with a full crop would only get crops back from other workers.

- **Top-up at FETCH (the ADR rule, derived):** `crop += min(cropCap − crop, storeSugar)`.
- **Larval sugar only from a crop above `nurseLarvaSugarAboveFillFraction` = 0.6** (game choice,
  the same 0.6 as the trophallaxis donor threshold). A 4-portion trip spends 32 µg, so a full crop
  never reaches the floor in a fed colony. After a cut a nurse stops giving sugar at 90 µg and keeps
  (90 + 15) / (2.69 × 28) = 1.4 game days for itself.

S1 then follows from the stores (D2.5 risk note). The band stays.

### D2.4 Data decisions

1. **Sugar piles: go down from ×2 to ×1.5 over R.3, after D2.1–D2.2 land (derived, then
   measured).**
   - §5.3 sets supply at about 1.6 × demand at 1,000 workers: 1.6 × 83.8 = 134 mg per game day,
     which is ×1.19 over R.3. Losses (crops of the dead, partly harvested piles; about 20 %) bring
     it to ×1.5.
   - Plateau estimate: a non-growing colony needs about 62 + 0.25 larvae × 42.8 = 73 µg per worker.
     ×1.5 supplies 168.75 mg per game day, so 2,320 workers at full delivery and about 1,860 at
     80 % delivery: mid-band B10.
   - ×2 gives about 2,480 (over the band; wide band only). ×1.25 gives about 1,550.
   - Keep ×2 only if the measured median plateau with the new rules is under 1,300.
   - `m1-colony` and the three cut scenarios: sugar `stockUg` and `capUg` 112,500,
     `renewUgPerGameDay` 56,250. `m1-colony-lean` stays one third of `m1-colony`. Prey unchanged
     (67.5 mg supplied against 44.9 mg needed at 1,000 workers).
2. **Cut events stay at `whenWorkersAtLeastCount: 1000`; no move to `atGameDays: 25`.**
   - B2 is met by 20 of 20 seeds.
   - Every S, P and Q band is derived for a 1,000-worker colony. At game day 25 the colonies would
     hold 1,300–2,000 workers with seed-dependent stores, which adds spread to S1 and Q3 without
     testing anything new.
   - Fall back to the fixed day only if B2 drops below 18 of 20 after these rules.

### D2.5 Implementation recipe (one developer lane, sim plus data plus tools)

Integers only (ADR-002), no allocation in the tick path. Each step is its own commit with its own
test, and the golden hash is checked after each (the toy scenario does not run physiology or nurses,
so it should not move; regenerate with `pnpm golden:update` and report if it does). Measure each
step with the diagnostic harness on 3 seeds over 26 game days before the next step, then the full
gate.

**Step 1: activity factor (D2.1).**

New data:

- species `activityFactor.internalLoadCostRatio` 0.6 (`schilman2005`, `rel`, verify);
- species `activityFactor.externalLoadCostRatio` 1.0 (`nielsen2001`, `gen`, verify);
- species `castes.worker.cropFullLiquidMassFraction` 0.4 (derived, verify);
- tuning `colony.preyFreshPerDryRatio` 3.33 (derived from the dry fraction 0.3, `chown2004`, gen);
- `activityFactor.carryRatio` 5 is now documented as the ceiling;
- tuning `colony.budget.avgMetabolismUgSugarPerRealDay` 49 → 62.

At load, in Q8 (256 = ×1):

```
walkQ8         = round(256 × walkRatio)                                       // 768
cropExtraQ8    = round(walkQ8 × internalLoadCostRatio × cropFullLiquidMassFraction)  // 184
loadExtraQ8[t] = round(walkQ8 × externalLoadCostRatio × loadFreshMg[t] / workerFreshMassMg)
                 // PREY_LOAD 249 (0.5 mg), PREY_PORTION 25 (0.05 mg), CORPSE 768, SUGAR_LOAD 0
capQ8          = round(256 × carryRatio)                                       // 1280
```

Per visit (workers):

```
if (!moving) factorQ8 = 256
else {
  fillQ8   = carried === SUGAR_LOAD ? 256 : floor(crop × 256 / cropCap)        // crop ≤ cap
  locoQ8   = walkQ8 + ((cropExtraQ8 × fillQ8) >> 8) + loadExtraQ8[carried]
  factorQ8 = 256 + floor((locoQ8 − 256) × speed / speedUnits)
  if (factorQ8 > capQ8) factorQ8 = capQ8
}
costQ12 = (restQ8 × factorQ8 × period) >> 4        // 996 × 1280 × 10 = 12.7 M < 2^31; rest visit = 38.9 ng as before
```

The stochastic rounding of ADR-008 §a.2 stays. FIGHT keeps its own ratio (M4).

- `moving` uses the existing stand states: `walker.standing`, FEED_AT_SOURCE, IDLE REST,
  trophallaxis cooldown.
- `allocation.ts` `AVG_ACTIVITY_Q4` becomes `round(16 × avgMetabolism / restRate)` = 35.
- Tests: a factor table test (the 7 rows of D2.1); a standing nurse with a portion pays rest; the
  mill at 0.4 speed; a conservation probe.
- **Expect:** mean factor 2.2–2.5 at 700–1,000 workers; the B10 crashes gone at ×2.

**Step 2: nurse drinks at FETCH (D2.3).**

- New tuning `colony.nurseLarvaSugarAboveFillFraction` 0.6 (Q8 at load).
- At FETCH in the store zone: `crop += min(cropCap − crop, storeSugar)` (`stores.withdraw`).
- At a feeding: `sugar = crop > aboveQ8 × cap >> 8 ? min(crop − floorNg, larvaSugarPortionNg) : 0`.
- **Expect:** no starvation deaths in a fed colony from nurses; S1 first death from the cut;
  S2 (new form) ≥ 0.5.

**Step 3: nurse throughput (D2.2 a).**

- Move the four `TODO(data)` constants to tuning: `nurseSeekTimeoutS` 60, `nurseWaypointS` 10,
  `nurseFindPeriodTicks` 5, `nurseFeedRadiusContactCount` 2. Hash unchanged by the move.
- Random scan start: `rand(seed, TASKS, tick, id, 21) % n` over the total entries of the 3 × 3 runs,
  then wrap.
- `colony.nursePortionsPerTripCount` 4: withdraw `min(4 × portion, storePrey)`. `#feed` passes
  `min(carriedAmount, portion)`; the leftover keeps SEEK. RETURN_PORTION deposits the rest.
- Report:
  - portions delivered per nurse per game day;
  - pupations per game day;
  - hungry share.
- **Expect:**
  - pupations ≥ 226 per game day at 1,000 workers;
  - hungry share ≤ 0.5;
  - the prey store falls under 20 mg;
  - B8 toward 2.

**Step 4: laying brake (D2.2 b).**

New tuning:

- `colony.layBrakeHungryShareStartFraction` 0.3;
- `colony.layBrakeHungryShareFullFraction` 0.6;
- `colony.layBrakeFloorFraction` 0.25;
- `colony.layBrakeSugarStoreFraction` 0.25.

All are Q16 at load. In the queen's colony-phase evaluation (every 10 ticks):

```
hs     = larvae > 0 ? floor(hungry × 65536 / larvae) : 0
bP     = hs ≤ h0 ? 65536 : hs ≥ h1 ? floorQ16 : max(floorQ16, floor((h1 − hs) × 65536 / (h1 − h0)))
sb     = (sugarBufferNg × sSQ16) >> 16
bS     = sb === 0 || storeSugar ≥ sb ? 65536 : floor(storeSugar × 65536 / sb)
brake  = emaStep(brake, min(bP, bS), period, window)          // ledger word, hashed in COLONY
layRateQ24 = floor(floor(target × satiety / 65536) × brake / 65536)
```

- The larva count comes from the census (add `A_LARVAE` next to `A_HUNGRY` if it is missing).
- Aggregates: publish the brake (one word) only if the panel needs it. The protocol change is
  optional and goes through the architect.
- **Expect:**
  - B6 1.3–1.55;
  - B7 within ±0.06;
  - P1 well under 0.2;
  - B2 and B3 unchanged (stop and report if B3 > 4.6).

**Step 5: triage and the famine trigger (D2.2 c).**

- New species `brood.larvaTriageStallRealDays` 6, lifeHistory class: 3,314 ticks.
- Tuning `cannibalismStartStoreUgPrey` 0 → 15.
- In `#larva`: if stalled and `taskTimer ≥ triageTicks` and the colony's triage count this period
  < `cannibalPerEval`, then `killBrood` with `(broodFed × recoveryQ8) >> 8` back to the store.
- The per-period counter is a ledger word, reset in the colony phase.
- **Expect:**
  - no larva stalled longer than 0.46 game days;
  - P3 ≤ 0.5;
  - Q2 ≤ 4.5.

**Step 6: data (D2.4).** Sugar piles ×1.5 over R.3 (values above). Re-run `fm budget` (it must pass
at 62 µg).

**Step 7: tools and the gate.**

- In `packages/tools/src/colony.ts`:
  - Q2 bound 4.05 → 4.5;
  - Q3 band 0.5–0.8 → 0.8–0.95;
  - S2 → the share of foragers or surface ants among the first `ceil(0.02 × workersAtCut)`
    starvation deaths after the cut.
- Then 20 seeds × 40 game days on `m1-colony` and 8 seeds on each cut scenario, results appended to
  the balance log.
- If B10 is over 2,300, try ×1.25; if under 1,300, ×2.

**Expected band status after step 7:** B1–B8 and B10 pass; B9 still unmeasured; S1–S4, P1–P4 and
Q1–Q4 pass. The two judgment calls are S2 (new form) and Q3 (new band), owner questions 1–2 below.

### D2.6 Owner questions

1. **S2**: accept the re-derived form ("most of the first 2 % of starvation deaths are foragers"),
   or keep the 2-game-day window? Keeping it means a rule that keeps hungry foragers outside after a
   cut, against the give-up rules that fixed B5.
2. **Q3**: accept 80–95 % at t = 10 (follows from the 0.005 outside hazard), or raise the hazard for
   a visible decline and accept slower growth?
3. **Nurse portions per trip**: 4 (proposed) up to the crop limit of about 12. More is faster but
   shows fewer visits to the store in the nest view.

### D2.7 Review list additions (§12.2)

20. Internal and external load costs for a small formicine (`schilman2005` is *Camponotus*,
    `nielsen2001` *Rhytidoponera*); whether metabolic power rises linearly with walking speed in
    *Lasius*.
21. Full-crop liquid mass of *L. niger* as a fraction of body mass (0.4 assumed).
22. Whether *L. niger* queen laying responds to larval hunger or to stored carbohydrate, as
    `tschinkel1995` shows for *Solenopsis* brood; time scale of the response.
23. How long unfed *L. niger* larvae survive before workers eat them (triage limit, 6 days
    assumed).

---

## Revision 2026-11-30 (b): the last gate failures (lane M1-D3)

Input: `docs/design/m1-balance-log.md`, "Pass 3" (lane M1-COLONY-FIX2, main at aa95a96). The gate
passes everything except B8 (2.91, 0/20), S2 (0.077, 0/8), P1 (0.563) and P2a / P2b (0.287 /
0.09). This revision decides each one, records the three data deviations of FIX2, and gives one
implementation recipe (D3.6). Nothing in `packages/` or `docs/adr/` is changed here. Labels as in
D2: **sourced**, **derived**, **game choice**. New bibliography entries (`blanchard2000`,
`robinson2012`, `porter1981`, `mailleux2006`) are `to verify`: this lane had no web access, so no
figure is taken from them, only the qualitative finding.

Probe numbers marked "probe" come from a throwaway script that ran `m1-colony` (seeds 1–3, main at
aa95a96) to the 1,000-worker sample and read the panel aggregates; it is not part of the repo.

### D3.1 B8: net intake over the last two game days, counted at the piles, against a re-derived target

**Decision: redefine the measurement and re-derive the target. No buffer change.**

**Probe (seeds 1–3, to the 1,000-worker sample).**

| Seed | Cumulative (as built) | Deliveries, last 2 gd | Net intake, last 2 gd | Sugar in, mg per gd | Prey in, mg per gd | Sugar store change, 2 gd | Crops change, 2 gd |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2.87 | 2.19 | 2.60 | 80.4 | 36.7 | −53 mg | +44 mg |
| 2 | 2.89 | 2.24 | 2.52 | 81.0 | 36.2 | −47 mg | +40 mg |
| 3 | 2.94 | 2.24 | 2.62 | 79.5 | 35.5 | −56 mg | +45 mg |

"Net intake" is deliveries minus the growth of the sugar (store, crops, reserves, loads in hand) and
prey (store, loads in hand) the colony holds; the pile drink is not yet in it (see below).

**What this shows (derived).**

1. **The cumulative number reads the colony's history, not its diet at 1,000 workers.** It falls
   from 2.9 to 2.2–2.6 when only the last two game days are read. The difference is the sugar
   stocked while the colony grew: the store was built up to 100–150 mg earlier and is being drawn
   down at the mark (−23 to −28 mg per gd), while the crops fill (+20 to +22 mg per gd).
2. **A smaller buffer would not fix it.** At the mark the store is already falling, so
   `storeBufferGameDays` is not what drives the ratio there; halving it would change only the
   history part of a cumulative number, and it would move S1 (1.42, band 0.5–2.5) and S3, because
   the store is what the colony lives on after a sugar cut.
3. **The 1.87 target was derived with a wrong prey term.** D2.1 took prey demand as larvae × 85.6 µg
   per gd, which is 118 µg per worker raised spread over a 1.38 gd larval stage. Larvae in the model
   stay about 2.1 gd (510 larvae against about 240 pupations per gd at the mark), so the larval pool
   is 1.5 times the pool that the per-larva rate assumes. Protein goes in per portion: a larva that
   waits longer eats the same 118 µg, not more. The prey a colony eats is set by the pupation flow,
   not by the larva count.

**Re-derived target (derived).** At W workers with a pupation flow P per game day, a laying rate
L and a growth rate r of about 0.17–0.2 per gd at the mark:

```
sugar = W × 62 µg (D2.1 budget) + P × 59.1 µg (larval sugar per worker raised, §c.4) + 130 µg (queen)
prey  = P × 118.1 µg × 1.2 + L × 3.07 µg
        // × 1.2: growth of the protein held in the larval pool (about 510 × 59 µg × r)
        // and the 50 % lost on each larva eaten by triage (30–60 per gd)
```

At W = 1,000, L = 530 and P between 200 and 260 per gd (the range the probe's pupa counts and
eclosions allow): sugar 73.9–77.5 mg, prey 29.9–38.4 mg, **ratio 2.0–2.5; target 2.25.** The
probe's net values (2.52–2.62) sit at the upper end. Its sugar intake, 80 mg per gd while the colony
grew from about 720 to 1,000 workers, means about 80 µg per worker, above the 62 µg budget (a mean
activity factor near 2.9 instead of 2.2–2.5). That is a separate finding for Pass 4 to measure
(report the mean factor at 700–1,000 workers); it is not a reason to move the band.

Biology check (sourced, qualitative): *L. niger* lives mainly on honeydew, and on high-protein,
low-carbohydrate diets its workers die young (`dussutour2012`). A sugar : dry-prey ratio of 2.25 is
about 1 : 4 protein : carbohydrate (prey dry mass about 60 % protein, header of this file): a
low-protein diet, the healthy side.

**New definition.** B8 = sugar : prey **net intake by mass over the two game days that end at the
1,000-worker sample**, where intake is counted **at the piles** (every microgram that leaves a pile,
into a load or into a crop) and net means minus the growth of what the colony holds.

Why at the piles: a forager that drinks at a sugar pile fills its crop outside any delivery count.
Today that is about 13 µg per trip (about 0.1 on the ratio), but with the D3.3 fuel rule a forager
leaves on 0.3 of a crop and drinks about 105 µg at the pile, while drawing that much less from the
store; counting deliveries would then lower B8 by about a quarter without any change in what the
colony eats.

In `packages/tools/src/colony.ts` (tools only; no sim state, no hash):

```
// once, before the loop: stock = new Float64Array(pileCount); taken = [0, 0] (ng, by nutrient)
// per tick, around the step (T = world.tables, k = the tick the step runs):
for each pile p: stock[p] = T.pileStock[p]
c.sim.step()
for each pile p:
  renewed = (k % PILE_RENEW_PERIOD === 0 && T.pileRenewQ8[p] > 0 && stock[p] < T.pileCap[p])
            ? min(T.pileCap[p], stock[p] + ((T.pileRenewQ8[p] * PILE_RENEW_PERIOD) >> 8)) - stock[p]
            : 0
  d = stock[p] + renewed - T.pileStock[p]                   // the env phase renews before any take
  if (d > 0) taken[T.pileNutrient[p]] += d
// a tick on which a scenario event fired (cutNutrient zeroes the stock) is skipped: d is not a take
// every 100 ticks: push taken[SUGAR], taken[PREY] into the series with the other cumulative words

e  = i1000;  s = e - 2 * DAY / SAMPLE (144 samples);  B8 = null if s < 0
heldS(i) = storeSugarUg[i] + cropsSugarUg[i] + reservesSugarUg[i] + carriedSugarUg[i]   // µg
heldP(i) = storePreyUg[i] + carriedPreyUg[i]                                             // µg
netS = (takenS[e] - takenS[s]) / 1000 - (heldS(e) - heldS(s))                             // µg
netP = (takenP[e] - takenP[s]) / 1000 - (heldP(e) - heldP(s))
B8   = netP > 0 ? round4(netS / netP) : null
```

- Protein in larvae (`broodPreyUg`) and in the queen's buffer (`queenPreyUg`) is **not**
  subtracted: it is consumption in the demand above.
- Two game days, not one: the prey store swings by up to 13 mg in two game days (probe seed 3,
  the nurse swing of D3.4) against about 72 mg of prey intake.
- Keep the old cumulative ratio as an info row `B8cum` for one pass, so Pass 4 compares with Pass 3.

**Band.** Target 2.25 (was 1.87), band **1.8–2.8** (was 1.2–2.2), wide band **1.5–3.3** (was
1.0–2.8). The band keeps the old width of about ±0.5, now around the re-derived target. **Expected
median 2.5–2.7** (probe net 2.52–2.62, plus about 0.1 for the pile drink now counted). The
as-built cumulative 2.9 would still fail the median band, so the band still catches a colony whose prey allocation
lags, which is what B8 is for (it read 3.5 when larvae could not take up prey).

### D3.2 P1 and P2: famine ends only on protein from outside, and famine protein goes to late larvae

**Decision: one rule, "famine triage", with two clauses. Not (a), (b) or (c) as listed.**

**What goes wrong (from the Pass 3 census).** The famine flag clears when the prey store holds
`famineClearPortionsCount` (20) portions, 300 µg, or when no brood is left and the store holds one
portion. Cannibalism and triage after a protein cut return about 76 mg of protein to the store in
half a game day. That is 250 times the clear level, so the flag clears while no prey has come in,
and two things follow:

1. the queen is fed again (254 → 950 µg in 0.4 gd) and lays at 0.94 of the old rate at t = 1
   (P1 0.563; her eggs eclose from t = 4.6, which is P2b 0.09);
2. the recovered protein is spread over whatever larvae nurses find, including eggs that hatch
   after the cut and the youngest larvae. A larva fed from progress 0 ecloses 2.76 gd later, so
   eclosions continue in t = 2–3 (P2a 0.287).

Fix (a), a held flag, delays point 1 by one window and does nothing for point 2; the queen then
lays from t ≈ 1, still inside P1's read time. Fix (b), protein to larvae only, solves point 1 but
not point 2. Fix (c), a full brake while eggs exist and no larvae, releases as soon as the eggs
hatch into larvae that the recovered protein feeds. Both points have one cause: **the colony treats
its own recycled brood as income.**

**Biology (sourced in mechanism, the age bias to verify).** Workers eat brood when protein is short
(`holldobler1990`, §3.3); in founding *Solenopsis* colonies cannibalism turns brood back into
food for the rest (`tschinkel1993`). Brood development is controlled by the workers
(`schultner2017`). The specific claim that workers eat the young brood and feed the protein to the
larvae closest to pupation is the usual reading of brood cannibalism as triage, **not measured for
*L. niger* (verify, review item 24)**. Recycled protein is a loss (the D2 rule returns 50 %), so it
cannot pay for new brood: a colony that keeps laying on its own brood shrinks its brood every
cycle. Ending the famine only when protein arrives from outside is the rule that does not depend
on numbers.

**Rule (replaces the clear conditions of `updateFamine`; deterministic, integers only).**

1. **Income clause.** New ledger word per colony, `famineIncomeNg` (one hashed word in the COLONY
   section, next to `famine`; 15 → 16 words per colony).
   - When `famine` goes 0 → 1: `famineIncomeNg = 0`.
   - At a forager UNLOAD of a `PREY_LOAD` into the store (ants.ts `#forageInteract`, the
     `store.deposit` line), if `famine[colony] ≠ 0`:
     `famineIncomeNg = min(2^31 − 1, famineIncomeNg + amount)`. Cannibalism and triage deposits
     never add to it.
   - The flag clears (1 → 0) at a colony-phase update when
     `famineIncomeNg ≥ larvaFeedPortionNg × famineClearPortionsCount` (15 µg × 20 = 300 µg). One
     game prey load (450 µg at `preyRatio` 3) clears it.
   - Delete both old clear branches (store ≥ 20 portions; no brood and store ≥ 1 portion).
   - The set condition is unchanged: prey store ≤ `cannibalismStartStoreUgPrey` (15 µg) and a
     stalled larva.
2. **Feeding clause.** While `famine[colony] ≠ 0`, a nurse accepts a larva as a feeding target only
   if `broodProgress ≥ famineFeedMinProgressQ16` (the Q16 of `famineFeedMinLarvaProgressFraction`,
   below). The census (hungry share for the laying brake and
   the nurse stimulus) still counts every hungry larva; only the nurse's target test changes
   (`nurse.ts #findTarget`, the larva acceptance; one comparison). The queen is already skipped in
   a famine (`queenHooks.hungry`).

**New tunable.**

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `colony.famineFeedMinLarvaProgressFraction` | 0.7 | 0.5–0.85 | fraction of the larval stage | derived | des | yes | Q16 at load (45,875). A larva at progress p, fed through, ecloses at t = (1 − p) × 1.38 × s + 1.38 gd after the cut, where s is the slowdown of larval growth by late feeding. Measured s at 1,000 workers is 1.6 (522 larvae over 236 pupations per gd is 2.2 gd against 1.38); with feeding concentrated on few larvae, s ≈ 1.2. Eclosion before t = 2 needs p ≥ 1 − 0.62 / (1.38 s): 0.63 at s = 1.2, 0.72 at s = 1.6. 0.7 is the last third of the larval stage, about the last instar |

`famineClearPortionsCount` keeps its name and value (20) but now counts portions **delivered from
outside since the famine began**; update its description in `tuning.json` and the schema doc.

**Expected bands (derived).**

- **P1 (≤ 0.2):** the famine sets within about 0.1–0.25 gd of the cut (the store is emptied at the
  cut; larvae already 0.4 hungry stall within the 0.23 gd stall limit). From then her protein fill
  is 0 and stays 0. Satiety is an EMA over 0.5 gd: e^(−(1 − 0.2) / 0.5) ≈ 0.2 at t = 1, times a
  brake near its floor (every larva hungry: 0.25–0.5). **Expected 0.05–0.12.**
- **P2a (< 0.1 in t = 2–3):** only larvae at p ≥ 0.7 are fed after the onset; nominally they eclose
  by t = 1.8–1.9. The window catches the late ones. **Expected 0.02–0.08.**
- **P2b (≤ 0.02 in t = 4.5–5.5):** eggs laid after t ≈ 0.8 hatch into a famine that feeds only late
  larvae, so none completes, and laying is near 0 by then. **Expected 0–0.01.**
- **P3 (≤ 0.5):** more young larvae starve and are eaten; brood at t = 2 is the remaining pupae
  plus a few eggs. **Expected 0.1–0.3** (was 0.378).
- **P4a, P4b:** no change (sugar is not touched).
- **B1–B10, S, Q:** in a fed colony a famine episode now ends on the first prey delivery (one load
  is 450 µg, over the 300 µg clear level), where before it needed the store itself to reach 300 µg
  while nurses drained it. Episodes get shorter; no band should move outside noise. Stop and
  report if B6 or B7 moves by more than 0.05.

**2026-12-02 (lane PREDEPLOY-SIM): a floor under the income clause, `famineMaxDurationGameDays` = 3.**
The income clause has no end for a colony that never gets prey: the world has no prey it can reach,
or the prey ran out. The flag then stays set for ever, the queen is never fed (`queenHooks.hungry`)
and the nurses feed only late larvae. A famine now also clears 3 game days after it was set
(21,600 ticks), and is set again at once if a larva is still stalled and the store still at or
below `cannibalismStartStoreUgPrey`. Derivation, all from windows of this file:

- It must outlast the P rows: P1 is read at t = 1, P3 at t = 2, and a protein cut sets the famine
  within 0.1-0.25 gd of the cut. Two game days of famine at least, so the floor is above 2.25.
- It must outlast the time the colony needs to dispose of the stalled brood: stall limit 0.23 gd,
  then triage at 0.46 gd, a larval stage of 1.38 gd (two stages 2.76 gd). Three days is two larval
  stages, rounded up.
- It must not let eggs laid after the floor reach P2b: an egg laid at t >= 3 ecloses at t >= 6.5
  (Q2 3.68 gd egg to adult), after the P2b window (4.5-5.5).
- The queen's protein buffer is two satiety windows (1 gd): once fed again she needs about 1 gd to
  refill, so a colony in a recurring famine spends one day in three feeding her.

Range 0.5-14 gd (0.5 is one satiety window, shorter than the famine needs to show; 14 is half a
game year of 28 days, a famine that long is no floor). Hashed ledger word `famineSinceTick` (17 words per colony). The P rows
and the `m1-colony` gate were re-run with it (balance log, 2026-12-02).

### D3.3 S2: who starves first, the biology, and a default to build

**What the literature says.**

- **Foragers are the lean workers (sourced, `to verify`).** In *Temnothorax* (formerly
  *Leptothorax*) *albipennis*, workers with low fat reserves forage and corpulent workers stay
  inside with the brood (`blanchard2000`); in the same species, leaner workers are the ones that go
  out to forage (`robinson2012`). In *Pogonomyrmex* the foragers are the oldest workers, with the
  highest mortality, and have been called a "disposable caste" that the colony loses at the least
  cost (`porter1981`). The general pattern: workers move from brood care inside to foraging outside
  as they age (`holldobler1990`).
- **What this predicts under starvation (inference, not measured):** with less reserve and the
  highest metabolic rate (D2.1: foragers 3.5, nurses 2.7, idle 1.16 × rest), foragers should be the
  first to die once the shared stores are gone. I found no study that records the order of death
  by task in a starving *L. niger* colony (review item 25). Starved *L. niger* colonies send out
  more foragers and recruit more strongly (`mailleux2006`), so foragers keep walking outside while
  the colony starves, which is the spec's "loses foragers mid-trail".
- **The crop is the transport vessel (derived).** *L. niger* carries honeydew in the crop
  (`holldobler1990`, `wilson1971`). An outgoing forager with a full crop could not carry any home,
  so a real forager leaves with a crop that holds only what it needs for the trip.

**Why the model disagrees (from the Pass 3 census and the code).** The first 100 starvation deaths
were 31 resting idle ants, 64 nurses, 5 foragers. Foragers have three refills, each to a full crop:
two from the store, before going out (`#forageInteract` at LEAVE) and at the entrance on return
(`#crossHome`), and one at a sugar pile. An idle ant drinks only below 0.2 fill and not while it
rests; a nurse spends crop on larvae down to 0.6. So in the last game day before the store empties,
foragers hoard its sugar in full crops (165 µg at ×3.5 lasts 1.7 gd), and the inside ants run out
first. Every worker has the same reserve cap (15 µg), so the corpulence difference is absent, but
the reserve is a tenth of the crop: the full-crop refill is the cause.

**Default to build now: the forager fuel rule (derived; owner to confirm, see the question
below).** At LEAVE and at the entrance on return, a forager drinks only up to a fuel level, not to a
full crop:

```
fuel = (cropCap × forageFuelFillQ8) >> 8
room = fuel - crop;  if (room > 0) crop += store.withdraw(nest, SUGAR, room)
```

Drinking at a sugar pile stays a full top-up (that is the load a real forager brings home in its
crop; D2.1 already counts it as fill 1).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `colony.forageFuelFillFraction` | 0.3 | 0.25–0.5 | fraction of crop capacity | derived | des | yes | Q8 at load (77). Covers one search to `forageSearchMaxS` (150 s) and the walk back: 3,000 ticks × 3.89 ng (rest) × 3.5 (mean factor, out at 0.3 fill and back with a load) = 40.8 µg; 0.3 × 150 µg = 45 µg, plus the 15 µg reserve. Below 0.25 a prey-only forager on a long search would reach its reserve |

Expected effect (derived, measured in the recipe):

- In a fed colony nothing visible changes. Foragers hold 45 µg instead of up to 150 µg between pile
  visits; the store keeps the difference, so it is a little fuller at the cut (about 290 foragers
  × 105 µg ≈ 30 mg at 1,000 workers).
- After a sugar cut, foragers leave on 45 µg and burn about 98 µg per game day outside. Once the
  store is empty a forager lasts at most (45 + 15) / 98 = 0.6 gd; an idle ant that drank last at
  the 0.2 threshold lasts (30 + 15) / 32 = 1.4 gd, a nurse with its 90 µg keep-back 1.4 gd. The
  forage stimulus is at its maximum (store empty), so foragers keep going out until the give-up
  rules bring them in. **Expected S2 ≥ 0.5; S1 0.9–1.6** (first deaths move to just after the store
  empties); S3 and S4 unchanged.
- B8: unchanged in expectation, because D3.1 counts at the pile (a store withdrawal becomes a pile
  drink; what the colony eats is the same).

**If the owner rejects the rule (fallback, no code):** S2 becomes info-only (reported, never
judged), with the text "the first starvation deaths after a sugar cut are inside ants (nurses and
idle) in the model; foragers are not modelled as lean". The spec line "loses foragers mid-trail"
would then need a different visual (a forager slowing outside, the starving flag) rather than
deaths.

**Not chosen:** raising `idleFeedBelowFillFraction` (0.2 → 0.5) or the nurse keep-back (0.6 → 0.8).
Both move sugar from the store into inside crops sooner, so the store empties earlier, while
foragers still refill to full at the store and at the entrance; they shift who holds the last
sugar but keep the forager privilege. They also change B4 (idle ants walk to the store more often).

**Owner question (D3.7 Q1).** The S2 band stays as D2 defined it, pending the answer.

### D3.4 The three FIX2 data deviations, and the nurse swing

| Deviation | Decision | Reason |
| --- | --- | --- |
| `larvaePerNurseCount` 12 → 2 | **Accepted** (derived) | It normalises the nurse stimulus, so it must be the larvae one nurse keeps fed, not a crop limit. A larva needs 8 portions in 1.38 gd = 5.8 per gd; a nurse delivers at most 22 portions per gd at 4 portions per trip (D2.2 a), so 3.8 larvae at full duty and about 2.7 at the measured duty. 12 deadlocks a young colony (balance log, Pass 3 finding). Range 2–3 |
| `layBrakeHungryShareStartFraction` 0.3 → 0.45, `layBrakeHungryShareFullFraction` 0.6 → 0.75 | **Accepted** (game choice, measured) | D2 derived h0 from D / (1,240 + D), which assumes larvae are served continuously. Nurses serve in cohorts (4-portion trips, a swinging nurse count), so a healthy colony measures 0.30–0.45 hungry; h0 belongs at the top of the healthy range. h1 stays 0.30 above h0. The D2 derivation text is superseded by this calibration |
| Sugar piles ×1.25 over R.3 (stock and cap 93.75 mg, renew 46.875 mg per gd per pile) | **Accepted** (derived and measured) | D2.4 predicted about 1,550 workers at ×1.25; measured median B10 1,595 (20/20 in band). Supply 3 × 46.875 = 140.6 mg per gd = 1.68 × the 83.8 mg demand at 1,000 workers, the "about 1.6 × demand" of §5.3. ×1.5 measured 2,326, over the band: delivery is closer to 100 % than D2.4's 80 % assumption |

**Nurse swing (0–400 of 1,500 within a game day): damping deferred out of the M1 gate.** No band
depends on it (B4, B5, B6 pass), and D3.2 changes how often the prey store empties, which is half
of the cause. Recorded rule for the M1 polish lane, so it is ready:

- Cause: the nurse stimulus `hungry / ((nurses + 1) × L)` jumps when hungry larvae build up, all
  idle ants see it in the same window, a 4-portion trip each empties a 5 mg prey store, and the
  stimulus drops to 0 below one portion, so they all quit.
- Rule (supply-capped stimulus, derived): replace `hungry` by
  `min(hungry, L × floor(storePreyNg / (larvaFeedPortionNg × nursePortionsPerTripCount)))`, so the
  colony recruits nurses only for the trips its prey store can fill. At a 5 mg store that is
  83 trips, about 83 nurses. The existing "0 below one portion" is the special case of this cap.
- Test: in a fixed census with 1,000 hungry larvae and a 5 mg store, the stimulus equals the one
  for 166 hungry larvae; the nurse count over one game day stays within ±30 % of its mean.

### D3.5 Bands after D3

| Id | Change |
| --- | --- |
| B8 | Net intake over the 2 gd ending at 1,000 workers, counted at the piles (D3.1). Target 1.87 → 2.25, band 1.2–2.2 → 1.8–2.8, wide 1.0–2.8 → 1.5–3.3; expected 2.5–2.7 |
| P1, P2a, P2b, P3 | Bands unchanged; expected 0.05–0.12, 0.02–0.08, 0–0.01, 0.1–0.3 after D3.2 |
| S2 | Definition unchanged (D2.3); judged if the owner accepts D3.3, info-only otherwise |
| All others | Unchanged |

### D3.6 Implementation recipe (one developer lane: sim, data, tools)

Integers only (ADR-002), no allocation in the tick path. Each step is a failing-test commit, then
the change. Both goldens (`trail-toy`, `war-duel`) should keep their hash: every change lives in
living-colony systems or in the tools. If a golden moves, stop and report. Measurements with
`fm colony` as in Pass 3; quote the load average.

1. **D3.1 B8 net intake (tools only).**
   - Failing test first: a unit test of a new pure function in `packages/tools/src/colony.ts`,
     `netIntakeRatio(takenS, takenP, heldS, heldP, e, windowSamples)`, on a synthetic series where
     intake is 140 / 45 mg per gd and the sugar holdings grow by 50 mg per gd: it must return
     (140 − 50) / 45 = 2.0, where intake alone gives 3.11. A second case: s < 0 returns null. A
     third: a pile-take counter test on a tiny scenario, where one forager takes a load and drinks
     at a sugar pile on a renewal tick, and the counter equals load plus drink exactly.
   - Then: the per-tick pile-take counter in `measureSeed` (one preallocated `Float64Array` of pile
     stocks, two cumulative numbers), sampled every 100 ticks; B8 from the D3.1 formula; the band
     to 2.25 / 1.8–2.8 / 1.5–3.3; info row `B8cum` (the old rule) for one pass.
   - Run: `fm colony m1-colony --seeds 20 --days 40`. Expect B8 2.5–2.7, inside 1.8–2.8; every
     other row identical to Pass 3 (tools change only). Report the mean activity factor at
     700–1,000 workers (D3.1 finding).
2. **D3.2 income clause (sim).**
   - Failing tests first (`brood.test.ts` or `colony.test.ts`): (i) famine set, cannibalism returns
     ≥ 20 portions to the store, no delivery: the flag stays 1 through 2 game days; (ii) a forager
     UNLOAD of one prey load during the famine clears it at the next update; (iii) no brood left
     and 1 mg in the store from cannibalism: the flag stays 1 (the old branch would clear it);
     (iv) the ledger word is in the hash (two runs that differ only in the income word hash
     differently).
   - Then: ledger word `famineIncomeNg` (COLONY section, 16 words per colony; update the
     hash-section test), the UNLOAD hook, the new clear condition, delete the two old branches;
     tuning description of `famineClearPortionsCount`.
3. **D3.2 feeding clause (sim, data).**
   - Failing test first (`nurse` test): during a famine a nurse with a portion skips a hungry larva
     at progress 0.5 and feeds one at 0.8; outside a famine it takes the first it finds (either).
   - Then: tuning `colony.famineFeedMinLarvaProgressFraction` 0.7 (schema, validator,
     `colony-tuning.ts` to Q16), one comparison in `#findTarget`.
   - Run: `fm colony m1-protein-cut --seeds 8 --days 32`. Expect
     P1 ≤ 0.12, P2a ≤ 0.08, P2b ≤ 0.01, P3 ≤ 0.3, P4 unchanged. If P2a is over 0.1, raise the
     fraction to 0.8 (data only) and re-run; report both.
4. **D3.3 forager fuel rule (sim, data).** Build only if the owner has not rejected it by the time
   steps 1–3 are merged; it is the default.
   - Failing tests first: a forager at LEAVE with an empty crop and a full store leaves with
     `crop = (cap × 77) >> 8`; a forager at LEAVE with crop above that keeps its crop (no
     withdrawal); the entrance refill on return obeys the same cap; at a sugar pile the drink
     still fills the crop.
   - Then: tuning `colony.forageFuelFillFraction` 0.3 (Q8 at load), the two refill sites in
     `ants.ts` (`#forageInteract` LEAVE, `#crossHome`).
   - Run: `fm colony m1-sugar-cut --seeds 8 --days 32`. Expect S2 ≥ 0.5, S1 in 0.5–2.5
     (0.9–1.6 expected), S3 and S4 pass. Then `fm colony m1-colony --seeds 20 --days 40 --gate`:
     B4, B5, B8 and B10 must still pass (the store holds about 30 mg more at 1,000 workers).
5. **Gate and log.** All four scenarios (`m1-colony` 20 seeds × 40 gd; the three cut scenarios
   8 seeds × 32 gd), results appended to `m1-balance-log.md` as "Pass 4", with before/after
   columns against Pass 3. `fm budget` must still pass. Benchmark as in Pass 3.
6. **Not in this lane:** nurse-swing damping (D3.4, M1 polish); B9 (trophallaxis spread).

**Expected band status after step 5:** every judged row passes, S2 subject to the owner's answer;
B9 still unmeasured.

### D3.7 Owner questions

1. **S2:** should the first ants to starve after a sugar cut be foragers (build the fuel rule,
   D3.3, the default), or do you accept that inside ants starve first, as the model shows now
   (S2 becomes info-only)?

### D3.8 Review list additions (§12.2)

24. Whether *L. niger* workers under protein shortage eat the young brood and feed the protein to
    the larvae closest to pupation (the D3.2 feeding clause), and at which larval stage.
25. Order of death by task in a starving *L. niger* colony (foragers, nurses, callows); fat
    content of *L. niger* foragers against nurses.
26. Crop content of outgoing *L. niger* foragers (the 0.3 fuel fill of D3.3).
