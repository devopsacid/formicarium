# Environment numbers: garden, forest floor, dry steppe and town (ENV-D)

- Status: Draft for ADR-012 (terrain, environments and the 3D view; written in parallel by the
  architect) and for the biome data files of ADR-009 §5.1. Owner: game-designer.
- Date: 2026-12-10
- Read with: `docs/spec.md` §3, §6, §7, §9; `docs/adr/001-time-scales.md` with its addenda;
  `docs/adr/005-data-schema-and-units.md` §3 (suffixes); `docs/adr/006-layers-underground-navigation.md`
  §3 (materials, ids 9–15 reserved); `docs/adr/009-species-and-biomes.md` §5 and its addendum;
  `docs/design/m2-nest-numbers.md` (cited as N2§x; soil, water and climate rules this file
  extends); `docs/design/species-messor-structor.md` (M§x); `docs/design/species-linepithema-humile.md`
  (L§x); `docs/design/species-research.md` (R§x); `docs/design/ux-direction.md` §8.2 (palette P2);
  `docs/design/bibliography.md`.
- Consumers: ADR-012 (mechanics and engine limits), the biome files `biomes/<id>.json` (D1 in
  ADR-009, or the ADR-012 lane), `materials.json` (four new rows, §2.3), M3.1 clock and environment,
  M3.2 weather, M3.3 map generator, M3.10 overlays and art, the illustrator (art notes per
  environment), the client lane (i18n, §8).
- **No data JSON is changed by this file.** §9 maps every row to an existing key or names the new
  key it needs.

## 0. How to read this file

**Columns** are those of N2§0 and the M1 file: `id` (camelCase with unit suffix), `value`,
`range`, `unit`, `source`, `conf`, `verify`, `note`. Suffixes are ADR-005 §3 plus those N2§0 adds
(`Cm2`, `PerGameHour`, `Q16`). New here: `PerSquareMetreCount` (as the existing
`stones.perSquareMetreCount`), `Hours` (clock hours of the game day, 1 hour = 300 ticks),
`GameDay` (a day index in the 28-day year, 0 = first day of spring).

**Confidence codes.** As N2§0: `sp` measured for the species named in the row, `rel` a related
species or the same habitat measured for other ants, `gen` general climate, soil-physics or
ecology literature, `des` design estimate with the reasoning in the note. `verify: yes` puts the
row on the review list (§10.2).

**Web access was available** for this file (2026-12-10). Every source key resolves in
`bibliography.md`; the new entries are in its section "Entries added by the environments lane".
Climate normals come from the station tables that Wikipedia reproduces from the national weather
services (Slovak SHMÚ via `enwiki2026f`, Spanish AEMET and the Catalan SMC via `enwiki2026e`);
these are measured values, so the climate rows are `gen` and `verify: no` unless a design step is
applied to them. Where a value was not found it is `des` and says so.

### 0.1 Time classes for environment values (ADR-001; N2§0.1)

| Quantity | Class | Conversion |
| --- | --- | --- |
| Daily temperature curve, day length, light, rain shower length, puddle drying | diel | a real hour of weather is a game hour (300 ticks); not converted |
| Season curve, rain days per year, seed fall season, flowering | calendar | one real year maps onto the 28-day game year; **a real calendar day of the year maps to game day `d = doy × 28 / 365`**; a count of days per real year becomes `count × 28 / 365` per game year |
| Rain per day of rain, rain intensity | diel (per event) | intensity of one event is the real daily amount, not scaled |
| Food renewal, honeydew, seed production | daily rate (energy) | per real day = per game day (ADR-001 ×120 rule); the pile rules are game-unit design values |
| Population growth of prey and aphids | life history | ADR-001 point 6 (M3.6) |

**Calendar.** The clock starts the year with spring (`clock.season.0`). This file uses the
meteorological seasons, so game day 0 is 1 March, and each month is 28/12 = 2.33 game days:

| Month | Game days | Season |
| --- | --- | --- |
| Mar, Apr, May | 0–2.33, 2.33–4.67, 4.67–7 | spring |
| Jun, Jul, Aug | 7–9.33, 9.33–11.67, 11.67–14 | summer |
| Sep, Oct, Nov | 14–16.33, 16.33–18.67, 18.67–21 | autumn |
| Dec, Jan, Feb | 21–23.33, 23.33–25.67, 25.67–28 | winter |

### 0.2 Engine limits checked or assumed

ADR-012 was not on main when this file was written. The rows below assume the owner's stated
model (a 2.5D layered grid: a surface height map with features, plus nest side-sections; the 3D
view only draws it) and the limits already fixed elsewhere. Every place where a value depends on
an ADR-012 choice is listed in §10.1.

| Limit | Where | Consequence here |
| --- | --- | --- |
| World size: today 600 × 600 cm; generic log bound 4,096 cm (pu) | ADR-009 §5.1, §7.3 | Garden and town stay 600 × 600; forest and steppe ask for 1,000 × 1,000 (§3.1, §4.1), inside the bound. Cost of the larger fields (2 cm field cells: 4.0 × the cells of 600 × 600 at 1,200; 2.8 × at 1,000) is for the architect (Q2). |
| Section ≤ 512 × 200 cm plus 32 headroom rows above ground | ADR-006 §3.3, N2§0.3 | A wood-ant mound taller than 30 cm does not fit. The forest mound is capped at 30 cm in the section (§3.6) unless ADR-012 raises the headroom (Q4). |
| Materials: ids 0–8 fixed, 9–15 reserved | ADR-006 §3.1 | Four new materials proposed: 9 THATCH, 10 LOESS, 11 GRAVEL, 12 PAVING (§2.3). PAVING can fall back to STONE if the architect prefers no new id. |
| Climate values are Q8; the depth curve is a Q16 table; no `exp` at run time | N2§0.3, ADR-002 §4 | All curves here are tables or sums of table lookups (12 monthly values, the existing depth curve). |
| ≤ 16 nest rows, ≤ 4 entrances per nest | ADR-006, A9§3.1 | The town supercolony keeps L§'s 12 nests. |
| One colour per map meaning (palette P2) | ux-direction §8.2 | Terrain and water must avoid the reserved hues: sugar sky blue `#56b4e9`, prey vermillion `#d55e00`, trail yellow `#f0e442`, home bluish green `#009e73`, no-entry pink `#cc79a7`, colony amber `#c27a00` and blue `#2a7fc0` (§1.6). |

### 0.3 Brief and earlier documents: what this file corrects or questions

| # | Where | Says | This file recommends | Why |
| --- | --- | --- | --- | --- |
| E1 | brief, environment 3 | "Dry steppe/desert (*Messor structor*)" | **Dry steppe** (Pannonian loess and sand grassland). Keep "desert" for `arid_saltpan` (*Cataglyphis*, ADR-009 O3). | *M. structor* s. str. is recorded from Austria, Czechia and Hungary (`steiner2018`), at its northern limit in Lower Austria (R§2.1): warm dry grassland and vineyards, not desert. A desert biome for it would contradict the field guide. |
| E2 | brief, environment 2 | "*Formica rufa*/*polyctena* group" | Build the forest for the group, play it as ***Formica polyctena*** first | Continental *F. rufa* is single-queen and founds by temporary social parasitism of *Serviformica* (`seifert2021`, `bwars2026d`), which needs a host species on the map. *F. polyctena* is polygynous and polydomous (`seifert2021`) and reuses the polygyny, polydomy and budding code of ADR-009 §3. Neither species has a numbers file yet (Q6). |
| E3 | brief, environment 4 | "Urban/indoor (*Linepithema humile*)" | A **Mediterranean town** courtyard with a house (Barcelona normals), not a Central European town | The Argentine ant's European supercolonies are in southern Europe (`giraud2002`); the sourced brood optimum is 26 °C (`abril2010`). Central European outdoor winters would make the species' outdoor play implausible (no source for its frost limit was found; `verify`). |
| E4 | ADR-009 §5.1 | `garden_warm` as the *Linepithema* biome | `town` (this file) replaces `garden_warm`; `garden_warm` stays only if the owner wants an outdoor-only variant | One warm biome is enough; the town carries the paving, walls and kitchen the species needs (Q7). |
| E5 | N2§2.2 | M2 test schedule: 6 rain events per game year | M3 weather: **10 rain days per game year** in the garden, most of them light (§1.4) | The Bratislava normals give 136 days with ≥ 1 mm per real year (`enwiki2026f`): 136 × 28/365 = 10.4. The M2 schedule stays as a test fixture (the M2-BAL2 run grew 1,388–3,112 workers by game day 28 in 20 seeds under it, N2§16.3), and the M3 intensity mix (mean 0.25) is gentler than the M2 schedule (mean 0.58). |
| E6 | N2§5.1 `deepCoolingC` 8 | constant offset `Tdeep = Tsurf − 8` | In M3 replace by the annual mean soil temperature plus the damped annual wave (§1.3) | The deep soil follows the year, not the afternoon. |

---

## 1. Shared model: what every environment record holds

### 1.1 Environment record (proposed extension of ADR-009 §5.1)

ADR-009 §5.1 already gives a biome file with `worldWidthCm`, `worldHeightCm`, `entrance`,
`pileRules`, `regions`, `environment` (`temperatureC`, `dayAmplitudeC`, `dayPeakHour`,
`nightFraction`, `seasonAmplitudeC`, `humidityFraction`) and `soil`. This file fills those keys
and proposes these additions (all new keys listed again in §9):

| Block | New keys | Why |
| --- | --- | --- |
| `climate` (M3.1) | `monthlyAirHighC[12]`, `monthlyAirLowC[12]`, `monthlyHumidityFraction[12]` (March first), `airOffsetC`, `dayPeakHour`, `dayLengthSummerHours`, `dayLengthWinterHours`, `soilAnnualOffsetC` | A sinusoid fits both stations (§1.2), but a 12-entry table is as cheap, exact and lets later biomes (rainforest wet season) differ. `airOffsetC` moves a station to the site (altitude). |
| `microclimate` | `sunOffsetC`, `canopyCoverFraction`, `canopyHighDampingC`, `canopyLowLiftC`, `surfaces[]` (per surface kind: `overAirMaxC`) | Where the ants are: sun, shade and the surface type change the afternoon peak by tens of degrees (§1.3). |
| `weather` (M3.2) | `rainDaysPerYearCount`, `rainIntensityMeanFraction`, `heavyRainPerYearCount`, `rainInterceptionFraction`, `runoffToJointsRatio`, `drySpellPerYearCount`, `drySpellGameDays`, `frostDaysPerYearCount` | Rain frequency and strength differ more between the four environments than temperature does. |
| `terrain` (ADR-012) | `relief { amplitudeCm, wavelengthCm, terraceStepCm }`, `features[]` `{ kind, perSquareMetreCount, sizeMinCm, sizeMaxCm, heightMinCm, heightMaxCm, region }`, `litterDepthMinCm`, `litterDepthMaxCm`, `vegetationHeightCm`, `bareGroundFraction`, `puddleDepressionsCount` | The height map and the objects on it (§1.5). |
| `soil` (exists, N2§2.3) | values per environment; new material ids 9–12 (§2.3) | Bands, stones, roots, groundwater, moisture. |
| `tuningOverrides` | per-biome values for keys that are global in `tuning.json` today: `water.rainGroundwaterRiseCm`, `collapse.rainWetDepthCm`, `climate.moundBonusC` | These depend on the soil and the nest form. The alternative is to move them into the biome file (Q3). |

### 1.2 Station climates used

Two stations carry the four environments. Each value below is a 1991–2020 (Bratislava) or
1987–2010 / AEMET (Barcelona) normal; the rows are measured, so `gen`, `verify: no`.

**Bratislava airport, 133 m, Pannonian lowland** (`enwiki2026f`, SHMÚ normals 1991–2020). Used by
the garden, the forest (with an altitude and canopy offset) and the steppe (with surface offsets).

| Month | Game days | High °C | Low °C | Mean °C | Rain days ≥ 1 mm | Rain chance per game day | Precipitation mm | RH % | Sun h per day |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Mar | 0–2.33 | 11.1 | 1.7 | 6.4 | 11.7 | 0.38 | 36.8 | 67.5 | 5.0 |
| Apr | 2.33–4.67 | 17.5 | 5.7 | 11.6 | 9.2 | 0.31 | 35.9 | 61.0 | 7.3 |
| May | 4.67–7 | 21.7 | 10.6 | 16.1 | 11.3 | 0.36 | 58.6 | 62.8 | 8.3 |
| Jun | 7–9.33 | 25.6 | 14.2 | 19.9 | 10.9 | 0.36 | 59.2 | 62.0 | 9.0 |
| Jul | 9.33–11.67 | 28.0 | 16.2 | 22.1 | 11.5 | 0.37 | 61.8 | 60.5 | 9.2 |
| Aug | 11.67–14 | 27.9 | 15.9 | 21.9 | 10.0 | 0.32 | 60.5 | 62.3 | 8.8 |
| Sep | 14–16.33 | 21.9 | 11.2 | 16.5 | 9.6 | 0.32 | 58.6 | 69.2 | 6.5 |
| Oct | 16.33–18.67 | 15.6 | 6.3 | 10.9 | 11.2 | 0.36 | 43.6 | 76.8 | 4.3 |
| Nov | 18.67–21 | 9.3 | 2.6 | 6.0 | 12.5 | 0.42 | 46.2 | 81.9 | 2.3 |
| Dec | 21–23.33 | 3.7 | −1.5 | 1.1 | 13.6 | 0.44 | 42.7 | 83.2 | 1.7 |
| Jan | 23.33–25.67 | 3.1 | −2.8 | 0.2 | 13.2 | 0.43 | 37.4 | 80.9 | 2.1 |
| Feb | 25.67–28 | 5.8 | −1.7 | 2.0 | 11.4 | 0.41 | 32.9 | 74.7 | 3.5 |
| Year | 0–28 | 15.9 | 6.5 | 11.2 | 136.1 | 0.37 (10.4 per game year) | 574 | 70.2 | 5.7 |

Fitted sinusoid (for `seasonAmplitudeC`): annual mean 11.2 °C, amplitude 11.0 °C, warmest about
20 July = game day 10.8, coldest about 15 January = game day 24.5. Half the daily range
(`dayAmplitudeC`): 5.5–6.0 °C from April to September, 2.6–3.8 °C in winter.

**Barcelona city, Can Bruixa** (`enwiki2026e`: temperatures and precipitation SMC 1987–2010; rain
days ≥ 1 mm and humidity AEMET). Used by the town.

| Month | Game days | High °C | Low °C | Mean °C | Rain days ≥ 1 mm | Rain chance per game day | Precipitation mm | RH % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Mar | 0–2.33 | 17.4 | 10.9 | 14.2 | 5 | 0.16 | 33.0 | 71 |
| Apr | 2.33–4.67 | 19.1 | 12.5 | 15.8 | 5 | 0.17 | 47.7 | 71 |
| May | 4.67–7 | 22.5 | 16.1 | 19.3 | 5 | 0.16 | 47.4 | 73 |
| Jun | 7–9.33 | 26.1 | 19.8 | 23.0 | 4 | 0.13 | 32.5 | 72 |
| Jul | 9.33–11.67 | 28.6 | 22.7 | 25.7 | 2 | 0.06 | 25.1 | 69 |
| Aug | 11.67–14 | 29.1 | 23.1 | 26.1 | 4 | 0.13 | 40.8 | 72 |
| Sep | 14–16.33 | 26.0 | 20.0 | 23.0 | 5 | 0.17 | 81.9 | 73 |
| Oct | 16.33–18.67 | 22.5 | 16.5 | 19.5 | 6 | 0.19 | 96.5 | 75 |
| Nov | 18.67–21 | 17.9 | 11.9 | 14.9 | 5 | 0.17 | 45.1 | 74 |
| Dec | 21–23.33 | 15.1 | 9.5 | 12.3 | 5 | 0.16 | 46.8 | 73 |
| Jan | 23.33–25.67 | 14.8 | 8.8 | 11.8 | 5 | 0.16 | 43.7 | 73 |
| Feb | 25.67–28 | 15.6 | 9.3 | 12.5 | 4 | 0.14 | 31.4 | 71 |
| Year | 0–28 | 21.2 | 15.1 | 18.2 | 55 | 0.15 (4.2 per game year) | 572 | 72 |

Fitted sinusoid: mean 18.2 °C, amplitude 7.2 °C, warmest early August (game day 11.9), coldest
mid-January. `dayAmplitudeC` 2.8–3.3 °C all year (the sea damps the day). The city station already
contains the urban heat island (the city is up to 2 °C warmer than the airport, `enwiki2026e`),
so the town adds no further heat-island offset.

### 1.3 Temperature at the ant: air, surface, soil

The sim needs three temperatures: the air the foragers walk in, the ground surface (activity
and heat death on hot ground, spec §3), and each nest room (N2§5.1). The proposed M3 model:

```
Tair(t)     = station table at the game day, interpolated, + airOffsetC + canopy term
              (daily curve: low at dawn, high at dayPeakHour, a half-cosine between them)
Tsurface(t) = Tair(t) + insolation(t) × overAirMaxC[surface]
              insolation(t) = 0..1 sun height factor × (1 − cloud during rain) × (1 − shade)
Tdeep(t)    = Tannual + soilAnnualOffsetC + annual wave damped and delayed by depth (annual damping depth 220 cm, N2§5.1)
Troom       = Tsurface + (Tdeep − Tsurface) × depthCurveQ16[depth] / 65536 + moundBonus + stoneBonus   (N2§5.1, unchanged)
```

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dayPeakHour` (air) | 15 | 14–16 | clock hour | campbell1998 | gen | no | The daily air maximum lags solar noon by two to three hours; the ground surface peaks near 13:00. Same in all four environments. |
| `surfacePeakHour` | 13 | 12–14 | clock hour | campbell1998 | gen | no | New key (surface curve). |
| `dayLengthSummerHours` / `dayLengthWinterHours` at 48° N | 16.0 / 8.4 | — | hours of daylight at the solstices | — | gen | no | Astronomical day length at the latitude of Bratislava (48.2° N). Replaces the single `nightFraction` (ADR-009 §5.1): night is 0.33 of the day in June, 0.65 in December. Garden, forest, steppe. |
| `dayLengthSummerHours` / `dayLengthWinterHours` at 41° N | 15.1 / 9.3 | — | hours | — | gen | no | Barcelona (41.4° N). Town. |
| `soilAnnualOffsetC` (open ground) | 1 | 0–2 | °C, mean soil temperature at 1 m minus mean air | campbell1998, hillel1998 | gen | yes | Mean soil temperature in temperate open ground lies about 1–2 °C above mean air (sun on the ground, snow insulation in winter). Per environment in §2.4–§5.4. |
| `overAirMaxC` lawn (mown grass) | 8 | 4–12 | °C above air at full summer sun | campbell1998 | des | yes | A dense lawn transpires and stays nearer air temperature than bare soil. The order lawn < litter-free bare soil < dark paving is `gen`; the numbers are design values. |
| `overAirMaxC` bare dry soil, loess or sand | 20 | 15–30 | °C | campbell1998 | gen | yes | Dry bare ground in full sun is commonly 20–30 °C above air at midday (`gen`, textbook energy balance; no figure opened). July steppe: 28 + 20 = 48 °C at the surface. |
| `overAirMaxC` dark paving (asphalt, dark concrete) | 22 | 15–35 | °C | epa2026a | gen | yes | EPA: conventional asphalt reached up to 152 °F (67 °C) at midday in an Arizona pilot study. With Barcelona's August high of 29 °C, +22 gives 51 °C, below that ceiling. |
| `overAirMaxC` light paving (light concrete, stone flags) | 12 | 8–18 | °C | epa2026a | des | yes | EPA: cool pavements stayed 10–16 °F (6–9 °C) cooler than conventional ones in the same study; 22 − 10 = 12. |
| `overAirMaxC` leaf or needle litter, shaded | 2 | 0–4 | °C | seifert2017 | rel | yes | A thick dry litter layer is a strong insulator that hampers heat uptake by the soil (`seifert2017` §3.6.7). Under a closed canopy little sun reaches it. |
| `overAirMaxC` thatch mound surface, sunlit | 12 | 8–18 | °C | kadochova2014 | des | yes | Mounds absorb heat faster than underground nests, in sun and shade; the mound works as a solar collector, and ants clear shading grass from its south side (`kadochova2014`). Number `des`. |
| `overAirMaxC` stone top | 15 | 10–20 | °C | campbell1998 | des | yes | Sunlit stones heat through and keep heat into the evening (N2§1.5); the M2 `stoneBonusC` 3 under the stone stays the nest-side rule. |
| `sunOffsetC` (calibration target, not an added term: habitat warmth at 3.5 cm on a sunny summer day, relative to the garden) | garden 0; forest shade −5.8; forest clearing −0.5; steppe +3.7 (range +3.7 to +5.8); town 0 | — | °C | seifert2017 | rel | yes | Seifert's TMAX is the soil temperature at 35 mm on a standard radiation day (80 % of possible sunshine), the same method for every plot in Central Europe (`seifert2017` §3.6.1, Tables 4 and 6). Mean TMAX of the plots where each species nests: *L. niger* 24.5, *F. polyctena* 18.7, *F. rufa* 24.0, *Tetramorium caespitum* 28.2, *Formica cinerea* (warm sand) 30.3 °C. The differences are the targets the M3 model must reproduce at 3.5 cm (a headless check, `fm climate` or a unit test); they tune `overAirMaxC` and the canopy terms and are not added on top, which would count shade twice. Check of the values in this file: the July surface peak is 36 °C on the lawn, about 25 °C on shaded litter and 48 °C on bare loess; damped to 3.5 cm (swing × 0.75, N2§5.1) the differences come out near −6 and +5 °C. No *Messor* value exists, so the steppe uses *T. caespitum* (warm open ground) with *F. cinerea* as the upper range. Town: `town` uses its own paving surfaces, so 0. |

### 1.4 Rain model per environment (M3.2)

| id | Garden | Forest | Steppe | Town | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `rainDaysPerYearCount` | 10 | 10 | 10 | 4 | rain days per 28-day year | enwiki2026f, enwiki2026e | gen | no | 136 and 55 days with ≥ 1 mm per real year × 28/365. The monthly chance per game day is in §1.2. The steppe uses the same macroclimate as the garden (Bratislava lies in the Pannonian basin); its dryness is in the soil and the surface (§4). |
| `rainIntensityMeanFraction` | 0.25 | 0.25 (× interception) | 0.25 | 0.55 | intensity 0..1 of one event (N2§2.2) | derived | des | yes | Intensity = daily amount / 20 mm, capped at 1 (*des* scale: 20 mm in a day is a heavy rain that wets the top decimetre, N2 `rainWetDepthCm`). Bratislava mean per rain day 2.8–6.1 mm → 0.14–0.3; Barcelona station mm / AEMET rain days 6.6–16.4 mm → 0.33–0.82 (two different stations, so only an order of magnitude). |
| `heavyRainPerYearCount` (intensity 1) | 1 | 1 | 1 | 1 | events per game year | — | des | yes | One storm per year keeps rain a threat the player plans for (N2§15.3); the town's heavy event falls in game days 14–19 (September–October, the wettest months in Barcelona). |
| `rainInterceptionFraction` | 0 | 0.25 | 0 | 0 | fraction of rain held by the canopy | — | des | yes | A closed conifer canopy holds a share of a light rain (forestry literature reports tens of per cent; no source opened). Reduces intensity and delays wetting under trees. |
| `runoffToJointsRatio` | 0 | 0 | 0 | 3 | × the rain intensity in paving joints, slab edges and the tree pit | — | des | yes | Paving sheds water to its joints and edges: a rain of 0.3 floods the sand under the joints like a rain of 0.9 (capped at 1). This is why the town floods despite little rain, and why the Argentine ant moves into houses in heavy rain (`enwiki2026b`). |
| `drySpellPerYearCount` / `drySpellGameDays` | 0 / — | 0 / — | 1 / 7 | 1 / 7 | events, game days | M§8.1 O7 | des | yes | A summer week without rain and with food renewal × 0.3 on seed and nectar piles (ADR-009 addendum: `cutFood` event). Steppe in game days 9–13, town in game days 9–12 (July has 2 rain days in Barcelona). |
| `frostDaysPerYearCount` (air below 0 °C) | 4 | 5 | 4 | 0 | game days | enwiki2026f, enwiki2026e | des | yes | Bratislava's mean daily low is below 0 °C from December to February (6.9 game days); a frost day is one whose low is below 0. The town: Barcelona city has frost "very rarely" (`enwiki2026e`). Hibernation (M3.8) runs over the winter anyway. |

### 1.5 Terrain features (kinds for ADR-012)

One closed list of feature kinds, ids fixed once ADR-012 accepts them; each environment uses a
subset with its own density (§2.1, §3.1, §4.1, §5.1). Sizes are real centimetres on the map
(the map is at real scale; only ants and nest geometry are exaggerated, N2§0.2).

| Kind | What it is in the sim | Ant effect (proposal for ADR-012) | Environments |
| --- | --- | --- | --- |
| `stone` | solid object on the height map | impassable footprint, climbable top; heat store (`overAirMaxC` stone); nest under it gets `stoneBonusC` | all |
| `log` | lying deadwood cylinder | climbable bridge; shade; prey source (beetle larvae, springtails); a nest site for wood species (WOOD material, N2§1.1) | forest, garden (rare) |
| `stump` | vertical deadwood | as log; mound often built against it | forest |
| `trunk` | living tree trunk | climbable to the canopy (honeydew source at its base until arboreal movement exists) | forest, garden (one tree), town (one street tree) |
| `rootSurface` | exposed root ridge | low ridge, slows walking a little, anchors soil in the section (ROOT) | forest |
| `tuft` | grass tussock or herb clump | slows walking, gives shade; seed source in season (steppe), aphid host (garden) | garden, steppe, forest (bilberry, ferns) |
| `plant` | host plant (rose, bean, thistle) | aphid herd and nectar source (M3.4, M3.6) | garden, town (planter), steppe (thistle) |
| `litter` | a layer, not objects: depth per cell | slows walking (litter is a maze), insulates the ground, hides prey | forest, garden beds (thin) |
| `moss` | ground cover patch | holds moisture after rain; cool | forest |
| `sandPatch` | bare sand region | fast digging, antlion pits | steppe, garden (rare) |
| `paving` | slab grid with joints | impassable slab tops except joints for digging; hot surface | town, garden (path) |
| `crack` | joint or crack in paving or a wall | an entrance site; the only diggable cells under paving | town |
| `wall` | vertical building face | climbable; shade on one side; door gap to the indoor layer (spec §3) | town |
| `kerb` | step in the paving | climbable step 10–15 cm | town |
| `puddle` | depression that fills in rain | impassable while wet; drowning hazard; dries over hours (diel) | all (few in steppe) |
| `mound` | ant-built mound | from the dig system (N2§7.2); thatch for wood ants (§3.6) | all |
| `object` | human item (bin, pot, bowl, bench) | climbable; food source if a bin or bowl | town, garden |

### 1.6 Art constraints shared by all four environments

- **Reserved hues stay free** (ux-direction §8.2). Water and puddles are slate grey-brown, never
  sky blue (sugar). Vegetation leans olive and yellow-green, never bluish green (Home pheromone).
  Autumn leaves and rust needles are brown-ochre, darker and less saturated than prey vermillion
  and colony amber. No large bright yellow (trail) or pink (no-entry) flower masses; small, muted
  accents only.
- **Ground values** stay near today's ground (`#2a2216` dark, `#e3d8bd` light) so the contrast
  numbers of §8.2 keep holding: each environment shifts hue and texture, not brightness. The
  hex anchors below are proposals for the illustrator, who owns the art tokens; every pair must
  pass `packages/render/src/canvas-theme.test.ts`.
- **Height reads by light and contour**, not by colour: the 3D view shades slopes; in the 2D
  map a faint hillshade or contour line shows relief. Food and ants stay the brightest things
  on the map.
- **The nest cross-section** keeps its colours in both themes (ux-direction §8.2); each
  environment changes the soil bands (§2.3 colour notes).

---

## 2. Temperate garden and meadow (`garden`, *Lasius niger*)

The current `m2-nest` world, written as an environment. A Central European lawn with beds, a
path, stones and one tree; the default biome of the MVP (ADR-009 O1).

### 2.1 Terrain and features (600 × 600 cm)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `worldWidthCm` / `worldHeightCm` | 600 / 600 | — | cm | ADR-009 §5.1 | des | no | As today. |
| `relief.amplitudeCm` | 6 | 3–10 | cm, peak to trough of the base noise | — | des | no | A lawn is nearly flat; gentle undulation shows in the 3D view without changing play. |
| `relief.wavelengthCm` | 150 | 80–300 | cm | — | des | no | |
| bed edge step | 10 | 5–15 | cm, beds raised above the lawn | — | des | no | Beds in 1–2 regions covering 15–25 % of the map. |
| `vegetationHeightCm` lawn | 5 | 3–8 | cm | — | des | no | Mown lawn; the mower (M5) resets it. Beds: plants 20–80 cm. |
| `bareGroundFraction` | 0.1 | 0.05–0.2 | fraction | — | des | no | Bed soil, path edges, molehills. |
| `stone` | 0.5 | 0.2–1 | per m², size 3–15 cm | — | des | no | About 18 surface stones: enough for 3–5 good nest sites under sun-warmed stones (*L. niger* nests "often under sun-warmed stones, paving" N2§4.1, `seifert2017`). |
| `paving` path | 1 strip, 60 cm wide | — | slabs 40 × 40 cm | spec §3 | des | no | The patio zone of the spec in miniature; *Tetramorium* rival likes it. |
| `plant` (aphid host) | 0.3 in beds | 0.1–0.6 | per m² of bed | spec §6 | des | no | Roses and beans with aphids (M3.6). |
| `trunk` | 1 | 0–1 | per map, 20–40 cm diameter | spec §3 | des | no | "Old tree and deadwood" zone; tree aphids, *L. fuliginosus* later. |
| `log` | 0–1 | — | per map | — | des | no | |
| `puddleDepressionsCount` | 2 | 1–4 | per map, 20–50 cm across, 1–3 cm deep | — | des | no | Fill in rain of intensity ≥ 0.5, dry in 6–12 game hours. |
| `litterDepthMaxCm` | 1 | 0–2 | cm, beds only | — | des | no | Lawn thatch and bed mulch. |

### 2.2 Soil column

Unchanged from N2§2.1 (default `garden`, scenario `m2-nest`): topsoil to 25 cm, transition to 60,
clay-rich subsoil to 200; stones 6 per m² of section, radius 1–6 cm; woody roots 2 per m to 50 cm;
groundwater 150 cm (heavy rain +40 cm, N2§2.2); `moistureBaseFraction` 0.6. Diggability and
collapse: topsoil fast but falls when dry or rain-wet over 4–8 cm spans, clay slow and stable,
perched water on clay floors (N2§1). `rainWetDepthCm` 10. **Under the path:** PAVING 0–5 cm over
SAND bedding 5–8 cm, then the garden bands (as the town, §5.2, but one strip).

### 2.3 New materials (for the forest, steppe and town)

Rows in the format of N2§1.1; ids proposed for ADR-006 §3.1's reserved range. All `des` except
where a note says otherwise; reasons per row.

| Material | Id | `grainDigS` | `moistureDigFactorQ8` dry / moist / wet | `spanDryCm` | `spanMoistCm` | `spanWetCm` | `drainageCmPerGameDay` | `heatStoreRatio` | diggable | passable when dug | anchor |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| THATCH | 9 | 0.8 | 256 / 256 / 320 | 4 | 4 | 3 | 60 | 0.4 | yes | yes | no |
| LOESS | 10 | 2.5 | 448 / 256 / 320 | 14 | 10 | 2 | 15 | 0.9 | yes | yes | no |
| GRAVEL | 11 | 6.0 | 256 / 256 / 256 | 3 | 4 | 3 | 150 | 1.1 | yes | yes | no |
| PAVING | 12 | — | — | anchor | anchor | anchor | 0 | 1.8 | no | no | yes |

| id | note | conf | verify |
| --- | --- | --- | --- |
| THATCH | Needles, twigs and resin of a wood-ant mound. Loose, light, carried rather than dug (0.8 s, faster than LOOSE 1.0 because the pieces are separate). Spans 4/4/3: interlocked needles bound with resin make the nest "less prone to collapse" and more weatherproof (`enwiki2026a`, citing Brütsch & Chapuisat 2014 and others), so better than LOOSE (1/3/1). Sheds water fast (60). Heat store 0.4: an insulator, which is how mounds hold a heat core (`kadochova2014`). Builds the mound above ground (§3.6). | des | yes |
| LOESS | Wind-blown silt, the Pannonian steppe soil. Homogeneous, porous, with vertical capillaries, so it stands in **steep or vertical faces** and is easily excavated (`enwiki2026c`): wide dry spans (14) and slow-ish digging when dry (factor ×1.75). Loess is a classic collapsible soil that loses strength when soaked (`gen`, geotechnical textbook knowledge; not opened): wet span 2, so a storm is the one real threat to a deep steppe nest (§4.2). | gen (stands, collapses when wet); des (numbers) | yes |
| GRAVEL | Road and paving sub-base, river terraces. Pebbles bigger than an ant can lift; ants move fines between them (6.0 s per grain, slow). Very fast drainage (150, above SAND 80). Rooms hardly hold (3/4/3). | des | yes |
| PAVING | Concrete or stone slab. Not diggable, impassable, anchors ceilings (as STONE). Heat store 1.8 (concrete, a little below STONE 2.0). Drainage 0; its water goes to the joints (`runoffToJointsRatio`). Joints and cracks are SAND or LOOSE cells, the only way down. If no new id is wanted, use STONE and let the renderer draw slabs from the biome. | des | yes |

**Section colours (nest view, both themes):** THATCH warm dark brown with needle strokes; LOESS
pale yellow-buff (lighter than topsoil, a classic loess colour); GRAVEL grey with rounded
pebbles; PAVING flat grey with a darker joint line.

### 2.4 Climate (Bratislava normals, §1.2)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `monthlyAirHighC` / `monthlyAirLowC` | the Bratislava rows of §1.2 | — | °C | enwiki2026f | gen | no | |
| `airOffsetC` | 0 | — | °C | — | gen | no | A lowland garden at about 150 m. |
| `monthlyHumidityFraction` | Bratislava RH / 100 | 0.6–0.83 | fraction | enwiki2026f | gen | no | Surface air; nest air follows N2§5.2. |
| `soilAnnualOffsetC` | 1 | 0–2 | °C | campbell1998 | gen | yes | Soil at 1 m: mean about 12.2 °C, swinging ± 11 × exp(−100/220) = ± 7 °C over the year, with the peak about 26 real days (2 game days) after the air's (N2§5.1 annual row). |
| `temperatureC` (constant until M3) | 25 | — | °C | ADR-009 §5.1 | des | no | As today. |
| `sunOffsetC` (target) | 0 | — | °C | seifert2017 | rel | no | Reference (*L. niger* plots, TMAX 24.5). |
| Summer sunny day, lawn surface | 28 + 8 = 36 °C at 13:00 in July; under a stone the nest room gains +3 | — | °C | derived | des | yes | Brood under stones and the mound (N2§4.3). |
| Winter | mean lows below 0 °C from December to February | — | — | enwiki2026f | gen | no | Hibernation (M3.8) in the WINTER room ≥ 50 cm (N2§5.1). |

### 2.5 Food

| Source | Game form | Value | Renewal and season | source | conf | note |
| --- | --- | --- | --- | --- | --- | --- |
| Aphid honeydew (roses, beans, the tree) | `honeydew` piles at host plants until M3.6 herds | 3 piles × 46.9 mg per game day, cap 93.8 mg (today's `m2-nest` sugar piles) | spring to autumn; M3.6 herds replace the piles | m2-nest data, spec §6 | des | The garden's main sugar, *L. niger* the best aphid farmer (spec §7). |
| Prey (springtails, larvae, flies, caterpillars) | `prey` piles | 3 piles × 22.5 mg per game day, cap 45 mg (today) | all season; fewer in winter | m2-nest data | des | |
| Nectar | `nectar` at flowering plants | 2 piles × 20 mg per game day in game days 2–16 | flowering season (April to mid-September) | spec §6 | des | M3.4. |
| Seeds | `seeds` piles in a `dryPatch` region | M§5.2: 3 piles × 300 mg per game day, cap 1.5 g, only when *Messor* plays the garden | June to September (game days 7–16) once M3.4 seed fall exists | M§5.2 | des | |
| Human food (patio) | `human` crumbs near the path and a bin | 1 source × 30 mg per game day, after M5 human routine | follows meals (spec §9) | spec §9 | des | |

### 2.6 Predators, competitors, hazards

| Threat | Template (M3.5 / M5) | Frequency (design) | Effect | source |
| --- | --- | --- | --- | --- |
| *Tetramorium* colony under the path | AI rival (ADR-011) | 1 per map | border battles in spring | spec §7, `moss2022` |
| *Myrmica rubra* in damp corners, *Lasius flavus* mounds | AI rival / neutral | 0–1 each | | spec §7 |
| Spiders (wolf, jumping), ground beetles | hunter | 2–4 on the map | kill single foragers on trails | spec §7 |
| Antlion | ambusher | only in a `sandPatch` | pits | `enwiki2026d` |
| Birds (blackbird), toad | vertebrate area event | 1 per 2–4 game days in daylight | eat foragers in an area | spec §7 |
| Lawnmower | human | every 0.54 game days or weekly (ADR-001 point 8) | resets grass height, kills exposed ants, flattens mounds | spec §9 |
| Rain | weather | 10 per year (§1.4) | collapse, perched water, drowning (N2§2.2) | N2 |

### 2.7 Species and behaviour

| Species | Role | Behaviour here | source |
| --- | --- | --- | --- |
| *Lasius niger* | player | Soil nest with a small crater or mound, often under a stone or the path edge; mass-recruitment trails to aphids and prey 40–200 cm; open, sunny ground (shrub and tree cover class 1.5 of 9, `seifert2017` Table 6) | `seifert2017`, N2§4.1 |
| *Tetramorium caespitum* | rival | Under paving and stones, warm open ground (TMAX 28.2) | `seifert2017`, `moss2022` |
| *Messor structor* | playable here in the `dryPatch` (ADR-009) | granary game; garden is its second biome | M§5.2 |
| *Linepithema humile* | playable (fallback) | at 25 °C; its home is the town | L§3.1 |

### 2.8 What the player sees and does

A friendly, readable start: flat lawn, a few stones that obviously make good nest sites, aphid
plants in beds, one rival under the path, rain about every third day. The player learns digging,
trails and the rain risk without terrain getting in the way. Relief is cosmetic here.

### 2.9 Art direction

Lawn as fine olive-green strokes on a warm brown ground (dark theme: ground `#2a2216`, grass
strokes about `#4a5a2a`; light theme: ground `#e3d8bd`, grass `#9aa86a`, both proposals); beds a
darker loam with plant clumps; path slabs pale grey-beige; stones round, grey-brown with a warm
sunlit top; one large tree casting a soft shadow that moves with the clock. Roses with muted
dusky-red blooms (darker and browner than prey vermillion). Puddles slate grey. Key objects: the
stone, the rose bush with aphids, the path, the mower lane.

---

## 3. Forest floor (`forest`, *Formica polyctena* / *F. rufa* group)

A Central European mixed conifer forest with a sunny clearing. Wood ants build thatch mounds in
woodland where sun reaches them, often against a stump (`enwiki2026a`); the *F. rufa* group avoids
pure beech woods when it can (`seifert2017` §4.2.10).

### 3.1 Terrain and features (1,000 × 1,000 cm)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `worldWidthCm` / `worldHeightCm` | 1,000 / 1,000 | 600–1,200 | cm | — | des | no | Wood ants forage far (trails up to 100 m, `enwiki2026a`); 10 m holds a mound, 3–5 trees and the trunk trails between them. Larger maps cost field memory (Q2). |
| `relief.amplitudeCm` | 30 | 15–60 | cm | — | des | yes | Pit-and-mound microrelief from fallen trees, root plates and old stumps; much rougher than a lawn. |
| `relief.wavelengthCm` | 120 | 60–250 | cm | — | des | no | |
| `canopyCoverFraction` | 0.7 overall; 0 in a clearing of radius 150–250 cm | 0.5–0.9 | fraction | seifert2017 | rel | yes | *F. rufa* plots: shrub and tree cover class 6.25 (about 0.6), *F. polyctena* 7.67 (about 0.8) of Seifert's 9 classes (`seifert2017` Tables 5 and 6). The player's start is at the clearing edge. |
| `trunk` | 0.04 | 0.02–0.1 | per m², 20–60 cm diameter | — | des | yes | 4 trunks on 100 m², about 400 stems per hectare, a mature stand (`gen`, order of magnitude). Each trunk is an aphid source (§3.5). |
| `stump` | 0.02 | 0–0.05 | per m², 20–50 cm, 10–40 cm high | — | des | no | Two stumps; the player's mound starts against one. |
| `log` | 0.02 | 0.01–0.05 | per m², 15–40 cm diameter, 100–400 cm long | — | des | no | Two logs as bridges, shade and prey stores. |
| `rootSurface` | 1 | 0.5–2 | ridges per m², 3–8 cm high, 30–150 cm long | — | des | no | Radiating from trunks. |
| `litterDepthMinCm` / `litterDepthMaxCm` | 2 / 8 | 1–10 | cm | — | des | yes | Needle and leaf litter (L and F layers); thicker under the conifers, thin in the clearing. Thick litter insulates the ground (`seifert2017` §3.6.7). |
| `moss` | 0.2 | 0.1–0.4 | cover fraction | — | des | no | Holds water after rain. |
| `tuft` (bilberry, fern) | 1 | 0.5–2 | per m², 20–40 cm | — | des | no | Mostly in the clearing and at its edge. |
| `stone` | 0.2 | 0–0.5 | per m², 5–30 cm | — | des | no | |
| `puddleDepressionsCount` | 2 | 1–4 | per map, in pit hollows, 30–80 cm | — | des | no | Moist hollows stay wet longer (moss). |
| `bareGroundFraction` | 0.05 | 0–0.1 | fraction | — | des | no | Litter covers nearly everything. |

### 3.2 Soil column

A shallow acid forest soil under a litter layer, stony and full of roots (`gen`: the O horizon of
litter and humus over a leached topsoil, typical of conifer forest; hillel1998 for horizons in
general).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| band 1 `toDepthCm` / weights | 5 / LOOSE 1.0 | 3–10 | cm | hillel1998 | gen | yes | Litter and humus (O horizon) as LOOSE: insulating, fast to dig, no rooms hold (spans 1/3/1). |
| band 2 | 25 / TOPSOIL 0.8, SAND 0.2 | 15–35 | cm | — | des | yes | Leached sandy topsoil. |
| band 3 | 200 / TOPSOIL 0.45, SAND 0.30, CLAY 0.25 | — | cm | — | des | no | Stony sandy-loam subsoil. |
| `stones.perSquareMetreCount` / radius | 15 / 1–10 | 5–30 | per m² of section, cm | — | des | no | Stonier than the garden (6). Stones anchor spans, so rooms are many but small. |
| `roots.perMetreCount` / length / `maxDepthCm` | 6 / 20–80 / 80 | 3–10 | per m, cm, cm | — | des | no | Woody roots are dense: ROOT cells split ceilings and block straight tunnels. |
| `groundwaterDepthCm` | 120 | 80–200 | cm | — | des | yes | Moister than the garden. |
| `moistureBaseFraction` | 0.7 | 0.5–0.8 | fraction | — | des | no | Moist; litter and shade slow drying. |
| `tuningOverrides.water.rainGroundwaterRiseCm` | 30 | 20–40 | cm at intensity 1 | — | des | no | Interception and sandy subsoil soften the rise. |
| `tuningOverrides.collapse.rainWetDepthCm` | 8 | 5–12 | cm | — | des | no | The litter layer slows infiltration. |

**Diggability and collapse:** fast through the litter, average in the topsoil, slowed by roots
and stones that also make rooms safe. The real nest is mostly above ground in the thatch (§3.6).

### 3.3 Climate (Bratislava normals moved to a forest site)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `airOffsetC` | −2.4 | −1 to −4 | °C | — | gen | no | A forest site at 500 m instead of the station's 133 m, at the standard lapse rate of 0.65 °C per 100 m (`gen`, ICAO standard atmosphere): −0.0065 × 367 = −2.4. Annual mean 8.8 °C. |
| `canopyHighDampingC` | 3 | 2–5 | °C lower daily maximum under closed canopy in summer | defrenne2019 | des | yes | Forests cool the understorey when it is hot and warm it when it is cold, more so the more extreme the weather (`defrenne2019`, abstract: 98 sites on 5 continents). The magnitude is a design value. July under canopy: 28.0 − 2.4 − 3 = 22.6 °C. |
| `canopyLowLiftC` | 1 | 0.5–2 | °C higher daily minimum under canopy | defrenne2019 | des | yes | Same source, direction only. July low 14.8 °C, January low −4.2 °C. |
| `sunOffsetC` (target) | shade −5.8; clearing −0.5 | — | °C at 3.5 cm on a sunny summer day | seifert2017 | rel | yes | §1.3 row. Shade from *F. polyctena* plots, clearing from *F. rufa*. |
| `soilAnnualOffsetC` | 0 | −1 to 1 | °C | — | des | yes | Shade and litter remove the sunny-ground excess of open soil. |
| `monthlyHumidityFraction` | Bratislava RH + 0.08, capped 0.95 | — | fraction | — | des | yes | Under the canopy air is moister than at the station. |
| `temperatureC` (constant until M3) | 25 | — | °C | — | des | no | A placeholder until a *Formica* numbers file sets the balance temperature (Q6). |
| `rainInterceptionFraction` | 0.25 | 0.1–0.4 | fraction | — | des | yes | §1.4. |

### 3.4 Food

| Source | Game form | Value (design) | Renewal and season | source | conf | note |
| --- | --- | --- | --- | --- | --- | --- |
| Honeydew of tree aphids | `honeydew` pile at each trunk base (one per trunk), until arboreal movement | 4 piles × 93.8 mg per game day, cap 188 mg (2 × the garden sugar pile) | game days 2–18 (April to October) | seifert2017, enwiki2026a | rel (diet), des (amounts) | The main food: honeydew is 0.65 of the *F. rufa* group diet, prey 0.30 (`seifert2017` Table 8); foraging is 0.50 in shrubs and trees (same table). Wood ants favour prey in the canopies near the nest (`enwiki2026a`). |
| Prey (caterpillars, sawfly larvae, spiders, beetles) | `prey` piles, one near each log and two in the litter | 4 piles × 34 mg per game day, cap 68 mg (1.5 × garden) | all season; a caterpillar pulse in game days 5–9 (May–June) at × 2 | seifert2017, enwiki2026a | rel (diet), des | Voracious predators and scavengers (`enwiki2026a`). |
| Elaiosome seeds (violets, wood anemone) | `prey` at 2 small piles (fat and protein appendage) | 2 × 10 mg per game day | spring only, game days 1–5 | spec §6 | des | Seed dispersal by ants; a spring bonus. |
| Resin (nest material, not food) | new item kind `resin` at conifer trunks | carried to the mound | all season | enwiki2026a | gen | Wood ants add conifer resin to the nest against microbes and for structure (`enwiki2026a`, citing Brütsch & Chapuisat 2014). Needs a carried type and a mechanic (Q8); cosmetic until then. |

Supply: 375 mg sugar-equivalent honeydew and 136 mg prey per game day, about 2 × the garden.
The colony size it supports depends on the *Formica* worker mass (10.6 mg for *F. polyctena*,
`seifert2017`; about 4.3 × an *L. niger* worker's metabolism by the M1 mass^0.75 chain): about
900 *Formica* workers against about 2,000 *L. niger* on the garden. A "boss" colony of tens of
thousands (spec §7) needs the ADR-010 aggregate population or a much richer forest (Q6).

### 3.5 Predators, competitors, hazards

| Threat | Template | Frequency (design) | Effect | source |
| --- | --- | --- | --- | --- |
| Green or black woodpecker digging into the mound | vertebrate area event | 1 per winter, 0–1 in late autumn | kills hundreds of workers in the mound's top; acid spray deters (spec §7) | spec §7 |
| Rival wood-ant colony (another *F. polyctena* or *F. rufa* nest) | AI rival | 1 per map | spring border fights between colonies (`enwiki2026a`, citing Elton 1932 and others) | `enwiki2026a` |
| *Formica sanguinea* raid on *Serviformica* nests | AI raider | later (1.2) | needs *F. fusca* on the map | R§2.1, spec §8 |
| *Camponotus* in deadwood, *Lasius fuliginosus* in the old trunk | AI rival | 0–1 each | compete for tree aphids | spec §7, `bwars2026c` |
| Spiders, ground beetles, centipedes | hunter | 3–6 on the map, in the litter | take foragers | spec §7 |
| Shade creep | slow environment effect | over game years | a mound that loses its sun patch shifts from a dry to a wet nest and needs more heat from the colony (`kadochova2014`: nest moisture rises as the forest closes over the mound) | `kadochova2014` |
| Rain | weather | 10 per year, softened by the canopy | thatch sheds water; the soil part floods in pits | §1.4 |

### 3.6 Species and behaviour

| Species | Role | Behaviour here | source |
| --- | --- | --- | --- |
| *Formica polyctena* | player (first *Formica*) | Polygynous, polydomous (`seifert2021`); thatch mound against a stump in the clearing, nests linked by **trunk trails** to aphid trees; trails up to 100 m in nature (`enwiki2026a`), game `foraging.maxRangeCm` 500 (*des*); formic acid spray (R§2.1) | `seifert2021`, `enwiki2026a` |
| *Formica rufa* | AI boss | single queen, socially parasitic founding (`seifert2021`), one big mound | `seifert2021`, `bwars2026d` |
| *Formica fusca* | AI victim and host | soil and stumps, timid (R§2.1) | `bwars2026e` |
| *Lasius niger* | playable, hard here | prefers open, sunny ground (tree cover class 1.5); fits only the clearing | `seifert2017` |

**Mound numbers (game).**

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mound material | THATCH (id 9) | — | — | §2.3 | des | no | Built from carried needles: a DUMP-like task that brings litter (`litter` cells lose depth) to the mound instead of soil out of the nest. Needs an ADR-012 or species mechanic (Q8). |
| `moundHeightMaxCm` (game) | 30 | 20–32 | cm above ground | ADR-006 §3.3 | des | no | Capped by the 32 headroom rows. Real mounds: dome-shaped, "several metres in height and diameter" in old colonies (`enwiki2026a`); a typical mound is much smaller. Raise if ADR-012 adds headroom (Q4). |
| `moundHalfWidthCm` | 60 | 40–80 | cm | — | des | no | Above the garden's 40: a broad dome. |
| `moundBonusC` (thatch) | 6 | 3–10 | °C at `moundRefCm` | kadochova2014 | des | yes | Sunlit thatch is a solar collector (`kadochova2014`). The garden's soil mound gets 2 (N2§5.1). |
| `moundHeatCoreC` (*new mechanic*) | 22 | 20–28 | °C minimum in rooms under the mound while the colony has ≥ 2,000 workers, spring and summer | kadochova2014 | rel | yes | Wood-ant nests in Finland and Czechia kept over 20 °C for about 65–129 days a year in spring and summer (`kadochova2014`); larger nests hold a heat core from ant and microbial metabolism. Days 2–14 in game. |
| `pupaPreferredC` | 29 | 27–31 | °C | kadochova2014 | rel | no | *F. polyctena* pupae prefer 29 °C (already N2§5.1). |
| underground part depth | 50 | 30–100 | cm | — | des | yes | Under the thatch the nest goes into the soil; winter rooms below frost. |

### 3.7 What the player sees and does

A shady, rough, crowded floor where the sun is the scarce resource. The player places the mound
in a sun patch, watches its temperature climb with thatch, runs a few long **trunk trails** to
aphid trees rather than many short ones, defends the trees against rival wood ants, and decides
when to bud a satellite mound towards a better tree. Litter slows ants off the trails, so
trails matter more than in the garden. Winter brings the woodpecker.

### 3.8 Art direction

Deep, cool shade with warm light pools. Ground: needle litter as fine rust-brown strokes on dark
umber (dark theme ground about `#241c14`, needles about `#6a4528`; light theme ground about
`#d9ccb0`, needles about `#a07850`), darker and browner than colony amber `#c27a00`. Moss in
olive (`#56602e` dark / `#8f9a5e` light), never bluish green. Trunks as grey-brown columns with
bark texture; logs with paler cut ends; stumps with rings. The clearing is lighter and warmer,
dappled light moves with the clock. The mound is the hero object: a rust-brown thatch dome with
visible needles, a south side cleared of plants, and ants basking on it in spring
(`kadochova2014`). Key objects: the mound against a stump, trunk trails, the aphid tree, a fallen
log, the woodpecker silhouette in winter.

---

## 4. Dry steppe (`steppe`, *Messor structor*)

Pannonian warm dry grassland on loess and sand: bunch grasses, bare ground between them, south
slopes, seeds in summer. The same macroclimate as Bratislava; the dryness and heat are in the
soil, the slope and the bare surface.

### 4.1 Terrain and features (1,000 × 1,000 cm)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `worldWidthCm` / `worldHeightCm` | 1,000 / 1,000 | 600–1,200 | cm | — | des | no | Seed patches are spread out; harvester trunk trails are long (game `foraging.maxRangeCm` 400, *des*; no *Messor* range figure found). |
| `relief.amplitudeCm` | 20 | 10–40 | cm | — | des | no | Hummocks and gullies. |
| `relief.terraceStepCm` | 30 | 0–50 | cm, one loess terrace edge across the map | enwiki2026c | des | no | Loess stands in steep faces (`enwiki2026c`); one terrace gives a south-facing bank, the warm nest site. |
| `aspectSunGainC` (*new*) | 4 | 2–6 | °C added to surface temperature on a south-facing 30° slope at noon, × sin(slope) × cos(aspect) | campbell1998 | gen (direction), des (value) | yes | South slopes receive more sun in the northern hemisphere. Same rule in every environment, but only the steppe has slopes that matter. |
| `bareGroundFraction` | 0.45 | 0.3–0.6 | fraction | — | des | yes | Open ground between tussocks. |
| `tuft` (feather grass, fescue) | 4 | 2–6 | per m², 10–30 cm across, 20–60 cm high | — | des | no | Seed sources in season, shade at noon. |
| `plant` (herbs, thistle) | 0.8 | 0.3–1.5 | per m² | — | des | no | Nectar, aphids (minor). |
| `sandPatch` | 2 | 1–4 | per map, 100–200 cm across | — | des | no | Antlion pits (§4.5). |
| `stone` | 0.3 | 0.1–0.5 | per m², 3–20 cm | — | des | no | Gravel patches on the terrace edge. |
| `puddleDepressionsCount` | 1 | 0–2 | per map | — | des | no | Loess crusts can hold a puddle after a storm; it is gone within a few game hours. |
| `litterDepthMaxCm` | 0.5 | 0–1 | cm | — | des | no | Dry grass only. |
| `vegetationHeightCm` | 30 | 15–60 | cm | — | des | no | |

### 4.2 Soil column

Two variants, chosen per seed (`soil.variant`, new): **loess** (default) and **sand**. Both have a
thin dark humus-rich topsoil, the steppe soil type (`gen`: chernozem-like profile; not opened).

| id | Loess | Sand | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| band 1 | 0–20 TOPSOIL 0.9, LOESS 0.1 | 0–10 TOPSOIL 0.6, SAND 0.4 | cm, weights | — | des | yes | |
| band 2 | 20–200 LOESS 0.95, CLAY 0.05 | 10–200 SAND 0.9, GRAVEL 0.1 | cm, weights | enwiki2026c | des | yes | |
| `stones.perSquareMetreCount` / radius | 2 / 1–4 | 4 / 1–3 | per m², cm | — | des | no | |
| `roots.perMetreCount` / `maxDepthCm` | 0.5 / 60 | 0.5 / 60 | per m, cm | — | des | no | Few woody roots; dense grass roots are not modelled (N2§2.1). |
| `groundwaterDepthCm` | 400 | 400 | cm | — | des | yes | Below the 200 cm section: groundwater never floods the nest. |
| `moistureBaseFraction` | 0.3 | 0.25 | fraction | N2§2.1 | des | no | Dry by default (< 0.4), the `dryPatch` value of N2. |
| `tuningOverrides.water.rainGroundwaterRiseCm` | 0 | 0 | cm | — | des | no | No perched water table: the threat is collapse, not flooding. |
| `tuningOverrides.collapse.rainWetDepthCm` | 20 | 30 | cm | — | des | yes | Water soaks deep into dry loess and sand. |

**Diggability and collapse.** Dry loess digs at 2.5 × 1.75 = 4.4 s per grain but holds 14 cm
spans: a *Messor* colony can dig deep wide granaries that stand all summer. A storm wets the top
20 cm, where loess spans drop to 2: shallow rooms fall, deep ones stand. Sand is the opposite:
fast to dig (1.5 s) and unstable when dry (span 2), stable only when moist. The variant changes
the whole play of the nest. *Messor* nests are deep; no Central European depth figure was found
(`des`: rooms to 150 cm, granaries at 40–120 cm).

### 4.3 Climate (Bratislava air, steppe surfaces)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `monthlyAirHighC` / `LowC` | Bratislava rows | — | °C | enwiki2026f | gen | no | The Pannonian lowland. The driest Austrian and Slovak lowlands (Weinviertel, Záhorie edge) may be a little drier than the station (`verify`). |
| `airOffsetC` | 0 | — | °C | — | gen | no | |
| `sunOffsetC` (target) | +3.7 | +3.7 to +5.8 | °C at 3.5 cm | seifert2017 | rel | yes | §1.3. |
| `soilAnnualOffsetC` | 2 | 1–3 | °C | — | des | yes | Bare sunny ground. |
| Surface in July at 13:00 (bare loess) | 28 + 20 = 48 °C (south bank +4: 52 °C) | 45–60 | °C | derived | des | yes | Above any ant's limit: foraging stops at midday in summer (§4.6). |
| Surface in July at dawn | about 16 °C | — | °C | enwiki2026f | gen | no | Daily low of the air. |
| `monthlyHumidityFraction` | Bratislava RH − 0.05 | — | fraction | — | des | yes | Drier air near bare ground by day. |
| `temperatureC` (constant until M3) | 25 | — | °C | M§3 | des | no | The *Messor* numbers are at 25 °C; a warmer constant would need their re-balance. |
| Dry spell | 1 per year, 7 game days, game days 9–13 | — | — | M§8.1 O7 | des | yes | §1.4; seed piles renew at × 0.3. |

### 4.4 Food

| Source | Game form | Value | Renewal and season | source | conf | note |
| --- | --- | --- | --- | --- | --- | --- |
| Grass and herb seeds | `seeds` piles at tussock groups | 5 piles × 300 mg seed per game day, cap 1.5 g (M§5.2 pile, 5 instead of 3 because the steppe has no other food) | seed fall game days 7–16 (June to September) at × 1, game days 16–21 at × 0.3, otherwise 0; the granary carries the colony through | M§5.2 | des | Granivore (`steiner2018`, M§5.1). Out of season the colony lives from the granary, the core *Messor* game (spec §7 "drought-proof economy"). |
| Insects (grasshoppers, beetles, dead insects) | `prey` | 2 piles × 15 mg dry prey per game day (M§5.2) | game days 3–18 | M§5.2 | des | Protein supplement (M§5.1 weight 0.5). |
| Nectar, aphids on herbs | `nectar` | 1 pile × 10 mg per game day | flowering game days 2–14 | M§5.1 | des | Minor. |

Supply in season: 1.5 g seed per game day, 4.3 × the 1,000-worker demand of M§5.2 (346 seeds of
1 mg), so a colony can fill its granary (`granaryBufferGameDays` 10, M§4.2) over a summer and
must live on it for the 12 game days without seed fall.

### 4.5 Predators, competitors, hazards

| Threat | Template | Frequency (design) | Effect | source |
| --- | --- | --- | --- | --- |
| Midday heat on bare ground | environment | daily in summer | surface above *Messor*'s `optimumHighC` 32 °C (M§5.1) from about 10:00 to 17:00 in July; foragers caught out die above the lethal temperature once M3 heat death exists | §4.3, A9§1.2 `heatDeath` |
| Antlion pits | ambusher | 3–6 pits per `sandPatch`, 2–5 cm across | kill single foragers; trails learn to avoid them | `enwiki2026d`, spec §7 |
| *Tetramorium* and other warm-ground ants | AI rival | 1 per map | compete for seeds and insects | `seifert2017` |
| Lizards, birds | vertebrate area event | 1 per 2 game days in daylight | eat foragers on open ground | spec §7 |
| Seed thieves (rodents) at the midden or open granary chambers | grazer | 0–1 per year | removes stored seed near the surface (*des*) | — |
| Storm on loess | weather | 1 heavy per year | shallow rooms collapse (§4.2) | §2.3 |
| Damp granary | stores | when a granary room's humidity is high | seed spoilage and germination (M§4.3, deferred) | M§4.3 |

### 4.6 Species and behaviour

| Species | Role | Behaviour here | source |
| --- | --- | --- | --- |
| *Messor structor* | player | Deep excavated nest in loess or sand with a crater and a chaff midden at the entrance; trunk trails into seed patches (mass recruitment, food trail half-life 480 s, M§5.1); minors and majors, majors open seeds (M§4.2); day-active with a **midday pause in summer**: activity window from `minTempC` 12 °C to the surface limit, so in July foraging runs about 06:00–10:00 and 17:00–20:00 (game hours) | M§5.1, `steiner2018` |
| *Tetramorium caespitum* | rival | under stones on warm ground | `seifert2017` |
| *Lasius niger* | playable, hard here | only near tussocks and stones | `seifert2017` |

### 4.7 What the player sees and does

A bright, open, hot map with long sightlines. Food comes in one summer wave of seeds; the player
times the harvest, keeps foragers home at midday, digs a deep granary in loess (safe) or sand
(fast but fragile), and watches the sky for the one storm that can bring the shallow rooms down.
The chaff midden grows by the entrance as the granary fills.

### 4.8 Art direction

Pale, warm, sun-bleached. Ground: buff-ochre loess (dark theme ground about `#2e2618` with buff
highlights `#8a7650`; light theme ground about `#e8dcb8`, bare loess `#d8c690`), more yellow-buff
than the garden but kept below trail-yellow saturation. Tussocks as straw-gold and grey-olive
bunches with long seed heads swaying; herbs sparse. The terrace bank as a pale vertical loess
face with fine vertical cracks (`enwiki2026c`). Strong short noon shadows, long soft evening
ones; a heat shimmer on bare ground at midday (subtle, no flashing). Sand patches lighter with
small cone-shaped antlion pits. Key objects: the crater entrance with its pale chaff ring, seed
heads, the loess bank, an antlion pit. Seeds on the map keep the sugar-blue disc only if they
count as sugar; otherwise they need their own shape (ADR-009 §2.6, visual detail 13).

---

## 5. Town courtyard and house (`town`, *Linepithema humile*)

A Mediterranean town courtyard: paving with sand-filled joints, a house wall with a door gap to
the kitchen, planters, one street tree, a bin. Warm all year; humans and their food set the pace.

### 5.1 Terrain and features (600 × 600 cm surface plus the indoor layer)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `worldWidthCm` / `worldHeightCm` | 600 / 600 | — | cm | L§0.1 | des | no | L§ sized budding to this map (bud ring 60–150 cm). |
| `relief.amplitudeCm` | 1 | 0–2 | cm | — | des | no | Paving is flat; settlement makes shallow low spots. |
| `kerb` | 1 line, 12 cm | 10–15 | cm | — | des | no | Courtyard to street edge. |
| `wall` | 1 house wall along one map edge, 300 cm high in the 3D view | — | cm | spec §3 | des | no | Climbable; one door gap of 1 cm × 80 cm to the indoor layer (spec §3: "cracks and door gaps"). |
| `paving` | slabs 40 × 40 cm over 70 % of the map | 20–60 cm | cm | — | des | no | Joints 1 cell wide (the game cell; real joints are a few mm). |
| `crack` | 1 | 0.5–2 | per m², extra cracks in old slabs and at the wall foot | — | des | no | Entrance sites for a species that digs poorly (§5.6). |
| `plant` in planters / pots | 3 | 2–5 | per map | — | des | no | Aphid and scale hosts, damp soil. |
| `trunk` in a tree pit | 1 | 0–1 | per map, pit 100 × 100 cm of soil | — | des | no | The main honeydew source (§5.4). |
| `object` | bin 1, bench 1, pet bowl 0–1 | — | per map | spec §9 | des | no | |
| `puddleDepressionsCount` | 3 | 2–5 | per map | — | des | no | Low spots on paving after rain. |
| `bareGroundFraction` | 0.05 | — | fraction | — | des | no | Tree pit and planters only. |
| indoor layer (M5) | kitchen 300 × 300 cm: counter, floor gaps, a wall void 300 × 20 cm | — | cm | spec §3, §9 | des | no | Constant food, human awareness (spec §9). |

### 5.2 Soil column (under the slabs)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| band 1 | 0–6 PAVING | 5–8 | cm | — | gen | yes | A paving slab or block is several centimetres thick (`gen`, construction practice). |
| band 2 | 6–10 SAND | 3–5 | cm | — | gen | yes | Sand bedding layer; joints are SAND to the top. This warm, moist, diggable layer under the slabs is the nest site. |
| band 3 | 10–35 GRAVEL | 15–30 | cm | — | gen | yes | Sub-base. |
| band 4 | 35–100 LOOSE 0.5, CLAY 0.3, SAND 0.2 | — | cm | — | des | no | Old fill with rubble. |
| band 5 | 100–200 CLAY 0.7, SAND 0.3 | — | cm | — | des | no | |
| `stones.perSquareMetreCount` / radius | 15 / 1–8 (rubble in band 4) | — | per m², cm | — | des | no | |
| wall foundation | BEDROCK-like column under the wall, 40 cm wide, to 100 cm | — | cm | — | des | no | Impassable; its foot is a crack line. |
| `groundwaterDepthCm` | 300 | 200–400 | cm | — | des | no | Below the section. |
| `moistureBaseFraction` | 0.5 | 0.4–0.6 | fraction | — | des | yes | Slabs block evaporation, so the sand under them stays moist in a dry climate (`des`). |
| `runoffToJointsRatio` | 3 | 2–4 | × | — | des | yes | §1.4. |
| `tuningOverrides.collapse.rainWetDepthCm` | 15 | 10–20 | cm under joints | — | des | no | |
| `tuningOverrides.water.rainGroundwaterRiseCm` | 15 | 0–25 | cm | — | des | no | Perched water on the clay of the fill after a storm. |

**Diggability and collapse.** Only the joints and the sand bedding are easy; slabs anchor every
ceiling, so rooms under a slab never collapse but stay 4 cm high, and a slab's width (40 cm)
bounds a room. Below lies slow gravel. This fits the Argentine ant, which nests shallowly
because it digs poorly and takes over cavities others leave (`enwiki2026b`). Heavy rain floods
the joints first; then the colony moves (§5.5).

### 5.3 Climate (Barcelona normals)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `monthlyAirHighC` / `LowC` | Barcelona rows (§1.2) | — | °C | enwiki2026e | gen | no | City station, heat island included. |
| `airOffsetC` | 0 | — | °C | — | gen | no | |
| `monthlyHumidityFraction` | Barcelona RH / 100 | 0.69–0.75 | fraction | enwiki2026e | gen | no | |
| Paving surface in August at 13:00 | 29.1 + 22 = 51 °C (dark), 41 °C (light slabs) | — | °C | epa2026a | des | yes | Above *Linepithema*'s foraging stop of 40–44 °C (`gisd2026a`, L§5.1) on dark paving: midday trails retreat to shade, joints and the wall foot. |
| Shade side of the wall | air temperature, no surface excess | — | °C | — | des | no | |
| Under a sunlit dark slab at 8 cm | the N2§5.1 room formula: about 38 °C at 13:00 and 24 °C at dawn in August | — | °C | N2§5.1 | des | yes | Depth curve at 8 cm is 0.49, deep soil about 25 °C in August (18.2 + 2 + the damped annual wave). The formula has no time lag, so it overstates the midday peak. Either way a sunlit slab is too hot for brood at midday (no *L. humile* egg survives at 32 °C, `abril2010`), and slabs in the wall's shade are the best nest sites: an emergent choice, not a rule. |
| `soilAnnualOffsetC` | 2 | 1–3 | °C | epa2026b | des | yes | Paved ground stores heat; urban night temperatures are 1–3 °C above surroundings (`epa2026b`: 2–5 °F at night, 1–7 °F by day, US cities). |
| `indoorTemperatureC` (*new*) | max(20, outdoor daily mean + 2) | 18–28 | °C | — | des | yes | A heated house in winter, a warm one in summer without air conditioning. |
| `indoorHumidityFraction` (*new*) | 0.5 | 0.35–0.65 | fraction | — | des | yes | |
| `temperatureC` (constant until M3) | 26 | — | °C | abril2010 | sp | no | ADR-009 addendum: the best measured brood survival. |
| Winter | lows 8.8–9.5 °C, frost very rare | — | °C | enwiki2026e | gen | no | Below `minTempC` 10 °C (L§5.1) on winter nights: foraging slows but no hibernation. Brood production slows in winter (`enwiki2026b`). |

### 5.4 Food

| Source | Game form | Value | Renewal and season | source | conf | note |
| --- | --- | --- | --- | --- | --- | --- |
| Honeydew (tree pit, planters: aphids and scale insects) | `honeydew` | 2 piles × 37.5 mg per game day, cap 75 mg (L§5.2) | all year, × 0.5 in winter | L§5.2, `carroll2021` | des | Tends aphids and scale insects (L§5.1). |
| Sugar (spilled drinks, fruit, bin) | `sugar` | 2 piles × 37.5 mg per game day, cap 75 mg (L§5.2) | daily, follows the human routine after M5 | L§5.2, spec §9 | des | |
| Prey (dead insects at the wall light, small arthropods) | `prey` | 3 piles × 20 mg per game day, cap 40 mg (L§5.2) | all year | L§5.2 | des | Prey-limited plateau 3,500–4,500 workers (L§5.2). |
| Kitchen (indoor, M5) | `human` crumbs and spills | 1–3 sources × 40 mg per game day, rich in both nutrients | meals at fixed game hours (spec §9) | spec §9 | des | The greed trap: awareness rises with visible trails (spec §9). |
| Pet bowl | `human` (protein) | 1 × 60 mg per game day | daily | spec §9 | des | |

### 5.5 Predators, competitors, hazards

| Threat | Template | Frequency (design) | Effect | source |
| --- | --- | --- | --- | --- |
| Humans: footsteps, sweeping, pressure washer, bait, spray | human routine and awareness (spec §9) | daily; escalation by awareness | trail wipes, squashed ants, poisoned bait shared by trophallaxis | spec §9 |
| Another Argentine-ant supercolony | AI rival | 1 per map (later) | supercolonies are mutually aggressive (`giraud2002`) | `giraud2002` |
| Pavement ant (*Tetramorium immigrans*) | AI rival | 1 under the slabs | the urban pavement ant of Europe (`moss2022`) | `moss2022` |
| Pharaoh ant indoors | AI rival (1.3) | later | heated house only (spec §7) | spec §7 |
| Hot paving at midday | environment | summer days | surface above the foraging stop (§5.3) | `gisd2026a` |
| Storm flooding joints | weather | 1 heavy per year, Sep–Oct | flooded joints and bedding; the colony carries brood to dry ground and moves into the house (`enwiki2026b`: enters structures to escape flooded nests, and for food or water in dry or hot weather) | `enwiki2026b` |
| Spiders at the wall foot, geckos at the wall light | ambusher / vertebrate | 1–2 | take foragers | spec §7 (spiders); geckos `des` |

### 5.6 Species and behaviour

| Species | Role | Behaviour here | source |
| --- | --- | --- | --- |
| *Linepithema humile* | player | Opportunistic shallow nests: under slabs in the sand bedding, in cracks of concrete walls and between boards, even among belongings in houses (`enwiki2026b`); poor diggers that take over abandoned cavities (same); many nests with no borders, budding every few game days (L§4.2), dense trails (recruit gain 1.6, L§5.1); trails pushed outward in summer and pulled back in winter (`enwiki2026b`); no hibernation | `enwiki2026b`, L§4–5 |
| *Tetramorium immigrans* | rival | under slabs, sting, ritual fights | `moss2022` |
| *Lasius niger* | playable, medium here | under slabs and in the tree pit; needs winter (hibernation is skipped in a warm biome: Q9) | `seifert2017` |

**Nest-site numbers (game).**

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cavityCount` (*new*, pre-made AIR pockets in a section) | 3 per slab section, 6 × 3 cm | 0–6 | count, cm | enwiki2026b | des | yes | Ready cavities under slabs and in the wall void stand in for "takes over spaces others abandon". |
| room height under a slab | 3–4 | — | cm | §5.2 | des | no | The sand bedding is 4 cm: rooms are flat and wide. Meets the 3 × 3 room minimum (ADR-006 §10.1) only at 3 rows; the bedding is 4 so rooms fit (`des`). |
| budding targets | under another slab, the tree pit, the wall void (indoor) | — | — | L§4.2 | des | no | The nest-site tool (ADR-009 O8) picks among them. |

### 5.7 What the player sees and does

A hard, hot, human world. The surface is mostly unbreakable slab: the player reads the joints
and cracks as the only doors, spreads a network of shallow nests under slabs and into the wall,
runs trails along the shaded wall foot at midday, and balances the kitchen's riches against the
human awareness meter. Storms flood the joints; the colony's answer is to move, not to dig
deeper. Losing one nest is normal; losing the network is the end.

### 5.8 Art direction

Warm Mediterranean stone and plaster in afternoon light. Paving as a grid of pale warm grey
slabs (dark theme slab about `#3a3328` with joint lines `#1e1a14`; light theme slab `#ddd3bf`,
joints `#a89c84`), joints as darker sand lines; the house wall as warm ochre-cream plaster with a
long shadow that sweeps across the courtyard over the day (kept below trail-yellow saturation).
Terracotta pots in brown-orange darker than prey vermillion; olive-green planters, a plane or
citrus tree in the pit. Bin and bench in muted grey-green; door gap as a dark line at the wall
foot. Indoor: kitchen tiles in neutral warm grey, counter edge, crumbs. Puddles slate grey with a
dull sheen. Human presence as large soft shadows and footstep rings (spec §9), never a figure
at full contrast. Key objects: the joint grid, the crack at the wall foot, the door gap, the
tree pit, the bin, the kitchen counter.

---

## 6. Side-by-side summary

| | Garden | Forest floor | Dry steppe | Town |
| --- | --- | --- | --- | --- |
| Biome id | `garden` | `forest` | `steppe` | `town` |
| Player species | *Lasius niger* | *Formica polyctena* (later *F. rufa*) | *Messor structor* | *Linepithema humile* |
| Map | 600 × 600 | 1,000 × 1,000 | 1,000 × 1,000 | 600 × 600 + indoor |
| Relief | 6 cm, beds +10 | 30 cm, pits and roots | 20 cm, loess bank 30 | 1 cm, kerb 12, wall |
| Cover | lawn, beds | canopy 0.7, litter 2–8 cm | tussocks, 45 % bare | slabs 70 % |
| Soil | topsoil over clay | litter over stony sandy loam, roots | loess (or sand) | slab, sand, gravel, fill |
| Groundwater | 150 cm | 120 cm | below section | below section; joints flood |
| Air, year mean | 11.2 °C | 8.8 °C | 11.2 °C | 18.2 °C |
| Summer surface peak | 36 °C lawn | 25 °C shaded litter, 33 °C clearing | 48–52 °C bare loess | 41–51 °C paving |
| Rain days per game year | 10 | 10 (25 % intercepted) | 10, dry spell | 4, heavy autumn storm |
| Main food | honeydew, prey | tree honeydew, prey | seeds (summer) | sugar, honeydew, kitchen |
| Nest form | crater, under stones | thatch mound on a stump | deep crater, granaries | shallow, under slabs, cracks, wall voids |
| Signature threat | rain collapse, mower | woodpecker, rival wood ants, shade | midday heat, loess storm collapse | humans, poison, joint floods |
| Player's core skill | trails and digging | placing the mound in sun, trunk trails | harvest timing and granary | network spread and awareness |

---

## 7. Field-guide hooks (for the later field-guide lane)

One sentence per environment that the field guide can expand, with its source:

- Garden: *Lasius niger* nests in open, sunny ground, often under stones and paving
  (`seifert2017`, `bwars2026a`).
- Forest: a wood-ant mound is a solar collector; big mounds keep a heat core over 20 °C for two
  to four months a year (`kadochova2014`).
- Steppe: loess stands in vertical walls and is easy to dig (`enwiki2026c`); a harvester colony
  lives from its granary when no seeds fall.
- Town: Argentine ants nest in cracks of concrete walls and between boards, and move into houses
  when their nests flood (`enwiki2026b`).

---

## 8. Proposed i18n content (EN and SK)

Keys follow ADR-009 §6.1 (`biome.<id>.name`) plus a one-line description `biome.<id>.blurb`. The
client lane moves them into `en.ts` and `sk.ts` (catalogs merge by key union). Slovak follows the
glossary at the top of `sk.ts`; new terms: vošky (aphids), medovica (honeydew), semená (seeds),
sýpka (granary), hrabanka (forest litter), superkolónia (supercolony). Rows marked
`TODO(sk-review)` need a native check.

| Key | EN | SK |
| --- | --- | --- |
| `biome.garden.name` | Garden and meadow | Záhrada a lúka |
| `biome.garden.blurb` | A Central European lawn with flower beds, stones and plants full of aphids: mild weather, easy digging, plenty of neighbours. | Stredoeurópsky trávnik so záhonmi, kameňmi a rastlinami plnými vošiek: mierne počasie, ľahké kopanie a veľa susedov. |
| `biome.forest.name` | Forest floor | Lesná hrabanka (TODO(sk-review)) |
| `biome.forest.blurb` | Shady conifer forest with logs, roots and deep needle litter, where wood ants build sun-warmed mounds and farm aphids high in the trees. | Tienistý ihličnatý les s kmeňmi, koreňmi a hrubou vrstvou ihličia, kde si lesné mravce stavajú slnkom vyhrievané kopce a chovajú vošky vysoko v korunách stromov. |
| `biome.steppe.name` | Dry steppe | Suchá step |
| `biome.steppe.blurb` | Hot, open grassland on loess and sand: seeds fall in summer, the midday sun burns, and a storm can bring shallow tunnels down. | Horúca otvorená step na spraši a piesku: v lete padajú semená, napoludnie páli slnko a búrka dokáže zrútiť plytké chodby. |
| `biome.town.name` | Town and house | Mesto a dom |
| `biome.town.blurb` | A warm Mediterranean courtyard of paving and walls next to a kitchen: rich food, cracks for nests, and people who notice ants. | Teplé stredomorské nádvorie z dlažby a múrov vedľa kuchyne: veľa jedla, škáry na hniezda a ľudia, ktorí si mravce všimnú. |

Notes for the client lane: "spraš" is Slovak for loess; "hrabanka" is the forest litter layer
(the common Slovak term in forestry); "kopec" is used for the wood-ant mound here, while the
glossary has "kopček" for the small soil mound of the garden. The SK blurbs use "hniezda" in the
town line as "nest sites" in general; if the glossary's "mravenisko" is wanted, use "škáry na
mraveniská" (TODO(sk-review)).

---

## 9. Keys: existing keys used, new keys needed

### 9.1 Existing keys and the values per environment

| Key | Garden | Forest | Steppe | Town | Where |
| --- | --- | --- | --- | --- | --- |
| `worldWidthCm` / `worldHeightCm` | 600 | 1,000 | 1,000 | 600 | biome file (A9§5.1) |
| `environment.temperatureC` (until M3) | 25 | 25 | 25 | 26 | biome file |
| `environment.seasonAmplitudeC` | 11.0 | 11.0 | 11.0 | 7.2 | biome file (or replaced by the monthly tables) |
| `environment.dayAmplitudeC` (summer) | 5.9 | 3.5 under canopy (5.9 × 0.6, *des*) | 5.9 | 3.0 | biome file |
| `environment.dayPeakHour` | 15 | 15 | 15 | 15 | biome file |
| `environment.nightFraction` | replaced by day lengths (§1.3) | | | | — |
| `environment.humidityFraction` (annual) | 0.70 | 0.78 | 0.65 | 0.72 | biome file |
| `soil.bands`, `stones`, `roots`, `groundwaterDepthCm`, `moistureBaseFraction` | N2§2.1 | §3.2 | §4.2 | §5.2 | biome file `soil` (N2§2.3 shape) |
| `pileRules` | §2.5 | §3.4 | §4.4 | §5.4 | biome file |
| `tuning.water.rainGroundwaterRiseCm` | 40 | 30 | 0 | 15 | needs a per-biome override (Q3) |
| `tuning.collapse.rainWetDepthCm` | 10 | 8 | 20 (sand 30) | 15 | per-biome override |
| `tuning.climate.moundBonusC` | 2 | 6 (thatch) | 2 | 0 (no mound) | per-biome or per-material (THATCH) |
| `tuning.climate.stoneBonusC` | 3 | 3 | 3 | 3 (slabs: see Q10) | unchanged |
| `tuning.climate.dailyDampingDepthCm` | 12 | 12 | 12 (loess, sand dry: 10–14) | 12 | unchanged |
| `tuning.climate.deepCoolingC` | replaced in M3 by `soilAnnualOffsetC` and the annual wave (E6) | | | | — |
| `tuning.climate.pupaPreferredC` | 28 | 29 (species) | 28 | 28 (species 26 survival) | per species later |
| species `foraging.maxRangeCm` | as *L. niger* file | 500 | 400 | 300 (`interNestMaxDistanceCm`) | species files |
| `materials.json` | — | THATCH 9 | LOESS 10, GRAVEL 11 | PAVING 12 | §2.3 |

### 9.2 New keys

| Key | Kind | Unit | First user | Note |
| --- | --- | --- | --- | --- |
| `climate.monthlyAirHighC[12]`, `monthlyAirLowC[12]`, `monthlyHumidityFraction[12]` | biome, sourced | °C, fraction | M3.1 | March first. |
| `climate.airOffsetC` | biome, design | °C | M3.1 | altitude |
| `climate.surfacePeakHour` | tuning | clock hour | M3.1 | 13 |
| `climate.dayLengthSummerHours`, `dayLengthWinterHours` | biome, sourced | hours | M3.1 | replaces `nightFraction` |
| `climate.soilAnnualOffsetC` | biome | °C | M3.1 | replaces `deepCoolingC` |
| `climate.annualDampingDepthCm` | tuning | cm | M3.1 | 220 (N2§5.1 has the value, `tuning.json` has no key yet) |
| `microclimate.sunOffsetC` | biome, rel; a calibration target for a test, not read by the sim | °C | M3.1 | |
| `microclimate.canopyCoverFraction`, `canopyHighDampingC`, `canopyLowLiftC` | biome | fraction, °C | M3.1 | forest |
| `microclimate.surfaces[].overAirMaxC` (lawn, bareSoil, darkPaving, lightPaving, litter, thatch, stone) | tuning or biome | °C | M3.1 | surface kind per height-map cell |
| `microclimate.aspectSunGainC` | tuning | °C | M3.1 + ADR-012 | slope and aspect |
| `weather.rainDaysPerYearCount`, `rainIntensityMeanFraction`, `heavyRainPerYearCount`, `rainInterceptionFraction`, `runoffToJointsRatio`, `drySpellPerYearCount`, `drySpellGameDays`, `frostDaysPerYearCount` | biome | counts, fractions | M3.2 | |
| `terrain.relief.{amplitudeCm, wavelengthCm, terraceStepCm}` | biome | cm | ADR-012 | |
| `terrain.features[]` `{ kind, perSquareMetreCount, sizeMinCm, sizeMaxCm, heightMinCm, heightMaxCm, region }` | biome | | ADR-012, M3.3 | kinds of §1.5 |
| `terrain.litterDepthMinCm`, `litterDepthMaxCm`, `vegetationHeightCm`, `bareGroundFraction`, `puddleDepressionsCount`, `canopyClearingRadiusCm` | biome | cm, fraction, count | ADR-012 | |
| `soil.variant` (`loess` \| `sand`) | biome | enum | M3.3 | steppe |
| `soil.cavityCount`, `cavityWidthCm`, `cavityHeightCm` | biome | count, cm | MS | town |
| `tuningOverrides` block | biome | | M3 | Q3 |
| `moundHeatCoreC`, `moundHeatCoreMinWorkersCount` | species mechanic (`moundHeatCore`, a new mechanic id 16) | °C, count | *Formica* | |
| `moundHeightMaxCm` | species or biome | cm | *Formica* | bounded by headroom |
| THATCH, LOESS, GRAVEL, PAVING rows | `materials.json` | | ADR-006 addendum | §2.3 |
| `indoorTemperatureC`, `indoorHumidityFraction` | biome | °C, fraction | M5 | town |
| item kind `resin`; carried type for nest material (needles) | protocol and sim | | *Formica* | Q8 |
| `biome.<id>.name`, `biome.<id>.blurb` | i18n | | client lane | §8 |

---

## 10. Open questions and review list

### 10.1 For the owner and the architect (ADR-012)

1. **Q1 Biome ids.** `garden`, `forest`, `steppe`, `town`. `town` replaces `garden_warm` (E4).
   Accept?
2. **Q2 Map size and cost.** Forest and steppe ask for 1,000 × 1,000 cm (2.8 × the field cells of
   today's map). If that is too costly, both work at 600 × 600 with 3 trunks (forest) and 3 seed
   patches (steppe); the trunk trails just get shorter.
3. **Q3 Per-biome tuning.** `rainGroundwaterRiseCm`, `rainWetDepthCm` and `moundBonusC` are global
   in `tuning.json`. A `tuningOverrides` block in the biome file, or move these keys into the
   biome (or the material) for good?
4. **Q4 Mound headroom.** The section has 32 headroom rows; wood-ant mounds are far taller in
   nature. Raise the headroom for the forest (64 rows), or keep the 30 cm cap and let the 3D view
   draw the mound taller than the sim section (a visual exaggeration)?
5. **Q5 Height map resolution and effects.** This file assumes relief changes water pooling
   (puddles), sun by slope (`aspectSunGainC`) and the view; it proposes no slope speed penalty
   (ants climb anything at this scale). If ADR-012 adds one, the forest's relief amplitude (30 cm)
   may need to drop.
6. **Q6 *Formica*.** There is no numbers file for *F. polyctena* or *F. rufa*. The forest's food
   supply (§3.4) supports about 900 *Formica* workers; the spec's boss colony needs more food or
   ADR-010 aggregates. Which species ships first (recommended *F. polyctena*, E2), and when?
7. **Q7 `garden_warm`.** Keep as an outdoor-only *Linepithema* variant, or drop in favour of
   `town`?
8. **Q8 Nest material.** Thatch mounds need workers to carry needles (and resin) to the mound:
   a carried type and a BUILD variant of DIG. Species mechanic or a general "mound material" in
   ADR-012?
9. **Q9 Warm biome and hibernation.** In the town, *L. niger* (playable there) never gets a cold
   winter; hibernation (M3.8) is then skipped. Fine for the game, or should temperate species
   lose something without winter?
10. **Q10 Slabs as heat stores.** A slab (PAVING) over a nest is a large stone. Should
    `stoneBonusC` apply under slabs (the classic *Tetramorium* and *Lasius* nest under paving), or
    does the M3 surface temperature already cover it?

### 10.2 Review checklist (myrmecologist, climatologist, soil physics)

- [ ] `overAirMaxC` per surface kind (§1.3): lawn 8, bare soil 20, dark paving 22, light paving
      12, litter 2, thatch 12, stone 15 °C (only the EPA paving ceiling is sourced).
- [ ] Seifert TMAX offsets used as habitat warmth (§1.3): fair use of the plot means?
- [ ] `soilAnnualOffsetC` 1 (open), 0 (forest), 2 (steppe, town).
- [ ] Canopy damping 3 °C on highs, +1 °C on lows (direction from `defrenne2019`).
- [ ] Rain intensity scale (20 mm per day = 1) and interception 0.25.
- [ ] Loess: wide dry spans and hydro-collapse when wet (§2.3); THATCH stability.
- [ ] Forest soil profile, litter depth 2–8 cm, groundwater 120 cm, tree density.
- [ ] Steppe: whether the Pannonian *M. structor* sites are drier than the Bratislava station;
      *Messor* nest depth and granary depth; midday foraging pause of *Messor* in summer.
- [ ] Town: paving build-up (6 cm slab, 4 cm sand, 25 cm gravel); moisture under slabs; the
      Argentine ant's lower temperature limits outdoors.
- [ ] Wood-ant mound: heat-core threshold (2,000 workers) and 22 °C; typical mound size in
      Central Europe.
- [ ] SK names and blurbs (§8), especially "Lesná hrabanka" and "kopec".

### 10.3 Research leads (not cited for any value)

- Stockan, J. A. & Robinson, E. J. H. (eds.) (2016). *Wood Ant Ecology and Conservation*.
  Cambridge University Press: mound sizes, foraging ranges, thermoregulation (cited inside
  `enwiki2026a`; not opened).
- Frouz, J. (2000) on nest moisture and daily temperature in *F. polyctena* nests (cited in
  `kadochova2014`; not opened).
- Seifert & Pannier (2007) on the calibration of TMAX (cited in `seifert2017`; not opened).
- Geotechnical sources on loess collapsibility (wetting-induced collapse) for the LOESS wet span.
