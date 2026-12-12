# Environment numbers: garden, forest floor, dry steppe and urban (ENV-C)

- Status: Draft for lane ENV-C of ADR-012 (terrain, environments and the 3D view, merged as
  `1779281` while this file was written; the brief called the lane ENV-D) and for the biome files
  of ADR-012 §3. Owner: game-designer.
- Date: 2026-12-10; §11 (S-TER decisions) added 2026-12-11; §12 (*L. niger* founding in all four
  environments, changes `forest_floor.json` and `steppe.json`) added 2026-12-12
- Read with: `docs/adr/012-terrain-environments-3d-view.md` (cited as A12§x; binding for the
  structure: biome ids, feature kinds, planes, rules); `docs/spec.md` §3, §6, §7, §9;
  `docs/adr/001-time-scales.md` with its addenda; `docs/adr/005-data-schema-and-units.md` §3
  (suffixes); `docs/adr/006-layers-underground-navigation.md` §3 (materials, ids 9–15 reserved);
  `docs/adr/009-species-and-biomes.md` §5 and its addendum; `docs/design/m2-nest-numbers.md`
  (cited as N2§x; soil, water and climate rules this file extends);
  `docs/design/species-messor-structor.md` (M§x); `docs/design/species-linepithema-humile.md`
  (L§x); `docs/design/species-research.md` (R§x); `docs/design/ux-direction.md` §8.2 (palette
  P2); `docs/design/bibliography.md`.
- Consumers: D-ENV (`biomes/{garden,forest_floor,steppe,urban}.json`, `surfaces.json`,
  `tuning.terrain`), then this lane's data pass after D-ENV merges (A12§9); S-TER (rules); M3.1
  clock and environment, M3.2 weather, M3.3 map generator; ART (`docs/design/environments-art.md`
  starts from the art notes here); UI-3D (i18n, §8); `materials.json` if the three proposed
  materials are accepted (§2.3).
- **No data JSON is changed by this file.** §9 maps every row to an A12 key, an existing key or a
  proposed new key.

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

### 0.2 Engine limits checked (ADR-012 and earlier)

| Limit | Where | Consequence here |
| --- | --- | --- |
| Terrain cell 2 cm, environment cell 16 cm, height unit ¼ mm (data in `Mm`), grade clamped at about ±63° | A12§2.1 | Relief is given in mm as octaves of value noise (A12§2.6); features smaller than 2 cm are not drawn as kinds (a joint is one 2 cm CRACK cell). |
| World ≤ 1,200 × 1,200 cm in ENV (*des*); generic bound 4,096 cm | A12§3.2, E8 | Garden and urban 600 × 600; forest floor and steppe 1,000 × 1,000 (§3.1, §4.1). |
| Feature kinds: the closed list of `surfaces.json`, ids 0–17, 18–63 reserved | A12§2.3 | §1.5 gives every per-kind value A12 asks for. One new kind is proposed: 18 TRUNK (no kind holds a tree today). |
| Height does not change the section ground line; mounds stay in the 32 headroom rows and are drawn as a bump in 3D | A12§2.5, ADR-006 §3.3 | A wood-ant mound taller than 30 cm does not fit in the section; the 3D view may draw it taller (Q4). |
| Stone cap: a nest column under STONE or PAVING gets STONE in its top `capDepthCm` rows | A12§2.5 | No PAVING material is needed (the earlier draft of this file proposed one). |
| Materials: ids 0–8 fixed, 9–15 reserved | ADR-006 §3.1 | Three new materials proposed: 9 THATCH, 10 LOESS, 11 GRAVEL (§2.3). |
| Climate in ENV: only `climate.temperatureC` is read; the rest is stored for M3.1 | A12§3.1 | The monthly tables and microclimate rows here are M3.1 inputs. |
| M3.1 surface temperature = `Tair + heatOffset(heatQ8) − shade(coverQ8)` | A12§2.4 rule 6 | The per-kind `heatOffsetC` and `coverFraction` of §1.5 feed it. |
| ≤ 16 nest rows, ≤ 4 entrances per nest | ADR-006, A9§3.1 | The urban supercolony keeps L§'s 12 nests. |
| One colour per map meaning (palette P2) | ux-direction §8.2 | Terrain and water must avoid the reserved hues: sugar sky blue `#56b4e9`, prey vermillion `#d55e00`, trail yellow `#f0e442`, home bluish green `#009e73`, no-entry pink `#cc79a7`, colony amber `#c27a00` and blue `#2a7fc0` (§1.6). |

### 0.3 Brief and earlier documents: what this file corrects or questions

| # | Where | Says | This file recommends | Why |
| --- | --- | --- | --- | --- |
| E1 | brief, environment 3 | "Dry steppe/desert (*Messor structor*)" | **Dry steppe** (Pannonian loess and sand grassland). Keep "desert" for `arid_saltpan` (*Cataglyphis*, ADR-009 O3). | *M. structor* s. str. is recorded from Austria, Czechia and Hungary (`steiner2018`), at its northern limit in Lower Austria (R§2.1): warm dry grassland and vineyards, not desert. A desert biome for it would contradict the field guide. |
| E2 | brief, environment 2; A12§13 E3 | "*Formica rufa*/*polyctena* group"; A12 recommends *F. fusca* first | Build the forest floor for the mound builders, play it first as ***Formica polyctena***, scaled down as every game colony is | The needle-thatch mound is the forest's signature (`enwiki2026a`, `kadochova2014`); *F. fusca* builds none (soil and stumps, R§2.1). Continental *F. rufa* is single-queen and founds by temporary social parasitism of *Serviformica* (`seifert2021`, `bwars2026d`), which needs a host on the map. *F. polyctena* is polygynous and polydomous (`seifert2021`) and reuses ADR-009 §3. The forest's food (§3.4) holds about 900 *Formica* workers, so no ADR-010 aggregate is needed for a playable colony; only the spec's boss colony of 100,000+ needs it. Owner decides (Q6). |
| E3 | brief, environment 4; A12§3.2 | "Urban/indoor (*Linepithema humile*)" | `urban` as a **Mediterranean** courtyard with a kitchen region (Barcelona normals), not a Central European town | The Argentine ant's European supercolonies are in southern Europe (`giraud2002`); the sourced brood optimum is 26 °C (`abril2010`). Central European outdoor winters would make the species' outdoor play implausible (no source for its frost limit was found; `verify`). |
| E4 | ADR-009 §5.1 | `garden_warm` as the *Linepithema* biome | Agree with A12§3.2 (E5 there): `urban` replaces `garden_warm` | One warm biome is enough; `urban` carries the paving, walls and kitchen the species needs. |
| E5 | N2§2.2 | M2 test schedule: 6 rain events per game year | M3 weather: **10 rain days per game year** in the garden, most of them light (§1.4) | The Bratislava normals give 136 days with ≥ 1 mm per real year (`enwiki2026f`): 136 × 28/365 = 10.4. The M2 schedule stays as a test fixture (the M2-BAL2 run grew 1,388–3,112 workers by game day 28 in 20 seeds under it, N2§16.3), and the M3 intensity mix (mean 0.15) is gentler than the M2 schedule (mean 0.58). |
| E6 | N2§5.1 `deepCoolingC` 8 | constant offset `Tdeep = Tsurf − 8` | In M3 replace by the annual mean soil temperature plus the damped annual wave (§1.3) | The deep soil follows the year, not the afternoon. |

---

## 1. Shared model: what every environment record holds

### 1.1 Biome file blocks (A12§3.1) and the M3.1 additions

A12§3.1 fixes the blocks `world`, `terrain`, `regions`, `soil`, `climate`, `rain`, `light`,
`pileRules` and the reserved `predators`. This file fills them per biome (§2–§5, collected in §9)
and proposes the following additions for M3.1 and M3.2, which ENV stores but does not read:

| Block | Proposed keys | Why |
| --- | --- | --- |
| `climate` | `monthlyAirHighC[12]`, `monthlyAirLowC[12]`, `monthlyHumidityFraction[12]` (March first), `airOffsetC`, `surfacePeakHour`, `dayLengthSummerHours`, `dayLengthWinterHours`, `soilAnnualOffsetC`, `canopyHighDampingC`, `canopyLowLiftC`; `indoorTemperatureC`, `indoorHumidityFraction` (urban) | A sinusoid fits both stations (§1.2), but a 12-entry table is as cheap and exact, and later biomes (a rainforest wet season) need it. `airOffsetC` moves a station to the site (altitude). Day lengths replace the single `light.nightFraction`. |
| `climate` (calibration only) | `sunOffsetC` | A target for an M3.1 test, not read by the sim (§1.3). |
| `rain` | `rainDaysPerYearCount`, `rainIntensityMeanFraction`, `heavyRainPerYearCount`, `rainInterceptionFraction`, `drySpellPerYearCount`, `drySpellGameDays`, `frostDaysPerYearCount` | For M3.2 weather, which replaces `rain.defaultEvents`. |
| `tuningOverrides` | per-biome values for keys that are global in `tuning.json` today: `water.rainGroundwaterRiseCm`, `collapse.rainWetDepthCm`, `climate.moundBonusC` | They depend on the soil and the nest form (Q3). |
| `soil` | `variant` (steppe: `loess` or `sand`), `cavityCount`, `cavityWidthCm`, `cavityHeightCm` (urban) | §4.2, §5.6. |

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
days ≥ 1 mm and humidity AEMET). Used by `urban`.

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
so `urban` adds no further heat-island offset.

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
| `aspectSunGainC` | 4 | 2–6 | °C added to the surface at noon on a 30° south-facing slope, × sin(slope) × cos(aspect) | campbell1998 | gen (direction), des (value) | yes | South slopes get more sun in the northern hemisphere. Computable from A12's `gradX`/`gradY` at load into the environment cell's `heatQ8`. Matters on the steppe bank. |
| `dayLengthSummerHours` / `dayLengthWinterHours` at 48° N | 16.0 / 8.4 | — | hours of daylight at the solstices | — | gen | no | Astronomical day length at the latitude of Bratislava (48.2° N). Replaces the single `nightFraction` (ADR-009 §5.1): night is 0.33 of the day in June, 0.65 in December. Garden, forest, steppe. |
| `dayLengthSummerHours` / `dayLengthWinterHours` at 41° N | 15.1 / 9.3 | — | hours | — | gen | no | Barcelona (41.4° N). Urban. |
| `soilAnnualOffsetC` (open ground) | 1 | 0–2 | °C, mean soil temperature at 1 m minus mean air | campbell1998, hillel1998 | gen | yes | Mean soil temperature in temperate open ground lies about 1–2 °C above mean air (sun on the ground, snow insulation in winter). Per environment in §2.4–§5.4. |
| `overAirMaxC` lawn (mown grass) | 8 | 4–12 | °C above air at full summer sun | campbell1998 | des | yes | A dense lawn transpires and stays nearer air temperature than bare soil. The order lawn < litter-free bare soil < dark paving is `gen`; the numbers are design values. |
| `overAirMaxC` bare dry soil, loess or sand | 20 | 15–30 | °C | campbell1998 | gen | yes | Dry bare ground in full sun is commonly 20–30 °C above air at midday (`gen`, textbook energy balance; no figure opened). July steppe: 28 + 20 = 48 °C at the surface. |
| `overAirMaxC` dark paving (asphalt, dark concrete) | 22 | 15–35 | °C | epa2026a | gen | yes | EPA: conventional asphalt reached up to 152 °F (67 °C) at midday in an Arizona pilot study. With Barcelona's August high of 29 °C, +22 gives 51 °C, below that ceiling. |
| `overAirMaxC` light paving (light concrete, stone flags) | 12 | 8–18 | °C | epa2026a | des | yes | EPA: cool pavements stayed 10–16 °F (6–9 °C) cooler than conventional ones in the same study; 22 − 10 = 12. |
| `overAirMaxC` leaf or needle litter, shaded | 2 | 0–4 | °C | seifert2017 | rel | yes | A thick dry litter layer is a strong insulator that hampers heat uptake by the soil (`seifert2017` §3.6.7). Under a closed canopy little sun reaches it. |
| `overAirMaxC` thatch mound surface, sunlit | 12 | 8–18 | °C | kadochova2014 | des | yes | Mounds absorb heat faster than underground nests, in sun and shade; the mound works as a solar collector, and ants clear shading grass from its south side (`kadochova2014`). Number `des`. |
| `overAirMaxC` stone top | 15 | 10–20 | °C | campbell1998 | des | yes | Sunlit stones heat through and keep heat into the evening (N2§1.5); the M2 `stoneBonusC` 3 under the stone stays the nest-side rule. |
| `sunOffsetC` (calibration target, not an added term: habitat warmth at 3.5 cm on a sunny summer day, relative to the garden) | garden 0; forest shade −5.8; forest clearing −0.5; steppe +3.7 (range +3.7 to +5.8); town 0 | — | °C | seifert2017 | rel | yes | Seifert's TMAX is the soil temperature at 35 mm on a standard radiation day (80 % of possible sunshine), the same method for every plot in Central Europe (`seifert2017` §3.6.1, Tables 4 and 6). Mean TMAX of the plots where each species nests: *L. niger* 24.5, *F. polyctena* 18.7, *F. rufa* 24.0, *Tetramorium caespitum* 28.2, *Formica cinerea* (warm sand) 30.3 °C. The differences are the targets the M3 model must reproduce at 3.5 cm (a headless check, `fm climate` or a unit test); they tune `overAirMaxC` and the canopy terms and are not added on top, which would count shade twice. Check of the values in this file: the July surface peak is 36 °C on the lawn, about 25 °C on shaded litter and 48 °C on bare loess; damped to 3.5 cm (swing × 0.75, N2§5.1) the differences come out near −6 and +5 °C. No *Messor* value exists, so the steppe uses *T. caespitum* (warm open ground) with *F. cinerea* as the upper range. Town: `urban` uses its own paving surfaces, so 0. |

### 1.4 Rain model per environment (M3.2)

| id | Garden | Forest floor | Steppe | Urban | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `rainDaysPerYearCount` | 10 | 10 | 10 | 4 | rain days per 28-day year | enwiki2026f, enwiki2026e | gen | no | 136 and 55 days with ≥ 1 mm per real year × 28/365. The monthly chance per game day is in §1.2. The steppe uses the same macroclimate as the garden (Bratislava lies in the Pannonian basin); its dryness is in the soil and the surface (§4). |
| `rain.mmPerGameHourAtFull` (A12) | 8 | 8 | 10 | 12 | mm per game hour at intensity 1 | — | gen (order), des (value) | yes | Heavy rain is about 8 mm per hour and more (`gen`, the usual meteorological class of heavy rain; not opened). The steppe's and the Mediterranean town's rain comes more often as short convective storms, so their full rate is higher. Rain enters the A12 runoff at this rate × intensity. |
| `rainIntensityMeanFraction` | 0.15 | 0.15 | 0.15 | 0.3 | mean intensity of one event | derived | des | yes | Mean rain per rain day / (full rate × 4.8 game hours, a 0.2 game-day event): Bratislava 574 / 136 = 4.2 mm → 4.2 / 38 = 0.11, raised to 0.15 so that ordinary showers still wet the top cells; Barcelona 572 / 55 = 10.4 mm → 10.4 / 58 = 0.18, raised to 0.3 for the autumn storms (Sep–Oct mean 16 mm per rain day; station mm and AEMET rain days, so an order of magnitude). |
| `edgeDrainFlag` (A12) | true | true | true | false | — | — | des | no | Water leaves at the map edge, except in the walled urban courtyard (puddles stay until they infiltrate or evaporate). |
| `heavyRainPerYearCount` (intensity 1) | 1 | 1 | 1 | 1 | events per game year | — | des | yes | One storm per year keeps rain a threat the player plans for (N2§15.3); the town's heavy event falls in game days 14–19 (September–October, the wettest months in Barcelona). |
| `rainInterceptionFraction` | 0 | 0.25 | 0 | 0 | fraction of rain held by the canopy | — | des | yes | A closed conifer canopy holds a share of a light rain (forestry literature reports tens of per cent; no source opened). Reduces intensity and delays wetting under trees. |
| `drySpellPerYearCount` / `drySpellGameDays` | 0 / — | 0 / — | 1 / 7 | 1 / 7 | events, game days | M§8.1 O7 | des | yes | Seven game days without rain and with food renewal × 0.3 on seed and nectar piles (ADR-009 addendum: `cutFood` event). Steppe in game days 9–16, town in game days 7–14 (July has 2 rain days in Barcelona). Corrected 2026-12-11 (§11.4 A3). |
| `frostDaysPerYearCount` (air below 0 °C) | 4 | 5 | 4 | 0 | game days | enwiki2026f, enwiki2026e | des | yes | Bratislava's mean daily low is below 0 °C from December to February (6.9 game days); a frost day is one whose low is below 0. The town: Barcelona city has frost "very rarely" (`enwiki2026e`). Hibernation (M3.8) runs over the winter anyway. |

### 1.5 Feature kinds: per-kind values for `surfaces.json` (A12§2.3)

All values are `des` and `verify: yes` unless a note says otherwise. **No published walking
speed of ants on these substrates was found** in this lane's search (Europe PMC, 2026-12-10);
the factors keep the order the brief and A12 give (paving and bare ground fastest, litter and
tall grass slowest). Heat offsets are the midday excess of the surface over air in full summer
sun (§1.3; M3.1 multiplies them by the sun height, so they are maxima). Cover is the fraction
of sun the kind itself blocks at ground level (canopy shade is `light.canopyShadeFraction`).
Infiltration orders follow soil physics (`gen`, hillel1998: sand ≫ loam ≫ clay, crusts and
paving near zero). **Revised 2026-12-11 (§11.6):** storm-time infiltration for SHORT_GRASS 10,
LEAF_LITTER, NEEDLE_LITTER and MOSS 10, PAVING 5; **revised again 2026-12-11 (§11.8):** FLOOR 1.
The table below keeps the first-pass values.

| Id | Kind | `walkSpeedFraction` | `blocksFlag` | `nestSiteFlag` | `capMaterial` / `capDepthCm` | `coverFraction` | `heatOffsetC` | `infiltrationMmPerGameHour` | `heightProfile` | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | BARE | 1.0 | no | yes | — | 0 | 20 | 10 | none | A12 fixes walk 1. Dry bare soil 20–30 °C over air at noon (`gen`, campbell1998). |
| 1 | SHORT_GRASS | 0.85 | no | yes | — | 0.3 | 8 | 15 | none | Mown turf: a forest of stems at ant scale, but short. Transpiring turf stays near air temperature. |
| 2 | TALL_GRASS | 0.5 | no | yes | — | 0.8 | 3 | 15 | none | Tussocks: slow, shady. Height for the 3D view comes from the placement rule. |
| 3 | LEAF_LITTER | 0.6 | no | yes | — | 0.6 | 2 | 20 | none | A maze of leaves. A thick dry litter layer insulates the soil (`seifert2017` §3.6.7, `rel`): low heat. |
| 4 | NEEDLE_LITTER | 0.7 | no | yes | — | 0.4 | 2 | 25 | none | Finer than leaf litter, easier to cross; the *Formica* mound material (§3.6). |
| 5 | MOSS | 0.8 | no | yes | — | 0.2 | 1 | 30 | none | A sponge: takes water fast, stays moist. |
| 6 | STONE | 0.9 | no | no | STONE / 5 | 0 | 15 | 0 | dome | Smooth top, a small detour. 5 cm cap: the garden's stones are 3–15 cm; under the cap `stoneBonusC` 3 (N2§5.1) applies. |
| 7 | GRAVEL | 0.75 | no | yes | — | 0 | 12 | 60 | none | Pebbles are boulders to an ant. Drains fast. |
| 8 | SAND | 0.8 | no | yes | — | 0 | 20 | 50 | none | Loose grains slip under the feet; hot. Antlion pits only here (`enwiki2026d`). |
| 9 | LOG | 0.9 | no | no | — | 0.5 | 5 | 0 | cylinder | Ants run along it; it sheds water to its sides. Logs 15–40 cm diameter. |
| 10 | ROOT | 0.8 | no | no | — | 0.1 | 3 | 0 | dome | Ridges 3–8 cm high. |
| 11 | PLANT | 0.5 | no | yes | — | 0.7 | 2 | 15 | none | Herb or shrub base; climbing waits for M3.4 (A12 E9). |
| 12 | PAVING | 1.0 | no | no | STONE / 6 | 0 | 18 | 1 | none | A slab is several cm thick (§5.2). Heat between light (12) and dark (22) paving; EPA measured up to 67 °C on asphalt (`epa2026a`, `gen`). Water runs off to CRACK and BARE cells (A12 runoff). Ants may also walk faster on smooth ground than 1.0 allows; A12 caps the factor at 1, so BARE and PAVING share the top. |
| 13 | CRACK | 0.9 | no | yes | — | 0 | 15 | 40 | none | Sand-filled joint: the only diggable way under paving; takes the paving's runoff, so it floods first (§5.2). |
| 14 | WALL | — | yes | no | — | — | — | 0 | none | House walls, kerb faces, bins and benches (as blocking footprints until objects exist). |
| 15 | FLOOR | 1.0 | no | no | — | 1.0 | 0 | 0 | none | Indoor tiles: no sun. Its temperature is `indoorTemperatureC` (§5.3) once M3.1 reads it. |
| 16 | WATER | — | yes | no | — | — | — | — | none | Garden pond only. |
| 17 | DRY_CRUST | 0.95 | no | yes | — | 0 | 20 | 3 | none | Steppe surface crust on loess: water runs off it into hollows, as on paving but less. |
| 18 (*new*) | TRUNK | — | yes | no | — | 1.0 | 0 | 0 | cylinder | Proposed kind for a living tree trunk (20–60 cm): blocks until arboreal movement exists; a honeydew pile sits at its base (§3.4). Without it, trees can only be LOG or WALL footprints. |

**`tuning.terrain` values (A12§2.4).**

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `slopeSpeed` uphill breakpoints | grade 0 → 1.0; 30° (`gradQ6` 37) → 0.85; 45° (64) → 0.7; 63° (127) → 0.55 | — | speed fraction | — | des | yes | Ants climb vertical faces, so slope never stops them; it slows them. Linear between breakpoints. |
| `slopeSpeed` downhill breakpoints | 0 → 1.0; 30° → 1.0; 45° → 0.9; 63° → 0.8 | — | speed fraction | — | des | yes | Steep descents need grip too. |
| `waterBlockDepthMm` (`waterBlockDepthHq`) | 2 | 1–4 | mm (8 hq) | — | des | yes | About the height of a 4 mm worker's body above the ground; deeper water is not entered. |
| `wadeSpeedFraction` (`wadeSpeedQ8`) | 0.4 | 0.2–0.6 | speed fraction | — | des | yes | Shallow film: slow and slippery. |
| `surfaceDrownHazardPerGameHour` | 0.1 | 0.05–0.2 | probability per game hour | N2§2.2 | des | yes | Twice the nest value (0.05): moving water on the surface. Diel class (N2§0.1). |
| `entranceFloodDepthMm` (`entranceFloodDepthHq`) | 2 | 1–4 | mm | — | des | no | Water at an entrance deeper than an ant's body runs in. |
| `evapMmPerGameHour` (`evapHq` until M3.1) | 0.3 | 0.1–0.6 | mm per game hour | — | des | yes | A 3 mm puddle on paving dries in about 10 game hours (5 min at 1×): the next morning. The converter needs an accumulator, because 0.3 mm per game hour is 0.2 hq per 50-tick cadence. |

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

### 2.1 Terrain (A12 `world` and `terrain` blocks)

`worldWidthCm` × `worldHeightCm` 600 × 600 (as today, `des`); entrance at the map centre.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `relief.baseMm` | 500 | — | mm | — | des | no | Base above zero so that the pond and basins can sit below it. |
| `relief.octaves` | `{150 cm, ±30 mm}`, `{40 cm, ±8 mm}` | amplitude 15–50 mm | — | — | des | no | A lawn is nearly flat: about 6 cm peak to trough. Relief is cosmetic here. |
| `basins` | 2 × radius 10–25 cm, depth 20 mm | 1–4 | count, cm, mm | — | des | no | Puddle beds in the lawn; fill in rain of intensity ≥ 0.5 (A12 runoff), dry in about 10 game hours. |
| `pondDepthMm` | 200 | 100–300 | mm | — | des | no | The A12 "pond edge" (spec §3 pond zone). |

| Rule (in file order) | `kind` | `mode` | `over` | Amount | Size / height | Region | conf | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Lawn | SHORT_GRASS | `noise` | BARE | cover 0.9 | — | `any` | des | Base turf; the rest stays BARE (bed soil, molehills). |
| 2 Beds | PLANT | `rect` | SHORT_GRASS, BARE | 2 beds, 15–25 % of the map | plants 20–80 cm; 0.3 aphid hosts per m² of bed | `beds` | des | Roses and beans for M3.6 aphids. |
| 3 Tufts | TALL_GRASS | `scatter` | SHORT_GRASS | 0.3 per m² | 10–25 cm, 15–30 cm high | `any` | des | Unmown edges. |
| 4 Path | PAVING | `rect` | all ground kinds | one strip 60 cm wide | slabs 40 × 40 cm | `path` | des | The spec's patio zone in miniature; a *Tetramorium* rival likes it. |
| 5 Path joints | CRACK | `joints` | PAVING | 40 cm grid | one cell | `path` | des | |
| 6 Stones | STONE | `scatter` | grass kinds, BARE | 0.5 per m² | 3–15 cm, dome 2–8 cm | `any` | des | About 18 stones: 3–5 good nest sites under sun-warmed stones (*L. niger*, N2§4.1, `seifert2017`). |
| 7 Tree | TRUNK (or WALL footprint until TRUNK exists) | `scatter` | all | 1 per map | 20–40 cm | `edge` | des | Old tree: tree aphids, later *L. fuliginosus*. |
| 8 Log | LOG | `scatter` | grass kinds | 0–1 per map | 15–25 cm × 100–200 cm | `edge` | des | |
| 9 Pond | WATER | `rect` | all | 1, 80 × 120 cm | — | `pond` | des | A12 garden. |

Vegetation height for the view: lawn 3–8 cm (the mower, M5, resets it).

### 2.2 Soil column

Unchanged from N2§2.1 (default `garden`, scenario `m2-nest`): topsoil to 25 cm, transition to 60,
clay-rich subsoil to 200; stones 6 per m² of section, radius 1–6 cm; woody roots 2 per m to 50 cm;
groundwater 150 cm (heavy rain +40 cm, N2§2.2); `moistureBaseFraction` 0.6. Diggability and
collapse: topsoil fast but falls when dry or rain-wet over 4–8 cm spans, clay slow and stable,
perched water on clay floors (N2§1). `rainWetDepthCm` 10. **Under the path:** the A12 stone cap
(STONE, 6 cm) over SAND bedding 6–10 cm, then the garden bands (as `urban`, §5.2, but one strip).

### 2.3 New materials (for the forest floor and the steppe)

Rows in the format of N2§1.1; ids proposed for ADR-006 §3.1's reserved range. (Paving needs no material: A12's stone cap writes STONE under PAVING.) All `des` except
where a note says otherwise; reasons per row.

| Material | Id | `grainDigS` | `moistureDigFactorQ8` dry / moist / wet | `spanDryCm` | `spanMoistCm` | `spanWetCm` | `drainageCmPerGameDay` | `heatStoreRatio` | diggable | passable when dug | anchor |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| THATCH | 9 | 0.8 | 256 / 256 / 320 | 4 | 4 | 3 | 60 | 0.4 | yes | yes | no |
| LOESS | 10 | 2.5 | 448 / 256 / 320 | 14 | 10 | 2 | 15 | 0.9 | yes | yes | no |
| GRAVEL | 11 | 6.0 | 256 / 256 / 256 | 3 | 4 | 3 | 150 | 1.1 | yes | yes | no |

| id | note | conf | verify |
| --- | --- | --- | --- |
| THATCH | Needles, twigs and resin of a wood-ant mound. Loose, light, carried rather than dug (0.8 s, faster than LOOSE 1.0 because the pieces are separate). Spans 4/4/3: interlocked needles bound with resin make the nest "less prone to collapse" and more weatherproof (`enwiki2026a`, citing Brütsch & Chapuisat 2014 and others), so better than LOOSE (1/3/1). Sheds water fast (60). Heat store 0.4: an insulator, which is how mounds hold a heat core (`kadochova2014`). Builds the mound above ground (§3.6). | des | yes |
| LOESS | Wind-blown silt, the Pannonian steppe soil. Homogeneous, porous, with vertical capillaries, so it stands in **steep or vertical faces** and is easily excavated (`enwiki2026c`): wide dry spans (14) and slow-ish digging when dry (factor ×1.75). Loess is a classic collapsible soil that loses strength when soaked (`gen`, geotechnical textbook knowledge; not opened): wet span 2, so a storm is the one real threat to a deep steppe nest (§4.2). | gen (stands, collapses when wet); des (numbers) | yes |
| GRAVEL | Road and paving sub-base, river terraces. Pebbles bigger than an ant can lift; ants move fines between them (6.0 s per grain, slow). Very fast drainage (150, above SAND 80). Rooms hardly hold (3/4/3). | des | yes |

**Section colours (nest view, both themes):** THATCH warm dark brown with needle strokes; LOESS
pale yellow-buff (lighter than topsoil, a classic loess colour); GRAVEL grey with rounded
pebbles. The STONE cap under paving keeps the STONE colour.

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
| Antlion | ambusher | only on SAND cells | pits | `enwiki2026d` |
| Birds (blackbird), toad | vertebrate area event | 1 per 2–4 game days in daylight | eat foragers in an area | spec §7 |
| Lawnmower | human | every 0.54 game days or weekly (ADR-001 point 8) | resets grass height, kills exposed ants, flattens mounds | spec §9 |
| Rain | weather | 10 per year (§1.4) | collapse, perched water, drowning (N2§2.2) | N2 |

### 2.7 Species and behaviour

| Species | Role | Behaviour here | source |
| --- | --- | --- | --- |
| *Lasius niger* | player | Soil nest with a small crater or mound, often under a stone or the path edge; mass-recruitment trails to aphids and prey 40–200 cm; open, sunny ground (shrub and tree cover class 1.5 of 9, `seifert2017` Table 6) | `seifert2017`, N2§4.1 |
| *Tetramorium caespitum* | rival | Under paving and stones, warm open ground (TMAX 28.2) | `seifert2017`, `moss2022` |
| *Messor structor* | playable here in the `dryPatch` (ADR-009) | granary game; garden is its second biome | M§5.2 |
| *Linepithema humile* | playable (fallback) | at 25 °C; its home is `urban` | L§3.1 |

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

## 3. Forest floor (`forest_floor`, *Formica polyctena* / *F. rufa* group)

A Central European mixed conifer forest with a sunny clearing. Wood ants build thatch mounds in
woodland where sun reaches them, often against a stump (`enwiki2026a`); the *F. rufa* group avoids
pure beech woods when it can (`seifert2017` §4.2.10).

### 3.1 Terrain (A12 `world`, `terrain` and `light` blocks)

`worldWidthCm` × `worldHeightCm` 1,000 × 1,000 (range 600–1,200, `des`): wood ants forage far
(trails up to 100 m, `enwiki2026a`); 10 m holds a mound, 3–5 trees and the trunk trails between
them. Entrance at the clearing edge.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `relief.baseMm` | 1,000 | — | mm | — | des | no | |
| `relief.octaves` | `{300 cm, ±150 mm}`, `{120 cm, ±80 mm}`, `{30 cm, ±20 mm}` | — | — | — | des | yes | About 30 cm of pit-and-mound microrelief from fallen trees, root plates and old stumps: much rougher than a lawn. |
| `basins` | 2 × radius 15–40 cm, depth 60 mm | 1–4 | count, cm, mm | — | des | no | Wet hollows of old root plates, mossy. |
| `light.canopyShadeFraction` | 0.7 overall; 0 in a clearing of radius 150–250 cm | 0.5–0.9 | fraction | seifert2017 | rel | yes | *F. rufa* plots: shrub and tree cover class 6.25 (about 0.6), *F. polyctena* 7.67 (about 0.8) of Seifert's 9 classes (`seifert2017` Tables 5 and 6). A12 has one value per biome; the clearing needs a region (Q5). |
| `light.nightFraction` | 0.33 (June) to 0.65 (December) | — | fraction of the day | — | gen | no | 48° N; one value in A12, a seasonal pair proposed (§1.1). |
| Litter depth (reference for the walk and heat values) | 2–8 cm under conifers, thin in the clearing | 1–10 | cm | — | des | yes | L and F layers. Thick litter insulates the ground (`seifert2017` §3.6.7). Not a key: A12 has litter as a kind, not a depth. |

| Rule (in file order) | `kind` | `mode` | `over` | Amount | Size / height | Region | conf | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Needle floor | NEEDLE_LITTER | `noise` | BARE | cover 0.7 | — | `any` | des | Under the conifers. |
| 2 Leaf floor | LEAF_LITTER | `noise` | BARE | cover 0.8 of the rest | — | `any` | des | Under the broadleaves; the *F. rufa* group avoids pure beech woods (`seifert2017` §4.2.10), so leaves are the minority. |
| 3 Moss | MOSS | `noise` | litter kinds | cover 0.2 | — | `any` | des | In hollows. |
| 4 Clearing | TALL_GRASS, PLANT | `noise` | litter kinds | cover 0.5 inside the clearing | bilberry and ferns 20–40 cm, 1 per m² | `clearing` | des | The sun patch for the mound. |
| 5 Trunks | TRUNK | `scatter` | all | 0.04 per m² (4 per map) | 20–60 cm | `any` outside the clearing | des | About 400 stems per hectare, a mature stand (`gen`, order of magnitude). Each is an aphid source (§3.4). |
| 6 Stumps | LOG (dome) | `scatter` | litter kinds | 0.02 per m² | 20–50 cm, 10–40 cm high | `any` | des | The player's mound starts against one (`enwiki2026a`: mounds often against a rotting stump). |
| 7 Logs | LOG | `scatter` | litter kinds, MOSS | 0.02 per m² | 15–40 cm × 100–400 cm | `any` | des | Bridges, shade and prey stores. |
| 8 Roots | ROOT | `scatter` | litter kinds | 1 ridge per m² near trunks | 30–150 cm long, 3–8 cm high | near TRUNK | des | Radiating from trunks. |
| 9 Stones | STONE | `scatter` | litter kinds | 0.2 per m² | 5–30 cm | `any` | des | |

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
| Prey (caterpillars, sawfly larvae, spiders, beetles) | `prey` piles, one near each log and two in the litter | 4 piles × 34 mg per game day, cap 68 mg (1.5 × garden), radius 15 cm (§12.5) | all season; a caterpillar pulse in game days 5–9 (May–June) at × 2 | seifert2017, enwiki2026a | rel (diet), des | Voracious predators and scavengers (`enwiki2026a`). |
| Elaiosome seeds (violets, wood anemone) | `prey` at 2 small piles (fat and protein appendage) | 2 × 10 mg per game day | spring only, game days 1–5 | spec §6 | des | Seed dispersal by ants; a spring bonus. |
| Near-nest herbs and litter for an *L. niger* founding (§12) | `nectar` 2 piles at 35–60 cm in the clearing (nectar and honeydew of aphids on clearing herbs, one game form); `prey` 3 piles at 40–70 cm, radius 20 cm (springtails, small arthropods in the litter) | nectar 2 × 46.9 mg per game day, cap 93.8 mg; prey 3 × 22.5 mg per game day, cap 45 mg (the garden's near piles) | all season (no calendar yet, §11.4 A2) | bwars2026a (aphid tending at the nest), design-env-numbers | des | Added 2026-12-12: without them the founding colony of *L. niger* starved in 19 of 20 seeds (§12). Removed or made `Formica`-only when the species picker (spec, after M5) gives the forest its own player. |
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

### 4.1 Terrain (A12 `world` and `terrain` blocks)

`worldWidthCm` × `worldHeightCm` 1,000 × 1,000 (range 600–1,200, `des`): seed patches are spread
out and harvester trunk trails are long (game `foraging.maxRangeCm` 400, `des`; no *Messor*
range figure found).

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `relief.baseMm` | 1,000 | — | mm | — | des | no | |
| `relief.octaves` | `{600 cm, ±150 mm}`, `{150 cm, ±50 mm}`, `{40 cm, ±10 mm}` | — | — | — | des | no | Rolling ground with hummocks; the long octave stands in for a loess bank. |
| terrace step (*not in A12*) | 30 cm, one bank across the map | 0–50 | cm | enwiki2026c | des | yes | Loess stands in steep faces (`enwiki2026c`). A12 has no step profile; a 4th octave of long wavelength gives a slope, not a bank. A south-facing bank is the warm nest site (`aspectSunGainC`, §4.3). Proposal for S-TER: a `step` relief term (Q5). |
| `basins` | 1 × radius 20–40 cm, depth 15 mm | 0–2 | count, cm, mm | — | des | no | A crusted hollow that holds a puddle for a few game hours after a storm. |
| `pondDepthMm` | none | — | — | — | des | no | |

| Rule (in file order) | `kind` | `mode` | `over` | Amount | Size / height | Region | conf | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Crust | DRY_CRUST | `noise` | BARE | cover 0.5 | — | `any` | des | Loess crust between plants; sheds water into hollows. |
| 2 Tussocks | TALL_GRASS | `scatter` | BARE, DRY_CRUST | 4 per m² | 10–30 cm, 20–60 cm high | `any` | des | Feather grass and fescue; the seed sources in season (§4.4). |
| 3 Herbs | PLANT | `scatter` | BARE, DRY_CRUST | 0.8 per m² | 10–40 cm | `any` | des | Thistles and herbs: nectar, a few aphids. |
| 4 Sand patches | SAND | `noise` | BARE, DRY_CRUST | 2 patches of 100–200 cm (cover 0.06) | — | `any` | des | Antlion pits (§4.5); on the `sand` soil variant, cover 0.6 (a second rule with `soilVariant`, §11.3). |
| 5 Gravel | GRAVEL | `scatter` | BARE, DRY_CRUST | 0.1 per m² | 20–60 cm | the bank | des | On the bank edge. |
| 6 Stones | STONE | `scatter` | BARE, DRY_CRUST, GRAVEL | 0.3 per m² | 3–20 cm | `any` | des | |

The rest stays BARE: about 45 % bare ground, 30–60 % (`des`, `verify`). Vegetation height for
the view: 15–60 cm.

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
| Dry spell | 1 per year, 7 game days, game days 9–16 (corrected, §11.4 A3) | — | — | M§8.1 O7 | des | yes | §1.4; seed piles renew at × 0.3. |

### 4.4 Food

| Source | Game form | Value | Renewal and season | source | conf | note |
| --- | --- | --- | --- | --- | --- | --- |
| Grass and herb seeds | `seeds` piles at tussock groups | 5 piles × 300 mg seed per game day, cap 1.5 g (M§5.2 pile, 5 instead of 3 because the steppe has no other food) | seed fall game days 7–16 (June to September) at × 1, game days 16–21 at × 0.3, otherwise 0; the granary carries the colony through | M§5.2 | des | Granivore (`steiner2018`, M§5.1). Out of season the colony lives from the granary, the core *Messor* game (spec §7 "drought-proof economy"). |
| Insects (grasshoppers, beetles, dead insects) | `prey` | 2 piles × 15 mg dry prey per game day (M§5.2) | game days 3–18 | M§5.2 | des | Protein supplement (M§5.1 weight 0.5). |
| Nectar, aphids on herbs | `nectar` | 1 pile × 10 mg per game day | flowering game days 2–14 | M§5.1 | des | Minor. |
| Near-nest herbs and ground for an *L. niger* founding (§12) | `nectar` 2 piles at 35–60 cm (the row above, moved to the nest and sized for *L. niger*); `prey` 3 piles at 40–70 cm | nectar 2 × 46.9 mg per game day, cap 93.8 mg; prey 3 × 22.5 mg per game day, cap 45 mg | all season (§11.4 A2) | bwars2026a, design-env-numbers | des | Added 2026-12-12 (§12). *Messor* (M§) does not need them; they go with the species picker. |

Supply in season: 1.5 g seed per game day, 4.3 × the 1,000-worker demand of M§5.2 (346 seeds of
1 mg), so a colony can fill its granary (`granaryBufferGameDays` 10, M§4.2) over a summer and
must live on it for the 12 game days without seed fall.

### 4.5 Predators, competitors, hazards

| Threat | Template | Frequency (design) | Effect | source |
| --- | --- | --- | --- | --- |
| Midday heat on bare ground | environment | daily in summer | surface above *Messor*'s `optimumHighC` 32 °C (M§5.1) from about 10:00 to 17:00 in July; foragers caught out die above the lethal temperature once M3 heat death exists | §4.3, A9§1.2 `heatDeath` |
| Antlion pits | ambusher | 3–6 pits per sand patch, 2–5 cm across, only on SAND | kill single foragers; trails learn to avoid them | `enwiki2026d`, spec §7 |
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

## 5. Urban courtyard and kitchen (`urban`, *Linepithema humile*)

A Mediterranean courtyard: paving with sand-filled joints, a house wall with a door gap to
the kitchen, planters, one street tree, a bin. Warm all year; humans and their food set the pace.

### 5.1 Terrain (A12 `world` and `terrain` blocks)

`worldWidthCm` × `worldHeightCm` 600 × 600 (L§0.1 sized budding to this map: bud ring
60–150 cm). The kitchen is a FLOOR region on layer 0 (A12 E6); the real indoor layer comes with
M5.1.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `relief.baseMm` | 500 | — | mm | — | des | no | |
| `relief.octaves` | `{200 cm, ±5 mm}` | 0–10 mm | — | — | des | no | Settled paving: flat with shallow low spots. |
| `basins` | 3 × radius 15–40 cm, depth 8 mm | 2–5 | count, cm, mm | — | des | no | Low spots on paving where rain puddles stand (no edge drain, §1.4). |

| Rule (in file order) | `kind` | `mode` | `over` | Amount | Size / height | Region | conf | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Courtyard paving | PAVING | `rect` | all | 70 % of the map | slabs 40 × 40 cm, 6 cm thick (cap) | `courtyard` | des | |
| 2 Joints | CRACK | `joints` | PAVING | 40 cm grid | one 2 cm cell | `courtyard` | des | Real joints are a few mm; the game cell is 2 cm. |
| 3 Old cracks | CRACK | `scatter` | PAVING | 1 per m² | 10–40 cm lines | `courtyard`, wall foot | des | Extra entrance sites for a species that digs poorly (§5.6). |
| 4 Tree pit | BARE, then PLANT | `rect` | PAVING | 1 pit, 100 × 100 cm | — | `pit` | des | Soil and one street tree (TRUNK, 20–40 cm, rule 5). |
| 5 Street tree | TRUNK | `scatter` | BARE | 1 | 20–40 cm | `pit` | des | Main honeydew source (§5.4). |
| 6 Planters | PLANT on BARE | `scatter` | PAVING | 3 per map | 30–60 cm | `courtyard` | des | Pots with damp soil: aphids, scale insects. |
| 7 Kerb | WALL | `line` | PAVING | 1 line along the street edge | 12 cm high, with a gap every 200 cm | `edge` | des | A12 has no climbable step yet: the kerb blocks except at its gaps (Q5). |
| 8 House wall | WALL | `line` | all | 1 line along one map edge, door gap 80 cm | 300 cm high in the 3D view | `house` | des | spec §3: "cracks and door gaps". |
| 9 Kitchen | FLOOR | `rect` | all | 300 × 200 cm inside the wall | — | `kitchen` | des | Counter as a WALL `line` with a gap; crumbs as piles (§5.4). |
| 10 Bin, bench | WALL | `scatter` | PAVING | 1 each | 40–60 cm | `courtyard` | des | Blocking footprints until objects exist; the bin is a food source. |

### 5.2 Soil column (under the slabs)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| band 1 | 0–6 STONE, written by the A12 stone cap under PAVING (`capDepthCm` 6); the soil bands start below it | 5–8 | cm | A12§2.5 | gen | yes | A paving slab or block is several centimetres thick (`gen`, construction practice). Under CRACK cells the column has no cap, so band 2 sand reaches the surface. |
| band 2 | 6–10 SAND | 3–5 | cm | — | gen | yes | Sand bedding layer; joints are SAND to the top. This warm, moist, diggable layer under the slabs is the nest site. |
| band 3 | 10–35 GRAVEL | 15–30 | cm | — | gen | yes | Sub-base. |
| band 4 | 35–100 LOOSE 0.5, CLAY 0.3, SAND 0.2 | — | cm | — | des | no | Old fill with rubble. |
| band 5 | 100–200 CLAY 0.7, SAND 0.3 | — | cm | — | des | no | |
| `stones.perSquareMetreCount` / radius | 15 / 1–8 (rubble in band 4) | — | per m², cm | — | des | no | |
| wall foundation | BEDROCK column under the wall to 100 cm, as wide as the wall (the WALL cap, §11.2) | 50–150 | cm | — | des | yes | Impassable; its foot is a crack line. |
| `groundwaterDepthCm` | 300 | 200–400 | cm | — | des | no | Below the section. |
| `moistureBaseFraction` | 0.5 | 0.4–0.6 | fraction | — | des | yes | Slabs block evaporation, so the sand under them stays moist in a dry climate (`des`). |
| runoff to joints | from the A12 runoff: PAVING infiltrates 1 mm per game hour, CRACK 40 (§1.5), so the slabs' water collects in the joints | — | — | A12§2.4 | des | yes | This is why `urban` floods despite little rain, and why the Argentine ant moves into houses in heavy rain (`enwiki2026b`). With no edge drain the courtyard's water stays until it infiltrates. |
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
| Kitchen (FLOOR region on layer 0 in ENV; the indoor layer from M5.1) | `human` crumbs and spills | 1–3 sources × 40 mg per game day, rich in both nutrients | meals at fixed game hours (spec §9) | spec §9 | des | The greed trap: awareness rises with visible trails (spec §9). |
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

| | Garden | Forest floor | Dry steppe | Urban |
| --- | --- | --- | --- | --- |
| Biome id | `garden` | `forest_floor` | `steppe` | `urban` |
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
| `biome.forest_floor.name` | Forest floor | Lesná hrabanka (proposal; shipped as "Lesná pôda", see the note below) |
| `biome.forest_floor.blurb` | Shady conifer forest with logs, roots and deep needle litter, where wood ants build sun-warmed mounds and farm aphids high in the trees. | Tienistý ihličnatý les s kmeňmi, koreňmi a hrubou vrstvou ihličia, kde si lesné mravce stavajú slnkom vyhrievané kopce a chovajú vošky vysoko v korunách stromov. |
| `biome.steppe.name` | Dry steppe | Suchá step |
| `biome.steppe.blurb` | Hot, open grassland on loess and sand: seeds fall in summer, the midday sun burns, and a storm can bring shallow tunnels down. | Horúca otvorená step na spraši a piesku: v lete padajú semená, napoludnie páli slnko a búrka dokáže zrútiť plytké chodby. |
| `biome.urban.name` | Town and kitchen | Mesto a kuchyňa |
| `biome.urban.blurb` | A warm Mediterranean courtyard of paving and walls next to a kitchen: rich food, cracks for nests, and people who notice ants. | Teplé stredomorské nádvorie z dlažby a múrov vedľa kuchyne: veľa jedla, škáry na hniezda a ľudia, ktorí si mravce všimnú. |

Notes for the client lane: "spraš" is Slovak for loess; "hrabanka" is the forest litter layer
(the common Slovak term in forestry); "kopec" is used for the wood-ant mound here, while the
glossary has "kopček" for the small soil mound of the garden. The SK blurbs use "hniezda" in the
urban line as "nest sites" in general; if the glossary's "mravenisko" is wanted, use "škáry na
mraveniská" (TODO(sk-review)).

Resolved 2026-12-12 (owner's native review): the shipped biome names in `sk.ts` are approved as
they are: "Záhrada", "Lesná pôda" (forest floor, in place of the "Lesná hrabanka" proposed
above), "Step" and "Nádvorie" (urban). Also approved: the surface names "Suchá kôra" and
"Kmeň na zemi", the ground card "Terén" (kept over "Zem"), "Povrch", "Hĺbka vody", the 3D tilt
wording and "Pohľad" (view setting). The blurbs above are not in the catalog yet and stay open,
as do "spraš" and "kopec".

---

## 9. Keys: existing keys used, new keys needed

### 9.1 Existing keys and the values per environment

| Key | Garden | Forest floor | Steppe | Urban | Where |
| --- | --- | --- | --- | --- | --- |
| `world.worldWidthCm` / `worldHeightCm` | 600 | 1,000 | 1,000 | 600 | A12§3.1 |
| `climate.temperatureC` (until M3.1) | 25 | 25 | 25 | 26 | biome file |
| `climate.seasonAmplitudeC` | 11.0 | 11.0 | 11.0 | 7.2 | biome file (or replaced by the monthly tables) |
| `climate.dayAmplitudeC` (summer) | 5.9 | 3.5 under canopy (5.9 × 0.6, *des*) | 5.9 | 3.0 | biome file |
| `climate.dayPeakHour` | 15 | 15 | 15 | 15 | biome file |
| `light.nightFraction` | 0.33–0.65 (seasonal pair proposed) | same | same | 0.37–0.61 | A12§3.1 |
| `light.canopyShadeFraction` | 0.1 (one tree) | 0.7 (clearing 0) | 0 | 0.05 | A12§3.1 |
| `rain.mmPerGameHourAtFull`, `edgeDrainFlag` | 8, true | 8, true | 10, true | 12, false | A12§3.1 (§1.4) |
| `rain.defaultEvents` | 10 per year, mean intensity 0.15, one at 1 | same, × 0.75 (interception) | 10, mean 0.15, one at 1; dry spell gd 9–13 | 4, mean 0.3, one at 1 in gd 14–19 | A12§3.1, until M3.2 |
| `terrain.relief`, `basins`, `rules`, `pondDepthMm` | §2.1 | §3.1 | §4.1 | §5.1 | A12§3.1 |
| `surfaces.json` per-kind values | §1.5 | | | | A12§2.3 |
| `tuning.terrain` (`slopeSpeed`, wade, block, drown, entrance flood, evaporation) | §1.5 | | | | A12§2.4 |
| `climate.humidityFraction` (annual) | 0.70 | 0.78 | 0.65 | 0.72 | biome file |
| `soil.bands`, `stones`, `roots`, `groundwaterDepthCm`, `moistureBaseFraction` | N2§2.1 | §3.2 | §4.2 | §5.2 | `soil` (A12§2.5, the ADR-006 §3.3 shape) |
| `pileRules` | §2.5 | §3.4 | §4.4 | §5.4 | biome file |
| `tuning.water.rainGroundwaterRiseCm` | 40 | 30 | 0 | 15 | needs a per-biome override (Q3) |
| `tuning.collapse.rainWetDepthCm` | 10 | 8 | 20 (sand 30) | 15 | per-biome override |
| `tuning.climate.moundBonusC` | 2 | 6 (thatch) | 2 | 0 (no mound) | per-biome or per-material (THATCH) |
| `tuning.climate.stoneBonusC` | 3 | 3 | 3 | 3 (under the A12 stone cap of PAVING too) | unchanged |
| `tuning.climate.dailyDampingDepthCm` | 12 | 12 | 12 (loess, sand dry: 10–14) | 12 | unchanged |
| `tuning.climate.deepCoolingC` | replaced in M3 by `soilAnnualOffsetC` and the annual wave (E6) | | | | — |
| `tuning.climate.pupaPreferredC` | 28 | 29 (species) | 28 | 28 (species 26 survival) | per species later |
| species `foraging.maxRangeCm` | as *L. niger* file | 500 | 400 | 300 (`interNestMaxDistanceCm`) | species files |
| `materials.json` | — | THATCH 9 | LOESS 10, GRAVEL 11 | GRAVEL 11 | §2.3 |

### 9.2 New keys (not in A12)

| Key | Kind | Unit | First user | Note |
| --- | --- | --- | --- | --- |
| `climate.monthlyAirHighC[12]`, `monthlyAirLowC[12]`, `monthlyHumidityFraction[12]` | biome, sourced | °C, fraction | M3.1 | March first. |
| `climate.airOffsetC` | biome, design | °C | M3.1 | altitude |
| `climate.surfacePeakHour` | tuning | clock hour | M3.1 | 13 |
| `climate.dayLengthSummerHours`, `dayLengthWinterHours` | biome, sourced | hours | M3.1 | seasonal `nightFraction` |
| `climate.soilAnnualOffsetC` | biome | °C | M3.1 | replaces `deepCoolingC` |
| `climate.annualDampingDepthCm` | tuning | cm | M3.1 | 220 (N2§5.1 has the value, `tuning.json` has no key yet) |
| `climate.canopyHighDampingC`, `canopyLowLiftC` | biome | °C | M3.1 | forest floor |
| `climate.sunOffsetC` | biome, rel; a calibration target for a test, not read by the sim | °C | M3.1 | |
| `tuning.terrain.aspectSunGainC` | tuning | °C | M3.1 | from the A12 gradients |
| `rain.rainDaysPerYearCount`, `rainIntensityMeanFraction`, `heavyRainPerYearCount`, `rainInterceptionFraction`, `drySpellPerYearCount`, `drySpellGameDays`, `frostDaysPerYearCount` | biome | counts, fractions | M3.2 | replace `defaultEvents` |
| feature kind 18 TRUNK | `surfaces.json` | | D-ENV | §1.5 |
| relief `step` term (terrace bank) | biome `terrain.relief` | cm | S-TER (optional) | §4.1, Q5 |
| a canopy region (clearing) | biome `light` | fraction per region | M3.1 | §3.1, Q5 |
| `soil.variant` (`loess` \| `sand`) | biome | enum | D-ENV | steppe |
| `soil.cavityCount`, `cavityWidthCm`, `cavityHeightCm` | biome | count, cm | MS | urban |
| `tuningOverrides` block | biome | | D-ENV or M3 | Q3 |
| `moundHeatCoreC`, `moundHeatCoreMinWorkersCount` | species mechanic (`moundHeatCore`, new mechanic id 16) | °C, count | *Formica* | |
| `moundHeightMaxCm` | species or biome | cm | *Formica* | bounded by headroom |
| THATCH 9, LOESS 10, GRAVEL 11 | `materials.json` | | ADR-006 addendum | §2.3 |
| `climate.indoorTemperatureC`, `indoorHumidityFraction` | biome | °C, fraction | M3.1 / M5 | urban kitchen |
| item kind `resin`; carried type for nest material (needles) | protocol and sim | | *Formica* | Q8 |
| `biome.<id>.blurb` | i18n | | UI-3D | §8 (`biome.<id>.name` is in A12§9) |

---

## 10. Open questions and review list

### 10.1 For the owner and the architect (ADR-012)

1. **Q1 Biome ids.** This file follows A12: `garden`, `forest_floor`, `steppe`, `urban`. The
   display names in §8 say "Town and kitchen" for `urban`.
2. **Q2 Map size.** Forest floor and steppe at 1,000 × 1,000 cm (inside A12's 1,200). If the
   bench says no, both work at 600 × 600 with 3 trunks and 3 seed patches; the trunk trails just
   get shorter.
3. **Q3 Per-biome tuning.** `rainGroundwaterRiseCm`, `rainWetDepthCm` and `moundBonusC` are global
   in `tuning.json`. A `tuningOverrides` block in the biome file, or move these keys into the
   biome (or the material) for good?
4. **Q4 Mound headroom.** The section has 32 headroom rows; wood-ant mounds are far taller in
   nature. A12 draws mounds in 3D from `moundCells` as a bump. Raise the headroom for the forest
   floor (64 rows), or keep the 30 cm cap and let the 3D view exaggerate the bump?
5. **Q5 Gaps in A12 found while filling it.** (a) No kind for a living tree: TRUNK (18)
   proposed. (b) One `canopyShadeFraction` per biome: the forest floor's clearing needs a region
   value. (c) No step relief for the steppe's loess bank. (d) The kerb is a WALL, so it blocks
   instead of being a climbable step; gaps every 200 cm stand in. (e) `walkSpeedFraction` is
   capped at 1 (BARE), so smooth paving cannot be faster than bare soil.
6. **Q6 *Formica*** (A12 E3). There is no numbers file for any *Formica*. A12 recommends
   *F. fusca* (fits today's engine); this file recommends *F. polyctena* scaled down (E2): the
   forest's food (§3.4) supports about 900 *Formica* workers without ADR-010, and the thatch
   mound is the reason to have a forest floor at all. Only the spec's boss colony needs ADR-010.
7. **Q7** (closed: A12 E5, `urban` replaces `garden_warm`.)
8. **Q8 Nest material.** Thatch mounds need workers to carry needles (and resin) to the mound:
   a carried type and a BUILD variant of DIG that takes NEEDLE_LITTER near the nest. A12 keeps
   the height plane static, so needle collection cannot thin the litter in ENV. Species
   mechanic, or a general "mound material" with M5's terrain deltas?
9. **Q9 Warm biome and hibernation.** In `urban`, *L. niger* (playable there) never gets a cold
   winter; hibernation (M3.8) is then skipped. Fine for the game, or should temperate species
   lose something without winter?
10. **Q10** (closed by A12§2.5: the stone cap under PAVING gets `stoneBonus`, the spec's "warm
    stones for brood chambers".)

### 10.2 Review checklist (myrmecologist, climatologist, soil physics)

- [ ] `overAirMaxC` per surface kind (§1.3): lawn 8, bare soil 20, dark paving 22, light paving
      12, litter 2, thatch 12, stone 15 °C (only the EPA paving ceiling is sourced).
- [ ] Seifert TMAX offsets used as habitat warmth (§1.3): fair use of the plot means?
- [ ] `soilAnnualOffsetC` 1 (open), 0 (forest), 2 (steppe, urban).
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
- [x] SK biome names (§8): approved 2026-12-12 as shipped ("Lesná pôda", "Step", "Nádvorie").
- [ ] SK blurbs (§8), "spraš" and "kopec".
- [ ] Storm-time infiltration per kind (§11.6) and the 2 mm flow threshold of `runoffFlowFraction` (§11.1).
- [ ] Wall footing depth 100 cm (§11.2).

### 10.3 Research leads (not cited for any value)

- Stockan, J. A. & Robinson, E. J. H. (eds.) (2016). *Wood Ant Ecology and Conservation*.
  Cambridge University Press: mound sizes, foraging ranges, thermoregulation (cited inside
  `enwiki2026a`; not opened).
- Frouz, J. (2000) on nest moisture and daily temperature in *F. polyctena* nests (cited in
  `kadochova2014`; not opened).
- Seifert & Pannier (2007) on the calibration of TMAX (cited in `seifert2017`; not opened).
- Geotechnical sources on loess collapsibility (wetting-induced collapse) for the LOESS wet span.
- Rawls, W. J., Brakensiek, D. L. & Saxton, K. E. (1982). Estimation of soil water properties.
  *Transactions of the ASAE* 25: 1316–1320: saturated conductivity by texture class for the
  storm-time infiltration of §11.6 (not opened).

---

## 11. S-TER decisions (2026-12-11)

Answers for the sim lane S-TER to the questions the D-ENV addendum of ADR-012 left open (A12,
addendum "D-ENV as built" §5 and §6), checked against the data on main `bc81f2a`. Where this
section and §1–§10 differ, this section wins. **No data file is changed by this section**: every
value change is listed in §11.7 for S-TER to make, with the data gates.

Time base used throughout (ADR-001): one runoff cadence is `environmentPeriodTicks` 50 ticks =
5 real s at 1× = **10 game minutes**; 6 cadences per game hour, 144 per game day. A 0.2 game-day
rain event is 29 cadences; the 0.3 game-day heavy event is 43. Water depth is in hq (¼ mm).

The numbers in §11.1 and §11.6 come from a throwaway probe of the A12§2.4 item 5 rule (integer
hq, the order of §11.1, smooth value-noise relief with each biome's octaves and basins, one
uniform infiltration per run; 3 seeds for the garden, 2 for the forest). It is a check of orders
of magnitude, not of S-TER's generator. S-TER repeats the checks with `fm terrain` on the real
biomes (§11.7, last row).

### 11.1 Runoff flow constant (`flowQ8`, A12§2.4 item 5)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tuning.terrain.runoffFlowFraction` (runtime `flowQ8` = `Math.round(f × 256)`) | 0.5 (`flowQ8` 128) | 0.25–0.5 (schema hard maximum 0.5) | fraction of a quarter of the level difference, sent to each lower neighbour per cadence | — | des | yes | With the A12 formula `t = min(F[c] >> 2, (ΔL × flowQ8) >> 10)` each pair exchanges `k × ΔL` with `k = flowQ8 / 1024`. On a 4-neighbour grid this explicit diffusion step keeps every eigenvalue in 0..1 for `k ≤ 1/8`, so no pattern changes sign. For `1/8 < k < 1/4` the checkerboard pattern flips sign each cadence while it decays, and at `k = 1/4` (`flowQ8` 256) it never decays: the 2 Hz water stream would show it as flicker. In the probe a 15 mm checkerboard was still 13.75 mm after 6 cadences at 256 and had fallen to 8.75 mm at 128. So 128 is the fastest value that never oscillates, and the schema caps it there. Below 64 a 4 mm level step does not move at all (next row). |

**What the value means in game time.**

- **Threshold.** The integer shift makes a level difference below `1024 / flowQ8` = 8 hq = 2 mm
  between neighbouring 16 cm cells (a grade of 1.25 %) move nothing. That equals
  `waterBlockDepthMm` 2: a film too thin to stop an ant also stays where it fell, and only deeper
  water runs. Gentle relief (the urban ±5 mm over 200 cm, about 0.5 %) holds its rain in place.
- **Local settling.** A 10 mm column on flat ground drops to 5 mm in its first cadence and to 3 mm
  by the third (30 game minutes). It reaches 2 mm after about 20 cadences (3.3 game hours) and
  only creeps after that. Water reaches
  a basin from its rim (1–3 cells away) within the first game hour of a storm.
- **Routing over metres is not modelled, by design.** Real sheet flow on paving or crust runs at
  about 0.1 m/s (`gen`, Manning's formula for a 2 mm film; textbook hydraulics, not opened;
  `verify`): it would cross a 16 cm cell in under 2 s, far inside one 10-minute cadence. No stable
  explicit scheme at this cadence can follow that, and the game does not need it. Puddles come
  from rain that the dominant kind cannot take in (§11.6), collected in local hollows. The edge
  drain removed 0–2 % of a heavy storm in the garden, forest and steppe probes; infiltration and
  evaporation remove the rest.
- **Drying.** After a heavy storm the last puddle went within about 1 game hour of the rain's end on
  lawn and litter (§11.6 values), about 6 game hours on the steppe crust mix, and 12–24 game hours
  on urban paving (§11.6 PAVING 5). These are set by the out terms, not by `flowQ8`.

**Order inside one cadence** (A12 does not fix it; it decides whether a pit ponds):

1. Rain in: every environment cell that is not roofed (§11.6, FLOOR) gains this cadence's rain.
2. Freeze: `F = waterHq` (this cadence's rain included), `L = groundHq + F`.
3. Flow: row-major, neighbours W, E, N, S, the A12 formula against `F` and `L`, into `out`.
   **At the world edge** with `edgeDrainFlag`, the missing neighbour counts as a cell of level
   `groundHq[c]` with no water, so `t = min(F[c] >> 2, (F[c] × flowQ8) >> 10)`; the ledger books
   `t` as drained. Without the flag the missing neighbour is skipped.
4. `waterHq = F + out`.
5. Infiltration: `min(waterHq, infiltration of the dominant kind this cadence)`.
6. Evaporation: `min(waterHq, evaporation this cadence)`.

**Per-cadence amounts without state.** Light rain is below one hq per cadence (garden light event
8 × 0.05 = 0.4 mm per game hour = 0.27 hq per cadence), so a plain floor would rain nothing. S-TER
should not keep a saved accumulator: for a rate of `A` milli-hq per game hour (A =
`Math.round(mm per game hour × 4,000)`) and cadence index `n = floor(tick / 50)`, the amount is
`floor(((m + 1) × A) / 6000) − floor((m × A) / 6000)` with `m = n % 6000`. It sums exactly over
time, needs no hash or save word, and stays inside int32 (`6000 × 240,000` milli-hq at 60 mm per
game hour is below 2^31). Use it for rain (rate = full intensity × the event's intensity, fixed per
event), each kind's infiltration and evaporation. The D-ENV addendum §6 "`evapMmPerGameHour`
accumulator" is this formula.

### 11.2 Urban wall foundation

**Decision: the existing stone-cap hook writes it.** No new plane, flag or feature kind.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `surfaces.WALL.capMaterialId` | 8 (BEDROCK) | — | ADR-006 §3.1 material id | ADR-006 §3.1 | — | no | BEDROCK is already "not passable, not diggable, anchors". It does not trigger `stoneBonusC` (the climate check looks for STONE only), so a foundation is not a warm stone. STONE would wrongly warm rooms next to it. |
| `surfaces.WALL.capDepthCm` | 100 | 50–150 | cm below the ground line | — | gen (that houses have footings), des (value) | yes | A strip footing of a small house reaches below the frost line and the topsoil; 0.5–1.5 m is ordinary construction practice (`gen`, not opened). 100 cm keeps the 100–200 cm fill and clay band open below it, so a colony can pass under the wall deep down, and the crack at the wall foot stays the easy way through the slab layer. |
| `surfaces.schema` `capDepthCm` maximum | 32 → 200 | — | cm | ADR-006 §2 (section depth ≤ 200) | — | no | Schema range only; the schema is not hashed. The current maximum of 32 cannot hold a foundation. |

How it works, with no new S-TER code beyond the A12§2.5 hook already in its scope: when a nest
row's section is filled, each column maps to its surface point; where the feature kind is WALL,
rows 0–99 of that column become BEDROCK. The foundation is as wide as the wall's footprint (the
12 cm `line` region, 6 terrain cells), not the 40 cm of §5.2; the extra width would need a plane
and changes nothing a player can see. The door gap has no WALL cells, so it has no foundation.

Accepted side effect: the two WALL scatter discs (bin and bench, 40–60 cm) get the same 100 cm
column. A section crosses them only if a nest is placed right beside them; they become real
objects in M5. This is not an architecture call: `capMaterial` is "an ADR-006 §3.1 material id or
none" (A12§2.3) and the hook is A12§2.5. S-TER records it in its "as built" addendum.

### 11.3 Steppe sand cover by soil variant

**Rule:** a terrain rule may carry an optional `soilVariant` (string). The rule runs only when the
soil variant picked at load (A12 addendum G9, draw `TERRAIN_KEY + 7 × 2^24`) has that `name`; a
rule without it always runs.

- **Order.** S-TER picks the variant before stage 3 (placement). The pick is a pure function of
  the seed, so the stage order does not change any draw.
- **Draw keys.** A rule's noise and scatter keys stay those of its index in the file. A skipped
  rule draws nothing, and no later index moves.
- **Validation.** `soilVariant` is allowed only when `soil` has `variants`, and it must name one
  of them. Any mode may use it.
- **Steppe data.** The single SAND `noise` rule becomes two rules in the same place: `coverFraction`
  0.06 with `soilVariant: "loess"`, and 0.6 with `soilVariant: "sand"`. On the sand variant SAND
  takes 60 % of the ground left after crust, tussocks and herbs; the crust keeps the rest.
- **Schema.** This is a new optional field, so per A12§3.3 the biome `schemaVersion` goes 1 → 2.
  The four biome files move together, because the loader reads only the current version. Only
  `env-*` data hashes move. No legacy hash moves, and no env golden exists yet.
- **Rejected.** `coverFractionByVariant` maps on one rule: they only work for `noise`. Variant
  overrides that point at rule indices: they are fragile.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| steppe SAND `coverFraction`, `loess` variant | 0.06 | 0.03–0.1 | fraction | — | des | no | Two patches of 100–200 cm in loess grassland (§4.1). |
| steppe SAND `coverFraction`, `sand` variant | 0.6 | 0.4–0.7 | fraction | — | des | yes | Sand grassland: open sand between tussocks. The SAND kind (walk 0.8, heat +20, infiltration 50) makes the variant read on the surface as well as in the section. |

### 11.4 Approximations made by D-ENV

| # | D-ENV approximation | Verdict | Fix or reason | Season window |
| --- | --- | --- | --- | --- |
| A1 | Forest "roots near trunks" as a plain `scatter` at 0.3 per m² | **Accept for S-TER** | The count matches: 4 trunks × π × 1.5² m² ≈ 28 m² near trunks × 1 ridge per m² ≈ 28 ridges ≈ 0.28 per m² on the 100 m² map. The rule has the 30–150 cm capsule length and the 30–80 mm height, so the ridges keep their shape; only their position is random. Placing them around trunks needs a `nearKind` on terrain rules (G1 gave it to piles only). That is generator work for M3.3 and needs an architect addendum then, not now. | none |
| A2 | Seasonal piles left out (nectar, elaiosome seeds, resin, caterpillar pulse); seed, prey and honeydew piles always on | **Accept for S-TER** | S-TER has no calendar. Consequences, for the record: steppe seeds renew all year, about 42 g per game year instead of the designed 15.75 g (2.7 ×), and forest honeydew runs in winter. Both are acceptable while every biome plays *L. niger* (E4). Resin is not food; it waits for the MOUND lane (A12 addendum §7). | Waits for **M3.4** (plants: flowering, seed fall, elaiosomes; a pile `season` window) on the **M3.1** calendar; honeydew seasons come with **M3.6** aphids. Not M3.2. |
| A3 | Steppe dry spell: no rain event in game days 9–16 | **Accept; correct ENV-C** | The length is right: `docs/design/species-messor-structor.md` §7 tests a **7-game-day** dry spell (gates D1–D5), so ENV-C's "game days 9–13" was the slip, not the 7 days. **Steppe window: game days 9–16** (about 26 June to 25 September), as D-ENV built it. The urban row had the same slip: **7 game days, game days 7–14** (June to August; Barcelona's July has 2 rain days). The urban events (2, 5, 16.5, 22) already leave 5.2–16.5 free. §1.4 and §4.3 are corrected below. For M3.4: with seeds at × 0.3 over 9–16 inside the 7–16 seed fall, the steppe's yearly seed supply drops to about 8.4 g, below the 9.7 g a 1,000-worker *Messor* colony eats in a year (346 mg per game day, M§), so the colony would level off near 870 workers. M3.4 must check this, by shortening the overlap or cutting to 0.5. | The **rain** part is already in `rain.defaultEvents`, until **M3.2** weather replaces them. The **food cut** waits for **M3.2** (the `cutFood` weather event) together with **M3.4** (seed fall). |
| A4a | TRUNK heights 2,000–4,000 mm (garden), 3,000–4,000 (forest, urban) | **Accept** | They are view-only (G1, no sim height): a trunk stub up to the canopy's lower edge, which is all a 6–10 m map at ant scale can frame. Real trees are 15–30 m (`gen`). R3D may scale them. | none |
| A4b | Steppe soil variants loess : sand = 3 : 1 | **Accept** | Loess is the default (§4.2), so one map in four plays the fast but fragile sand nest. *des*, `verify: no`. | none |
| A4c | Rain event days | **Accept** | Garden: 10 events, intensities sum to 1.5 (mean 0.15), heavy on game day 13 (mid-August, the convective season). Forest: the same × 0.75 (interception 0.25). Steppe: heavy on game day 16.6 (early October), after the dry window. That is later than the Pannonian summer storms, but it threatens a full granary after the harvest, which is good play. Urban: 4 events, sum 1.2, heavy on 16.5, inside the Sep–Oct window of §1.4. Light events never pond (§11.6), and that is intended: only the storm is a threat (N2§15.3). | M3.2 replaces them |
| A4d | Entrance fractions | **Accept** | Garden (0.5, 0.5): lawn centre, 72 cm from the path. Forest (0.58, 0.5): inside the clearing ellipse ((0.18 / 0.2)² = 0.81 < 1), near its east edge, as §3.1 says. Steppe (0.5, 0.55): 150 cm south of the bank line, on the low side of the south-facing face (high side `before`, y < 0.4), on flat ground. An entrance on the 16 cm ramp with its ±20 cm wobble would land on top or bottom by seed. M3.1 may move it to the bank foot once `aspectSunGainC` makes the face warm. Urban (0.72, 0.62): inside the tree pit (soil), right for *L. niger*. The trunk disc may land on it, and the A12§2.5 redraw handles that. *Linepithema* (MS) should start under a slab at a joint, set by the composer. | none |
| A4e | Region rectangles | **Accept** | Checked against §2.1–§5.1: garden beds 168 × 168 cm each (15.7 % of the map together, §2.1 asks 15–25 %), path 60 cm, pond 80 × 120 cm, edge strip 72 cm; forest clearing radius 200 cm (§3.1: 150–250); steppe bank 0.36–0.44, which holds the step at 0.4 with its ±20 cm wobble and the 16 cm ramp; urban kitchen 300 × 200 cm, walls 12 cm with one 80 cm door, street 60 cm below the 12 cm kerb step. Paving covers about 79 % of the urban map against §5.1's 70 %; accepted. | none |

### 11.5 Corrections to §1–§5

- §1.4 `drySpellPerYearCount` / `drySpellGameDays`: steppe 7 game days in game days 9–16; urban
  7 game days in game days 7–14 (§11.4 A3).
- §1.5 infiltration: SHORT_GRASS, LEAF_LITTER, NEEDLE_LITTER, MOSS and PAVING as §11.6.
- §4.1 rule 4: the sand-variant cover is a second rule with `soilVariant` (§11.3).
- §5.2 wall foundation: BEDROCK through the WALL cap, 100 cm, as wide as the wall (§11.2).

### 11.6 Found while checking `flowQ8`: puddles need storm-time infiltration

The exit gate (A12§10: "rain makes puddles that ants avoid or wade" in every environment) and the
A12§8 test "puddles form in basins" fail with today's `surfaces.json`. With the order of §11.1, a
pit cell gets at most its own rain plus a quarter of each of its four neighbours' rain, so about
2 × the rain rate. It ponds only if that beats the infiltration of its dominant kind:

| Biome, heavy event | Rain at the ground | Dominant kinds and infiltration today | Ponds? (probe) |
| --- | --- | --- | --- |
| garden | 8 mm/h | SHORT_GRASS 15, BARE 10 | no (0 cells ≥ 2 mm in 3 seeds; the path's PAVING ponds) |
| forest floor | 6 mm/h (× 0.75) | NEEDLE_LITTER 25, LEAF_LITTER 20, MOSS 30 | **never** |
| steppe | 10 mm/h | DRY_CRUST 3, BARE 10, TALL_GRASS 15, SAND 50 | yes, widely (89 % of cells ≥ 2 mm at the storm's end in the mixed probe; dry 6 game hours later) |
| urban | 12 mm/h | PAVING 1 everywhere (one joint line is 8 of a cell's 64 terrain cells, so CRACK is never dominant) | the whole courtyard, and it is still wet 2 game days later (probe: 873 of 1,444 cells ≥ 2 mm at +2 game days) |

The §1.5 infiltration values were initial uptake rates of dry ground. A storm meets the
**saturated** rate, which the slowest band near the surface limits, and the runoff model has no
soil storage that could fall from the first to the second. The per-kind value therefore has to be
the storm-time rate. Saturated hydraulic conductivity by texture class is about 26 mm/h for sandy
loam, 13 for loam, 7 for silt loam, 4 for sandy clay loam and 2 for clay loam (Rawls, Brakensiek &
Saxton 1982; values from memory, not opened; `verify`; research lead §10.3).

| Kind | `infiltrationMmPerGameHour` today → proposed | conf | verify | Reason and probe result |
| --- | --- | --- | --- | --- |
| SHORT_GRASS (garden only) | 15 → **10** | des (order `gen`) | yes | The topsoil sits on a clay-rich band at 25–60 cm (§2.2), between loam and clay loam. The heavy storm ponds in the basins: 16–28 cells ≥ 2 mm, deepest 10–14 mm, gone 1–1.2 game hours after the rain (3 seeds). 12 gave only 1–3 cells. Light events never pond. Same as BARE. |
| LEAF_LITTER, NEEDLE_LITTER, MOSS (forest only) | 20, 25, 30 → **10, 10, 10** | des | yes | Under wet litter the rate is limited by the sandy topsoil and the clay-bearing subsoil at 25 cm (§3.2). The heavy storm ponds in pits and hollows: about 1 % of cells ≥ 2 mm, deepest 8–10 mm, gone within 1 game hour (2 seeds). 8 gave 7 % of cells, too much for a forest floor. The "sponge" of moss is its storage, which the model does not have. |
| PAVING | 1 → **5** | des | yes | An environment cell of jointed paving holds its joints: about 0.1 CRACK × 40 + 0.9 slab × 1 ≈ 5 mm/h on the 40 cm grid. With 1 the urban storm floods the map for more than 2 game days; with 5 it floods during the storm (a sheet of water on a sealed yard in a downpour is real, and it is the urban signature threat, §5.5) and clears 12–24 game hours later. The garden path keeps ponding in the storm. |

The steppe needs no change. The crust is meant to shed water (§4.1), and one storm a year is its
threat (§4.5). S-TER reports its `fm terrain` wet-cell numbers so the balance pass can judge the
drowning hazard on foragers caught outside.

**Indoor rain (rule fix).** A12§2.4 item 5 adds rain to "every cell". The urban kitchen is FLOOR
with infiltration 0, so the heavy event would leave about 86 mm of water indoors for 12 game days
(evaporation only). **Rain in skips environment cells whose dominant kind is FLOOR** (the kind
means "indoor", A12§2.3). Water may still flow in under the door gap; WALL cells are thinner than
an environment cell and do not stop flow, which is accepted for ENV. This changes the A12 rule
text, so it **needs one line of confirmation from the architect** in S-TER's "as built" addendum.
The fallback, if the architect refuses, is data only: FLOOR infiltration 60, so that rain on the
roof disappears at once. That would also swallow water that flows in under the door.

A better rule for the joints is an area-weighted infiltration plane (the mean of the 64 terrain
cells instead of the dominant kind), which would let CRACK cells take water as §5.2 describes.
That is an ADR change. It is listed for M3.2 (weather) and is not needed for ENV, because PAVING 5
stands in for it.

### 11.7 S-TER table

| # | What | Key or place | Value | Range | Unit | Kind of change | conf / verify |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Runoff flow constant | `tuning.terrain.runoffFlowFraction` → runtime `flowQ8` | 0.5 → 128 | 0.25–0.5 | fraction | new tuning key and schema row (hashed by biome scenarios only, `ENV_TUNING_SECTIONS`) | des / yes |
| 2 | Cadence order and the edge-drain rule | `terrain/runoff.ts` | §11.1 steps 1–6 | — | — | S-TER code | — |
| 3 | Stateless per-cadence amounts | rain, infiltration, evaporation | §11.1 formula | — | milli-hq per game hour | S-TER code | — |
| 4 | Wall foundation | `surfaces.WALL.capMaterialId`, `capDepthCm`; `surfaces.schema` `capDepthCm` maximum | 8 (BEDROCK), 100; maximum 200 | 50–150 | id, cm | data value and schema range; the A12§2.5 cap hook | des / yes |
| 5 | Sand cover by variant | terrain rule field `soilVariant`; steppe SAND rule split in two | loess 0.06, sand 0.6 | 0.03–0.1, 0.4–0.7 | fraction | biome schema field, `schemaVersion` 1 → 2 (all four files), validator rule, steppe data | des / yes (sand) |
| 6 | Storm-time infiltration | `surfaces.json` `infiltrationMmPerGameHour` | SHORT_GRASS 10; LEAF_LITTER, NEEDLE_LITTER, MOSS 10; PAVING 5 | 8–12; 8–12; 3–8 | mm per game hour | data values | des / yes |
| 7 | No rain indoors | runoff rain-in | skip FLOOR-dominant cells | — | — | rule; architect confirms in the S-TER addendum (fallback FLOOR infiltration 60) | des / no |
| 8 | D-ENV approximations | biome files | unchanged | — | — | none (§11.4) | — |
| 9 | Review numbers | `fm terrain <env-*>` | per biome after a heavy event: peak count of cells ≥ 2 mm, deepest water, cadences until dry, drained share | garden and forest: puddles in basins only; urban: dry within 1 game day (kitchen included, met with §11.8); ledger exact | — | report in the S-TER lane notes | — |
| 10 | Indoor water drains | `surfaces.json` FLOOR `infiltrationMmPerGameHour` | 0 → 1 | 0.5–3 | mm per game hour | data value (§11.8) | des / yes |

The Rawls et al. (1982) research lead is in §10.3.

### 11.8 Urban drying: the kitchen held the last puddle (2026-12-11)

S-TER's `fm terrain env-urban --seed 7` dried 232 cadences (38.7 game hours) after the heavy storm,
against row 9's "dry within 1 game day". A map of the water grid per cadence (throwaway probe) showed
that the outdoor paving and the street were dry by about 18 game hours, inside §11.6's 12–24 hours.
The tail was **indoors**: water flows into the kitchen through the WALL cells (thinner than an
environment cell, accepted for ENV in §11.6) and under the door gap, and FLOOR had infiltration 0,
so only evaporation removed it. A film of 2–10 mm lay along the kitchen's east and south walls for
more than a game day after the yard had dried. That is wrong twice: water should not cross a wall
with no gap, and the kitchen, where *Linepithema humile* moves in heavy rain (§5.5), would be the
wettest place on the map.

**Decision: keep the target, change data.** FLOOR `infiltrationMmPerGameHour` 0 → **1** (`des`,
`verify`). It is a stand-in, not soil physics: it removes the thin film that the wall leak leaves
(the house's threshold, the water going back out through the door, people mopping), and stays
small so that water coming in under the door during the storm still makes a wet strip indoors.
Indoor rain stays off (rule 7). The other levers were rejected: PAVING (5, from the joint share
§11.6) and the heavy storm (12 mm per hour × 0.3 game day ≈ 86 mm, an autumn Barcelona downpour)
are not what made the tail; urban `edgeDrainFlag` would empty only the outer ring, because a level
difference below 2 mm does not flow (§11.1); a relief step to raise the kitchen would raise the
whole north band too.

Heavy event, `fm terrain`, before → after (peak cells ≥ 2 mm of 1,444; deepest; dry after the rain):

| Seed | Before (FLOOR 0) | After (FLOOR 1) |
| --- | --- | --- |
| 7 | 1,330; 97.3 mm; 232 cadences = 38.7 h | 1,292; 97.3 mm; 112 cadences = 18.7 h |
| 1 | 1,328; 95.8 mm; 227 cadences = 37.8 h | 1,295; 95.8 mm; 102 cadences = 17.0 h |
| 2 | 1,338; 106.3 mm; 272 cadences = 45.3 h | 1,304; 106.3 mm; 108 cadences = 18.0 h |
| 3 | 1,327; 97.0 mm; 307 cadences = 51.2 h | 1,301; 97.0 mm; 112 cadences = 18.7 h |

Values 2, 3, 5 and 10 gave 16–19.5 hours as well: the last outdoor puddle (the street strip below
the 12 cm kerb step) then sets the time, so a larger FLOOR value buys nothing and dries the door
strip faster. FLOOR exists only in `urban`, so the garden, forest and steppe numbers do not move.
A wall that stops water is the real fix; it belongs with the area-weighted infiltration plane in
M3.2 (§11.6).


## 12. *L. niger* founding in all four environments (2026-12-12, lane `env-forest-bal`)

E-ENV found that the founding colony of `env-forest` died before the game-day-13 storm on every
seed it tried (ADR-012 addendum "E-ENV exit evidence" §4). The owner wants all four environments
playable with *L. niger* (E4), so this is a balance bug, not intended difficulty.

### 12.1 Cause: no food within a nanitic's reach

Headless probe (`createScenarioSim`, census every half game day, pile takes counted as
`PileTakeCounter` does), seed 1, before the change:

| | `env-garden` | `env-forest` | `env-steppe` | `env-urban` |
| --- | --- | --- | --- | --- |
| Nearest sugar pile from the landing | 38 cm | 277 cm (honeydew at a trunk) | 224 cm (seeds) | 70 cm |
| Nearest prey pile | 58 cm | 171 cm | 171 cm | 126 cm |
| Furthest worker out, first game day after OPEN | 235 cm | 91 cm | 177 cm | 180 cm |
| Food taken by game day 8 | 7.3 mg sugar, 3.2 mg prey | none | none | 5.0 mg sugar, 0.5 mg prey |
| Outcome | grows | 10 nanitics starve in 1 game day, the queen at gd 7 | the same | grows |

The founding itself is fine in every environment (`fm founding`, F1–F6 pass; F4a and F6w fail in
the forest and the steppe only because the nanitics are already starving one day after OPEN).
The nanitics leave the nest with about 7 µg in the crop and must find food within about a game
day. The forest's piles were placed for the *Formica* design (§3.4: honeydew only at the 4 trunk
bases, prey at 150–400 cm) and the steppe's for *Messor* (§4.4: seed and prey piles at 150–450 cm);
neither has food a founding *L. niger* can find. In the forest the litter and the clearing's tall
grass (walk 0.5–0.7) also halve the searched area. No drowning, cold or heat deaths were involved:
every death was STARVATION (plus the founding hazard of N2§3.6 on seed 17, which kills the queen
at gd 0.5 in all four environments, as N6 allows). This is a numbers problem, not a sim bug.

### 12.2 Change (data only)

Two pile rules appended to `forest_floor.json` and to `steppe.json` (appended, so the existing
piles keep their draws and places):

| Rule | Forest floor | Steppe | Why |
| --- | --- | --- | --- |
| `nectar`, 2 piles, 35–60 cm from the entrance, radius 15 cm, 46.9 mg per game day, cap 93.8 mg | region `clearing` | region `any` | Sugar at the nest: nectar and aphid honeydew on the herbs around a founding site, one game form (as the steppe row "Nectar, aphids on herbs" of §4.4 already does). *L. niger* tends aphids at and over its nest (`bwars2026a`). Amount and distance are the garden's near honeydew piles (§2.5), the numbers that are known to carry a founding. `nectar` rather than `honeydew` keeps "one honeydew pile per trunk" of the forest exact. |
| `prey`, 3 piles, 40–70 cm, 22.5 mg per game day, cap 45 mg | `any`, radius **20 cm** | `any`, radius 40 cm | Protein for the first brood: springtails and small arthropods in the litter or the sward. The garden's prey piles at a slightly wider ring (the garden has 55–70 cm). With 2 prey piles at 50–80 cm the forest colonies lived but took a tenth of the garden's prey and raised almost no brood (probe, seeds 1–3, 12 gd). The forest's are smaller patches (§12.4). |

All values `des`, `verify: yes`, sources in the biome files. The far piles stay: they are the
forest's and the steppe's large sources for a grown colony. Per game day the forest now offers
469 mg sugar (375 + 94) and 204 mg prey; the steppe 1.59 g of seed-and-nectar sugar and 98 mg
prey. Garden and urban are unchanged.

Nothing else moved. Rejected levers: faster walking on litter (it is the forest's character and
moves every forest number), a larger nanitic crop or slower starvation (species data shared by all
four environments and the M2 founding bands), moving the landing next to a trunk (the honeydew
piles sit at trunks 2–6 m from the clearing).

### 12.3 Band and result

**Proposed band E-S1:** a founding *L. niger* colony is alive at the end of its first game year
(game day 28: the queen and at least one worker) in **at least 16 of 20 seeds in every
environment** (80 %). It is looser than `m2-nest`'s F12b (19 of 20) because the environment
worlds start from a lone queen, so the founding hazard (N2§3.6, about 3 % per run) and the
nanitic phase come on top. A report-only companion: the median workers at game day 28.

Seeds 1–20, 28 game days (201,600 ticks) each, same probe before and after. "Alive" = queen and
≥ 1 worker at game day 28.

| Environment | Alive before | Alive after | Median workers at gd 28 (alive seeds), after | Range | Deaths of the lost seeds |
| --- | --- | --- | --- | --- | --- |
| `env-garden` (unchanged) | 18 / 20 | 18 / 20 | 31.5 | 3–889 | seed 17 founding hazard (gd 0.5); seed 11 queen starved, 23 workers left |
| `env-forest` | **3 / 20** (2–12 workers, no growth) | **19 / 20** | 48 | 17–733 | seed 17 founding hazard; before: 16 seeds starved out at gd 7 |
| `env-steppe` | **3 / 20** (2–6 workers) | **19 / 20** | 145 | 9–1,116 | seed 17 founding hazard; before: 13 more starved out (gd 7 to 26.5), 3 kept workers but lost the queen |
| `env-urban` (unchanged) | 17 / 20 | 17 / 20 | 78 | 7–406 | seed 17 founding hazard; seed 4 starved out at gd 26.5; seed 9 queen starved, 1 worker left |

The project tool agrees seed for seed: `fm nest env-forest --seeds 20` and `fm nest env-steppe
--seeds 20` report F12b "alive in 19/20" and the same worker counts as the probe (F7 to F10 and
F14 are `m2-nest` bands for an established colony and do not apply here). `fm nest <env>` F12b's
alive count is how to re-check E-S1.

All four meet E-S1. Seed 17 loses its queen to the founding hazard at gd 0.5 in every environment
(the draw does not depend on the world).

Findings for later passes, not changed here:

1. **Steppe colonies now outgrow the garden** (median 145 against 31.5). The near piles only carry
   the founding; the growth after that comes from the five seed piles at 1.5 g each, which renew
   all year until M3.4's seed season and M3.2's dry-spell cut exist (§11.4 A2, A3). When those
   land, recheck E-S1 on the steppe.
2. **The garden colony grows slowly in the environment worlds**: median 31.5 workers at gd 28,
   with a 3 to 889 spread, against `m2-nest`'s F7 band of 1,300–2,300 workers (`m2-nest` starts
   with an established colony and fixed piles, so F7 does not apply to `env-*`). The growth is
   held back by finding prey (prey takes are about a third of sugar takes, seed 1). An
   environment growth band needs its own pass with the owner.
3. Urban loses workers to drowning in the paved courtyard (3–35 per surviving seed): the storm ponds on
   PAVING (§11.8). Not a survival problem at 17 of 20.

Hashes: the four legacy hashes, the 28 legacy-canonical digests, the four terrain digests and the
`env-garden` golden (`66689978bc35b7d6`) do not move (no garden, urban, surface, tuning or
generator input changed). The rain pins of `env-forest` and `env-steppe` in
`sim/src/terrain/rain-pin.test.ts` move, because their pile tables are part of the state hash:
forest `798ea1f0194c62d7` → `7fb1e410ddb8c4ab`, steppe `f411e3010200d37b` → `cd98c29f59369cec`.
`e2e/env-visual.spec.ts` now expects the forest colony at the storm (seed 3: 43 workers, 12 out,
with the 20 cm prey patches of §12.4).

### 12.4 Follow-up: the forest's near prey patches at 20 cm (2026-12-12)

The first version (`6668318`) gave the forest the garden's 40 cm prey piles. CI's Chromium gate
"each looks like its biome in 3D" then failed in the dark theme: the mean-colour distance between
the garden and the forest floor at tick 0 fell from 6.8 (main `1705fe8`) to 5.4, under the gate of
6, because three large prey markers next to the forest nest made the forest frame look more like
the garden's, which has the same cluster. The steppe pairs stayed far from the gate (garden/steppe
11.7, WebKit).

**Change:** the forest's near prey piles have radius **20 cm** (area a quarter of before). Biology
agrees: springtail and mite patches in the litter are small, and the garden's 40 cm is a generic
placeholder. The steppe keeps 40 cm. Balance, same probe, seeds 1–20, game day 28:

| Near prey radius | Alive | Median workers (alive) | Range |
| --- | --- | --- | --- |
| 40 cm (`6668318`) | 19 / 20 | 37 | 15–464 |
| 25 cm (probe only) | 19 / 20 | 66 | 15–642 |
| **20 cm (this change)** | **19 / 20** | **74** | 20–604 |

Smaller patches did not hurt; the colonies grew faster. A likely reading is that a small pile
keeps the recruits' trail on one spot, so the trail holds, where a 40 cm pile spreads them; that
is a guess, not measured. The `env-forest` rain pin moved to `ff8e50213d07563b` (superseded in §12.5).

### 12.5 Second follow-up: the far prey piles at 15 cm (2026-12-12)

With `env-visual.spec.ts` fixed after 3D became the default view (main `343f58e`), the dark-theme
3D gap garden/forest floor still measured **5.7** (Chromium, bound 6, owner target ≥ 6.5). Local
measurements of the same test (Chromium, seed 3, tick 0, dark 3D, garden/forest floor):

| Forest piles | Gap |
| --- | --- |
| no near piles (the far piles of §3.4 only) | 6.8 |
| near prey only (3 × 20 cm) | 6.3 |
| near nectar only (2 × 15 cm) | 6.1 |
| both near rules (`40984e1`) | 5.7 |
| near nectar 8 cm, near prey 10 cm | 6.5 |
| near nectar 6 cm, near prey 8 cm | 6.6 |
| both near rules, far prey 20 cm | 6.7 |
| **both near rules, far prey 15 cm (this change)** | **7.1** |

The start view is zoomed around the nest, so every pile marker in it counts, and the forest's
large orange prey diamonds were what made it read like the garden. Shrinking the near piles does
not work for play: at 6/8 cm the forest kept 16 of 20 colonies and at 8/10 cm also 16 (seeds 7,
10, 19 lost or queenless), because the nanitics no longer find them. Shrinking the **far** prey
piles (§3.4: caterpillars and sawfly larvae near logs and in the litter, 40 → **15 cm**; stock and
renewal unchanged) does not touch the founding and keeps the gap well clear:

| Far prey radius | Alive at gd 28 (seeds 1–20) | Median workers (alive) | Range | Seed 3 workers at the storm |
| --- | --- | --- | --- | --- |
| 40 cm (`40984e1`) | 19 / 20 | 74 | 20–604 | 43 |
| 20 cm | 19 / 20 | 62 | 17–733 | 43 |
| **15 cm (this change)** | **19 / 20** | **48** | 17–733 | 43 |

Growth is a little slower (grown colonies find the small far piles less often), still above the
garden's median of 31.5. The `env-forest` rain pin moves again: `7fb1e410ddb8c4ab`. A different
marker look for prey per biome would be the art-side fix; it is not needed for the gate now.

Full `env-visual.spec.ts` under the host lock, Chromium and WebKit: 36 passed. Smallest pair gap
per view (Chromium; WebKit within 0.1): 2D dark 8.0 (garden/forest floor), 2D light 12.5
(garden/steppe), 3D dark 7.1 (garden/forest floor), 3D light 9.0 (forest floor/steppe). Forest
storm shot (seed 3): 58 ants. `fm nest env-forest --seeds 20`: F12b alive 19/20, F7 median 48.

