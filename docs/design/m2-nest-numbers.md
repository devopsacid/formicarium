# M2 nest numbers: soil, founding, nest architecture, climate, crowding and disease

- Status: Draft for lane C2 (ADR-006 §15), revised by the research pass (lane C2b, §13). Owner:
  game-designer.
- Date: 2026-11-29 (revision 2026-11-29, §13; revision 2026-12-10, §14: colony span in rain,
  proximity allogrooming and the D3 test; revision 2026-12-10, §15: founding and rain; revision
  2026-12-10, §16: soil load, brood relocation and the year band; revision 2026-12-10, §17: nest
  size and the worker drop; revision 2026-12-10, §18: the queen's nurses in multi-room nests;
  revision 2026-12-10, §19: the pending-block wait; revision 2026-12-11, §20: the end-of-year
  sugar crash, the F12 margin, D3 and D4)
- Read with: `docs/spec.md` §3 and §5; `docs/adr/006-layers-underground-navigation.md` (binding:
  every key named there is answered here); `docs/adr/001-time-scales.md` with its addendum;
  `docs/adr/005-data-schema-and-units.md`; `docs/adr/009-species-and-biomes.md` (conf code `sp`);
  `docs/design/m1-colony-numbers.md` (format, *L. niger* values after the 2026-11-28 revision);
  `docs/design/bibliography.md` (source keys); `docs/design/m2-nest-research.md` (the research pass
  folded in by §13).
- Consumers: M2-D (schemas and placeholder rows), then this lane's data pass after M2-D merges
  (`materials.json` values, `lasius_niger.json` founding rows, scenario `soil` blocks, tuning
  sections `soil`, `dig`, `collapse`, `water`, `climate`, `founding`, `tunnel`), M2-G, M2-N, M2-H,
  M2-F, M2-C, M2-E (`fm nest` bands), F-N (field-guide texts).
- **No data JSON is changed by this file.** §12 maps every row to its future data key.

## 0. How to read this file

**No web access was available for the first draft.** A later research pass with web access
(`m2-nest-research.md`, folded in on 2026-11-29, §13) opened the sources now cited for the
digging, nest-architecture, founding, brood-temperature, CO₂ and disease rows; the text below is
updated to it. Rows it did not reach keep the original reasoning. In the first draft every value was either (a) a figure I am
confident is standard textbook knowledge or appears in a cited, `verified` bibliography entry
(given without page numbers), or (b) a design estimate with its reasoning. Most of the
underground is (b): there are almost no published numbers for *Lasius niger* nest
architecture that I can cite from memory, and the game's 1 cm grid forces geometry that real
nests do not have. §11.3 lists the papers the research pass looked for and what it found.

**Columns** (as `m1-colony-numbers.md` §0, so tables transcribe mechanically):

| Column | Meaning |
| --- | --- |
| `id` | camelCase identifier with unit suffix (list below) |
| `value` | recommended default |
| `range` | plausible range (biology) or allowed tuning range (design values) |
| `unit` | physical unit in words |
| `source` | bibliography key(s), `spec §n`, `ADR-006 §n`, `derived` (formula in the note) or `—` |
| `conf` | confidence code, below |
| `verify` | `yes` = goes to the myrmecologist (or soil-physics) review list, §11.2 |
| `note` | reasoning, derivation, caveat |

**Suffixes.** As the M1 file (`RealDays`, `PerRealDay`, `S`, `Sec`, `Ticks`, `GameDays`,
`PerGameDay`, `Mm`, `Mg`, `UgSugar`, `UgPrey`, `CmS`, `Cm`, `C`, `Fraction`, `Ratio`, `Count`,
`Q8`, `Flag`) plus: `Cm2` (square centimetres of section), `PerGameHour` (one game hour = 1/24
game day = 300 ticks = 30 sim s), `CmPerGameDay`, `CmPerGameHour`, `Q16` (0–65,536 scale),
`Pu` (1/256 cm).

**Confidence codes** (ADR-009 adds `sp` to the enum; `sp` replaces the M1 file's `Ln`):

| Code | Meaning |
| --- | --- |
| `sp` | measured for *L. niger* |
| `rel` | measured for a related *Lasius*, *Formica* or other ant species |
| `gen` | general ant, insect or soil-physics literature, not species-specific |
| `des` | design estimate: no published value known to me, reasoning given |

### 0.1 Time classes used here (ADR-001 and its addendum)

| Class | Applies to in this file | Conversion |
| --- | --- | --- |
| Behaviour (`…S`) | dig time per grain, queen walking, pick timeout | `ticks = round(s × 10)` |
| Life history (`…RealDays`) | founding brood timeline, first egg delay, nanitic lifespan, infection course | `ticks = round(d × 28 × 7200 / 365)`; game days = d × 0.076712 |
| Life-history total | protein and larval sugar per nanitic, founding protein buffer | game amount = real × 28/365 |
| Life-history rate (`…PerRealDay` counts and hazards) | founding egg laying, disease exposure hazards | per game day = per real day × 13.0357 |
| Daily rate (energy) | sealed-queen metabolism | per game day = per real day |
| Stock | founding sugar reserve, protein buffer | game units, not converted |
| **Diel / environment** (new use, `…PerGameHour`, `…PerGameDay`) | groundwater rise and drainage, perched water, drowning hazard, founding surface hazard, rain checks | a real hour of weather is a game hour; not converted |

**Why hydrology and drowning are diel class.** Rain events, the day curve and (M3) weather
are diel class, so water must rise and fall on the same clock or a shower would flood the nest
for weeks. Read as behaviour class, an ant that survives 12 h under water would survive 60 game
days, and drowning would never happen; read as life history it would die in 2 minutes of game
time. The diel reading (12 real hours = 12 game hours = 6 minutes at 1×) keeps flooding a
threat the player can react to. The real reference values (hydraulic conductivity, survival
under water) are therefore orderings and orders of magnitude, not converted inputs.

### 0.2 Scale of the grid (why game geometry is not real geometry)

| Quantity | Real *L. niger* | Game | Consequence |
| --- | --- | --- | --- |
| Worker length | 3–5 mm (`seifert2007`, M1 4 mm) | half a 1 cm cell | Tunnels are one cell (1 cm) wide, about 2–3× the width of real *Lasius* tunnels (an ant-width or two, a few mm; `des`). |
| Chamber height | low, flat chambers, 10–15 mm high in ants of 5–8 mm (`mikheyev2004`, `tschinkel2004`, `rel`; see §4) | rooms need a 3 × 3 block of air cells (ADR-006 §10.1) | Game rooms are at least 3 cm high: vertical exaggeration about 3×. |
| One grain | a soil pellet of a fraction of a milligram (`des`) | 1/8 cm³, about 160 mg at a bulk density of 1.3 g/cm³ (`gen`, hillel1998) | One game grain stands for a few hundred real pellets. Dig time per grain is a game rate (§1.2), not a measured per-pellet time. |
| Nest | 3D | one side-view section that holds the whole colony | Area per ant in the section is a game unit (§6), not a real density. |

The founding chamber and the shaft (§3.2) are bigger than a real queen's burrow for the same
reasons; each such row says so.

### 0.3 Engine limits checked (ADR-006)

Values in this file stay inside: 1 cm cells; 8 grains per cell; section ≤ 512 × 200 cm plus 32
headroom rows; rooms need a 3 × 3 air block and ≥ 16 cells; ≤ 64 rooms and ≤ 4 entrances per
nest; ≤ 8 distance fields; blueprint rectangles ≤ 64 × 64; spans are whole cells; climate
values are Q8; the depth curve is a Q16 lookup table (no `exp` at run time, ADR-002 §4); the
collapse rule is deterministic at a trigger (no probability per run, §1.5).

### 0.4 Spec and ADR numbers this file corrects or questions

| # | Where | Says | This file recommends | Why |
| --- | --- | --- | --- | --- |
| N1 | spec §3 "Brood needs 60–90 % humidity" | upper limit 90 % | brood rooms: minimum 60 % (Q8 153), **no upper limit** except flooded (WET) rooms; pupae prefer the driest acceptable room | Air in moist soil is close to 100 % relative humidity at any depth below a few cm (the Kelvin relation: even at the wilting point, −1.5 MPa, soil air is about 99 % RH; `hillel1998`, `campbell1998`). A 90 % cap would forbid every deep room and break "brood deeper at night and in the cold". |
| N2 | M1 file `foundingToFirstWorkerRealDays` 55 | 55 real days from founding | **42 real days from sealing** (first egg after 2 days + 40 days egg to adult: the M1 brood table × `foundingBroodDurationRatio` 5/6) | *L. niger* queens at 24.5 °C had their first workers about 42 days after the flight (`szabo2023`, `sp`). The founding brood uses the M1 stage table times one ratio, so the founding timeline and the colony timeline cannot drift apart. Revised from 50 (§13). |
| N3 | ADR-006 §8 founding hazard as one rate | `foundingHazardPerGameHour` | one rate, 0.002 per game hour; an optional split surface/shaft (§3.6) | One rate meets the ≥ 18 of 20 seed band (§9) and keeps the schema small. |
| N4 | ADR-006 §7.3 auto-marking "skipping cells … at the moist value" | moist span | **wet span** for rooms whose ceiling lies within `rainWetDepthCm` of the ground or of an open entrance, moist below | Risk 5 of ADR-006: with the moist value the colony digs shallow rooms that the next rain brings down. **Confirmed 2026-12-10 (§14.1)** after M2-G built the moist value: the check uses the class each ceiling cell would have in a rain of intensity 1. |
| N5 | ADR-006 §7.3 crowding with `nestAreaPerEntityCm2` 0.05 | `expandAboveRatio` *tuning*, no value | keep 0.05, set `expandAboveRatio` **0.10** (= expand when a room has less than 0.5 cm² of section per entity) | Changing the existing key would change the M1 sizing rule; the ratio carries the new meaning (§6.1). |
| N6 | spec §5 "1 in 1,000 survives" and plan "threats end the run" | very lethal founding | about 3 % founding deaths per run in default difficulty | The exit band asks for ≥ 18 of 20 seeds reaching OPEN. Higher hazards belong to harder difficulty levels (§3.6). |
| N7 | ADR-006 §9.1 collapse rule | deterministic | keep deterministic (probability 1 at a trigger) | Asked for "collapse probability on triggers": a probability would need a draw per ceiling run and an ADR addendum, and makes the rain test noisy. §1.5 gives the rule and an optional vibration factor. |
| N8 | ADR-006 §8 nanitics scaled in "crop and lifespan" | cost not mentioned | larval protein and sugar per nanitic also × `naniticMassRatio` (0.343) | Otherwise the queen must carry 2.7× the protein (§3.4). M2-F decides; both values are given. |

---

## 1. Materials (`materials.json`, ids fixed by ADR-006 §3.1)

### 1.1 Summary table (all moist, 25 °C, 4 mm worker)

| Material | Id | `grainDigS` | `spanDryCm` | `spanMoistCm` | `spanWetCm` | `drainageCmPerGameDay` | `heatStoreRatio` | diggable | passable when dug |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AIR | 0 | — | — | — | — | — | 0 | — | yes |
| TOPSOIL | 1 | 2.0 | 5 | 8 | 4 | 20 | 1.0 | yes | yes |
| CLAY | 2 | 4.0 | 10 | 12 | 8 | 4 | 1.2 | yes | yes |
| SAND | 3 | 1.5 | 2 | 5 | 3 | 80 | 0.9 | yes | yes |
| LOOSE | 4 | 1.0 | 1 | 3 | 1 | 40 | 0.6 | yes | yes |
| ROOT | 5 | — | anchor | anchor | anchor | 20 | 0.8 | no | no |
| STONE | 6 | — | anchor | anchor | anchor | 0 | 2.0 | no | no |
| WOOD | 7 | 8.0 (species mechanic only) | 20 | 20 | 15 | 5 | 0.5 | species only | yes |
| BEDROCK | 8 | — | anchor | anchor | anchor | 0 | 2.0 | no | no |

The rows below give the reasoning per column. All `grainDigS` and span values are `des`: they
are game rates and game cells (§0.2), chosen for the ordering the spec asks for and for the
gameplay checks in §1.6. The one measured proportion is the clay-to-sand dig ratio of *L. niger*
(`toffin2010`, §1.2).

### 1.2 Dig time per grain

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `grainsPerCellCount` | 8 | — | grains | spec §5, ADR-006 §3.2 | des | no | Format constant. |
| `grainDigS` (TOPSOIL) | 2.0 | 1–4 | sim s per grain, one worker | — | des | no | Reference material. 20 ticks. Sets the pace in §1.6: the walk to the mound, not the loosening, dominates a digger's cycle. |
| `grainDigS` (CLAY) | 4.0 | 2.6–6.0 | sim s | toffin2010 | des | no | 2× topsoil: "clay (slow, stable, floods)" (spec §5). 40 ticks. *L. niger* groups took 1.31× as long to dig a moist 25 % clay–75 % sand mix as sand (half-digging time 14.5 vs 11.1 h) and reached the same final size (`toffin2010`, `sp` for the ratio); game clay is purer than that mix, so 2× rather than 1.3×. Dry clay is still 3× slower again (`moistureDigFactorQ8`), so "clay is slow" holds where it matters. Revised from 6.0 (§13). |
| `grainDigS` (SAND) | 1.5 | 1–3 | sim s | — | des | no | "Sand (fast, unstable)" (spec §5). 15 ticks. |
| `grainDigS` (LOOSE) | 1.0 | 0.5–2 | sim s | — | des | no | Mound, backfill, seals, collapse debris: the fastest (ADR-006 §3.1). 10 ticks. |
| `grainDigS` (WOOD) | 8.0 | 5–15 | sim s | — | des | no | Only with a carpenter mechanic (none in the MVP). 80 ticks. |
| `digSizeExponentRatio` | 1.0 | 0.5–2 | exponent | — | des | yes | Dig time × (`refSizeMm` / size)^exponent: bigger heads cut faster. Mandible force scales roughly with head cross-section (length²), but a bigger ant also handles a bigger share of a fixed grain; 1.0 is the middle. |
| `refSizeMm` | 4.0 | — | mm | M1 `workerBodyLengthMm` | sp | no | Size at which `grainDigS` applies. |
| `digSizeFactorMinRatio` / `digSizeFactorMaxRatio` | 0.5 / 1.5 | — | × worker rate | — | des | no | Clamp on the size factor. A nanitic at 0.7 × size digs at 0.7× (time × 1.43). The queen hits the 1.5 cap. |
| `queenDigRatio` | 1.5 | 0.75–2 | × worker dig rate | — | des | yes | ADR-006 §8. Equals the size cap: a 9 mm queen (M1 `queenBodyLengthMm`) is strong but not built for digging. Founding queens of claustral species do dig their own burrow (`holldobler1990`, general). |
| `moistureDigFactorQ8` (dry, moist, wet) TOPSOIL | 384, 256, 320 | dry 300–512, wet 256–400 | Q8 (256 = ×1) | mikheyev2004, pielstrom2014 | rel | yes | ADR-006 §7.1 factor. Ants dig moist soil most readily; dry soil is hard, soaked soil sticky. *F. pallidefulva* removed more sand the moister it was (r = 0.33, `mikheyev2004`); *Atta* prefer moist clay but avoid the wettest (26 % water, `pielstrom2014`). If the schema has one factor per class, use this row. |
| `moistureDigFactorQ8` CLAY | 768, 256, 512 | dry 512–1,024, wet 256–1,024 | Q8 | pielstrom2014 | rel | yes | Dry clay is very hard (×3): *Atta* dig dry clay (14 % water) 2.9× slower per worker than wet clay (≥ 22 %). Wet clay ×2 is the group-level reading: individuals dig wet clay fastest, but group output collapses near saturation (4 g vs 136 g in 48 h), and the game's "wet" is the rain-soaked state. |
| `moistureDigFactorQ8` SAND | 256, 256, 256 | — | Q8 | — | des | no | Sand cuts the same at any moisture; its moisture effect is on spans. |
| `moistureDigFactorQ8` LOOSE | 256, 256, 320 | — | Q8 | — | des | no | |

Temperature: `grainDigS` is at 25 °C. M2 has a constant temperature; M3.1 applies the speed
Q10 table to digging as to walking.

### 1.3 Stable ceiling spans

Rule (ADR-006 §9.1): a ceiling run longer than `S = span(material, moisture) × ceilingSpanRatio`
cells loses its middle cells at a trigger. Spans are whole cells.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `spanMoistCm` TOPSOIL | 8 | 6–12 | cm (cells) | — | des | yes | Moist loam holds a low arch of several cm (mole and vole burrows in garden soil are a few cm wide and stand for seasons; `des`). Chosen so the 4 × 4 founding chamber and 6–8 cm brood rooms stand, and the 12 cm wide room of the rain test (§9) falls. |
| `spanDryCm` TOPSOIL | 5 | 3–6 | cells | spec §5 | des | yes | "Collapses when dry". Dry loam loses the cohesion of water films and crumbles (`gen`, hillel1998, qualitative). |
| `spanWetCm` TOPSOIL | 4 | 3–5 | cells | spec §5 | des | yes | Soaked soil is weak and heavy. Must be ≥ 4 so that the founding chamber (4 wide) survives rain when the shaft is open (§3.2). |
| `spanMoistCm` CLAY | 12 | 10–16 | cells | spec §5 | des | yes | "Stable". |
| `spanDryCm` CLAY | 10 | 8–14 | cells | — | des | yes | Dry clay is hard and strong but cracks; slightly below moist. |
| `spanWetCm` CLAY | 8 | 6–10 | cells | — | des | yes | Wet clay is plastic and sags; still the strongest when wet. |
| `spanMoistCm` SAND | 5 | 3–6 | cells | — | gen | yes | Moist sand holds by capillary cohesion (the sandcastle effect, `gen`, hillel1998), dry sand runs. |
| `spanDryCm` SAND | 2 | 1–3 | cells | spec §5 | gen | yes | Dry sand has no cohesion: a 3-wide room in dry sand collapses at the first trigger. |
| `spanWetCm` SAND | 3 | 2–4 | cells | — | des | yes | Rain-wet but draining sand keeps some cohesion; saturated sand flows. The game's "wet" is the rain-soaked state. |
| `spanMoistCm` LOOSE | 3 | 2–4 | cells | — | des | no | Backfill and debris: a 3-wide room just stands when moist. |
| `spanDryCm` / `spanWetCm` LOOSE | 1 / 1 | — | cells | — | des | no | Rooms dug in loose fill fall at the next trigger. |
| `spanDryCm`/`Moist`/`Wet` WOOD | 20 / 20 / 15 | — | cells | — | des | no | Only matters for a carpenter species. |
| ROOT, STONE, BEDROCK | anchor | — | — | ADR-006 §9.1 | — | no | Split ceiling runs. Stones and roots support the soil around them. |
| `ceilingSpanRatio` (*L. niger*) | 1.0 | 0.8–1.2 | × material span | — | des | yes | Reference species. Other species in their C1 files (for example a larger digger with deeper chambers could get 1.2). |

### 1.4 Drainage and water

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `drainageCmPerGameDay` SAND | 80 | 40–150 | cm per game day | hillel1998 (ordering) | des | yes | Groundwater recession rate after rain (ADR-006 §9.2), diel class (§0.1). Saturated hydraulic conductivity of sand is about 10⁻⁵–10⁻⁴ m/s, roughly 1–9 m per day (`gen`, hillel1998); the game uses only the ordering and keeps rates in a playable band. |
| `drainageCmPerGameDay` LOOSE | 40 | 20–80 | cm/gd | — | des | no | Loose, air-rich fill drains fast. |
| `drainageCmPerGameDay` TOPSOIL | 20 | 10–40 | cm/gd | hillel1998 (ordering) | des | yes | Loam conductivity about 10⁻⁶–10⁻⁵ m/s (`gen`). |
| `drainageCmPerGameDay` ROOT | 20 | — | cm/gd | — | des | no | As topsoil (root channels drain). |
| `drainageCmPerGameDay` CLAY | 4 | 1–8 | cm/gd | hillel1998 (ordering) | des | yes | Clay conductivity is orders of magnitude lower (10⁻⁹–10⁻⁷ m/s, `gen`); a real clay pond can stand for days. 4 keeps a 3-row perched pond to about 0.75 game days (9 min at 1×). Real-proportional values (< 0.1) would make clay floors permanent ponds. |
| `drainageCmPerGameDay` WOOD | 5 | — | cm/gd | — | des | no | |
| `drainageCmPerGameDay` STONE, BEDROCK | 0 | — | cm/gd | — | des | no | Impermeable. Excluded from the section mean (they hold no water table), else a stony column would never drain. **Ask M2-G**: mean over permeable cells only. |

### 1.5 Heat and collapse triggers

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `heatStoreRatio` TOPSOIL | 1.0 | — | × topsoil | campbell1998, hillel1998 | gen | yes | Reference. Moist mineral soil: volumetric heat capacity about 2–3 MJ m⁻³ K⁻¹, thermal conductivity about 1–2 W m⁻¹ K⁻¹ (`gen`, textbook ranges). |
| `heatStoreRatio` CLAY | 1.2 | 1.0–1.4 | × topsoil | campbell1998 | gen | yes | Wetter, denser: more heat capacity. |
| `heatStoreRatio` SAND | 0.9 | 0.6–1.1 | × topsoil | campbell1998 | gen | yes | Dry sand has low capacity and conductivity (about 0.3 W m⁻¹ K⁻¹); moist sand conducts well. 0.9 is the moist-to-dry middle. |
| `heatStoreRatio` LOOSE | 0.6 | 0.4–0.8 | × topsoil | campbell1998 | gen | yes | Air-filled fill insulates. Also used for the mound. |
| `heatStoreRatio` ROOT | 0.8 | — | × topsoil | — | des | no | |
| `heatStoreRatio` WOOD | 0.5 | — | × topsoil | campbell1998 | gen | no | Wood conducts heat poorly (about 0.1–0.2 W m⁻¹ K⁻¹). |
| `heatStoreRatio` STONE | 2.0 | 1.5–3 | × topsoil | campbell1998, spec §5 | gen | yes | Rock conducts 2–3× better than moist soil (granite about 2.5–3.5 W m⁻¹ K⁻¹) with a similar or higher heat capacity, so a sunlit stone heats through quickly and stays warm into the evening. Spec: "stones are heat stores". Feeds `stoneBonusC` (§5.1). |
| `heatStoreRatio` BEDROCK | 2.0 | — | × topsoil | — | des | no | |
| `collapseOnTriggerFraction` | 1.0 | — | probability | ADR-006 §9.1 | des | no | Every over-span ceiling falls at a trigger (deterministic, N7). |
| `rainCollapseCheckTicks` | 720 | 300–1,800 | ticks (diel) | — | des | no | 0.1 game days (2.4 game hours, 72 s at 1×) between collapse checks while rain lasts. One check at rain start plus one per 0.1 gd: a 0.2 gd shower gives 3 checks; cascades show at the next check. |
| `vibrationSpanRatio` | 1.0 | 0.6–1.0 | × span | — | des | no | Optional: a vibration event (M5 humans, mower) could shorten every span to 0.75×. Needs an ADR-006 addendum; 1.0 keeps the ADR rule. |
| `rainWetDepthCm` | 10 | 5–30 | cm | — | des | yes | Cells within this depth of the ground or of an open entrance are wet while rain lasts. A heavy shower wets the top decimetre of a loam (`des`; infiltration depth depends on rain amount). |
| `moistThresholdFraction` | 0.4 | 0.2–0.5 | fraction | — | des | no | `moistureBaseFraction` ≥ this = moist by default. |

### 1.6 Gameplay checks of the dig rates

1. **Founding dig (§3.2)**: 26 cells (208 grains) of topsoil at 2.0 / 1.5 = 1.33 s each ≈ 270 s,
   9 game hours, 4.5 minutes at 1×, 27 s at 10×. In clay: 4.0 / 1.5 = 2.67 s per grain, 555 s,
   18.5 game hours, 9.3 minutes at 1×. Topsoil is quick but collapses; clay is safe but slow,
   and the queen is exposed for about twice as long (§3.6). That is the founding site choice.
2. **A digger's cycle**: loosen 2 s, walk up 20–40 cm loaded (about 10–15 s at the M1 speed,
   slower loaded), drop at the mound (about 5 s), walk back (10–15 s): about 30–40 s per grain,
   so a full-time digger opens about 2.3–3 cells per game day. Real reference (field guide, not
   a game rate): a *F. pallidefulva* worker carries about 30 % of her body mass per load, loads in
   about 15 s and climbs at about 3 cm/s at 28 °C (`mikheyev2004`, `rel`). For a 1.54 mg
   *L. niger* worker that is about 0.5 mg per load (derived), so one game grain (≈ 160 mg) stands
   for about 350 real loads. Real dig rates per worker (0.011 cm² per hour of a 2 mm layer for
   *L. niger*, `toffin2010`) are thousands of times slower than this game rate: the deliberate
   compression of §0.2.
3. **Colony need**: §6.1 gives about 1,700 cm² of air after one game year for about 1,200
   workers. Growing that over about 23 open game days needs about 75 cells per game day,
   25–30 full-time diggers, about 2–3 % of the workforce (acceptable range 2–10 %). Real nests
   are of the same order: *F. pallidefulva* spends at least 6 % of worker time digging for two
   nest moves a year (`mikheyev2004`), and in *P. badius* a minority digs, consistently (82 % of
   old and 19 % of young workers seen carrying soil; `tschinkel2004`), which supports DIG as a
   persistent role. Digging is cheap enough not to starve foraging, and expensive enough that a
   blueprint of 500 cells takes a small colony a game day or more.
4. **ADR-006 §13 budget**: 200 diggers in a 512 × 200 section with mound walks of about 100 cm
   (70 s per grain) open about 0.36 cells per second at 1×, close to the 0.3 the budget
   assumes.

---

## 2. Garden soil profile and scenario soil blocks

### 2.1 Central European garden profile (default `garden`)

A lawn or bed on a brown earth: a dark, worked topsoil of about 20–30 cm over a loamy,
clay-enriched subsoil (`gen`, the usual Ap horizon over a B horizon in Cambisols and Luvisols;
hillel1998 for horizons in general). Groundwater in a garden lies usually well below 1 m; a
pond-edge variant has it shallow.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sectionWidthCm` | 256 | 128–512 | cm | ADR-006 §17 N4 | des | no | Default section. |
| `sectionDepthCm` | 200 | 100–200 | cm | spec §3 | des | no | |
| band 1 `toDepthCm` | 25 | 20–35 | cm | — | gen | yes | Worked topsoil. |
| band 1 `materialWeights` | TOPSOIL 0.92, SAND 0.05, CLAY 0.03 | — | weights | — | des | no | Mostly loam with sand pockets. |
| band 2 `toDepthCm` | 60 | 45–80 | cm | — | gen | yes | Transition to subsoil. |
| band 2 `materialWeights` | TOPSOIL 0.55, CLAY 0.35, SAND 0.10 | — | weights | — | des | no | |
| band 3 `toDepthCm` | 200 | — | cm | — | des | no | Subsoil. |
| band 3 `materialWeights` | CLAY 0.65, TOPSOIL 0.20, SAND 0.15 | — | weights | — | des | no | Clay-rich, with sand lenses. Floods and drains slowly. |
| `stones.perSquareMetreCount` | 6 | 0–20 | stones per m² of section | — | des | no | About 30 in a 256 × 200 section; enough that most players find one near the founding site. |
| `stones.radiusMinCm` / `radiusMaxCm` | 1 / 6 | — | cm | — | des | no | Pebbles to fist-sized stones. A surface slab (paving) is a biome feature for M3, not generated here. |
| `roots.perMetreCount` | 2 | 0–6 | roots per metre of width | — | des | no | Only woody roots of shrubs and hedges: ROOT cells are impassable, and fine grass roots are not modelled. |
| `roots.lengthMinCm` / `lengthMaxCm` | 10 / 40 | — | cm | — | des | no | |
| `roots.maxDepthCm` | 50 | 30–100 | cm | — | des | no | |
| `groundwaterDepthCm` | 150 | 100–300 | cm | — | des | yes | Below the nest depths of §4 in dry weather; a heavy rain brings it to 110 cm (§2.2), so a nest dug deeper than about a metre risks flooding. Pond-edge variant: 60. |
| `moistureBaseFraction` | 0.6 | 0.3–0.8 | fraction | — | des | no | Moist by default (≥ 0.4). A `dryPatch` variant (ADR-009 C1) uses 0.3 = dry. |

### 2.2 Groundwater and rain

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `rainGroundwaterRiseCm` | 40 | 10–80 | cm at intensity 1 | — | des | yes | Perched water over the clay subsoil after heavy rain. Scaled by the event's intensity (0–1). |
| `groundwaterRiseCmPerGameHour` | 5 | 2–10 | cm per game hour | — | des | no | Full rise after 8 game hours (4 min at 1×) of heavy rain. 1,280 pu per 300 ticks = 4.27 pu per tick = 213 pu per 50-tick environment update. |
| fall after rain | mean `drainageCmPerGameDay` of the permeable cells between the level and the base | — | cm/gd | ADR-006 §9.2 | des | no | Garden subsoil mean ≈ 0.65 × 4 + 0.20 × 20 + 0.15 × 80 = 18.6 cm/gd: a 40 cm rise is gone in about 2.2 game days. |
| `clayPondRowsPerGameHour` | 1 | 0.5–2 | rows per game hour | — | des | no | Perched water on clay-floored rooms an open entrance reaches (ADR-006 §9.2). A 3-high room fills in 3 game hours of rain. |
| pond clearing | clay `drainageCmPerGameDay` (4 rows per game day) | — | rows/gd | ADR-006 §9.2 | des | no | |
| `drownHazardPerGameHour` | 0.05 | 0.02–0.2 | probability per game hour, adults | — | des | yes | Mean survival under water 20 game hours (10 min at 1×). Many ants survive submersion for hours (`gen`, qualitative; no *L. niger* figure known). Per 10-tick physiology visit: 0.001667. |
| `broodDrownHazardPerGameHour` | 0.10 | 0.05–0.3 | probability per game hour | — | des | yes | Brood cannot walk out and its cocoons and cuticle are thinner; twice the adult rate makes rescuing brood the urgent job. Per visit: 0.003333. |
| scheduled rain for M2 tests | 6 events per game year, 0.15–0.3 gd each, one heavy (intensity 1.0) | — | — | — | des | no | Central Europe has rain on about every second day; at one event per day a 28-day year would be all rain. M3.2 weather replaces this. |

### 2.3 Scenario soil blocks (for M2-D and the data pass)

| Scenario | Section | Soil | Purpose |
| --- | --- | --- | --- |
| `m2-founding` | 256 × 200 | §2.1 garden, seeded; landing point at x = 128 on the surface; no player intent in headless runs (pick timeout, digs where she lands) | Founding bands F1–F6 |
| `m2-nest` | 256 × 200 | §2.1 garden; founding start; rain as in §2.2; M1 rich supply | One-year bands F7–F10 |
| `m2-rain-collapse` | 128 × 64 | pure TOPSOIL, no stones, no roots, moisture 0.6, groundwater 200; prebuilt: room A 12 × 4 cm at depth 4 cm (ceiling at 3), room B 4 × 4 cm at depth 4 cm, room C 8 × 4 cm at depth 30 cm, one shaft each to the surface; one rain event at tick 100 | F11: A falls, B and C stand |
| `bench-20k-nest` | 512 × 200 | pure TOPSOIL (rain off) | ADR-006 §13; 12 rooms of 40 × 48 cm suit the §6.1 comfort density for 46,000 entities |
| legacy `m1-*`, benches | ADR-006 §4.3 | TOPSOIL default | unchanged bands |

Rain-collapse check: room A is 12 wide > moist span 8 (and > wet 4); room B is 4 ≤ wet span 4;
room C is deeper than `rainWetDepthCm` and 8 ≤ moist span 8. The result is deterministic.

---

## 3. *Lasius niger* founding

### 3.1 Timeline in game time (default data)

| Phase (ADR-006 §8 state) | Real | Game | At 1× | At 10× |
| --- | --- | --- | --- | --- |
| LANDED: waits for `nestSite` | minutes to hours (`des`) | ≤ `foundingPickTimeoutS` 120 s | ≤ 2 min | ≤ 12 s |
| WALKING to the site | — | distance / 1.5 cm/s (50 cm: 33 s) | 0.5 min | 3 s |
| DIGGING shaft and chamber (topsoil) | a few hours (`des`) | 208 grains ≈ 270 s = 0.38 gd | 4.5 min | 27 s |
| SEALED: sealing | — | 16 LOOSE grains ≈ 11 s | — | — |
| SEALED: first egg | about 2 days | 0.153 gd | 1.8 min | 11 s |
| SEALED → first nanitic ecloses | about 42 days (2 + 40; `szabo2023`) | 3.22 gd for the first egg's mean (first eclosion of the batch about 3.1) | 39 min | 3.9 min |
| NANITICS → OPEN (3 nanitics, seal dug out) | days (`des`) | about +0.2 gd | +2.4 min | +14 s |
| Whole founding, landing → OPEN | about 6–7 weeks | about 3.9 gd | about 46 min | about 4.6 min |

### 3.2 Shaft and founding chamber

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `foundingShaftDepthCm` | 10 | 8–14 | cm | tschinkel2003 | des | yes | No *L. niger* figure found. A founding *P. badius* nest is one chamber at the end of a 20 cm vertical tunnel (`tschinkel2003`, a large ant in deep sand, `rel`, weak); *L. niger* founding burrows are probably shorter and often under a stone. Game 10 cm puts the chamber ceiling at the edge of `rainWetDepthCm` and gives the player a visible shaft. The range stays the game's tuning range (the research pass suggested 5–20 as the real spread; below 8 the chamber sits in the rain-wet layer, above 14 the founding dig gets long). |
| `foundingShaftWidthCm` | 1 | — | cells | — | des | no | One cell (the queen is about 9 mm long, 2–3 mm wide). |
| `foundingChamberWidthCm` | 4 | 4–5 | cm | — | des | no | Real founding chambers are about a queen's length or two across (1–2 cm, `des`). Game minimum: a room needs ≥ 16 cells (ADR-006 §10.1), so 4 × 4. Must not exceed `spanWetCm` TOPSOIL (4): the chamber stands in rain while the shaft is open. |
| `foundingChamberHeightCm` | 4 | 4 | cm | — | des | no | 16 cells, the smallest room. Comfortable for queen + 15 brood + 10 nanitics at the §6.1 density (32 entities). |
| founding cells to dig | 26 (208 grains) | — | cells | derived | — | no | 10 shaft + 16 chamber. |
| `foundingSealCellsCount` | 2 | — | cells | ADR-006 §8 | des | no | Top two shaft cells, filled with 16 LOOSE grains from the shaft-top `moundGrains`. |
| `queenWalkSpeedCmS` | 1.5 | 1–3 | cm/s | — | des | yes | Half the worker speed: heavy, wings just shed. 0.15 cm/tick. |
| `foundingPickTimeoutS` | 120 | 60–300 | sim s | — | des | no | 1,200 ticks. Then she digs where she is (headless runs). |

### 3.3 Brood and nanitics

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `foundingFirstEggRealDays` | 2 | 1–5 | real days after sealing | — | des | yes | Life history: 0.153 gd, 1,105 ticks. Claustral queens begin laying within days of sealing (`gen`, keeping reports; no figure cited). |
| `foundingEggBatchCount` | 12 | 10–25 | eggs that become workers | holldobler1990 | des | yes | First batch; laying then pauses until OPEN (as built, M2-F). At `eggBaseRatePerRealDay` 1 (13.04 per game day) the batch takes 0.92 gd. Without the pause the queen would lay about 50 eggs before the first worker, which her reserves cannot raise. The sim has no brood mortality in founding, so this counts only the eggs that are raised: the trophic and eaten eggs of a real claustral batch (`holldobler1990`, general) are inside the protein buffer, which stands for the queen's salivary secretions and trophic eggs. Revised from 15 (§15.1). |
| `naniticCountCount` | 10 | 5–15 | workers | spec §5, M1 2.1 | gen | yes | Unchanged from the M1 file. The first `naniticCount` eclosions are nanitics (ADR-006 §8). |
| `naniticSizeRatio` | 0.70 | 0.6–0.85 | × worker length | — | des | yes | Nanitics are noticeably smaller than later workers (`holldobler1990`, general). 0.7 × 4 mm = 2.8 mm, near the small end of the worker range (3–5 mm, `seifert2007`). `size` column 28 (0.1 mm). |
| `naniticMassRatio` | 0.343 | 0.22–0.61 | × worker mass | derived | des | yes | Size ratio cubed. 0.53 mg fresh. |
| nanitic crop, reserve | 51 µg, 5 µg | — | µg sugar | derived | des | no | × mass ratio (ADR-006 §8 "crop … scaled by the same ratio"; the ADR says size ratio: **use the mass ratio for stocks**, they scale with volume). |
| nanitic rest metabolism | 12.5 µg/gd | — | µg sugar per game day | derived | des | no | 28 × 0.343^0.75 (the M1 mass rule). Daily rate. |
| `naniticLifespanRatio` | 0.70 | 0.5–1.0 | × worker lifespan | ADR-006 §8 | des | yes | 434 × 0.7 = 304 real days = 23.3 gd (167,797 ticks). Nanitics are often said to be short-lived; I know no measured value. |
| `naniticsToOpenCount` | 3 | 1–5 | nanitics | — | des | no | The colony marks the seal with DIG_MARK when this many exist (ADR-006 §8). About 0.2 gd after the first eclosion. |
| `foundingBroodDurationRatio` (*new*) | 0.833 (5/6) | 0.75–1.0 | × M1 stage durations | szabo2023, tschinkel1993 | sp | yes | Applies to brood laid while the nest is SEALED (the nanitic batch). Turns the M1 12 / 18 / 18 days into 10 / 15 / 15. Nanitic broods develop faster: in *S. invicta* the more minims a queen raised, the smaller and faster they were (`tschinkel1993`). 1.0 restores the old 50-day timeline. In Q8: 213. |
| egg → adult (founding) | 40 | 36–48 | real days | szabo2023, M1 3.1 | sp | yes | M1 stage durations × `foundingBroodDurationRatio`. 3.07 gd, 22,093 ticks. *L. niger* queens at 24.5 °C had their first workers about 42 days after the flight (`szabo2023`; total only, no stage split), so first egg (2 d) + 40 d. The M1 stage split stays unsourced (`kipyatkov2004` not reachable). M2 has no temperature effect. Revised from 48 (§13). |

### 3.4 Queen reserves (game units)

**What nature does.** A claustral queen does not feed while sealed. She breaks down her flight
muscles and draws on her fat body, and feeds the first larvae with salivary secretions and
trophic eggs; she loses a large share of her mass by the time the first workers appear
(`holldobler1990`, general). Claustral *S. invicta* queens lose 54 % of live mass, 64 % of dry
mass, 73 % of fat and 67 % of energy during founding (`tschinkel1993`, `rel`); hence
`foundingQueenMassLossFraction` 0.5.

**Real-mass check (why the game uses prey-equivalent units).** Ten nanitics of 0.53 mg fresh
are about 1.6 mg of dry ant. In the M1 unit (dry prey eaten at 30 % conversion) that is
5.3 mg of dry prey, more than a 12 mg queen's whole dry mass. The queen converts her own tissue
far more efficiently than larvae convert prey, and claustral queens are fat when they fly. So
the protein buffer below is in **prey-equivalent** game units, not queen tissue. The fire-ant
figure supports this: after a fixed cost of 1.5–2.8 mg live mass, queens made about 0.6 mg dry
progeny per mg dry mass lost (0.34 J per J; `tschinkel1993`), about twice the 30 % at which
larvae convert prey (check value `queenToBroodDryEfficiencyRatio` below). Whether the mass budget
closes for a real *L. niger* queen (fresh and dry mass at the flight, fat share) is checklist
item 3.

**Game budget** (sealed → food arrives: first nanitic 3.22 gd + opening and first sugar ≈ 0.5
gd = 3.72 gd; budget 4.4 gd to cover slow seeds, the same 18 % slack as the first draft's 5.0 gd
over 4.34):

| Item | Formula | µg sugar | µg prey |
| --- | --- | --- | --- |
| queen before the seal (revised §15.2) | 130 µg/gd × 0.57 gd | 75 | — |
| queen upkeep while sealed | 130 µg/gd × `foundingQueenMetabolismRatio` 0.75 × 4.4 gd | 429 | — |
| larval sugar | 12 larvae × 59.07 × 0.343 | 243 | — |
| nanitic stocks at eclosion (revised §15.2; replaces "nanitic upkeep until food" 150) | 10 × (5 reserve + 17 crop) | 223 | — |
| larval protein (revised §15.1) | 12 larvae × 118.14 × 0.343 | — | 486 |
| eggs | 12 × 3.07 | — | 37 |
| **sum** | | 970 | 523 |
| **with margin** | × 1.3 sugar, × 1.25 prey | **1,250** (1,261) | **750** (654; kept) |

Expected use by OPEN (revised §15, from the M2-F measurement of 803 µg sugar and 654 µg prey
used by 15 larvae): about 742 of 1,250 µg sugar (about 41 % left) and 523 of 750 µg prey (about
30 % left), both inside band F6. The nanitics' upkeep until food is paid out of their own stocks,
so it is not a second item.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `foundingReserveUgSugar` | 1,250 | 900–1,500 | µg sugar (stock) | derived | des | yes | Put in `reserve`, above the normal queen cap (130) while founding (ADR-006 §8). Counted as initial stock in the energy ledger. Revised from 800 (§13): sealed-queen upkeep 0.3× → 0.75× and the shorter founding. Revised from 1,100 (§15.2): the nanitics' stocks (223 µg) come out of this reserve, and the pre-seal upkeep is now counted. |
| `foundingProteinUgPrey` | 750 | 600–1,000 | µg dry prey equivalent (stock) | derived | des | yes | Protein buffer (`broodFed`). **2,050** if nanitic larvae cost a full worker's protein (N8). |
| `foundingQueenMetabolismRatio` | 0.75 | 0.5–1.0 | × queen rest metabolism | tschinkel1993, porter1993 | rel | yes | Sealed *S. invicta* queens spend 0.029 J per mg lean mass per hour at 30 °C (`tschinkel1993`); scaled to a 12 mg queen with the fire-ant lean share (29 %) and to 25 °C with respiration doubling per 10 °C (`porter1993`) that is about 100 µg sugar per day, 0.8× the game's 130 µg/gd rest rate (derived; the lean share is the weak link). A strong depression (0.3) is not supported. 97.5 µg/gd. Ends at OPEN. Revised from 0.3 (§13). |
| `foundingQueenMassLossFraction` | 0.5 | 0.4–0.65 | fraction of fresh mass | tschinkel1993, holldobler1990 | rel | yes | Claustral *S. invicta* queens lose 54 % of live mass and 73 % of fat (`tschinkel1993`). Field-guide fact only. Revised from 0.4 (§13); the M1 row (`m1-colony-numbers.md` §2.1) should follow in the data pass. |
| `queenToBroodDryEfficiencyRatio` (check) | 0.6 | 0.3–0.6 | mg dry progeny per mg dry queen mass lost | tschinkel1993 | rel | no | Not a sim value. Supports the prey-equivalent unit argument above. |
| `queenFreshMassMg` | 12 | 8–20 | mg | — | des | yes | M1 row, unchanged. |
| reserve left at OPEN (target) | 20–40 % | ≥ 10 % | of the start values | derived | des | no | Exit band F6. |

### 3.5 Opening rule

1. When `naniticsToOpenCount` (3) workers exist, the colony puts DIG_MARK on the two seal cells
   (ADR-006 §8 state 4).
2. Nanitics dig the seal out from below. **Edge case for M2-G**: with every entrance sealed,
   CARRY_OUT has no exit. Proposal: a grain from a seal cell is carried *up* into the cell above
   once that cell is air, and out of the top cell directly to the mound, so the seal opens
   without a grain being held forever. Conservation holds.
3. When the top cell opens, the entrance is open again (flag bit1 clears), nest `state` 3, the
   founding hazard ends, the queen's reserve cap returns to normal (excess stays until used) and
   `foundingQueenMetabolismRatio` and `foundingBroodDurationRatio` stop applying (brood laid
   after OPEN uses the M1 stage table).

### 3.6 Founding hazard

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `foundingHazardPerGameHour` | 0.002 | 0.0005–0.01 | probability per game hour | — | des | yes | Until SEALED (ADR-006 §8). Exposure in topsoil: about 4–6 game hours on the surface (pick, walk) + 9.4 digging and sealing = 13.4–15.4 h → 2.7–3.0 % deaths per run. Over 20 seeds P(≥ 3 deaths) ≈ 2 %, so F1 (≥ 18 of 20) holds. In clay (23–25 h with the 4 s clay grain) about 4.7 %. Per 10-tick physiology visit: 6.67 × 10⁻⁵. Diel class. Real survival of founding queens is very low (spec §5 "1 in 1,000", checklist item 19), mostly from predation at and after the flight. |
| optional split: `foundingSurfaceHazardPerGameHour` / `foundingShaftHazardPerGameHour` | 0.004 / 0.001 | — | per game hour | — | des | no | Same total for the default site (0.024 + 0.009). Rewards a quick site pick. Needs one extra key. |
| difficulty scaling | easy 0.5×, medium 1×, hard 3× | — | × hazard | — | des | no | Hard at 3× gives about 9 % per run in topsoil; the "feel dangerous" target of spec §5. Belongs in `tuning.difficulty` (ADR-009 D1). |
| `pleometrosisAllowed` | false in M2 | — | flag | sommer1995 | sp | yes | *L. niger* queens may found together (M1 row). Not in M2; keep for later. |

---

## 4. Nest architecture

### 4.1 Real reference values (for the field guide and plausibility only)

No field measurement of *L. niger* nest geometry was found (research pass, `m2-nest-research.md`
§12). The rows below use related soil-nesting ants (`rel`) or are `des`, and serve to judge
whether game nests look right.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `nestMicrohabitat` | soil, often under sun-warmed stones, paving or other cover | — | — | bwars2026a, seifert2017 | sp | no | `seifert2017` Table 8 and `bwars2026a`. Hence the game's stone heat bonus (§5). |
| `nestDepthTypicalCm` | 40 | 25–100 | cm | mikheyev2004, tschinkel2003, tschinkel2004 | rel | yes | *F. pallidefulva* nests are 30–45 cm deep for 92–2,946 workers; small *Aphaenogaster* nests 20–30 cm; incipient *P. badius* nests 29–37 cm. Winter chambers below frost (spec §5: 50+ cm). No *L. niger* figure found. |
| `chamberShape` | flat, horizontal chambers on descending tunnels; **top-heavy**: more than half of the chamber area in the top quarter of the nest, about 40 % in the top tenth | — | — | tschinkel2003, tschinkel2004, mikheyev2004 | rel | yes | Nest casts of several species; chamber area falls about 75 % per 10-fold increase in depth at every colony size (`tschinkel2004`), most *F. pallidefulva* nest volume lies in the top 15 cm (`mikheyev2004`). *Lasius* nests are often described as irregular and spongy near the surface. Advisory check A2 (§9). |
| `chamberHeightRealMm` (field guide) | 10–15 | — | mm, in ants of 5–8 mm | mikheyev2004, tschinkel2004 | rel | yes | *F. pallidefulva* 15 ± 1.4 mm; *P. badius* about 1 cm. Not a sim value; confirms "low, flat chambers". *L. niger*, a smaller ant, presumably lower (`des`). |
| `tunnelWidthRealMm` | 3–5 | 2–8 | mm | mikheyev2004, gautrais2014 | des | yes | About one to two worker widths, so two ants can pass. Measured widths are for larger ants (*F. pallidefulva* 13 ± 1.4 mm, `mikheyev2004`; *Messor sancta* 10.4 mm, `gautrais2014`); no *Lasius* figure. Real tunnels are nearly as high as the chambers (13 vs 15 mm). |
| `entrancesMature` | several | 1–10+ | count | — | des | yes | Mature nests often have several openings, sometimes in a small crater of soil. |
| `moundHeightCm` | 0–10 (lawn), more in rough grassland | 0–20 | cm | — | des | yes | *L. niger* builds small soil mounds and craters, smaller and less lasting than the mounds of *L. flavus* (`bwars2026b` describes *L. flavus* mounds; comparison `des`). Mowing and rain flatten them. |

### 4.2 Game targets (what colony digging and player blueprints should produce)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `autoRoomBlockWidthCm` / `HeightCm` | 6 / 4 | 4–8 / 3–5 | cells | ADR-006 §7.3 | des | no | The block the colony digs for a missing room kind. 24 cells (above the 16-cell room minimum); 6 ≤ moist span 8; stands in rain only below `rainWetDepthCm` (N4). If its ceiling would be rain-wet, the block is 4 wide (§14.1). |
| `autoTunnelCm` | 6 | 3–12 | cells | ADR-006 §7.3 | des | no | Tunnel length from the QUEEN room to a new room. |
| `autoMarkCellsPerWindow` | 4 | 1–8 | cells per colony window | ADR-006 §7.3 | des | no | Per 10-tick window: fast enough that marks are never the bottleneck (diggers are). |
| `autoMarkCellsMax` | 48 (revised §17; was 24) | 8–64 | marked face cells | ADR-006 §7.3 | des | no | Caps the marked face cells, so it caps the diggers (about one per face at `cellsPerDiggerCount` 1). 24 held the year colony to about 12–25 diggers, too few for a colony that grows 40 % per 2 gd (§17.2). |
| `cellsPerDiggerCount` | 1 (revised §17; was 2) | 1–4 | marked face cells per engaged digger | ADR-006 §7.1 | des | no | DIG stimulus saturates at one face cell per digger. A **lower** value means **more** diggers per face (§16.3 had the direction wrong). A 1 cm face is two to three 4 mm workers wide, so one digger per face cell is not crowded. |
| `digForagerBiasFraction` | 0.5 | 0–1 | of the forager age bias | ADR-006 §7.1 | des | no | Digging is a middle-age job (spec §4 age table). |
| `entranceMinSpacingCm` | 8 | 5–20 | cm | ADR-006 §5 | des | no | Unchanged. |
| `moundRadiusCm` | 3 | 2–6 | cm | ADR-006 §7.1 | des | no | Dump point within this of the entrance. |
| `moundHalfWidthCm` | 40 | 20–60 | cm | ADR-006 §7.2 | des | no | With the 1:1 slope of the placement rule and 32 headroom rows one entrance's mound holds about 1,500 cells (two sides of 8 columns at 32 plus a 31 → 1 slope): the dug volume of about 1,000 workers (§6.1). Beyond that grains stay in `moundGrains`. |
| entrances by colony size (target) | 1 (< 150 workers), 2 (< 1,000), 3 (< 3,000), 4 | — | entrances | — | des | no | Not a rule in ADR-006 (colonies open entrances only by player marks or by chance): a colony rule for a new shaft when the CO₂ index passes onset is an open question (§11.1 Q3). The CO₂ model (§5.3) is tuned so that these counts keep the index below onset. |
| `foundingChamberTag` | QUEEN | — | tag | ADR-006 §8 | — | no | |

### 4.3 Seasonal brood placement (spec §5, chamber table)

| Situation | Eggs and larvae (BROOD) | Pupae (PUPA) | Why |
| --- | --- | --- | --- |
| Warm day (M3) | shallow rooms, under the mound or a sunlit stone, nearest `broodOptimumC` (28 °C); a few degrees cooler at night (`broodDayNightOffsetC`) | warmest, driest room: just under the mound or a stone | Spec §5; brood develops faster when warm; pupae prefer warmth (`kadochova2014`: *F. polyctena* pupae prefer 29 °C, `rel`). |
| Night or cool day (M3) | deeper rooms, which keep the daily mean temperature (§5.1) | same rule: warmest acceptable | At night the surface cools below the deeper soil. |
| Heat (surface > 32 °C, M3) | deeper | deeper | Avoid the hot top layer. |
| Rain, flooding | out of flooded rooms (ADR-006 §9.2) | same | Flooded rooms are excluded. |
| Winter (M3.8) | WINTER room ≥ 50 cm | — (no brood in winter) | Spec §5. |
| **M2** (constant 25 °C) | the BROOD room closest to 28 °C: the shallowest BROOD room, or one under the mound or a stone | the warmest PUPA room | The depth curve already makes depth matter (§5.1). |

---

## 5. Climate per room (ADR-006 §10.2)

### 5.1 Temperature

Model: `T = Tsurf + (Tdeep − Tsurf) × depthCurveQ16[depthCm] / 65536 + moundBonus +
stoneBonus`. The depth curve follows heat diffusion: temperature swings at the surface shrink
with depth as `exp(−z / d)`, with damping depth `d = sqrt(2κ / ω)` (`gen`, campbell1998,
hillel1998). For moist soil with thermal diffusivity κ ≈ 0.5 mm²/s:

- daily cycle: d ≈ 12 cm; the swing at 12 cm is 37 % of the surface swing, at 24 cm 14 %, at
  50 cm 1.5 %; the peak arrives about 20 minutes later per cm (about 4 hours later at 12 cm);
- annual cycle: d ≈ 2.2 m; the peak arrives about a quarter of a day later per cm (about 26
  days later at 1 m).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `soilThermalDiffusivityMm2PerS` | 0.5 | 0.2–1.0 | mm²/s | campbell1998, hillel1998 | gen | yes | Moist mineral soil. Input to the curve, not a sim value. |
| `dailyDampingDepthCm` | 12 | 8–16 | cm | derived | gen | yes | sqrt(2 × 0.5 mm²/s / 7.27 × 10⁻⁵ s⁻¹) = 117 mm. |
| `annualDampingDepthCm` | 220 | 150–300 | cm | derived | gen | yes | For M3.1 seasons. |
| `depthCurveQ16` | 65536 × (1 − exp(−z / 12)) | — | Q16 by whole cm, 0..200 | derived | gen | no | Built offline into a table (no `exp` in the sim). Values: z 0 → 0; 1 → 5,240; 2 → 10,061; 3 → 14,497; 5 → 22,332; 8 → 31,889; 10 → 37,054; 12 → 41,427; 15 → 46,760; 20 → 53,158; 25 → 57,376; 30 → 60,156; 40 → 63,198; 50 → 64,520; 60 → 65,094; 80 → 65,453; ≥ 100 → 65,520–65,536. |
| `deepCoolingC` | 8 | 4–12 | °C | — | des | yes | M2: `Tdeep = Tsurf − 8` with `Tsurf` = 25 gives 17 °C deep. Summer soil at 50 cm and below in Central Europe is cooler than a warm afternoon by several degrees (`gen`, qualitative). M3.1 replaces it with the annual mean and the damped annual and daily waves. |
| `moundBonusC` | 2 | 0–5 | °C at `moundRefCm` | — | des | yes | A sunlit soil mound warms the rooms under it (spec §5; mound heating is well known for *L. flavus* and wood ants, `kadochova2014` for *Formica*, `rel`). M2: constant; M3: by day only. |
| `moundRefCm` | 8 | 4–16 | mound cells above the room | — | des | no | Bonus scales linearly, capped at 1×. |
| `stoneBonusC` | 3 | 0–6 | °C | spec §5 | des | yes | Room whose ceiling is within 2 cells of a STONE cell that reaches within 5 cm of the surface. × the stone's `heatStoreRatio` / 2 = ×1 for STONE. M3: by day, with a smaller night effect (the stone keeps heat into the evening). |
| `broodOptimumC` | 28 | 26–31 | °C | roces1996, porter1993, anderson2003 | rel | yes | Nurses of three species put brood at 27.5–31 °C (*Camponotus mus* 30.8 by day, 27.5 at night; *S. invicta* 31; *P. salinus* moved brood to soil at 29–36 °C). No *Lasius* value; the spec's 24–28 °C band (ADR-006 §10.3) is at the cool end, so the top of that band. ADR-006 §10.3 picks the BROOD room closest to it. In M2 (25 °C surface) this means the warmest BROOD room, under the mound or a stone. Revised from 26 (§13). |
| `pupaPreferredC` | 28 | 27–31 | °C | kadochova2014, roces1996 | rel | yes | *F. polyctena* pupae prefer 29 °C. Used to rank PUPA rooms in M3; in M2 "warmest" suffices. Equal to `broodOptimumC` now; BROOD and PUPA rooms are ranked within their own tags, so they do not compete. |
| `broodDayNightOffsetC` (*new*, M3) | 3 | 2–4 | °C cooler at night than `broodOptimumC` | roces1996 | rel | yes | *C. mus* nurses choose about 3.3 °C warmer for brood at midday than 8 h later, an endogenous daily rhythm. For M3 brood translocation; not used in M2. |
| `broodDevelopmentMinC` | 10 | 8–14 | °C | — | des | yes | Below this brood does not develop (M3.1 table). Kipyatkov and Lopatina's data are the source to look up. |
| `broodLethalHighC` | 38 | 35–42 | °C | — | des | yes | M3.1. |
| `workerActivityMinC` | 6 | — | °C | spec §3 | des | yes | "Nothing moves below 6 °C". |
| `workerLethalHighC` | 45 | — | °C | spec §3 | des | yes | "Lethal above 45 °C on bare paving". |
| `winterChamberMinDepthCm` | 50 | 40–80 | cm | spec §5 | des | yes | "Below frost depth". Frost depth in Central European gardens varies by winter and cover; tens of cm in a typical winter (`des`). |

### 5.2 Humidity

Q8 scale: 255 = 100 % relative humidity of the room air.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `humidityBaseQ8` (dry, moist, wet) | 160, 230, 250 | — | Q8 at the surface row | — | des | no | 63 %, 90 %, 98 %. |
| `humidityDepthGainQ8PerCm` | 2 | 1–4 | Q8 per cm | hillel1998 | gen | yes | Soil air approaches saturation within a few to ten cm in moist soil (N1). Clamped at 255. |
| `humidityGroundwaterGainQ8` | 20 | 0–40 | Q8 within 10 cm of groundwater | — | des | no | Linear to 0 at 10 cm. |
| `humidityEntranceDryingQ8` | 20 | 0–40 | Q8 for a room within 5 cm of path to an open entrance | — | des | no | Outside air dries the top rooms. Uses the EXIT field. |
| `broodHumidityMinQ8` | 153 | 128–180 | Q8 | spec §3 | gen | yes | 60 %. |
| `broodHumidityMaxQ8` | dropped (255 if the field stays) | — | — | kleineidam2000 | rel | no | No upper humidity limit for brood (N1): nest air in *Atta* nests was always above 90 % RH (`kleineidam2000`), and moist soil air is near saturation. Flooded rooms are excluded separately. ADR-006 §10.3 names the key; if the schema keeps the field, it is fixed at 255 and is not a tunable. Revised from "255, tunable 230–255" (§13). |

### 5.3 CO₂ (ventilation index)

The CO₂ value is a structural ventilation index (ADR-006 §10.2: no occupancy). Soil air already
holds several times the atmospheric CO₂ from roots and soil life (`gen`, hillel1998), and ant
nests accumulate more. Real nests reach a few per cent CO₂ without a noticeable drop in ant
activity: no activity change up to about 7 % in a lab *Atta* colony and 1.09 → 5.69 % when a small
field nest closed its openings (`kleineidam2000`); 0.4 % CO₂ did not change *F. pallidefulva*
digging (`mikheyev2004`); CO₂ hardly changes the dig rate but steers where *Atta* dig
(`halboth2018`, abstract). The game keeps a mild slowdown so that "too few shafts" is a
nuisance (spec §5), not a halving. The index is not a percentage.

```
ventLoad = airCellsOfNest / (openEntrances × airCellsPerEntranceCm2)
co2Q8    = clamp(round(64 × ventLoad + co2ExitGainQ8PerCm × exitPathCm), 0, 255)
speed    = co2SpeedQ8[co2Q8]: 256 up to 128, then linear to 192 (×0.75) at 255
```

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `airCellsPerEntranceCm2` | 2,000 | 1,000–4,000 | cm² of section air per open entrance | — | des | no | One entrance serves 2,000 cm² at index 64. Onset (128) at 4,000 cm² per entrance: one entrance until about 2,500 workers with brood, four until about 10,000. A 20,000-adult nest (`bench-20k-nest`, about 30,000 cm²) sits at index about 120 with four entrances, just below onset. |
| `co2LoadGainQ8` | 64 | 32–96 | Q8 per unit of ventLoad | — | des | no | |
| `co2ExitGainQ8PerCm` | 0.25 | 0–0.5 | Q8 per cm of path to the nearest open entrance | — | des | no | A room 100 cm of tunnel from the exit gets +25. The EXIT field counts 2 per orthogonal cm: per field unit 0.125. Deep, winding nests air badly. |
| `co2OnsetQ8` | 128 | 96–192 | Q8 | — | des | no | No effect below. |
| `co2MinSpeedQ8` | 192 | 128–256 | Q8 (256 = ×1) | kleineidam2000, mikheyev2004, halboth2018 | des | no | ×0.75 at index 255 ("too few shafts in a big nest slows everything inside", spec §5). Nest layer only. The index is dimensionless, so the value stays `des`; the sources say real CO₂ levels barely slow ants. Revised from 128 (§13). |
| CO₂ reference values (field guide) | soil-nest air from about 0.04 % near the surface to about 0.2 % at 1.2 m (harvester ant); 1–2.5 % in large leaf-cutter nests; 5–6 % when entrances are closed; 0.05–15 % reported across social insects | — | % CO₂ | tschinkel2004, kleineidam2000 | rel | no | Field-guide text only; the sim index stays dimensionless. |

---

## 6. Crowding and tunnel capacity

### 6.1 Room density (expansion trigger)

The section holds the whole colony (§0.2), so density per cm² of section is a game unit. M1's
`m1-colony` chamber (1,200 cm²) holds a colony of about 1,000 workers and 1,300 brood; that
is 2 entities per cm², which reads as busy but not jammed at the M1 zoom. M2 keeps that as the
comfort density.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `comfortAreaPerEntityCm2` (implied) | 0.5 | 0.25–1.0 | cm² of room air per adult or brood item | toffin2009, toffin2010 | sp | no | = `nestAreaPerEntityCm2` (0.05) / `expandAboveRatio` (0.10). **Revised §17: 0.71 (ratio 0.07).** Real *L. niger* quasi-2D nests (a 2 mm layer, one ant high) end at 0.25–0.40 cm² per worker (groups of 300 and 50, `toffin2009`; 0.31–0.33 in `toffin2010`). The game counts brood too and its rooms are 3× taller; per worker the game's 1.15 cm² is the lab value × the vertical exaggeration (§0.2). |
| `expandAboveRatio` | 0.07 (revised §17; was 0.10) | 0.06–0.2 | crowding ratio | ADR-006 §7.3 | des | no | N5. Expansion starts when the tagged rooms drop below 0.71 cm² per entity inside (workers on the nest layer, queen and brood). §17.2 has the reasons: 0.10 was set for brood : worker 1.3 and for all workers inside; measured at gd 28, brood : worker is 0.3–0.6 and 20–40 % of the workers are outside. |
| `nestAreaPerEntityCm2` | 0.05 | — | cm² | ADR-008 §b.1 | des | no | Unchanged (M1 sizing rule). |
| `nestCrowdSlowdown` (rooms) | false | — | flag | ADR-006 §6.1 | des | no | Rooms do not slow ants; crowding only drives digging. |
| nest air after one game year (target) | about 1,500 cm² (revised §16.3; was 1,700) | 1,000–3,500 | cm² | derived, toffin2009, mikheyev2004, tschinkel2004 | rel | no | Revised 2026-12-10 for about 1,800 workers, brood : worker 0.6 and digging 2–3 gd behind growth (§16.3). Re-derived in §17.2 (tunnels are tagged and count in the crowding area, foragers outside do not count); band unchanged. Original: about 1,200 workers + 1,560 brood × 0.5 = 1,380 cm² of rooms, plus about 25 % tunnels. Band F8. Real nests grow with worker number (below). |
| `nestSizeScalingExponentRatio` (check) | 0.9 | 0.73–1.0 | exponent b in nest air ∝ workers^b | toffin2009, tschinkel2004, mikheyev2004 | rel | no | Not a sim value: *L. niger* lab groups 0.73 (derived from 20.2 vs 75.2 cm² for 50 vs 300 workers, `toffin2009`), *P. badius* chamber area 0.87 (`tschinkel2004`), *F. pallidefulva* volume 0.96 (`mikheyev2004`). Doubling workers should add 66–100 % air. Advisory check A1 (§9). |
| digging stops at a set size (check) | qualitative | — | — | toffin2009, toffin2010, gautrais2014 | sp | no | Digging decays to zero at a group-size-dependent area (about 15 cm² for 50 *L. niger* workers). The ADR-006 crowding-driven DIG stimulus does the same; no change needed. |
| mound per worker (target) | about 0.7 cells (revised §16.3; was 1.4) | 0.4–1.5 | mound cells (incl. `moundGrains` / 8) per worker | derived | des | no | Equals air dug per worker; band F10. |

**Legacy scenarios (ask M2-K and M2-G).** With `expandAboveRatio` 0.10 the M1 chamber is
crowded from about 2,400 entities, and `bench-20k-living` (46,000 entities in 4,000 cm²) is
crowded at once. If legacy prebuilt nests auto-mark, they will start digging and their M1
bands may move. Recommendation: auto-marking runs only in nests of mode `founding` (and later
`nest` scenarios that opt in), not in `prebuilt` legacy carves.

### 6.2 Tunnels

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tunnelAntsPerCmWidth` | 5 | 3–8 | ants per cm of tunnel width per 4 cm bucket | dussutour2004 | des | no | ADR-006 §6.1. A one-cell tunnel holds 5 ants in a 4 cm stretch (one ant per 0.8 cm, about two body lengths, two lanes) before slowing; two cells hold 10. *L. niger* bridges 1.5–10 mm wide carried the same colony flow (peak about 30–35 ants per minute, read from a figure); narrow passages were relieved by spreading over parallel routes, not by jams (`dussutour2004`, `sp`, qualitative). The game capacity (below) is well above that demand; the value itself stays a design value. |
| tunnel slowdown | `crowdSpeedFraction` 0.5 (M1 key) | — | × speed | tuning | des | no | Unchanged. |
| capacity check | a one-cell tunnel carries about 5 ants per 4 cm at 3 cm/s, about 3.7 ants/s each way before slowing | — | ants/s | derived | des | no | Enough for about 1,000 workers' foraging traffic (M1: about 220 foragers, round trips of a few minutes); a 5,000-worker nest with one narrow neck jams. |

---

## 7. Disease (M2.7)

**The timeline is sourced; the spread rates are design estimates.** *Metarhizium* conidia
penetrate the cuticle within 24–48 h, a non-infectious incubation of 1–2 days follows, and the
cadaver sporulates 1–3 days after death (`pull2018`, *L. neglectus*); at the LD50 dose 20 % of
isolated *L. neglectus* workers were dead by day 3 and 60 % by day 5, while infections picked up
from an exposed nestmate were low-dose and killed only 2 % (`konrad2012`). The structure follows
well-known social-immunity findings, used qualitatively: fungal pathogens such as *Metarhizium* infect ants through spores
on the cuticle; spores can be removed by self-grooming and by nestmates' allogrooming before
they penetrate; spores also pass between ants by contact; cadavers that are not removed become
a source of new spores; colonies limit spread by removing corpses and keeping them away from
brood (`cremer2007`, `stroeymeyt2018` for *L. niger* contact networks, `holldobler1990` for
necrophoresis; qualitative, no figure taken).

### 7.1 Model (for M2-H)

| State | Enters | Leaves |
| --- | --- | --- |
| healthy | — | exposed: room source or contact |
| exposed (spores on the cuticle, contagious) | from healthy; remembers its route (room or contact, one bit) | cleared (grooming, self-grooming) → healthy; after `exposedCarryRealDays` → infected |
| infected (not contagious) | from exposed | dies (cause DISEASE 8) after `infectionLethalRealDays` with `infectionKillFraction` (room route) or `contactInfectionKillFraction` (contact route), else recovers. The draw is made once, at infection. |
| corpse | any death | infectious after `corpseInfectiousAfterRealDays` if not removed |

Sources in M2 are corpses only. Waste (frass, prey remains) has no entities yet; the spec's
"waste" source waits for a waste mechanic.

### 7.2 Values

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `corpseInfectiousAfterRealDays` | 2 | 1–3 | real days after death | pull2018 | rel | yes | Life history: 0.153 gd, 1,105 ticks (110 s at 1×). With the 60 s death cue and normal undertaking, corpses leave long before; only a backlog makes them infectious. *Metarhizium*-killed *L. neglectus* cadavers sporulate 1–3 days after death, up to 12 million conidia each (`pull2018`). Revised from 3 (§13). |
| `roomExposurePerCorpsePerRealDay` | 0.02 | 0.005–0.1 | probability per real day per infectious corpse in the room | pull2018 | des | no | Life-history rate: 0.261 per game day; per 10-tick visit 3.62 × 10⁻⁴. See the check below. Anchor for band D2: ants kept 30 days with one sporulating pupa died of infection in 42 % of cases (`pull2018`). |
| `contactTransmissionFraction` | 0.05 | 0.01–0.2 | probability per contact with an exposed ant | konrad2012 | des | no | Contacts are trophallaxis exchanges and, since §14.2, proximity allogrooming contacts. Tuning anchor: over 2 days, 37 % of 5 nestmates sharing a 5.5 cm dish with one exposed worker carried conidia (`konrad2012`). |
| `contactInfectionKillFraction` (*new*) | 0.05 | 0.02–0.1 | fraction of contact-route infections that die | konrad2012 | rel | no | Spores picked up from an exposed nestmate are a low dose: 64 % of nestmates got low-level infections, 2 % died (`konrad2012`). Without this key contact spread would kill at the room rate (0.6) and be far too lethal. One more key in `tuning.disease`. |
| `groomingClearFraction` | 0.20 | 0–0.5 | probability per contact of an exposed ant with a healthy nestmate (trophallaxis or proximity allogrooming, §14.2) | konrad2012, cremer2007 | des | yes | Allogrooming removes spores (`cremer2007`, qualitative); allogrooming of exposed *L. neglectus* rises in the first 2 days only, and washing spores off 3 h after exposure prevents infection (`konrad2012`). No per-contact efficacy was measured. Set 0 for the no-grooming control test. |
| `selfGroomClearPerRealDay` | 0.5 | 0.1–2 | rate per real day | — | des | no | Life-history rate: 6.52 per game day. Over the 0.077 gd carry phase about 40 % clear themselves. Unchanged 2026-12-10 (§14.2). |
| `allogroomContactsPerRealDay` (*new* 2026-12-10) | 8 | 4–16 (validator 0–20; 0 turns the proximity rule off) | grooming contacts per real day of an exposed ant inside a nest with at least one other ant in its 4 cm bucket | konrad2012, hughes2002, walker2009, okuno2012 | des | yes | §14.2. Life-history rate: 104.3 per game day, 0.1448 per 10-tick visit. Each contact runs the existing contact rule (clear at `groomingClearFraction`, pass spores at `contactTransmissionFraction`). With 0.20 per contact an exposed ant in a nest is groomed clean within its carry phase with probability 1 − e^(−1.6) ≈ 0.80 if every partner is healthy. |
| `nurseBroodGroomClearFraction` | 0.30 | 0–0.5 | per nurse visit to an exposed brood item | — | des | no | Nurses clean brood. |
| `exposedCarryRealDays` | 1 | 1–2 | real days | pull2018, konrad2012 | rel | yes | Conidia penetrate the cuticle within 24–48 h and lose their transferability within 48 h (`pull2018`, `konrad2012`). 0.077 gd, 552 ticks (55 s at 1×). |
| `infectionLethalRealDays` | 3 | 2–5 | real days after infection | konrad2012, pull2018 | rel | yes | Exposure → death = `exposedCarryRealDays` + this = 4 real days (range 3–7). At the LD50 dose 20 % of isolated *L. neglectus* were dead by day 3 and 60 % by day 5 after exposure, so the median death of those that die falls near day 4 (`konrad2012`); incubation 1–2 days after penetration (`pull2018`). 0.230 gd, 1,657 ticks. Revised from 5 (§13; the research pass proposed keeping 5, which put every death at day 6, after all observed deaths). |
| `infectionKillFraction` | 0.6 | 0.4–0.6 | fraction of room-route infections that die | konrad2012, pull2018 | rel | no | Cadaver (room) exposure: about 50 % at the LD50 dose (`konrad2012`); 42 % of ants housed with a sporulating pupa died (`pull2018`). 0.6 sits at the top so that an untended corpse pile is a visible threat. Survivors return to healthy (no immunity in M2). |
| queen | as workers, groomed by attendants (`queenCareWeightCount`) | — | — | — | des | no | Her death ends laying; keeps the "neglected nest can collapse" stake. |

**Check.** Ten infectious corpses in a room: 10 × 0.261 = 2.6 exposures per occupant per game
day, about 0.11 per game hour. Of the exposed, about 40 % clear themselves, and a busy room
grooms most of the rest; perhaps 20–30 % become infected and 60 % of those die. A room of
100 ants with an untended pile loses a few ants per game day, rising as cadavers add to the
source: an epidemic over several game days, which undertakers stop. Ants infected by contact
with an exposed nestmate die only 5 % of the time, so spread by contact alone fizzles out. In a
well-run nest corpses are gone in about 1–2 minutes of sim time and disease deaths are near zero.
D3 still holds: grooming clears room-exposed ants before they become infected. (Revised 2026-12-10: with grooming only at trophallaxis exchanges it did not, and a sustained corpse source saturates the test; see §14.2 for the proximity rule and the new D3.)

### 7.3 Disease bands (for M2-H tests)

| # | Test | Band |
| --- | --- | --- |
| D1 | no corpses inside, 1 gd | 0 exposures |
| D2 | 200-worker nest, undertakers disabled, 10 corpses in the brood room, 2 gd | ≥ 10 % of room occupants exposed; ≥ 1 disease death in 18 of 20 seeds |
| D3 | Grooming pulse (revised 2026-12-10, §14.2): 200-worker nest, undertakers on, no corpses; at tick 600 the 20 lowest-index workers standing in a room are set EXPOSED (room route); count DISEASE deaths of that cohort up to tick 4,200. Arm A default tuning, arm B `groomingClearFraction` 0 and `nurseBroodGroomClearFraction` 0, same 20 seeds | pooled deaths B / A ≥ 2.0 (expected 3–4); B > A in ≥ 16 of 20 seeds; deaths per cohort ant A 0.04–0.18 (expected about 0.10), B 0.28–0.45 (expected 0.36) |
| D3b | Report only (the old D3): D2 against D2 with `groomingClearFraction` 0 and `nurseBroodGroomClearFraction` 0 | printed, not a gate; expected about 4–10× (revised §15.4: per-exposure infection 3–5× times the epidemic of uncollected corpses in arm B; the 1.5–3× of §14.2 assumed saturation, which the sim does not reach) |
| D4 | `m2-nest` one game year | disease deaths ≤ 1 % of all deaths in 18 of 20 seeds |

---

## 8. Game-time conversion (ADR-001, default 28-day year)

### 8.1 Durations

| Parameter | Real | Class | Game days | Ticks | At 1× |
| --- | --- | --- | --- | --- | --- |
| `grainDigS` TOPSOIL / CLAY / SAND / LOOSE / WOOD | 2 / 4 / 1.5 / 1 / 8 s | behaviour | — | 20 / 40 / 15 / 10 / 80 | — |
| queen grain, topsoil (÷ 1.5) | 1.33 s | behaviour | — | 13 | — |
| nanitic grain, topsoil (÷ 0.7) | 2.86 s | behaviour | — | 29 | — |
| founding dig, topsoil (208 grains) | a few hours | behaviour (game rate) | 0.38 | about 2,700 | 4.5 min |
| founding dig, clay (208 grains × 2.67 s) | — | behaviour | 0.77 | about 5,550 | 9.3 min |
| seal (16 LOOSE grains) | — | behaviour | 0.016 | 112 | 11 s |
| `foundingPickTimeoutS` | 120 s | design, sim s | 0.167 | 1,200 | 2 min |
| `foundingFirstEggRealDays` | 2 d | life history | 0.153 | 1,105 | 1.8 min |
| founding egg / larva / pupa (12 / 18 / 18 × 5/6) | 10 / 15 / 15 d | life history | 0.767 / 1.151 / 1.151 | 5,523 / 8,285 / 8,285 | 9.2 / 13.8 / 13.8 min |
| egg → adult (founding) | 40 d | life history | 3.068 | 22,093 | 37 min |
| sealing → first nanitic | 42 d | life history | 3.222 | 23,198 | 39 min |
| founding batch laid (12 eggs at 13.04 per gd; §15.1) | 12 d | life-history rate | 0.92 | 6,626 | 11 min |
| nanitic lifespan (434 × 0.7) | 304 d | life history | 23.3 | 167,797 | 4.7 h |
| `corpseInfectiousAfterRealDays` | 2 d | life history | 0.153 | 1,105 | 1.8 min |
| `exposedCarryRealDays` | 1 d | life history | 0.077 | 552 | 55 s |
| `infectionLethalRealDays` | 3 d | life history | 0.230 | 1,657 | 2.8 min |
| `rainCollapseCheckTicks` | — | diel | 0.1 | 720 | 72 s |
| groundwater full rise (40 cm at 5 cm/h) | hours | diel | 0.33 | 2,400 | 4 min |
| groundwater recession (40 cm at 18.6 cm/gd) | days | diel | 2.2 | about 15,500 | 26 min |
| clay pond, 3 rows, clears at 4 rows/gd | days | diel | 0.75 | 5,400 | 9 min |
| mean survival flooded, adult / brood | hours | diel | 0.83 / 0.42 | 6,000 / 3,000 | 10 / 5 min |

### 8.2 Rates and amounts

| Parameter | Real | Class | Per game day | Per tick or per visit |
| --- | --- | --- | --- | --- |
| `queenWalkSpeedCmS` | 1.5 cm/s | behaviour | — | 0.15 cm/tick (614 speed units of 1/4096 cm) |
| `groundwaterRiseCmPerGameHour` | 5 cm/h | diel | 120 cm (capped by the rise) | 4.27 pu/tick = 213 pu per 50-tick update = 1,280 pu per 300 ticks |
| `drainageCmPerGameDay` TOPSOIL / CLAY / SAND / LOOSE | 20 / 4 / 80 / 40 | diel | as given | per 50-tick update: 35.6 / 7.1 / 142.2 / 71.1 pu |
| `clayPondRowsPerGameHour` | 1 | diel | 24 rows | 1 row per 300 ticks |
| `drownHazardPerGameHour` | 0.05 | diel | 1.2 | 0.001667 per 10-tick visit |
| `broodDrownHazardPerGameHour` | 0.10 | diel | 2.4 | 0.003333 per visit |
| `foundingHazardPerGameHour` | 0.002 | diel | 0.048 | 6.67 × 10⁻⁵ per visit |
| `eggBaseRatePerRealDay` (founding) | 1 egg/d | life-history rate | 13.04 eggs | 0.001811 per tick |
| queen upkeep sealed | 130 × 0.75 = 97.5 µg/d | daily rate | 97.5 µg | 0.01354 µg per tick (135.4 ng per visit) |
| nanitic rest metabolism | 12.5 µg/d | daily rate | 12.5 µg | 17.4 ng per visit |
| protein per nanitic | 1,540 × 0.343 = 528 µg | life-history total | 40.5 µg | — |
| larval sugar per nanitic | 770 × 0.343 = 264 µg | life-history total | 20.3 µg | — |
| `foundingReserveUgSugar` / `foundingProteinUgPrey` | — | stock | 1,250 / 750 µg (§15.2) | — |
| `roomExposurePerCorpsePerRealDay` | 0.02 | life-history rate | 0.261 | 3.62 × 10⁻⁴ per visit |
| `selfGroomClearPerRealDay` | 0.5 | life-history rate | 6.52 | 0.00905 per visit |
| `allogroomContactsPerRealDay` (§14.2) | 8 | life-history rate | 104.3 | 0.01448 per tick, 0.1448 per visit |

---

## 9. `fm nest` exit bands (M2-E)

Setup as M1 §10: at least 20 seeds; a band passes when the seed median is inside the band and at
least 18 of 20 seeds are inside the wide band. Founding runs use `m2-founding` (no player
intent: the queen digs where she lands after the pick timeout); year runs use `m2-nest`
(founding start, scheduled rain of §2.2, M1 rich supply, constant 25 °C).

| # | Target | Value | Band (median) | Wide band (18/20 seeds) |
| --- | --- | --- | --- | --- |
| F1 | Founding success: queen reaches OPEN | — | — | ≥ 18 of 20 seeds (expected deaths about 0.6 per 20) |
| F2 | Landing → SEALED (headless: 120 s pick timeout, no walk) | 0.56 gd | 0.50–0.65 | 0.45–0.75 |
| F3 | SEALED → first nanitic ecloses | 3.1 gd | 2.9–3.3 | 2.75–3.55 |
| F4 | Nanitics eclosed (the first 10 eclosions are nanitics) | 10 | 8–12 | 5–15 |
| F4a | Adults at OPEN + 1 gd (revised §15.1; was part of F4) | 12 | 10–13 | 8–15 |
| F5 | SEALED → OPEN | 3.3 gd | 3.0–3.7 | 2.8–4.2 |
| F6 | Queen alive at OPEN; reserve left (sugar and prey) | sugar about 40 %, prey about 30 % of start (§15) | ≥ 10 % | ≥ 5 %, no queen starvation in any seed |
| F7 | Workers one game year after landing (revised §16.3; was 1,200, 800–1,700, wide 500–2,100) | 1,800 | 1,300–2,300 | 800–3,000 |
| F8 | Nest air cells (cm²) after one game year (revised §16.3; was 1,700, 1,100–2,800) | 1,500 | 1,000–2,500 | 800–3,500 |
| F9 | Deepest cell after one game year | 45 cm | 25–70 | 15–100 |
| F10 | Mound cells + `moundGrains` / 8, per worker, after one game year (revised §16.3; was 1.4, 0.9–2.2, wide 0.7–3.0) | 0.7 | 0.5–1.1 | 0.4–1.5; and exactly (grains dug − grains filled) / 8 in every seed (conservation) |
| F11 | `m2-rain-collapse`: fallen cells after the first rain check | A ≥ 4, B 0, C 0 | — | in 20 of 20 seeds (deterministic) |
| F12 | BURIED deaths caused by colony-marked rooms and tunnels in the `m2-nest` year (tunnels added §15.3) | 0 | 0 | 0 in 18 of 20, ≤ 5 in every seed (ADR-006 risk 5) |
| F12b | Colony alive at gd 28 of `m2-nest` (queen and ≥ 1 worker) (new §15.3) | — | — | ≥ 19 of 20 seeds |
| F13 | Brood in flooded cells 0.25 gd after flooding starts | 0 | ≤ 5 % of brood | ≤ 15 % |
| F14 | Rooms after one game year (target revised §17.3; was 6) | 5 | 4–10 | 3–15 |
| F15 | Max CO₂ index at one game year (colony rule or player entrances aside: one entrance) | below onset | ≤ 128 | ≤ 160 |
| F16 | Disease deaths in the year (D4) | ≈ 0 | ≤ 1 % of deaths | ≤ 2 % |

Notes:

- F3 uses the earliest egg of the batch; stage jitter ±10 % per stage. Revised 2026-11-29 from
  3.7 (3.45–3.95, wide 3.3–4.2) for the 42-day founding (`szabo2023`); F5 follows (was 3.9,
  3.6–4.3, wide 3.4–4.8).
- F7, F8 and F10 were revised on 2026-12-10 (§16.3): the built M1 colony grows faster than its
  cohort model, so gd 28 of `m2-nest` lands at about 1,800 workers, at the supply plateau. The
  original reasoning follows for the record.
- F7 follows the M1 cohort model shifted by the founding: open at about day 3.9 with about 10
  nanitics and few brood, so a game year (28 gd) reaches roughly M1's day 22–23, about 1,000
  to 1,400 workers, under the B10 plateau. The band is kept; the earlier opening moves the
  expected median up by well under its width.
- F8–F10 follow from §6.1. If F7 is in band but F8 is not, the expansion ratio is off; if F10
  breaks the conservation identity, it is a bug, not a balance issue.
- F15 can only be judged once a rule for new entrances exists (§11.1 Q3); without it, at 1,200
  workers and about 1,700 cm² one entrance gives index about 54 + exit term: in band.

**Advisory checks** (printed by `fm nest`, not gates; added 2026-11-29 from the research pass, to
become bands only after the first M2-E runs show where game nests land):

| # | Check | Expected | Source |
| --- | --- | --- | --- |
| A1 | Nest scaling in `m2-nest`: b = ln(air₂₈ / air₁₄) / ln(workers₂₈ / workers₁₄), air and workers at game days 14 and 28 | 0.6–1.2 (real 0.73–1.0) | `nestSizeScalingExponentRatio` (§6.1) |
| A2 | Top-heavy nest after one game year: share of room air above a quarter of the deepest cell's depth | report only; real nests > 50 % | `chamberShape` (§4.1) |
| A3 | Cut-off rooms (new §15.3): game days in which a tagged room has no path to the main entrance, and the longest such span | report only; expected 0, and no span longer than 0.1 gd once §15.3 R2 is in | — |

A2 is report-only because the game deliberately pushes rooms below `rainWetDepthCm` (N4, F12), so
a game nest need not be as top-heavy as a real one.

---

## 10. Field-guide entries (EN and SK)

Message keys follow the M1 convention `guide.behaviour.<id>.title` and `.body`. Slovak follows
the glossary at the top of `packages/ui/src/i18n/sk.ts` (mravenisko, kráľovná, robotnica,
plod, vajíčka, larvy, kukly, komora, kopáčka, vchod). New terms used here, all
`TODO(sk-review)`: nanitka (nanitic), svadobný let (nuptial flight), letové svaly (flight
muscles), tukové teleso (fat body), kopček (mound), šachta (shaft), chodba (tunnel), zával
(collapse), hryzadlá (mandibles).

| id | EN title | EN body | Sources | Unlock event | verify |
| --- | --- | --- | --- | --- | --- |
| `foundingQueen` | A queen alone | After her mating flight a young queen breaks off her wings, digs a narrow shaft with a small chamber at the bottom and closes the entrance behind her. Until her first workers hatch she is completely alone. On the surface birds, spiders and other ants hunt her, and very few queens survive their first summer. | holldobler1990, spec §5 | founding starts | yes |
| `claustralReserves` | Living on her own body | A sealed-in queen eats nothing for weeks. She lives on fat stored in her body and on her flight muscles, which she no longer needs and breaks down. From the same reserves she feeds her first larvae, and by the time the first workers appear she has lost about half of her weight. | holldobler1990, tschinkel1993 | queen sealed | yes |
| `nanitics` | The first small workers | The first workers a queen raises are noticeably smaller than later ones; they are called nanitics. They are small because the queen raised them on her own limited reserves. They open the sealed nest, bring in the first food and take over the care of the queen and the brood. | holldobler1990 | first nanitic ecloses | yes |
| `diggingSoil` | Grain by grain | Ants dig with their mandibles. A worker loosens a small pellet of soil, carries it up the tunnel and drops it outside, so a heap or crater of loose earth grows around the entrance. A load can weigh about a third as much as the worker herself. Moist soil is the easiest to work: dry soil is hard and crumbles, and soaked soil sticks and slumps. | holldobler1990, hillel1998, mikheyev2004, pielstrom2014 | first grain on the mound | yes |
| `collapseRain` | When the ceiling falls | A chamber's ceiling holds only up to a certain width. Moist soil holds best; dry, crumbly soil and soil soaked by rain hold much less, so a heavy rain can bring down wide chambers near the surface. Stones and roots hold up the soil around them. | hillel1998 | first collapse | yes |
| `chambersTunnels` | Rooms and corridors | An ant nest is a network of narrow tunnels and wider, flat chambers. Workers keep different things in different chambers: the queen, eggs and larvae, pupae, food. Narrow tunnels are easy to defend but jam when traffic is heavy; wide ones carry more ants but let enemies in just as easily. | holldobler1990 | first room tagged | yes |
| `broodMoving` | Moving the brood | Workers carry eggs, larvae and pupae from chamber to chamber to keep them where conditions suit them best. On a sunny day they bring brood up to warm chambers under the mound or a sun-heated stone; at night or in cold weather they carry it deeper, where the soil stays warmer. Pupae are usually kept in the warmest, driest places. | holldobler1990, kadochova2014 | first brood item carried | yes |
| `nestClimate` | Climate underground | Soil evens out the weather. Near the surface the temperature swings between a hot afternoon and a cold night, but the daily swing shrinks quickly with depth, and half a metre down it has almost vanished. The air in moist soil is nearly saturated with water vapour. Carbon dioxide from the ants and from soil life builds up in the nest air, and openings to the surface let it out. | campbell1998, hillel1998 | open the climate overlay | no |

| id | SK title | SK body |
| --- | --- | --- |
| `foundingQueen` | Kráľovná sama | Po svadobnom lete si mladá kráľovná odlomí krídla, vyhrabe úzku šachtu s malou komorou na dne a vchod za sebou zahrabe. Kým sa nevyliahnu prvé robotnice, je úplne sama. Na povrchu ju lovia vtáky, pavúky aj iné mravce a len veľmi málo kráľovien prežije svoje prvé leto. |
| `claustralReserves` | Zo zásob vlastného tela | Uzavretá kráľovná celé týždne nič neje. Žije z tuku uloženého v tele a zo svojich letových svalov, ktoré už nepotrebuje a rozloží ich. Z tých istých zásob kŕmi aj svoje prvé larvy, a kým sa objavia prvé robotnice, stratí asi polovicu svojej hmotnosti. |
| `nanitics` | Prvé drobné robotnice | Prvé robotnice, ktoré kráľovná vychová, sú citeľne menšie ako neskoršie; nazývajú sa nanitky. Sú malé, lebo ich kráľovná vychovala len z obmedzených zásob vlastného tela. Otvoria uzavreté mravenisko, prinesú prvú potravu a prevezmú starostlivosť o kráľovnú aj o plod. |
| `diggingSoil` | Zrnko po zrnku | Mravce kopú hryzadlami. Robotnica uvoľní malú hrudku zeminy, vynesie ju chodbou hore a odhodí vonku, takže okolo vchodu rastie kôpka alebo kráter z kyprej zeminy. Taký náklad môže vážiť asi tretinu toho, čo samotná robotnica. Najľahšie sa pracuje s vlhkou pôdou: suchá je tvrdá a drobí sa, premočená sa lepí a zosúva. |
| `collapseRain` | Keď sa strop zrúti | Strop komory vydrží len do určitej šírky. Najlepšie drží vlhká pôda; suchá, drobivá alebo dažďom premočená zemina drží oveľa menej, takže silný dážď môže zrútiť široké komory blízko povrchu. Kamene a korene podopierajú zeminu okolo seba. |
| `chambersTunnels` | Komory a chodby | Mravenisko je sieť úzkych chodieb a širších, plochých komôr. Robotnice majú v rôznych komorách rôzne veci: kráľovnú, vajíčka a larvy, kukly, potravu. Úzke chodby sa ľahko bránia, ale pri hustej premávke sa upchajú; široké prepravia viac mravcov, no rovnako ľahko pustia dnu aj nepriateľa. |
| `broodMoving` | Sťahovanie plodu | Robotnice prenášajú vajíčka, larvy a kukly z komory do komory, aby boli tam, kde im je najlepšie. Za slnečného dňa ich vynášajú do teplých komôr pod kopčekom alebo pod kameňom vyhriatym slnkom; v noci alebo v chlade ich znášajú hlbšie, kde pôda zostáva teplejšia. Kukly zvyčajne držia na najteplejších a najsuchších miestach. |
| `nestClimate` | Podnebie pod zemou | Pôda vyrovnáva počasie. Pri povrchu teplota kolíše medzi horúcim popoludním a studenou nocou, no denné výkyvy s hĺbkou rýchlo slabnú a pol metra pod zemou takmer zmiznú. Vzduch vo vlhkej pôde je takmer nasýtený vodnou parou. Oxid uhličitý z dýchania mravcov a pôdnych organizmov sa v mravenisku hromadí a otvory na povrch ho vetrajú. |

What each `verify = yes` entry needs: `foundingQueen` the survival claim (checklist 19);
`claustralReserves` flight-muscle histolysis and mass loss in *L. niger* ("about half" is from
the fire ant, `tschinkel1993`); `nanitics` the size difference in *L. niger*; `diggingSoil` the
moisture preference and the load of a third of body mass (*F. pallidefulva*, `mikheyev2004`); `collapseRain` is soil
mechanics simplified for the game rule; `chambersTunnels` "flat chambers" for *Lasius*;
`broodMoving` daily brood translocation in *Lasius* (shown in *Camponotus* and others).

---

## 11. Open questions, review checklist and research leads

### 11.1 For the owner and the architect

1. **Hydrology clock (§0.1).** Accept groundwater, ponds and drowning on the diel clock?
2. **Legacy auto-digging (§6.1).** Auto-marking only in `founding` nests (and opted-in `nest`
   scenarios), never in `prebuilt` legacy carves, so the M1 bands cannot move?
3. **New entrances by rule.** ADR-006 has no colony rule for opening entrances, so a colony
   that the player ignores keeps one entrance and passes CO₂ onset at about 2,500 workers.
   Proposal for an ADR-006 addendum: when the main nest's CO₂ index exceeds onset and it has
   fewer than 4 entrances, the colony marks a one-cell shaft from its shallowest room to the
   surface at least `entranceMinSpacingCm` from the others.
4. **Nanitic costs (N8).** Scale larval protein and sugar by `naniticMassRatio` (recommended),
   or keep full costs and the bigger reserve (2,050 µg prey)?
5. **Sealed-queen metabolism.** Add `foundingQueenMetabolismRatio` at 0.75 (one tuning key), or
   carry 1,300 µg sugar at the full rate? Since the research pass the difference is small
   (200 µg); dropping the key is now a reasonable simplification.
6. **Founding difficulty.** 3 % deaths per run by default (≥ 18 of 20 band) and 9 % on hard,
   against the spec's "1 in 1,000 in nature … must feel dangerous". The surface/shaft hazard
   split (one more key) makes a slow site pick visibly costly.
7. **Mound erosion.** Rain and mowing flatten real *L. niger* mounds. ADR-006 keeps every grain;
   an erosion rule would need an `erodedGrains` counter in the conservation identity. Not M2.
8. **Seal dig-out from inside (§3.5 step 2).** Grains of a seal cell have no exit while the
   nest is sealed; the proposal moves them up and out with the opening.
9. **Collapse probability (N7).** Keep the deterministic rule; a vibration span factor is the
   only proposed variation, and needs an addendum.
10. **Drainage mean over permeable cells (§1.4).** STONE and BEDROCK excluded from the mean.
11. **Founding brood ratio (§3.3).** `foundingBroodDurationRatio` 5/6 gives the measured 42-day
    founding with one key. Without it the founding takes 50 days (F3 and F5 back to their first
    values, reserve 1,200 µg).

### 11.2 Myrmecologist and soil-physics review checklist

Every `verify = yes` row, and in particular:

1. *L. niger* founding burrow: shaft depth and chamber size; how often under stones.
2. Time from sealing to the first egg; size of the first egg batch; whether laying pauses; how many
   first-batch eggs are trophic or eaten, and how many first workers a single *L. niger* queen
   raises (game: 12 raised eggs, 10 nanitics, §15.1).
3. Founding queen mass budget: fresh and dry mass at the flight, fat share, mass at the first
   workers; metabolic depression while sealed (0.75 from fire-ant data); does the 0.5 mass loss
   (fire ant) hold for *L. niger*?
4. Number and size of nanitics (length relative to later workers); nanitic lifespan.
5. Time from founding to first workers at 20–25 °C (spec 6–8 weeks; M1 55 days; here 42 from
   sealing after `szabo2023`); egg, larva and pupa durations of the nanitic brood
   (`kipyatkov2004`).
6. How soon nanitics open the nest and start foraging.
7. *L. niger* nest depth (summer and winter), chamber dimensions, tunnel width, number of
   entrances by colony size, mound size in lawns.
8. Daily and seasonal brood translocation in *Lasius*; preferred brood and pupa temperatures; how
   fast workers move brood out of a disturbed or wet chamber (`broodMoveProb`, §16.2).
9. Brood humidity needs (N1: is a 60 % floor with no upper cap acceptable?).
10. Nest CO₂ levels and ventilation in small soil-nesting ants; at what CO₂ level activity drops.
11. Soil moisture preference for digging; digging rate per worker (for the field guide only);
    soil pellet mass per trip for *L. niger* (game 0.30 of body mass from *F. pallidefulva*,
    `soilLoadMassFraction`, §16.1).
12. Ant survival time under water (*Lasius* if known).
13. Social immunity in *Lasius*: allogrooming efficacy, spore transfer by contact, cadaver
    sporulation time, kill time of *Metarhizium* in *Lasius*.
14. Soil physics (non-ant reviewer): damping depths 12 cm / 2.2 m, heat ratios, the ordering of
    drainage rates, spans as a game abstraction of soil cohesion.
15. Founding queen survival in nature (spec "1 in 1,000"; M1 checklist item 19).
16. Where an *L. niger* queen sits in a nest of several chambers: with the egg pile and young
    brood, or in a chamber of her own (§17.5, the S2 rule); number of chambers and chamber floor
    area per worker in young *Lasius* soil nests of 1,000–2,000 workers (F8, F14, §17.2–17.3).
17. Trail laying against the load: does an *L. niger* forager that cannot fill its crop at a
    source lay less trail or none (`mailleux2000`, not opened for this file), and does a colony
    leave a source that is used up but still trickles food? The game lays no food trail for less
    than a full load (`forageTrailMinLoadFraction` 1.0, §20.2).

### 11.3 Research leads (first draft) and what the research pass found

Written for the first draft. The research pass of 2026-11-29 (`m2-nest-research.md`) opened most
of them; their keys are now in the bibliography. Opened and cited here: `toffin2009`,
`toffin2010`, `gautrais2014`, `tschinkel2003`, `tschinkel2004`, `tschinkel2015`, `mikheyev2004`,
`pielstrom2014`, `dussutour2004`, `kleineidam2000`, `kleineidam2001`, `halboth2018`, `roces1996`,
`porter1993`, `anderson2003`, `tschinkel1993`, `szabo2023`, `konrad2012`, `pull2018`. Not
reachable (`to verify`, no figure taken): `rasse2001`, `buhl2004`, `roces1989`, `keller1989`,
`ugelvig2007`, `kipyatkov2004`, `sommer1995` (content), Seifert 2018 and Brian 1977 (books).
Still open: *L. niger* brood stage durations at 25 °C, *L. niger* nest depth and chamber size in
the field, *L. niger* queen mass and fat share, tunnel width in *Lasius*. The original list:

- **Nest excavation, *L. niger*:** Rasse, P. & Deneubourg, J.-L. (2001), on the dynamics of
  nest excavation and nest size regulation in *Lasius niger* (*Journal of Insect Behavior*).
  Best lead for dig rates and nest volume per worker (§1.6, §6.1).
- **Digging self-organisation:** Buhl, J. et al. (2004/2005) and Toffin, E. et al. (2009) on
  collective digging in *Messor sancta* (tunnel networks, volume per ant, shape transitions).
- **Nest architecture from casts:** Tschinkel, W. R. (2003) "Subterranean ant nests: trace
  fossils past and future?"; Tschinkel (2004) on the nest of *Pogonomyrmex badius*; Mikheyev,
  A. S. & Tschinkel (2004) on *Formica pallidefulva* nest structure and excavation costs;
  Tschinkel (2015) review of subterranean nest architecture. Chamber area by depth, worker
  density per chamber area, shaft and chamber geometry.
- **Digging and soil moisture:** Pielström, S. & Roces, F. (2013, 2014) on soil moisture and
  excavation in *Atta vollenweideri*.
- **Traffic in narrow passages, *L. niger*:** Dussutour, A., Fourcassié, V., Helbing, D. &
  Deneubourg, J.-L. (2004) *Nature*, traffic on bridges of different widths (tunnel capacity,
  §6.2).
- **Nest ventilation and CO₂:** Kleineidam, C. & Roces, F. (2000) on CO₂ and ventilation in
  *Atta vollenweideri* nests.
- **Brood translocation by temperature:** Roces, F. & Núñez, J. A. (1989) on *Camponotus mus*;
  *Lasius* equivalents to search for.
- **Founding queen reserves:** Keller, L. & Passera, L. (1989) on gyne size and fat content by
  founding mode; Tschinkel (1993) on resource allocation in founding fire-ant queens.
- **Social immunity specifics:** Ugelvig, L. V. & Cremer, S. (2007) and Konrad, M. et al. (2012)
  on *Lasius neglectus* and *Metarhizium*: grooming, spore transfer, low-dose effects.
- **Brood temperature and development, *L. niger*:** Kipyatkov, V. E. & Lopatina, E. B.
  (series; already a lead in the bibliography).
- **Natural history:** Seifert (2018) *The Ants of Central and North Europe* (nest sites, depth,
  mounds); Brian, M. V. (1977) *Ants* (New Naturalist) for British *Lasius* nests and mounds.

---

## 12. Transcription map (for the data pass after M2-D)

Key names follow ADR-006; M2-D may adjust paths. Rows marked *new* are not named in ADR-006 and
need a schema field or a decision (§11.1).

| This file | Data target |
| --- | --- |
| §1.1 per-material columns | `materials.json`: `grainDigS`, `spanDryCm`, `spanMoistCm`, `spanWetCm`, `drainageCmPerGameDay`, `heatStoreRatio`, `diggableFlag`, `passableWhenDugFlag` |
| `moistureDigFactorQ8` | `tuning.dig` (per class; per material is *new*) |
| `digSizeExponentRatio`, `refSizeMm`, `digSize…Ratio` | `tuning.dig` (*new*) |
| `cellsPerDiggerCount`, `digForagerBiasFraction`, `autoMark…`, `autoTunnelCm`, `autoRoomBlock…`, `expandAboveRatio` | `tuning.dig` |
| `moundRadiusCm`, `moundHalfWidthCm`, `entranceMinSpacingCm` | `tuning.dig` / `tuning.soil` |
| `rainWetDepthCm`, `moistThresholdFraction`, `rainCollapseCheckTicks`, `collapseOnTriggerFraction`, `vibrationSpanRatio` | `tuning.collapse` |
| §2.2 water rows | `tuning.water` |
| §2.1 profile | scenario `soil` blocks (later `garden` biome, ADR-009 D1) |
| §3 founding rows | `lasius_niger.json` `founding` block: `foundingShaftDepthCm`, `foundingChamberWidthCm`, `foundingChamberHeightCm`, `foundingReserveUgSugar`, `foundingProteinUgPrey`, `naniticCountCount`, `naniticSizeRatio`, `naniticsToOpenCount`, `queenWalkSpeedCmS`, `queenDigRatio`, `ceilingSpanRatio`; `foundingEggBatchCount`, `foundingFirstEggRealDays`, `foundingQueenMetabolismRatio`, `foundingBroodDurationRatio`, `naniticLifespanRatio` (*new*) |
| `foundingQueenMassLossFraction` | `lasius_niger.json` queen block (M1 row; field guide only) |
| check rows (`queenToBroodDryEfficiencyRatio`, `nestSizeScalingExponentRatio`, `chamberHeightRealMm`, CO₂ reference values) | none: field guide and `fm nest` advisory checks A1–A2 |
| `foundingPickTimeoutS`, `foundingHazardPerGameHour` | `tuning.founding` |
| §5 climate rows | `tuning.climate` (`depthCurveQ16` table generated by a tool from `dailyDampingDepthCm`); `broodDayNightOffsetC` (*new*, M3); `broodHumidityMaxQ8` dropped (fixed 255 if the schema keeps the field) |
| `tunnelAntsPerCmWidth` | `tuning.tunnel` |
| `soilLoadMassFraction` (*new* 2026-12-10, §16.1) | `lasius_niger.json` `castes.worker`; runtime `loadExtraQ8[6]` |
| `broodMoveProb` (§16.2) | `tuning.climate.broodMoveProb` (built by M2-C) |
| §7 disease rows | `tuning.disease` (*new* section, M2-H), including `contactInfectionKillFraction` (*new*) and `allogroomContactsPerRealDay` (*new* 2026-12-10, §14.2) |
| sources | every key cited here is in `bibliography.md` and so in the generated `bibliography.json`; a data row cites them in its `sources` field |

---

## 13. Revision 2026-11-29 (research pass)

Folds in the proposal table of `docs/design/m2-nest-research.md` §14 (lane C2b). Each changed
number, old → new, with its source and the data key it maps to (§12). Rows the research pass
only confirmed (new sources, ranges or confidence, same value) are listed after the table.

| Row | Old | New | Source | Conf | Data key (§12) |
| --- | --- | --- | --- | --- | --- |
| `grainDigS` CLAY (§1.2) | 6.0 s (60 ticks) | 4.0 s (40 ticks); range 4–10 → 2.6–6.0 | toffin2010 | des (ratio `sp`) | `materials.json` CLAY `grainDigS` |
| founding dig in clay (§1.6, §8.1) | 830 s, 28 game h, 14 min at 1× | 555 s, 18.5 game h, 9.3 min | derived | — | — (follows) |
| founding deaths in clay (§3.6) | about 6.6 % (34 h) | about 4.7 % (23–25 h) | derived | — | — (follows) |
| `foundingBroodDurationRatio` (§3.3) | — | 0.833 (5/6) | szabo2023, tschinkel1993 | sp | `lasius_niger.json` `founding` (*new*) |
| egg → adult, founding (§3.3) | 48 real days, 3.682 gd, 26,512 ticks | 40 real days, 3.068 gd, 22,093 ticks | szabo2023 | gen → sp | derived from the ratio |
| sealing → first nanitic (§3.1, N2) | 50 real days, 3.836 gd, 27,616 ticks | 42 real days, 3.222 gd, 23,198 ticks | szabo2023 | sp | derived |
| landing → OPEN (§3.1) | about 4.5 gd, 54 min at 1× | about 3.9 gd, 46 min | derived | — | — |
| `foundingQueenMetabolismRatio` (§3.4) | 0.3 (range 0.2–0.6) | 0.75 (0.5–1.0) | tschinkel1993, porter1993 | des → rel | `lasius_niger.json` `founding` |
| queen upkeep sealed (§8.2) | 39 µg/gd | 97.5 µg/gd | derived | — | — |
| founding budget window (§3.4) | 5.0 gd | 4.4 gd | derived | — | — |
| `foundingReserveUgSugar` (§3.4) | 800 µg (600–1,200); 1,400 without the ratio | 1,100 µg (900–1,500); 1,300 without the ratio | derived | des | `lasius_niger.json` `founding.foundingReserveUgSugar` |
| `foundingQueenMassLossFraction` (§3.4) | 0.4 (0.3–0.5), holldobler1990, gen | 0.5 (0.4–0.65) | tschinkel1993 | rel | `lasius_niger.json` queen (M1 row) |
| `broodOptimumC` (§5.1) | 26 °C (24–28), spec, gen | 28 °C (26–31) | roces1996, porter1993, anderson2003 | rel | `tuning.climate.broodOptimumC` |
| `broodDayNightOffsetC` (§5.1) | — | 3 °C (2–4), M3 | roces1996 | rel | `tuning.climate` (*new*, M3) |
| `broodHumidityMaxQ8` (§5.2) | 255, tunable 230–255 | dropped (fixed 255 if the field stays) | kleineidam2000 | rel | `tuning.climate` (removed or constant) |
| `co2MinSpeedQ8` (§5.3) | 128 (×0.5), range 64–200 | 192 (×0.75), range 128–256 | kleineidam2000, mikheyev2004, halboth2018 | des | `tuning.climate.co2MinSpeedQ8` |
| `corpseInfectiousAfterRealDays` (§7.2) | 3 real days (2–7), 1,657 ticks | 2 real days (1–3), 1,105 ticks | pull2018 | des → rel | `tuning.disease` |
| `infectionLethalRealDays` (§7.2) | 5 real days (3–10), 2,762 ticks | 3 real days (2–5), 1,657 ticks | konrad2012, pull2018 | des → rel | `tuning.disease` |
| `contactInfectionKillFraction` (§7.2) | — | 0.05 (0.02–0.1) | konrad2012 | rel | `tuning.disease` (*new*) |
| `exposedCarryRealDays` range (§7.2) | 0.5–2 | 1–2 (value 1 kept) | pull2018, konrad2012 | des → rel | `tuning.disease` |
| `infectionKillFraction` range (§7.2) | 0.3–1.0 | 0.4–0.6 (value 0.6 kept; room route only) | konrad2012, pull2018 | des → rel | `tuning.disease` |
| F3 (§9) | 3.7 gd; 3.45–3.95; wide 3.3–4.2 | 3.1 gd; 2.9–3.3; wide 2.75–3.55 | szabo2023 | — | `fm nest` band |
| F5 (§9) | 3.9 gd; 3.6–4.3; wide 3.4–4.8 | 3.3 gd; 3.0–3.7; wide 2.8–4.2 | szabo2023 | — | `fm nest` band |
| A1, A2 (§9) | — | advisory checks (not gates) | toffin2009, tschinkel2004, mikheyev2004 | — | `fm nest` report |
| field guide `claustralReserves` (§10) | "a large part of her weight" | "about half of her weight" (SK "asi polovicu") | tschinkel1993 | — | `guide.behaviour.claustralReserves.body` |
| field guide `diggingSoil` (§10) | — | adds "a load can weigh about a third as much as the worker herself" (SK in sync) | mikheyev2004 | — | `guide.behaviour.diggingSoil.body` |

**Confirmed, value unchanged** (sources, range or confidence updated): `comfortAreaPerEntityCm2`
(toffin2009, toffin2010; sp; range 0.25–1.0); nest air after one year (rel); `moistureDigFactorQ8`
TOPSOIL and CLAY (pielstrom2014, mikheyev2004; rel; CLAY ranges added); digging share of the
workforce (2–10 %; mikheyev2004, tschinkel2004); `nestDepthTypicalCm` 40 (range 25–100; rel);
`chamberShape` (top-heavy; rel); `tunnelWidthRealMm` 3–5 (range 2–8); `tunnelAntsPerCmWidth` 5
(dussutour2004; verify → no); `pupaPreferredC` 28 (range 27–31); `exposedCarryRealDays` 1;
`infectionKillFraction` 0.6; `contactTransmissionFraction`, `roomExposurePerCorpsePerRealDay`,
`groomingClearFraction` (design values with tuning anchors from konrad2012 and pull2018). New
check rows without sim keys: `nestSizeScalingExponentRatio` 0.9, `queenToBroodDryEfficiencyRatio`
0.6, `chamberHeightRealMm` 10–15, digging stops at a set size, CO₂ reference values, digger-cycle
field-guide values.

**Proposals not taken as written:**

- `foundingShaftDepthCm` range: the research pass suggested 5–20 cm (real spread, from one
  *P. badius* nest of 20 cm). Kept the 8–14 tuning range: below 8 the chamber lies in the
  rain-wet layer (`rainWetDepthCm` 10), above 14 the founding dig and exposure grow; the value
  10 and the `des` code stay, with `tschinkel2003` cited.
- `infectionLethalRealDays`: proposed "keep 5". Changed to 3, because the game adds the 1-day
  exposed phase before infection, so 5 put every disease death at day 6 after exposure, later
  than all deaths observed by `konrad2012` (60 % dead by day 5).
- `grainDigS` CLAY and `tunnelAntsPerCmWidth`: the research pass coded them `sp`. The values are
  game rates (§0.2) and stay `des`; only the clay/sand ratio and the qualitative traffic finding
  are *L. niger* measurements.
- Founding timeline: of the two options offered (shorten founding egg → adult to about 40 days,
  or keep 50 as the batch mean), took the first with one ratio key so that the M1 brood table
  stays the single stage table.
- Founding reserve: the proposal's 1,200 µg assumed the old 5.0 gd budget; with the shorter
  founding the same margin gives 1,100 µg.

Not changed (gap unresolved): the M1 egg, larva and pupa durations (12 / 18 / 18 real days at
25 °C) and `queenFreshMassMg` 12.

---

## 14. Revision 2026-12-10 (two balance questions from the M2 sim lanes)

Two questions came back from the lanes: the span that colony marking plans with (ADR-006 §7.3
against risk 5, raised in the M2-G addendum of 2026-12-10), and band D3, which M2-H missed
(ADR-006 M2-H addendum of 2026-12-09). Both are decided here. No data JSON is changed by this
file. The developer changes are listed at the end of each part.

### 14.1 Colony marking plans with the rain-wet span

**Decision.** Keep N4: colony marking (ADR-006 §7.3) checks every ceiling run against the span
of the moisture class each ceiling cell **would have in a rain of intensity 1**. That class is
used even when it is not raining, because colonies mostly mark in dry weather. It is not the
class the cell has at the time of marking, and it is not always the moist class. M2-G built the
moist value because the ADR text says so. The ADR text and risk 5 disagree, and risk 5's response
("the span check in §7.3 at the wet value") is the intended rule. The architect should record
this in an ADR-006 addendum.

**Biology.**

- Real chambers are millimetre arches. *L. niger* chambers are presumably about 1 cm high (§4.1,
  `chamberHeightRealMm`). Real nests are top-heavy, with most of the chamber area near the surface
  (`tschinkel2004`, `mikheyev2004`), and they come through rain. So real soil cohesion holds real
  chambers when wet. The game's spans are an abstraction on an exaggerated grid (§0.2, §1.3), and
  biology cannot set their value directly.
- What biology does constrain is behaviour. *Atta* workers avoid digging in near-saturated clay,
  and group excavation falls to almost nothing near saturation (`pielstrom2014`). *Atta* colonies
  close their openings during heavy rain (`kleineidam2000`). Colonies therefore do not put new
  excavation into the soil that rain soaks.
- No study reports a nest losing part of its workforce to chamber collapse at each shower. In
  the game a collapse kills by burial (BURIED, ADR-006 §9.1). With the moist value, a colony
  would dig rooms that its next rain drops on its own nurses, six times a year in `m2-nest`, and
  the player could not stop it. That matches neither biology nor the ADR's intent.
- What real nests do show after rain is surface damage that the ants repair: flattened mounds
  and crater rims, and re-opened entrances (§4.1 `moundHeightCm`, §11.1 Q7; `des`, no *L. niger*
  measurement found, VERIFY in §11.2 item 7). The game keeps that damage for the player's own
  wide, shallow blueprints. Those still fall in rain, which is the lesson of the field guide and
  of F11.

**Rule (for the developer, `dig.ts` colony marking and the missing-kind block):**

1. `plannedMoisture(cell)` = WET if any of these holds, else the base class from the soil block:
   - the cell lies within `rainWetDepthCm` of the ground (row < 10 at the default);
   - it is within the rain path length of an open entrance, by the same metric `SoilMoisture`
     uses in rain (M2-G addendum item 2);
   - it lies at or below `groundwaterDepthCm − rainGroundwaterRiseCm` (110 cm in the garden).
2. The span of a planned ceiling run is the smallest span of its cells at their planned class,
   times `ceilingSpanRatio` (the collapse rule of M2-G addendum item 3, fed with planned classes).
   A cell is skipped if marking it would make a planned run longer than that span.
3. The missing-kind block (`autoRoomBlockWidthCm` 6 × `autoRoomBlockHeightCm` 4) keeps its place.
   If its ceiling run would exceed the planned span, it is narrowed to the planned span (4 in
   topsoil, giving 4 × 4 = 16 cells, still the room minimum). It is not moved.
4. Player DIG_MARK and blueprints are not checked (unchanged).
5. No new tuning key. The rule uses `rainWetDepthCm`, `groundwaterDepthCm`,
   `rainGroundwaterRiseCm`, the material spans and `ceilingSpanRatio`.

The founding chamber (4 wide, ceiling inside the wet layer) meets the wet span of 4 exactly
(§1.3 `spanWetCm` TOPSOIL note), so founding is unaffected.

**Tests.** (a) Unit test on a pure-topsoil section like `m2-rain-collapse`: a crowded 4 × 4 room
with its ceiling at row 3 is marked for 2,000 ticks. Then no colony-marked ceiling run inside the
wet layer is longer than 4 cells, and a crowded room at depth 30 grows to at most 8 wide. (b) The
same section dug out, then one rain: 0 cells fall from colony-marked rooms. (c) F12 in M2-E.

**Expected effect on the year bands (`m2-nest`, against M2-G as built with the moist span):**

| Band | Moist span (as built) | Wet span (this decision) | Band change |
| --- | --- | --- | --- |
| F12 BURIED deaths from colony rooms | fails in most seeds: any colony room wider than 4 with a ceiling in the top 10 cm (or near the shaft) falls at the first check of each rain | 0 | none |
| F7 workers | a little low; each burial event kills the nurses and brood in the top rooms | 1,200 (unchanged target) | none |
| F8 nest air | in band, with LOOSE debris that is dug again | about 1,700 cm²; growth is pushed below the wet layer, and crowding still sets the total (§6.1) | none |
| F9 deepest cell | about 45 cm | deeper by a few cm, median about 50 cm | none (25–70 holds) |
| F10 mound per worker | inflated: debris from collapses is dug a second time | about 1.4 (air dug per worker); the conservation identity holds either way | none |
| F14 rooms | — | +0 to +1 (narrow upper rooms) | none (4–10 holds) |
| A2 top-heaviness | — | lower; report-only already for this reason (§9) | none |

### 14.2 Disease: proximity allogrooming and a pulse test for D3

**What failed and why.** With grooming only at trophallaxis exchanges, an exposed ant is cleared
almost only by self-grooming: P(not cleared during the carry) = (1 − 0.00905)^55 = 0.606. A fed
colony has 4–12 groomings per run, so setting `groomingClearFraction` to 0 removes almost
nothing. The D2 set-up adds a second problem: 10 sporulating corpses give each occupant about 2.6
exposures per game day, about 5 over the test. A cleared ant is exposed again, so nearly every
ant that stays in the room is infected whatever grooming does. This saturation pulls any
grooming effect toward 1×, even with a strong grooming rule. The model got two things wrong:

- Allogrooming in ants is its own behaviour, not a side effect of feeding. In *L. neglectus*,
  allogrooming toward treated workers was raised, while trophallaxis rates were "completely
  independent of treatment" (`konrad2012`). Nestmates groom an exposed worker heavily in the
  first 30 h, and that grooming removes conidia and lowers the risk of falling sick
  (`konrad2012`).
- The grooming effect on survival that the literature shows is the effect on a **pulse**: a
  dose given once, then ants kept with or without nestmates. Exposed *Acromyrmex* workers
  "substantially improved survival when they were kept with nest-mates" (`hughes2002`). More
  allogrooming raised the survival of freshly exposed ants but not of ants already infected
  (`walker2009`). *Lasius japonicus* raises allogrooming rather than self-grooming when exposed,
  and survival over 30 days rose with group size (`okuno2012`). Allogrooming does not save ants
  after a high dose groomed late (`reber2011`, *Formica selysi*). Whether allogrooming lowers
  colony disease risk overall depends on dose and timing (`theis2015`). None of these papers
  gives a death ratio for *Lasius* that the game can copy. A 2× effect on a pulse is supported
  qualitatively (`hughes2002`, `okuno2012`). A 2× effect under a sustained cadaver source is not:
  there the colony's defence is undertaking, not grooming (`pull2018`: 42 % of ants housed with
  a sporulating pupa died).

**Decision: (a) plus a revised D3 test (c), with no retune of existing values.**

1. **New rule, proximity allogrooming.** On the physiology visit of an EXPOSED worker or queen
   (either route), after the self-grooming draw fails:
   - Condition: the ant is on a nest layer (`nestOfLayer(layer) ≥ 0`), and its own 4 cm bucket
     of `LayeredSpatialHash` holds at least one other entry. Range: the own bucket, not 3 × 3.
     Surface ants get self-grooming only (grooming happens in the nest).
   - Draw (new stream `ALLO`): a contact happens with probability
     `allogroomContactsPerTickQ32 × periodTicks`, which is 0.1448 per 10-tick visit at the default.
     There is at most one contact per visit.
   - Partner (new stream `PARTNER`): k = ⌊u × (n − 1)⌋ over the bucket's sorted range, skipping
     the ant itself. Then run the existing contact rule `#contact(exposed, partner)`: if the
     partner is healthy it is exposed by contact at `contactTransmissionFraction`, and the
     exposed ant is groomed clean at `groomingClearFraction`. A partner that is not healthy makes
     the contact a no-op. Use their own draw streams (or a stream offset) for these two draws, so
     that a trophallaxis contact of the same ant in the same tick does not reuse the same
     numbers.
   - Add a diagnostic counter `allogroomContacts` (not state).
   - No allocation (bucket start and count are scalar reads), no new state, and no protocol
     change. The `disease` tuning section is hashed by M2 scenarios, so the m2-nest golden save
     is re-pinned. Every legacy hash is unchanged (disease is off there).
2. **New key** in `tuning.disease`: `allogroomContactsPerRealDay` = **8** (range 4–16; validator
   0–20; 0 turns the rule off). Class: life-history rate, converted like
   `selfGroomClearPerRealDay` (`lifeHistoryRateQ32`): 104.3 per game day, 0.01448 per tick.
   Code `des`, VERIFY. Anchor: one grooming contact every 3 real hours while exposed. Each contact
   clears the dose below the infective level with 0.20, so allogrooming clears at 1.6 per real
   day, about 3× self-grooming (0.5). This is consistent with *Lasius* raising allogrooming
   rather than self-grooming (`okuno2012`) and with heavy early grooming (`konrad2012`).
3. **Unchanged:** `groomingClearFraction` 0.20, `selfGroomClearPerRealDay` 0.5,
   `contactTransmissionFraction` 0.05, `contactInfectionKillFraction` 0.05,
   `nurseBroodGroomClearFraction` 0.30 (still unused until brood carries the state).
   Konrad's 37 % of nestmates carrying conidia, and 64 % with low-level infections, are mostly
   below the game's "exposed" dose. Raising `contactTransmissionFraction` toward them would push
   contact spread above one new exposure per exposed ant and start low-dose epidemics, so it
   stays.

**Expected numbers** (10-tick physiology period, 55 visits in the 552-tick carry):

- Self only: P(not cleared) 0.606. With proximity allogrooming, with all partners healthy and
  present: 0.606 × e^(−1.60) ≈ 0.12. With a 10 % exposed cohort and 80 % of visits in company:
  about 0.19.
- Contacts per exposed ant before it is cleared or infected: about 3.5. New contact exposures per
  exposed ant: about 0.16. Contact-route deaths per contact exposure: about 0.19 × 0.05 ≈ 1 %.
  Contact spread stays far below one new case per case and fizzles.
- D2 (sustained source): exposure is unchanged (≥ 10 % band unchanged). Infection per exposure
  falls from 0.61 to about 0.15, but ants that stay in the room keep being re-exposed, so D2
  still has disease deaths in every seed. The old ratio, now D3b, is report-only, expected about
  1.5–3×.
- D4 and F16: fewer disease deaths than before. The bands are unchanged and easier to meet.

**D3, revised (the band in §7.3).** Grooming pulse, 20 seeds, same seeds in both arms:

| Item | Value |
| --- | --- |
| Set-up | the D2 nest (200 workers), undertakers **on**, no corpses placed; warm-up 600 ticks |
| Pulse | at tick 600, the 20 lowest-index living workers on a nest layer whose cell is in a room (`roomOf ≥ 0`) are set EXPOSED, room route (`DiseaseSystem.expose(i, false)`) |
| Window | to tick 4,200 (3,600 ticks). Cohort deaths fall at about 552 + 1,657 = 2,209 ticks after the pulse; their corpses become sources only 1,105 ticks after death, and a re-exposure then could not kill inside the window |
| Count | DISEASE deaths among the 20 cohort ids |
| Arm A | default tuning |
| Arm B | `groomingClearFraction` 0 and `nurseBroodGroomClearFraction` 0 |
| Band | pooled deaths B / A ≥ 2.0 (expected 3–4); B > A in ≥ 16 of 20 seeds; deaths per cohort ant: A 0.04–0.18 (expected about 0.10), B 0.28–0.45 (expected 0.6 × 0.606 = 0.36) |

The self-only arm B equals the analytic 0.36 whatever the nest does, which makes it a check on
the conversion. Arm A depends on company and on healthy partners. Pooled over 400 cohort ants,
A ≈ 40 ± 6 and B ≈ 146 ± 10 deaths, so the 2.0 gate has a wide margin.

**Unit tests for the developer:**

- Pairs of one exposed and one healthy ant alone in a bucket, self-grooming 0, 2,000 pairs:
  cleared by allogrooming within the carry in 0.77–0.83.
- An exposed ant alone in its bucket gets no allogrooming contacts.
- With `allogroomContactsPerRealDay` 0, the results are identical to the trophallaxis-only model
  (same hash on a disease test scenario).
- The partner is exposed by contact at about 0.05 per contact.
- D1: still 0 exposures without corpses.

### 14.3 Sources added

`hughes2002`, `walker2009`, `okuno2012`, `reber2011` and `theis2015` are new entries in
`bibliography.md`. Their abstracts were read on Europe PMC (Crossref metadata) on 2026-12-10, and
only claims in the abstracts are used. For `walker2009` the full text (PMC2781909) was also read.
`ugelvig2007` is now `verified` from its abstract: it shows contact immunity and brood avoidance,
not grooming efficacy, and it is not cited for a value. The new claims taken from `konrad2012`
(allogrooming raised toward treated ants, trophallaxis independent of treatment, grooming
heaviest in the first 30 h) are from its full text, which was already opened.

| Row | Old | New | Source | Conf | Data key (§12) |
| --- | --- | --- | --- | --- | --- |
| Colony span check (§7.3 of ADR-006, N4) | moist (as built) | planned rain class (§14.1) | pielstrom2014, kleineidam2000 (behaviour, `rel`) | des | none (rule; ADR-006 addendum) |
| `autoRoomBlockWidthCm` when its ceiling is rain-wet | 6 | 4 (narrowed) | — | des | none (rule) |
| `allogroomContactsPerRealDay` | — | 8 (4–16) | konrad2012, hughes2002, walker2009, okuno2012 | des | `tuning.disease` (*new*) |
| D3 (§7.3) | corpse-room ratio ≥ 2× | grooming pulse, pooled B/A ≥ 2.0, B > A in ≥ 16/20 | hughes2002, okuno2012, reber2011 | — | M2-H test |
| D3b (§7.3) | — | old D3, report-only | — | — | M2-H report |

---

## 15. Revision 2026-12-10 (founding and rain questions after M2-F)

Four questions came back from M2-F (ADR-006 addendum "M2-F founding as built", item "Open for the
numbers file") and from M2-BAL1 (D3b). All four are decided here. Data changes are listed in
§15.5. No source was added, so `bibliography.md` is unchanged.

### 15.1 Founding brood loss: restate the batch, do not model a loss

**Decision.** No brood-mortality rule in founding. `foundingEggBatchCount` 15 → **12**, and F4 is
split: F4 counts nanitics (10, band unchanged), F4a counts adults at OPEN + 1 gd (12, band 10–13,
wide 8–15).

**Why.** The 15-egg batch and the 8–12 adult band assumed the M1 survival product (0.9 × 0.9 ×
0.98), but the sim has no brood mortality, in founding or in M1 (`fm founding` prints that as
F4a). A rule for founding brood loss would be a new random process with its own key, stream,
tests and hash, and it would buy the same end state as a smaller batch. In a real claustral
nest, the eggs that are not raised are mostly trophic eggs or eggs that the queen and the larvae
eat (`holldobler1990`, general). Their protein feeds the larvae. The game already keeps that
pathway in the protein buffer (`broodFed`), which stands for the queen's salivary secretions
and trophic eggs. So `foundingEggBatchCount` now means "eggs that become workers", and the lost
eggs are inside the buffer. The real batch size and the share of trophic eggs stay VERIFY
(§11.2 item 2).

**Numbers** (from the M2-F measurement of 654 µg prey and 803 µg sugar used by 15 larvae, that
is 43.6 µg prey and 20.3 µg larval sugar per egg raised):

| Item | 15 eggs (as built) | 12 eggs |
| --- | --- | --- |
| adults at OPEN + 1 gd (F4a) | 15 | 12 |
| nanitics (F4) | 10 | 10 |
| ordinary workers in the batch (M1 convention) | 5 | 2 |
| prey used / left at OPEN, of 750 (F6) | 654 / 12.8 % | 523 / 30 % |
| batch laid in | 1.15 gd | 0.92 gd |

F2, F3 and F5 do not change: the first egg, the first nanitic and the opening at 3 nanitics are
the same events. `naniticCountCount` stays 10. Making every egg of the batch a nanitic is closer
to biology, but it is a separate change and would move F4.

### 15.2 Nanitic stocks against the sugar budget

**Decision.** M2-F's rule stays as built: a nanitic's stocks (reserve scaled by the mass ratio,
crop a third of the scaled cap) come out of the queen's reserve, so no sugar is created. The
budget row "nanitic upkeep until food, 150 µg" is replaced by **"nanitic stocks at eclosion, 10 ×
(5 + 17) = 223 µg"**. The upkeep of a nanitic until food arrives is paid out of those stocks
(22 µg covers about one game day at 22 µg/gd active and 1.8 gd at rest), so it is not counted a
second time. The pre-seal upkeep of the queen (130 µg/gd × 0.57 gd = 75 µg), which the first
budget left out, is added.

Budget (§3.4): 75 + 429 + 243 + 223 = 970 µg; × 1.3 = 1,261. **`foundingReserveUgSugar` 1,100 →
1,250.** Check against the as-built run: use by OPEN with 12 larvae is about 742 µg (41 % of
1,250 left). Use by the first food (OPEN + 0.5 gd: the rest of the nanitic stocks, about 154 µg,
plus about 65 µg of queen upkeep at the full rate) is about 960 µg (23 % left). A slow seed (F5 at
the wide edge 4.2 gd, plus 70 µg) uses about 1,030 µg (18 % left). With 1,100 the slow seed would
end at 6 %, which is too thin for the "no queen starvation in any seed" row of F6.

### 15.3 Rain on `m2-nest`: verified on main, the colony still dies in 2 of 5 seeds

**Measurement** (main at `55c860f`, `createScenarioSim({ scenario: 'm2-nest', seed })` stepped to
gd 20 with the rain triggers wrapped to log fallen cells; one rain in that span, which starts at
gd 12.00, tick 86,400):

| Seed | Cells fallen at gd 12 | BURIED adults | Adult starvation to gd 20 | Brood cannibalised to gd 20 | Workers gd 12 → gd 20 | Store at the end (sugar / prey) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0 | 0 | 0 | 59 | 86 → 572 | 97 / 12 mg |
| 2 | 2: (136, 11), (137, 11) | 5 | 112 | 105 | 75 → 0 (gd 16) | 12.4 / 2.1 mg |
| 3 | 2: (134, 11), (135, 11) | 6 | 114 | 116 | 80 → 0 (gd 16) | 9.8 / 1.5 mg |
| 4 | 0 | 0 | 0 | 169 | 89 → 534 | 84 / 13 mg |
| 5 | 0 | 0 | 0 | 28 | 80 → 546 | 90 / 10 mg |

M2-BAL1 helped: in seed 2 only 2 cells fall instead of 6, and the queen is no longer buried. But
in seeds 2 and 3 the colony is still dead by gd 16. The queen lives on alone with no workers and
no brood, and the store is nearly full. Burial is the smaller part of the loss. Starvation is the
larger part: 95 adults died in gd 13–14 in seed 2.

**Diagnosis (numbers side).**

1. *Founding chamber and queen room: not the cause.* The chamber is 4 × 4 at rows 10–13, with its
   ceiling in the rain-wet layer. The shaft opens its left ceiling cell, so the chamber's
   ceiling run is 3 cells. That holds even in wet sand (span 3). The queen sat at row 12 and
   survived.
2. *Player marks and the entrance rain path: not the cause.* Headless runs have no player marks.
   The fallen run is about 36 EXIT cost units from the entrance (10 shaft rows, 3 chamber rows
   and 6 across, at 2 per cell). That is beyond the rain path (2 × `rainWetDepthCm` = 20), so the
   cells were MOIST, not WET.
3. *The cause: the unchecked tunnel of the missing-kind block.* The BROOD block took the "below"
   slot, so the STORE block went to the right of the queen room (`#markBlock`, dir 1), joined by a
   horizontal tunnel of `autoTunnelCm` = 6 cells at row 12. In both failing seeds the ceiling of
   that tunnel (row 11) holds SAND pockets of the garden topsoil. SAND spans are dry, moist and
   wet 2 / 5 / 3, so a 6-cell run exceeds the moist sand span and falls at the first trigger,
   whatever the weather. `#markBlock` marks the tunnel cells with no `#overspan` check (`dig.ts`,
   "the tunnel" loop). §14.1 covered the block and the boundary marks, so the claim "F12 is 0 by
   construction" does not hold for that tunnel. Seeds 1, 4 and 5 had no sand in that ceiling:
   topsoil moist 8 ≥ 6.
4. *Why a 2-cell collapse kills the colony.* The two LOOSE cells land in the tunnel row and close
   the only path between the STORE room and everything else (queen room, brood room, shaft). No
   rule re-opens debris. `storeReachGate` refuses store drinking away from the store, foragers
   cannot unload, and nurses cannot fetch. Workers starve and brood is cannibalised beside a full
   store.

**Rules for the developer.**

- **R1, the block tunnel passes the planned span (`dig.ts`, `#markBlock`).** Every colony
  (AUTO) mark obeys the §14.1 planned span, and the block's tunnel is no exception. For the side
  directions (dir 1 right, dir 2 left), the tunnel row is `ty = minY(queen) + (bh >> 1)` and its
  ceiling row is `ty − 1`. Before placing the block, compute
  `gapSide = min(autoTunnelCells, max(1, floor(spanMin × ceilingSpanRatio)))`, where `spanMin` is
  the smallest `#plannedSpan` over the candidate tunnel cells whose cell above is a diggable
  solid. Place the block at that gap (right: `bx = maxX(queen) + 1 + gapSide`; left: `bx =
  minX(queen) − gapSide − bw`, with `bw` from `#blockWidth` after the gap is known). Then require
  `#overspan` to be false for each tunnel cell, counting the block's cells as marked. If any cell
  fails, try the next direction, as for a block cell. Dir 0 (a vertical tunnel) is unchanged. No
  new key. Expected: in seeds 2 and 3 the tunnel is 5 cells (moist sand) and nothing falls at
  gd 12.
- **R2, colony re-opens collapse debris (`collapse.ts`, `trigger`).** Where a fallen cell's grains
  land as one LOOSE cell, keep the tag that air cell had and set `MARK_DIG | MARK_AUTO`, instead
  of clearing the mark. Skip this when the cell is at or below the groundwater line, which is
  the `#markable` test. Mark it even when the nest has player marks, and do not count it against
  `autoMarkCellsMax`. This is safe: after a collapse the fallen middle cells are air, so
  re-opening the floor cell leaves two ceiling stubs, each shorter than half the span, and a
  crater no wider than the span. The geometry is stable at the next check, for player rooms too.
  Biology: ants re-excavate blocked galleries after rain. That is `des`, with no *L. niger*
  measurement, and it belongs under VERIFY item 7 of §11.2. No new key.
- **Bands.** F12 now counts colony tunnels as well as rooms. New gate F12b: colony alive at gd 28
  in ≥ 19 of 20 seeds. New advisory A3: cut-off rooms, report only. All three are in §9.
- **Tests.** (a) Unit: a queen room with a SAND cell in the ceiling row of the right-hand tunnel.
  The STORE block tunnel is ≤ 5 cells, and after one rain trigger 0 colony cells fall. (b) Unit:
  a collapse whose debris lands in a one-cell tunnel marks that LOOSE cell DIG|AUTO, and the DIG
  task re-opens it. (c) `m2-nest` seeds 2 and 3 to gd 20: 0 cells fall at gd 12, and there are
  more than 400 workers at gd 20. (d) The full-year F12/F12b run in M2-E. This check covered
  only the first of the six rains.

### 15.4 D3b at 8.3×: the D2 set-up stays

**Decision.** No change to the D2 set-up or its band before the M2 balance pass. The D3b
expectation becomes **about 4–10×** (report only).

**Why the 1.5–3× was wrong.** §14.2 assumed saturation: about 5 exposures per room occupant over
the test, so both arms infect nearly everyone. The measured arm A says otherwise. It has 3–13
deaths of about 200 (mean 6.4), at about 0.09 deaths per exposure (0.15 infected × 0.6 killed).
That is about 70 exposures in total, roughly 0.35 per ant: most ants are not in the brood room
most of the time. In that unsaturated regime the ratio is first the per-exposure ratio,
0.606 / (0.12 to 0.19), so 3–5×. In arm B the disease corpses then become sources too
(undertakers are off; a corpse is infectious 1,105 ticks after death, so 3 to 4 generations fit
into 14,400 ticks). That roughly doubles arm B: about 26 primary deaths expected, 53 mean
measured. 4 × 2 ≈ 8, as measured.

**D2 itself is fine.** D2 asks for ≥ 10 % of room occupants exposed and ≥ 1 disease death in 18
of 20 seeds. Arm A's minimum of 3 deaths in 5 seeds passes the death row easily (P(0) at a mean of
6 is under 0.3 %). The §7.2 check ("a few ants per game day" from an untended pile) matches 3 per
gd. One gap: no harness gates D2 yet. `corpseRoomDeaths` arm A is the D2 run. The developer can
add the exposure share and the 18/20 count there and make D2 a gate in `fm disease-bands`.

### 15.5 Data and rule changes for the developer

| Row | Old | New | Where | Conf |
| --- | --- | --- | --- | --- |
| `foundingEggBatchCount` | 15 | 12 | `lasius_niger.json` `foundingParams` (sources unchanged, verify true) | des |
| `foundingReserveUgSugar` | 1,100 | 1,250 | `lasius_niger.json` `foundingParams` (sources unchanged, verify true) | des |
| F4 / F4a | F4 adults 8–12 | F4 nanitics 8–12 (wide 5–15); F4a adults at OPEN + 1 gd 10–13 (wide 8–15), now a gate | `tools/src/founding.ts` `FOUNDING_BANDS` | — |
| F6 | target 20–40 % | target sugar about 40 %, prey about 30 %; band ≥ 10 % unchanged | `fm founding` | — |
| R1 | block tunnel not checked | side tunnel shortened to the planned span, `#overspan` per tunnel cell | `dig.ts` `#markBlock` | des |
| R2 | debris mark cleared | debris LOOSE cell marked DIG \| AUTO with the old tag | `collapse.ts` `trigger` | des |
| F12 / F12b / A3 | rooms only | rooms and tunnels; F12b colony alive at gd 28 ≥ 19/20; A3 cut-off rooms report | `fm nest` (M2-E) | — |
| D3b expectation | 1.5–3× | 4–10×, report only | `fm disease-bands` text | — |

Expected `fm founding m2-founding --seeds 20 --gate` after the two data changes: F2, F3 and F5
unchanged; F4 10; F4a 12; F6 sugar about 41 %, prey about 30 %. The m2-nest golden save and the
`m2-founding` save-continue pins move (species data is hashed), so the developer re-pins them.

---

## 16. Revision 2026-12-10 (soil load, brood relocation, the year band; M2-E-D)

Three questions from the M2-E lane. The data rows are in §16.4. No source was added, so
`bibliography.md` is unchanged. Every number in §16.1 and §16.3 marked "measured" comes from
headless runs on main at `f979aed` (`createScenarioSim`, census every 2 or 4 gd, machine load 8–12
on 8 cores, which affects only wall time).

### 16.1 Soil load while digging (`Carried.SOIL`)

**The bug.** `loadExtraQ8` in `runtime/species.ts` has entries for carried ids 0–5. A digger
carrying a pellet (`Carried.SOIL` = 6) reads `undefined`, the activity factor becomes NaN, and the
walk to the mound costs 0 (ADR-006 M2-C addendum item 6). So today a loaded digger pays less than
an ant at rest.

**The row.** The external-load rule of D2.1 (M1 file) charges a moving worker
`walkQ8 × externalLoadCostRatio × (load fresh mass / worker fresh mass)`. The existing rows are:

| `Carried` | Load fresh mass | Over worker (1.54 mg) | `loadExtraQ8` | Moving factor (no crop) |
| --- | --- | --- | --- | --- |
| 0 NONE, 1 SUGAR_LOAD | — (sugar is in the crop: `cropExtraQ8` 184 at a full crop) | — | 0 | 768 (×3.0 rest) |
| 2 PREY_LOAD | 150 µg dry × 3.33 = 0.50 mg | 0.32 | 249 | 1,017 (×4.0) |
| 3 PREY_PORTION | a portion × 3.33 | small | as built | about ×3.1 |
| 4 CORPSE | 1.54 mg (a nestmate) | 1.0 | 768 | 1,280 (cap, ×5.0) |
| 5 BROOD | not counted (M2-C) | — | 0 | 768 |
| **6 SOIL (new)** | **0.30 × 1.54 = 0.46 mg** | **0.30** | **230** | **998 (×3.9)** |

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `soilLoadMassFraction` (*new*) | 0.30 | 0.2–0.5 | soil pellet fresh mass / worker fresh mass | mikheyev2004, pielstrom2014 | rel | yes | *Formica pallidefulva* (Formicinae, as *Lasius*) carries 2.26 ± 0.18 mg of soil per trip, 30 % of its 7.54 mg live mass (`mikheyev2004`). *Atta vollenweideri* pellets are 2.2–5.2 mg for a 3.0 mg worker, 0.7–1.7× (`pielstrom2014`), but leaf-cutters are built for heavy loads; the Formicine value is the closer relative. This is the value the field guide already quotes ("a load can weigh about a third as much as the worker", §10 `diggingSoil`) and the 0.5 mg per load of §1.6 item 2. It gives `loadExtraQ8[6] = round(768 × 1.0 × 0.30) = 230`, the same order as a prey load (249), as it should be: both are about a third of the ant's mass. A game grain stands for about 350 real loads (§0.2); the cost is for the walk the ant makes, so it uses the real pellet, as the prey row uses the real prey item and not ×120. |

The fraction is of the carrier's own mass, so a nanitic pays the same ratio (her pellet is
smaller). The queen is unaffected: her cost is always the rest cost (`physiology.ts`), so the
founding dig, F2–F6 and the founding budget do not change.

**Predicted effect** (topsoil cycle of §1.6 item 2: loosen 20 ticks, up loaded 125, drop 50, back
125; crop half full, `cropExtraQ8` × 0.5 = 92; rest 28 µg/gd = 3.89 ng per tick):

| Per grain | Loosen + drop (rest) | Up, loaded | Back, unloaded | Total |
| --- | --- | --- | --- | --- |
| Today (SOIL costs 0) | 272 ng | 0 | 125 × 3.89 × 3.36 = 1,634 ng | 1.9 µg |
| With 230 | 272 ng | 125 × 3.89 × 4.26 = 2,071 ng | 1,634 ng | 4.0 µg |

- **A full-time digger** (about 22 grains per gd) costs about 89 µg/gd instead of 43, against 28 for
  an ant at rest and the 62 µg/gd the M1 budget averages per worker. A digger empties her 150 µg crop
  in about 1.7 gd instead of 3.5; the extra refill detour is well under 1 % of her time.
- **Dig rate: no direct change.** Walking speed does not depend on the load and the dig time per
  grain is unchanged, so the cells opened per digger-day stay as they are. The only path is
  indirect: refills, and the RNG stream of physiology moving with the energy values. The refill
  estimate gave under 1 %; measured on three seeds it is about 5 % less nest air at gd 28 (§16.3,
  table "soil load"), because a hungry digger walks from a deep face to the store and back.
- **Colony budget.** The year colony digs about 600 grains per gd (75 cells, §1.6 item 3): digging
  then costs 600 × 4.0 = 2.4 mg of sugar per gd, of which 1.2 mg is new. Against 85 mg per gd at
  1,000 workers (`fm budget m1-colony`) and 140.6 mg of supply, that is +1.4 % of demand at 1,000
  workers and under +1 % at the year size. No band moves for it. For comparison, *F. pallidefulva*
  spends about 20 % of its energy intake on nest building with two nest moves a year
  (`mikheyev2004`); the game colony only enlarges one nest and so pays a few per cent.
- **Hashes and tests.** Every M2 scenario with digging changes its hash; the `m2-nest` golden save
  re-pins only through the data hash (no worker exists at tick 1,200), and legacy hashes do not move
  (no legacy ant carries SOIL; species data is hashed only for M2 scenarios). The `dig.test.ts`
  block-room test (STORE 15 of 16 cells in 80,000 ticks) moved in M2-C's trial because the
  trajectory changes, not the rate: assert a band (at least 14 of 16) rather than the pinned count.

**Brood, for consistency (no change now).** `Carried.BROOD` stays 0 as M2-C built it. By the same
rule an egg is negligible, a large larva or a pupa is about 0.5–1.0 of the worker's mass (×4–5,
near the cap). Brood carrying is short, in-nest and rare, so its energy share is far below the
soil row's; it is listed for the M3 balance pass, where brood moves with the day curve.

### 16.2 `climate.broodMoveProb` (M2-C)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `broodMoveProb` | 0.1 | 0.05–0.25 | probability per `nurseFindPeriodTicks` (5 ticks) that a nurse in FETCH (no portion) looks for misplaced brood | roces1989, roces1996, holldobler1990 | des | yes | A nurse with nothing to feed checks for brood outside its room about once per 50 ticks (5 sim s). Brood relocation is a **diel-class** behaviour (§0.1): *Camponotus mus* nurses move the brood between warmer and cooler places over the day, 30.8 °C at midday and 27.5 °C 8 h later (`roces1996`, `rel`; `roces1989` for the translocation itself, not opened), and nurses of many species evacuate brood within minutes when a chamber is disturbed or wet (`holldobler1990`, general; no *Lasius* measurement). So the game must move a room's brood within a few game hours: fast enough for F13 (≤ 5 % of brood in flooded cells 0.25 gd = 6 game hours after flooding starts) and, in M3, for brood to follow the day curve. Below 0.05 the search rate halves and F13 is at risk in a large nest with few idle nurses; above 0.25 costs about +1.0 ms per tick at 20,000 ants (M2-C measured +1.0 ms at 0.25 with the wider window, +0.4 ms at 0.1 and window × 2) for no visible gain, because the walk, not the search, then limits the moves. The key is in `tuning.climate`, so legacy data hashes are unchanged. |

The rate gate is F13; M2-E prints it. If F13 fails with relocation as the cause, raise to 0.2
before touching anything else.

### 16.3 The year band F7 (and F8, F10 that follow from it)

**Measured.** `fm nest-rain m2-nest --seeds 20 --days 28` (M2-BAL2 addendum): 1,388–3,112 workers
at gd 28, median about 1,850. Census of seeds 1–3 (workers / brood / cannibalised / sugar store /
nest air cells / deepest row), and `m1-colony` seeds 1–2 for comparison:

| Run | gd 12 | gd 20 | gd 24 | gd 28 |
| --- | --- | --- | --- | --- |
| m2-nest 1 | 64 / 104 | 456 / 616 | 1,043 / 1,146, air 938 | 1,775 / 1,131, cann. 1,238, sugar 61 mg, air 1,252, deepest 60 |
| m2-nest 2 | 70 / 119 | 473 / 619 | 1,097 / 1,144, air 943 | 1,807 / 593, cann. 1,326, sugar 29 mg, air 1,132, deepest 57 |
| m2-nest 3 | 78 / 130 | 528 / 706 | 1,172 / 1,067, air 972 | 1,799 / 1,019, cann. 1,367, sugar 16 mg, air 1,209, deepest 59 |
| m1-colony 1 | 297 / 331 | 1,282 / 1,478 | 2,494 / 46, sugar 0 | 2,295 / 0, laying 0, 56 starved (gd 30: 2,181) |
| m1-colony 2 | 335 / 346 | 1,319 / 1,514 | 2,529 / 104, sugar 0 | 2,341 / 0, laying 0, 108 starved (gd 30: 2,221) |

**Is the F7 target right? No: 1,200 is too low by about half a doubling. Three checks:**

1. **Time compression.** Life history runs at ×28/365 (ADR-001), so the 28 gd of the year are 365
   real days of development, and `m2-nest` has no winter and a constant 25 °C. That is about 2.4
   real active seasons of 150 days (M1 §10, "watch for M3"). Real colonies (M1 §4.1, `gen`, verify):
   about 150 workers (50–300) at the end of year 2 and about 1,000 (500–2,000) at the end of year 3;
   with ad lib food and constant warmth the upper half is expected. The literal real figure "end of
   the first year" (about 10 workers) does not apply: it includes a winter and a founding late in
   the season, which M2 does not have.
2. **The M1 growth the sim actually runs.** The F7 note derived 1,000–1,400 from the M1 *cohort
   model* (1,000 workers at gd 20.5). The built M1 colony reaches 1,000 at gd 18.3 (B2 median,
   inside its 17–25 band) and about 1,850 at gd 22. The founding colony lags `m1-colony` by
   6.0–6.5 gd (measured: m2 at gd 10–12 equals m1 at gd 4–6, 10 nanitics at OPEN against 10
   workers and 25 brood at gd 0), so gd 28 of `m2-nest` is m1's gd 21.5–22: **about 1,800**. That
   is what the sim shows. M2 adds no growth of its own: digging, rooms and brood carrying do not
   speed the egg rule.
3. **Supply.** The rich supply (140.6 mg sugar per gd) carries about 1,650 workers at 85.4 mg per
   1,000 (`fm budget m1-colony`), the B10 plateau (1,300–2,300). At gd 28 the colony is at that
   plateau and still rising: the sugar store is falling and cannibalism climbs (1,200–1,400 brood
   eaten). `m1-colony` shows what comes next: an overshoot to about 2,500 by m1's gd 24, the store
   empty, laying and brood at 0 and workers starving back towards the plateau (B10 measures at gd
   40). The seeds near 3,000 at gd 28 are seeds that opened early and are already in that overshoot.
   This boom and bust is a property of the M1 colony model, not of M2, and is outside this pass
   (§16.5).

**Decision: F7 target 1,800, band 1,300–2,300 (the B10 band: at one year the colony should sit at
its supply plateau), wide 800–3,000.** The wide band is the founding timing spread: F5's wide
band is ±0.7 gd, and near the top the colony grows about 40 % per 2 gd, so ±0.7 gd is about ×0.8
to ×1.25 around the median, plus the overshoot. The measured median (about 1,850) is in band, and
1 of 20 seeds (3,112) is outside the wide band, which the 18-of-20 rule allows.

**F8 and F10 follow.** Both were derived from 1,200 workers and a brood : worker ratio of 1.3
(§6.1: (1,200 + 1,560) × 0.5 cm² + 25 % tunnels). At gd 28 the colony is braking: brood : worker is
0.33–0.64, and digging, which reacts to crowding, runs 2–3 gd behind a colony that grows 40 % per
2 gd (air at gd 28 ≈ 0.5 cm² × the entities of gd 25). Measured air at gd 28: 1,132–1,252 cm²,
0.63–0.70 cells per worker.

- **F8 nest air: target 1,500 cm², band 1,000–2,500, wide 800–3,500.** Steady state (1,800 + 0.6
  × 1,800) × 0.5 × 1.25 = 1,800; the lag takes about 20 % off. If F7 is in band and F8 is below,
  the lever is the marking pace (`autoMarkCellsPerWindowCount`, `cellsPerDiggerCount`; see §17.2,
  which supersedes this paragraph and changes `expandAboveRatio` as well), not
  `expandAboveRatio`, which would change the comfort density.
- **F10 mound per worker: target 0.7, band 0.5–1.1, wide 0.4–1.5**, and the conservation identity
  in every seed as before. Steady state 0.5 × 1.6 × 1.25 = 1.0 cells per worker; with the lag 0.7.
  With the old band (0.9–2.2) every measured seed fails although nothing is wrong.
- **F9 deepest cell 45 cm (25–70):** measured 57–60 rows below the ground line at gd 28. Unchanged:
  in band.
- **F14 rooms, F15 CO₂:** not measured here; unchanged. F15 at 1,800 workers and about 1,500 cm²
  with one entrance is near the onset (ADR-006 §11.1 Q3): if it fails, it is the missing entrance
  rule, not a balance value.

**Soil load (§16.1), measured on the same seeds** (main patched with `loadExtraQ8[6]` = 230, 28 gd):

| Seed | Workers gd 28, today → with 230 | Air gd 24 | Air gd 28 | Deepest gd 28 |
| --- | --- | --- | --- | --- |
| 1 | 1,775 → 1,772 | 938 → 894 | 1,252 → 1,099 | 60 → 55 |
| 2 | 1,807 → 1,843 | 943 → 901 | 1,132 → 1,162 | 57 → 59 |
| 3 | 1,799 → 1,768 | 972 → 952 | 1,209 → 1,144 | 59 → 59 |

Workers do not move. Air is 2–5 % lower at gd 24 in all three seeds and 5 % lower on average at
gd 28 (one seed −12 %, one +3 %). That is more than the < 1 % of the refill estimate in §16.1:
the refill detour is longer than assumed, because `storeReachGate` makes a hungry digger walk
from a deep face to the store and back. It is still inside every band (F8 1,000–2,500 with the
fix's 1,099–1,162). If the 20-seed F8 median lands under 1,000 after the fix, raise
`cellsPerDiggerCount` 2 → 3 before anything else. **Corrected §17.2:** 3 would mean *fewer*
diggers; the lever goes the other way (2 → 1), together with the other changes of §17.

**Which lever if the year count is still off.**

| Case | Lever | Predicted effect | Do not use |
| --- | --- | --- | --- |
| Median above 2,300 | `m2-nest` supply only: renew and cap of all six piles × 0.8 (sugar and prey together, as M1 did) | The plateau scales with sugar supply (about 11.7 workers per mg per gd): 1,650 → about 1,320. Growth before the store runs out (to about gd 24) is set by the egg rule and does not change, so gd 28 drops by about 15 % (median about 1,850 → 1,550), and starvation and cannibalism rise a little. M1's own history: supply × 1.5 → × 1.25 moved B10 2,326 → 1,659 (elasticity about 1.9 at the plateau, smaller before it). | Queen laying (`eggsPerWorkerPerRealDay` 0.04) and the brood stage table: both are species data shared with M1 (B1–B3, B6, B7 move) and with the founding (F3, F5 through `foundingBroodDurationRatio`), and both are sourced. |
| Median below 1,300 | First F5 (late opening) and F4a (fewer first workers); then the nurse throughput rows of M1 D2.2 | Each 0.7 gd of later opening costs about 20 % at gd 28. | Supply: below the plateau it does not limit growth. |
| Median in band, spread too wide | None in M2: the spread is the founding timing (F5) multiplied by fast growth | — | — |

### 16.4 Data and rule changes for the developer (M2-E)

| Row | Old | New | Where | Conf |
| --- | --- | --- | --- | --- |
| `soilLoadMassFraction` (*new*) | — (SOIL reads `undefined`, walk cost 0) | 0.30; sources `mikheyev2004`, `pielstrom2014`; verify true | `lasius_niger.json` `castes.worker` (schema field, unit suffix `Fraction`, 0–1) | rel |
| `loadExtraQ8` | `Int32Array(6)`, SOIL (6) unlisted | `Int32Array(7)`; `loadExtraQ8[6] = round(walkQ8 × externalLoadCostRatio × soilLoadMassFraction)` = 230; BROOD (5) stays 0; a loader assertion that every `Carried` id has an entry | `runtime/species.ts` | — |
| `climate.broodMoveProb` | 0.1, no row | 0.1 (0.05–0.25), row §16.2; sources for the data file `roces1996`, `holldobler1990`; verify true | `tuning.json` sources map if it has one; no value change | des |
| F7 | 1,200; 800–1,700; wide 500–2,100 | 1,800; 1,300–2,300; wide 800–3,000 | `fm nest` year gate | — |
| F8 | 1,700 cm²; 1,100–2,800; wide 800–3,500 | 1,500; 1,000–2,500; wide 800–3,500 | `fm nest` | — |
| F10 | 1.4; 0.9–2.2; wide 0.7–3.0 | 0.7; 0.5–1.1; wide 0.4–1.5; conservation in every seed | `fm nest` | — |
| `dig.test.ts` block room | STORE 15 of 16 cells pinned | at least 14 of 16 | test | — |

The SOIL row changes the hash of every M2 scenario that digs and the `m2-nest` golden save (data
hash); no legacy hash moves. Expected after it: `fm founding` unchanged within seed noise (the queen
pays rest, and nanitics carry only a few grains before the first food), `fm nest-rain` F12/F12b unchanged, workers at gd 28 unchanged within
seed noise, nest air about 5 % lower.

### 16.5 For the owner (not for M2-E)

- **M1 boom and bust.** `m1-colony` overshoots to about 2,500 workers by gd 24, then the store is
  empty, laying and brood fall to 0 for several game days and workers starve back to the plateau
  that B10 measures at gd 40. The founding colony of `m2-nest` reaches the same peak a little
  after gd 28. A player sees a colony that stops breeding entirely for a few game days. A laying
  brake that reacts to the store's trend rather than only to an empty store would smooth it; that
  is an M1 model change with its own bands, after M2.
- **`Carried.BROOD` cost** stays 0 until M3 (§16.1).

---

## 17. Revision 2026-12-10 (nest size, room cap, block placement and the worker drop; M2-BAL3)

Four questions came back from M2-DIG (ADR-006, "M2-DIG addendum"): which lever for F8 and F10,
whether the room cap (250 cells) and the room gap (2 cm) are right, whether a missing-kind block
may hang off a room other than the QUEEN room, and why the worker count fell. All four are
decided here. The rule and data changes are listed in §17.6. No source was added, so
`bibliography.md` is unchanged.

**How it was measured.** `fm nest m2-nest --seeds 20 --days 28 --jobs 4 --save-seeds 0` on main
`20383ca` (sim code identical to `5fa9c08`), then the same command on throwaway worktrees with
local patches to `nurse.ts`, `dig.ts` and `tuning.json` that were never committed. Single-seed
census probes (every 2 gd: workers, brood, task counts, tagged cells, air, marked faces, rooms,
eggs laid, cannibalised, stores, hungry larvae; and where the larvae and the nurses are) ran on
the same trees and on `130dd30`, the last commit before M2-DIG. Host load average 4–8 on 8 cores
during the runs (a run took 8–14 minutes). The sim is deterministic, so the per-seed values repeat
exactly; across patches a single seed can move by ±40 % because the founding trajectory diverges.
Only medians and band counts are compared.

### 17.1 Why the worker count fell (question 4)

**It is not digging labour.** Over gd 10–28 the colony has on average 19–30 workers on the DIG
task (seeds 1 and 3 on main), 2–3 % of the workers. Before M2-DIG the same seeds had 32–42
diggers and *more* workers. Digging costs the colony a few per cent of its sugar (§16.1) and does
not compete with foraging in any measurable way.

**It is nursing in a nest of several rooms.** The 20 seeds split in two groups. Seeds 1, 4, 5, 7
and 10 end at 913–1,012 workers (M2-E: 1,760–1,873). The others end where they ended before or
higher (seed 3: 2,200, was 1,877). The census of seed 1 and seed 4 shows the same pattern:

| Seed 4 on main | gd 20 | gd 24 | gd 26 | gd 28 |
| --- | --- | --- | --- | --- |
| workers / brood | 439 / 596 | 873 / 443 | 1,007 / 205 | 968 / 202 |
| larvae, of them hungry | 239 / 113 | 169 / 158 | 84 / 84 | 81 / 81 |
| prey store | 4.5 mg | 23 mg | 82 mg | 132 mg |
| brood cannibalised (cumulative) | 105 | 401 | 727 | 993 |
| eggs laid (cumulative) | 1,156 | 1,787 | 2,049 | 2,312 |

The prey store fills while every larva is hungry: nurses do not reach the larvae. The laying brake
(hungry share above 0.45, M1 D2.2 b) then cuts the queen's laying, and the stalled larvae are
eaten whenever the store dips. Seed 1 is the same (mean hungry share 0.55, against 0.38 before
M2-DIG; eggs laid by gd 28 2,167 against 3,890).

Where everyone is (seed 4, gd 26): two BROOD rooms, room 4 at the 250-cell cap and room 3, the
block dug beside it. **All 84 larvae lie in room 3**, the preferred BROOD room (the warmer one,
ADR-006 §10.3), where the queen lays and where nurses carry brood. **No nurse is in room 3.** 197
nurses stand in FETCH in the QUEEN room, 117 nurses in SEEK are in the STORE room, 90 more in the
tunnels. Why the FETCH nurses wait in the QUEEN room instead of reaching the STORE room next door
was not traced; S1 should check the FETCH steering as well. Two causes in the code, found by
reading it:

1. **The nurse search point is wrong.** A nurse with a portion (SEEK) wanders to a point drawn
   from the bounding box of *all* BROOD-tagged cells (`pointInZoneHalves(BROOD)`, nurse.ts) and
   steers there with the BROOD field. With two BROOD rooms most of the box is the big, empty room
   (and the box overlaps the STORE room). The BROOD field leads only to the preferred room, so the
   nurse oscillates between the field and its waypoint and rarely comes within the 3 × 3 buckets
   of a larva. One-room nests (M1, M2-E) never had a second BROOD room, so this did not show.
2. **The queen draws nurses across the nest.** A hungry queen is the first target of every nurse
   (no claim, any number at once). *Corrected 2026-12-10 (§18.1):* she needs about **82 portions
   per game day at 400 eggs per day**, not 800–1,000: `proteinPerEggUgPrey` 40 is a life-history
   total, so one egg costs 40,000 × 28/365 = 3,068 ng in the game, and a portion is a 15,000 ng
   stock. The waste is not her demand but how many nurses commit to it at once (§18.2). In a
   one-room nest that walk is short.
   With the queen in the founding chamber and the brood 15–25 cm away through tunnels, a large
   share of the nurses is always on the way to her (seed 4 with fix 1 applied, gd 26: 174 of about
   400 nurses in GO in the QUEEN room, 56 more in GO in the STORE room).

**Fix 1 measured** (local patch: SEEK draws its waypoint inside the preferred BROOD room when the
nest has more than one room): F7 median 1,571 → **1,737**, the low group 913–1,012 →
1,138–1,365. But one seed (14) now stalls at 116 workers, and with the R4 tuning below seed 20
stalls at 52: there the larvae lie *outside* the preferred room (in the founding chamber), and the
patched nurses never search there. So the rule must send nurses **to where the hungry larvae
are**, not to the preferred room as such (§17.6, S1).

**Is F7 at risk? Yes, until S1 and S2 are built.** F7 passes on main (median 1,571, 19 of 20 in
the wide band) only because the healthy seeds carry the median. Every change that makes the nest
larger or splits rooms more lengthens the nurse walks: with all of the §17.2 changes and only the
partial fix 1, F7 fell to 1,600 with 17 of 20 in the wide band (FAIL: seeds 13 and 20 at 731 and
52). Nest size and colony size trade against each other only through nursing, not through
digging labour.

### 17.2 F8 and F10: the lever (question 1)

**Biological target: keep the bands.** Real *L. niger* in one-ant-high lab nests stop digging at
0.25–0.40 cm² per worker (`toffin2009`, `toffin2010`, §6.1). The game section has rooms about 3×
taller than real chambers (§0.2), so the same comfort is about 0.75–1.2 cm² of section per
worker: 1,350–2,150 cm² at the F7 target of 1,800 workers. Related soil-nesting ants agree in
order of magnitude: *Pogonomyrmex badius* has 1.5–2.0 cm² of chamber floor per older worker
(`tschinkel2004`), and *Formica pallidefulva*, five times heavier than *L. niger*, has about
1 cm³ of nest per worker (`mikheyev2004`). The F8 band (1,000–2,500 cm², median target 1,500) and
F10 (0.7 cells per worker, 0.5–1.1) stay as they are. The game nest is too small today, at
0.37–0.48 cm² per worker in the healthy seeds.

**Why the rule lands at about 700 cm².** §16.3 derived F8 from (workers + brood) × 0.5 cm² plus
25 % tunnels. Three of those assumptions do not hold in the built sim:

| §16.3 assumed | Measured (main, census) | Effect on air at gd 28 |
| --- | --- | --- |
| every worker counts in the crowding | only workers on the nest layer count; 20–40 % are outside at gd 28 (seed 2: 795 of 1,914) | −20 to −40 % |
| brood : worker 0.6 | 0.2–0.6 at gd 28 (cannibalism in the boom, §16.5) | −10 to −30 % |
| tunnels add 25 % | tunnels are tagged and count *inside* the crowding area; untagged air is the shaft, about 30 cells (4 %) | −20 % |
| digging 2–3 gd behind growth | marking is the limit: seed 2 at gd 26 has crowding 0.19 (rooms 605 cm² for 2,340 inside) and only **4 marked face cells**; seed 3 at gd 24 has 4 | lag far longer than 2–3 gd |

The last row is the main one. When the most crowded room reaches the cap, `#autoMark` marks a
block beside it and then **returns while any marked face exists** (`if (face > 0) return`): it
widens nothing else until that block is dug. A block starts with a 6-cell tunnel that has one
face cell at a time. Even while widening, the DIG stimulus saturates at two faces per digger and
at most 24 faces, so the marks, not the workers, set the pace: 12 saturated diggers open about
33 cells per game day (22 grains per digger-day, §16.1). Near gd 28 the colony needs 150–300 cm²
more per game day.

**Runs** (20 seeds, 28 gd; F7 band 1,300–2,300, F8 1,000–2,500, F10 0.5–1.1; "wide" = seeds in the
wide band, 18 needed):

| Run | Change (local patches) | F7 median (wide) | F8 median (wide) | F10 median (wide) | F14 |
| --- | --- | --- | --- | --- | --- |
| main | — | 1,571 (19/20) | 705 (6/20) | 0.489 (15/19) | 5 |
| R0 | nurse SEEK point in the preferred BROOD room (fix 1) | 1,737 (18/20) | 722 (8/20) | 0.470 (12/19) | 4 |
| R1 | R0 + `expandAboveRatio` 0.07 | 1,809 (19/20) | 796 (8/20) | 0.440 (13/19) | 5 |
| R2 | R0 + `cellsPerDiggerCount` 1 | 1,623 (19/20) | 758 (8/20) | 0.602 (15/19) | 5 |
| R3 | R0 + widen while a block is dug (S3) + ratio 0.07 | 1,845 (19/20) | 971 (11/20) | 0.567 (13/19) | 4 |
| R4 | R3 + `cellsPerDiggerCount` 1 + `autoMarkCellsMaxCount` 48 | 1,600 (**17/20**) | 999 (14/20) | **0.750** (16/19) | 4 |

Every run passed F9, F12, F12b, F13, F15, F16 and F10c. Read with the seed noise in mind:

- **No single key is enough.** The ratio alone (R1) raises F8 by 10 %, the digger key alone (R2) by
  5 %: the colony cannot dig faster than it marks. The rule change (R3) is what unlocks the pace;
  the keys then give their full effect (R4: F8 +42 % over main, F10 on target).
- **R4 is the right nest and the wrong colony**: the two seeds that fail F7 are nurse failures
  (seed 20: 55 workers from gd 12 on, every larva hungry, prey in the store; seed 13: 640 nurses
  and 60 hungry larvae at gd 28), not digging. They are §17.1 again, and S1/S2 must remove them.

**Decision.**

1. **Rule (S3): widen while a block is dug.** When the most crowded room is at the cap and a
   block is already marked, widen the most crowded room under the cap instead of returning; only
   when every room is at the cap does the colony wait for the block.
2. **`expandAboveRatio` 0.10 → 0.07** (comfort 0.71 cm² per entity inside). At the measured
   brood : worker ratio (about 0.5 at gd 24–28) and 20–40 % of the workers outside, this is about
   1.0–1.2 cm² of rooms per worker, inside the 0.75–1.2 of the lab value × 3. The old 0.10 was
   calibrated for brood : worker 1.3 (§6.1), which the sim never reaches in the year.
3. **`cellsPerDiggerCount` 2 → 1** and **`autoMarkCellsMaxCount` 24 → 48** (both inside the ranges
   of §4.2). This is the pace: up to about 48 diggers, about 130 cells per game day at full
   engagement. That is 2–3 % of a 1,800-worker colony, below the 6 % of worker time that
   *F. pallidefulva* spends building (`mikheyev2004`) and the 19–82 % of workers in an age class
   seen carrying soil in *P. badius* (`tschinkel2004`).
4. **Bands unchanged.** F8 and F10 are judged after S1–S5 are all in.

**Predicted effect** (from R3 and R4, assuming S1 and S2 remove the nurse failures): F8 median
about 1,000–1,150, F10 about 0.7, F7 about 1,800 (R1 and R3 medians, where no seed collapsed).
Digging labour itself moves F7 by under 3 %. If F8 is still under 1,000 with F7 in band after
S1–S5, raise `autoMarkCellsMaxCount` to 64 (the top of its range) before touching the ratio again.
If F7 falls below 1,300 while F8 passes, the cause is nursing distance (§17.1), not the dig keys.

### 17.3 Room cap 250 cells and room gap 2 cm (question 2)

**Keep both.**

- **Cap 250.** At 0.71 cm² per entity a capped room holds about 350 entities. *P. badius*
  superficial chambers measure 26 cm² in the smallest colonies to about 330 cm² in the largest
  (`tschinkel2004`), so 250 cm² of section is a large chamber of a mature colony, not a giant one.
  A smaller cap gives more rooms, but every extra room adds a tunnel to the nurses' walk, and
  §17.1 shows that walking distance is what limits the colony now. Do not lower the cap until S1
  and S2 are in and F7 holds with them.
- **Gap 2 cm.** Two cells of soil keep rooms apart after one more widening step (a one-cell wall
  disappears with a single dig) and give each pillar a ceiling span that stands. Real chambers on a
  shaft are separated by several centimetres of soil (`tschinkel2003`, `tschinkel2004`,
  `mikheyev2004`), so 2 cm is the minimum, not too much. The M2-DIG trial with gap 0 raised F7
  (1,995 in seeds 1–10) only because the rooms merged into one: one room makes nursing short. That
  is the nursing problem again, not an argument for merging.

**F14 target 6 → 5, band unchanged (4–10, wide 3–15).** The 6 was never derived from a rule (the
M2-DIG addendum says so). With S3 the rooms fill to the cap before they split, and at
1,000–1,300 cm² the nest has the QUEEN and STORE rooms, two or three BROOD rooms and sometimes a
second STORE room: 4–6 rooms, median 4–5 (R3, R4). That is a compact nest, which the nurses need.

### 17.4 A missing-kind block beside a non-QUEEN room (question 3)

**Acceptable.** Real nests are chambers strung along shafts and side tunnels; chambers branch off
wherever the shaft goes, not all off the queen's chamber (`tschinkel2003`, `tschinkel2004`,
`mikheyev2004`), and the queen moves in the nest (`holldobler1990`, general). Nothing in biology
ties a STORE or BROOD chamber to the founding chamber. The game's reason to care is distance:
nurses carry every portion from the STORE room to the brood and to the queen (§17.1).

**Rule refinement (S5): try the rooms by distance, not by id.** After the QUEEN room, try the
tagged rooms in order of their path distance to the QUEEN room (the QUEEN distance field, ties by
lowest id), and for a block that splits a capped room try that room first (as built). This keeps
new rooms close to the queen and the store; the id order happens to be close today, but ids are
renumbered when rooms are rebuilt, so the order is not stable by design.

### 17.5 What is not decided here

- **Where the queen lives in a nest of several rooms** (S2) touches ADR-006 §10.3 and the nursing
  rules of ADR-008, so it needs the architect. Biology points one way: a queen normally rests with
  the egg pile and the young brood (`holldobler1990`, general; VERIFY for *L. niger*), so "the queen
  walks to the preferred BROOD room and lays where she is" is the natural rule, and it shortens the
  queen's feeding walks to in-room steps. A crude local test (the queen moved into the preferred room
  at each egg after gd 14) killed the colony within two game days, so the rule needs proper
  movement and the QUEEN field following her, not a teleport. ~~A cap on the nurses that may
  target the queen at once is not recommended~~ *Withdrawn 2026-12-10 (§18):* the argument used
  800–1,000 portions per game day; the true need is about 82 at 400 eggs per game day (§18.1), so
  10 nurses on 30 s round trips (about 240 portions per game day) cover her three times over, and
  a demand-matched limit does not throttle laying. §18.2 decides the limit.
- **The preferred BROOD room has no hysteresis.** It changes to any room that is a fraction of a
  degree nearer the optimum, and then nurses carry the whole brood over. A local test with a 1 °C
  margin changed nothing in seed 4 (the new room was warmer by more than that), so it is not the
  cause of the F7 drop. It is still worth adding when M3 brings the day curve: brood moves for
  differences of a few degrees (`roces1996`), not for tenths.

### 17.6 What the sim lane must implement

In this order; S1–S3 are rules, S4 is data, and the bands are judged only after all of them.

| # | Change | Where | Value or rule | Test |
| --- | --- | --- | --- | --- |
| S1 | Nurses search where the hungry larvae are | `nurse.ts` SEEK waypoint | In a nest with more than one room, the SEEK waypoint is a point in the room that holds the most hungry larvae (counted on the colony window, in the per-room pass `#autoMark` already makes; ties: the preferred BROOD room, then the lowest id); with no hungry larva anywhere, the preferred BROOD room; one-room nests unchanged (legacy hashes do not move). | Unit test: two BROOD rooms, larvae only in the smaller one, nurses feed them within 0.5 gd. `fm nest` seeds 1, 4, 14 (main) and 20 (with S4): no seed with every larva hungry while the prey store holds more than 1 mg. |
| S2 | The queen's feeding walks | `queen.ts`, `nurse.ts`, `flowfield.ts` (QUEEN field) | Architect's call (§17.5); the recommended rule is that the queen walks to the preferred BROOD room and lays at her position, and the QUEEN field targets her room. | Census probe: under 25 % of nurses in GO towards the queen at gd 26 in seed 4; F7 ≥ 18 of 20 in the wide band with S4 applied. |
| S3 | Widen while a block is dug | `dig.ts` `#autoMark` | When `best` is at `autoRoomMaxCells` and `markedFaceCells > 0`: widen `open` (the most crowded room under the cap) if there is one, else return. When there is no face: mark the block as built, else widen `open`. | Unit test: a capped BROOD room with a block in progress and a second room under the cap gets boundary marks on the second room in the same window. |
| S4 | Pace and comfort | `tuning.json` `dig` | `expandAboveRatio` 0.10 → **0.07**; `cellsPerDiggerCount` 2 → **1**; `autoMarkCellsMaxCount` 24 → **48**. All three are in `tuning.dig`, an M2-only section (`M2_TUNING_SECTIONS` in `canonical.ts`), so trail-toy, war-duel and m1-colony keep their hashes and the `m2-nest` golden save re-pins. | `fm nest m2-nest --seeds 20 --days 28 --gate` |
| S5 | Block placement order | `dig.ts` `#markBlockAny` | After the QUEEN room, try the tagged rooms by QUEEN-field distance (ties: lowest id); a block that splits a capped room tries that room first. | Existing block tests; one new test with two candidate rooms at different distances. |
| S6 | F14 target | `fm nest` label, numbers file §9 | target 5 (band 4–10, wide 3–15 unchanged) | — |
| — | Unchanged | — | `autoRoomMaxCellsCount` 250, `autoRoomGapCm` 2, the F7, F8, F9 and F10 bands | — |

**Acceptance after S1–S6** (the gate as M2-E): F7 median in 1,300–2,300 with 18 of 20 seeds in the
wide band, F8 median ≥ 1,000 with 18 of 20 in 800–3,500, F10 median in 0.5–1.1 with 18 of 19
living seeds in 0.4–1.5, and F9, F12, F12b, F13, F14, F15, F16, F10c and SC as before. If F8
fails with F7 in band: `autoMarkCellsMaxCount` 64 (§17.2). If F7 fails with nurse failures still
in the census: S1/S2 are not done; do not compensate with dig keys.

## 18. Revision 2026-12-10 (the queen's nurses in a nest of several rooms; M2-NQ-D)

Two questions from the architect's M2-BAL3 review (ADR-006, addendum "M2-BAL3 review, the queen's
nurses, the S1 limit and the M2 exit review", §2) and from lane M2-NQ (`lane/m2-nq`, `5c5704f`,
not merged): the queen's demand in portions, and the hunger rule that decides how many nurses
commit to her. Both are decided here; §18.4 lists the work. No source was added, so
`bibliography.md` is unchanged.

**How it was measured.** Local patches to `nurse.ts` on scratch worktrees off `lane/m2-nq`
(never committed; deleted afterwards), switched by environment variables. Census: seeds 1 and 4 of
`m2-nest`, one sample per game day at gd 20–28 (nurses, nurses in GO with the queen as target,
`protSatQ16`, `layRateQ24 / targetRateQ24`, `famine`, her `broodFed`). Year:
`fm nest m2-nest --seeds 20 --days 28 --jobs 3|4 --gate`. Host load average 4–16 on 8 cores
(other agents were running), so each 20-seed run took 30–45 minutes. The per-seed values are
deterministic; across patches a seed can still move by ±40 % (§17).

### 18.1 The queen's demand (corrects §17.1 item 2 and §17.5)

`proteinPerEggUgPrey` 40 is a life-history total, converted with ×28/365 (`lifeHistoryTotalNg`,
ADR-001): **3,068 ng per egg** in the game. A portion is a stock, `larvaFeedPortionNg` 15,000 ng.
Her buffer cap (`queenBufferCapNg`) is two satiety windows of 0.5 gd, so **one game day of laying
at the target rate**:

| Target rate | Protein per game day | Portions per game day | One portion every |
| --- | --- | --- | --- |
| 400 eggs per gd | 1.23 mg | **82** | 88 ticks |
| 680 eggs per gd (seed 1, gd 26: cap 2.08 mg) | 2.08 mg | 139 | 52 ticks |

A nurse in SEEK already carries its portion, so a commit costs one GO leg: 15–25 cm at 3 cm/s
(1.5 cm/s in a crowd) is 50–170 ticks. **In steady state 1–4 nurses in flight feed her.** The
800–1,000 portions per game day of §17 (and the "a cap would throttle laying" argument of §17.5)
came from reading 40 µg as a per-egg stock without the ×28/365; both are struck.

### 18.2 The hunger rule in a nest of several rooms (decision)

**What lane M2-NQ measured.** The rule "pick the queen only while inbound < cap − broodFed" ends
the 389-nurse waves (seed 1, gd 26: 79 % → 0 %), but at the half-cap threshold her shortfall at
the trigger is at least cap / 2, about 46–70 portions, so 46–70 nurses still commit for half a
game day of eggs. Worst census samples: 30 % (seed 1) and 61 % (seed 4, gd 25: 47 of 79 nurses),
against the 25 % acceptance.

**The three options.**

- **(a) as worded, rejected: a lower hunger threshold** (hungry below cap / 4). With the inbound
  limit at the shortfall, a lower threshold makes the shortfall at the trigger *larger* (3/4 of the
  cap, not smaller). And her protein fill is `min(1, 2 × broodFed / cap)` (`queen.ts`), so a buffer
  that hovers at cap / 4 halves her laying (`protSat` 0.5). The short horizon is right; it belongs
  on the inbound limit, not on the threshold.
- **(b) rejected: inbound ≤ k × nurses.** Not tied to her demand. At 500 nurses k = 0.25 still
  admits 125 commits for a need of 1–4 in flight; at 20 nurses it admits 5. It would also make
  the 25 % acceptance true by construction.
- **(c) rejected: keep the rule, relax the acceptance.** It leaves 46–70 nurses walking for a
  demand of 1–4 in flight, which is the waste this lane exists to remove.

**Decision: a demand horizon on the inbound limit, and an earlier trigger.** Only in a nest with
more than one room (as S1, S2 and M2-NQ); one-room nests keep the 2026-11-30 rule and their hashes.

1. **Hungry** while `broodFed < cap × queenHungryCapFraction` (0.75), not in famine and not
   walking. One-room nests: `broodFed × 2 < cap`, unchanged.
2. **Inbound limit.** A nurse may pick the queen only while `inboundNg < limit`, with
   `limit = min(cap − broodFed, max(larvaFeedPortionNg, ceil(targetRateQ24 × queenFeedHorizonTicks
   / 2^24) × proteinPerEggNg))`: the protein she lays over the horizon at her target rate, at
   least one portion, never more than her shortfall. `inboundNg` is counted as M2-NQ built it.
3. The trigger at 3/4 gives her a reserve of a quarter of a game day of eggs above the point
   where her fill drops below 1 (cap / 2). The horizon trickle then keeps her above cap / 2
   without waves; with the trigger at 1/2 the same trickle let her satiety fall (table below).

| Key (section `climate`) | Value | Range | Unit | Loader output | Source | conf | verify |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `queenHungryCapFraction` | **0.75** | 0.5–0.9 | share of her buffer cap | `queenHungryQ8` 192 (`q8`) | derived (§18.2 item 3) | `des` | no |
| `queenFeedHorizonGameDays` | **0.15** | 0.05–0.5 | game days | `queenFeedHorizonTicks` 1,080 (`designGameDaysTicks`) | derived: about 6–10 GO legs of 110 ticks | `des` | no |

Both go into `climate`, the M2-only section where S2 put `queenMinStayGameDays`, so trail-toy,
war-duel and m1-colony do not hash them; the `m2-nest` golden save re-pins. The validator rejects
a fraction outside 0.5–0.95 (below 0.5 her fill falls before she asks) and a horizon under one
`nurseFindPeriodTicks`. No published value exists for either; both are set from the census
below and from the GO-leg time of §18.1.

**Census** (seeds 1 and 4, worst sample gd 22–28; `protSat` minimum over the samples where the
laying brake is not cutting, see the note):

| Variant | Seed 1 worst share in GO to her | Seed 4 worst | `protSat` min (unbraked) |
| --- | --- | --- | --- |
| M2-NQ as built (½ cap, limit = shortfall) | 30 % | 59 % (gd 25, 47 of 79) | 0.98 |
| ½ cap, horizon 0.05 gd | 10 % | 19 % | **0.58** (seed 4, gd 21) |
| ½ cap, horizon 0.15 gd | 10 % | 38 % (gd 28, 27 of 71, in the sugar crash) | 0.90 |
| **¾ cap, horizon 0.15 gd (decided)** | **6 %** | **13 %** | **0.95** |

Committed nurses at the decided values: 0–17 at gd 22–26, 26 at gd 28 of seed 4 (694 nurses).

**Note: the end-of-year sugar crash is not this rule.** In every variant here, including M2-NQ
as built, and on main (the architect's census), seeds 1 and 4 reach gd 25–28 with laying cut to 1–25 % of
target by the D2.2 b brake, `protSat` falling to 0.64–0.79 and, in seed 1, no nurse left at
gd 27–28 (the colony moves them to foraging). This is the "sugar store 0 mg from gd 26 to 28"
the architect recorded; it is the next balance question for this file, not part of M2-NQ. The
`protSat` acceptance therefore reads only the samples where the brake is at least 0.9.

### 18.3 The thin F8/F10 margin: a dig stall, not the keys

**The margin is thin on main already.** Main `d7c6093` (same sim as `b43e238`): F8 median 1,180
with 18 of 20 in the wide band, but six living seeds sit at 816–923 cm² (2, 4, 6, 7, 9, 13) and
one under the edge (12: 688). Any change to nursing moves the founding trajectories (§17) and pushes
two to four of them under 800. That is what failed the M2-NQ gate, and it fails the decided rule
the same way:

| Run (20 seeds, 28 gd) | F7 median (wide) | F8 median (wide) | F10 median (wide) | Seeds under the F8 edge |
| --- | --- | --- | --- | --- |
| main | 1,885 (19/20) | 1,180 (18/20) | 0.600 (19/19) | 12 |
| M2-NQ as built | 1,909 (19/20) | 1,132 (15/20) | 0.62 (16/19) | 2, 13, 18, 20 |
| decided rule (¾, 0.15 gd) | 1,856 (19/20) | 1,245 (13/20) | 0.628 (15/19) | 2, 7, 9, 12, 18, 20 |
| decided + `autoMarkCellsMaxCount` 64 | 1,895 (19/20) | 1,245 (13/20) | 0.628 (15/19) | the same six |
| decided + `expandAboveRatio` 0.06 | 1,764 (18/20) | 1,137 (12/20) | 0.67 (13/19) | seven, and seed 6 collapses to 28 workers |

F9, F12, F12b, F13, F14, F15, F16, F10c and SC passed in every run.

- **The keys are not the lever.** `autoMarkCellsMaxCount` 64, the §17.2 fallback, changes three
  seeds by a few per cent and no band count: the marked-face cap is not what binds. A lower
  `expandAboveRatio` makes it worse. Neither is recommended.
- **The four F10 failures (seeds 2, 7, 18, 20) share one signature:** the nest stops growing in
  the second half while the colony doubles (A1, the half-year scaling exponent, 0.30–0.40 against
  0.5–0.7 in the others; F10 0.26–0.33). The colonies are healthy (1,695–2,343 workers); the nest
  is frozen. Seeds 9 and 12 fail F8 only because the colony is small (973 and 1,492 workers;
  F10 0.59 and 0.52 are in band).
- **Probe, seed 7 with the decided rule** (every 2 gd: workers, inside, brood, DIG task, tagged
  cells, marked faces, rooms as id:tag/cells):

| gd | workers | DIG | tagged cells | entities per tagged cell | marked faces | rooms |
| --- | --- | --- | --- | --- | --- | --- |
| 18 | 269 | 10 | 407 | 1.45 | 4 | BROOD 254, STORE 126, QUEEN 24 |
| 20 | 431 | 0 | 424 | 1.89 | **0** | BROOD 28 (new), BROOD 254, STORE 126, QUEEN 24 |
| 22 | 570 | 0 | 424 | 2.76 | **0** | the same |
| 24 | 819 | 0 | 424 | 3.92 | **0** | the same |

  Seed 2 is the same from gd 20 (650 → 652 tagged cells, 0 faces, 0 diggers, crowding 1.54 →
  2.06). The colony is far above the comfort ratio, three rooms are under the cap, and
  `#autoMark` marks **nothing**, window after window.

**Cause, from reading `dig.ts` `#autoMark`.** With no marked face and `best` at the cap, the
colony tries one block (`#markBlock` beside `best`); when that finds no place it widens `open`,
the single most crowded room under the cap, with `#markBoundary`. If every boundary cell of
`open` is refused (the 2 cm gap to a neighbour room, the ceiling span of `#overspan`, or the
groundwater line after rain), nothing is marked and nothing else is tried. The other rooms under
the cap (here the new 28-cell BROOD room and the QUEEN room) and blocks beside other rooms are
never considered. One-room and two-room nests of M2-E rarely boxed a room in, which is why it
shows only at gd 20+ with four rooms. This is a dig rule defect, so the fix is a rule (S8 in
§18.4), not a key.

**What to do with the gate.** The M2-NQ gate stays as the architect set it (`fm nest --gate`
passes). Order: S8 first (a dig-rule lane, or the same lane before the nursing commit), then
the queen rule S7 on top, then one 20-seed gate. S8 is expected (not measured) to lift the frozen
seeds past 800: seed 7 was at 1.89 entities per tagged cell at gd 20 against a comfort of about
1, with 10 gd left to dig. That would also give F8/F10 a real margin on main. If F8 or F10 still fails only on wide counts after S8,
with no seed showing the stall signature in a probe, come back here before touching any band or
key.

### 18.4 What the sim lane must implement

S1–S6 are §17.6. Order: S8, then S7, then one gate. S7 acts only in a nest with more than one
room, and S8 is M2 dig code that the legacy scenarios do not run, so trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1` and m1-colony seed 3
`f04fd50efbf24d3e` must not move; the `m2-nest` golden save re-pins (`pnpm golden:update`,
reported).

| # | Change | Where | Value or rule | Test |
| --- | --- | --- | --- | --- |
| S7a | Queen hunger threshold | `nurse.ts` `queenHooks.hungry` | Multi-room nest: hungry while `broodFed × 256 < cap × queenHungryQ8`; one-room: `broodFed × 2 < cap` (unchanged). Famine and walking rules unchanged. | Unit: multi-room, `broodFed` = 0.74 cap is hungry, 0.76 cap is not; one-room, 0.74 cap is not. |
| S7b | Inbound limit | `nurse.ts` `#queenWants` (M2-NQ, `5c5704f`) | Replace the limit `shortfall` by `min(cap − broodFed, max(larvaFeedPortionNg, ceil(targetRateQ24 × queenFeedHorizonTicks / 2^24) × proteinPerEggNg))`; `inboundNg` counted as built. Integer arithmetic as in `queenBufferCapNg`. | Unit: multi-room, 60 SEEK nurses beside her, shortfall 3/4 of the cap: the most nurses in GO to her over 12 ticks equals the horizon limit in portions (rounded up), not the shortfall; one-room: no limit (as M2-NQ's test). |
| S7c | Keys | `tuning.json` `climate`, schema, validator, `nest-tuning.ts` | `queenHungryCapFraction` 0.75 (0.5–0.95) → `queenHungryQ8` 192; `queenFeedHorizonGameDays` 0.15 (≥ one `nurseFindPeriodTicks`, ≤ 0.5) → `queenFeedHorizonTicks` 1,080. M2-only section, so legacy bytes do not change. | Loader test for both conversions and both rejections. |
| S8 | Dig fallthrough | `dig.ts` `#autoMark`, `#markBoundary` | `#markBoundary` returns the number of cells it marked. When the chosen room marks none: try the other rooms under `autoRoomMaxCells` in crowding order (entities per air cell, ties lowest id), then a block beside each tagged room in the §17.4 S5 order (`#markBlockAny` with the crowded room's tag), and stop at the first that marks at least one cell. Only when all of them mark nothing does the window end empty. | Unit: a capped BROOD room, the most crowded room under the cap boxed in by the 2 cm gap on every side, a second room under the cap with free soil: the second room gets marks in the same window. Probe: seeds 2 and 7, no span of 1 gd or more with 0 marked faces while the crowding is above `expandAboveRatio`. |
| — | Unchanged | — | `autoMarkCellsMaxCount` 48, `expandAboveRatio` 0.07, the queen's buffer cap, every F band | — |

**Acceptance** (replaces the M2-NQ acceptance of the ADR-006 addendum §2 for the census rows):

- Census, seeds 1 and 4, every game day gd 22–28: nurses in GO to the queen at most 25 % of the
  nurses at every sample with at least 50 nurses, and never more than the horizon limit in
  portions plus the nurses that committed in the same tick.
- `protSat` ≥ 0.85 at every sample where `brakeQ16` ≥ 58,982 (0.9) and the colony is not in
  famine. Samples in the end-of-year sugar crash (§18.2 note) are reported, not judged.
- `fm nest m2-nest --seeds 20 --days 28 --gate` passes, with no seed showing the S8 stall in a
  probe.

**Open for this file (not for this lane):** the end-of-year sugar crash (seeds 1 and 4, gd
25–28: laying braked to 1–25 % of target, nurses gone in seed 1). It is the next balance look
after S7/S8 are in.

## 19. Revision 2026-12-10 (after S7/S8: the face test that stands for "a block is being dug"; M2-NQ-D2)

Lane M2-NQ built S7 and S8 (`lane/m2-nq`, `c219251`, not merged). The seed-7 stall is gone and
the census passes (seed 1 worst 12 %, seed 4 worst 9 %, `protSat` ≥ 0.88 where the brake is
≥ 0.9). The gate still fails F8 (17/20) and F10 (17/19): seeds 2 and 18 (F8 752 and 731, F10
0.317 and 0.305, F7 above 2,300) and seed 20 near the edge (823). The developer also guarded the
S8 fall-through with `face == 0`, because without it the test "creates a missing BROOD and STORE
room" stopped at 8 of 16 STORE cells. Both are answered here. No source was added, so
`bibliography.md` is unchanged.

**How it was measured.** Throwaway detached worktrees at `c219251` (deleted afterwards). One had
counters in `#autoMark`: windows past the comfort test, windows with `best` at the cap, blocks
marked, `#markBoundary` hits and misses, guard returns, fall-throughs. A probe printed these
once per game day for gd 18–24 in seeds 2 and 18, with every marked cell, its age and whether it
is a face. The other had the rule of §19.2 and ran the dig tests and the 20-seed gate. Host load
average 2–8.

### 19.1 What freezes seeds 2 and 18 (the mechanism, confirmed)

**It is not the map edge.** The `m2-nest` section is 256 × 200 cells. The lane's probe
(`diag.ts`) scanned only x < 128, so it saw the marks of the rooms that reach x 119–127 and
nothing else. The marks it found are the left end of a new BROOD room (seed 2, room 4,
x 119–129, y 35–53), not cells against a wall.

**It is the `face > 0` test, read as "a block is being dug".** Seed 2 on `c219251`, gd 19–24:

| gd | windows with the colony crowded | `best` at the cap | block marked | boundary of the chosen room: hit / miss | guard returns | fall-throughs | air |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 19 | 63 | 63 | 0 | 27 / 36 | 36 | 0 | 637 |
| 20 | 693 | 693 | 0 | 0 / 693 | 689 | 4 | 658 |
| 21–24 (each) | 720 | 720 | 0 | 0 / 720 | 715–717 | 3–5 | 675 → 725 |

(720 windows of 10 ticks make one game day.) The rooms: QUEEN 78 cells at the surface
(x 127–134, y 1–13), STORE 269 and BROOD 252 both at the cap, and the new BROOD room 4 (24 → 101
cells). Each window goes the same way:

1. `best` is a capped room. Because a face exists, the code does not mark a block beside it.
   It widens `open` instead: the most crowded room under the cap, which is the QUEEN room.
2. The QUEEN room is boxed in: the ground skin above it, and the 2 cm gap to STORE and BROOD on
   every other side. `#markBoundary` marks nothing.
3. A face exists (1–4 cells, the frontier of room 4), so the S8 guard returns.
4. Only in the 3–5 windows per game day when the last face has just been dug does `face == 0`
   hold. The fall-through then marks up to 4 cells on room 4, and the cycle starts again.

That is 3–5 windows × 4 cells, about 18 cells per game day, while 100–180 workers are on DIG.
The DIG stimulus counts faces, not progress, so the diggers stay. Seed 18 is the same (gd
19–24: 449–720 guard returns per game day; a block is marked only on the day when the faces
reach 0).

A face does not mean a block is in progress. A cell `#markBoundary` marks is always next to the
room's air, so it is a face from the start, and one widening mark is enough to hold both waits.
S3 (§17.6) and the M2-DIG missing-kind rule both used `face > 0` to mean "a block is being dug",
and with one room it never mattered.

### 19.2 Decision

**1. Drop the `face == 0` guard, and protect the block by a pending-block count.** Neither
"keep the guard" nor "drop it" alone works: the guard causes the seed 2/18 freeze, and dropping
it starves a block in progress (the developer's regression). Both cases need the colony to know
whether a block is being dug, and the marks already say so:

- **Pending-block cells** = auto-marked (`MARK_AUTO`), diggable solid cells with grains left and
  **no air neighbour**. A widening mark is always next to air, so it never counts. A block and
  its tunnel are marked whole, ahead of the diggers, so they count until their last row is
  reached. The count comes from the planes, in the same scan as `#countFace` on every topology
  commit. It is derived state: no new hashed word, rebuilt on load, no save, layout or protocol
  change.
- **Every `face > 0` that means "wait for the block"** reads `pending > 0` instead, in three
  places in `#autoMark`:
  1. the missing-kind wait: `missing !== 0 && (pending > 0 || #markBlockAny(...))`;
  2. the capped branch: with `best` at the cap, widen `open` while a block is pending, otherwise
     mark a block beside `best`;
  3. the S8 guard: fall through when the chosen room marks nothing and no block is pending.
- The top test `face >= autoMarkCellsMax` stays on faces: it caps the work on offer, not the wait.

**2. No low-yield rule and no new key.** The sliver faces were a symptom of the wait, not a second
cause. With §19.2.1 the window that finds the QUEEN room boxed in falls through to room 4 (or
marks a new block beside the capped room) in the same window, at up to 4 cells per window. A
yield threshold (marked cells per window under N, or faces near an edge) would add a key and
derived per-window state to fix a case that does not occur once the wait is right. If a probe
after §19.3 still shows 100+ diggers on fewer than 5 faces for a game day or more, with air
growing under 50 cells per game day while the colony is above the comfort ratio, this question
comes back here.

**Confidence:** `des` (a rule, no biology value). Measured as follows:

- **Dig tests** on the patched copy: `dig.test.ts` 25 of 25 pass, including "creates a missing
  BROOD and STORE room" (unchanged, so the block is protected) and the S8 test. The nest, save,
  collapse and aggregate tests (71) pass too.
- **Gate**, `c219251` plus §19.2.1 (`fm nest m2-nest --seeds 20 --days 28 --jobs 4 --gate`, load
  5–12): **passes.**

| Run | F7 median (wide) | F8 median (wide) | F10 median (wide) | F14 | F12 | Seeds 2 / 18 / 20 F8 |
| --- | --- | --- | --- | --- | --- | --- |
| `c219251` (lane) | 1,824 (19/20) | 1,266 (17/20) | 0.676 (17/19) | 5 | pass | 752 / 731 / 823 |
| `c219251` + pending rule | 1,798 (19/20) | **1,304 (19/20)** | **0.722 (19/19)** | 7 | pass, **18/20 (the minimum)** | **1,198 / 1,443 / 1,320** |

  F9, F12b, F13, F15, F16, F10c and SC pass. The only F8 seed under 800 is 17, which dies in
  founding.
- **Margins to watch** (they pass, but thinly):
  - **F12:** buried adults in 2 seeds (seed 1: 2, seed 16: 1), against 0 in all seeds before. More
    digging opens more ceilings. The gate needs 18 of 20, and it has exactly 18.
  - **F14:** median 7 against the target of 5 (band 4–10). The colony now adds blocks it used to
    wait for.
  - **F7:** median 1,798 with four seeds at 1,139–1,418.

  None of the three is a reason to change this rule. If F12 drops to 17 of 20 in the lane's own
  gate, the next look is the ceiling-span test for widening marks (`#overspan` with the rain-wet
  class, §14.1), not the dig pace.
- The census of §18.4 was not rerun on the patched copy. S9 does not touch nursing, but the lane
  reruns it with the gate.

### 19.3 What the sim lane must implement

On `lane/m2-nq` after `c219251`. M2 dig code only, so trail-toy `cfcf824cd9eee1f0`, war-duel
`e7cb84d54d7172a1` and m1-colony seed 3 `f04fd50efbf24d3e` must not move. The `m2-nest` golden
save re-pins (`pnpm golden:update`, reported).

| # | Change | Where | Value or rule | Test |
| --- | --- | --- | --- | --- |
| S9a | Pending-block count | `dig.ts` `#countFace` and a per-row `Int32Array` sized like `#face` | Count `MARK_DIG \| MARK_AUTO` cells that are solid, diggable, have grains and have no 4-neighbour air (the negation of `#airNeighbour`). Reset to 0 for an unfilled row. Derived: no hash, save or protocol change. | Unit: mark a 4 × 4 block with its tunnel beside a room: pending equals the cells not next to air. Dig the tunnel's first cell: pending drops by the cell that became a face. `#markBoundary` marks add nothing. |
| S9b | Waits read pending, not faces | `dig.ts` `#autoMark` | The missing-kind wait, the capped-room branch (`face > 0` → `pending > 0`) and the S8 guard (`face > 0` → `pending > 0`). The `face >= autoMarkCellsMax` early return is unchanged. | The existing test "creates a missing BROOD and STORE room" passes unchanged (this protects the block). The S8 test passes. New unit: a capped BROOD room, a QUEEN room under the cap boxed in by the gap and the ground skin, one widening face on a third room under the cap: the third room gets marks in the same window (with the guard it waits). |
| S9c | Probe | `fm nest` or a tools probe | Seeds 2, 18 and 20: no game day in gd 14–28 with more than 600 guard or wait returns while the colony is above the comfort ratio. | Report it with the gate. |
| — | Unchanged | — | No new key; `autoMarkCellsMaxCount` 48, `autoMarkCellsPerWindowCount` 4, `expandAboveRatio` 0.07, every band | — |

**Acceptance** as §18.4: the census rows, `protSat`, and `fm nest m2-nest --seeds 20 --days 28
--gate` passing.

## 20. Revision 2026-12-11 (the end-of-year sugar crash, the F12 margin, D3 and D4; M2-BAL4)

Three items from the ADR-006 addendum "2026-12-11: M2 exit re-review": deviation D5 (the
end-of-year sugar crash), the F12 risk (exactly 18 of 20, rule 3 of that addendum), and the
follow-ups to D3 (the `protSat` census) and D4 (the S9c probe). All three are decided here; §20.6
lists the work. No source was added, so `bibliography.md` is unchanged.

**How it was measured.** Main `2fe52b9`. Throwaway detached worktrees (deleted afterwards), never
committed:

- a census probe, one sample every 0.5 gd from gd 14 or 20: workers, eggs, larvae, hungry larvae,
  pupae, the sugar store and its target (`TARGET_SUGAR_NG`), both laying-brake inputs (`bS` from
  the store, `bP` from the hungry larvae) and the brake EMA, `protSat`, laying as a share of the
  target, the famine word, the FORAGE, NURSE, DIG and IDLE task counts, the sugar harvested from
  the piles (stock drop plus renewal), eggs laid, eclosions and brood eaten;
- a pile probe: every pile's stock, and every forager pickup at a pile, full loads and partial
  loads apart;
- a collapse probe: every ceiling run that exceeds its span at a trigger, with each cell's
  material, its moisture class at the check, and, for the cells the colony marked, the kind of
  mark (room edge, block, tunnel), the game day it was marked and the class `#planned` gave it
  then; and every burial with its cause, the ant's task and its cell;
- an air probe for S9c: nest air and crowding (entities × `nestAreaPerEntityCm2` over the tagged
  air) once per game day;
- rule variants switched by environment variables, and `fm nest m2-nest --seeds 20 --days 28
  --jobs 4 --gate` on main, on the F12 rule alone and on both rules together.

Host load average 8–26 on 8 cores (other agents were running); a 20-seed gate took 33–37 minutes.
The per-seed values are deterministic; across rule variants a seed can move by ±40 % (§17), so
band counts and medians are compared, not single seeds.

### 20.1 What causes the end-of-year sugar crash (D5)

**It is not the season, the supply or the brake.**

- `m2-nest` has no season: a constant 25 °C and piles that renew at a constant rate. The only
  event after gd 21 is the light rain at gd 25 (0.2 gd, intensity 0.3).
- The three sugar piles renew 46.9 mg per game day each, 140.6 mg in all, and hold at most 93.8 mg.
  At gd 28 **two of the three sugar piles stand full at their cap** in seeds 1 and 4, and one in
  seeds 2 and 7.
- The colony is below the supply plateau when it crashes. Seed 1 has 997 workers at gd 26, about
  85 mg of sugar demand per game day (`fm budget m1-colony`, §16.3), well under 140.6 mg.
- The D2.2 b sugar brake (`bS`, the store against 0.25 × the 2 gd store target) reads 1.00 until
  the store is nearly gone and then cuts laying, as it should when a colony really runs out.
  It responds to the shortage; it does not cause it.

**It is the foragers: they stay on a pile they have stripped.** Seed 1 on main (pile probe;
pickups per half game day, full loads in brackets):

| gd | Workers / foragers | Sugar store | Pile 0 (35 cm east) | Pile 1 (45 cm south) | Pile 2 (47 cm north-west) |
| --- | --- | --- | --- | --- | --- |
| 20 | 384 / 43 | 67 mg | 83.5 mg, 81 (81) | 93.8 mg, 3 | 93.8 mg, 1 |
| 22 | 607 / 85 | 103 mg | 21.6 mg, 159 (159) | 93.8 mg, 3 | 93.8 mg, 3 |
| 23 | 749 / 162 | 101 mg | **0.1 mg**, 168 (114) | 93.3 mg, 5 | 93.8 mg, 8 |
| 25 | 838 / 239 | 74 mg | 0.1 mg, 135 (62) | 93.8 mg, 20 | 93.8 mg, 22 |
| 26 | 997 / 292 | 29 mg | 0.1 mg, 203 (30) | 93.8 mg, 19 | 93.8 mg, 16 |
| 27 | 1,215 / 360 | **0** | 0.0 mg, 221 (23) | 93.8 mg, 26 | 93.8 mg, 30 |
| 28 | 1,535 / 458 | 0 | 0.1 mg, 233 (19) | 93.7 mg, 33 | 93.8 mg, 13 |

1. The colony found pile 0 first and recruited to it. Its harvest passed the pile's renewal at
   about gd 18.5, and the pile was empty at gd 23.
2. An empty pile still renews: 65 µg every 10 ticks, about a fifth of a 300 µg sugar load. A
   forager that arrives takes what is there. `#pickup` (`ants.ts`) counts any amount above 0 as
   a find, and the forager walks home on RETURN_LOAD laying a **full** food trail: the deposit is
   `foodDeposit × quality × fade × need`, and the size of the load does not enter it.
3. So the trail to the dry pile stays the strongest on the surface. From gd 23.5 to 28 it gets
   119–233 pickups per half day, 47 % of them partial at gd 24 and 92 % at gd 28, while the two
   full piles 35–47 cm away get 5–38 visits. The harvest the colony can reach is pile 0's renewal (about
   47 mg a game day) plus a trickle from the others, against a demand that passes 85 mg at gd 26.
4. The store (101 mg at gd 23) runs out in about 3 game days. Then the sugar brake cuts laying to
   2–12 % of the target (10–20 eggs per half day at gd 27.5–28), the larvae are eaten or pupate
   (0 larvae at gd 28), and with nothing to feed the allocation sends the nurses out (0 nurses
   at gd 27.5).

Seed 4 is the same with pile 2 (empty from gd 27, store 0 at gd 28). Seeds 2 and 7 strip one
pile, crash (store 0 at gd 26.5 and gd 25.5), and strip a second pile while the store is empty
(the pile sum is 93.5 mg at gd 28 and 93.3 mg from gd 26).

**`m1-colony` does it too.** The same probe on `m1-colony` seed 1: pile 0 is empty from gd 18,
pile 1 from gd 22, and pile 2 stands full (93.8 mg) until gd 24 while the sugar store is 0 from
gd 22 and the colony is at 1,847–2,494 workers. So the M1 boom and bust of §16.5 is at least
partly this lock-in, not only the supply plateau. That is for the owner (§20.7); M1 data and
hashes do not change here.

**Biology.** *Lasius niger* does choose one source by mass recruitment and can stay on it
(`beckers1990`: a colony keeps exploiting the first source it found even when a richer one is
offered later). But the recruitment signal is set by each forager: trail laying rises with food
quality (`beckers1993`) and with how well the forager fills its crop at the source; foragers that
cannot take their desired load lay less trail (`mailleux2000`, VERIFY, §11.2 item 17). A source
that is used up stops being advertised, its trail evaporates, and the foragers search again. The
game advertises a dry pile at full strength, which no ant does. The crash is a forage-rule
artefact, not a colony that has outgrown its food.

### 20.2 Decision (D5): a forager lays food trail only for a full load

**Rule.** In a scenario of the M2 bundle (the scenarios that load `tuning.climate`), a forager
returning with a load smaller than `forageTrailMinLoadFraction` × a full load of that pile's food
(`loadNg` of the species for the food) lays **no food trail** on the way home. Everything else
stays: she carries the load home, unloads it into the store, the trip counts as a delivery for
the allocation (`afterTrip`), and the home trail, the no-entry rule at an empty pile and the
need weighting are unchanged. Legacy scenarios (trail-toy, war-duel, m1-colony and every other
non-M2 scenario) keep today's rule, so their hashes do not move.

| Key (section `climate`) | Value | Range | Unit | Loader output | Source | conf | verify |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `forageTrailMinLoadFraction` (*new*) | **1.0** | 0.5–1.0 | share of a full load of the pile's food | `forageTrailMinLoadQ8` 256 (`q8`); a load lays trail when `carried × 256 ≥ full × q8` | mailleux2000, beckers1993, derived (variant table below) | `des` | yes |

The validator rejects values outside 0.5–1.0: below 0.5 a stripped pile is advertised again
(variant 0.5 below). The value is the full load because only that variant ended the crash in
both test seeds. A real forager's threshold is her own desired crop volume (`mailleux2000`,
VERIFY); the game's "full load" stands for that desired volume.

**Variants** (seeds 1 and 4, gd 22–28 on the daily samples; "switch" = the first game day a
second sugar pile gets at least 100 pickups):

| Variant | Seed 1: switch, lowest store, store at gd 28 | Seed 4: switch, lowest store, store at gd 28 |
| --- | --- | --- |
| main | never, 0, 0 | never, 0.1 mg, 0.1 mg |
| trail deposit × load share (no key) | gd 27, 35 mg, 47 mg | never, 0, 0 |
| no trail below 0.5 of a load | gd 27, 33 mg, 96 mg | gd 28, 43 mg, 75 mg |
| as 0.5, plus no-entry at a partial pickup | gd 27, 31 mg, 47 mg | never, 0, 0 |
| an ant at an empty pile scouts on instead of going home | never, 0, 0 | never, 0, 0 |
| **no trail below a full load (decided)** | **gd 26, 75 mg, 92 mg** | **gd 27, 46 mg, 71 mg** |
| full load, plus the scout rule | gd 26, 59 mg, 63 mg | gd 27, 46 mg, 65 mg |

- The scout rule alone does nothing: a pile is almost never at exactly 0 when a forager arrives,
  so the partial pickups, not the empty ones, hold the trail. Added to the full-load rule it
  gains nothing either, so it is not part of the decision.
- The switch still takes about 3 game days after the pile empties. That is the lock-in of
  `beckers1990`: a pile that renews 46.9 mg a game day still yields about 150 full loads a day,
  and their trails compete with the scouts' trails to the full piles. It is fast enough that the
  store never empties.

**Census with the decided rule** (seeds 1, 4, 2 and 7; workers / sugar store / `bS` / laying as a
share of the target / nurses / famine):

| Seed | gd 24 | gd 26 | gd 27 | gd 28 |
| --- | --- | --- | --- | --- |
| 1 (main) | 771 / 95 mg / 1.00 / 97 % / 222 / – | 997 / 29 mg / 0.66 / 74 % / 350 / – | 1,215 / 0 / 0.00 / 12 % / 57 / famine | 1,535 / 0 / 0.00 / 2 % / 887 / – |
| 1 (rule) | 772 / 92 mg / 1.00 / 96 % / 71 / – | 992 / 95 mg / 1.00 / 80 % / 290 / famine | 1,185 / 86 mg / 1.00 / 88 % / 269 / – | 1,520 / 92 mg / 1.00 / 78 % / 479 / – |
| 4 (rule) | 621 / 71 mg / 1.00 / 92 % / 59 / – | 936 / 84 mg / 1.00 / 98 % / 326 / – | 1,131 / 48 mg / 0.97 / 96 % / 334 / – | 1,385 / 71 mg / 1.00 / 95 % / 454 / – |
| 2 (rule) | 930 / 103 mg / 1.00 / 100 % / 128 / – | 1,433 / 140 mg / 1.00 / 100 % / 180 / – | 1,791 / 131 mg / 1.00 / 100 % / 191 / – | 2,242 / 103 mg / 1.00 / 100 % / 173 / – |
| 7 (rule) | 1,013 / 112 mg / 1.00 / 58 % / 587 / – | 1,411 / 146 mg / 1.00 / 87 % / 826 / – | 1,515 / 146 mg / 1.00 / 57 % / 526 / – | 1,804 / 116 mg / 1.00 / 78 % / 247 / – |

- **No seed crashes.** The sugar store stays at 46–162 mg and `bS` at 0.97–1.00 at every sample
  in gd 22–28; the nurses stay (173–479 at gd 28).
- Laying below 90 % now has protein causes only, which are not D5: seed 1 is in a prey famine at
  gd 26–26.5 and 27.5 (prey store 4–18 mg and a larva stalled; the famine rule sets the queen's
  fill to 0), and seed 7 has the hungry-larvae brake `bP` at 0.25 at gd 24 and 27. Seed 1's late prey
  store is as low on main (1.6–25 mg at gd 25–28) while two of its three prey piles stand full,
  so it is the prey forage effort, not supply (§20.7).
- **Seed 2 reaches the real plateau.** At 2,242 workers it uses all three piles (138–274 mg
  harvested per game day, drawing down the piles' stocks), and over the last half day its store
  falls at 117 mg per game day. It would run out shortly after gd 28. That is the supply plateau of §16.3 (about
  1,650 workers on 140.6 mg), which only the fastest seeds reach inside the year.

**The laying brake is not changed.** With the forage rule the sugar brake never bites in the
four seeds, so it is not what D5 needs. A brake that reads the store's trend (§16.5) is an M1
model change with its own bands, and a predictive brake for the real plateau belongs with the
season: M3.8 (hibernation) ends the active season and M3.2 (weather) changes the forage, so the
late-year store is a design input for those lanes (§20.7), not a fix here.

**Effect on the year bands** (§20.4): the F7 median is 2,089 with both rules, against 1,798 on
main and 2,006 with the F12 rule alone (the F12 rule moves the founding trajectories, §17), still
in band; F8 rises with the workers, F10 falls a little; F9 and F13–F16 do not move.

### 20.3 Why seeds 1 and 16 bury adults (F12)

**One event per seed, the same one.** The collapse probe over the whole year finds exactly one
ceiling run over its span in each seed, at the same tick: 152,640 (gd 21.20), a rain check of the
gd 21 rain (0.25 gd, intensity 0.7). One cell fell in each.

| Seed | Ceiling row (air row) | Run, x | Cells (kind, marked at) | Planned class at marking / class at the check | Span | Buried |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 (4) | 116–120, 5 cells | 116 block (left of a room, narrowed to 4 wide, gd 21.1); 117–120 its side tunnel (gd 21.1) | WET / WET | 4 (topsoil, wet) | 2 idle workers in the tunnel at x 118 |
| 16 | 5 (6) | 109–113, 5 cells | 109 block (left, 4 wide, gd 21.0); 110–112 its side tunnel; 113 the room's own edge cell (gd 19.1) | WET / WET | 4 | 1 digger in the tunnel at x 111 |

- **The rain-wet class of §14.1 is right.** Every cell was planned WET when it was marked and
  was WET at the check; the tunnel was even shortened to the wet span (seed 1: 4 cells), as
  §15.3 R1 asks.
- **The miss is the order of digging.** `#overspan(…, aboveMarked = true)` checks the side
  tunnel's ceiling run and stops it at the first block cell, because the block cell above that one
  is marked and will be open when the block is done. In the finished block that is true. But the
  diggers reach the block through the tunnel, which meets it at its middle row (`ty = by + bh/2`).
  The first block cell they open is the one at the tunnel's end, and the block cell above it is
  still solid until the next dig. For the dig time of that one cell the tunnel row's ceiling run
  is the tunnel plus any open room-edge cells **plus one**: 5 against a span of 4. A rain check in
  that window drops the middle cell, and the debris lands in the tunnel, on whoever stands there.
- **The overshoot is at most one cell.** A digger standing in the new block cell takes the marked
  neighbours in the order N, W, E, S (`#arrive`), so her next cell is the one above, which opens the
  ceiling and splits the run.
- **Why it appeared with S9.** Both blocks were marked during the rain, a few hundredths of a game
  day before the check. The pending-block rule of §19.2 lets the colony add the blocks it used to
  wait for (F14 5 → 7), and every side block in the wet layer opens this window once. Before S9
  F12 was 20 of 20 in every run.

**Decision (no new key, no band change): count the first block cell in the tunnel's run.**

1. In `#overspan` with `aboveMarked`, a cell whose upper neighbour is marked for digging is
   counted in the run (its ceiling span included) and then ends it, instead of ending the run
   before it.
2. In `#markBlock`, the side tunnel is shortened to the planned span minus one:
   `gapSide = min(gap, max(1, cap − 1))`, so that a tunnel that fits leaves room for that cell.

A side tunnel whose ceiling is wet topsoil (span 4) is therefore at most 3 cells, or less when the
room's own edge cells continue the run; where that does not fit, `#markBlock` tries its next shift
or direction, as it does today. Moist topsoil (span 8) keeps the full 6-cell tunnel. The rain is
not given a role: colonies do not stop digging in rain in this model (§14.1 marks for the rain
class whatever the weather), and the rule is right in any weather.

**Measured** (the rule alone, `fm nest m2-nest --seeds 20 --days 28 --gate`): §20.4.

### 20.4 The 20-seed gate

`fm nest m2-nest --seeds 20 --days 28 --jobs 4 --gate`, F7 to F16 as medians with the seeds in the
wide band, F12 per seed:

| Band | main `2fe52b9` | F12 rule (S10c, S10d) | both rules (S10a–S10d) |
| --- | --- | --- | --- |
| F7 workers (1,300–2,300; wide 800–3,000) | 1,798 (19/20) | 2,006 (19/20) | 2,089 (19/20) |
| F8 air (1,000–2,500; wide 800–3,500) | 1,304 (19/20) | 1,335 (19/20) | 1,453 (19/20) |
| F9 deepest (25–70; wide 15–100) | 46 (19/20) | 49 (19/20) | 49 (19/20) |
| F10 mound per worker (0.5–1.1; wide 0.4–1.5) | 0.722 (19/19) | 0.693 (19/19) | 0.677 (19/19) |
| F13 brood in flooded rooms | 0 (19/20) | 0 (20/20) | 0 (20/20) |
| F14 rooms (4–10; wide 3–15) | 7 (19/20) | 7 (19/20) | 7 (19/20) |
| F15 CO₂ index | 54 (20/20) | 55 (20/20) | 58 (20/20) |
| F16 disease share | 0 (20/20) | 0 (20/20) | 0 (20/20) |
| **F12** (0 in 18 of 20, ≤ 5 each) | **0 in 18/20, worst 2** | **0 in 20/20, worst 0** | **0 in 20/20, worst 0** |
| F12b, F10c, SC | pass (19/20 alive; 3 seeds equal) | pass | pass |
| Wall time, load | 34 min, 8–26 | 33 min, 8–26 | 37 min, 9–24 |

Per seed (F7 workers / F8 air / cells fallen in the year / adults buried; seed 17 dies in founding
in every run):

| Seed | main | F12 rule | both rules |
| --- | --- | --- | --- |
| 1 | 1,535 / 1,445 / 1 / **2** | 2,006 / 1,337 / 0 / 0 | 2,128 / 1,442 / 0 / 0 |
| 2 | 2,191 / 1,198 / 0 / 0 | 1,704 / 1,335 / 0 / 0 | 1,621 / 1,254 / 0 / 0 |
| 3 | 1,798 / 1,284 / 0 / 0 | 2,167 / 1,603 / 0 / 0 | 2,526 / 1,604 / 0 / 0 |
| 4 | 1,380 / 997 / 0 / 0 | 1,380 / 997 / 0 / 0 | 1,385 / 997 / 0 / 0 |
| 5 | 1,155 / 1,304 / 0 / 0 | 1,764 / 1,501 / 0 / 0 | 1,819 / 1,602 / 0 / 0 |
| 6 | 1,633 / 1,195 / 0 / 0 | 1,601 / 1,130 / 0 / 0 | 1,650 / 1,494 / 0 / 0 |
| 7 | 1,875 / 1,195 / 1 / 0 | 2,082 / 1,469 / 0 / 0 | 2,089 / 1,370 / 0 / 0 |
| 8 | 1,986 / 1,263 / 0 / 0 | 2,021 / 1,273 / 0 / 0 | 2,175 / 1,290 / 0 / 0 |
| 9 | 1,139 / 999 / 0 / 0 | 1,758 / 1,067 / 0 / 0 | 2,066 / 1,055 / 0 / 0 |
| 10 | 1,636 / 1,338 / 0 / 0 | 1,516 / 950 / 0 / 0 | 1,521 / 957 / 0 / 0 |
| 11 | 2,025 / 1,345 / 0 / 0 | 2,082 / 1,450 / 0 / 0 | 2,423 / 1,453 / 0 / 0 |
| 12 | 1,418 / 1,443 / 0 / 0 | 1,926 / 1,334 / 0 / 0 | 2,233 / 1,525 / 0 / 0 |
| 13 | 2,106 / 1,231 / 0 / 0 | 2,041 / 1,217 / 0 / 0 | 2,067 / 1,205 / 0 / 0 |
| 14 | 1,989 / 1,765 / 0 / 0 | 1,933 / 1,795 / 0 / 0 | 1,975 / 2,218 / 0 / 0 |
| 15 | 1,151 / 820 / 0 / 0 | 1,151 / 820 / 0 / 0 | 1,155 / 817 / 0 / 0 |
| 16 | 2,264 / 1,331 / 1 / **1** | 2,026 / 1,417 / 0 / 0 | 2,275 / 1,550 / 0 / 0 |
| 17 | 0 / 16 / 0 / 0 | 0 / 16 / 0 / 0 | 0 / 16 / 0 / 0 |
| 18 | 2,302 / 1,443 / 0 / 0 | 2,150 / 1,370 / 0 / 0 | 2,795 / 1,510 / 0 / 0 |
| 19 | 1,870 / 1,500 / 3 / 0 | 2,363 / 1,635 / 0 / 0 | 2,317 / 1,812 / 0 / 0 |
| 20 | 1,798 / 1,320 / 0 / 0 | 2,029 / 1,330 / 0 / 0 | 2,827 / 1,582 / 0 / 0 |

- **F12 gains its margin.** With the F12 rule no cell falls in any seed of either run (main: 6
  cells in 4 seeds), so F12 is 20 of 20 in both. The risk of the exit re-review (18 of 20 passing
  a fresh draw with probability about 0.68) no longer applies to this failure class; a lane that
  moves the hashes now has two seeds of slack before rule 2 (40 seeds) is needed.
- **F7 rises** from 1,798 to 2,089 with both rules (2,006 with the F12 rule alone, which only
  reshuffles the trajectories); the forage rule adds the last game days of breeding that the crash
  used to cut. It stays in band (1,300–2,300) with 19 of 20 in the wide band; the two
  highest seeds (2,795 and 2,827) are under the wide edge of 3,000. The margin to the band top is
  now about 10 %. If a later lane lifts the median past 2,300, the lever is the supply row of the
  §16.3 table (piles × 0.8), not the egg rule; this file does not change F7 now, because the
  colony at gd 28 is where §16.3 put it (at or just past the supply plateau).
- F8 rises with the workers (1,304 → 1,453); F10 falls a little (0.722 → 0.677); every other band
  is unchanged within seed noise. Seeds 4 and 15 build no side block in the wet layer, and their
  values do not move with the F12 rule.

### 20.5 D3 and D4 after the fix

**D3: rerun the census of §18.4 on the sim lane's branch, after S10a–S10d (§20.6).** Seeds 1 and
4 of `m2-nest`, one sample per game day at gd 22–28 (tick `gd × 7200`), with these columns per
sample: nurses, nurses in GO to the queen, `protSatQ16`, `brakeQ16`, `famine`, the prey store,
`layRateQ24 / targetRateQ24`, and the game day the last famine ended. The acceptance is that of
§18.4 (at most 25 % of the nurses in GO to her where there are 50 nurses or more; `protSat` ≥ 0.85
where the brake is ≥ 0.9 and the colony is not in famine), with one clarification:

- **"Not in famine" includes the satiety window after a famine** (`queenLayingSatietyWindowGameDays`,
  0.5 gd). `protSat` is an EMA over that window, and in famine her fill is 0 by the M1 rule (the
  larvae come first), so a sample within 0.5 gd after the famine ends still reads the famine. This
  is the reading of "outside famine" for an EMA, not a looser band; the architect confirms it in
  the D3 addendum.

Measured on the patched copy (samples every 0.5 gd; `protSat` / brake / famine):

| Seed | gd 24 | gd 25 | gd 26 | gd 27 | gd 28 |
| --- | --- | --- | --- | --- | --- |
| 1, main | 1.00 / 0.97 / – | 1.00 / 0.99 / – | **0.81 / 0.91 / –** (the D3 sample) | 0.62 / 0.19 / famine | 0.73 / 0.03 / – |
| 1, rule | 1.00 / 0.96 / – | 1.00 / 0.99 / – | 0.81 / 0.99 / **famine** | 0.90 / 0.97 / – | 0.83 / 0.94 / – (famine at gd 27.5) |
| 4, rule | 0.94 / 0.97 / – | 0.99 / 0.96 / – | 1.00 / 0.98 / – | 1.00 / 0.96 / – | 1.00 / 0.95 / – |

- **The crash is gone and the gd-26 sample is a prey famine.** Seed 1 reads 0.81 at gd 26 on main
  and with the rule. On main it was outside famine with the sugar brake falling; with the rule the
  brake is 0.99 and the colony is in a prey famine (prey store 3.7 mg, a larva stalled), so the
  sample is not judged. The famine sets her fill to 0 whoever the nurses pick, so this is not
  evidence against the queen's nurse selection (S7). **S7 is not re-opened on this sample.**
- Seed 1 gd 28 (0.83) is the EMA tail of the famine at gd 27.5: it fails a plain reading of "not
  in famine" and passes with the clarification above. Seed 4 passes at every judged sample
  (0.94–1.00; gd 23.5 is in famine).
- The census must be rerun on the lane's branch, because S10c and S10d also move the seeds. If a
  judged sample (brake ≥ 0.9, no famine in the 0.5 gd before it) reads below 0.85, S7 is re-opened
  as the D3 condition says.
- Seed 1's prey famines at gd 26–28 (prey store 2–18 mg while two of three prey piles are full)
  are a protein-forage question for the next balance look (§20.7), not part of D3.

**D4: S9c restated as air growth while crowded.** The intent of S9c is "no S8/S9 stall": a
crowded colony whose nest stops growing for days. The raw count of wait returns does not measure
that (seeds 2, 18 and 20 had up to 720 a day while their air grew 17–110 cells, D4). The stall of §19.1 grew
the air by 17–21 cells a game day for five days (gd 20–24, 637 → 725 cells): 67 cells over the
four days gd 21–24.

| # | Probe (replaces S9c of §19.3) | Expected | Why this number |
| --- | --- | --- | --- |
| S9c′ (A4 in `fm nest`) | Per seed: the smallest air growth (cells below the ground line, `airStats`) over 4 consecutive game days in gd 14–28 on which the colony is above the comfort ratio (entities × `nestAreaPerEntityCm2` over the tagged air > `expandAboveRatio`) at every sample of every day (samples every 72 ticks); `n/a` when no such 4-day window exists. Report the value per seed and the median, with the gate. | ≥ 100 cells (25 a game day) in every living seed | The §19.1 stall gives 67, a healthy nest 124–300 (table). A few slow days are normal (a block dug through a single tunnel face grows 17–30 cells a day with about 40 diggers; seed 18 on main has three in a row and still makes 151); the stall is slow day after day with 100+ diggers. |

Measured on seeds 2, 18 and 20 (air growth per game day while crowded, and the smallest 4-day
window; "rules" = S10a–S10d together):

| Seed | main: slow days (< 30 cells, crowded) | main: smallest 4-day growth | rules: slow days | rules: smallest 4-day growth |
| --- | --- | --- | --- | --- |
| 2 | none | 277 (gd 25–28) | gd 23 (18) | 245 (gd 22–25) |
| 18 | gd 20–22 (23, 17, 25; 37–51 diggers) | 151 (gd 20–23) | gd 21–22 (26, 21) | 124 (gd 20–23) |
| 20 | gd 23 (20), gd 26 (27) | 234 (gd 23–26) | none | 300 (gd 21–24) |

Seed 18 shows the slow block days that D4 accepted, and it passes. A4 is report-only like A1–A3.
If a seed falls under 100, run the §19 counters on it before touching a key: a stall shows as 100+
diggers on fewer than 5 faces (§19.2 item 2).

### 20.6 What the sim lane must implement

One lane, M2 code and data only. S10a touches the surface forage branch of `ants.ts`, which
S-TER and M3-SPEED also touch, and S10b the `tuning.json` schema, which D-ENV edits now (ADR-006
addendum "2026-12-11", lane order); the architect places the lane. Trail-toy `cfcf824cd9eee1f0`, war-duel `e7cb84d54d7172a1` and m1-colony seed 3
`f04fd50efbf24d3e` must not move; the `m2-nest` golden save re-pins (`pnpm golden:update`,
reported). Rule 1 of the F12 risk applies: the lane reports `fm nest m2-nest --seeds 20 --days 28
--gate` with F12 per seed.

| # | Change | Where | Value or rule | Test |
| --- | --- | --- | --- | --- |
| S10a | Full-load food trail | `ants.ts`, the RETURN_LOAD food-trail deposit | In an M2-bundle scenario: when `carriedAmount × 256 < loadNg[species][pileFood] × forageTrailMinLoadQ8`, the food-trail deposit of that step is 0. The load, the unload, `afterTrip`, the home trail, the empty-pile no-entry and the need weighting are unchanged. Legacy scenarios: `forageTrailMinLoadQ8` = 0 (rule off), so their bytes and hashes do not change. No new hashed state (the load is already a column). | Unit: a forager returning with a full load deposits as today; with 0.99 of a load she deposits 0 (M2 scenario); the same 0.99 load in a living legacy scenario deposits as today. Probe: seeds 1 and 4, a second sugar pile at ≥ 100 pickups per game day by gd 27, sugar store > 0 at every census sample gd 22–28. |
| S10b | Key | `tuning.json` `climate`, schema, validator, `nest-tuning.ts` | `forageTrailMinLoadFraction` 1.0 (0.5–1.0) → `forageTrailMinLoadQ8` 256; sources `mailleux2000`, `beckers1993`; verify true. M2-only section. | Loader test for the conversion and both rejections (0.49, 1.01). |
| S10c | First block cell in the tunnel run | `dig.ts` `#overspan` | With `aboveMarked`, a cell whose upper neighbour carries `MARK_DIG` is counted in the run (and its planned span taken) and then ends it. | Unit: a 4-cell side tunnel in wet topsoil whose end meets a block cell with a marked cell above: overspan is true (run 5 > 4); with a 3-cell tunnel it is false. |
| S10d | Side tunnel one short of the span | `dig.ts` `#markBlock` | `gapSide = min(gap, max(1, cap − 1))`. | `dig.test.ts` "a sand pocket in the ceiling of the side tunnel": the expected tunnel becomes 2 (span 3 − 1), not 3; the other dig tests unchanged. New: on a section dug out with side blocks in the wet layer, a rain check while the first block cell is open drops nothing. |
| S10e | A4, air growth while crowded | `fm nest` (`nest-year.ts`), advisory | §20.5 S9c′: per seed the smallest 4-day air growth on fully crowded days in gd 14–28, printed with A1–A3, expected ≥ 100. Replaces S9c of §19.3. | Unit on `buildYearReport` with a hand-made series: a 4-day window of 67 cells reports 67; a seed never crowded for 4 days reports `n/a`. |
| — | Unchanged | — | The D2.2 b brake and its keys, `autoMarkCellsMaxCount` 48, `expandAboveRatio` 0.07, every F band | — |

**Acceptance:**

- `fm nest m2-nest --seeds 20 --days 28 --gate` passes, with F12 at 19 or 20 of 20 (this file
  measured 20 of 20 with S10a–S10d, §20.4). If F12 reads 18 of 20 or less, rule 2 of the F12 risk applies (40
  seeds) and the lane reports which run fell, with the collapse probe of §20.3.
- The D3 census of §20.5 on the lane's branch.
- A4 ≥ 100 in every living seed, or the §19 counters on the seed that falls under it.

### 20.7 For the owner and the architect (not for this lane)

- **`m1-colony` locks onto stripped piles too** (§20.1). The M1 boom and bust that §16.5 gave to
  the supply plateau is at least partly the same forage artefact: `m1-colony` seed 1 has a full
  sugar pile from gd 22 to 24 while its store is empty. Applying S10a to M1 would move M1 hashes
  and bands (B10 and the war duel's forage), so it needs an owner decision and an M1 re-balance.
  The M2 rule is written so that the M1 switch is one loader value.
- **The late-year protein question.** Seed 1 enters prey famines at gd 26–28 with two of three
  prey piles full, on main and with the rule. The prey need stimulus (`preyNeedQ8`) and the
  prey trail weight decide how many foragers go to prey; this is the next balance look for the
  late-year colony, after S10.
- **The real plateau and the season.** Seeds above about 1,800 workers at gd 28 (seed 2: 2,242)
  reach the supply plateau inside the year and would run their store down after gd 28. M3.8
  (hibernation) and M3.2 (weather) should take the late-year store and its trend as a design
  input: a colony entering winter with an emptying store is the case the overwintering rules must
  handle, and the laying brake that reads the store's trend (§16.5) is the candidate there.
