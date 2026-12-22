# Predators: hunting spiders, ground beetles and bird visits (slice 1)

- Status: Draft for the first predator slice. Owner: game-designer.
- Date: 2026-12-21
- Owner decisions this file follows (2026-12-21): predators enter a world through a **Predators**
  on/off switch in Choose a world (on by default in the four environment worlds, off in the flat
  starter world `trail-toy`) and through a **player tool** that drops a predator anywhere. Slice 1
  has hunting spiders (wolf and jumping), ground beetles and birds as a daylight area event.
  Victims die; nearby ants lay alarm and avoid the place for a while; **ants do not fight back**.
  Antlions, toads and the lawnmower come later.
- Read with: `docs/adr/001-time-scales.md` (time classes and addenda); `docs/adr/005-data-schema-and-units.md`
  §3 (suffixes); `docs/adr/008-m1-colony-model.md` §f (death causes, the outside hazard);
  `docs/adr/011-two-colony-war-slice.md` (alarm field); `docs/adr/012-terrain-environments-3d-view.md`
  (biome files, the reserved `predators` block, feature kinds); `docs/design/environments.md` §2.6,
  §3.5, §4.5, §5.5, §9 and §12 (cited as ENV§x); `docs/design/war-numbers.md` (cited as W§x);
  `docs/design/m1-colony-numbers.md` (N§x) and `m1-balance-log.md`; `docs/design/bibliography.md`.
- Consumers: the architect's `docs/adr/015-predators.md` (written in parallel; it owns the entity
  model, the intents and the protocol), then the sim lane (data file, behaviour), the client lane
  (switch, tool, sprites, i18n of §9) and the tools lane (the gate of §8).
- **No data JSON, sim code or ADR is changed by this file.** §7 lists every proposed key.

## 0. How to read this file

**Columns** are those of ENV§0: `id` (camelCase with unit suffix), `value`, `range`, `unit`,
`source`, `conf`, `verify`, `note`.

**Confidence codes** (as ENV§0): `sp` measured for the animal named in the row, `rel` a related
species or the same kind of animal, `gen` general ecology, `des` design estimate with the reasoning
in the note. `verify: yes` puts the row on the review list (§10.2).

**Web access was available** (2026-12-21). Every source key resolves in `bibliography.md`; the
new entries are in its section "Entries added by the predators lane". **No field measurement of
how many *Lasius niger* foragers spiders, beetles or birds kill per day was found.** Every kill
rate here is therefore `des`, set from the loss target of §5 and checked against the sourced
laboratory rates for plausibility.

### 0.1 Time classes for predator values (ADR-001)

| Quantity | Class | Conversion | Why |
| --- | --- | --- | --- |
| Walking, stalking and sprint speed (`…CmS`), detection and strike reach (`…Cm`) | behaviour | `ticks = round(s × 10)`; speed units = cm/s × 409.6 (1/4096 cm per tick, ADR-002) | A spider meets an ant at the speed the ant walks (3 cm/s = 1,229 units). |
| Strike cooldown, handling time, alarm half-life, panic flight, avoidance, bird visit length (`…S`) | behaviour, **compressed** | `ticks = round(s × 10)` | Real handling (a spider eating an ant) and real bird visits last tens of minutes; at ×1 that would fill a whole 720 s game day. They are compressed 10–30× as W§0 compresses combat 5–10× (`des`). |
| Daylight and night windows | diel | clock hours of the game day, 1 game hour = 300 ticks | Same as ENV§0. |
| Active season, bird season | calendar | game day `d = doy × 28 / 365` (ENV§0.1 table) | |
| Kills per predator per game day (satiation), bird visits per game day, colony kill budget (`…PerGameDay`) | per game day | as written; the budget is a life-history rate set against the M1 hazard (§5) | A colony's deaths per game day are life history (N§9.3: per game day = per real day × 365/28). A real predator's kills per real day would become ×13 per game day; the game uses far fewer predators than nature, so the per-predator cap is chosen from the colony target (§5) and the real rate is only an upper bound: a cap of *k* kills per game day equals *k* × 28/365 kills per real day. |
| Lifetime of a player-dropped predator | calendar | `ticks = gameDays × 7,200` | |

### 0.2 Engine limits checked

| Limit | Where | Consequence here |
| --- | --- | --- |
| Death cause `PREDATION` = 3 is reserved; UI key `colony.cause.3` exists ("Predators" / "Predátori") | ADR-008 §f.1, `en.ts`, `sk.ts` | Victims die through the one death path with cause 3. No new cause and no new cause key are needed. |
| The abstract outside hazard (`OUTSIDE` = 12, `foragerHazardPerRealDay` 0.005 in `lasius_niger.json`, switch `colony.outsideHazardEnabled`) "is lowered to a residual once real predators exist" | ADR-008 §f.1 | §5 halves it while the Predators switch is on, so predators replace part of it instead of adding to it. |
| No-entry field: `typeId` 4, half-life 180 s, `diffusionD` 0.05, ants turn away at ≥ 0.05 units by `noEntryTurnBam` 6,000 | `tuning.json` | Avoidance reuses it unchanged (§2.4). |
| Alarm field: `typeId` 2, half-life 8 s, `diffusionD` 0.2, `detectUnits` 0.1, burst 10, one field per colony | `war.json`, ADR-011 | Exists only in war worlds today. A predator world needs one alarm field for the player colony (architect, ADR-015). The war's alarm response (RESPOND, nest sorties) must **not** run for predator alarm: ants flee instead (§2.4). |
| `MAX_DIFFUSION_D` 0.2 | `packages/data/src/limits.ts` | No new field type is proposed. |
| Spatial hash of 4 cm buckets; scans capped at `queryScanMaxCount` 16 | `sim`, `tuning.colony` | The largest detection reach is 10 cm (7 × 7 buckets around a predator, at most 9 walking predators); the bird disc is scanned once per second (§3.4). |
| Feature kinds 0–18: BARE, SHORT_GRASS, TALL_GRASS, LEAF_LITTER, NEEDLE_LITTER, MOSS, STONE, GRAVEL, SAND, LOG, ROOT, PLANT, PAVING, CRACK, WALL, FLOOR, WATER, DRY_CRUST, TRUNK | `surfaces.json` | Habitats in §3 and §4 use these names. WALL, WATER and TRUNK block walking predators as they block ants. |
| Biome file reserves `predators: [{ animal, densityPerSquareMetre }]`, unit key `densityPerSquareMetreCount` | A12§3.1, A12 addendum | §7 fills the shape and proposes an explicit count (density × area rounds badly at these numbers). |
| No diel cycle or season in the sim until M3.1; `climate.temperatureC` is a constant 25 °C | ENV§0.2, `biomes/*.json` | Day and night come from the tick clock and the biome's `light.nightFraction` (0.49 in all four files: daylight 05:53–18:07). The temperature gate of §3 is inert until M3.1. |
| `env-golden` (garden) pins the hash `66689978bc35b7d6` | ENV§12.3 | Its scenario keeps predators off (§6). |

### 0.3 What this file corrects in earlier documents

| # | Where | Says | This file | Why |
| --- | --- | --- | --- | --- |
| P1 | ENV§2.6, §5.5 | "Spiders (wolf, jumping)"; urban "spiders at the wall foot" | Keep the jumping spider as a game hunter, but the field guide must not name the **zebra spider** (*Salticus scenicus*), the common wall jumping spider, as an ant hunter | It ignores ants (`enwiki2026l`). Some jumping spiders do eat ants (`enwiki2026m`, `cushing2012`). The best-sourced European ant hunters are *Zodarion* spiders (`pekar2004`, `pekar2005`, `pekar2008`); Q2 asks whether to add them. |
| P2 | ENV§2.6 | "Birds (blackbird), toad" | Bird = **green woodpecker** in the garden and forest, **wryneck** on the steppe; toad later | Both eat mainly ants on the ground (`enwiki2026j`, `enwiki2026k`); blackbirds take them only now and then. |
| P3 | ENV§3.5 | Woodpecker digging into the mound, 1 per winter | Not in slice 1 (nest damage); the green woodpecker here only feeds on foragers | Slice 1 kills only surface workers. |
| P4 | ENV§12.3 | Environment colonies: median workers at game day 28 are 31.5 (garden), 48 (forest), 145 (steppe), 78 (urban) | The loss target is a **share of the workers** (§5), not a kill count tuned on a 1,000-worker colony | Most environment colonies stay small in year one; a fixed count would wipe them out. |

---

## 1. Biology the numbers rest on

| Finding | Source | conf |
| --- | --- | --- |
| Wolf spiders hunt alone without webs; they pounce on prey they come across, chase it a short way, or wait near a burrow; ants are among their prey. | `enwiki2026g` | gen |
| *Pardosa* wolf spiders dominate the margins of Central European fields; adult *P. lugubris* reached maximum speeds of 55–86 mm/s in small arenas. *P. lugubris* lives at forest edges and in clearings. | `rezac2022`, `enwiki2026n` | rel |
| Jumping spiders hunt by day, rest at night in silk retreats, stalk slowly and spring onto prey. Some take ants; the common wall species ignores them. | `enwiki2026h`, `enwiki2026m`, `enwiki2026l` | gen |
| Ant-specialist spiders take *Lasius* and *Formica* best; they lunge, bite a leg, retreat and wait until the ant stops moving. They kill far more than they eat (up to 24 ants in 12 h, 80–100 % overkill), eat at most two *Lasius* in a row, and juveniles caught 21 ants in 26 days. | `pekar2004`, `pekar2005`, `pekar2008` | rel |
| Most ground beetles hunt at night; a diurnal sandy-soil species (*Poecilus versicolor*) walks twice as fast when hungry, searches more than 5 h a day when hungry and at most 1 h when satiated, and searches intensively for about 12 min after a prey. | `enwiki2026i`, `mols1993` | rel |
| The green woodpecker's main food is *Lasius* and *Formica* ants taken on the ground on lawns and grassland; the wryneck eats chiefly ants on bare ground in dry, open habitats and gardens, and is a summer visitor. | `enwiki2026j`, `enwiki2026k` | sp (*Lasius* as prey) |
| *Lasius* colonies avoid a trail that carries a mortality risk unless the food there is worth it; avoidance held over 4–24 h trials. | `nonacs1990`, `nonacs1991` | rel |
| Formicine alarm is short-lived and spreads over centimetres; *Lasius alienus* shows a "panic" alarm (flight), not an aggressive one. | `wilson1971b`, `kannan2022` (`wilson1965`, about 35 s over about 6 cm) | rel |
| Foragers die mostly outside; desert-ant foragers live days to weeks once they start foraging. | `schmidhempel1984` (to verify), N§1.2 | gen |

**Not found:** a field kill rate of any of these predators on *L. niger*; wolf-spider walking
(not sprint) speed; carabid walking speed in cm/s; jumping distance of a ground-dwelling
salticid; how long a bird works one patch of lawn. All are `des` with `verify: yes`.

---

## 2. Shared rules (every predator, wild or dropped)

### 2.1 Who can be killed

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| target | workers on the surface layer (layer 0) only | — | — | — | des | no | Never the queen (also not a founding queen walking on the surface after landing), never brood, never ants underground, never corpses. Workers carrying a load can be killed; the load is lost. |
| `entranceSafeRadiusCm` | 10 | 6–15 | cm | — | des | no | No strike and no bird kill within this distance of any entrance of the victim's colony. Gives the player a readable safe ring; real entrance swarms deter small hunters. The bird also lands at least `birdMinEntranceDistanceCm` away (§3.4). |
| `predationMinWorkersCount` | 10 | 5–20 | count | — | des | yes | **Founding safety rule.** While the colony has fewer living workers than this, predators stalk but every strike misses (the ant escapes with the alarm and avoidance of §2.4). 10 covers the first nanitic cohort, so the colony that opens its nest is never wiped out by the first spider. |
| victim removal | the victim dies with cause `PREDATION` (3) and **leaves no corpse** | — | — | — | des | no | The predator eats or carries it off. No undertaker work, no death cue; the kill site gets the alarm and avoidance deposits of §2.4. |

### 2.2 Colony kill budget (the loss target as a hard limit)

The budget is what makes §5 a guarantee rather than a hope: it limits the kills of all predators
together, so a map that rolls many predators near the trail cannot bleed a small colony dry.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `killBudgetPerWorkerPerGameDay` | per biome (§4): garden 0.020, forest 0.020, steppe 0.025, urban 0.012 | 0.005–0.04 | kills per living worker per game day | N§9.3, `m1-balance-log.md` | des | yes | Accrues continuously (for example on the population cadence of 100 ticks, 72 times a game day) from the current worker count; only while workers ≥ `predationMinWorkersCount`. Derivation in §5. |
| `killBudgetMaxGameDays` | 1 | 0.5–2 | game days of accrual | — | des | no | The stored budget never exceeds one game day of accrual plus one kill, so a quiet night cannot be "saved up" into a massacre. |
| `killBudgetOverdrawCount` | 2 | 0–3 | kills | — | des | no | Only **player-dropped** predators may take the budget below zero, by at most 2 kills; wild predators then miss until it is repaid. This lets the player see a dropped spider work while the long-run losses stay at the target. |
| strike with budget < 1 | a miss | — | — | — | des | no | The ant escapes; alarm and avoidance still happen, so predators still scare ants when the budget is spent. |

Integer form for the sim (ADR-002): keep the budget in milli-kills; accrual per cadence =
`workers × budgetMilliPerWorkerPerGameDay / 72` with the remainder carried (no floats); a kill
costs 1,000.

### 2.3 Activity gates

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| daylight | clock hours outside the night, centred on noon: `[12 − 12 × (1 − nightFraction), 12 + 12 × (1 − nightFraction))` | — | Hours | biome `light.nightFraction` | des | no | 05:53–18:07 with today's 0.49 (12.24 daylight hours). M3.1's seasonal day length replaces it. |
| season window | per kind and biome (§3, §4) | — | GameDay | ENV§0.1 | des | no | Outside it the wild predator is absent (hidden, not stepped). |
| `activeMinSurfaceC` | spiders 10, beetles 6, bird none | 5–12 | °C | — | des | yes | Read from the M3.1 surface temperature; inert until M3.1 (constant 25 °C). |
| `activeMaxSurfaceC` | 45 | 40–48 | °C | — | des | yes | Steppe bare loess and urban paving reach 48–52 °C at a summer midday (ENV§6); hunters shelter then, as the ants do. Inert until M3.1. |
| inactive predator | rests in shelter at its anchor (§2.5), does not strike, is drawn half-faded | — | — | — | des | no | The player can still see and inspect it. |

### 2.4 Kill, alarm, panic and avoidance (reuses the war alarm and the no-entry field)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `killAlarmUnits` | 20 | 10–40 | units | W§2.2 `deathAlarmUnits` | des | no | Alarm deposit at the kill site (the victim's glands). Measured with a throwaway probe of the field stencil: 20 units keep ≥ `detectUnits` 0.1 within about 7 cm for about 12 s, the "6 cm, short-lived" active space of `wilson1965` via `kannan2022`. |
| `missAlarmUnits` | 10 | 5–20 | units | `war.json` `alarm.burstUnits` | des | no | Deposit where a strike misses (the ant was grabbed and escaped). About 5 cm for 8 s. |
| alarm response in a predator world | **panic**: an ant sensing own alarm ≥ `detectUnits` (0.1) turns **away** from the gradient and walks at full speed for `panicFleeS`, keeps its load, ignores trails meanwhile | — | — | `wilson1971b` (panic alarm in *L. alienus*), owner decision | rel | yes | Not the war's RESPOND (ants do not fight back in slice 1) and **no nest sorties**: alarm at the entrance holds idle ants inside instead (`panicNestHoldS`). Panicking ants lay **no** alarm themselves, so the alarm cannot chain across the colony. |
| `panicFleeS` | 10 | 5–20 | s | W§2.4 `fleeingIgnoreS` | des | no | Then the ant resumes its task (a forager returns to its trail if the no-entry patch lets it). |
| `panicNestHoldS` | 20 | 10–40 | s | — | des | no | Alarm ≥ `detectUnits` within `alarm.nestRecruitRadiusCm`-style sampling of the entrance (W§2.5, 20 cm) stops idle ants from leaving for this long. |
| `avoidNoEntryUnits` | 4 per cell in the 3 × 3 field cells (6 × 6 cm) around the kill or miss site | 2–8 | units | `nonacs1990`, `nonacs1991` (direction) | des | yes | Uses the existing no-entry field and steering (`noEntryTurnBam` 6,000 at ≥ 0.05 units). Probe of the stencil (half-life 180 s, `diffusionD` 0.05): the patch stays above 0.05 for about **210 s**, at its widest about 15 cm in radius (12 cm at 30 s, 15 cm at 120 s, 11 cm at 180 s, gone by about 210 s). Deposits stack, so a spider that keeps killing at one spot keeps the trail bent round it for longer. Real *Lasius* avoided risky trails for hours (4–24 h trials); that would be many game days at behaviour speed, so it is compressed. |
| `avoidTargetS` | 210 | 120–300 | s | — | des | no | The design goal behind `avoidNoEntryUnits`: about a third of a game day; 3.5 real minutes at 1×, 21 s at 10×. The sim lane re-measures it with the real field code (§8). |
| `avoidSiteMaxUnits` | 12 | 8–20 | units | — | des | no | Cap per cell after stacking (about 6 min of avoidance), so a busy spot never becomes a permanent wall. |

### 2.5 Movement and anchors (walking predators)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| anchor | a home point; the predator wanders within `homeRangeRadiusCm` of it | — | — | — | des | no | Chosen at spawn and again at the start of each active period. |
| `trailAnchorFraction` | 0.8 (PRED-T; was 0.5) | 0.3–0.8 | fraction | `nonacs1991` (predators on trails) | des | no | With this probability the new anchor is a habitat cell (§3) within `trailAnchorSearchCm` of a field cell with own-colony food trail ≥ `trailAnchorMinUnits`; otherwise a random habitat cell. Hunters find the trails, the trails then bend round them (§2.4): the core loop of the feature. |
| `trailAnchorSearchCm` | 40 | 20–60 | cm | — | des | no | |
| `trailAnchorMinUnits` | 1 | 0.5–2 | units | `tuning.ant.foodDepositUnits` | des | no | A trail some ants actually use. |
| blocked kinds | WATER, WALL, TRUNK (and any cell ants cannot enter) | — | — | ADR-012 | des | no | Predators use the ants' walk rules; spiders also cross PAVING and STONE. |
| at 10× | predators step every tick on the full-detail path | — | — | ADR-003 | des | no | At most 9 walking ones (6 wild, 3 dropped); strikes are checked every `strikeCheckPeriodTicks`. |
| `strikeCheckPeriodTicks` | 5 | 2–10 | ticks | — | des | no | Target scan and strike decision every 0.5 s. |

---

## 3. The four predator kinds

All speeds are behaviour class (cm per real second at 1×); speed units are cm/s × 409.6.

### 3.1 Wolf spider (`wolf_spider`, a *Pardosa*-like hunter)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| style | sit-and-pursue: waits `ambushS`, then shifts `relocateCm` and waits again; pursues and pounces on an ant that comes into reach | — | — | `enwiki2026g` | gen | no | |
| `walkSpeedCmS` | 1.5 | 1–3 | cm/s | — | des | yes | 614 units; half an ant's speed, so a walking spider does not run ants down. |
| `sprintSpeedCmS` | 8 | 5–9 | cm/s | `rezac2022` | rel | yes | 3,277 units. Maximum speed of *P. lugubris*, 55–86 mm/s. Used only for the pounce. |
| `detectRadiusCm` | 12 (PRED-T; was 8) | 5–12 | cm | `enwiki2026g` (good eyesight) | des | yes | Vision and substrate vibration. |
| `strikeReachCm` | 3 | 2–4 | cm | — | des | yes | Pounce distance; 0.4 s at sprint speed. |
| `strikeSuccessFraction` | 0.5 | 0.3–0.7 | fraction | — | des | yes | Ants bite and run; a miss gives the alarm and avoidance of §2.4. |
| `strikeCooldownS` | 5 | 3–10 | s | — | des | no | After a miss. |
| `handlingS` | 60 | 30–120 | s | `pekar2005` (handling grows with each prey) | des | no | Eats in place; no strikes. Real handling is tens of minutes (compressed, §0.1). |
| `killsPerGameDayMax` | 4 | 2–6 | kills per game day | `pekar2005` | des | yes | Satiation; then the spider shelters until the next game day. Equals 0.31 kills per real day (×28/365), below the 21 ants in 26 days (0.8 a day) of an ant-specialist juvenile. |
| `ambushS` / `relocateCm` | 20 / 10–20 | 10–40 / 5–30 | s / cm | — | des | no | |
| `homeRangeRadiusCm` | 50 | 30–80 | cm | — | des | yes | |
| activity | daylight; season game days 0–21 (March to November) | — | Hours, GameDay | `rezac2022` (field-margin hunter), `enwiki2026g` | rel | yes | Many lycosids hunt at night; the *Pardosa* of lawns and margins run in the sun. |
| habitat | SHORT_GRASS, TALL_GRASS, BARE, LEAF_LITTER, NEEDLE_LITTER, MOSS, SAND, DRY_CRUST | — | kinds | `rezac2022`, `enwiki2026n` | rel | no | Spawn and anchor cells. |

### 3.2 Jumping spider (`jumping_spider`)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| style | stalker: turns to face an ant in view, creeps closer, jumps | — | — | `enwiki2026h` | gen | no | |
| `walkSpeedCmS` | 1 | 0.5–2 | cm/s | `enwiki2026h` ("move fairly slowly") | des | yes | 410 units. Also the stalking speed. |
| `jumpReachCm` | 4 | 2–6 | cm | — | des | yes | The strike is a jump of up to this length, resolved in one strike check. |
| `detectRadiusCm` | 12 (PRED-T; was 10) | 6–12 | cm | `enwiki2026h` (best vision of spiders) | des | yes | The largest reach of the slice (7 × 7 hash buckets). |
| `strikeSuccessFraction` | 0.6 | 0.4–0.8 | fraction | — | des | yes | Aimed jump. |
| `strikeCooldownS` | 8 | 5–15 | s | — | des | no | |
| `handlingS` | 60 | 30–120 | s | `pekar2005` | des | no | |
| `killsPerGameDayMax` | 3 | 2–5 | kills per game day | — | des | yes | Most salticids take ants only now and then (`enwiki2026l`, `enwiki2026m`). |
| `homeRangeRadiusCm` | 30 | 20–50 | cm | — | des | yes | Around a vertical feature. |
| activity | daylight only; game days 0–21; urban 0–28 (mild winter, the M3.1 temperature gate decides later) | — | Hours, GameDay | `enwiki2026h` | gen | no | Rests at night. |
| habitat | anchor next to STONE, WALL, LOG, TRUNK, PLANT; hunts on the walkable cells around it | — | kinds | `enwiki2026l` (walls and fences) | rel | no | |

### 3.3 Ground beetle (`ground_beetle`, a *Carabus* / *Pterostichus*-like hunter)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| style | active searcher: walks wide loops; contact strike; after a kill searches tightly round the spot | — | — | `mols1993` | rel | no | The beetle finds ants by walking into them, so it hits trails. |
| `walkSpeedHungryCmS` | 2.5 | 1.5–4 | cm/s | `mols1993` (ratio) | des | yes | 1,024 units. Slower than an ant, but it does not stop. |
| `walkSpeedFedCmS` | 1.25 | 0.8–2 | cm/s | `mols1993` | rel | yes | 512 units. Half the hungry speed after the first kill of the day (the measured 2 : 1 ratio). |
| `detectRadiusCm` | 3 (PRED-T; was 1.5) | 1–3 | cm | — | des | yes | Touch and smell; strikes on contact. |
| `strikeSuccessFraction` | 0.4 | 0.25–0.6 | fraction | `mols1993` (success depends on prey and hunger) | des | yes | |
| `strikeCooldownS` | 3 | 2–6 | s | — | des | no | |
| `handlingS` | 40 | 20–90 | s | — | des | no | |
| `searchAfterKillS` | 60 | 30–120 | s | `mols1993` (about 12 min) | rel | no | Tortuous search round the kill site, compressed from 12 min (§0.1); it walks into the avoidance patch, which the ants leave. |
| `killsPerGameDayMax` | 3 | 2–5 | kills per game day | `mols1993` (satiated beetles hunt ≤ 1 h a day) | des | yes | |
| `homeRangeRadiusCm` | 150 | 80–250 | cm | — | des | yes | Carabids walk far in a night. |
| activity | **night** (garden, forest, urban); **daylight** on the steppe (a sandy-soil *Poecilus*); game days 0–21 | — | Hours, GameDay | `enwiki2026i`, `mols1993` | rel | no | By day the night beetles rest under STONE, LOG or litter at their anchor. *L. niger* forages at night too, so night beetles find work. |
| habitat | LEAF_LITTER, NEEDLE_LITTER, MOSS, TALL_GRASS, SHORT_GRASS, BARE, SAND; shelter anchor next to STONE or LOG | — | kinds | `enwiki2026i` | gen | no | |

### 3.4 Bird visit (`bird`, a daylight area event)

Not a walking entity: the bird lands, takes foragers inside a disc for a short time, then leaves.

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| kind of bird | garden and forest: green woodpecker; steppe: wryneck; urban: small birds (sparrows, blackbirds) | — | — | `enwiki2026j`, `enwiki2026k` | sp | no | Art and field guide only; the sim has one `bird` kind with per-biome numbers (§4). |
| `visitsPerGameDay` | per biome (§4): garden 1/3, forest 1/6, steppe 1/2, urban 1/4 | 1/8–1 | visits per game day | ENV§2.6 (1 per 2–4 game days), §4.5 (1 per 2) | des | yes | At each game-day start one draw decides whether a visit happens that day; the start tick is drawn uniformly inside daylight, at least 1 game hour from dusk and dawn. |
| daylight only | yes | — | — | owner decision, `enwiki2026j` | sp | no | A visit whose time falls outside daylight is dropped, never moved. |
| `birdSeason` | game days 0–21; wryneck (steppe) 2.33–16.33 (April to September) | — | GameDay | `enwiki2026k` (summer visitor) | sp | no | |
| landing site | the 16 cm environment cell with the most surface workers of the player colony, drawn evenly among the top 4, on open ground (not WALL, WATER, TRUNK; forest: canopy shade < 0.5 only) and ≥ `birdMinEntranceDistanceCm` from every entrance | — | — | `enwiki2026j` (feeds on lawns) | des | no | If no cell has ≥ `birdMinAntsCount` workers in the disc, the visit is skipped (the bird finds nothing). |
| `birdMinEntranceDistanceCm` | 30 | 20–50 | cm | — | des | no | Slice 1 has no nest digging (the woodpecker at the mound is later, P3). |
| `birdMinAntsCount` | 5 | 3–10 | count | — | des | no | |
| `birdRadiusCm` | 40 | 25–60 | cm | — | des | yes | A patch of lawn about 80 cm across. |
| `birdWarningS` | 3 | 2–5 | s | — | des | no | Shadow and call before landing, for the player only; ants do not react to it. |
| `birdVisitS` | 45 | 30–90 | s | — | des | yes | Real visits last minutes (compressed, §0.1). |
| `birdKillProbPerAntPerS` | 0.03 | 0.02–0.06 | per surface worker per second | — | des | yes | Each worker inside the disc, checked once per second (Q16 draw). All workers inside panic at landing (§2.4) and leave the disc in about 10–15 s, so most kills come early. |
| `birdKillsPerVisitMax` | per biome (§4): garden 6, forest 4, steppe 8, urban 4 | 2–10 | kills | — | des | yes | Also limited by the colony budget (§2.2). |
| alarm and avoidance | each kill deposits `killAlarmUnits` and the avoidance patch at the victim's cell | — | — | §2.4 | des | no | No disc-wide deposit (it would cost 1,250 field cells for one event). |

---

## 4. Per biome

Areas: garden and urban 600 × 600 cm (36 m²), forest floor and steppe 1,000 × 1,000 cm (100 m²).
Densities are the `densityPerSquareMetreCount` of the reserved biome block (ENV§0.2); the count is
what the sim should spawn. **Real densities are far higher** (wolf spiders alone reach many per
m² at field margins, `rezac2022`), but real hunters eat mostly other prey (aphids, flies,
springtails, `rezac2022`); a game predator stands for the share of hunting that falls on this
colony's foragers.

### 4.1 Counts, densities and habitat

| Biome | Wolf spider | Jumping spider | Ground beetle | Bird visit | Where they hunt | conf |
| --- | --- | --- | --- | --- | --- | --- |
| `garden` | 2 (0.056 per m²) | 1 (0.028) | 2 (0.056), night | 1 per 3 game days, green woodpecker, cap 6, 40 cm | Spiders at lawn and bed edges and along the trails; jumping spider at stones and the path edge; beetles under stones and the log by day, all over the lawn at night; the bird on the open lawn. | des |
| `forest_floor` | 2 (0.02), forest edges and the clearing | 0 | 4 (0.04), night | 1 per 6 game days, green woodpecker in the clearing only, cap 4 | Beetles in the needle and leaf litter, roots and logs; wolf spiders in the sunlit clearing (`enwiki2026n`); trunk trails pass both. | des |
| `steppe` | 3 (0.03) | 1 (0.01) | 2 (0.02), **daylight** | 1 per 2 game days, wryneck, cap 8, season April–September | Open bare loess and sand between tussocks; the busiest seed trails. | des |
| `urban` | 0 | 2 (0.056), at the wall foot and planters | 1 (0.028), night, in the planters | 1 per 4 game days, small birds, cap 4 | Wall foot, slab edges and CRACK lines; birds on the open slabs. No wolf spiders on paving. | des |

Totals (2–4 hunters in the garden, 3–6 on the forest floor, ENV§2.6 and §3.5) are kept; the
steppe gains hunters that ENV§4.5 did not list (its antlions are later), and urban keeps 1–2
spiders as ENV§5.5 says, plus one beetle.

### 4.2 Loss target and the numbers that deliver it

| Biome | `killBudgetPerWorkerPerGameDay` | Target: predation share of surface workers per game day (summer) | Target: predation share of daily forager turnover | Wild kill capacity per game day (sum of caps) | conf |
| --- | --- | --- | --- | --- | --- |
| `garden` | 0.020 | 4 % | about 55 % | 8 + 3 + 6 + 2 (bird 6 / 3) = 19 | des |
| `forest_floor` | 0.020 | 4 % | about 55 % | 8 + 0 + 12 + 0.7 = 21 | des |
| `steppe` | 0.025 | 5 % | about 60 % | 12 + 3 + 6 + 4 = 25 | des |
| `urban` | 0.012 | 2.5 % | about 45 % | 0 + 6 + 3 + 1 = 10 | des |

The kill capacity is what the predators could take in a day if ants walked into them all the
time. It is far above the budget of today's environment colonies (31 workers × 0.02 = 0.6 kills a
game day), so **the budget, not satiation, sets the losses** until a colony has several hundred
workers. At 1,000 workers with 400 on the surface the garden budget is 20 kills a game day and
the predators' capacity of 19 is about equal to it, so a big colony meets real satiation-limited
hunters. Encounters, not caps, decide in between.

---

## 5. Loss target: derivation from the M1 baseline

**Baseline used.** The abstract outside hazard of M1 (ADR-008 §f.1): `foragerHazardPerRealDay`
**0.005** in `lasius_niger.json` (cut from 0.02 by the balance pass, `m1-balance-log.md`), applied
as a life-history rate: 0.005 × 365/28 = **0.0652 per game day** per worker on the surface
(N§9.3). Forager share of the workers: the B5 band is 0.15–0.30, measured about 0.50
(`m1-balance-log.md`, B5); a small founding colony sends most workers out. Age deaths: worker
lifespan 434 real days = 33.3 game days (N§1.2, `kramer2016`), so about 3 % of the workers a game
day, almost all of them old foragers. The forager turnover of a 1,000-worker colony with 30–50 %
outside is therefore 20–33 hazard deaths plus about 30 age deaths a game day.

**Rule.** Predators **replace half** of the abstract hazard instead of adding to it:

1. While the Predators switch is on, the outside hazard is scaled by
   `predators.outsideHazardScaleFraction` = **0.25** since PRED-T (was 0.5: 0.0326 per game day per surface worker; now 0.0163); it
   stays for the risks the game does not draw (accidents, weather, unmodelled hunters). Switch
   off: unchanged.
2. Predation adds about 0.04 per surface worker per game day in the garden (§4.2). Total outside
   mortality 0.0326 + 0.04 = **0.073**, 1.11 × the baseline. Steppe 0.083 (1.27 ×), forest 0.073,
   urban 0.058 (0.88 ×).
3. Share of forager turnover taken by predators (outside deaths only, age left out because it
   does not depend on the switch): garden 0.04 / 0.073 = 55 %, steppe 0.05 / 0.083 = 60 %,
   urban 0.025 / 0.058 = 43 %.
4. The budget in workers is the target times the surface share. With the share of about 0.5 that
   small environment colonies show, 4 % of the surface workers is 2 % of all workers: hence
   `killBudgetPerWorkerPerGameDay` 0.020 (garden, forest), 0.025 (steppe), 0.012 (urban).

**Why a healthy colony survives.** The extra mortality against today's run is at most
(0.083 − 0.0652) × 0.5 ≈ 0.9 % of the workers a game day (steppe), and in the urban world it is
lower than today. A 100–1,000-worker colony grows about 18 % a game day (doubling 3.8 game days,
B3 band 3.0–4.6); the slowest environment colony, the garden's median, grows about 7 % a game day
(5 nanitics to 31.5 workers over about 26 game days, ENV§12.3). Even that keeps more than 85 % of
its growth rate. `nonacs1990` gives the logic: a colony accepts forager mortality where the food
gain pays for it, and the avoidance rule (§2.4) lets the trails pay less.

**Founding-phase safety rule (recommended).**

1. The queen is never a target, including the founding queen on the surface after her flight.
2. No kill while the colony has fewer than **10 workers** (`predationMinWorkersCount`): strikes
   miss, ants still panic and avoid. The budget does not accrue meanwhile.
3. Above that the budget (§2.2) holds losses to about one kill per five game days at 10 workers
   and to one per 1.7 game days at 30.
4. Player-dropped predators obey rules 1–3, but may overdraw the budget by 2 kills (§2.2).

---

## 6. The switch and the player tool

### 6.1 Predators switch (Choose a world)

| World | Default | Note |
| --- | --- | --- |
| `env-garden`, `env-forest`, `env-steppe`, `env-urban` | **on** | Owner decision. |
| `trail-toy` | **off** | Owner decision (the flat starter world). |
| `tutorial-meadow`, `two-sources*`, `m1-*`, `m2-*`, `war-*`, `bench-*`, `env-golden` | off, and the switch is hidden | Gates and goldens keep their hashes (the `env-garden` golden `66689978bc35b7d6` lives in `env-golden`). The tutorial can add a predator lesson later. |

The switch controls only the **wild** predators of §4 and the hazard scaling of §5. Recommended
(Q1): the place tool is available in every world where the switch is shown, whatever its setting,
and in `trail-toy` once the architect confirms that its toy ants can die.

### 6.2 Place tool (player-dropped predators)

| id | value | range | unit | source | conf | verify | note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| kinds offered | wolf spider, jumping spider, ground beetle, bird | — | — | — | des | no | |
| valid ground | any surface cell the ants could walk on (not WATER, WALL, TRUNK, not underground) | — | — | — | des | no | Refused with a hint (§9.2). Inside `entranceSafeRadiusCm` it is allowed but the predator cannot strike there (§2.1). |
| `playerMaxAliveCount` | 3 | 2–5 | walking predators | — | des | no | Wild predators do not count. |
| bird | one visit at a time, only in daylight, lands centred on the click (the landing-site rule of §3.4 is skipped), same radius, duration and kill cap as the biome | — | — | owner decision | des | no | At night the tool refuses with "Birds hunt only by day". |
| `playerBirdCooldownS` | 120 | 60–300 | s | — | des | no | After a dropped visit ends. |
| activity | active at once, whatever the hour or season (bird excepted) | — | — | — | des | no | The player asked for it now. |
| `playerLifetimeGameDays` | 0.5 | 0.25–1 | game days | — | des | no | 3,600 ticks (6 min at 1×, 36 s at 10×). Then it hides: fades out over `hideFadeS` 5 s and is freed. |
| satiation | the kind's `killsPerGameDayMax` counted from the drop; reaching it ends the lifetime early (it hides) | — | — | §3 | des | no | |
| budget | as wild, plus the overdraw of 2 kills (§2.2) | — | — | — | des | no | |
| when the colony is under `predationMinWorkersCount` | the predator hunts and misses; the hint "Your colony is still too small: predators can't catch anyone yet." shows once | — | — | — | des | no | |
| determinism | a drop is an intent in the input log (kind, position, tick) | — | — | ADR-004 | — | no | The architect owns the intent and log format (ADR-015). |

---

## 7. Proposed data keys

A new data kind (for example `predators.json`, schema version 1) for the per-kind blocks and the
shared rules, plus the reserved `predators` block of each biome file. Key names are proposals;
ADR-015 binds them.

```jsonc
// predators.json
{
  "schemaVersion": 1,
  "shared": {
    "entranceSafeRadiusCm": 10, "predationMinWorkersCount": 10,
    "killBudgetMaxGameDays": 1, "killBudgetOverdrawCount": 2,
    "outsideHazardScaleFraction": 0.25,
    "killAlarmUnits": 20, "missAlarmUnits": 10,
    "panicFleeS": 10, "panicNestHoldS": 20,
    "avoidNoEntryUnits": 4, "avoidPatchCells": 3, "avoidSiteMaxUnits": 12,
    "trailAnchorFraction": 0.8, "trailAnchorSearchCm": 60, "trailAnchorMinUnits": 1,
    "strikeCheckPeriodTicks": 5, "activeMaxSurfaceC": 45,
    "player": { "maxAliveCount": 3, "lifetimeGameDays": 0.5, "birdCooldownS": 120, "hideFadeS": 5 }
  },
  "kinds": [
    { "id": "wolf_spider", "walkSpeedCmS": 1.5, "sprintSpeedCmS": 8, "detectRadiusCm": 12,
      "strikeReachCm": 3, "strikeSuccessFraction": 0.5, "strikeCooldownS": 5, "handlingS": 60,
      "killsPerGameDayMax": 4, "ambushS": 20, "relocateMinCm": 10, "relocateMaxCm": 20,
      "homeRangeRadiusCm": 50, "light": "day", "activeMinSurfaceC": 10,
      "habitatKinds": ["SHORT_GRASS", "TALL_GRASS", "BARE", "LEAF_LITTER", "NEEDLE_LITTER", "MOSS", "SAND", "DRY_CRUST"],
      "sources": ["rezac2022", "enwiki2026g", "pekar2005"] },
    { "id": "jumping_spider", "walkSpeedCmS": 1, "strikeReachCm": 5, "detectRadiusCm": 12,
      "strikeSuccessFraction": 0.6, "strikeCooldownS": 8, "handlingS": 60, "killsPerGameDayMax": 3,
      "homeRangeRadiusCm": 30, "light": "day", "activeMinSurfaceC": 10,
      "anchorNextToKinds": ["STONE", "WALL", "LOG", "TRUNK", "PLANT"], "sources": ["enwiki2026h", "enwiki2026m"] },
    { "id": "ground_beetle", "walkSpeedCmS": 2.5, "walkSpeedFedCmS": 1.25, "detectRadiusCm": 3,
      "strikeReachCm": 1.5, "strikeSuccessFraction": 0.4, "strikeCooldownS": 3, "handlingS": 40,
      "searchAfterKillS": 60, "killsPerGameDayMax": 3, "homeRangeRadiusCm": 150,
      "light": "night", "activeMinSurfaceC": 6,
      "habitatKinds": ["LEAF_LITTER", "NEEDLE_LITTER", "MOSS", "TALL_GRASS", "SHORT_GRASS", "BARE", "SAND"],
      "shelterNextToKinds": ["STONE", "LOG"], "sources": ["enwiki2026i", "mols1993"] },
    { "id": "bird", "radiusCm": 40, "warningS": 3, "visitS": 45, "killProbPerAntPerS": 0.03,
      "minEntranceDistanceCm": 30, "minAntsCount": 5, "landingTopCellsCount": 4,
      "sources": ["enwiki2026j", "enwiki2026k"] }
  ]
}

// biomes/garden.json (the reserved block, filled)
"predators": {
  "killBudgetPerWorkerPerGameDay": 0.02,
  "animals": [
    { "animal": "wolf_spider", "count": 2, "densityPerSquareMetre": 0.056, "seasonStartGameDay": 0, "seasonEndGameDay": 21 },
    { "animal": "jumping_spider", "count": 1, "densityPerSquareMetre": 0.028, "seasonStartGameDay": 0, "seasonEndGameDay": 21 },
    { "animal": "ground_beetle", "count": 2, "densityPerSquareMetre": 0.056, "seasonStartGameDay": 0, "seasonEndGameDay": 21, "light": "night" },
    { "animal": "bird", "visitsPerGameDay": 0.333, "killsPerVisitMax": 6, "seasonStartGameDay": 0, "seasonEndGameDay": 21 }
  ]
}
// forest_floor: budget 0.02; wolf 2 (0.02); beetle 4 (0.04, night); bird 0.167/gd, cap 4, canopy shade < 0.5
// steppe:       budget 0.025; wolf 3 (0.03); jumping 1 (0.01); beetle 2 (0.02, light "day"); bird 0.5/gd, cap 8, season 2.33–16.33
// urban:        budget 0.012; jumping 2 (0.056, season 0–28); beetle 1 (0.028, night); bird 0.25/gd, cap 4
```

Scenario key: `predatorsDefault: "on" | "off" | "hidden"` per scenario (§6.1).

Notes for the data lane: `…Fraction` values become Q8 at load except the strike and bird
probabilities, which become Q16 per check (W§0 `PerS` rule: per check `round(p × 65,536)`); the
budget becomes milli-kills (§2.2). `visitsPerGameDay` 0.333 is a Q16 per-day draw (21,823).
The ADR-012 unit key `densityPerSquareMetreCount` names a fraction here; ADR-015 may rename it.

---

## 8. Gate for the sim lane (`fm` runs, predators on, seeds 1–20, 28 game days)

| Id | Measure | Band | Why |
| --- | --- | --- | --- |
| PR1 | E-S1 with predators on: queen and ≥ 1 worker alive at game day 28 | ≥ 16 of 20 in every environment, and no seed lost **to predation** (a seed counts as lost to predation if predation deaths exceed starvation and the founding hazard in its last 2 game days) | ENV§12.3 band unchanged; predators must not cost a colony. |
| PR2 | Median workers at game day 28, on against off (same seeds) | ≥ 0.85 | §5 growth argument. |
| PR3 | Predation deaths per worker-day, summed over seeds | ≤ the biome's `killBudgetPerWorkerPerGameDay` and ≥ 0.3 × it where median workers ≥ 30 | The budget holds, and predators are not invisible. |
| PR4 | Predation share of outside deaths (predation + outside hazard) in colonies ≥ 100 workers | garden and forest 0.40–0.70, steppe 0.45–0.75, urban 0.30–0.60 | §4.2 targets with room for encounter noise. |
| PR5 | Avoidance probe: kill one forager on a steady trail; time until the trail runs through the site again | 120–300 s | `avoidTargetS`. |
| PR6 | No kill of a queen, of brood, underground, within `entranceSafeRadiusCm`, or while workers < 10 | 0 events | Safety rules; a counter per rule. |
| PR7 | 10× against 1× | predation deaths per seed within ± 15 % | Reduced-detail stepping must not change hunting. |

---

## 9. Player-facing text (EN and SK)

Slovak follows the glossary at the top of `sk.ts` (kolónia, mravenisko, robotnica, zberačka,
poplach, zákaz vstupu, povrch, vchod; informal "ty"). New terms proposed for the glossary:
predator → predátor (already shipped in `colony.cause.3`), wolf spider → slíďak, jumping spider →
skákavka, ground beetle → bystruška, green woodpecker → žlna zelená, wryneck → krutihlav, bird →
vták. The Slovak family names (slíďakovité, skákavkovité, bystruškovité) are the usual zoological
ones; they are marked `TODO(sk-review)` with the rest because they are new to the glossary.

### 9.1 Switch, tool and death cause

| key | en | sk |
| --- | --- | --- |
| `world.predators` | Predators | Predátori |
| `world.predators.hint` | Spiders, ground beetles and birds hunt your foragers outside the nest. | Pavúky, bystrušky a vtáky lovia tvoje zberačky mimo mraveniska. TODO(sk-review) |
| `tools.predator` | Predator | Predátor |
| `predator.tool.hint` | Pick a predator, then click the ground to let it loose there. It hunts for a while, then hides. | Vyber si predátora a klikni na zem, kde ho chceš vypustiť. Chvíľu loví, potom sa skryje. |
| `predator.tool.hint.touch` | Pick a predator, then tap the ground to let it loose there. It hunts for a while, then hides. | Vyber si predátora a ťukni na zem, kde ho chceš vypustiť. Chvíľu loví, potom sa skryje. |
| `predator.refused.ground` | Predators need dry ground to walk on. | Predátor potrebuje suchú zem, po ktorej môže chodiť. |
| `predator.refused.night` | Birds hunt only by day. | Vtáky lovia len cez deň. |
| `predator.refused.limit` | Too many predators at once. Wait until one hides. | Predátorov je naraz priveľa. Počkaj, kým sa niektorý skryje. |
| `predator.refused.bird` | A bird is already here. Try again in a moment. | Jeden vták už je tu. Skús to o chvíľu znova. |
| `predator.colonySmall` | Your colony is still too small: predators can't catch anyone yet. | Tvoja kolónia je ešte príliš malá: predátori zatiaľ nikoho nechytia. |
| `predator.bird.landed` | A bird is feeding on your foragers! | Vták sa kŕmi tvojimi zberačkami! |
| `colony.cause.3` (exists, unchanged) | Predators | Predátori |
| `colony.cause.3.hint` (new) | Caught on the surface by spiders, ground beetles or birds. | Na povrchu ich chytili pavúky, bystrušky alebo vtáky. TODO(sk-review) |

### 9.2 Predator names (tool list, inspect card)

| key | en | sk |
| --- | --- | --- |
| `predator.kind.wolf_spider` | Wolf spider | Slíďak TODO(sk-review) |
| `predator.kind.jumping_spider` | Jumping spider | Skákavka TODO(sk-review) |
| `predator.kind.ground_beetle` | Ground beetle | Bystruška TODO(sk-review) |
| `predator.kind.bird` | Bird | Vták |

### 9.3 Field guide (one line each; `guide.predator.<id>.title` and `.body`)

| key | en | sk | sources |
| --- | --- | --- | --- |
| `guide.predator.wolf_spider.title` | Wolf spider | Slíďak | |
| `guide.predator.wolf_spider.body` | A hunter without a web: it waits in the grass, then runs down a passing ant in a short dash. | Lovec bez siete: čaká v tráve a okoloidúceho mravca dobehne krátkym šprintom. | `enwiki2026g`, `rezac2022` |
| `guide.predator.jumping_spider.title` | Jumping spider | Skákavka | |
| `guide.predator.jumping_spider.body` | It hunts by day with sharp eyes, creeps close and leaps; most jumping spiders leave ants alone, a few specialise in them. | Loví cez deň a má ostrý zrak: prikradne sa a skočí. Väčšina skákaviek mravce nechá tak, len niektoré sa na ne špecializujú. | `enwiki2026h`, `enwiki2026l`, `enwiki2026m` |
| `guide.predator.ground_beetle.title` | Ground beetle | Bystruška | |
| `guide.predator.ground_beetle.body` | Most ground beetles hunt at night, walking until they bump into prey, then search the same spot again. | Väčšina bystrušiek loví v noci: chodí, kým nenarazí na korisť, a potom prehľadáva to isté miesto. | `enwiki2026i`, `mols1993` |
| `guide.predator.bird.title` | Woodpeckers and wrynecks | Žlny a krutihlavy | |
| `guide.predator.bird.body` | The green woodpecker and the wryneck live mostly on ants and lick them up from lawns and bare ground. | Žlna zelená a krutihlav sa živia najmä mravcami, ktoré vyzobávajú z trávnika a holej zeme. | `enwiki2026j`, `enwiki2026k` |
| `guide.behaviour.predatorAlarm.title` | Panic, then a detour | Poplach a obchádzka | |
| `guide.behaviour.predatorAlarm.body` | When a nestmate is caught, the ants nearby smell the alarm, scatter, and for a while their trail bends around the spot. | Keď niekoho z kolónie chytia, mravce nablízku zacítia poplach, rozbehnú sa a ich stopa potom chvíľu obchádza to miesto. | `wilson1971b`, `nonacs1991` |

Field-guide note: `guide.predator.bird.body` holds for *Lasius* (`enwiki2026j` names *Lasius* and
*Formica* as the green woodpecker's main food). Do not name the zebra spider in any jumping-spider
text (P1).

---

## 10. Open questions and review list

### 10.1 For the owner

1. **Q1 Tool and switch.** Recommended: the switch turns the wild predators on or off; the place
   tool works in every world where the switch is shown, even with the switch off. Or should the
   tool appear only while the switch is on?
2. **Q2 The real ant hunter.** Europe's best-documented ant-eating spiders are *Zodarion*
   (`pekar2004`, `pekar2005`, `pekar2008`): they bite and back off, then return to the paralysed
   ant, and kill far more than they eat. Add them as a fifth kind in slice 2 (they suit the
   steppe and the urban world), or replace the jumping spider with them?
3. **Q3 Outside hazard.** §5 halves the abstract outside hazard while predators are on, so total
   losses stay near today's. Accept, or keep the full hazard and treat predators as extra
   difficulty (then 2–2.5 % more of the workers die each game day)?
4. **Q4 Small colonies.** With the founding rule at 10 workers and the budget, a 30-worker
   garden colony loses about one forager every 1.7 game days. Too gentle to notice, or right for
   the slow environment colonies?
5. **Q5 Dropped predators and the budget.** Dropped predators may overdraw the budget by 2 kills
   and then miss. Should a dropped predator always be allowed to kill (a pure sandbox), with only
   the queen and the under-10-workers rule kept?

### 10.2 Review checklist (arachnologist, carabidologist, ornithologist)

- [ ] Wolf-spider walking speed 1.5 cm/s and detection 8 cm (only the sprint, 55–86 mm/s, is sourced).
- [ ] Day activity of lawn and margin *Pardosa*; night activity of the garden and forest carabids.
- [ ] Jumping-spider jump reach 4 cm and the share of European salticids that take ants.
- [ ] Ground-beetle walking speed 2.5 cm/s hungry (only the 2 : 1 hungry-to-fed ratio is sourced).
- [ ] Strike success fractions 0.4–0.6 against *Lasius* workers.
- [ ] How long a green woodpecker works one patch of lawn and how many workers it takes per minute (`birdVisitS`, `birdKillProbPerAntPerS`).
- [ ] Avoidance lasting 3–4 minutes of game time against the hours seen in `nonacs1991`.
- [ ] Field forager mortality of *L. niger* (also N§12.2 item 14), which would put the budget on a measured footing.
- [ ] SK: slíďak, skákavka, bystruška, žlna zelená, krutihlav, and the two `TODO(sk-review)` lines of §9.1.
- [ ] `schmidhempel1984` is still `to verify`; it carries no value here.

### 10.3 Research leads (not cited for any value)

- Pekár, S. and co-workers on *Zodarion* capture rates in the field and the trail-following of
  *Zodarion* to *Lasius* nests.
- Lövei, G. L. & Sunderland, K. D. (1996), "Ecology and behavior of ground beetles", *Annual
  Review of Entomology*: carabid activity rhythms and walking speeds (not opened).
- Studies of green-woodpecker feeding rates at *Lasius* mounds on lawns (none found).
- Ant responses to spider cues (vibration, silk) as opposed to alarm from a dying nestmate.

---

## 11. Balance as tuned by PRED-T (2026-12-22)

Data values moved so that PR2 to PR4 reach their bands (numbers in the ADR-015 addendum of the same
date): `outsideHazardScaleFraction` 0.5 to 0.25; `trailAnchorFraction` 0.5 to 0.8 and
`trailAnchorSearchCm` 40 to 60; `detectRadiusCm` wolf spider 8 to 12, jumping spider 10 to 12 (reach
4 to 5), ground beetle 1.5 to 3; steppe: hunter season 0 to 21 became 0 to 28, the wolf spider
count 3 to 2 and the beetle count 2 to 1 (jumping spider stays 1); urban: jumping spider 2 to 4, ground beetle
1 to 2 with season 0 to 28. The §3 ranges above are widened where the new value sits at their edge.

**Conflict to decide (designer).** The gates PR3 and PR4 count worker-days and outside deaths over all
28 game days, but a colony reaches 100 workers only after about game day 14 and the wild hunters of
the seasons 0 to 21 are gone after day 21. In `env-steppe` 65 % of the worker-days of the 28-day run
fall on days 21 to 28, so with the design season no density reaches PR3 (0.3 times the budget) and
PR4 together with PR2; the steppe hunters were therefore given a season to game day 28 (their
`seasonToGameDays`), which this lane did as a data change. The alternative is to judge PR3 and PR4 only
over the days of the season; the bands stay as written.
