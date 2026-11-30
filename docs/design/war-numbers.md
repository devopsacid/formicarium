# War numbers: two-colony combat, alarm, territory, raids and the `fm war` gate

- Status: Draft for the two-colony war slice (plan M4.1/M4.2 early version, ADR-011). Owner: game-designer.
- Date: 2026-11-30 (lane WAR-D); aligned with ADR-011 the same day (section 9).
- Read with: `docs/spec.md` §4 and §8; `docs/adr/001-time-scales.md`; `docs/adr/002-determinism.md`;
  `docs/adr/005-data-schema-and-units.md`; `docs/adr/011-two-colony-war-slice.md` (lane WAR-A; it took
  number 011 because ADR-009 reserves 010); `docs/design/m1-colony-numbers.md` (format and *L. niger* body values);
  `docs/design/bibliography.md` (source keys; the entries this file adds are in the section "Entries added
  by the war-numbers lane").
- Consumers: the sim lane (WAR-S) transcribes **section 9** (the values under the binding ADR-011 key
  names) into `packages/data/src/war.json` and section 3 into `scenarios-war.json`. Sections 2 and 3 give
  the reasoning in this file's own key names; the tools lane builds `fm war` against section 4; the client lane moves
  section 5 into `packages/ui/src/i18n/en.ts` and `sk.ts`.
- This file does not change code, `tuning.json` or `scenarios.json`.

## 0. How to read this file

This file was written **with web access**. Every source in section 1 was looked up on 2026-11-30
(Crossref, OpenAlex, Semantic Scholar, Europe PMC full text). The bibliography gives each new entry one of
two statuses: `verified` if I read the full text or the published abstract and the claim used here is in
it, or `to verify` if I saw the metadata only. No figure is taken from a `to verify` entry. Where a
figure comes through a secondary source, the row names both.

**Columns.** Parameter tables use the columns of `m1-colony-numbers.md` §0: `id`, `value`, `range`,
`unit`, `source`, `class`, `note`. `class` replaces `conf` and says where the value comes from:

| Class | Meaning |
| --- | --- |
| `src` | sourced: the value or its range is reported in the cited work |
| `der` | derived: computed from sourced values, formula in the note |
| `game` | game choice: no published value applies, or biology is deliberately changed for play; reasoning in the note |

**Units and suffixes.** These follow ADR-005 §3 (`S` real seconds = sim seconds, behaviour class; `Cm`,
`CmS`, `Units`, `Q8`, `Count`, `Fraction`, `Ratio`, `Bam`, `D`). Two suffixes are new and would need an
ADR-005 addendum; ADR-011 avoids them (health is `hpUnits`, rates are per check), see section 9 and Q1:

| New suffix | Meaning | Runtime form |
| --- | --- | --- |
| `Hp` | hit points, an integer health scale (an *L. niger* worker has 1,000) | Int16 or Int32, as is |
| `PerS` | a rate per real second (behaviour class): mean events per second | per tick `round(rate / 10 × 65,536)` as a Q16 Bernoulli probability, so the mean rate is exact |

A `…Q8` value that is a probability is checked once per evaluation (`combatEvalPeriodTicks`, one second),
not every tick. Fractions and ratios become Q8 at load (`round(x × 256)`), as ADR-005 says.

**Time scale of combat (decision for the architect, like C5 in the M1 file).** Fighting is behaviour
class, so a real fight would last as long in the game at 1× as it does in nature. Real battles last tens
of minutes to hours: artificially started *Tetramorium* battles 25–88 min (mean 44 min, n = 10;
`plowes2008` via `moss2022`), *Lasius* group fights in a dish still had survivors on both sides after 5 h
(`santarlasci2014`). The owner wants a 300 vs 300 battle to last 3–10 real minutes at 1×. This file
therefore **compresses lethal combat about 5–10× against nature** (game choice): one-on-one fights that
kill take about 25 s, at the short end of the real dyad duration of "tens of seconds to tens of minutes"
(`moss2022`). Movement, pheromone trails and recruitment stay at real speed.

---

## 1. Combat biology (sources)

### 1.1 Lanchester's laws in ants

Lanchester's models give the casualty rate of two fighting groups. In the **linear law** only the front
fights (one-on-one duels, or a frontage), so fighting strength rises linearly with numbers. In the
**square law** everyone fights at once and the larger side can gang up, so strength rises with the square
of numbers. The generalised form used in the ant literature is

```
(m0^θ − mt^θ) / (n0^θ − nt^θ) = αn / αm
```

with m and n the two armies at the start (0) and at time t, α the individual fighting strength, and θ
between 1 (linear) and 2 (square) (`lymbery2023`, Eq. 1). For equal individuals and a fight to the end,
the survivors of the larger army are `(NA^θ − NB^θ)^(1/θ)`: √(NA² − NB²) under the square law,
NA − NB under the linear law.

| Finding | Source | Status |
| --- | --- | --- |
| Lanchester's laws were first applied to ants by Franks & Partridge: numerically superior colonies should fight in the open where all can engage (square law); outnumbered colonies should restrict the battlefield to one-on-one fights (linear law). | `franks1993` (metadata only), as summarised in `champer2024` | src |
| Fire ant (*Solenopsis invicta*) staged battles at different ratios did **not** fit the square law; group fighting ability was about linear in group size. | `plowes2005` | src |
| The fire-ant estimate is θ = 1.04; in the termite *Nasutitermes corniger* θ = 1.7, between the two laws. | `lymbery2023` (citing Plowes & Adams 2005 and Clifton et al. 2022) | src |
| Meat ants (*Iridomyrmex purpureus*) against Argentine ants (*Linepithema humile*): fatalities of the strong meat ants were lower in complex arenas than in simple open ones; complex terrain favours strong soldiers, open terrain favours numbers. | `lymbery2023` | src |
| In a field experiment with food platforms, small ants dominated by numbers where many could fight at once (square-law setup) and large ants dominated where only one-on-one fights were possible (linear-law setup). | `mcglynn2000` | src |
| Modified attrition models predict that numbers matter less and individual prowess more than in Lanchester's original models; the square law overestimates the value of numbers, with diminishing returns for a large numerical advantage. | `adams2003` | src |
| Review table: acacia ants, fire ants and one wood-ant study came out linear; another wood-ant study and termites between the two; meat ants square. Lanchester's laws are "a good starting point" but often fall short. | `champer2024` | src |
| *Formica rufa* group fights: larger groups had higher total aggression, but individuals in **smaller** groups fought harder per capita; attrition was highest against large groups of large individuals. | `batchelor2011` | src |
| *Lasius neglectus* vs *L. paralienus*, 10 vs 10 in a 10 cm dish: after 5 h there were survivors on both sides (for example 7.6 vs 3.6 survivors, means of 5 runs); fighting groups of up to three ants formed and broke apart. | `santarlasci2014` | src |

**Design consequence (game choice, deliberate).** Real ants mostly sit between the two laws, closer to
linear (θ ≈ 1.0–1.7). The spec (§8) and the owner want numbers to dominate in the open, so the game aims
at **θ ≈ 1.6–2.2 on open ground** and expects lower θ at nest entrances, where only the front can fight.
The square-law gate on `war-arena-2to1` and the outnumbered gate (section 4) measure this. The field guide must not say that real ants follow the
square law; it can say that numbers matter most in the open and the linear law fits narrow places
(`mcglynn2000`, `lymbery2023`).

### 1.2 Fight mechanics: holding, injury, death

| Finding | Source | Status |
| --- | --- | --- |
| Ants immobilise an enemy by seizing its appendages; several workers pulling on the legs spread-eagle it while others bite or sting. | `holldobler1990` (general, no page); for *Tetramorium*, "multiple workers will restrain the target while others sting and dismember it" (`moss2022`) | src (qualitative) |
| *Tetramorium* intraspecific battles: workers lock in dyads by the mandibles; dyads form and dissolve over tens of seconds to tens of minutes; the front moves between the two nest entrances; artificially started battles last 25–88 min (mean 44, n = 10); a few dozen to about a hundred dead out of thousands of fighters. | `moss2022` citing Plowes 2008 and Schultz 1980; `plowes2008` (abstract); `hoover2016` ("fights last for many hours during which few, if any, ants die") | src |
| *Tetramorium* against other species fights to kill; after winning a fight for food it may push on and attack the nest. | `moss2022` | src |
| The battle zone moves towards the colony with the weaker recruitment, because each new wave of recruits walks through the battle looking for opponents. | `plowes2008` (abstract) | src |
| Injured ants walk slower. | — | game (spec §8); no source opened |
| Enemy corpses are carried into the nest as prey by some species (for example wood ants). | `holldobler1990` (general) | src (qualitative), verify |

### 1.3 Aggression, recognition, home ground

| Finding | Source | Status |
| --- | --- | --- |
| Ants tell nestmates from non-nestmates by cuticular hydrocarbons (CHC); *L. niger* CHC profiles are also found on nest material and in its marked home range, and ants must learn context-dependent odours. | `lenoir2009` (metadata and summary only), `holldobler1990` | src (qualitative), verify |
| *L. niger*: the proportion of ants that fight rather than flee rises with the number of nestmates around them (more fighting at aphids and busy trails, less for lone walkers); the cue is the nearby nestmates, not the resource. | `sakata2001` | src |
| *L. niger*: overt aggression towards non-nestmates does not change with relatedness or distance; no dear-enemy effect; a nasty-neighbour effect "might occur"; antennation and jerking look like a negotiation phase before aggression. | `czaczkes2024` | src |
| Nasty neighbours: weaver ants recognise more neighbour workers as aliens and attack neighbours harder than strangers (`newey2010`); *Liometopum microcephalum* is more aggressive to neighbours than to distant colonies (`keresztes2020`). The review lists studies on both sides (dear enemy in some species). | `newey2010`, `keresztes2020`, `champer2024` | src |
| Home ground: *Cataglyphis* ants are very aggressive near their nest and not on far foraging trips; the path integrator's estimate of nest distance sets the level. | `knaden2004` | src |
| *L. niger* home-range marking: footprints on explored ground; over a marked area food is found sooner and scouts recruit more. Marking did not show colony specificity in eliciting aggression, so it is home-range rather than territorial marking. | `devigne2004`, `devigne2002` (summaries only) | src (qualitative), verify |
| *Tetramorium* marks home range with a pheromone that is species-specific but not colony-specific; workers show heightened aggression against other species inside marked areas. | `moss2022` citing Cammaerts & Cammaerts 2000 | src |

**Design consequence.** Engagement chance rises with nearby nestmates (Sakata) and on home ground
(Knaden & Wehner; spec +20 %). The game's territory marks are per colony, which is a simplification: real
*L. niger* and *Tetramorium* marks are not colony-specific (game choice, noted for the field guide).

### 1.4 Alarm pheromone

| Finding | Source | Status |
| --- | --- | --- |
| Higher formicines (including *Lasius*) base alarm and defence on mandibular-gland terpenes and Dufour's-gland alkanes; the C9–C13 alkanes (undecane is C11) double as alarm pheromones; the active space reaches over **centimetres and is short-lived**; *Lasius alienus* shows a "panic" alarm, other formicines an "aggressive" one. | `wilson1971b` | src |
| In *Formica*, Dufour's-gland hydrocarbons (mainly undecane, "hendecane") act as wetting agents that make formic acid toxic; formic acid alone is fairly harmless. | `lofqvist1977` | src (rel) |
| Formicine ants spray formic acid at intruders, and it also serves as alarm pheromone. | `kannan2022` citing Wilson & Regnier 1971 | src |
| *Pogonomyrmex* alarm pheromone stays active for **about 35 s over about 6 cm**; ants then stop acting aggressively unless it is released again. | `kannan2022` citing `wilson1965` | src (gen) |
| *Tetramorium* recruits to fights with poison-gland trail pheromone and by leading groups of nestmates, then shifts from group to mass recruitment. | `plowes2008`, `moss2022` | src |

**Not found:** a measured alarm radius or fade time for *L. niger* itself, and the exact *L. niger*
alarm blend. Both are on the review list (section 7).

---

## 2. Tuning keys

These are the design keys in this file's own names, with the reasoning. ADR-011 fixed a smaller schema
(`war.json`); section 9 maps every value onto it and lists the keys that have no ADR-011 home. The
table values are the *L. niger* defaults; per-species values are in section 3.3.

### 2.1 Contact and engagement

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `combatDetectRangeCm` | 3 | 2–4 | cm | `antennaReachCm` | der | Enemies are noticed at antenna reach (M0 value 3 cm). Inside this range the ant turns towards or away from the enemy. |
| `combatContactRangeCm` | 0.6 | 0.4–1.0 | cm | `contactRadiusCm` | der | Grip range, one body length plus mandibles; equal to the M1 contact radius (0.6 cm) so one spatial query serves both. |
| `combatEvalPeriodTicks` | 10 | 5–20 | ticks | — | game | Engage, flee and break-free checks once per second per ant, staggered by `index mod 10`, so the cost is spread over ticks. Damage still applies every tick. |
| `engageBaseQ8` | 90 | 51–128 | Q8 (0.35) | `sakata2001` | src/game | Chance per check that a lone ant in contact with an enemy grips it. Sakata: most lone *L. niger* walkers did not fight, so below 0.5. |
| `engagePerNestmateQ8` | 26 | 13–38 | Q8 (0.10) per nestmate | `sakata2001` | game | Added per own ant within `localAdvantageRadiusCm`, up to `localCountCap`. With 3 nestmates the chance passes 0.5, as Sakata saw at busy trails. |
| `engageAlarmBonusQ8` | 64 | 32–96 | Q8 (+0.25) | `wilson1971b` | game | Added when the ant's cell holds own-colony alarm ≥ `alarmFollowMinUnits`. |
| `engageHomeMultQ8` | 307 | 256–358 | Q8 (×1.2) | spec §8, `knaden2004` | game | Multiplies the engage chance on home ground (section 2.6). Spec: +20 % aggression, not more damage. |
| `engageMaxQ8` | 243 | 230–255 | Q8 (0.95) | — | game | Cap after all bonuses, so a few ants always turn away. |
| `maxHoldersCount` | 6 | 4–6 | ants | spec §8, `holldobler1990` | src/game | One holder per leg. A seventh attacker cannot grip this victim and looks for another enemy in range. |
| `heldSpeedFraction1` | 0.3 | 0.2–0.5 | fraction | — | game | Victim with one holder is slowed (dragged in a tug of war). Holders do not move while holding. |
| `heldSpeedFraction2` | 0 | 0 | fraction | `holldobler1990`, `moss2022` | src | Two or more holders: spread-eagled, cannot move. |
| `localAdvantageRadiusCm` | 4 | 3–6 | cm | — | game | Radius for counting own (F, including self) and enemy (E) ants for the local-advantage factor, the engage bonus and the flee rule. Two field cells. |
| `localCountCap` | 15 | 8–15 | ants | — | game | Both counts are capped, so the factor is a 16 × 16 table and the spatial query stops early (`queryScanMaxCount` is 16). |

### 2.2 Damage, health, injury, death

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `antHealthHp` | 1000 | — | hp | — | game | Health scale of an *L. niger* worker. Integer. |
| `biteDamageHp` | 100 | 50–150 | hp per hit | — | game | Ten hits kill an unhurt *L. niger*. Scaled by the local-advantage factor (2.3) at the hit: `dmg = (biteDamageHp × factorQ8) >> 8`. |
| `biteHitsPerS` | 0.4 | 0.2–0.8 | hits per second | — | game | Mean bite rate of an ant in an engagement (a holder bites its victim; a held ant bites one of its holders, chosen at grip time). Runtime: Q16 per tick = 2,621. Mean 40 hp/s, so a one-on-one fight kills in about 25 s, the short end of real dyad durations (`moss2022`), see §0 "time scale". |
| `damageApplyMode` | `twoPhase` | — | — | — | game | All hits of a tick are summed into a damage column first and applied afterwards, so the order in which ants are processed cannot favour colony A or lower ids. Required for the symmetric gate. |
| `injuredBelowHpFraction` | 0.5 | 0.3–0.6 | fraction of max hp | spec §8 | game | Below this the ant is injured. |
| `injurySpeedFraction` | 0.6 | 0.4–0.8 | fraction of speed | spec §8 | game | Speed multiplier when injured. Real ants lose legs in fights; no measured *Lasius* value found. |
| `healPerS` | 0 | 0 | hp per second | — | game | No healing in the slice (ants do not regrow legs). M4 may add slow healing in the nest. |
| `deathAlarmUnits` | 20 | 10–40 | units | — | game | One-off alarm deposit where an ant dies (a crushed ant releases its glands). |
| `corpseFoodUnits` | 3 | 1–5 | food units | `workerDryMassMg`, `preyLoadUgPrey` | der | An *L. niger* corpse is 0.46 mg dry; one M1 prey load is 0.15 mg; 0.46 / 0.15 ≈ 3. Delivered to the nest it counts 3 units, carried as one load. |
| `corpseCarrySpeedFraction` | 0.75 | 0.6–0.9 | fraction of speed | — | game | A corpse is about the carrier's own mass, heavy for solo transport (M1 C3). |
| `corpseLifetimeS` | 1200 | 600–2400 | s | — | game | An uncollected corpse vanishes after 20 min at 1×; longer than a battle, so most enemy dead get carried home. Own-colony corpses are not food in the slice; they just decay (undertaking is the M1 system). |
| `corpseTrailQualityQ8` | 200 | 128–255 | Q8 | `beckers1993` (trail scaled with quality) | game | An ant carrying an enemy corpse home lays food trail as for a pile of this quality. This is how the battlefield recruits: the corpse traffic lays a trail to the fight. |

### 2.3 Local-advantage factor

The spec says damage is scaled by a local-advantage factor that rises with the ratio of nearby nestmates
to enemies, capped at 3. Analysis (game choice, to be confirmed by the gate):

- If every ant in a melee takes part, the up-to-six-holders rule already gives the square law: the larger
  side grips each victim with more holders, so its kill rate is proportional to its numbers. A strong
  factor on top would push θ above 2 (each side's loss-ratio exponent adds up).
- If ants arrive in a trickle and many are not in contact, the base melee is closer to linear.
- In the slice, foragers arrive along trails in a stream, so the base melee is expected to sit around
  θ ≈ 1.5 on open ground and nearer 1 at entrances. A fourth-root factor on each side adds about 0.5.

Formula (integer only):

```
F = min(own ants within localAdvantageRadiusCm, including self, localCountCap)   // >= 1
E = min(enemy ants within localAdvantageRadiusCm, localCountCap)                  // >= 1 when fighting
factorQ8 = clamp( root_k( (F << 16) / E ) ... scaled to Q8, localAdvantageMinQ8, localAdvantageMaxQ8 )
```

The sim lane builds the table `LOCAL_ADVANTAGE_Q8[F][E]` (16 × 16) at init with the integer square root
(ADR-002 allows `Math.sqrt` and integer helpers): for `localAdvantageRoot = 4`,
`factorQ8[F][E] = isqrt(isqrt((F × 2^32) / E))` with integer division at each step, then clamped.

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `localAdvantageRoot` | 4 | 0, 1, 2, 4 | root | — | game | factor = (F/E)^(1/root); 0 switches the factor off (factor 1). 4 is the default; use 2 if the gate measures θ below 1.5, and 0 if above 2.2. |
| `localAdvantageMinQ8` | 128 | 85–256 | Q8 (0.5) | — | game | Floor for a badly outnumbered ant. |
| `localAdvantageMaxQ8` | 768 | 512–768 | Q8 (3.0) | spec §8 | src (spec) | Cap of 3 from the spec. With root 4 it is never reached (15:1 gives 1.97); it matters if the root is lowered. |

Example values with root 4: F:E = 1:1 → 1.00, 2:1 → 1.19, 3:1 → 1.32, 1:2 → 0.84, 1:3 → 0.76.

### 2.4 Flee, break free, retreat

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `fleeBelowHpFraction` | 0.3 | 0.2–0.4 | fraction of max hp | `batchelor2011` (attrition and behaviour change with relative strength) | game | Below this an injured ant tries to leave the fight and walk home. |
| `fleeOutnumberedRatioQ8` | 640 | 512–768 | Q8 (E/F ≥ 2.5) | `sakata2001` | game | A free (not held) ant flees when enemies outnumber nestmates 2.5:1 inside `localAdvantageRadiusCm`. |
| `fleeHomeMultQ8` | 307 | 256–358 | Q8 (×1.2) | spec §8 | game | On home ground the ratio needed to flee is multiplied by 1.2 (3:1), so ants hold their ground longer. |
| `breakFreeProb1Q8` | 64 | 32–128 | Q8 (0.25) per check | — | game | Chance per second that an ant with exactly one holder breaks free (only when fleeing). With two or more holders it cannot break free. |
| `fleeingIgnoreS` | 10 | 5–20 | s | — | game | A fleeing ant does not engage for this long and walks home with the M0 return behaviour; it drops any load. |

### 2.5 Alarm pheromone (one field per colony)

Two new field types, `alarmA` and `alarmB` (ADR-011: `PheromoneType.Alarm` = 2, one field per colony). The
field cell is 2 cm and diffusion runs every 5 ticks (0.5 s) with the explicit 5-point stencil of
`fields.ts`, so the physical diffusivity is `diffusionD × 4 cm² / 0.5 s = 8 × diffusionD` cm²/s.

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `fields.types.alarm.halfLifeS` | 8 | 5–15 | s | `wilson1971b`, `kannan2022` (`wilson1965`) | der/game | Real alarm fades in about 35 s (*Pogonomyrmex*); formicine alarm is short-lived. A half-life of 8 s takes one deposit to 1/20 in 35 s. |
| `fields.types.alarm.diffusionD` | 0.2 | 0.1–0.24 | per diffusion step | `kannan2022` (`wilson1965`) | der | 1.6 cm²/s; rms spread √(4 × 1.6 × 10) ≈ 8 cm in 10 s, close to the 6 cm active space. Must stay below 0.25 (stencil stability). |
| `fields.types.alarm.floorUnits` | 0.005 | — | units | — | game | Below this a cell is zero. |
| `fields.types.alarm.chunkFreeSumUnits` | 0.05 | — | units | — | game | As the M0 types. |
| `fields.types.alarm.maxUnits` | 100 | — | units | — | game | As the M0 types. |
| `fields.types.alarm.brushMaxDepositUnits` | 10 | — | units | — | game | Player alarm brush (M4.9). |
| `alarmDepositUnitsPerS` | 4 | 2–8 | units per second | — | game | Deposited by every ant in an engagement (holder or held), queued like trail deposits. One fighter keeps about 4 × 11.5 s ≈ 46 units in the field, enough to recruit within about 6–8 cm; ten fighters reach about 15–20 cm. The recruit radius therefore grows with the battle, the positive feedback seen in *Tetramorium* wars (`hoover2016`, `plowes2008`). |
| `alarmFollowMinUnits` | 0.1 | 0.05–0.2 | units | — | game | Own-colony alarm above this attracts free ants (not carrying, not fleeing) and gives the engage bonus. |
| `alarmFollowTurnBam` | 3000 | 2000–4000 | BAM per tick | `followTurnBam` (2600) | game | Gradient climbing, a little stronger than trail following. |
| `alarmNestRecruitRadiusCm` | 20 | 10–30 | cm | — | game | Alarm-to-nest recruitment: if own alarm ≥ `alarmFollowMinUnits` anywhere within this radius of the own entrance (sampled at the entrance cell and its 8 neighbours at 10 cm), ants inside the nest leave. |
| `alarmNestLeaveProbQ8` | 77 | 51–128 | Q8 (0.3) per check | `recruitLeaveProb` (0.25) | game | Per-second chance that a nest ant leaves while the nest is alarmed. This is how defenders pour out during a raid. |

The enemy's alarm is invisible to an ant (colony-specific field, game choice). *L. niger* belongs to the
subgenus where Wilson & Regnier saw "panic" alarm in *L. alienus*; whether *L. niger* panics or attacks is
on the review list. The game uses the aggressive form because Sakata saw *L. niger* fight when nestmates
are around.

### 2.6 Territory marks and home ground

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `fields.types.territory.halfLifeS` | 1800 | 1200–3600 | s | spec §8 ("marks fade over a game day") | game | One field per colony. After 7,200 s (a game day) a mark is down to 1/16. Real CHC footprints last longer (`devigne2004`, not quantified here). |
| `fields.types.territory.diffusionD` | 0.005 | 0–0.01 | per step | — | game | Almost none; marks stay where ants walked. |
| `fields.types.territory.floorUnits` | 0.01 | — | units | — | game | |
| `fields.types.territory.maxUnits` | 20 | — | units | — | game | |
| `territoryDepositUnits` | 0.02 | 0.01–0.05 | units per deposit | `devigne2002`, `lenoir2009` | game | Every ant on the surface (any state) deposits once per second (on its evaluation tick). An ant crossing a 2 cm cell leaves about 0.013 units; a cell crossed by one ant every 2 min holds about 0.3 units at steady state. |
| `territoryHomeMinUnits` | 0.3 | 0.1–0.5 | units | — | game | The ant is on home ground when its own territory at its cell is at least this … |
| `territoryHomeRatioQ8` | 384 | 256–512 | Q8 (×1.5) | — | game | … and at least 1.5 × the enemy's territory there. Contested ground between the nests is home to neither. |
| home-ground bonus | `engageHomeMultQ8`, `fleeHomeMultQ8` | — | — | spec §8, `knaden2004`, `sakata2001` | game | ×1.2 on engaging and on the ratio needed to flee. No damage bonus (spec). |

Memory note for ADR-011 and M4.1: five field types per colony (food trail, home, no entry, alarm, territory) are
ten per world in a two-colony scenario. Territory covers large areas, so `chunkCap` (1,024) must be
checked against the 2 × 5,000 benchmark map.

### 2.7 Raids and nest elimination

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `raidZoneRadiusCm` | 60 | 40–100 | cm | — | game | Zone around a nest entrance where local dominance is measured for the raid trigger. |
| `raidTriggerRatioQ8` | 512 | 384–768 | Q8 (2.0) | `moss2022` ("after winning a fight for food they often push on and attack the nest") | game | The AI starts a raid when its surface ants in the enemy's raid zone outnumber the enemy's there 2:1 … |
| `raidTriggerMinAnts` | 15 | 10–30 | ants | — | game | … and number at least 15. |
| `siegeRadiusCm` | 12 | 8–20 | cm | `entranceRadiusCm` (3) × 4 | game | The entrance fight zone. Only the front fights here, which pushes the battle towards the linear law (`mcglynn2000`, `lymbery2023`). |
| `nestFallRatioQ8` | 768 | 512–1024 | Q8 (3.0) | — | game | The nest falls when attackers inside `siegeRadiusCm` outnumber surface defenders there 3:1 … |
| `nestFallMinAttackers` | 10 | 5–20 | ants | — | game | … with at least 10 attackers … |
| `nestFallHoldS` | 45 | 30–90 | s | — | game | … continuously for 45 s. |
| `nestFallGraceS` | 5 | 3–10 | s | — | game | The hold timer survives breaks shorter than this (counts flicker as ants step in and out of the zone). |
| `eliminationFloorAnts` | 5 | 3–10 | ants | — | game | A colony with this many ants or fewer in total (surface and nest) is eliminated, so a few stragglers cannot drag the war out. |
| `orphanLifetimeS` | 120 | 60–300 | s | spec §8 (orphaned workers live on) | game | After the nest falls, the losing colony's remaining ants no longer recruit or enter the nest and die after this time (spread by `index mod 120` s so they do not all drop at once). The result is decided at the fall. |

### 2.8 War end, draw and time cap

| id | value | range | unit | source | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `warCapS` | 1800 | 1200–3600 | s | owner request | game | Hard time cap: 30 min at 1× (3 min at 10×). |
| `warQuietEndS` | 600 | 300–900 | s | — | game | After the first contact, 600 s without a combat death ends the war early (a stalemate). |
| `pointsVictoryRatioQ8` | 384 | 320–512 | Q8 (1.5) | — | game | At the cap or a quiet end, the colony with at least 1.5 × the other's living ants wins on points; otherwise it is a draw. |

### 2.9 AI policy knobs (rule-based colony B, and both colonies in observer mode)

The AI drives the same brushes as the player (spec §8: "AI colonies use the same ladder"). It decides
every `aiDecisionPeriodS` from colony-level counts the sim already keeps, uses only the sim RNG stream of
its colony, and its brush strokes are internal intents derived from state, so replays stay deterministic
without logging them (ADR-011 §4 and decision 6: control is part of the scenario id).

| id | balanced | aggressive | cautious | unit | class | note |
| --- | --- | --- | --- | --- | --- | --- |
| `aiDecisionPeriodS` | 10 | 10 | 10 | s | game | |
| `aiAggressionQ8` | 128 | 192 | 64 | Q8 | game | Multiplies the engage chance by `0.75 + aggression / 512` (0.75–1.25; 1.0 at 128). |
| `aiRallyBrushUnits` | 6 | 8 | 4 | units | game | Food-trail deposit per rally stroke (brush maximum is 10). |
| `aiRallyBrushRadiusCm` | 6 | 6 | 6 | cm | game | |
| `aiContestRatioQ8` | 230 | 179 | 307 | Q8 (0.9 / 0.7 / 1.2) | game | Rally to a pile that holds enemies while own:enemy there is at least this. |
| `aiRetreatRatioQ8` | 154 | 115 | 205 | Q8 (0.6 / 0.45 / 0.8) | game | Retreat from a front (paint no-entry over it) when own:enemy there stays below this … |
| `aiRetreatHoldS` | 20 | 30 | 10 | s | game | … for this long. |
| `aiRaidAliveRatioQ8` | 384 | 320 | 512 | Q8 (1.5 / 1.25 / 2.0) | game | Raid when own living ants are at least this × the enemy's, or when `raidTriggerRatioQ8` holds in the enemy raid zone. A raid paints a food-trail line from the front to the enemy entrance every decision period. |
| `aiRaidMinAnts` | 40 | 30 | 60 | ants | game | No raid with fewer living ants. |
| `aiDefendAlarmUnits` | 0.1 | 0.1 | 0.05 | units | game | Alarm at the own entrance switches to defence: no new rallies away from the nest until it clears. |

---

## 3. Scenario layouts

All war scenarios use point symmetry about the world centre: a point (x, y) of colony A maps to
(W − x, H − y) for colony B, so neither side has a better map. Colony A spawns in the west. Food is in M0
units with the M0 `loadUnits` of 1. The scenario JSON needs per-colony ant counts and per-colony
species/AI settings; ADR-011 §2.2 fixes the field names (`war.colonies[].ants`, `war.control`, `war.arena`); the JSON sketch below predates it, section 9.3 has the ADR form.

### 3.1 `war-symmetric` (300 vs 300)

| Item | Value | Note |
| --- | --- | --- |
| World | 1,000 × 600 cm | 10 × 6 m |
| Entrances | A (180, 300); B (820, 300) | 640 cm apart |
| Ants | 300 + 300, spawn in nest | `capacityAnts` 1,024 |
| Contested centre pile | (500, 300), r 14, 6,000 units, q 255 | 320 cm from each nest; the prize |
| Contested flank piles | (500, 110) and (500, 490), r 10, 2,500 units, q 220 | Mirror images of each other |
| Home piles | A (260, 170); B (740, 430), r 10, 1,500 units, q 200 | 153 cm from the own nest, 575 cm from the enemy nest; foragers find these first and lay the first trails |
| AI | A balanced, B balanced (observer mode); in play A is the player | |

Expected timing (from M0 measurements: `two-sources-equal`, piles 200 cm from the nest, median first
delivery 157 s over 5 seeds on 2026-11-30): home piles are exploited first (about 1–2 min), the centre pile
is found after about 3–4 min, and the first contact happens there or between scouts on the way.

```json
{
  "id": "war-symmetric",
  "worldWidthCm": 1000, "worldHeightCm": 600,
  "colonyCount": 2, "antCounts": [300, 300], "capacityAnts": 1024,
  "spawn": { "mode": "nest", "scatterRadiusCm": 0 },
  "entrances": [{ "xCm": 180, "yCm": 300, "colony": 0 }, { "xCm": 820, "yCm": 300, "colony": 1 }],
  "foodPiles": [
    { "xCm": 500, "yCm": 300, "radiusCm": 14, "amountUnits": 6000, "qualityQ8": 255 },
    { "xCm": 500, "yCm": 110, "radiusCm": 10, "amountUnits": 2500, "qualityQ8": 220 },
    { "xCm": 500, "yCm": 490, "radiusCm": 10, "amountUnits": 2500, "qualityQ8": 220 },
    { "xCm": 260, "yCm": 170, "radiusCm": 10, "amountUnits": 1500, "qualityQ8": 200 },
    { "xCm": 740, "yCm": 430, "radiusCm": 10, "amountUnits": 1500, "qualityQ8": 200 }
  ],
  "war": { "species": ["lasius-niger", "lasius-niger"], "ai": ["balanced", "balanced"] }
}
```

### 3.2 `war-outnumbered` (200 vs 400)

Same map, piles and AI as `war-symmetric`. ADR-011 Q1 defaults to the player leading the **smaller**
colony, so colony A has 200 ants and colony B 400 (`-watch`: both AI). Lanchester predicts the larger
colony's survivors as √(400² − 200²) ≈ 346 (square law) or 200 (linear law). Section 4 gives the band;
the clean square-law test is `war-arena-2to1` (3.5), because here the entrance fights pull towards the
linear law.

### 3.3 `war-pavement` (*Lasius niger* 300 vs *Tetramorium caespitum* 400)

Same map and piles. Colony A is *L. niger*, colony B *T. caespitum*. Real colonies are about 5,000 and
15,000 workers (`seifert2017`); a 3:1 ratio would be a walkover in the game, so the scenario uses 4:3
(game choice), which balances the larger *Lasius* against the smaller, stinging, more numerous
*Tetramorium* under the ADR-011 damage model (strength check below). Economy (ADR-011 Q2) stays **off**
here too, so all three player scenarios are pure attrition and comparable.

| Trait | *L. niger* | *T. caespitum* | Source | Class |
| --- | --- | --- | --- | --- |
| Worker fresh mass | 1.54 mg | 0.59 mg | `seifert2017` (via `species-research.md` §4) | src |
| Head size (CS) | 977 µm | 774 µm | `seifert2017` | src |
| Body length | 3–5 mm | 2.5–4 mm | `seifert2007`, `bwars2026h` | src |
| Weapon | Bite; formic acid (formicine acidopore) with Dufour's alkanes | Bite; sting | `wilson1971b`, `lofqvist1977` (rel); `bwars2026h` | src |
| Recruitment | Mass recruitment by trail | Group recruitment that turns into mass recruitment; leaders bring groups to fights | `beckers1990`; `moss2022`, `plowes2008` | src |
| Aggression cue | Fights more with nestmates around | More aggressive to other species inside marked home range | `sakata2001`; `moss2022` | src |
| Interspecific note | — | Colonies weakened after winter "easily overrun by neighbouring *Lasius niger* colonies" | `moss2022` | src |
| Natural colony size | 5,000 | 15,000 | `seifert2017` | src |
| `antHealthHp` | 1000 | 620 | — | der: ∝ √(mass ratio) = √(0.59/1.54) = 0.62 |
| `biteDamageHp` | 100 | 63 | — | der: ∝ head width² (bite force scales with head cross-section) = (774/977)² = 0.63 |
| `biteHitsPerS` | 0.4 | 0.4 | — | game |
| `stingDamageHp` / `stingHitsPerS` | — | 40 / 0.3 | `moss2022` (restrain, then sting) | game: only when the victim has 2+ holders, so the sting needs teamwork |
| `acidDamageHp` / `acidHitsPerS` | 30 / 0.2 | — | `lofqvist1977` (rel), `wilson1971b` | game |
| `acidReleaseGripQ8` | 64 (0.25) | — | spec §8 ("repellent … scatters") | game: chance per acid hit that the hit holder lets go |
| `speedCmS` | 3.0 | 2.5 | — | game, verify (no measured walking speed for either) |
| `engageBaseQ8` | 90 | 115 | `sakata2001`; `moss2022` | game |
| `engagePerNestmateQ8` | 26 | 20 | `sakata2001` | game |
| `engageHomeMultQ8` | 307 | 333 (×1.3) | `moss2022` | game |
| `recruitLeaveProb` (M0) | 0.25 | 0.12 | `moss2022` | game: slower start |
| `alarmNestLeaveProbQ8` | 77 | 115 (0.45) | `plowes2008` | game: bursts of recruits once a fight is on |
| `corpseFoodUnits` | 3 | 1 | — | der: dry mass 0.46 mg and 0.18 mg (fresh × 0.3) over 0.15 mg |

Rough square-law strength check (N² × health × damage rate, θ = 2), with the ADR-011 model and the
profile values of section 9.2: *L. niger* deals 2 mN × 22 × (1 − 0.15) = 37.4 hp/s to *Tetramorium*,
which deals 1.7 × 22 × (1 − 0.1) = 33.7 hp/s back. Strength 300² × 1,000 × 37.4 = 3.4 × 10⁹ against
400² × 620 × 33.7 = 3.3 × 10⁹: even in the open; at entrances (closer to linear) the stronger *Lasius*
worker should do better. (With this file's own model in section 2, which has separate sting and acid
terms, 450 *Tetramorium* gave the same balance.) Intraspecific *Tetramorium*
ritual fights (dyads that push, few deaths; `hoover2016`) are out of scope for this slice; they need a
`ritual` mode with damage near zero (M4.3).

### 3.4 `war-bench-10k` (2 × 5,000, benchmark; tools only)

| Item | Value | Note |
| --- | --- | --- |
| World | 2,000 × 1,200 cm | |
| Entrances | A (500, 600); B (1,500, 600) | 1,000 cm apart |
| Ants | 5,000 + 5,000, `war.arena: true` (scattered as EXPLORE), `scatterRadiusCm` 450 around each own entrance | The two clouds are 100 cm apart, so the first fights start within about 30 s |
| Food | (1,000, 600) r 15, 2,000,000 units; (1,000, 250) and (1,000, 950) r 15, 1,000,000 units; home piles A (650, 350), B (1,350, 850) r 15, 1,000,000 units | Large amounts so piles never run out during the bench |
| `capacityAnts` | 16,384 | |
| Gate | mean tick ≤ 25 ms on the CI runner over ticks 600–3,000 (the main melee), reporting the peak engaged-ant count | Same 25 ms budget as `bench-20k`, with half the ants and the combat work on top |

### 3.5 `war-duel` and `war-arena-2to1` (ADR-011 test scenarios)

| Item | `war-duel` (AI + AI; e2e and the war golden) | `war-arena-2to1` (AI + AI; Lanchester test, tools only) |
| --- | --- | --- |
| World | 200 × 120 cm | 400 × 400 cm |
| Entrances | A (80, 60); B (120, 60) | A (180, 200); B (220, 200) |
| Ants | 20 + 20, `arena: true`, `scatterRadiusCm` 14 | 200 + 100, `arena: true`, `scatterRadiusCm` 40 |
| Food | one pile (100, 60), r 6, 300 units, q 255 | none |
| `capacityAnts` | 128 | 512 |
| Expected | first fights within 5 s; war over in under 120 s (ADR-011). If the median is longer, WAR-S may move the entrances closer (keep them on 2 cm cells) | the clouds overlap, so nearly every ant fights in the open: the closest the slice gets to the square-law setting of `mcglynn2000` |

All coordinates are even, so they lie on 2 cm field-cell boundaries as ADR-011 §2.2 asks.

---

## 4. Balance bands for `fm war`

All runs are `-watch` scenarios (AI against AI, ADR-011 §7), 20 seeds unless stated, timed in sim seconds
at 1×. "First contact" is the first FIGHT between ants of different colonies. "Battle length" is the
war end tick (`WAR_END_TICK`) minus first contact. The `W:` names are the placeholders of ADR-011 §7.

| # | ADR-011 gate | Test | Scenario | Value |
| --- | --- | --- | --- | --- |
| W1 | G1, `W:fairnessBand10` | Colony A's decisive wins in CI | `war-symmetric-watch`, 10 seeds | **1–9 of 10.** Only catches gross bias: a fair build fails 2 % of runs; a band of 2–8 would fail 11 % (flaky). |
| W1′ | G1′, `W:fairnessBand40` | Colony A's decisive wins before merge | `war-symmetric-watch`, 40 seeds | **14–26 of 40** (35–65 %). A fair build passes 96 % of runs; a 65:35 bias fails 44 %. The owner's target, 40–60 %, is the goal for the median of repeated runs and for the Wilson interval to straddle 50 %. Draws ≤ 6 of 40. |
| W2 | (new, report) | First contact | `war-symmetric-watch` | Median **150–360 s** (2.5–6 min); ≥ 18 of 20 seeds within 60–600 s. |
| W3 | `W:durationBand` | Battle length, watchable at 1× | `war-symmetric-watch` | Median **180–600 s** (3–10 min, owner); ≥ 18 of 20 seeds within 120–900 s; no seed reaches `maxDurationS`. |
| W4 | G3, `W:outnumberedWinMin` | Numbers win | `war-outnumbered-watch` | The 400 colony wins **≥ 18 of 20** (90 %). |
| W5 | G2, `W:arenaWinMin` | Numbers win in the open | `war-arena-2to1` | The 200 colony wins **≥ 19 of 20**. |
| W6 | G2, `W:squareSurvivorBand` | Survivors near the square law | `war-arena-2to1` | Surviving fraction of the larger side, f = alive_end / 200 (if the loser still has nB ants at the end, the square-law reference becomes √(200² − 100² + nB²) / 200 instead of 0.87). Median **0.78–0.95**, ≥ 16 of 20 seeds within **0.69–0.97**. Reference: square law (θ = 2) 0.87, θ = 1.5 0.75, θ = 2.5 0.93, linear law 0.50; 0.69 is the midpoint, so "nearer the square law than the linear law" (ADR-011) is the wide band's floor. |
| W7 | (report) | Species flavour | `war-pavement-watch` | Each side wins 30–70 %. Not a gate. |
| W8 | (new, hard) | No-combat control | `war-symmetric-watch` with `contactRadiusCm` 0 | No deaths; every seed times out as a draw. Proves that W1–W6 come from combat, as the emergence gate uses no-trail controls. |
| W9 | G4 | Determinism | `war-duel` | As ADR-011. |

**θ report.** `fm war --sweep` should run `war-arena-2to1` and arena variants at 1:1 and 1.5:1 and print
the fitted θ from the end counts (Eq. 1 with equal α, solved in the tool with floats; tools are not under
the sim determinism rules). Target θ 1.6–2.2 in the arena. If θ > 2.3, the local-advantage factor is too
strong (section 9.4); if θ < 1.5, it is too weak.

**Statistics.** With a fair game and 20 seeds, colony A wins 8–12 times (40–60 %) only 74 % of the time,
so the owner's band cannot be a hard gate on 20 seeds; the 40-seed band above is the gate. Running the 40
seeds as 20 per orientation (A west, A east) also separates a map bias from an id bias, if WAR-S can add a
mirrored variant cheaply.

---

## 5. Player-facing text (for the client lane)

Keys are those of ADR-011 §6. Slovak uses the glossary in `sk.ts` (kolónia, mravenisko, potrava, feromón,
zákaz vstupu, scenár) and the informal "ty". Words not in the glossary are marked `TODO(sk-review)` where
I am unsure. New glossary candidates: war → vojna, battle → bitka, raid → nájazd, alarm (pheromone) →
poplach, territory → územie.

### 5.1 Menu labels and descriptions

The `-watch` labels add "(watch)". The descriptions (`war.desc.*`) are an optional extra for the start
menu; ADR-011 does not list them.

| key | en | sk |
| --- | --- | --- |
| `world.scenario.war-symmetric` | War: equal colonies | Vojna: rovnaké kolónie |
| `world.scenario.war-symmetric-watch` | War: equal colonies (watch) | Vojna: rovnaké kolónie (pozorovanie) |
| `world.scenario.war-outnumbered` | War: against the odds | Vojna: proti presile |
| `world.scenario.war-outnumbered-watch` | War: against the odds (watch) | Vojna: proti presile (pozorovanie) |
| `world.scenario.war-pavement` | War: pavement ants | Vojna: mravce dláždicové TODO(sk-review) |
| `world.scenario.war-pavement-watch` | War: pavement ants (watch) | Vojna: mravce dláždicové (pozorovanie) TODO(sk-review) |
| `world.scenario.war-duel` | Duel: 20 against 20 | Súboj: 20 proti 20 |
| `war.desc.war-symmetric` | Two colonies of 300 ants with mirrored nests and food. The fight starts at the shared food in the middle. | Dve kolónie po 300 mravcov so zrkadlovými mraveniskami a potravou. Boj sa začne pri spoločnej potrave v strede. |
| `war.desc.war-outnumbered` | Your 200 ants against 400. In the open, numbers decide. Can you hold your nest? | Tvojich 200 mravcov proti 400. Na otvorenom priestore rozhoduje počet. Udržíš svoje mravenisko? |
| `war.desc.war-pavement` | Black garden ants are bigger and use acid. Pavement ants are smaller, sting and come in greater numbers. | Mravce čierne sú väčšie a majú kyselinu. Mravce dláždicové TODO(sk-review) sú menšie, bodajú žihadlom a je ich viac. |
| `war.desc.war-duel` | Twenty ants on each side, close together. Over in two minutes. | Dvadsať mravcov na každej strane, blízko seba. Koniec do dvoch minút. |

Notes for the reviewer: "mravec čierny" for *L. niger* is the name in `species-research.md`, marked
unsure there too. No Slovak name for *T. caespitum* was found (`species-research.md` §6); "mravec
dláždicový" is a literal rendering of "pavement ant", TODO(sk-review); take the name from Ferianc 1975 if
it has one.

### 5.2 HUD, nest states, banner and controls

`{colony}` is filled by the client with `war.colony.name` or a profile name. `{index}` is the colony
letter (A, B). Numbers go through `formatNumber()`.

| key | en | sk |
| --- | --- | --- |
| `war.hud.title` | War | Vojna |
| `war.hud.alive` | Alive | Nažive |
| `war.hud.inside` | In the nest | V mravenisku |
| `war.hud.fighting` | Fighting | Bojujú |
| `war.hud.injured` | Injured | Zranené |
| `war.hud.dead` | Dead | Mŕtve |
| `war.hud.kills` | Enemies killed | Zabití nepriatelia |
| `war.hud.food` | Food store | Zásoba potravy |
| `war.hud.raidPressure` | Raid pressure | Tlak nájazdu TODO(sk-review) |
| `war.nest.ok` | Nest safe | Mravenisko je v bezpečí |
| `war.nest.underAttack` | Nest under attack | Mravenisko je pod útokom |
| `war.nest.breached` | Entrance broken: the defenders pour out | Vchod prelomený: obrancovia sa valia von TODO(sk-review) |
| `war.nest.raidedOut` | Nest raided out | Mravenisko je vyplienené |
| `war.colony.name` | Colony {index} | Kolónia {index} |
| `war.profile.generic` | Ants | Mravce |
| `war.profile.lasiusNiger` | Black garden ants | Mravce čierne |
| `war.profile.tetramoriumCaespitum` | Pavement ants | Mravce dláždicové TODO(sk-review) |
| `war.banner.wins` | {colony} wins | {colony} vyhráva |
| `war.banner.draw` | Draw | Remíza |
| `war.reason.elimination` | Every enemy ant is dead. | Všetky nepriateľské mravce sú mŕtve. |
| `war.reason.raidedOut` | The enemy nest was raided out. | Nepriateľské mravenisko je vyplienené. |
| `war.reason.timeout` | Time is up: the ants still alive decide. | Čas vypršal: rozhodol počet živých mravcov. |
| `war.banner.duration` | The war lasted {minutes} min | Vojna trvala {minutes} min |
| `war.banner.newBattle` | New battle | Nová bitka |
| `war.mode.observer` | Watching: the computer runs both colonies | Pozoruješ: obe kolónie riadi počítač |
| `brush.alarm` | Alarm | Poplach |
| `overlay.alarm` | Alarm | Poplach |
| `overlay.territory` | Territory | Územie |
| `war.brushRefused` | You can only paint for your own colony. | Maľovať môžeš len pre svoju kolóniu. |

The banner reads as two lines, for example "Colony B wins" over "The enemy nest was raided out." With a
timeout draw it is "Draw" over the timeout reason.

---

## 6. What the sim must not do (constraints from the rules)

- All counts, health and damage are integers; probabilities are Q8 per check or Q16 per tick; a
  local-advantage root, if adopted, is a 16 × 16 table built at init with integer square roots
  (ADR-002 §2, §4).
- No allocation in the tick path: ADR-011 recounts holders each tick from `taskTarget` into a scratch
  array and reuses the `Kind.CORPSE` path, which is cheaper than a holder column.
- Combat runs at full detail at every speed; the reduced-detail stepping at 10× (ADR-003) must not skip
  combat ticks, or 10× would change results.
- Damage is applied in two phases (ADR-011 §3.2 passes A and B) and spawn order alternates A, B, A, B,
  so processing order cannot bias the symmetric gate.

## 7. Review list (myrmecologist)

1. Alarm active space and fade for *L. niger* (only *Pogonomyrmex* and a formicine generalisation found).
2. Whether *L. niger* alarm is "panic" or "aggressive" (`wilson1971b` gives *L. alienus* as panic).
3. *L. niger* alarm blend (undecane and formic acid assumed from the formicine pattern, `wilson1971b`,
   `lofqvist1977`).
4. Fight duration and mortality per encounter in *L. niger* against conspecifics and against
   *Tetramorium*; no *L. niger* attrition data found.
5. Walking speeds of *L. niger* and *T. caespitum* at 25 °C.
6. Whether enemy corpses are carried home as food by *L. niger* (assumed from the general literature).
7. Persistence of *L. niger* home-range marks (`devigne2004`, `lenoir2009` full texts not opened).
8. Slovak common name of *T. caespitum* (Ferianc 1975).

## 8. Open questions

| # | Question | For | Proposal |
| --- | --- | --- | --- |
| Q1 | Suffixes `Hp` and `PerS` | — | Resolved by ADR-011: health is `hpUnits`, rates are probabilities per check; no new suffix. |
| Q2 | Combat compression of 5–10× against nature (§0) | architect, owner | Accept for the slice, as C5 did for the death cue; the field guide says real battles last longer. |
| Q3 | Food buys new ants (ADR-011 Q2) | owner | Off in all three player scenarios, `war-pavement` included, so the gates measure pure attrition; try 30 food units per ant later as an "economy" variant. |
| Q4 | Territory field against the Home-field proxy | ADR-011 decided | Accept the proxy for the slice. Consequence: home ground is a disc around each nest, and the contested middle is nobody's ground. The territory field of section 2.6 is the M4.1 design. |
| Q5 | A linear-law control map (narrow corridor or the M2 tunnels) | sim lane, M4 | Add when walls or tunnels exist (ADR-011 §7 agrees). |
| Q6 | Extra keys requested from WAR-S (section 9.4) | WAR-S | `localAdvantageRoot`, `fleeHurtProb` with `fleeHurtBelowFraction` and `fleeOutnumberedRatio`, `engagePerNestmateFraction`; and later per-profile `corpseFoodUnits`, `nestSortieCount`, sting and acid terms (M4.5). Each is optional; section 9.4 gives the fallback without it. |
| Q7 | Home-ground reading | owner | The species file says 0.3 neutral and 0.8 home, a much stronger effect than spec §8's "+20 %". This file follows the species file (near-nest aggression as in `knaden2004`). If raids never succeed (many timeouts in W3), lower `homeGroundFraction` towards 0.36 (= 0.3 × 1.2, the spec reading) in both the species file and the profile. |

---

## 9. Values for `war.json` under the ADR-011 keys (binding transcription)

Every value below is for WAR-S to commit to `packages/data/src/war.json`. `src`, `der` and `game` as in §0;
the "from" column points to the reasoning in sections 1–3. Values marked "species file" must equal
`packages/data/src/species/lasius_niger.json`, as ADR-011 §2.1 requires.

### 9.1 Tables

| ADR-011 key | value | unit | class | from | note |
| --- | --- | --- | --- | --- | --- |
| `combat.contactRadiusCm` | 0.6 | cm | der | 2.1 `combatContactRangeCm` | Equal to the M1 contact radius. |
| `combat.contactCheckPeriodTicks` | 10 | ticks | game | 2.1 `combatEvalPeriodTicks` | One check per second; ADR-011's cost estimate assumed 5, so 10 is cheaper. |
| `combat.holdersMaxCount` | 6 | ants | src (spec) | 2.1 | |
| `combat.heldNoFleeCount` | 2 | ants | src/game | 2.4 | Spread-eagled at two holders (`holldobler1990`, `moss2022`). |
| `combat.heldOutputFraction` | 0.5 | fraction | game | — | An attacker held by two or more still bites, at half rate. |
| `combat.localAdvantageRadiusCm` | 4 | cm | game | 2.1 | Two field cells. |
| `combat.localAdvantageMaxRatio` | 3 | ratio | src (spec) | 2.3 | |
| `combat.localAdvantageMinRatio` | 1.0 | ratio | game | 2.3, 9.4 | With ADR-011's plain ratio (no root) a floor below 1 would stack a penalty on the loser on top of the winner's bonus and push θ well above 2. Use 0.5 only if `localAdvantageRoot` = 4 is adopted. |
| `combat.localAdvantageScanMaxCount` | 16 | entries | der | 2.1 | Same as `queryScanMaxCount`. |
| `combat.damagePerMnPerSecondUnits` | 22 | hp per mN per second | game | 2.2 | *L. niger* against *L. niger*: 2 mN × 22 × (1 − 0.1) = 39.6 hp/s against 1,000 hp, so a one-on-one fight kills in about 25 s (§0 time scale). |
| `combat.injuredBelowFraction` | 0.5 | fraction of hp | game | 2.2 | |
| `combat.injuredSpeedFraction` | 0.6 | fraction | game | 2.2 | |
| `combat.fleeProb` | 0.01 | per check | game | 2.4 | With both ants of a one-on-one fight rolling once a second for about 25 s, roughly two fights in five end with a flight instead of a death (1 − 0.99⁵⁰ ≈ 0.4); divided by 0.8/0.3 on home ground (ADR-011 §3.4). Real fights often end without a death (`moss2022`, `santarlasci2014`). |
| `combat.fleeCheckPeriodTicks` | 10 | ticks | game | 2.4 | |
| `combat.carrierEngageFraction` | 0.5 | fraction | game | — | A loaded forager engages half as often; it is heading home. |
| `combat.homeGroundMinUnits` | 0.5 | Home units | game | 2.6 | WAR-S check: after 5 min of `war-symmetric-watch` home ground should cover roughly 50–100 cm around each entrance; adjust the threshold, not the field. |
| `corpses.corpseFoodUnits` | 3 | food units | der | 2.2 | *L. niger* corpse 0.46 mg dry over a 0.15 mg prey load. A *Tetramorium* corpse would be 1 (per-profile value requested, 9.4). |
| `corpses.corpsePickupRadiusCm` | 1.0 | cm | game | — | |
| `corpses.corpseDecayS` | 1200 | s | game | 2.2 `corpseLifetimeS` | |
| `alarm.field.typeId` | 2 | — | ADR | — | `PheromoneType.Alarm`. |
| `alarm.field.halfLifeS` | 8 | s | der/game | 2.5 | `wilson1971b`, `kannan2022` (`wilson1965`). |
| `alarm.field.diffusionD` | 0.2 | per step | der | 2.5 | 1.6 cm²/s; about 8 cm in 10 s. |
| `alarm.field.floorUnits` | 0.005 | units | game | 2.5 | |
| `alarm.field.chunkFreeSumUnits` | 0.05 | units | game | 2.5 | |
| `alarm.field.maxUnits` | 100 | units | game | 2.5 | |
| `alarm.field.brushMaxDepositUnits` | 10 | units | game | 2.5 | |
| `alarm.depositUnits` | 0.4 | units per tick | game | 2.5 | 4 units per second per fighter (ADR-011 deposits `depositUnits × dt` per tick). |
| `alarm.burstUnits` | 10 | units | game | 2.2 `deathAlarmUnits` | On the first hit. |
| `alarm.detectUnits` | 0.1 | units | game | 2.5 `alarmFollowMinUnits` | |
| `alarm.recruitProb` | 0.5 | per check | game | 2.5 | |
| `alarm.checkPeriodTicks` | 10 | ticks | game | 2.5 | |
| `alarm.giveUpS` | 15 | s | game | — | About two alarm half-lives. |
| `alarm.respondAggressionFraction` | 0.6 | fraction | game | 2.1 | Between neutral 0.3 and home 0.8; equals base 0.35 plus the alarm bonus 0.25 of section 2.1. |
| `alarm.nestSortieCount` | 5 | ants per check | game | 2.5 `alarmNestLeaveProbQ8` | Five idle ants per second leave an alarmed nest. *Tetramorium* would be 8 (per-profile value requested). |
| `raid.radiusCm` | 15 | cm | game | 2.7 `siegeRadiusCm` | |
| `raid.minAttackersCount` | 10 | ants | game | 2.7 | |
| `raid.dominanceRatio` | 3 | ratio | game | 2.7 | |
| `raid.breachUnits` | 400 | pressure | game | 2.7 | Pressure rises by A − D per evaluation (1 s); 12 raiders against 2 defenders breach in 40 s, close to the 45 s hold of section 2.7. |
| `raid.pressureDecayFraction` | 0.1 | per evaluation | game | 2.7 | |
| `raid.holdS` | 20 | s | game | 2.7 | |
| `raid.lootUnits` | 1 | food units | game | — | One load per raider. |
| `economy.reinforceFoodUnitsPerAnt` | 0 | food units | game | Q3 | Off. |
| `economy.reinforceMaxCount` | 0 | ants | game | Q3 | Off. |
| `outcome.maxDurationS` | 1800 | s | game | 2.8 `warCapS` | |
| `outcome.timeoutWinRatio` | 1.5 | ratio | game | 2.8 | |
| `ai.periodS` | 10 | s | game | 2.9 | |
| `ai.windowS` | 30 | s | game | — | Three periods. |
| `ai.maxStrokesPerPeriodCount` | 2 | strokes | game | — | |
| `ai.strokeStrengthQ8` | 150 | Q8 | game | 2.9 `aiRallyBrushUnits` | About 6 of the 10 brush units; ≤ `BRUSH_STRENGTH_MAX` (255). |
| `ai.strokeRadiusCount` | 3 | cells | game | 2.9 | 6 cm; ≤ `BRUSH_RADIUS_MAX` (16). |
| `ai.defendRadiusCm` | 60 | cm | game | 2.7 `raidZoneRadiusCm` | |
| `ai.raidKillRatio` | 1.5 | ratio | game | 2.9 `aiRaidAliveRatioQ8` | |
| `ai.raidMinAntsCount` | 40 | ants | game | 2.9 | |
| `ai.retreatLossRatio` | 2.0 | ratio | game | 2.9 | |

The `aggressive` and `cautious` AI presets of section 2.9 have no place in ADR-011 (one AI table); they
can come back as profiles later.

### 9.2 Profiles

| key | `lasius_niger` (1) | `tetramorium_caespitum` (2) | `generic` (0) | note |
| --- | --- | --- | --- | --- |
| `biteForceMn` | 2 (species file) | 1.7 | 2 | *Tetramorium*: bite 2 × (774/977)² = 1.26 (der, head width², `seifert2017`) plus 0.44 for the sting folded in (game; ADR-011 has no sting term). |
| `armourFraction` | 0.1 (species file) | 0.15 | 0.1 | *Tetramorium* cuticle is heavily sculptured (game, verify). |
| `hpUnits` | 1000 | 620 | 1000 | *Tetramorium*: √(0.59/1.54) = 0.62 (der, `seifert2017`). |
| `speedCmS` | 3 (species file) | 2.5 | 3 | Game, verify (no measured speeds). |
| `neutralGroundFraction` | 0.3 (species file) | 0.4 | 0.3 | `sakata2001` (lone *L. niger* mostly do not fight); *Tetramorium* more aggressive to other species (`moss2022`). |
| `homeGroundFraction` | 0.8 (species file) | 0.85 | 0.8 | See Q7 for the reading. |
| `raidSizeRatio` | 0.8 | 0.7 | 0.8 | AI raids while it keeps this share of its start count; *Tetramorium* pushes on to the nest after winning at food (`moss2022`). |
| `sources` | `sakata2001`, `seifert2017`, `knaden2004` | `seifert2017`, `bwars2026h`, `moss2022`, `plowes2008` | — | |

### 9.3 Scenario blocks

| id | `war.colonies` | `war.control` | `war.arena` | layout |
| --- | --- | --- | --- | --- |
| `war-symmetric` / `-watch` | `lasius_niger` 300, `lasius_niger` 300 | player, ai / ai, ai | false | 3.1 |
| `war-outnumbered` / `-watch` | `lasius_niger` 200, `lasius_niger` 400 | player, ai / ai, ai | false | 3.1 map, 3.2 |
| `war-pavement` / `-watch` | `lasius_niger` 300, `tetramorium_caespitum` 400 | player, ai / ai, ai | false | 3.1 map, 3.3 |
| `war-duel` | `lasius_niger` 20, `lasius_niger` 20 | ai, ai | true | 3.5 |
| `war-arena-2to1` | `lasius_niger` 200, `lasius_niger` 100 | ai, ai | true | 3.5 |
| `war-bench-10k` | `lasius_niger` 5,000, `lasius_niger` 5,000 | ai, ai | true | 3.4 |

`capacityAnts`: 1,024 for the three map scenarios, 128, 512 and 16,384 for the others.

### 9.4 Keys this file would add (optional; ADR-011: "WAR-S adds it to the schema")

| key | value | why | fallback without it |
| --- | --- | --- | --- |
| `combat.localAdvantageRoot` | 4 | L = (F/E)^(1/4) instead of F/E keeps θ near 2 when the holder rule already gangs up (section 2.3); built as a 16 × 16 table at init | `localAdvantageMinRatio` 1.0 (above); if the W6 θ report is still above 2.3, cap the ratio lower in an addendum |
| `combat.engagePerNestmateFraction` | 0.1 | engage chance rises with nearby nestmates (`sakata2001`) | the local-advantage factor alone carries the numbers effect |
| `combat.fleeHurtProb`, `combat.fleeHurtBelowFraction`, `combat.fleeOutnumberedRatio` | 0.25, 0.3, 2.5 | badly hurt or outnumbered ants try to escape (section 2.4) | flat `fleeProb` |
| per-profile `corpseFoodUnits`, `nestSortieCount`, sting and acid terms | 3 / 1; 5 / 8; section 3.3 | species differences of section 3.3 | single values above; sting folded into `biteForceMn` |

## 10. Balance log (WAR-B, 2026-11-30)

Problem: every symmetric seed ended at the 600 s cap. Raids never landed: the AI laid its path from the
fight site, responders random-walked on the paint plateau, picked up corpses on the way, and a nest was
"raided out" only with zero defenders near it. Result after the change (40 seeds, `war-symmetric-watch`):
about 70 % of seeds end by a raided-out nest (was 0 %), median battle 310 s from first contact, A/B 20/19.

Code (logic) changes: AI raid path starts at the own entrance, 25 cm segments, holds 4 periods at the
target and then a new wave leaves; a wave is not recalled by a skirmish near the nest; "winning" also
counts the whole-battle kill ratio; RESPOND ants skip corpses; a responding ant keeps its heading when
both antennae sense the same paint; a breached nest is raided out while the raiders still dominate the
defenders (no longer only at zero defenders).

| key | before | after | reason |
| --- | --- | --- | --- |
| `combat.damagePerMnPerSecondUnits` | 44 | 100 | faster kills; duel median end 314 s to 100 s |
| `combat.fleeProb` | 0.01 | 0.003 | fewer retreats from a fight, battles do not fizzle |
| `alarm.recruitProb` | 0.5 | 0.9 | waves are big enough to reach the enemy nest |
| `alarm.checkPeriodTicks` | 10 | 5 | same |
| `alarm.giveUpS` | 15 | 25 | responders stay on a path longer |
| `alarm.nestSortieCount` | 5 | 10 | bigger waves |
| `raid.radiusCm` | 15 | 25 | attackers are counted where raiders actually arrive |
| `raid.minAttackersCount` | 10 | 5 | |
| `raid.dominanceRatio` | 3 | 1.5 | |
| `raid.breachUnits` | 400 | 40 | |
| `raid.holdS` | 20 | 8 | |
| `outcome.maxDurationS` | 600 | 900 | time for the second wave |
| `ai.raidKillRatio` | 1.5 | 0.8 | only a clearly losing colony digs in |
| `ai.raidSegmentCm`, `ai.raidHoldPeriodsCount` (new) | 60 (code) / none | 25 / 4 | path advances about as fast as ants walk |
| `war-pavement(-watch)` T. caespitum ants | 400 | 425 | Tetramorium won 100 % before and Lasius 75 % after the changes above; now 40/60 (W7 band) |

Gates added to `fm war` for symmetric scenarios: G4 decisive share at least 60 %, G5 median battle 180-600 s,
G6 raided-out at least 20 % of decisive seeds. Known effect: `war-arena-2to1` now ends by a raided-out nest
at about 19 s, so the surviving fraction reads 0.91 (square law 0.87, band 0.78-0.95; still passes).

Bias check (`fm war --mirror` swaps the places of the nests): colony 0 wins 20/39 normal, 15/40 mirrored
(colony 1 on the west wins 25); no significant id or side bias in win share (p about 0.15). Open: the mirrored
map ends early (median 108 s) more often than the normal one (310 s); the first wave is chaotic and the cause
was not isolated (AI phase offset was ruled out).
